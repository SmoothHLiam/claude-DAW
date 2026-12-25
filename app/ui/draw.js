// Shared canvas drawing: regions as tape, grids, waveforms.
import { S } from '../store.js';
import { assetData } from '../audio.js';
import { tok } from './frame.js';
import { colorHex } from '../../src/core/palette.js';
import { barLen } from '../../src/core/project.js';
import { playedNotes } from '../../src/core/timing.js';

export const FONT = (size, weight = 500, width = 88) => `${weight} ${size}px Archivo, sans-serif`;
export function setFont(g, size, weight = 500, stretch = 'semi-condensed') {
  g.font = `${weight} ${size}px Archivo, sans-serif`;
  if ('fontStretch' in g) g.fontStretch = stretch;
}

/** Vertical grid lines for a beat range. */
export function grid(g, x0, w, h, from, px, top = 0) {
  const bar = barLen(S.doc);
  const steps = [0.125, 0.25, 0.5, 1, bar, bar * 4, bar * 16];
  const fine = steps.find((s) => s * px >= 9) || bar * 32;
  const a = Math.floor(from / fine) * fine;
  for (let b = a; (b - from) * px < w; b += fine) {
    if (b < 0) continue;
    const x = Math.round(x0 + (b - from) * px) + 0.5;
    if (x < x0) continue;
    const isBar = Math.abs(b / bar - Math.round(b / bar)) < 1e-6;
    const isBeat = Math.abs(b - Math.round(b)) < 1e-6;
    g.fillStyle = isBar ? '#ece7dc1c' : isBeat ? '#ece7dc10' : '#ece7dc09';
    g.fillRect(x - 0.5, top, 1, h - top);
  }
  return fine;
}

const peakCache = new WeakMap();
/** min/max pairs per 256 samples. */
export function peaks(a) {
  let p = peakCache.get(a);
  if (!p) {
    const n = Math.ceil(a.n / 256);
    p = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      let lo = 0;
      let hi = 0;
      for (let k = i * 256; k < Math.min(a.n, (i + 1) * 256); k++) {
        const x = (a.l[k] + a.r[k]) * 0.5;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
      p[i * 2] = lo;
      p[i * 2 + 1] = hi;
    }
    peakCache.set(a, p);
  }
  return p;
}
export function wave(g, a, x, y, w, h, s0, s1, color, from = 0, to = w) {
  const p = peaks(a);
  const n = p.length / 2;
  g.fillStyle = color;
  const m = y + h / 2;
  for (let i = Math.max(0, Math.floor(from)); i < Math.min(w, to); i++) {
    const a0 = Math.floor((s0 + ((s1 - s0) * i) / w) / 256);
    const a1 = Math.max(a0 + 1, Math.floor((s0 + ((s1 - s0) * (i + 1)) / w) / 256));
    let lo = 0;
    let hi = 0;
    for (let k = Math.max(0, a0); k < Math.min(n, a1); k++) {
      if (p[k * 2] < lo) lo = p[k * 2];
      if (p[k * 2 + 1] > hi) hi = p[k * 2 + 1];
    }
    const t = Math.min(1, hi * 1.15) * (h / 2);
    const b = Math.max(-1, lo * 1.15) * (h / 2);
    g.fillRect(x + i, m - t, 1, Math.max(1, t - b));
  }
}

const noteCache = new WeakMap();
const once = (r) => {
  let n = noteCache.get(r);
  if (!n) {
    n = playedNotes(r);
    let lo = 127;
    let hi = 0;
    for (const x of n) {
      if (x.p < lo) lo = x.p;
      if (x.p > hi) hi = x.p;
    }
    const rows = [...new Set(n.map((x) => x.p))].sort((a, b) => b - a);
    n.lo = lo;
    n.hi = hi;
    n.row = new Map(rows.map((p, i) => [p, i]));
    noteCache.set(r, n);
  }
  return n;
};

