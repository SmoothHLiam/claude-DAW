// What menus, shortcuts and drops do.
import { S, set, edit, cmd, openDoc, toast, trackOf, regionOf, undo, redo, snapStep, togglePanel, toggleDrawer } from '../store.js';
import { A, audition, play, stop, locate, forgetAssets, start, renderJob } from '../audio.js';
import { barLen, loadProject, newProject, beatToBar, normFx } from '../../src/core/project.js';
import { songEnd, playedNotes, compileNotes } from '../../src/core/timing.js';
import { soundTrack, SOUNDS, LOOPS, KIT_SOUNDS, PATCHES, SFX } from '../../src/library/index.js';
import { DEMOS, buildDemo } from '../../src/library/demos.js';
import { EFFECTS, EFFECT_CATS, INSTRUMENTS } from '../../src/core/devices.js';
import { encodeAsset } from '../../src/core/assets.js';
import { readMidi, midi, wav, zip } from '../../src/core/files.js';
import { runSync } from '../../src/core/commands.js';
import { sfxLength } from '../../src/engine/sfx.js';
import { saveFile } from './save.js';
import { splitAt, defaultKeys, zoomFit } from './view.js';

const bar1 = (beat) => beatToBar(S.doc, beat);

// ---------------------------------------------------------------- tracks
export function addSoundTrack(sound, at) {
  const s = typeof sound === 'string' ? SOUNDS[sound] : sound;
  let id;
  edit('add track', (ed) => {
    const b = soundTrack(s);
    b.sends = b.sends.filter((x) => ed.find(x.bus)?.kind === 'bus');
    const after = trackOf()?.kind === 'inst' || trackOf()?.kind === 'audio' ? S.track : null;
    const i = ed.p.tracks.findIndex((t) => t.id === after);
    const next = i >= 0 ? ed.p.tracks[i + 1]?.id : undefined;
    const t = ed.addTrack({ kind: 'inst', name: s.name, ...b }, next);
    id = t.id;
    if (s.kind === 'sfx') {
      const beats = Math.max(0.5, Math.ceil(((sfxLength(s.inst.layers) * S.doc.tempo) / 60) * 2) / 2);
      ed.addRegion(id, { name: s.name, start: at ?? A.pos, len: beats, clip: beats, notes: [{ p: 60, s: 0, d: beats * 0.95, v: 100 }] });
    }
  });
  set({ track: id });
  return id;
}
/** Swap the selected track's sound; its notes stay. */
export function useSound(id, trackId = S.track) {
  const t = trackOf(trackId);
  if (!t?.inst) {
    addSoundTrack(id);
    return;
  }
  cmd('edit_track', { track: t.id, sound: id }, 'change sound');
}
export function addAudioTrack() {
  let id;
  edit('add track', (ed) => { id = ed.addTrack({ kind: 'audio', name: 'Audio', icon: 'audio', color: 'teal' }).id; });
  set({ track: id });
  toast('Drop an audio file on it, or use Import audio in the project menu.');
}
export function addBus() {
  edit('add bus', (ed) => { ed.addTrack({ kind: 'bus', name: 'Bus ' + (ed.p.tracks.filter((t) => t.kind === 'bus').length + 1), icon: 'bus', color: 'chalk' }); });
  set({ drawer: 'mixer' });
}
export const addTrackMenu = () => [
  { head: 'Instrument' },
  ...[['Drums', 'dusty'], ['Bass', 'round-bass'], ['Keys', 'velvet-tines'], ['Lead', 'silk-saw'], ['Pad', 'tape-pad'], ['Pluck', 'soft-pluck'], ['Mallet', 'warm-marimba'], ['Guitar', 'clean-electric']].map(([label, s]) => ({
    label, icon: SOUNDS[s].icon, note: SOUNDS[s].name,
    run: () => {
      addSoundTrack(s);
      set({ browserTab: label === 'Drums' ? 'kits' : 'patches', browserCat: label === 'Drums' ? null : SOUNDS[s].cat, panels: { ...S.panels, browser: S.phone ? S.panels.browser : true } });
    },
  })),
  { label: 'Sound effect', icon: 'sfx', note: 'blank FX Designer', run: newSfx },
  '-',
  { label: 'Audio track', icon: 'audio', run: addAudioTrack },
  { label: 'Effects bus', icon: 'bus', run: addBus },
];
export function newSfx() {
  const r = cmd('design_sfx', { name: `Effect ${S.doc.tracks.filter((t) => t.inst?.type === 'sfx').length + 1}`, bar: bar1(Math.round(A.pos)), layers: [{ src: 'sine', freq: [[0, 420], [0.18, 90]], amp: [[0, 1], [0.25, 0]] }, { src: 'noise', amp: [[0, 0.6], [0.05, 0]], filter: { type: 'bp', freq: 2400, q: 1 } }] }, 'new sound effect');
  if (r) {
    const id = r.touched.find((x) => S.doc.tracks.some((t) => t.id === x));
    set({ track: id, drawer: 'sound' });
  }
}
export const removeTrack = (id) => cmd('remove_track', { track: id }, 'delete track');
export function duplicateTrack(id) {
  let n;
  edit('duplicate track', (ed) => {
    const t = ed.find(id);
    const i = ed.p.tracks.indexOf(t);
    const c = structuredClone(t);
    delete c.id;
    c.name = t.name + ' copy';
    c.solo = false;
    const map = {};
    for (const f of c.fx) map[f.id] = f.id = ed.uid('f');
    const sm = {};
    for (const s of c.sends) {
      const o = s.id;
      s.id = ed.uid('s');
      sm[o] = s.id;
    }
    const fxm = Object.fromEntries(t.fx.map((f, k) => [f.id, c.fx[k].id]));
    c.auto = Object.fromEntries(Object.entries(c.auto).map(([k, v]) => {
      const [a, b, q] = k.split(':');
      return [a === 'fx' ? `fx:${fxm[b]}:${q}` : a === 'send' ? `send:${sm[b]}` : k, v];
    }));
    for (const r of c.regions) r.id = ed.uid('r');
    n = ed.addTrack(c, ed.p.tracks[i + 1]?.id).id;
  });
  set({ track: n });
}
export const trackMenu = (t, beat) => [
  t.inst && beat !== undefined && { label: 'New region here', icon: 'plus', run: () => {
    const bar = barLen(S.doc);
    const s = Math.floor(beat / bar) * bar;
    let id;
    edit('new region', (ed) => { id = ed.addRegion(t.id, { name: t.name, start: s, len: bar, clip: bar, notes: [] }).id; });
    set({ regions: [id], editing: id, drawer: t.inst.type === 'drums' ? 'steps' : 'notes' });
  } },
  beat !== undefined && S.clip?.length && { label: 'Paste here', icon: 'dup', key: '⌘V', run: () => paste(beat, t.id) },
  t.inst && { label: 'Edit sound', icon: 'sound', run: () => set({ drawer: 'sound', track: t.id }) },
  { label: 'Duplicate track', icon: 'dup', run: () => duplicateTrack(t.id) },
  t.regions.length > 0 && { label: 'Select its regions', run: () => set({ regions: t.regions.map((r) => r.id) }) },
  t.regions.length > 0 && t.inst && { label: 'Bounce to audio', icon: 'audio', run: () => bounceInPlace(t.id) },
  '-',
  { label: 'Delete track', icon: 'trash', danger: true, run: () => removeTrack(t.id) },
];

