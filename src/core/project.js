// The project: plain JSON, never mutated in place.
//
// {format, name, tempo, sig:[4,4], key:{root,scale}, loop:{on,start,end}, markers:[{id,at,name,color}],
//  tracks:[{id, kind: inst|audio|bus|master, name, color, icon, sound,
//           inst:{type, params, kit?, pads?, layers?, asset?},
//           fx:[{id,type,on,params}], sends:[{id,bus,db,on,pre}], out, vol, pan, mute, solo,
//           trim: level match from the sound library, applied after the effects,
//           auto:{path:{on,pts:[[beat,value,curve]]}},
//           regions:[{id,name,start,len,clip,notes:[{p,s,d,v}],q,hum,tr,vel,mute}
//                  | {id,name,start,len,clip,asset,offset,gain,fadeIn,fadeOut,pitch,reverse}]}],
//  assets:{id:{name,sr,ch,n,data}}, seq}
//
// Time is in beats (quarter notes) from 0. `clip` is the length of the content, `len` the length on
// the timeline: len > clip means the region loops.
import { deviceSpec, coerce, INSTRUMENTS, EFFECTS, defaults } from './devices.js';
import { parseKey } from './music.js';
import { COLORS } from './palette.js';

export const FORMAT = 'claude-daw/1';
const num = (x, d, a = -Infinity, b = Infinity) => (Number.isFinite(+x) && x !== null && x !== '' ? Math.min(b, Math.max(a, +x)) : d);
const str = (x, d, n = 80) => (typeof x === 'string' && x.trim() ? x.slice(0, n) : d);
const round6 = (x) => Math.round(x * 1e6) / 1e6;

export const barLen = (p) => (p.sig[0] * 4) / p.sig[1];
/** 1-based bar number (may be fractional) to beats, and back. */
export const barToBeat = (p, bar) => round6((bar - 1) * barLen(p));
export const beatToBar = (p, beat) => beat / barLen(p) + 1;

export function newProject(o = {}) {
  const p = {
    format: FORMAT,
    name: str(o.name, 'Untitled'),
    tempo: num(o.tempo, 120, 20, 400),
    sig: o.sig || [4, 4],
    key: parseKey(o.key) || { root: 0, scale: 'minor' },
    loop: { on: false, start: 0, end: 16 },
    markers: [],
    tracks: [],
    assets: {},
    seq: 10,
  };
  if (o.buses !== false) {
    p.tracks.push(
      normTrack({ id: 'reverb', kind: 'bus', name: 'Reverb', icon: 'reverb', color: 'chalk', fx: [{ id: 'f1', type: 'reverb', params: { type: 'plate', decay: 1.9, mix: 1, pre: 14 } }] }),
      normTrack({ id: 'echo', kind: 'bus', name: 'Echo', icon: 'delay', color: 'chalk', fx: [{ id: 'f2', type: 'delay', params: { sync: '1/8D', fb: 0.42, mix: 1 } }] }),
    );
  }
  p.tracks.push(normTrack({ id: 'master', kind: 'master', name: 'Master', icon: 'master', color: 'chalk', fx: [{ id: 'f3', type: 'limiter', params: { ceil: -1 } }] }));
  return p;
}

/** Keep only known params, inside their range. Collects complaints in `warn`. */
export function normParams(type, params, warn) {
  const out = {};
  const d = defaults(type);
  for (const [k, v] of Object.entries(params || {})) {
    const c = coerce(type, k, v);
    if (c === undefined) warn?.push(`${type} has no parameter "${k}"`);
    else if (c !== d[k]) out[k] = c;
  }
  return out;
}

export function normInst(i, warn) {
  if (!i || !INSTRUMENTS[i.type]) {
    if (i) warn?.push(`unknown instrument "${i.type}"`);
    return { type: 'poly', params: {} };
  }
  const o = { type: i.type, params: normParams(i.type, i.params, warn) };
  if (i.type === 'drums') {
    o.kit = str(i.kit, 'dusty');
    if (i.pads && Object.keys(i.pads).length) o.pads = i.pads;
  }
  if (i.type === 'sfx') o.layers = Array.isArray(i.layers) ? i.layers.slice(0, 24) : [];
  if (i.type === 'sampler') o.asset = i.asset || '';
  return o;
}

