// Window state. `doc` is the project (never mutated); everything else is how you are looking at it.
import { useState, useEffect, useRef } from './vendor/preact-htm.js';
import { newProject, Edit, diffProject, applyPatch, barLen } from '../src/core/project.js';
import { runSync } from '../src/core/commands.js';
import { SYNC } from '../src/core/devices.js';

const subs = new Set();
export const S = {
  doc: newProject({ name: 'Untitled' }),
  past: [],
  future: [],
  track: null, // selected track id
  regions: [], // selected region ids
  editing: null, // region id open in the editors
  panels: { browser: true, inspector: true, claude: false },
  drawer: 'mixer', // mixer | notes | steps | sound | null
  drawerH: 392,
  tool: 'pointer',
  snap: 'auto',
  zoom: 26, // px per beat
  rowH: 64,
  follow: true,
  autoView: false,
  windows: [], // plug-in windows {key, track, fx, x, y, z}
  keys: null, // on-screen keyboard {x, y}
  menu: null,
  dialog: null,
  toast: null,
  playing: false,
  recording: false,
  click: false,
  countIn: true,
  ready: false, // audio running
  browserTab: 'patches',
  claude: { log: [], busy: false, available: null },
  flash: {}, // ids Claude just touched -> time
  link: null, // live server state: null | 'on' | 'lost'
  phone: false,
  view: 'tracks', // phone view
};
let queued = false;
export function set(patch) {
  Object.assign(S, typeof patch === 'function' ? patch(S) : patch);
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    for (const f of [...subs]) f();
  });
}
export const subscribe = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};

const same = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.is(a[x], b[x]));
};
/** Re-render only when the selected slice changes. */
export function use(sel) {
  const [, tick] = useState(0);
  const r = useRef();
  const f = useRef(sel);
  f.current = sel;
  const v = sel(S);
  if (!same(r.current, v)) r.current = v;
  useEffect(
    () =>
      subscribe(() => {
        const n = f.current(S);
        if (!same(r.current, n)) {
          r.current = n;
          tick((x) => x + 1);
        }
      }),
    [],
  );
  return r.current;
}

// ---------------------------------------------------------------- editing
const listeners = new Set();
/** Called with (before, after, origin) on every change to the project. */
export const onDoc = (f) => listeners.add(f);

export function commit(doc, label, { merge, by = 'you', origin = 'local', touched } = {}) {
  const before = S.doc;
  if (doc === before) return;
  const last = S.past[S.past.length - 1];
  const now = performance.now();
  if (merge && last?.merge === merge && now - last.t < 1200) last.t = now;
  else {
    S.past.push({ doc: before, label, merge, by, t: now });
    if (S.past.length > 200) S.past.shift();
  }
  apply(doc, origin);
  S.future = [];
  if (touched?.length) flash(touched);
}
function apply(doc, origin) {
  const before = S.doc;
  const ids = new Set(doc.tracks.map((t) => t.id));
  const regs = new Set(doc.tracks.flatMap((t) => t.regions.map((r) => r.id)));
  const track = ids.has(S.track) ? S.track : doc.tracks.find((t) => t.kind !== 'master')?.id || null;
  const regions = S.regions.filter((r) => regs.has(r));
  set({
    doc, track, regions: regions.length === S.regions.length ? S.regions : regions,
    editing: regs.has(S.editing) ? S.editing : null,
    windows: S.windows.filter((w) => {
      const t = doc.tracks.find((x) => x.id === w.track);
      return t && (w.fx === 'inst' ? t.inst : t.fx.some((f) => f.id === w.fx));
    }),
  });
  for (const f of listeners) f(before, doc, origin);
}