/** One region, as a strip of tape. */
export function region(g, t, r, x, y, w, h, px, o = {}) {
  const color = r.mute || t.mute ? tok('g5') : colorHex(r.color || t.color);
  const ink = r.mute || t.mute ? tok('i3') : tok('ink');
  const x0 = Math.round(x) + 0.5;
  const x1 = Math.round(x + w) - 0.5;
  const W = Math.max(2, x1 - x0);
  g.save();
  g.beginPath();
  g.roundRect(x0, y, W, h, 2);
  g.fillStyle = color;
  g.fill();
  g.clip();
  // selected tape catches the light
  if (o.sel) {
    g.fillStyle = '#ffffff40';
    g.fillRect(x0, y, W, h);
  }
  const cw = r.clip * px;
  const reps = Math.ceil(r.len / r.clip - 1e-6);
  const vis0 = Math.max(0, Math.floor((0 - x) / cw));
  const vis1 = Math.min(reps, Math.ceil(((o.vw ?? 1e5) - x) / cw));
  const head = h >= 34 ? 16 : 3;
  const top = y + head;
  const ah = h - head - 4;
  for (let k = vis0; k < vis1; k++) {
    const rx = x + k * cw;
    if (k > 0) {
      g.fillStyle = '#0000001a';
      g.fillRect(rx, y, Math.min(cw, x1 - rx), h);
    }
    if (ah > 3) {
      if (r.asset) {
        const a = assetData(r.asset);
        if (a) {
          const sec = (r.clip * 60) / S.doc.tempo;
          const rate = Math.pow(2, (r.pitch || 0) / 12);
          const s0 = (r.offset || 0) * a.sr;
          g.globalAlpha = 0.78;
          wave(g, a, rx, top, cw, ah, s0, s0 + sec * rate * a.sr, ink, -rx, (o.vw ?? 1e5) - rx);
          g.globalAlpha = 1;
        }
      } else {
        const ns = once(r);
        g.fillStyle = ink;
        const drums = t.inst?.type === 'drums';
        const rows = drums ? Math.max(3, ns.row.size) : Math.max(8, ns.hi - ns.lo + 1);
        const rh = ah / rows;
        const nh = drums ? Math.min(3, Math.max(1.5, rh * 0.62)) : Math.min(4, Math.max(1.5, rh * 0.86));
        const pad = drums ? 0 : (rows - (ns.hi - ns.lo + 1)) / 2;
        const end = r.len - k * r.clip;
        for (const n of ns) {
          if (n.s >= end) continue;
          const nx = rx + n.s * px;
          const nw = drums ? Math.max(1.5, Math.min(3, px * 0.12)) : Math.max(1.5, Math.min(n.d, end - n.s) * px - 0.75);
          if (nx + nw < 0 || nx > (o.vw ?? 1e5)) continue;
          const ri = drums ? ns.row.get(n.p) : ns.hi - n.p + pad;
          g.globalAlpha = (k ? 0.5 : 0.72) + (n.v / 127) * 0.24;
          g.fillRect(nx, top + ri * rh + (rh - nh) / 2, nw, nh);
        }
        g.globalAlpha = 1;
      }
    }
  }
  if (r.mute || t.mute) {
    g.strokeStyle = '#0000003a';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = -h; i < W; i += 7) {
      g.moveTo(x0 + i, y + h);
      g.lineTo(x0 + i + h, y);
    }
    g.stroke();
  }
  // name, written on the tape
  if (h >= 20 && W > 22) {
    setFont(g, 11, 600);
    g.fillStyle = ink;
    g.textBaseline = 'alphabetic';
    const lx = Math.max(x0 + 6, 6);
    if (x1 - lx > 16) {
      g.save();
      g.beginPath();
      g.rect(lx, y, x1 - lx - 4, h);
      g.clip();
      g.fillText(r.name, lx, y + 12.5);
      g.restore();
    }
  }
  g.restore();
  // a notch is cut at every repeat
  if (reps > 1) {
    g.fillStyle = o.lane || tok('g1');
    for (let k = Math.max(1, vis0); k < vis1; k++) {
      const nx = Math.round(x + k * cw) + 0.5;
      g.beginPath();
      g.moveTo(nx - 3.5, y - 0.5);
      g.lineTo(nx + 3.5, y - 0.5);
      g.lineTo(nx, y + 4);
      g.moveTo(nx - 3.5, y + h + 0.5);
      g.lineTo(nx + 3.5, y + h + 0.5);
      g.lineTo(nx, y + h - 4);
      g.fill();
    }
  }
  if (o.sel) {
    g.strokeStyle = tok('i1');
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(x0 + 0.25, y + 0.25, W - 0.5, h - 0.5, 2);
    g.stroke();
  }
}