// ---------------------------------------------------------------- regions
export const selected = () => S.regions.map((id) => regionOf(id)).filter(([, r]) => r);
export function deleteRegions() {
  if (!S.regions.length) return;
  const ids = S.regions;
  edit('delete', (ed) => { for (const id of ids) ed.removeRegion(id); });
  set({ regions: [], editing: null });
}
export function copy(cut) {
  const got = selected();
  if (!got.length) return;
  const s0 = Math.min(...got.map(([, r]) => r.start));
  S.clip = got.map(([t, r]) => ({ track: t.id, kind: t.kind, r: { ...r, start: r.start - s0 } }));
  if (cut) deleteRegions();
  else toast(`Copied ${got.length} region${got.length > 1 ? 's' : ''}`);
}
export function paste(beat = Math.round(A.pos), trackId) {
  if (!S.clip?.length) return;
  const ids = [];
  const one = new Set(S.clip.map((c) => c.track)).size === 1;
  edit('paste', (ed) => {
    for (const c of S.clip) {
      const want = one && trackId ? trackId : one && trackOf()?.kind === c.kind ? S.track : c.track;
      const t = ed.p.tracks.find((x) => x.id === want) || ed.p.tracks.find((x) => x.kind === c.kind);
      if (t) ids.push(ed.addRegion(t.id, { ...c.r, start: beat + c.r.start }).id);
    }
  });
  set({ regions: ids });
}
/** Repeat the selection straight after itself. */
export function duplicate() {
  const got = selected();
  if (!got.length) return;
  const a = Math.min(...got.map(([, r]) => r.start));
  const b = Math.max(...got.map(([, r]) => r.start + r.len));
  const ids = [];
  edit('duplicate', (ed) => { for (const [t, r] of got) ids.push(ed.addRegion(t.id, { ...r, start: r.start + b - a }).id); });
  set({ regions: ids });
}
export function loopToEnd(id) {
  const [, r] = regionOf(id);
  if (!r) return;
  const lp = S.doc.loop;
  const end = Math.max(songEnd(S.doc), lp.on ? lp.end : 0);
  edit('loop region', (ed) => ed.setRegion(id, { len: r.len > r.clip + 1e-6 ? r.clip : Math.max(r.clip * 2, end - r.start) }));
}
export function join() {
  const got = selected();
  if (got.length < 2) return;
  const t = got[0][0];
  if (got.some(([x, r]) => x.id !== t.id || r.asset)) {
    toast('Join works on note regions of one track.');
    return;
  }
  const a = Math.min(...got.map(([, r]) => r.start));
  const b = Math.max(...got.map(([, r]) => r.start + r.len));
  let id;
  edit('join', (ed) => {
    const notes = [];
    for (const [, r] of got) {
      const base = { ...r, q: undefined, hum: 0 };
      for (let at = 0; at < r.len - 1e-6; at += r.clip) for (const n of playedNotes(base)) if (at + n.s < r.len) notes.push({ p: n.p, s: r.start - a + at + n.s, d: Math.min(n.d, r.len - at - n.s), v: Math.round(n.v) });
      ed.removeRegion(r.id);
    }
    id = ed.addRegion(t.id, { ...got[0][1], start: a, len: b - a, clip: b - a, tr: 0, vel: 0, notes }).id;
  });
  set({ regions: [id], editing: id });
}
export const setRegions = (label, change, merge) => {
  const ids = S.regions;
  edit(label, (ed) => { for (const id of ids) ed.setRegion(id, change); }, { merge });
};
export const regionMenu = (t, r, beat) => [
  !r.asset && { label: 'Edit notes', icon: 'notes', run: () => set({ editing: r.id, drawer: 'notes' }) },
  t.inst?.type === 'drums' && { label: 'Edit steps', icon: 'steps', run: () => set({ editing: r.id, drawer: 'steps' }) },
  { label: r.len > r.clip + 1e-6 ? 'Stop looping' : 'Loop to the end', icon: 'loop', key: 'L', run: () => loopToEnd(r.id) },
  { label: 'Split here', icon: 'cut', key: '⌘T', disabled: beat <= r.start || beat >= r.start + r.len, run: () => splitAt(r.id, beat) },
  S.regions.length > 1 && { label: 'Join', icon: 'link', key: '⌘J', run: join },
  { label: 'Duplicate', icon: 'dup', key: '⌘D', run: duplicate },
  { label: 'Copy', key: '⌘C', run: () => copy() },
  { label: 'Set loop range to this', run: () => edit('loop range', (ed) => { ed.p.loop = { on: true, start: r.start, end: r.start + r.len }; }) },
  { label: r.mute ? 'Unmute' : 'Mute', key: '⇧M', run: () => setRegions('mute region', { mute: !r.mute }) },
  '-',
  { label: 'Delete', icon: 'trash', key: '⌫', danger: true, run: deleteRegions },
];

