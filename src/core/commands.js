// Everything that can be done to a project, as named commands with schemas.
// The window, the MCP server, the command line and Claude inside the page all call these.
//
// Bars are counted from 1, the way musicians count. Beats inside a region start at 0.
import { INSTRUMENTS, EFFECTS, SYNC, deviceSpec, paramSpec, coerceTo, formatValue, defaults } from './devices.js';
import { Edit, newProject, barLen, barToBeat, beatToBar, normRegion, normInst, autoSpec } from './project.js';
import { parseKey, keyName, useFlats, parseChord, splitChords, voiceChords, parseSteps, stepsToString, parseNotes, noteName, toMidi } from './music.js';
import { GRIDS, playedNotes, songEnd, jitter } from './timing.js';
import { TAPE, ROLE_COLOR } from './palette.js';
import { SOUNDS, KITS, PATCHES, SFX, LOOPS, KIT_SOUNDS, TRIMS, findSound, searchSounds, soundTrack } from '../library/index.js';
import { PADS, PAD_ALIASES } from '../library/kits.js';
import { compileLayer, sfxLength } from '../engine/sfx.js';
import { analyze, describe, contour, describeContour, loudness, peakRms, spectrum, BANDS } from './analyze.js';
import { render } from '../engine/render.js';

const fail = (m) => {
  throw new Error(m);
};
const r2 = (x) => Math.round(x * 100) / 100;
const S = (desc, o = {}) => ({ type: 'string', description: desc, ...o });
const N = (desc, o = {}) => ({ type: 'number', description: desc, ...o });
const B = (desc) => ({ type: 'boolean', description: desc });
const O = (desc, o = {}) => ({ type: 'object', description: desc, ...o });
const A = (desc, items) => ({ type: 'array', description: desc, items });

// ---------------------------------------------------------------- helpers

const PNAME = {
  cutoff: 'cut', resonance: 'res', reso: 'res', threshold: 'thr', makeup: 'gain', release: 'rel', attack: 'att', feedback: 'fb', time: 'sync', wet: 'mix', dry_wet: 'mix', drywet: 'mix', volume: 'level',
  detune: 'det', voices: 'uni', unison: 'uni', glide: 'gl', portamento: 'gl', lowcut: 'hpF', highcut: 'lpF', ceiling: 'ceil', predelay: 'pre', pre_delay: 'pre', damping: 'damp', sidechain: 'side', bitdepth: 'bits', pulsewidth: 'pw',
};
const POLY_ENV = { attack: 'aA', decay: 'aD', sustain: 'aS', release: 'aR', filterenv: 'fenv', filter_env: 'fenv', wave: 'w1', wave1: 'w1', wave2: 'w2', noise: 'noise', vibrato: 'lpi' };

/** Find a parameter by id, label, "group label" or a common synonym. */
export function resolveParam(type, key) {
  if (paramSpec(type, key)) return key;
  const k = String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
  const sp = deviceSpec(type);
  if (!sp) return null;
  if (type === 'poly' && POLY_ENV[k]) return POLY_ENV[k];
  if (PNAME[k] && paramSpec(type, PNAME[k])) return PNAME[k];
  const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const by = sp.params.filter((p) => flat(p.id) === k || flat(p.label) === k || flat((p.group || '') + p.label) === k);
  return by.length ? by[0].id : null;
}
/** Merge friendly params into an existing set; complaints go to `warn`. */
export function mergeParams(type, old, given, warn, ed) {
  const out = { ...old };
  const d = defaults(type);
  for (const [k, v] of Object.entries(given || {})) {
    const id = resolveParam(type, k);
    if (!id) {
      warn.push(`${type} has no parameter "${k}" (it has: ${deviceSpec(type).params.map((p) => p.id).join(', ')})`);
      continue;
    }
    const sp = paramSpec(type, id);
    let val = v;
    if (sp.type === 'track' && v && ed) val = ed.find(v)?.id || warn.push(`no track "${v}" to sidechain from`) && '';
    val = coerceTo(sp, val);
    if (val === d[id]) delete out[id];
    else out[id] = val;
  }
  return out;
}

export const songBars = (p) => Math.ceil(songEnd(p) / barLen(p) - 1e-6);
const at = (p, bar) => (bar === undefined || bar === null ? 0 : Math.max(0, barToBeat(p, +bar)));
const barText = (p, beat) => {
  const b = beatToBar(p, beat);
  return Number.isInteger(r2(b)) ? String(r2(b)) : b.toFixed(2);
};
const span = (p, r) => `bars ${barText(p, r.start)}-${barText(p, r.start + r.len)}${r.len > r.clip + 1e-6 ? ` (loops every ${r2(r.clip / barLen(p))} bar${r.clip / barLen(p) === 1 ? '' : 's'})` : ''}`;

function pattern(q) {
  if (q.swing === undefined && !q.quantize) return undefined;
  let sw = q.swing ?? 0.5;
  if (sw > 1) sw /= 100; // accept 58 as well as 0.58
  return { grid: q.quantize && GRIDS.includes(q.quantize) ? q.quantize : 'off', amt: q.strength ?? 1, swing: Math.min(0.75, Math.max(0.5, sw)), sgrid: q.swing_grid || '1/16' };
}

/** Cut everything on a track between two beats, splitting regions that cross the edges. */
export function clearRange(ed, trackRef, a, b) {
  const t = ed.track(trackRef);
  const out = [];
  let n = 0;
  for (const r of t.regions) {
    const e = r.start + r.len;
    if (e <= a + 1e-6 || r.start >= b - 1e-6) {
      out.push(r);
      continue;
    }
    n++;
    if (r.start < a - 1e-6) out.push(normRegion({ ...splitRegion(r, a, ed.p.tempo)[0] }));
    if (e > b + 1e-6) out.push(normRegion({ ...splitRegion(r, b, ed.p.tempo)[1], id: ed.uid('r') }));
  }
  t.regions = out.sort((x, y) => x.start - y.start);
  return n;
}

/** Split a region at an absolute beat into [left, right]. Loops keep playing the same notes. */
export function splitRegion(r, beat, tempo = 120) {
  const cut = beat - r.start;
  if (cut <= 0 || cut >= r.len) return [r, null];
  const left = { ...r, len: cut };
  const right = { ...r, start: beat, len: r.len - cut };
  if (r.asset) {
    if (r.len <= r.clip + 1e-6) {
      right.clip = r.clip - cut;
      right.offset = (r.offset || 0) + ((cut * 60) / tempo) * Math.pow(2, (r.pitch || 0) / 12);
      left.clip = cut;
      left.fadeOut = 0;
      right.fadeIn = 0;
    }
    return [left, right];
  }
  const phase = cut % r.clip;
  if (r.len <= r.clip + 1e-6) {
    left.clip = cut;
    left.notes = r.notes.filter((n) => n.s < cut - 1e-6).map((n) => ({ ...n, d: Math.min(n.d, cut - n.s) }));
    right.clip = r.clip - cut;
    right.notes = r.notes.filter((n) => n.s >= cut - 1e-6).map((n) => ({ ...n, s: n.s - cut }));
  } else if (phase > 1e-6 && r.clip - phase > 1e-6) {
    // the cut falls inside a repeat: rotate the pattern so the right half carries on in phase
    right.notes = r.notes.map((n) => ({ ...n, s: n.s >= phase - 1e-6 ? n.s - phase : n.s + r.clip - phase }));
    left.clip = Math.min(r.clip, cut);
  }
  return [left, right];
}

/** Level match for a designed effect, by the same measure as the library: loud enough, never over -3 dB. */
export function sfxTrim(inst, fx = []) {
  const p = newProject({ tempo: 60, buses: false });
  p.tracks[0].fx = [];
  const ed = new Edit(p);
  const len = Math.max(0.1, sfxLength(inst.layers) * (inst.params?.speed ?? 1));
  const t = ed.addTrack({ kind: 'inst', inst, fx });
  ed.addRegion(t.id, { start: 0, len: len + 0.1, clip: len + 0.1, notes: [{ p: 60, s: 0, d: len, v: 100 }] });
  const o = render(ed.p, { sr: 32000, tail: 1 });
  const pk = peakRms(o.l, o.r).peak;
  if (pk < -70) return 0;
  return Math.round(Math.min(30, Math.max(-30, Math.min(-13 - loudness(o.l, o.r, o.sr).momentary, -3 - pk))) * 10) / 10;
}

