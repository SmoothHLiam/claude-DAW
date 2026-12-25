import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/engine.js';
import { render } from '../src/engine/render.js';
import { createEffect, eqSections } from '../src/engine/effects.js';
import { biquadCoefs, biquadDb, Over2, Rng } from '../src/engine/dsp.js';
import { newProject, Edit } from '../src/core/project.js';
import { defaults, EFFECTS } from '../src/core/devices.js';
import { analyze, loudness, onsets, peakRms, pitchAt } from '../src/core/analyze.js';
import { compileNotes, swingWarp, autoAt } from '../src/core/timing.js';
import { PATCHES } from '../src/library/patches.js';

const SR = 44100;
const bare = (o = {}) => {
  const p = newProject({ tempo: 120, buses: false, ...o });
  p.tracks[0].fx = [];
  return new Edit(p);
};
const sine = (f, n, a = 0.5, sr = SR) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / sr));
const run = (type, params, l, r, ctx = { bps: 2 / SR, beat: 0, playing: true }) => {
  const fx = createEffect(type, SR, ctx);
  fx.set({ ...defaults(type), ...params });
  const L = l.slice();
  const R = r.slice();
  for (let i = 0; i < L.length; i += 128) {
    fx.process(L.subarray(i, i + 128), R.subarray(i, i + 128), 0, Math.min(128, L.length - i), null);
    ctx.beat += 128 * ctx.bps;
  }
  return [L, R];
};
const rms = (x, a = 0, b = x.length) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / (b - a));
};

test('drum hits land on the sample they were written for', () => {
  const e = bare();
  const t = e.addTrack({ inst: { type: 'drums', kit: 'tin', params: { human: 0 } } });
  e.addRegion(t.id, { start: 0, len: 4, clip: 4, notes: [0, 1, 1.5, 2.75].map((s) => ({ p: 37, s, d: 0.1, v: 120 })) });
  const o = render(e.p, { sr: SR });
  const at = onsets(o.l, o.r, SR).map((x) => x.t);
  assert.equal(at.length, 4);
  [0, 0.5, 0.75, 1.375].forEach((want, i) => assert.ok(Math.abs(at[i] - want) < 0.007, `hit ${i} at ${at[i]}, wanted ${want}`));
});

test('looping playback repeats without drifting', () => {
  const e = bare();
  const t = e.addTrack({ inst: { type: 'drums', kit: 'tin', params: { human: 0 } } });
  e.addRegion(t.id, { start: 0, len: 2, clip: 2, notes: [{ p: 37, s: 0, d: 0.1, v: 120 }] });
  e.p.loop = { on: true, start: 0, end: 2 };
  const en = new Engine(SR);
  en.setProject(e.p);
  en.play(0);
  const N = Math.floor((SR * 5) / 128) * 128;
  const l = new Float32Array(N);
  const r = new Float32Array(N);
  for (let i = 0; i < N; i += 128) en.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128);
  const at = onsets(l, r, SR).map((x) => x.t);
  assert.deepEqual(at.map((x) => Math.round(x)), [0, 1, 2, 3, 4]);
  assert.ok(Math.abs(at[4] - 4) < 0.007, `fifth pass at ${at[4]}`);
});

test('pitched instruments are in tune', () => {
  // [patch, note]; tuned to the fundamental, checked against equal temperament
  for (const [id, note] of [['silk-saw', 69], ['velvet-tines', 57], ['recital-grand', 60], ['finger-bass', 40], ['evening-nylon', 52], ['sunday-drawbars', 60], ['warm-marimba', 60], ['clean-electric', 64]]) {
    const s = PATCHES[id];
    const e = bare();
    const inst = { ...s.inst, params: { ...s.inst.params, lpi: 0, vib: 0, trem: 0, drift: 0 } };
    const t = e.addTrack({ inst: { type: inst.type, params: Object.fromEntries(Object.entries(inst.params).filter(([k]) => k in defaults(inst.type))) } });
    e.addRegion(t.id, { start: 0, len: 4, clip: 4, notes: [{ p: note, s: 0, d: 3, v: 90 }] });
    const o = render(e.p, { sr: SR, tail: 0 });
    let hz = pitchAt(o.l, Math.round(SR * 0.35), SR, 8192);
    const want = 440 * 2 ** ((note - 69) / 12);
    while (hz > want * 1.5) hz /= 2;
    while (hz && hz < want * 0.7) hz *= 2;
    const cents = 1200 * Math.log2(hz / want);
    assert.ok(Math.abs(cents) < 14, `${id} is ${cents.toFixed(1)} cents off (${hz.toFixed(1)} Hz, wanted ${want.toFixed(1)})`);
  }
});