export function normFx(f, id, warn) {
  if (!EFFECTS[f?.type]) {
    warn?.push(`unknown effect "${f?.type}"`);
    return null;
  }
  return { id: f.id || id, type: f.type, on: f.on !== false, params: normParams(f.type, f.params, warn) };
}

export function normNote(n) {
  return { p: Math.round(num(n.p, 60, 0, 127)), s: round6(num(n.s, 0, 0)), d: round6(num(n.d, 0.25, 0.01)), v: Math.round(num(n.v, 100, 1, 127)) };
}

export function normRegion(r, id) {
  const clip = num(r.clip ?? r.len, 4, 0.0625);
  const o = { id: r.id || id, name: str(r.name, r.asset ? 'Audio' : 'Region'), start: round6(num(r.start, 0, 0)), len: round6(num(r.len, clip, 0.0625)), clip: round6(clip) };
  if (r.mute) o.mute = true;
  if (r.asset) {
    Object.assign(o, { asset: r.asset, offset: num(r.offset, 0, 0), gain: num(r.gain, 0, -60, 24), fadeIn: num(r.fadeIn, 0, 0), fadeOut: num(r.fadeOut, 0, 0), pitch: num(r.pitch, 0, -24, 24) });
    if (r.reverse) o.reverse = true;
  } else {
    o.notes = (Array.isArray(r.notes) ? r.notes : []).map(normNote).sort((a, b) => a.s - b.s || a.p - b.p);
    if (r.q) o.q = { grid: r.q.grid || 'off', amt: num(r.q.amt, 1, 0, 1), swing: num(r.q.swing, 0.5, 0.5, 0.75), sgrid: r.q.sgrid || '1/16' };
    if (r.hum) o.hum = num(r.hum, 0, 0, 1);
    if (r.tr) o.tr = Math.round(num(r.tr, 0, -48, 48));
    if (r.vel) o.vel = Math.round(num(r.vel, 0, -99, 99));
  }
  return o;
}

export function normTrack(t, ctx = {}) {
  const kind = ['inst', 'audio', 'bus', 'master'].includes(t.kind) ? t.kind : 'inst';
  const id = () => (ctx.uid ? ctx.uid() : 'x' + Math.random().toString(36).slice(2, 8));
  const o = {
    id: t.id || 't' + id(), kind, name: str(t.name, 'Track'), color: t.color || COLORS[0], icon: str(t.icon, kind === 'inst' ? 'synth' : kind), sound: t.sound || '',
    trim: num(t.trim, 0, -40, 40), vol: num(t.vol, 0, -90, 12), pan: num(t.pan, 0, -1, 1), mute: !!t.mute, solo: !!t.solo,
    fx: (t.fx || []).map((f) => normFx(f, 'f' + id(), ctx.warn)).filter(Boolean),
    sends: (t.sends || []).filter((s) => s && s.bus).map((s) => ({ id: s.id || 's' + id(), bus: s.bus, db: num(s.db, -12, -90, 12), on: s.on !== false, pre: !!s.pre })),
    auto: t.auto && typeof t.auto === 'object' ? t.auto : {},
    regions: (t.regions || []).map((r) => normRegion(r, 'r' + id())),
  };
  if (kind === 'inst') o.inst = normInst(t.inst || { type: 'poly' }, ctx.warn);
  if (kind !== 'master') o.out = t.out || 'master';
  return o;
}

