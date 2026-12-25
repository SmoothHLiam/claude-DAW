import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/core/music.js';
import { runSync, runCommand, COMMANDS, splitRegion } from '../src/core/commands.js';
import { newProject, loadProject, diffProject, applyPatch } from '../src/core/project.js';
import { INSTRUMENTS, EFFECTS, toNorm, fromNorm, coerceTo } from '../src/core/devices.js';
import { SOUNDS, LOOPS, findSound, KITS } from '../src/library/index.js';
import { DEMOS, buildDemo } from '../src/library/demos.js';
import { wav, readWav, midi, readMidi, zip } from '../src/core/files.js';
import { encodeAsset, decodeAsset } from '../src/core/assets.js';
import { render } from '../src/engine/render.js';
import { playedNotes } from '../src/core/timing.js';

const go = (p, name, args) => {
  const r = runSync(p, name, args);
  assert.deepEqual(r.warn, [], `${name}: ${r.warn.join('; ')}`);
  return r.project;
};
const track = (p, n) => p.tracks.find((t) => t.name === n);

test('notes, keys and chords', () => {
  assert.equal(M.toMidi('C4'), 60);
  assert.equal(M.toMidi('Bb1'), 34);
  assert.equal(M.noteName(39, true), 'Eb2');
  assert.deepEqual(M.parseKey('F# minor'), { root: 6, scale: 'minor' });
  assert.deepEqual(M.parseChord('Cm9').ints, [0, 3, 7, 10, 14]);
  assert.deepEqual(M.parseChord('F#m7b5').ints, [0, 3, 6, 10]);
  assert.equal(M.parseChord('G/B').bass, 11);
  assert.deepEqual(M.parseChord('VImaj7', { root: 9, scale: 'minor' }).root, 5);
  assert.throws(() => M.parseChord('H7'), /Can't read the chord/);
  assert.equal(M.parseSteps('x.o | t.').hits.length, 3);
  assert.equal(M.parseNotes('C3:1 .:1/2 [C4 E4]:2@80').length, 3.5);
  assert.throws(() => M.parseNotes([[0, 'Q9', 1]]), /Can't read the note/);
});

test('voicings stay close and in range', () => {
  const v = M.voiceChords('Dm9 G13 Cmaj9 A7#9 Dm9'.split(' ').map((c) => M.parseChord(c)), { low: 52, high: 76 });
  for (const c of v) assert.ok(c[0] >= 50 && c[c.length - 1] <= 78, c.join());
  for (let i = 1; i < v.length; i++) {
    const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
    assert.ok(Math.abs(mean(v[i]) - mean(v[i - 1])) < 5, 'chords jump');
  }
});

test('a beat can be written with commands alone', () => {
  let p = newProject({ tempo: 90, key: 'D minor' });
  p = go(p, 'write_drums', { track: 'Drums', sound: 'dusty', pattern: { kick: 'x..x....', sd: '....X...', hihat: 'xo' }, repeat: 4, swing: 58 });
  const d = track(p, 'Drums').regions[0];
  assert.equal(d.clip, 4);
  assert.equal(d.len, 16);
  assert.equal(d.q.swing, 0.58);
  assert.equal(d.notes.filter((n) => n.p === 42).length, 16, 'short rows repeat');
  p = go(p, 'write_chords', { track: 'Keys', sound: 'rhodes', chords: 'i9 | iv9 | VImaj7 | V7', bass_track: 'Bass' });
  assert.equal(track(p, 'Bass').regions[0].notes.length, 4);
  assert.equal(track(p, 'Bass').regions[0].notes[0].p % 12, 2);
  p = go(p, 'copy_bars', { from_bar: 1, to_bar: 5, at_bar: 5, times: 2 });
  assert.equal(track(p, 'Keys').regions.length, 3);
  p = go(p, 'clear_bars', { from_bar: 6, to_bar: 7, tracks: ['Drums'] });
  const r = track(p, 'Drums').regions;
  assert.ok(!r.some((x) => x.start < 24 && x.start + x.len > 20), 'bar 6 is empty');
  p = go(p, 'automate', { track: 'Keys', target: 'bark', points: [[1, 0], [5, 1]] });
  assert.ok(track(p, 'Keys').auto['inst:bark']);
  p = go(p, 'set_effects', { track: 'Bass', effects: [{ type: 'comp', params: { sidechain: 'Drums', threshold: -30 } }] });
  assert.equal(track(p, 'Bass').fx[0].params.side, track(p, 'Drums').id);
});

test('commands never change the project they were given', () => {
  const p = buildDemo('night-bus');
  const before = JSON.stringify(p);
  runSync(p, 'edit_track', { track: 'Keys', volume: -9, params: { bark: 1 }, sends: { echo: -10 } });
  runSync(p, 'clear_bars', { from_bar: 6, to_bar: 9 });
  runSync(p, 'remove_track', { track: 'Drums' });
  assert.equal(JSON.stringify(p), before);
});

test('mistakes get answers Claude can act on', async () => {
  const p = newProject();
  assert.throws(() => runSync(p, 'write_notes', { track: 'Nope', notes: 'C4:1' }), /No track called "Nope"/);
  assert.throws(() => runSync(p, 'write_drums', {}), /needs "track"/);
  assert.match(runSync(p, 'add_track', { name: 'S', sound: 'silk-saw', params: { wobble: 3 } }).warn[0], /no parameter "wobble"/);
  assert.match(runSync(p, 'add_track', { sound: 'dusty', colour: 'red' }).warn[0], /ignores "colour"/);
  await assert.rejects(runCommand(p, 'fly', {}), /No command "fly"/);
});

test('splitting a looped region keeps the same music', () => {
  const r = { id: 'r', start: 0, len: 12, clip: 4, notes: [0, 1, 2.5, 3].map((s, i) => ({ p: 60 + i, s, d: 0.5, v: 100 })) };
  const list = (rs) => rs.flatMap((x) => { const o = []; for (let a = 0; a < x.len - 1e-9; a += x.clip) for (const n of playedNotes(x)) if (a + n.s < x.len - 1e-9) o.push(`${(x.start + a + n.s).toFixed(3)}:${n.p}`); return o; }).sort();
  for (const cut of [3, 4, 5.5, 6.5, 11]) assert.deepEqual(list(splitRegion(r, cut)), list([r]), `cut at ${cut}`);
});

test('sending changes rebuilds the same project', () => {
  const a = buildDemo('slow-kiln');
  const b = runSync(runSync(a, 'remove_track', { track: 'Glass' }).project, 'edit_track', { track: 'Pad', move: -3, volume: -2 }).project;
  const got = applyPatch(a, JSON.parse(JSON.stringify(diffProject(a, b))));
  assert.equal(JSON.stringify(got), JSON.stringify(b));
});

test('damaged project files are repaired', () => {
  const p = loadProject({ tracks: [{ name: 5, inst: { type: 'poly', params: { cut: 'loud', res: 9, zap: 1 } }, regions: [{ start: -4, notes: [{ p: 400 }, null, {}].filter(Boolean) }], fx: [{ type: 'nope' }, { type: 'eq' }] }], tempo: 'fast' });
  assert.equal(p.tempo, 120);
  const t = p.tracks[0];
  assert.equal(t.inst.params.res, 1);
  assert.equal(t.fx.length, 1);
  assert.equal(t.regions[0].start, 0);
  assert.ok(p.tracks.some((x) => x.kind === 'master'));
  assert.ok(p.warnings.length >= 2);
  assert.throws(() => loadProject({ hello: 1 }), /not a Claude DAW project/);
});

test('library is complete: every loop, demo and sound resolves', () => {
  for (const id of Object.keys(LOOPS)) {
    assert.ok(SOUNDS[LOOPS[id].sound], `${id} uses a missing sound`);
    go(newProject({ key: 'F minor' }), 'add_loop', { loop: id });
  }
  for (const id of Object.keys(DEMOS)) assert.ok(buildDemo(id).tracks.length > 5);
  for (const k of Object.values(KITS)) assert.equal(new Set(k.pads.map((p) => p.n)).size, 16, `${k.name} has clashing pads`);
  for (const [q, id] of [['808', 'long-sub'], ['rhodes', 'velvet-tines'], ['footsteps', 'step-gravel'], ['Dusty Break', 'dusty']]) assert.equal(findSound(q).id, id);
});

test('every knob position survives a round trip', () => {
  for (const d of [...Object.values(INSTRUMENTS), ...Object.values(EFFECTS)]) {
    for (const p of d.params) {
      assert.equal(coerceTo(p, p.def), p.def, `${d.name} ${p.id} default is out of range`);
      if (p.type) continue;
      for (const n of [0, 0.3, 1]) {
        const v = fromNorm(p, n);
        assert.ok(v >= p.min - 1e-9 && v <= p.max + 1e-9);
        if (!p.step) assert.ok(Math.abs(toNorm(p, v) - n) < 1e-6, `${d.name} ${p.id}`);
      }
    }
  }
});

test('command schemas are usable as tool definitions', () => {
  for (const c of COMMANDS) {
    assert.match(c.name, /^[a-z_]+$/);
    for (const r of c.required || []) assert.ok(c.props[r], `${c.name} requires an undescribed ${r}`);
    for (const [k, v] of Object.entries(c.props)) assert.ok(v.description !== undefined, `${c.name}.${k} has no description`);
  }
});

test('listen reports on a mix and on a single effect', async () => {
  const env = { render: async (p, o) => render(p, { sr: 32000, ...o }) };
  const mix = await runCommand(buildDemo('slow-kiln'), 'listen', { from_bar: 9, to_bar: 11 }, env);
  assert.match(mix.text, /LUFS/);
  assert.match(mix.text, /Per track/);
  const fx = await runCommand(go(newProject(), 'design_sfx', { name: 'Zap', base: 'laser-zap' }), 'listen', { tracks: ['Zap'] }, env);
  assert.match(fx.text, /time\s+level\s+pitch/);
});

test('files round trip', () => {
  const l = Float32Array.from({ length: 999 }, (_, i) => Math.sin(i / 9) * 0.8);
  const r = l.map((x) => -x / 2);
  for (const [bits, tol] of [[16, 1e-4], [24, 1e-6], [32, 1e-9]]) {
    const w = readWav(wav(l, r, 48000, bits));
    assert.equal(w.n, 999);
    assert.ok(w.l.every((x, i) => Math.abs(x - l[i]) <= tol) && w.r.every((x, i) => Math.abs(x - r[i]) <= tol), `${bits}-bit`);
  }
  const m = readMidi(midi({ tempo: 100, sig: [6, 8], tracks: [{ name: 'A', notes: [[0, 1, 60, 99], [2.5, 0.5, 64, 40]] }] }));
  assert.deepEqual(m.sig, [6, 8]);
  assert.deepEqual(m.tracks[0].notes[1], { s: 2.5, d: 0.5, p: 64, v: 40 });
  const a = decodeAsset(encodeAsset('x', { l, r, sr: 44100 }));
  assert.ok(Math.abs(a.r[500] - r[500]) < 1e-4);
  assert.equal(String.fromCharCode(...zip([{ name: 'a', data: new Uint8Array(3) }]).slice(0, 2)), 'PK');
});