// ---------------------------------------------------------------- previews
const PHRASE = {
  Bass: [[36, 0, 0.9], [36, 1, 0.4], [39, 1.5, 0.4], [43, 2, 0.9], [41, 3, 0.8]],
  chord: [[55, 0, 2.6], [60, 0.02, 2.6], [63, 0.04, 2.6], [67, 0.06, 2.6]],
  tune: [[67, 0, 0.45], [70, 0.5, 0.45], [72, 1, 0.9], [75, 2, 0.45], [74, 2.5, 1.2]],
};
const BEAT = [[36, 0], [42, 0], [42, 0.5], [38, 1], [42, 1], [42, 1.5], [36, 1.75], [42, 2], [36, 2.5], [46, 2.5], [38, 3], [42, 3], [42, 3.5]];
export function previewSound(s) {
  const { inst, fx, trim } = soundTrack(s);
  const track = { name: s.name, inst, fx: fx.map((f, i) => ({ id: 'a' + i, on: true, ...f })), trim, vol: -1, pan: 0 };
  let notes;
  let len = 4;
  if (s.kind === 'kit') notes = BEAT.map(([p, b]) => ({ p, s: b, d: 0.2, v: 104 }));
  else if (s.kind === 'sfx') {
    len = Math.max(0.5, (sfxLength(s.inst.layers) * S.doc.tempo) / 60);
    notes = [{ p: 60, s: 0, d: len, v: 100 }];
  } else {
    const fit = (n) => {
      while (n < s.lo) n += 12;
      while (n > s.hi) n -= 12;
      return n;
    };
    const ph = s.cat === 'Bass' ? PHRASE.Bass : ['Keys', 'Organ', 'Pad', 'Guitar'].includes(s.cat) ? PHRASE.chord : PHRASE.tune;
    const d = S.doc.key.root > 6 ? S.doc.key.root - 12 : S.doc.key.root;
    notes = ph.map(([p, b, l]) => ({ p: fit(p + d), s: b, d: l, v: 98 }));
  }
  audition(s.id, track, [{ id: 'a', start: 0, len, clip: len, notes }]);
}
export function previewLoop(l) {
  const p = newProject({ tempo: S.doc.tempo, key: S.doc.key, sig: [4, 4] });
  const r = runSync({ ...p, key: S.doc.key }, 'add_loop', { loop: l.id });
  const t = r.project.tracks.find((x) => x.regions.length);
  audition(l.id, { ...t, vol: -1 }, t.regions);
}