/** Write a region, clearing what was underneath unless told to layer. */
function place(ed, t, reg, layer) {
  if (!layer) clearRange(ed, t.id, reg.start, reg.start + reg.len);
  return ed.addRegion(t.id, reg);
}

function addFromSound(ed, a, warn) {
  let s = null;
  let base;
  if (a.sound && INSTRUMENTS[a.sound] && !SOUNDS[a.sound]) base = { inst: { type: a.sound, params: {} }, sends: [], fx: [], trim: 0, icon: INSTRUMENTS[a.sound].icon, color: ROLE_COLOR[a.sound] || 'coral', sound: '' };
  else {
    s = findSound(a.sound || 'round-bass');
    base = soundTrack(s);
  }
  // sends only go to buses that exist
  base.sends = base.sends.filter((x) => ed.find(x.bus)?.kind === 'bus');
  return ed.addTrack({ kind: 'inst', name: a.name || s?.name || 'Track', ...base });
}

function getTrack(ed, a, warn) {
  const t = a.track && ed.find(a.track);
  if (t) return ed.track(t);
  if (a.sound) return addFromSound(ed, { sound: a.sound, name: a.track }, warn);
  return ed.track(a.track);
}

function applyTrackProps(ed, t, a, warn) {
  if (a.name) t.name = String(a.name).slice(0, 60);
  if (a.volume !== undefined) t.vol = Math.min(12, Math.max(-90, +a.volume));
  if (a.pan !== undefined) {
    const p = +a.pan;
    t.pan = Math.max(-1, Math.min(1, Math.abs(p) > 1 ? p / 100 : p));
  }
  if (a.mute !== undefined) t.mute = !!a.mute;
  if (a.solo !== undefined) t.solo = !!a.solo;
  if (a.color) {
    if (TAPE[a.color] || /^#[0-9a-f]{6}$/i.test(a.color)) t.color = a.color;
    else warn.push(`colours are ${Object.keys(TAPE).join(', ')}`);
  }
  if (a.output) {
    const o = a.output === 'master' ? { id: 'master', kind: 'bus' } : ed.find(a.output);
    if (o?.kind === 'bus' && o.id !== t.id) t.out = o.id;
    else warn.push(`output must be master or a bus`);
  }
  if (a.sends) for (const [bus, lv] of Object.entries(a.sends)) setSend(ed, t, bus, lv, warn);
  if (a.params && t.inst) t.inst = { ...t.inst, params: mergeParams(t.inst.type, t.inst.params, a.params, warn, ed) };
  if (a.pads && t.inst?.type === 'drums') {
    const pads = { ...(t.inst.pads || {}) };
    for (const [k0, v] of Object.entries(a.pads)) {
      const k = PAD_ALIASES[k0] || k0;
      if (!PADS.some((p) => p[0] === k) && !v?.v) {
        warn.push(`no pad "${k0}" (pads: ${PADS.map((p) => p[0]).join(', ')})`);
        continue;
      }
      pads[k] = { ...(pads[k] || {}), ...v };
    }
    t.inst = { ...t.inst, pads };
  }
}

function setSend(ed, t, busRef, lv, warn) {
  const b = ed.find(busRef);
  if (!b || b.kind !== 'bus') {
    warn.push(`no bus "${busRef}" (buses: ${ed.p.tracks.filter((x) => x.kind === 'bus').map((x) => x.id).join(', ') || 'none'})`);
    return;
  }
  const have = t.sends.find((s) => s.bus === b.id);
  if (lv === null || lv === false || lv === 'off') {
    t.sends = t.sends.filter((s) => s.bus !== b.id);
    return;
  }
  const v = Math.min(12, Math.max(-60, +lv));
  t.sends = have ? t.sends.map((s) => (s === have ? { ...s, db: v, on: true } : s)) : [...t.sends, { id: ed.uid('s'), bus: b.id, db: v, on: true, pre: false }];
}

function buildFx(ed, list, warn) {
  return (list || [])
    .map((f) => {
      const o = typeof f === 'string' ? { type: f } : f;
      const type = EFFECTS[o.type] ? o.type : Object.keys(EFFECTS).find((k) => EFFECTS[k].name.toLowerCase() === String(o.type).toLowerCase() || EFFECTS[k].short.toLowerCase() === String(o.type).toLowerCase());
      if (!type) {
        warn.push(`no effect "${o.type}" (effects: ${Object.keys(EFFECTS).join(', ')})`);
        return null;
      }
      const loose = Object.fromEntries(Object.entries(o).filter(([k]) => !['type', 'params', 'on', 'id'].includes(k)));
      return { id: ed.uid('f'), type, on: o.on !== false, params: mergeParams(type, {}, { ...loose, ...o.params }, warn, ed) };
    })
    .filter(Boolean);
}

function findFx(t, ref) {
  const s = String(ref).toLowerCase();
  return t.fx.find((f) => f.id === ref) || t.fx.find((f) => f.type === s || EFFECTS[f.type].name.toLowerCase() === s || EFFECTS[f.type].short.toLowerCase() === s);
}

/** "volume", "pan", "reverb", "cut", "filter.cut" -> automation path. */
export function autoPath(ed, t, target) {
  const s = String(target).trim();
  if (/^(vol|volume|level|fader)$/i.test(s)) return 'vol';
  if (/^pan$/i.test(s)) return 'pan';
  if (/^(send|fx|inst):/.test(s)) return autoSpec(t, s) ? s : null;
  const [head, tail] = s.includes('.') ? s.split('.') : [null, s];
  if (head) {
    if (/^(inst|instrument|synth)$/i.test(head) && t.inst) {
      const p = resolveParam(t.inst.type, tail);
      return p && `inst:${p}`;
    }
    const f = findFx(t, head);
    if (f) {
      const p = resolveParam(f.type, tail);
      return p && `fx:${f.id}:${p}`;
    }
    if (/^sends?$/i.test(head)) {
      const b = ed.find(tail);
      const x = t.sends.find((q) => q.bus === b?.id);
      return x && `send:${x.id}`;
    }
    return null;
  }
  const b = ed.find(s);
  const x = b && t.sends.find((q) => q.bus === b.id);
  if (x) return `send:${x.id}`;
  if (t.inst) {
    const p = resolveParam(t.inst.type, s);
    if (p) return `inst:${p}`;
  }
  for (const f of t.fx) {
    const p = resolveParam(f.type, s);
    if (p) return `fx:${f.id}:${p}`;
  }
  return null;
}

/** Notes back into the notation Claude writes, for reading a region. */
export function notesToText(t, r, p) {
  if (t.inst?.type === 'drums') {
    const step = r.notes.every((n) => Math.abs(n.s * 4 - Math.round(n.s * 4)) < 0.02) ? 0.25 : 0.125;
    const steps = Math.round(r.clip / step);
    if (steps <= 256) {
      const rows = new Map();
      for (const n of r.notes) rows.set(n.p, [...(rows.get(n.p) || []), n]);
      return `grid ${step === 0.25 ? '1/16' : '1/32'}\n` + [...rows].map(([note, ns]) => `    ${(PADS.find((x) => x[1] === note)?.[0] || note).toString().padEnd(8)} ${stepsToString(ns, steps, step)}`).join('\n');
    }
  }
  const fl = useFlats(p.key);
  const list = r.notes.slice(0, 160).map((n) => `[${r2(n.s)},"${noteName(n.p, fl)}",${r2(n.d)},${n.v}]`);
  return `[beat, pitch, length, velocity]\n    ${list.join(' ')}${r.notes.length > 160 ? ` ... ${r.notes.length - 160} more` : ''}`;
}

export function describeTrack(p, t, full) {
  const s = SOUNDS[t.sound];
  const what = t.kind === 'inst' ? (t.inst.type === 'drums' ? `kit ${t.inst.kit}` : `${t.inst.type}${s ? ` "${s.id}"` : ''}`) : t.kind;
  const bits = [`vol ${t.vol.toFixed(1)}`];
  if (t.pan) bits.push(`pan ${t.pan > 0 ? 'R' : 'L'}${Math.round(Math.abs(t.pan) * 100)}`);
  if (t.mute) bits.push('MUTED');
  if (t.solo) bits.push('SOLO');
  if (t.out && t.out !== 'master') bits.push(`out ${t.out}`);
  if (t.fx.length) bits.push(`fx ${t.fx.map((f) => `${f.type}(${f.id}${f.on ? '' : ', off'})`).join(' > ')}`);
  if (t.sends.length) bits.push(`sends ${t.sends.map((x) => `${x.bus} ${x.db}`).join(', ')}`);
  const lanes = Object.keys(t.auto || {});
  if (lanes.length) bits.push(`automation ${lanes.join(', ')}`);
  const L = [`${t.id} "${t.name}" [${what}] ${bits.join(' | ')}`];
  if (full) {
    if (t.inst && Object.keys(t.inst.params).length) L.push(`  instrument ${JSON.stringify(t.inst.params)}`);
    if (t.inst?.pads) L.push(`  pads ${JSON.stringify(t.inst.pads)}`);
    if (t.inst?.layers) L.push(`  layers ${JSON.stringify(t.inst.layers)}`);
    for (const f of t.fx) if (Object.keys(f.params).length) L.push(`  ${f.type}(${f.id}) ${JSON.stringify(f.params)}`);
    for (const [k, a] of Object.entries(t.auto || {})) L.push(`  automation ${k}: ${a.pts.map(([b, v]) => `bar ${barText(p, b)}=${r2(v)}`).join(', ')}`);
  }
  for (const r of t.regions) {
    const ex = [];
    if (r.q?.swing > 0.5) ex.push(`swing ${r.q.swing}`);
    if (r.hum) ex.push(`humanize ${r.hum}`);
    if (r.tr) ex.push(`transpose ${r.tr}`);
    if (r.mute) ex.push('muted');
    L.push(`  ${r.id} "${r.name}" ${span(p, r)}, ${r.asset ? 'audio' : r.notes.length + ' notes'}${ex.length ? ', ' + ex.join(', ') : ''}`);
    if (full && r.notes) L.push('    ' + notesToText(t, r, p));
  }
  return L.join('\n');
}

export function describeProject(p, full) {
  const head = `"${p.name}" | ${p.tempo} BPM | ${p.sig.join('/')} | ${keyName(p.key)} | ${songBars(p) ? `${songBars(p)} bar${songBars(p) === 1 ? '' : 's'} (${((songEnd(p) * 60) / p.tempo).toFixed(1)} s)` : 'empty'}${p.loop.on ? ` | loop bars ${barText(p, p.loop.start)}-${barText(p, p.loop.end)}` : ''}`;
  const mk = p.markers.length ? `\nMarkers: ${p.markers.map((m) => `bar ${barText(p, m.at)} ${m.name}`).join(', ')}` : '';
  return `${head}${mk}\n${p.tracks.map((t) => describeTrack(p, t, full)).join('\n')}`;
}

/** Text docs for one instrument or effect. */
export function describeDevice(type) {
  const sp = deviceSpec(type);
  if (!sp) fail(`No device "${type}". Instruments: ${Object.keys(INSTRUMENTS).join(', ')}. Effects: ${Object.keys(EFFECTS).join(', ')}.`);
  let g = null;
  const L = [`${type}: ${sp.name}. ${sp.desc}`];
  for (const p of sp.params) {
    if (p.group !== g) {
      g = p.group;
      L.push(`[${g}]`);
    }
    const range = p.type === 'enum' ? p.opts.join('|') : p.type === 'switch' ? 'true|false' : p.type === 'track' ? 'track id' : p.type === 'pattern' ? 'x and . steps' : p.unit === '%' ? `${p.min}..${p.max}` : `${p.min}..${p.max}${p.unit ? ' ' + p.unit : ''}`;
    L.push(`  ${p.id} (${p.label}) ${range}, default ${p.type === 'pattern' ? p.def : p.unit === '%' ? p.def : p.type ? p.def || 'none' : formatValue(p, p.def)}${p.desc ? ` - ${p.desc}` : ''}`);
  }
  if (type === 'drums') L.push(`[Per pad, via pads: {kick: {tune, decay, tone, drive, level, pan}}]\n  pads: ${PADS.map((x) => x[0]).join(', ')}`);
  return L.join('\n');
}

export const SFX_GUIDE = `Layer fields (all optional except src). Times in seconds, curves are [[time, value], ...].
src: sine tri saw square fm | noise pink brown crackle | metal hit pluck voice
at: start time | amp: loudness curve 0..1, its last time is the layer's length, e.g. [[0,1],[0.3,0]] | gain: dB
freq: Hz or curve (crackle: clicks per second) | pan: -1..1 or curve
filter: {type: lp lp24 hp hp24 bp, freq: Hz or curve, q}
fm: {ratio, amt: number or curve} | vib: {rate, depth (semitones), shape} | trem: {rate, depth 0..1, shape}   shapes: sine tri saw square random
drive: 0..1 | crush: {bits, rate} | uni: 1..5 with det (cents) | arp: {steps: [semitones], rate (steps per second)}
rep: {n, every, gain (dB per repeat), pitch (st per repeat), jitter 0..1, scatter (random st)}
mat (for hit): marimba vibes glock kalimba musicbox bell tubular steelpan glass wood metal, with decay multiplier
vowel (for voice): 0..4 = a e i o u, or curve
Recipes: laser = saw freq [[0,3800],[.2,180]]; explosion = brown noise with falling lp + sine 95>34 Hz; whoosh = noise through a bp that rises then falls, amp [[0,0],[.15,1],[.35,0]]; UI click = 10 ms bp noise + short sine drop; coin = square with arp; impact = click + body + tail layers.`;

// ---------------------------------------------------------------- commands

const PAT = `Pattern rows, one string per pad: x hit, X accent, o soft, g ghost, 1-9 velocity, d/t/q = 2/3/4 fast hits in the step, . rest. Spaces and | are ignored. Short rows repeat to match the longest. Pads: ${PADS.map((p) => p[0]).join(', ')}.`;
const whereProps = {
  repeat: N('Play the part this many times (it loops). Default 1.'),
  until_bar: N('Instead of repeat: loop until this bar begins.'),
  swing: N('0.5 straight, 0.54-0.58 subtle, 0.6-0.67 heavy. Moves the off-beat sixteenths late.'),
  humanize: N('0..1 small timing and velocity variation. 0.2-0.4 sounds played.'),
  name: S('Region name.'),
  layer: B('true keeps whatever is already there instead of replacing it.'),
  sound: S('If the track does not exist yet, create it with this sound.'),
};
const FXITEM = O('An effect: {type, params}.', { properties: { type: { type: 'string', enum: Object.keys(EFFECTS) }, params: { type: 'object' }, on: { type: 'boolean' } }, required: ['type'] });

function lengthOf(p, a, start, clip) {
  if (a.until_bar !== undefined) return Math.max(clip > 0 ? 0.25 : 0.25, at(p, a.until_bar) - start);
  return clip * Math.max(1, Math.round(a.repeat || 1));
}
const roundBars = (p, beats) => Math.max(1, Math.ceil(beats / barLen(p) - 1e-6)) * barLen(p);

export const COMMANDS = [
  {
    name: 'new_project', group: 'project',
    desc: 'Start a fresh project (reverb and echo buses and a master limiter are included). Replaces the open one; undo brings it back.',
    props: { name: S('Song or pack name.'), tempo: N('BPM.'), key: S('e.g. "F minor", "D dorian".'), time_signature: S('e.g. "4/4", "6/8".') },
    run(ed, a) {
      const sig = /^(\d+)\/(\d+)$/.exec(a.time_signature || '4/4');
      const n = newProject({ name: a.name, tempo: a.tempo, key: a.key, sig: sig ? [+sig[1], +sig[2]] : [4, 4] });
      ed.p = n;
      return `New project ${describeProject(n)}`;
    },
  },
  {
    name: 'set_project', group: 'project', desc: 'Change name, tempo, key, time signature, loop range or section markers.',
    props: {
      name: S('Project name.'), tempo: N('BPM, 20-400.'), key: S('e.g. "A minor".'), time_signature: S('e.g. "3/4".'),
      loop_bars: A('[first bar, end bar] to loop, end not included. Empty array turns looping off.', { type: 'number' }),
      markers: A('Replace all section markers.', O('', { properties: { bar: N('Bar number.'), name: S('Section name.') }, required: ['bar', 'name'] })),
    },
    run(ed, a) {
      const p = ed.p;
      if (a.name) p.name = String(a.name).slice(0, 80);
      if (a.tempo) p.tempo = Math.min(400, Math.max(20, +a.tempo));
      if (a.key) p.key = parseKey(a.key) || fail(`Can't read the key "${a.key}".`);
      const sig = /^(\d+)\/(1|2|4|8|16)$/.exec(a.time_signature || '');
      if (sig) p.sig = [+sig[1], +sig[2]];
      if (a.loop_bars) p.loop = a.loop_bars.length === 2 ? { on: true, start: at(p, a.loop_bars[0]), end: at(p, a.loop_bars[1]) } : { ...p.loop, on: false };
      if (a.markers) p.markers = a.markers.map((m) => ({ id: ed.uid('m'), at: at(p, m.bar), name: String(m.name).slice(0, 40), color: 'chalk' }));
      return describeProject(p).split('\n').slice(0, p.markers.length ? 2 : 1).join('\n');
    },
  },
  {
    name: 'get_project', group: 'project', read: true, desc: 'Read the project: tracks, regions, effects. Give a track for its notes and every setting.',
    props: { track: S('Track id or name for full detail.') },
    run(ed, a) {
      return a.track ? describeTrack(ed.p, ed.find(a.track) || fail(`No track "${a.track}".`), true) : describeProject(ed.p);
    },
  },
  {
    name: 'list_sounds', group: 'sounds', read: true, desc: 'Browse the library. kinds: kits (drums), patches (instruments), sfx (sound effects), loops (ready parts), effects (processors), instruments (raw engines).',
    props: { kind: S('What to list.', { enum: ['kits', 'patches', 'sfx', 'loops', 'effects', 'instruments'] }), query: S('Words to search for, e.g. "dark bell", "lofi", "impact".') },
    run(ed, a) {
      const line = (s) => `${s.id} (${s.cat || s.style}): ${s.desc}`;
      if (a.kind === 'effects') return Object.entries(EFFECTS).map(([k, e]) => `${k} (${e.cat}): ${e.desc}`).join('\n');
      if (a.kind === 'instruments') return Object.entries(INSTRUMENTS).map(([k, e]) => `${k}: ${e.desc}`).join('\n');
      const pool = Object.values(a.kind === 'kits' ? KIT_SOUNDS : a.kind === 'sfx' ? SFX : a.kind === 'loops' ? LOOPS : a.kind === 'patches' ? PATCHES : SOUNDS);
      const list = a.query ? searchSounds(a.query, pool).slice(0, 24) : pool;
      if (!list.length) return `Nothing matches "${a.query}". Leave the query out to see everything.`;
      return list.map(line).join('\n');
    },
  },
  {
    name: 'describe_device', group: 'sounds', read: true, desc: 'Every parameter of an instrument or effect with its range. "sfx" also explains sound-effect layers.',
    props: { type: S('Device type, e.g. poly, comp, reverb, sfx.') }, required: ['type'],
    run: (ed, a) => describeDevice(a.type) + (a.type === 'sfx' ? '\n' + SFX_GUIDE : ''),
  },
  {
    name: 'add_track', group: 'tracks', desc: 'Add a track with a library sound (or a raw instrument type). For a bus, set bus: true and give effects.',
    props: {
      name: S('Track name.'), sound: S('Kit, patch or sfx id, or a plain word like "808", "rhodes", "lofi drums".'), volume: N('dB, 0 is unity. Library sounds are level-matched, so start at 0.'), pan: N('-1 left .. 1 right.'),
      color: S('Tape colour.', { enum: Object.keys(TAPE) }), sends: O('Send levels in dB by bus, e.g. {"reverb": -14, "echo": -20}.'), effects: A('Effects to add after the ones the sound brings.', FXITEM), params: O('Instrument parameters to change.'), pads: O('Drum pads to change, e.g. {"kick": {"tune": -2}}.'), bus: B('Make an effects bus instead.'),
    },
    run(ed, a, warn) {
      let t;
      if (a.bus) t = ed.addTrack({ kind: 'bus', name: a.name || 'Bus', icon: 'bus', color: a.color || 'chalk', id: ed.find(a.name) ? undefined : String(a.name || 'bus').toLowerCase().replace(/[^a-z0-9]+/g, '-') || undefined });
      else t = addFromSound(ed, a, warn);
      applyTrackProps(ed, t, { ...a, name: a.name }, warn);
      if (a.effects?.length) t.fx = [...t.fx, ...buildFx(ed, a.effects, warn)];
      return `Added ${describeTrack(ed.p, t)}`;
    },
  },
  {
    name: 'edit_track', group: 'tracks', desc: 'Change a track: sound, mix settings, instrument parameters, drum pads, order.',
    props: {
      track: S('Track id or name.'), name: S('New name.'), sound: S('Swap to another library sound; notes stay.'), volume: N('dB.'), pan: N('-1..1.'), mute: B('Mute.'), solo: B('Solo.'), color: S('Tape colour.', { enum: Object.keys(TAPE) }),
      output: S('"master" or a bus.'), sends: O('Send levels in dB by bus; null removes one.'), params: O('Instrument parameters, e.g. {"cut": 900, "res": 0.3}.'), pads: O('Drum pads, e.g. {"snare": {"tune": 2, "decay": 0.7, "level": -2}}.'), move: N('Move down (+) or up (-) by this many places.'),
    },
    required: ['track'],
    run(ed, a, warn) {
      const t = ed.track(a.track);
      if (a.sound) {
        if (INSTRUMENTS[a.sound] && !SOUNDS[a.sound]) {
          t.inst = normInst({ type: a.sound });
          t.sound = '';
          t.trim = 0;
        } else {
          const s = findSound(a.sound);
          const b = soundTrack(s);
          t.inst = normInst(b.inst);
          t.sound = b.sound;
          t.trim = b.trim;
          t.icon = b.icon;
          t.fx = b.fx.map((f) => ({ ...f, id: ed.uid('f'), on: true }));
          for (const x of b.sends) if (ed.find(x.bus)?.kind === 'bus' && !t.sends.some((q) => q.bus === x.bus)) setSend(ed, t, x.bus, x.db, warn);
          t.auto = Object.fromEntries(Object.entries(t.auto).filter(([k]) => autoSpec(t, k)));
        }
      }
      applyTrackProps(ed, t, a, warn);
      if (a.move) moveTrack(ed, t, a.move);
      return `Now ${describeTrack(ed.p, t).split('\n')[0]}`;
    },
  },
  {
    name: 'remove_track', group: 'tracks', desc: 'Delete a track or bus.', props: { track: S('Track id or name.') }, required: ['track'],
    run: (ed, a) => `Removed "${ed.removeTrack(a.track).name}".`,
  },
  {
    name: 'write_drums', group: 'notes', desc: `Write a drum part as text. ${PAT}`,
    props: {
      track: S('Drum track id or name.'), bar: N('Bar to start at. Default 1.'),
      pattern: O('Rows by pad, e.g. {"kick": "x...x...x...x...", "snare": "....x.......x...", "hat": "x.o.x.o.x.o.x.oo"}.', { additionalProperties: { type: 'string' } }),
      grid: S('Length of one step. Default 1/16.', { enum: ['1/8', '1/8T', '1/16', '1/16T', '1/32'] }), ...whereProps,
    },
    required: ['track', 'pattern'],
    run(ed, a, warn) {
      const t = getTrack(ed, { sound: 'dusty', ...a }, warn);
      if (t.inst?.type !== 'drums') fail(`"${t.name}" is not a drum track. Use write_notes or write_chords, or add_track with a kit.`);
      const step = SYNC[a.grid || '1/16'] || 0.25;
      const rows = [];
      for (const [k0, str] of Object.entries(a.pattern || {})) {
        const k = PAD_ALIASES[k0.toLowerCase().replace(/[\s_-]/g, '')] || k0.toLowerCase();
        const pad = PADS.find((p) => p[0] === k) || (t.inst.pads?.[k]?.n ? [k, t.inst.pads[k].n] : null);
        if (!pad) {
          warn.push(`no pad "${k0}" (pads: ${PADS.map((p) => p[0]).join(', ')})`);
          continue;
        }
        const s = parseSteps(str);
        if (s.length) rows.push([pad[1], s]);
      }
      if (!rows.length) fail('The pattern is empty.');
      const longest = Math.max(...rows.map(([, s]) => s.length));
      const clip = roundBars(ed.p, longest * step);
      const total = Math.round(clip / step);
      const notes = [];
      for (const [note, s] of rows) {
        for (let base = 0; base < total; base += s.length) {
          for (const h of s.hits) {
            const i = base + h.i;
            if (i >= total) continue;
            for (let k = 0; k < h.n; k++) notes.push({ p: note, s: (i + k / h.n) * step, d: (step / h.n) * 0.9, v: h.n > 1 ? h.v - (h.n - 1 - k) * 7 : h.v });
          }
        }
      }
      const start = at(ed.p, a.bar);
      const len = lengthOf(ed.p, a, start, clip);
      const r = place(ed, t, { name: a.name || t.name, start, clip, len, notes, q: pattern(a), hum: a.humanize || 0 }, a.layer);
      return `Wrote ${r.id} on ${t.id} "${t.name}": ${span(ed.p, r)}, ${notes.length} hits.`;
    },
  },
  {
    name: 'write_notes', group: 'notes', desc: 'Write a bass line, melody or any pitched part. C4 is middle C (60).',
    props: {
      track: S('Track id or name.'), bar: N('Bar to start at. Default 1.'),
      notes: { description: 'Either tuples [[beat, "C3", length, velocity], ...] with beats from 0, or text played in order: "C3:1 Eb3:.5 .:.5 [C4 Eb4 G4]:2@80" (pitch:beats@velocity, "." rests, [..] stacks).', anyOf: [{ type: 'string' }, { type: 'array', items: {} }] },
      bars: N('Length of the part in bars. Default: long enough for the notes.'), quantize: S('Snap note starts.', { enum: GRIDS }), ...whereProps,
    },
    required: ['track', 'notes'],
    run(ed, a, warn) {
      const t = getTrack(ed, a, warn);
      if (!t.inst) fail(`"${t.name}" can't play notes.`);
      const { notes, length } = parseNotes(a.notes);
      if (!notes.length) fail('There are no notes to write.');
      const clip = a.bars ? a.bars * barLen(ed.p) : roundBars(ed.p, length - 0.02);
      const start = at(ed.p, a.bar);
      const late = notes.filter((n) => n.s >= clip - 1e-6).length;
      if (late) warn.push(`${late} notes start after the end of the part (${a.bars} bars) and won't sound`);
      const r = place(ed, t, { name: a.name || t.name, start, clip, len: lengthOf(ed.p, a, start, clip), notes, q: pattern(a), hum: a.humanize || 0 }, a.layer);
      const s = SOUNDS[t.sound];
      const lo = Math.min(...notes.map((n) => n.p));
      const hi = Math.max(...notes.map((n) => n.p));
      if (s && t.inst.type !== 'sfx' && (hi < s.lo - 5 || lo > s.hi + 5)) warn.push(`these notes (${noteName(lo)}-${noteName(hi)}) are outside where ${s.name} sounds best (${noteName(s.lo)}-${noteName(s.hi)})`);
      return `Wrote ${r.id} on ${t.id} "${t.name}": ${span(ed.p, r)}, ${notes.length} notes, ${noteName(lo, useFlats(ed.p.key))} to ${noteName(hi, useFlats(ed.p.key))}.`;
    },
  },
  {
    name: 'write_chords', group: 'notes', desc: 'Write chords by name. Voicings are chosen to move smoothly. Can strum, stab, or arpeggiate, and can write the root notes to a bass track.',
    props: {
      track: S('Track id or name.'), bar: N('Bar to start at. Default 1.'), chords: S('One bar per "|": "Fm9 | Bbm9 Eb7 | Abmaj9". Several chords in a bar share it. Roman numerals follow the project key: "i9 | VImaj7". "-" is silence.'),
      rhythm: S('When to hit, as steps over one bar (or more): "x..x..x." Hits hold until the next one. Leave out for sustained chords.'), gate: N('0..1 how much of each hit is held. Default 0.95.'),
      style: S('Voicing. Default close.', { enum: ['close', 'open', 'drop2', 'shell', 'power', 'spread'] }), low: S('Lowest note, default E3.'), high: S('Highest note, default E5.'),
      strum: N('Milliseconds between strings, 10-30 sounds played.'), arp: S('Arpeggiate instead of playing together.', { enum: ['up', 'down', 'updown', 'random'] }), rate: S('Arpeggio step.', { enum: Object.keys(SYNC).slice(0, 9) }), octaves: N('Arpeggio range, 1-3.'),
      velocity: N('1-127, default 88.'), bass_track: S('Also write chord roots to this track.'), bass_rhythm: S('Steps over one bar for the roots, default holds each chord.'), bass_octave: N('Octave for the roots, default 2.'), ...whereProps,
    },
    required: ['track', 'chords'],
    run(ed, a, warn) {
      const p = ed.p;
      const t = getTrack(ed, a, warn);
      if (!t.inst || t.inst.type === 'drums') fail(`"${t.name}" can't play chords.`);
      const bars = splitChords(a.chords);
      const bl = barLen(p);
      const slots = [];
      bars.forEach((b, i) => b.forEach((c, k) => slots.push({ s: i * bl + (k * bl) / b.length, d: bl / b.length, c: parseChord(c, p.key), name: c })));
      const voiced = voiceChords(slots.map((x) => x.c), { low: toMidi(a.low ?? 'E3') ?? 52, high: toMidi(a.high ?? 'E5') ?? 76, style: a.style || 'close' });
      const clip = bars.length * bl;
      const vel = a.velocity || 88;
      const gate = a.gate ?? 0.95;
      const notes = [];
      const hitsFor = (text) => {
        const st = parseSteps(text);
        const unit = (st.length % 12 === 0 && st.length % 16 !== 0 ? bl / 12 : st.length <= 8 ? bl / st.length : bl / 16);
        const len = st.length * unit;
        const hs = [];
        for (let base = 0; base < clip - 1e-6; base += len) for (const h of st.hits) if (base + h.i * unit < clip - 1e-6) hs.push({ s: base + h.i * unit, v: h.v });
        return hs;
      };
      const slotAt = (b) => slots.findIndex((x) => b >= x.s - 1e-6 && b < x.s + x.d - 1e-6);
      if (a.arp) {
        const step = SYNC[a.rate || '1/16'] || 0.25;
        const oct = Math.min(3, Math.max(1, Math.round(a.octaves || 1)));
        slots.forEach((sl, si) => {
          const v = voiced[si];
          if (!v) return;
          let seq = [];
          for (let o = 0; o < oct; o++) seq.push(...v.map((n) => n + o * 12));
          if (a.arp === 'down') seq.reverse();
          if (a.arp === 'updown') seq = [...seq, ...seq.slice(1, -1).reverse()];
          for (let k = 0; k * step < sl.d - 1e-6; k++) {
            const i = a.arp === 'random' ? Math.floor(((jitter(k + si * 31, 5) + 1) / 2) * seq.length * 0.999) : k % seq.length;
            notes.push({ p: seq[i], s: sl.s + k * step, d: step * gate, v: k % 4 === 0 ? vel + 10 : vel - 4 });
          }
        });
      } else {
        const hs = a.rhythm ? hitsFor(a.rhythm) : slots.map((x) => ({ s: x.s, v: 100 }));
        hs.forEach((h, k) => {
          const si = slotAt(h.s);
          const v = voiced[si];
          if (!v) return;
          // hold to the next hit, but let a chord change cut it
          const next = Math.min(hs[k + 1]?.s ?? clip, a.rhythm ? slots[si].s + slots[si].d : slots[si].s + slots[si].d);
          const gap = a.strum ? ((a.strum / 1000) * p.tempo) / 60 : 0;
          v.forEach((n, j) => notes.push({ p: n, s: h.s + j * gap, d: Math.max(0.05, (next - h.s) * gate - j * gap), v: Math.round((vel * h.v) / 100 + jitter(k * 7 + j, 3) * 3) }));
        });
      }
      const start = at(p, a.bar);
      const len = lengthOf(p, a, start, clip);
      const r = place(ed, t, { name: a.name || t.name, start, clip, len, notes, q: pattern(a), hum: a.humanize || 0 }, a.layer);
      let more = '';
      if (a.bass_track) {
        const b = getTrack(ed, { track: a.bass_track, sound: 'round-bass' }, warn);
        const bo = a.bass_octave ?? 2;
        const hs = a.bass_rhythm ? hitsFor(a.bass_rhythm) : slots.map((x) => ({ s: x.s, v: 100 }));
        const bn = [];
        hs.forEach((h, k) => {
          const sl = slots[slotAt(h.s)];
          if (!sl?.c) return;
          const next = Math.min(hs[k + 1]?.s ?? clip, sl.s + sl.d);
          bn.push({ p: (sl.c.bass ?? sl.c.root) + 12 * (bo + 1), s: h.s, d: (next - h.s) * 0.92, v: h.v });
        });
        const br = place(ed, b, { name: a.name || b.name, start, clip, len, notes: bn, q: pattern(a), hum: a.humanize || 0 }, a.layer);
        more = ` Roots in ${br.id} on "${b.name}".`;
      }
      const fl = useFlats(p.key);
      return `Wrote ${r.id} on ${t.id} "${t.name}": ${span(p, r)}. ${slots.map((x, i) => `${x.name} = ${voiced[i] ? voiced[i].map((n) => noteName(n, fl)).join(' ') : 'rest'}`).join('; ')}.${more}`;
    },
  },
  {
    name: 'add_loop', group: 'notes', desc: 'Drop in a ready-made part from the library (list_sounds kind "loops"). It follows the project key and creates its track if needed.',
    props: { loop: S('Loop id.'), track: S('Existing track; default makes a new one with the loop\'s own sound.'), bar: N('Bar to start at.'), repeat: N('Times to play.'), until_bar: N('Or loop until this bar.') }, required: ['loop'],
    run(ed, a, warn) {
      const l = LOOPS[a.loop] || searchSounds(a.loop, Object.values(LOOPS))[0] || fail(`No loop "${a.loop}".`);
      let t = a.track ? ed.find(a.track) : null;
      t = t ? ed.track(t) : addFromSound(ed, { sound: l.sound, name: a.track }, warn);
      const { key, ...part } = l.part;
      const args = { ...part, track: t.id, bar: a.bar, repeat: a.repeat, until_bar: a.until_bar, name: l.name };
      if (part.pattern) return run(ed, 'write_drums', args, warn);
      if (part.chords) return run(ed, 'write_chords', args, warn);
      // written in C: move by the shortest distance to the project key
      const from = parseKey(key);
      let d = (((ed.p.key.root - from.root) % 12) + 12) % 12;
      if (d > 6) d -= 12;
      const n = parseNotes(part.notes);
      return run(ed, 'write_notes', { ...args, notes: n.notes.map((x) => [x.s, x.p + d, x.d, x.v]), bars: roundBars(ed.p, n.length - 0.02) / barLen(ed.p) }, warn);
    },
  },
  {
    name: 'edit_region', group: 'notes', desc: 'Move, resize, loop, transpose, quantise, swing, humanise, mute or rename a region.',
    props: { region: S('Region id.'), bar: N('Move to this bar.'), bars: N('Total length in bars; longer than the content makes it loop.'), loop_every: N('Length of the content in bars.'), name: S('New name.'), mute: B('Mute.'), transpose: N('Semitones.'), velocity: N('Offset added to every note, -99..99.'), quantize: S('Snap note starts, or "off".', { enum: ['off', ...GRIDS] }), strength: N('0..1 how firmly to snap.'), swing: N('0.5..0.75.'), swing_grid: S('Which notes swing.', { enum: ['1/8', '1/16'] }), humanize: N('0..1.'), gain: N('Audio regions: dB.') },
    required: ['region'],
    run(ed, a) {
      const r = ed.setRegion(a.region, (o) => {
        const c = {};
        if (a.bar !== undefined) c.start = at(ed.p, a.bar);
        if (a.loop_every !== undefined) c.clip = a.loop_every * barLen(ed.p);
        if (a.bars !== undefined) c.len = a.bars * barLen(ed.p);
        if (a.name) c.name = a.name;
        if (a.mute !== undefined) c.mute = !!a.mute;
        if (a.transpose !== undefined) c.tr = a.transpose;
        if (a.velocity !== undefined) c.vel = a.velocity;
        if (a.humanize !== undefined) c.hum = a.humanize;
        if (a.gain !== undefined) c.gain = a.gain;
        if (a.quantize || a.swing !== undefined || a.strength !== undefined || a.swing_grid) {
          const q = o.q || { grid: 'off', amt: 1, swing: 0.5, sgrid: '1/16' };
          c.q = { grid: a.quantize || q.grid, amt: a.strength ?? q.amt, swing: a.swing === undefined ? q.swing : a.swing > 1 ? a.swing / 100 : a.swing, sgrid: a.swing_grid || q.sgrid };
        }
        return c;
      });
      return `${r.id} "${r.name}": ${span(ed.p, r)}.`;
    },
  },
  {
    name: 'copy_region', group: 'notes', desc: 'Copy a region to one or more bars, optionally on another track.', props: { region: S('Region id.'), to_bars: A('Bars to copy to.', { type: 'number' }), track: S('Target track, default the same one.'), layer: B('Keep what is already there.') }, required: ['region', 'to_bars'],
    run(ed, a) {
      const [t0, r] = ed.findRegion(a.region);
      const t = a.track ? ed.track(a.track) : ed.track(t0);
      const ids = a.to_bars.map((b) => place(ed, ed.track(t.id), { ...r, start: at(ed.p, b) }, a.layer).id);
      return `Copied ${r.id} to ${ids.join(', ')} on "${t.name}".`;
    },
  },
  {
    name: 'remove_regions', group: 'notes', desc: 'Delete regions by id.', props: { regions: A('Region ids.', { type: 'string' }) }, required: ['regions'],
    run(ed, a) {
      for (const id of a.regions) ed.removeRegion(id);
      return `Removed ${a.regions.length} region${a.regions.length === 1 ? '' : 's'}.`;
    },
  },
  {
    name: 'copy_bars', group: 'arrange', desc: 'Copy a whole section of the song to another place. Use it to build an arrangement, then change the copy.',
    props: { from_bar: N('First bar of the section.'), to_bar: N('Bar after the section ends.'), at_bar: N('Where to put it.'), times: N('How many copies in a row.'), tracks: A('Only these tracks.', { type: 'string' }) }, required: ['from_bar', 'to_bar', 'at_bar'],
    run(ed, a) {
      const p = ed.p;
      const x = at(p, a.from_bar);
      const y = at(p, a.to_bar);
      const w = y - x;
      if (w <= 0) fail('to_bar must be after from_bar.');
      const only = a.tracks?.map((r) => (ed.find(r) || fail(`No track "${r}".`)).id);
      let n = 0;
      for (const t0 of [...ed.p.tracks]) {
        if (only && !only.includes(t0.id)) continue;
        // take the section as it sounds, cut at its edges
        const cuts = [];
        for (const r of t0.regions) {
          if (r.start + r.len <= x + 1e-6 || r.start >= y - 1e-6) continue;
          let q = r;
          if (q.start < x - 1e-6) q = splitRegion(q, x, p.tempo)[1];
          if (q.start + q.len > y + 1e-6) q = splitRegion(q, y, p.tempo)[0];
          cuts.push(q);
        }
        if (!cuts.length) continue;
        for (let k = 0; k < Math.max(1, a.times || 1); k++) {
          const to = at(p, a.at_bar) + k * w;
          clearRange(ed, t0.id, to, to + w);
          for (const q of cuts) {
            ed.addRegion(t0.id, { ...q, start: to + (q.start - x) });
            n++;
          }
        }
      }
      return `Copied bars ${a.from_bar}-${a.to_bar} to bar ${a.at_bar}${a.times > 1 ? ` x${a.times}` : ''}: ${n} regions. The song is now ${songBars(ed.p)} bars.`;
    },
  },
  {
    name: 'clear_bars', group: 'arrange', desc: 'Empty a range of bars. Regions crossing the edge are cut. Good for breakdowns and drops.', props: { from_bar: N('First bar to clear.'), to_bar: N('Bar after the last one cleared.'), tracks: A('Only these tracks.', { type: 'string' }) }, required: ['from_bar', 'to_bar'],
    run(ed, a) {
      let n = 0;
      for (const t of [...ed.p.tracks]) {
        if (a.tracks && !a.tracks.some((r) => ed.find(r)?.id === t.id)) continue;
        if (t.regions.length) n += clearRange(ed, t.id, at(ed.p, a.from_bar), at(ed.p, a.to_bar));
      }
      return `Cleared bars ${a.from_bar}-${a.to_bar}: ${n} regions changed.`;
    },
  },
  {
    name: 'set_effects', group: 'mix', desc: `Replace a track's effect chain (or add to it). Order matters: signal runs first to last. Types: ${Object.keys(EFFECTS).join(', ')}.`,
    props: { track: S('Track id or name, "master" for the whole mix.'), effects: A('The chain, in order, e.g. [{"type":"eq","params":{"hpOn":true,"hpF":90}},{"type":"comp","params":{"thr":-20,"ratio":4,"side":"Drums"}}].', FXITEM), add: B('true appends instead of replacing.') }, required: ['track', 'effects'],
    run(ed, a, warn) {
      const t = ed.track(a.track);
      const list = buildFx(ed, a.effects, warn);
      t.fx = a.add ? [...t.fx.filter((f) => !(t.kind === 'master' && f.type === 'limiter')), ...list, ...t.fx.filter((f) => t.kind === 'master' && f.type === 'limiter')] : list;
      return `"${t.name}" chain: ${t.fx.map((f) => `${f.type}(${f.id})`).join(' > ') || 'empty'}.`;
    },
  },
  {
    name: 'edit_effect', group: 'mix', desc: 'Change, bypass or remove one effect.', props: { track: S('Track id or name.'), effect: S('Effect id (f12) or type (comp).'), params: O('Parameters to change.'), on: B('false bypasses it.'), remove: B('true deletes it.') }, required: ['track', 'effect'],
    run(ed, a, warn) {
      const t = ed.track(a.track);
      const f = findFx(t, a.effect) || fail(`"${t.name}" has no effect "${a.effect}". It has: ${t.fx.map((x) => `${x.type}(${x.id})`).join(', ') || 'none'}.`);
      if (a.remove) {
        t.fx = t.fx.filter((x) => x !== f);
        return `Removed ${f.type} from "${t.name}".`;
      }
      const n = { ...f, on: a.on === undefined ? f.on : !!a.on, params: mergeParams(f.type, f.params, a.params, warn, ed) };
      t.fx = t.fx.map((x) => (x === f ? n : x));
      return `${f.type}(${f.id}) on "${t.name}": ${n.on ? 'on' : 'bypassed'} ${JSON.stringify(n.params)}`;
    },
  },
  {
    name: 'automate', group: 'mix', desc: 'Move a setting over time: filter sweeps, fades, send throws. Targets: volume, pan, a send ("reverb"), an instrument parameter ("cut"), or an effect parameter ("filter.cut").',
    props: { track: S('Track id or name.'), target: S('What to move.'), points: A('[[bar, value, curve], ...]. Bars may be fractional; curve -1..1 bends the line and is optional.', { type: 'array', items: { type: 'number' } }), clear: B('true removes this automation.') }, required: ['track', 'target'],
    run(ed, a) {
      const t = ed.track(a.track);
      const path = autoPath(ed, t, a.target) || fail(`"${t.name}" has nothing called "${a.target}" to automate. Try volume, pan, ${[...t.sends.map((s) => s.bus), ...(t.inst ? deviceSpec(t.inst.type).params.filter((q) => !q.type).map((q) => q.id) : []), ...t.fx.map((f) => `${f.type}.<param>`)].join(', ')}.`);
      const sp = autoSpec(t, path) || fail(`"${a.target}" can't be automated.`);
      const auto = { ...t.auto };
      if (a.clear || !a.points?.length) {
        delete auto[path];
        t.auto = auto;
        return `Cleared ${sp.label} automation on "${t.name}".`;
      }
      const pts = a.points.map(([b, v, c]) => [at(ed.p, b), Math.min(sp.max, Math.max(sp.min, +v)), ...(c ? [Math.max(-1, Math.min(1, +c))] : [])]).sort((x, y) => x[0] - y[0]);
      auto[path] = { on: true, pts };
      t.auto = auto;
      return `${sp.label} on "${t.name}": ${pts.map(([b, v]) => `bar ${barText(ed.p, b)} ${formatValue({ ...sp, type: undefined }, v)}`).join(' > ')}.`;
    },
  },
  {
    name: 'design_sfx', group: 'sfx', desc: `Build a sound effect from layers and put it on its own track. Call again with the same name to change it.\n${SFX_GUIDE}`,
    props: {
      name: S('What it is, e.g. "Heavy door".'), layers: A('1-24 layers.', O('A layer.', { properties: { src: { type: 'string' } }, required: ['src'] })), bar: N('Where to place it. Default: right after the last sound in the project.'), base: S('Start from a library sfx id; layers then replace its layers if given.'),
      params: O('pitch (st), speed (length x), vary (0..1 per-hit variation), drive, gate (follow note length).'), effects: A('Effects after it, e.g. reverb.', FXITEM), sends: O('Send levels by bus, e.g. {"reverb": -16}.'), volume: N('dB.'),
    },
    required: ['name'],
    run(ed, a, warn) {
      const b = a.base ? findSound(a.base, ['sfx']) : null;
      const old = ed.p.tracks.find((t) => t.kind === 'inst' && t.inst.type === 'sfx' && t.name.toLowerCase() === String(a.name).toLowerCase());
      const layers = a.layers?.length ? a.layers : b?.inst.layers || old?.inst.layers;
      if (!layers?.length) fail('Give at least one layer, or a base sound.');
      layers.forEach((l, i) => {
        if (!l || !['sine', 'tri', 'saw', 'square', 'fm', 'noise', 'pink', 'brown', 'crackle', 'metal', 'hit', 'pluck', 'voice'].includes(l.src)) fail(`Layer ${i + 1} has an unknown src "${l?.src}".`);
        compileLayer(l);
      });
      const len = sfxLength(layers);
      const params = mergeParams('sfx', old?.inst.params || b?.inst.params || {}, a.params, warn, ed);
      let t;
      if (old) {
        t = ed.track(old);
        t.inst = { ...t.inst, layers, params };
        if (a.effects) t.fx = buildFx(ed, a.effects, warn);
      } else {
        const st = b ? soundTrack(b) : { sound: '', fx: [], sends: [], trim: 0, color: 'rose', icon: 'sfx' };
        t = ed.addTrack({ kind: 'inst', name: a.name, ...st, sends: st.sends.filter((x) => ed.find(x.bus)?.kind === 'bus'), inst: { type: 'sfx', params, layers } });
        if (a.effects) t.fx = [...t.fx, ...buildFx(ed, a.effects, warn)];
        const beats = (len * params_speed(params) * ed.p.tempo) / 60;
        const start = a.bar !== undefined ? at(ed.p, a.bar) : Math.ceil(songEnd(ed.p) - 1e-6);
        const L = Math.max(1, Math.ceil(beats));
        ed.addRegion(t.id, { name: a.name, start, clip: L, len: L, notes: [{ p: 60, s: 0, d: Math.max(0.1, beats), v: 100 }] });
        t = ed.track(t.id);
      }
      applyTrackProps(ed, t, { sends: a.sends, volume: a.volume }, warn);
      t.sound = a.layers?.length ? '' : t.sound;
      if (a.layers?.length || a.params || a.effects) t.trim = sfxTrim(t.inst, t.fx);
      return `${old ? 'Updated' : 'Made'} ${t.id} "${t.name}": ${layers.length} layers, ${len.toFixed(2)} s, at bar ${barText(ed.p, t.regions[0]?.start ?? 0)}. Use listen with tracks ["${t.id}"] to check it.`;
    },
  },
  {
    name: 'place_sfx', group: 'sfx', desc: 'Put a library sound effect on the timeline, at bars or at seconds.', props: { sound: S('Sfx id or a word like "whoosh".'), at_bars: A('Bars to place it at.', { type: 'number' }), at_seconds: A('Or times in seconds.', { type: 'number' }), volume: N('dB.'), pan: N('-1..1.'), pitch: N('Semitones.'), end_there: B('true lines up its end with that time instead of its start: use it for risers.') }, required: ['sound'],
    run(ed, a, warn) {
      const s = findSound(a.sound, ['sfx']);
      const have = ed.p.tracks.find((t) => t.sound === s.id && t.kind === 'inst');
      const t = have ? ed.track(have) : addFromSound(ed, { sound: s.id }, warn);
      const params = a.pitch !== undefined ? mergeParams('sfx', t.inst.params, { pitch: a.pitch }, warn, ed) : t.inst.params;
      if (params !== t.inst.params) t.inst = { ...t.inst, params };
      const beats = (sfxLength(t.inst.layers) * params_speed(params) * ed.p.tempo) / 60;
      const times = [...(a.at_bars || []).map((b) => at(ed.p, b)), ...(a.at_seconds || []).map((x) => (x * ed.p.tempo) / 60)];
      if (!times.length) times.push(0);
      const L = Math.max(0.5, Math.ceil(beats * 2) / 2);
      const ids = times.map((x) => ed.addRegion(t.id, { name: s.name, start: Math.max(0, a.end_there ? x - beats : x), clip: L, len: L, notes: [{ p: 60, s: 0, d: Math.max(0.1, beats), v: 100 }] }).id);
      applyTrackProps(ed, ed.track(t.id), { volume: a.volume, pan: a.pan }, warn);
      return `Placed ${s.name} on ${t.id}: ${ids.join(', ')}.`;
    },
  },
  {
    name: 'listen', group: 'hear', read: true, async: true, desc: 'Render and measure: loudness, balance against a typical mix, stereo, timing, and advice. With several tracks you get a level table. With one short sound you get how its pitch and brightness move. This is how you check your work.',
    props: { from_bar: N('First bar, default 1.'), to_bar: N('Bar to stop at.'), tracks: A('Hear only these tracks.', { type: 'string' }) },
    async run(ed, a, warn, env) {
      if (!env?.render) fail('Rendering is not available here.');
      const p = ed.p;
      const only = a.tracks?.map((r) => (ed.find(r) || fail(`No track "${r}".`)).id);
      const from = at(p, a.from_bar ?? 1);
      const sel = only ? p.tracks.filter((t) => only.includes(t.id)) : p.tracks;
      let lo = from;
      let end = 0;
      for (const t of sel) for (const r of t.regions) end = Math.max(end, r.start + r.len);
      const solo1 = sel.length === 1 && sel[0].inst?.type === 'sfx';
      if (solo1 && a.from_bar === undefined && sel[0].regions.length) lo = sel[0].regions[0].start;
      const to = a.to_bar !== undefined ? at(p, a.to_bar) : solo1 ? lo + sel[0].regions[0].len : end || 4;
      if (to <= lo) fail('Nothing to hear there: to_bar must be after from_bar.');
      const out = await env.render(p, { from: lo, to, tail: solo1 ? 4 : 2, stems: !only || only.length > 1, solo: only });
      const kind = sel.every((t) => t.inst?.type === 'sfx') ? 'sfx' : 'mix';
      const an = analyze(out, { tempo: p.tempo, kind });
      env.heard?.(out, an);
      const L = [describe(an, `${only ? sel.map((t) => `"${t.name}"`).join(', ') : 'Full mix'}, bars ${barText(p, lo)}-${barText(p, to)}`)];
      if (kind === 'sfx') L.push(describeContour(contour(out.l, out.r, out.sr)));
      const stems = Object.entries(out.stems || {});
      if (stems.length > 1) {
        L.push('Per track (after its fader):');
        const rows = stems
          .map(([id, s]) => {
            const t = p.tracks.find((x) => x.id === id);
            const l = loudness(s.l, s.r, out.sr);
            if (l.momentary < -60) return null;
            const sp = spectrum(s.l, s.r, out.sr, 2048, 60);
            const top = sp.bands.map((v, i) => [v, BANDS[i][0]]).sort((x, y) => y[0] - x[0]);
            return [l.lufs, `  ${t.id.padEnd(8)} ${t.name.slice(0, 18).padEnd(18)} ${l.lufs.toFixed(1).padStart(6)} LUFS, peak ${peakRms(s.l, s.r).peak.toFixed(1).padStart(5)} dB, mostly ${top[0][1]}${top[1][0] > top[0][0] - 5 ? ' and ' + top[1][1] : ''}`];
          })
          .filter(Boolean)
          .sort((x, y) => y[0] - x[0]);
        L.push(...rows.map((x) => x[1]));
      }
      return L.join('\n');
    },
  },
];

const params_speed = (p) => p?.speed ?? 1;
const BY = new Map(COMMANDS.map((c) => [c.name, c]));

function moveTrack(ed, t, by) {
  const T = ed.p.tracks;
  const i = T.indexOf(t);
  const same = T.map((x, k) => [x, k]).filter(([x]) => (t.kind === 'bus' ? x.kind === 'bus' : x.kind === 'inst' || x.kind === 'audio'));
  const pos = same.findIndex(([x]) => x === t);
  const to = same[Math.min(same.length - 1, Math.max(0, pos + Math.round(by)))][1];
  T.splice(i, 1);
  T.splice(to, 0, t);
}

function run(ed, name, args, warn, env) {
  const c = BY.get(name) || fail(`No command "${name}". Commands: ${COMMANDS.map((x) => x.name).join(', ')}.`);
  for (const k of c.required || []) if (args?.[k] === undefined || args[k] === null || args[k] === '') fail(`${name} needs "${k}": ${c.props[k].description}`);
  for (const k of Object.keys(args || {})) if (!c.props[k]) warn.push(`${name} ignores "${k}" (it takes: ${Object.keys(c.props).join(', ')})`);
  return c.run(ed, args || {}, warn, env);
}

/** Run one command. Returns {project, text, touched}. The project passed in is never changed. */
export async function runCommand(project, name, args, env) {
  const ed = new Edit(project);
  const warn = [];
  ed.warn = warn;
  const text = await run(ed, name, args, warn, env);
  const read = BY.get(name).read;
  return { project: read ? project : ed.p, text: text + (warn.length ? `\nNote: ${[...new Set(warn)].join('; ')}.` : ''), touched: read ? [] : [...ed.touched] };
}
/** Same, for commands that never wait (everything but listen). */
export function runSync(project, name, args) {
  const ed = new Edit(project);
  const warn = [];
  ed.warn = warn;
  const text = run(ed, name, args, warn);
  return { project: ed.p, text, touched: [...ed.touched], warn };
}

/** JSON Schema for a command, for MCP and the Claude API. */
export const schemaFor = (c) => ({ type: 'object', properties: c.props, ...(c.required?.length ? { required: c.required } : {}) });
export const command = (name) => BY.get(name);
export { playedNotes, KITS, TRIMS };
