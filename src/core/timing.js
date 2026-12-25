// When notes actually sound. Used by the engine to play and by the UI to draw,
// so what you see is what you hear.
import { SYNC } from './devices.js';

export const GRIDS = ['1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'];

/** Small repeatable random number for note i: -1..1 */
export function jitter(i, salt = 0) {
  let x = Math.imul(i + 1 + salt * 7919, 0x9e3779b1) ^ 0x5bf03635;
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  return ((x >>> 0) / 4294967296) * 2 - 1;
}

/** Stretch time inside each pair of grid steps so the off-beats land late. swing 0.5..0.75 */
export function swingWarp(t, step, swing) {
  if (!(swing > 0.5005)) return t;
  const pair = step * 2;
  const k = Math.floor(t / pair + 1e-9);
  const x = t - k * pair;
  const mid = pair * swing;
  return k * pair + (x < step ? (x / step) * mid : mid + ((x - step) / step) * (pair - mid));
}

/** Notes of one pass through a region, after quantise, swing, humanise, transpose and velocity. */
export function playedNotes(region) {
  const { notes = [], clip, q, hum = 0, tr = 0, vel = 0 } = region;
  const grid = q && q.grid && q.grid !== 'off' ? SYNC[q.grid] : 0;
  const amt = q?.amt ?? 1;
  const swing = q?.swing ?? 0.5;
  const sstep = SYNC[q?.sgrid || '1/16'] || 0.25;
  const out = [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.s >= clip - 1e-6 || n.s < -1e-6) continue;
    let s = n.s;
    if (grid) s += (Math.round(s / grid) * grid - s) * amt;
    const e0 = s + n.d;
    s = swingWarp(s, sstep, swing);
    let e = swingWarp(e0, sstep, swing);
    let v = n.v + vel;
    if (hum > 0) {
      const id = Math.round(n.s * 96) * 131 + n.p;
      const dt = jitter(id, 1) * hum * 0.03;
      s = Math.max(0, s + dt);
      e += dt;
      v *= 1 + jitter(id, 2) * hum * 0.22;
    }
    if (s >= clip) s = 0;
    out.push({ i, s, d: Math.max(0.01, Math.min(e, clip) - s), p: n.p + tr, v: Math.max(1, Math.min(127, v)) });
  }
  return out;
}

/** All notes of a track in absolute beats, loops unrolled: sorted flat arrays. */
export function compileNotes(regions) {
  const list = [];
  for (const r of regions || []) {
    if (r.mute || !r.notes) continue;
    const once = playedNotes(r);
    const end = r.start + r.len;
    for (let at = r.start; at < end - 1e-6; at += r.clip) {
      for (const n of once) {
        const s = at + n.s;
        if (s >= end - 1e-6) continue;
        list.push([s, Math.min(end, s + n.d), n.p, n.v]);
      }
      if (!(r.clip > 0)) break;
    }
  }
  list.sort((a, b) => a[0] - b[0]);
  const k = list.length;
  const c = { n: k, s: new Float64Array(k), e: new Float64Array(k), p: new Int16Array(k), v: new Float32Array(k) };
  for (let i = 0; i < k; i++) {
    c.s[i] = list[i][0];
    c.e[i] = list[i][1];
    c.p[i] = list[i][2];
    c.v[i] = list[i][3];
  }
  return c;
}

/** Automation value at a beat. pts: [[beat, value, curve?]...], curve -1..1 bends the segment. */
export function autoAt(pts, beat) {
  const n = pts.length;
  if (!n) return undefined;
  if (beat <= pts[0][0]) return pts[0][1];
  if (beat >= pts[n - 1][0]) return pts[n - 1][1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (pts[m][0] <= beat) lo = m;
    else hi = m;
  }
  const a = pts[lo];
  const b = pts[hi];
  let t = (beat - a[0]) / (b[0] - a[0] || 1e-9);
  const c = a[2] || 0;
  if (c) t = c > 0 ? Math.pow(t, 1 + c * 4) : 1 - Math.pow(1 - t, 1 - c * 4);
  return a[1] + (b[1] - a[1]) * t;
}

/** Last beat that has anything on it. */
export function songEnd(project) {
  let end = 0;
  for (const t of project.tracks) for (const r of t.regions || []) if (!r.mute) end = Math.max(end, r.start + r.len);
  return end;
}