/** Load any JSON that claims to be a project; repairs what it can. */
export function loadProject(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tracks)) throw new Error('This file is not a Claude DAW project.');
  const warn = [];
  let seq = num(raw.seq, 100);
  const ctx = { warn, uid: () => ++seq };
  const p = {
    format: FORMAT, name: str(raw.name, 'Untitled'), tempo: num(raw.tempo, 120, 20, 400),
    sig: Array.isArray(raw.sig) && raw.sig.length === 2 ? [num(raw.sig[0], 4, 1, 32) | 0, [1, 2, 4, 8, 16].includes(+raw.sig[1]) ? +raw.sig[1] : 4] : [4, 4],
    key: parseKey(raw.key) || { root: 0, scale: 'minor' },
    loop: { on: !!raw.loop?.on, start: num(raw.loop?.start, 0, 0), end: num(raw.loop?.end, 16, 0) },
    markers: (raw.markers || []).map((m) => ({ id: m.id || 'm' + ctx.uid(), at: num(m.at, 0, 0), name: str(m.name, 'Marker'), color: m.color || 'chalk' })),
    tracks: raw.tracks.map((t) => normTrack(t, ctx)), assets: raw.assets && typeof raw.assets === 'object' ? raw.assets : {}, seq: 0,
  };
  if (!p.tracks.some((t) => t.kind === 'master')) p.tracks.push(newProject({ buses: false }).tracks[0]);
  // unique ids
  const seen = new Set();
  for (const t of p.tracks) {
    if (seen.has(t.id)) t.id = 't' + ctx.uid();
    seen.add(t.id);
    for (const r of t.regions) {
      if (seen.has(r.id)) r.id = 'r' + ctx.uid();
      seen.add(r.id);
    }
  }
  p.seq = seq;
  p.warnings = warn.length ? [...new Set(warn)] : undefined;
  return p;
}

/** Copy-on-write editing: clone only what changes, so undo and syncing stay cheap. */
export class Edit {
  constructor(project) {
    this.p = { ...project, tracks: [...project.tracks] };
    this.own = new Set();
    this.touched = new Set();
  }
  uid(prefix) {
    this.p.seq = (this.p.seq || 0) + 1;
    return prefix + this.p.seq;
  }
  /** Find by id, exact name, then loose name. */
  find(ref) {
    const s = String(ref ?? '').trim();
    const l = s.toLowerCase();
    const T = this.p.tracks;
    return T.find((t) => t.id === s) || T.find((t) => t.name.toLowerCase() === l) || T.find((t) => l.length > 1 && t.name.toLowerCase().includes(l));
  }
  /** A track that is safe to change. */
  track(ref) {
    const t = typeof ref === 'object' ? ref : this.find(ref);
    if (!t) throw new Error(`No track called "${ref}". Tracks: ${this.p.tracks.map((x) => `${x.id} (${x.name})`).join(', ')}`);
    if (this.own.has(t)) return t;
    const c = { ...t };
    this.p.tracks[this.p.tracks.indexOf(t)] = c;
    this.own.add(c);
    this.touched.add(c.id);
    return c;
  }
  addTrack(t, before) {
    const n = normTrack({ ...t, id: t.id || this.uid('t') }, { uid: () => ++this.p.seq, warn: this.warn });
    const T = this.p.tracks;
    // instruments go above the buses, the master stays last
    let at = before ? T.findIndex((x) => x.id === before) : -1;
    if (at < 0) {
      at = T.findIndex((x) => x.kind === 'master' || (x.kind === 'bus' && n.kind !== 'bus'));
      if (at < 0) at = T.length;
    }
    T.splice(at, 0, n);
    this.own.add(n);
    this.touched.add(n.id);
    return n;
  }
  removeTrack(ref) {
    const t = this.find(ref);
    if (!t) throw new Error(`No track called "${ref}".`);
    if (t.kind === 'master') throw new Error('The master track cannot be removed.');
    this.p.tracks = this.p.tracks.filter((x) => x !== t);
    for (const o of [...this.p.tracks]) {
      if (o.out === t.id || o.sends.some((s) => s.bus === t.id) || o.fx.some((f) => f.params.side === t.id)) {
        const c = this.track(o);
        if (c.out === t.id) c.out = 'master';
        c.sends = c.sends.filter((s) => s.bus !== t.id);
        c.fx = c.fx.map((f) => (f.params.side === t.id ? { ...f, params: { ...f.params, side: '' } } : f));
      }
    }
    return t;
  }
  /** [track, region] for a region id. */
  findRegion(id) {
    for (const t of this.p.tracks) {
      const r = t.regions.find((x) => x.id === id);
      if (r) return [t, r];
    }
    throw new Error(`No region "${id}".`);
  }
  setRegion(id, change) {
    const [t0, r] = this.findRegion(id);
    const t = this.track(t0);
    const n = normRegion({ ...r, ...(typeof change === 'function' ? change(r) : change) });
    t.regions = t.regions.map((x) => (x.id === id ? n : x));
    this.touched.add(id);
    return n;
  }
  addRegion(trackRef, r) {
    const t = this.track(trackRef);
    const n = normRegion({ ...r, id: this.uid('r') });
    t.regions = [...t.regions, n].sort((a, b) => a.start - b.start);
    this.touched.add(n.id);
    return n;
  }
  removeRegion(id) {
    const [t0] = this.findRegion(id);
    const t = this.track(t0);
    t.regions = t.regions.filter((x) => x.id !== id);
  }
  setFx(trackRef, fxId, change) {
    const t = this.track(trackRef);
    t.fx = t.fx.map((f) => (f.id === fxId ? { ...f, ...change } : f));
  }
}