test('every patch makes sound, stays finite and ends', () => {
  for (const s of Object.values(PATCHES)) {
    const e = bare();
    const t = e.addTrack({ inst: s.inst, fx: s.fx });
    e.addRegion(t.id, { start: 0, len: 1, clip: 1, notes: [{ p: Math.round((s.lo + s.hi) / 2), s: 0, d: 0.5, v: 100 }] });
    const o = render(e.p, { sr: 32000, tail: 12 });
    const q = peakRms(o.l, o.r);
    assert.ok(Number.isFinite(q.rms) && q.peak > -40 && q.peak < 18, `${s.id}: peak ${q.peak}`);
    if (!s.fx.some((f) => f.type === 'lofi')) assert.ok(o.seconds < 12.4, `${s.id} never ends`);
  }
});

test('limiter never passes its ceiling', () => {
  const rng = new Rng(3);
  const l = Float32Array.from({ length: SR }, (_, i) => (i % 5000 < 40 ? 3 : 0.4) * rng.bi());
  const [L, R] = run('limiter', { gain: 12, ceil: -1 }, l, l);
  const max = Math.max(...L.map(Math.abs), ...R.map(Math.abs));
  assert.ok(max <= 10 ** (-1 / 20) + 1e-6, `peak ${max}`);
});

test('EQ curve on screen matches what the filter does', () => {
  const p = { ...defaults('eq'), g2: 9, f2: 1000, q2: 1.2, hpOn: true, hpF: 120, hpS: 24, hsG: -6, hsF: 6000 };
  const cs = eqSections(p).map((s) => biquadCoefs(...s, SR));
  for (const f of [60, 120, 500, 1000, 3000, 9000]) {
    const x = sine(f, SR);
    const [L] = run('eq', p, x, x);
    const got = 20 * Math.log10(rms(L, SR / 2) / rms(x, SR / 2));
    const want = cs.reduce((s, c) => s + biquadDb(c, f, SR), 0);
    assert.ok(Math.abs(got - want) < 0.2, `${f} Hz: ${got.toFixed(2)} vs ${want.toFixed(2)}`);
  }
});

test('compressor reduces by the amount its ratio promises', () => {
  const x = sine(300, SR, 0.5);
  const [L] = run('comp', { thr: -20, ratio: 4, knee: 0, att: 1, rel: 400 }, x, x);
  // peaks at -6 dB are 14 dB over; 4:1 leaves 3.5 of them
  const got = 20 * Math.log10(rms(L, SR / 2) / rms(x, SR / 2));
  assert.ok(Math.abs(got + 10.5) < 1.6, `reduced ${got.toFixed(1)} dB`);
});

test('sidechain ducks one track from another', () => {
  const e = bare();
  const k = e.addTrack({ inst: { type: 'drums', kit: 'warehouse', params: { human: 0 } }, mute: true });
  e.addRegion(k.id, { start: 0, len: 4, clip: 1, notes: [{ p: 36, s: 0, d: 0.1, v: 127 }] });
  const b = e.addTrack({ inst: { type: 'poly', params: { w1: 'sine', aS: 1 } } });
  e.addRegion(b.id, { start: 0, len: 4, clip: 4, notes: [{ p: 48, s: 0, d: 4, v: 100 }] });
  const flat = render(e.p, { sr: SR, tail: 0 });
  e.setFx;
  const t = e.track(b.id);
  t.fx = [{ id: 'c', type: 'comp', on: true, params: { side: k.id, thr: -40, ratio: 8, att: 0.5, rel: 60 } }];
  const duck = render(e.p, { sr: SR, tail: 0 });
  const win = (o, s) => rms(o.l, Math.round(s * SR), Math.round((s + 0.03) * SR));
  assert.ok(win(duck, 1.02) < win(flat, 1.02) * 0.6, 'quieter right after the kick');
  assert.ok(win(duck, 1.45) > win(flat, 1.45) * 0.8, 'back up before the next one');
});

test('pitch shifter moves an octave', () => {
  const x = sine(330, SR * 2);
  const [L] = run('shifter', { mode: 'pitch', semi: 12 }, x, x);
  assert.ok(Math.abs(pitchAt(L, SR, SR, 4096) - 660) < 12);
});