// ---------------------------------------------------------------- drops
/** Where something dropped at `beat` will start. A little left of a bar line still means that bar. */
export function dropBeat(kind, beat) {
  if (kind === 'sfx') {
    const g = snapStep();
    return g ? Math.max(0, Math.round(beat / g) * g) : beat;
  }
  const bar = barLen(S.doc);
  return Math.floor(beat / bar + 0.2) * bar;
}
export async function dropOn({ item, files, track, beat }) {
  if (files?.length) {
    for (const f of files) await importFile(f, { track, beat });
    return;
  }
  if (!item) return;
  const down = dropBeat(item.kind, beat);
  if (item.kind === 'loop') {
    const l = LOOPS[item.id];
    const ok = track?.inst && (l.type === 'drums') === (track.inst.type === 'drums');
    const r = cmd('add_loop', { loop: item.id, track: ok ? track.id : undefined, bar: bar1(down) }, 'add loop');
    if (r) set({ track: r.touched.find((x) => S.doc.tracks.some((t) => t.id === x)) || S.track });
  } else if (item.kind === 'effect') {
    if (track) addEffect(track.id, item.id);
  } else if (item.kind === 'sfx') addSoundTrack(item.id, down);
  else if (track?.inst) {
    set({ track: track.id });
    useSound(item.id, track.id);
  } else addSoundTrack(item.id);
}