/** What changed between two versions, by reference. Null when nothing did. */
export function diffProject(a, b) {
  if (a === b) return null;
  const d = {};
  for (const k of ['name', 'tempo', 'sig', 'key', 'loop', 'markers', 'seq']) if (a[k] !== b[k]) d[k] = b[k];
  const old = new Map(a.tracks.map((t) => [t.id, t]));
  const ch = b.tracks.filter((t) => old.get(t.id) !== t);
  if (ch.length) d.tracks = ch;
  const oa = a.tracks.map((t) => t.id).join();
  const ob = b.tracks.map((t) => t.id);
  if (oa !== ob.join()) d.order = ob;
  if (a.assets !== b.assets) {
    d.assets = {};
    for (const k of Object.keys(b.assets)) if (a.assets[k] !== b.assets[k]) d.assets[k] = b.assets[k];
    for (const k of Object.keys(a.assets)) if (!b.assets[k]) d.assets[k] = null;
  }
  return Object.keys(d).length ? d : null;
}
export function applyPatch(p, d) {
  const n = { ...p };
  for (const k of ['name', 'tempo', 'sig', 'key', 'loop', 'markers', 'seq']) if (d[k] !== undefined) n[k] = d[k];
  if (d.tracks || d.order) {
    const m = new Map(p.tracks.map((t) => [t.id, t]));
    for (const t of d.tracks || []) m.set(t.id, t);
    n.tracks = (d.order || p.tracks.map((t) => t.id)).map((id) => m.get(id)).filter(Boolean);
  }
  if (d.assets) {
    n.assets = { ...p.assets };
    for (const [k, v] of Object.entries(d.assets)) {
      if (v) n.assets[k] = v;
      else delete n.assets[k];
    }
  }
  return n;
}

/** Label and spec for an automation path such as "vol", "send:s4", "fx:f2:cut", "inst:cut". */
export function autoSpec(track, path) {
  const [kind, id, param] = path.split(':');
  if (kind === 'vol') return { label: 'Volume', min: -60, max: 6, def: 0, unit: 'dB', get: (t) => t.vol };
  if (kind === 'pan') return { label: 'Pan', min: -1, max: 1, def: 0, unit: 'pan', get: (t) => t.pan };
  if (kind === 'send') {
    const s = track.sends.find((x) => x.id === id);
    return s && { label: `Send ${s.bus}`, min: -60, max: 6, def: -12, unit: 'dB', get: (t) => t.sends.find((x) => x.id === id)?.db ?? -60 };
  }
  if (kind === 'inst' && track.inst) {
    const sp = deviceSpec(track.inst.type);
    const q = sp.params.find((x) => x.id === id);
    return q && !q.type && { ...q, label: `${sp.short}: ${q.group && q.group !== q.label ? q.group + ' ' : ''}${q.label}`, get: (t) => t.inst.params[id] ?? q.def };
  }
  if (kind === 'fx') {
    const f = track.fx.find((x) => x.id === id);
    const sp = f && deviceSpec(f.type);
    const q = sp?.params.find((x) => x.id === param);
    return q && !q.type && { ...q, label: `${sp.short}: ${q.label}`, get: (t) => t.fx.find((x) => x.id === id)?.params[param] ?? q.def };
  }
  return null;
}