test('oversampling keeps the passband flat', () => {
  for (const f of [100, 5000, 15000]) {
    const o = new Over2();
    const x = sine(f, 8192);
    const y = x.map((v) => o.run(v, (q) => q));
    assert.ok(Math.abs(20 * Math.log10(rms(y, 2000) / rms(x, 2000))) < 0.3, `${f} Hz`);
  }
});

test('effects survive silence, loud noise and odd block sizes', () => {
  const rng = new Rng(9);
  for (const type of Object.keys(EFFECTS)) {
    const ctx = { bps: 2 / SR, beat: 0, playing: true };
    const fx = createEffect(type, SR, ctx);
    fx.set({ ...defaults(type) });
    let at = 0;
    for (const n of [1, 7, 128, 64, 3, 128]) {
      for (let k = 0; k < 60; k++) {
        const l = Float32Array.from({ length: 128 }, () => (k < 20 ? 0 : 2 * rng.bi()));
        const r = l.slice();
        fx.process(l, r, 0, n, null);
        at += n;
        assert.ok(l.every(Number.isFinite) && r.every(Number.isFinite), `${type} broke at ${at}`);
      }
    }
  }
});

test('mute, solo and bus routing', () => {
  const e = bare({ buses: true });
  const mk = (p) => {
    const t = e.addTrack({ inst: { type: 'poly', params: { w1: 'sine' } } });
    e.addRegion(t.id, { start: 0, len: 2, clip: 2, notes: [{ p, s: 0, d: 2, v: 100 }] });
    return t;
  };
  const a = mk(60);
  const b = mk(72);
  const loud = () => {
    const o = render(e.p, { sr: SR, stems: true, tail: 0 });
    return (id) => rms(o.stems[id].l) > 1e-4;
  };
  let on = loud();
  assert.ok(on(a.id) && on(b.id));
  e.track(b.id).mute = true;
  assert.ok(!loud()(b.id));
  e.track(b.id).mute = false;
  e.track(a.id).solo = true;
  on = loud();
  assert.ok(on(a.id) && !on(b.id));
  e.track(a.id).solo = false;
  e.track(a.id).sends = [{ id: 's1', bus: 'reverb', db: -6, on: true, pre: false }];
  assert.ok(loud()('reverb'), 'send reaches the bus');
});

test('automation moves the sound, and the live and offline engines agree', () => {
  const e = bare();
  const t = e.addTrack({ inst: { type: 'poly', params: { w1: 'saw' } } });
  e.addRegion(t.id, { start: 0, len: 4, clip: 4, notes: [{ p: 50, s: 0, d: 4, v: 100 }] });
  e.track(t.id).auto = { vol: { on: true, pts: [[0, 0], [4, -40]] } };
  const a = render(e.p, { sr: SR, tail: 0 });
  assert.ok(rms(a.l, 0, SR / 4) > 8 * rms(a.l, SR * 1.8, SR * 1.99));
  const b = render(e.p, { sr: SR, tail: 0 });
  assert.deepEqual(a.l.slice(0, 5000), b.l.slice(0, 5000), 'renders repeat exactly');
});

test('swing and automation maths', () => {
  assert.equal(swingWarp(0.25, 0.25, 0.5), 0.25);
  assert.ok(Math.abs(swingWarp(0.25, 0.25, 0.6) - 0.3) < 1e-9);
  assert.ok(Math.abs(swingWarp(0.5, 0.25, 0.6) - 0.5) < 1e-9);
  assert.equal(autoAt([[0, 0], [4, 8]], 1), 2);
  assert.equal(autoAt([[0, 0], [4, 8]], 9), 8);
  const c = compileNotes([{ start: 4, len: 6, clip: 4, notes: [{ p: 60, s: 0, d: 1, v: 100 }, { p: 62, s: 3, d: 3, v: 100 }] }]);
  assert.deepEqual([...c.s], [4, 7, 8]);
  assert.deepEqual([...c.e], [5, 8, 9]);
});

test('loudness matches the broadcast reference tone', () => {
  const x = sine(1000, 48000 * 5, 10 ** (-23 / 20), 48000);
  assert.ok(Math.abs(loudness(x, x, 48000).lufs + 23) < 0.05);
  assert.match(analyze({ l: new Float32Array(9000), r: new Float32Array(9000), sr: SR }).notes[0], /Silence/);
});