// ---------------------------------------------------------------- effects
export function addEffect(trackId, type, at) {
  let id;
  edit('add ' + EFFECTS[type].name, (ed) => {
    const t = ed.track(trackId);
    id = ed.uid('f');
    const list = [...t.fx];
    // a master limiter stays last
    const end = t.kind === 'master' && list[list.length - 1]?.type === 'limiter' && type !== 'limiter' ? list.length - 1 : list.length;
    list.splice(at ?? end, 0, normFx({ id, type, params: t.kind === 'bus' && EFFECTS[type].params.some((p) => p.id === 'mix') ? { mix: 1 } : {} }));
    t.fx = list;
  });
  return id;
}
export const effectMenu = (run) => EFFECT_CATS.flatMap((c) => [{ head: c }, ...Object.entries(EFFECTS).filter(([, e]) => e.cat === c).map(([k, e]) => ({ label: e.name, run: () => run(k) }))]);

// ---------------------------------------------------------------- files
export function openDemo(id) {
  guard(() => {
    stop();
    forgetAssets();
    openDoc(buildDemo(id));
    locate(S.doc.loop.on ? S.doc.loop.start : 0);
    requestAnimationFrame(() => {
      set({ regions: [] });
      zoomFit();
    });
  });
}
/** Ask before replacing work that would be hard to get back. */
function guard(run) {
  if (S.past.length > 2) set({ dialog: { kind: 'confirm', title: 'Open another project?', text: `"${S.doc.name}" has changes from this session. Save a copy first if you want to keep them.`, yes: 'Open anyway', alt: 'Save a copy', onAlt: saveProject, run } });
  else run();
}
export const newDoc = () => guard(() => {
  stop();
  forgetAssets();
  openDoc(newProject({ name: 'Untitled', tempo: 100, key: 'C minor' }));
  locate(0);
});
export function pick(accept, run, multiple) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = accept;
  i.multiple = !!multiple;
  i.onchange = async () => {
    for (const f of i.files) await run(f);
  };
  i.click();
}
const safe = (s) => s.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'project';
export const saveProject = () => saveFile(`${safe(S.doc.name)}.json`, new Blob([JSON.stringify(S.doc)], { type: 'application/json' }));
export async function importFile(f, { track, beat } = {}) {
  const name = f.name.replace(/\.[^.]+$/, '');
  try {
    if (/\.json$/i.test(f.name)) {
      const p = loadProject(JSON.parse(await f.text()));
      guard(() => {
        stop();
        forgetAssets();
        openDoc(p);
        toast(p.warnings ? `Opened, with ${p.warnings.length} thing${p.warnings.length > 1 ? 's' : ''} skipped` : `Opened ${p.name}`);
      });
      return;
    }
    if (/\.midi?$/i.test(f.name)) {
      const m = readMidi(new Uint8Array(await f.arrayBuffer()));
      if (!m.tracks.length) throw new Error('That MIDI file has no notes.');
      edit('import MIDI', (ed) => {
        if (m.tempo && !songEnd(S.doc)) ed.p.tempo = Math.round(m.tempo * 10) / 10;
        for (const t of m.tracks) {
          const s = soundTrack(t.drums ? SOUNDS.studio : SOUNDS['recital-grand']);
          s.sends = s.sends.filter((x) => ed.find(x.bus));
          const n = ed.addTrack({ kind: 'inst', name: t.name, ...s });
          const b = barLen(ed.p);
          const len = Math.ceil(Math.max(...t.notes.map((x) => x.s + x.d)) / b) * b;
          ed.addRegion(n.id, { name: t.name, start: beat ? Math.floor(beat / b) * b : 0, len, clip: len, notes: t.notes });
        }
      });
      toast(`Imported ${m.tracks.length} MIDI track${m.tracks.length > 1 ? 's' : ''}`);
      return;
    }
    if (!(await start())) return;
    const buf = await A.ctx.decodeAudioData(await f.arrayBuffer());
    if (buf.duration > 600) throw new Error('Audio files are limited to ten minutes.');
    const l = buf.getChannelData(0);
    addAudio(name, { l, r: buf.numberOfChannels > 1 ? buf.getChannelData(1) : l, sr: buf.sampleRate }, { track, beat });
    toast(`Imported ${name}`);
  } catch (e) {
    toast(/decode/i.test(e.message) ? `Can't read ${f.name} as audio.` : e.message);
  }
}
/** Put audio in the project as a region. */
export function addAudio(name, audio, { track, beat = 0, color, icon } = {}) {
  let id;
  edit('add audio', (ed) => {
    const a = ed.uid('a');
    ed.p.assets = { ...ed.p.assets, [a]: encodeAsset(name, audio) };
    const beats = ((audio.l.length / audio.sr) * ed.p.tempo) / 60;
    const t = track?.kind === 'audio' ? track : ed.addTrack({ kind: 'audio', name: name.slice(0, 40), icon: icon || 'audio', color: color || 'teal' });
    id = t.id;
    ed.addRegion(t.id, { name, asset: a, start: Math.max(0, beat), len: beats, clip: beats });
  });
  set({ track: id });
}
export async function bounceInPlace(id) {
  const t = trackOf(id);
  const from = Math.min(...t.regions.map((r) => r.start));
  const to = Math.max(...t.regions.map((r) => r.start + r.len));
  set({ dialog: { kind: 'busy', title: `Bouncing ${t.name}` } });
  try {
    const p = { ...S.doc, tracks: S.doc.tracks.map((x) => (x.kind === 'master' ? { ...x, fx: [], vol: 0 } : x.id === id ? { ...x, sends: [], vol: 0, pan: 0, mute: false } : { ...x, mute: true })) };
    const out = await renderJob(p, { from, to, sr: A.ctx?.sampleRate || 44100, solo: [id], tail: 4 }, (v) => set({ progress: v })).promise;
    addAudio(`${t.name} audio`, out, { beat: from, color: t.color, icon: t.icon });
    edit('mute original', (ed) => { ed.track(id).mute = true; }, { merge: 'bounce' });
    toast('Bounced. The original track is muted.');
  } catch (e) {
    toast(e.message);
  }
  set({ dialog: null });
}