/** Change the project. `fn` gets a copy-on-write Edit; return false to cancel. */
export function edit(label, fn, opts = {}) {
  const ed = new Edit(S.doc);
  const r = fn(ed);
  if (r === false) return r;
  commit(ed.p, label, opts);
  return r;
}
/** Run a named command as the person at the window. */
export function cmd(name, args, label) {
  try {
    const r = runSync(S.doc, name, args);
    commit(r.project, label || name.replace(/_/g, ' '));
    return r;
  } catch (e) {
    toast(e.message);
    return null;
  }
}
export function undo() {
  const p = S.past.pop();
  if (!p) return;
  S.future.push({ doc: S.doc, label: p.label, by: p.by });
  apply(p.doc, 'local');
  toast(`Undid ${p.label}`);
}
export function redo() {
  const n = S.future.pop();
  if (!n) return;
  S.past.push({ doc: S.doc, label: n.label, by: n.by, t: 0 });
  apply(n.doc, 'local');
  toast(`Redid ${n.label}`);
}
/** Open a different project; history starts again. */
export function openDoc(doc, { keepView, origin = 'local' } = {}) {
  S.past = [];
  S.future = [];
  apply(doc, origin);
  const first = doc.tracks.find((t) => t.kind === 'inst') || doc.tracks[0];
  set({ track: first?.id || null, regions: [], editing: null, windows: [], ...(keepView ? {} : {}) });
}
/** A change made elsewhere (Claude, another window). It can be undone like any other. */
export function remote(patch, { by = 'claude', label = 'Claude\'s change', touched } = {}) {
  commit(applyPatch(S.doc, patch), label, { by, origin: 'remote', touched });
}
export { diffProject };

// ---------------------------------------------------------------- small things
let toastT = 0;
export function toast(text, ms = 2600) {
  clearTimeout(toastT);
  set({ toast: text });
  toastT = setTimeout(() => set({ toast: null }), ms);
}
/** Outline things Claude just touched, briefly. */
export function flash(ids) {
  const t = performance.now();
  const f = { ...S.flash };
  for (const id of ids) f[id] = t;
  set({ flash: f });
  setTimeout(() => {
    const n = Object.fromEntries(Object.entries(S.flash).filter(([, x]) => performance.now() - x < 2600));
    set({ flash: n });
  }, 2700);
}

export const trackOf = (id = S.track) => S.doc.tracks.find((t) => t.id === id);
export function regionOf(id) {
  for (const t of S.doc.tracks) {
    const r = t.regions.find((x) => x.id === id);
    if (r) return [t, r];
  }
  return [null, null];
}

/** Snap a beat for the current setting. In auto, finer as you zoom in. */
export function snapStep(px = S.zoom) {
  if (S.snap === 'off') return 0;
  if (S.snap === 'bar') return barLen(S.doc);
  if (S.snap !== 'auto') return SYNC[S.snap] || 0.25;
  const bar = barLen(S.doc);
  for (const s of [0.0625, 0.125, 0.25, 0.5, 1, bar]) if (s * px >= 13) return s;
  return bar;
}
export const snapTo = (beat, step = snapStep()) => (step ? Math.round(beat / step) * step : Math.round(beat * 960) / 960);
export const snapDown = (beat, step = snapStep()) => (step ? Math.floor(beat / step + 1e-6) * step : beat);

export function openWindow(track, fx, at) {
  const key = `${track}/${fx}`;
  const have = S.windows.find((w) => w.key === key);
  const z = Math.max(0, ...S.windows.map((w) => w.z)) + 1;
  if (have) set({ windows: S.windows.map((w) => (w === have ? { ...w, z } : w)) });
  else {
    const n = S.windows.length;
    set({ windows: [...S.windows, { key, track, fx, x: at?.x ?? 300 + ((n * 34) % 260), y: at?.y ?? 84 + ((n * 30) % 200), z }] });
  }
}
export const closeWindow = (key) => set({ windows: S.windows.filter((w) => w.key !== key) });
/** Opened on purpose, so the text box may take the keyboard. */
export function openClaude() {
  S.wantAsk = true;
  if (!S.panels.claude) set({ panels: { ...S.panels, claude: true } });
}
export const togglePanel = (k) => set({ panels: { ...S.panels, [k]: !S.panels[k] } });
export const toggleDrawer = (k) => set({ drawer: S.drawer === k ? null : k });