export const projectMenu = () => [
  { label: 'New project', icon: 'file', run: newDoc },
  { label: 'Open project file…', icon: 'import', run: () => pick('.json,application/json', importFile) },
  { label: 'Save project file', icon: 'export', key: '⌘S', run: saveProject },
  '-',
  { label: 'Import audio or MIDI…', icon: 'audio', run: () => pick('audio/*,.mid,.midi,.wav,.mp3,.aif,.aiff,.flac,.ogg,.m4a', (f) => importFile(f, { beat: A.pos, track: trackOf() }), true) },
  { label: 'Export audio…', icon: 'export', key: '⌘E', run: () => set({ dialog: { kind: 'export' } }) },
  { label: 'Export MIDI', icon: 'notes', run: exportMidi },
  { head: 'Demo projects' },
  ...Object.entries(DEMOS).map(([id, d]) => ({ label: d.name, note: d.desc, run: () => openDemo(id) })),
  '-',
  { label: 'Project settings…', icon: 'inspector', run: () => set({ dialog: { kind: 'project' } }) },
  { label: 'Keyboard shortcuts', icon: 'keys', key: '?', run: () => set({ dialog: { kind: 'help' } }) },
];
function exportMidi() {
  const tracks = S.doc.tracks.filter((t) => t.inst && t.regions.some((r) => r.notes?.length)).map((t) => {
    const c = compileNotes(t.regions);
    return { name: t.name, drums: t.inst.type === 'drums', notes: Array.from({ length: c.n }, (_, i) => [c.s[i], c.e[i] - c.s[i], c.p[i], c.v[i]]) };
  });
  if (!tracks.length) toast('There are no notes to export.');
  else saveFile(`${safe(S.doc.name)}.mid`, new Blob([midi({ tempo: S.doc.tempo, sig: S.doc.sig, tracks })], { type: 'audio/midi' }));
}
export { safe, wav, zip };

// ---------------------------------------------------------------- audio export
/** what: song | loop | sfx (each effect as its own file); returns files for saving. */
export async function exportAudio({ what, stems, bits, sr, level }, onProgress, keep) {
  const { loudness, peakRms } = await import('../../src/core/analyze.js');
  const p = S.doc;
  const name = safe(p.name);
  const fit = (o) => {
    let g = 1;
    if (level === 'peak') g = Math.pow(10, (-1 - peakRms(o.l, o.r).peak) / 20);
    else if (typeof level === 'number') {
      const pk = peakRms(o.l, o.r).peak;
      g = Math.pow(10, Math.min(level - loudness(o.l, o.r, o.sr).lufs, -1 - pk) / 20);
    }
    if (g !== 1 && Number.isFinite(g)) for (const c of [o.l, o.r]) for (let i = 0; i < c.length; i++) c[i] *= g;
    return o;
  };
  const files = [];
  if (what === 'sfx') {
    const list = p.tracks.filter((t) => t.inst?.type === 'sfx' && t.regions.length);
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      const r = t.regions[0];
      const job = renderJob({ ...p, tracks: p.tracks.map((x) => (x.id === t.id ? { ...x, regions: [r] } : x)) }, { from: r.start, to: r.start + r.len, sr, solo: [t.id], tail: 5 }, (v) => onProgress((i + v) / list.length));
      keep(job);
      const o = fit(trimEnd(await job.promise));
      files.push({ name: `${safe(t.name)}.wav`, data: wav(o.l, o.r, sr, bits) });
    }
    return files;
  }
  const range = what === 'loop' ? { from: p.loop.start, to: p.loop.end, exact: true, tail: 0 } : { from: 0, to: songEnd(p), tail: 8 };
  const job = renderJob(p, { ...range, sr, stems }, onProgress);
  keep(job);
  const o = await job.promise;
  fit(o);
  files.push({ name: `${name}${what === 'loop' ? ' loop' : ''}.wav`, data: wav(o.l, o.r, sr, bits) });
  if (stems) {
    for (const [id, s] of Object.entries(o.stems)) {
      const t = p.tracks.find((x) => x.id === id);
      if (peakRms(s.l, s.r).peak > -80) files.push({ name: `${name} stems/${safe(t.name)}.wav`, data: wav(s.l, s.r, sr, bits) });
    }
  }
  return files;
}
function trimEnd(o) {
  let n = o.l.length;
  while (n > 64 && Math.abs(o.l[n - 1]) < 0.0004 && Math.abs(o.r[n - 1]) < 0.0004) n--;
  n = Math.min(o.l.length, n + Math.round(o.sr * 0.01));
  const l = o.l.slice(0, n);
  const r = o.r.slice(0, n);
  const f = Math.min(n, Math.round(o.sr * 0.006));
  for (let i = 0; i < f; i++) {
    l[n - 1 - i] *= i / f;
    r[n - 1 - i] *= i / f;
  }
  return { ...o, l, r };
}
export async function deliver(files) {
  if (files.length === 1) return saveFile(files[0].name, new Blob([files[0].data], { type: 'audio/wav' }));
  return saveFile(`${safe(S.doc.name)}.zip`, new Blob([zip(files)], { type: 'application/zip' }));
}
export { undo, redo, play, togglePanel, toggleDrawer, defaultKeys, PATCHES, KIT_SOUNDS, SFX, INSTRUMENTS };
