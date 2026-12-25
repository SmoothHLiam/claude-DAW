// Pictures of what each device is doing. Where it makes sense you can drag them.
import { html, useRef, useState, useEffect } from '../vendor/preact-htm.js';
import { S, set, use } from '../store.js';
import { A, tap } from '../audio.js';
import { Canvas, drag, cx } from './controls.js';
import { onFrame, tok } from './frame.js';
import { setFont } from './draw.js';
import { FFT, SVF } from '../../src/engine/dsp.js';
import { eqSections, SHAPERS } from '../../src/engine/effects.js';
import { SYNC, fromNorm, toNorm, paramSpec, formatValue } from '../../src/core/devices.js';
import { eqCurve } from './mixer.js';

const F0 = 20;
const F1 = 20000;
const fx = (f, w) => (Math.log(f / F0) / Math.log(F1 / F0)) * w;
const xf = (x, w) => F0 * Math.pow(F1 / F0, x / w);
const HZ = [50, 100, 200, 500, 1000, 2000, 5000, 10000];

function freqGrid(g, w, h, foot = true) {
  setFont(g, 9.5, 500);
  for (const f of HZ) {
    const x = Math.round(fx(f, w));
    g.fillStyle = '#ece7dc12';
    g.fillRect(x, 0, 1, h);
    if (foot) {
      g.fillStyle = tok('i3');
      g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x + 3, h - 4);
    }
  }
}

// ---------------------------------------------------------------- EQ
const BANDS = [
  { k: 'hp', f: 'hpF', on: 'hpOn', n: 'Low cut' }, { k: 'ls', f: 'lsF', g: 'lsG', q: 'lsQ', n: 'Low shelf' },
  ...[1, 2, 3, 4].map((i) => ({ k: 'b' + i, f: 'f' + i, g: 'g' + i, q: 'q' + i, n: 'Bell ' + i })),
  { k: 'hs', f: 'hsF', g: 'hsG', q: 'hsQ', n: 'High shelf' }, { k: 'lp', f: 'lpF', on: 'lpOn', n: 'High cut' },
];
export function EqView({ track, p, put, color }) {
  const ref = useRef();
  const [hot, setHot] = useState(null);
  const live = useRef();
  live.current = { p, hot, color };
  const fft = useRef();
  const spec = useRef();
  useEffect(() => {
    tap(track.id);
    fft.current = new FFT(2048);
    spec.current = new Float32Array(300).fill(-120);
    return () => tap(null);
  }, [track.id]);
  const RANGE = 20;
  const Y = (db, h) => h / 2 - (db / RANGE) * (h / 2 - 8);
  const dbAt = (y, h) => -((y - h / 2) / (h / 2 - 8)) * RANGE;
  const draw = (g, w, h) => {
    const { p, hot, color } = live.current;
    g.fillStyle = tok('g0');
    g.fillRect(0, 0, w, h);
    freqGrid(g, w, h);
    setFont(g, 9.5, 500);
    for (const d of [-12, 0, 12]) {
      g.fillStyle = d ? '#ece7dc12' : '#ece7dc30';
      g.fillRect(0, Math.round(Y(d, h)), w, 1);
      g.fillStyle = tok('i3');
      if (d) g.fillText((d > 0 ? '+' : '') + d, 4, Y(d, h) - 3);
    }
    // live spectrum behind the curve
    if (A.spec && performance.now() - A.specAt < 400 && fft.current) {
      const P = (fft.current.out ||= new Float32Array(1024));
      fft.current.power(A.spec, 2048, P);
      const s = spec.current;
      const hz = (A.ctx?.sampleRate || 48000) / 2048;
      g.beginPath();
      g.moveTo(0, h);
      for (let i = 0; i < 300; i++) {
        const a = xf((i / 300) * w, w) / hz;
        const b = xf(((i + 1) / 300) * w, w) / hz;
        let e = 0;
        if (b - a < 1) {
          // several pixels share a bin down here: glide between neighbours
          const k = Math.floor(a);
          const f = a - k;
          e = Math.exp((1 - f) * Math.log(P[k] + 1e-12) + f * Math.log((P[k + 1] || 0) + 1e-12));
        } else for (let k = Math.floor(a); k < b && k < 1024; k++) e = Math.max(e, P[k]);
        const db = 10 * Math.log10(e + 1e-12) + Math.log2(Math.max(1, (a * hz) / 100)) * 3;
        s[i] += (db > s[i] ? 0.5 : 0.09) * (db - s[i]);
        g.lineTo((i / 299) * w, h - Math.max(0, (s[i] + 78) / 78) * h * 0.95);
      }
      g.lineTo(w, h);
      g.fillStyle = '#ece7dc1a';
      g.fill();
    }
    const fr = Array.from({ length: Math.round(w / 2) + 1 }, (_, i) => xf(i * 2, w));
    const d = eqCurve(eqSections(p), fr);
    g.beginPath();
    d.forEach((v, i) => g.lineTo(i * 2, Y(v, h)));
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(w, Y(0, h));
    g.lineTo(0, Y(0, h));
    g.fillStyle = color;
    g.globalAlpha = 0.16;
    g.fill();
    g.globalAlpha = 1;
    BANDS.forEach((b) => {
      const x = fx(p[b.f], w);
      const y = Y(b.g ? p[b.g] : 0, h);
      const on = b.on ? p[b.on] : Math.abs(p[b.g]) > 0.05;
      const sel = hot === b.k;
      g.fillStyle = sel ? tok('i1') : on ? color : tok('g3');
      g.strokeStyle = on || sel ? tok('g0') : tok('g6');
      g.lineWidth = 1.5;
      g.beginPath();
      if (b.on) {
        const s = b.k === 'hp' ? 1 : -1;
        g.moveTo(x - 6 * s, y + 6);
        g.lineTo(x + 5 * s, y - 6);
        g.lineTo(x + 5 * s, y + 6);
        g.closePath();
      } else g.rect(x - 5.5, y - 5.5, 11, 11);
      g.fill();
      g.stroke();
      if (!b.on) {
        setFont(g, 9, 700);
        g.fillStyle = on || sel ? tok('ink') : tok('i3');
        g.textAlign = 'center';
        g.fillText({ ls: 'L', hs: 'H' }[b.k] || b.k[1], x, y + 3.2);
        g.textAlign = 'left';
      }
    });
    const b = BANDS.find((q) => q.k === hot);
    if (b) {
      const t = `${b.n}  ${formatValue(paramSpec('eq', b.f), p[b.f])}${b.g ? `  ${formatValue(paramSpec('eq', b.g), p[b.g])}  Q ${p[b.q].toFixed(2)}` : p[b.on] ? '' : '  off'}`;
      setFont(g, 11, 600);
      const tw = g.measureText(t).width + 12;
      g.fillStyle = tok('i1');
      g.fillRect(w - tw - 6, 6, tw, 18);
      g.fillStyle = tok('ink');
      g.fillText(t, w - tw, 19);
    }
  };
  const near = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let best = null;
    let d = 18;
    for (const b of BANDS) {
      const q = Math.hypot(fx(p[b.f], r.width) - x, Y(b.g ? p[b.g] : 0, r.height) - y);
      if (q < d) {
        d = q;
        best = b;
      }
    }
    return { b: best, r };
  };
  return html`<div class="view eqv" ref=${ref} onPointerMove=${(e) => !e.buttons && setHot(near(e).b?.k || null)} onPointerLeave=${() => setHot(null)}
    onPointerDown=${(e) => {
      const { b, r } = near(e);
      if (!b) return;
      setHot(b.k);
      if (b.on && !p[b.on]) put(b.on, true);
      const x0 = fx(p[b.f], r.width);
      const y0 = Y(b.g ? p[b.g] : 0, r.height);
      drag(e, (dx, dy, ev) => {
        const k = ev.shiftKey ? 0.2 : 1;
        const f = xf(Math.min(r.width, Math.max(0, x0 + dx * k)), r.width);
        const vals = { [b.f]: f };
        if (b.g) {
          const v = dbAt(y0 + dy * k, r.height);
          vals[b.g] = Math.abs(v) < 0.4 ? 0 : v;
        }
        put(vals);
      });
    }}
    onDblClick=${(e) => { const { b } = near(e); if (b?.g) put(b.g, 0); else if (b) put(b.on, false); }}
    onWheel=${(e) => { const { b } = near(e); if (b?.q) { e.preventDefault(); const s = paramSpec('eq', b.q); put(b.q, fromNorm(s, toNorm(s, p[b.q]) + Math.sign(e.deltaY) * 0.03)); } }}>
    <${Canvas} live draw=${draw} deps=${[p, hot]} /></div>`;
}

// ---------------------------------------------------------------- filter
export function FilterView({ type, cut, res, color, put, ids = ['cut', 'res'], kind = 'poly' }) {
  const ref = useRef();
  const draw = (g, w, h) => {
    g.fillStyle = tok('g0');
    g.fillRect(0, 0, w, h);
    freqGrid(g, w, h);
    const sr = 96000;
    const q = type === 'lp24' || type === 'hp24' ? 0.55 * Math.pow(2, res * 5) : 0.6 * Math.pow(2, res * 4.6);
    const mag = (f) => {
      const x = f / cut;
      const one = (qq) => {
        const d = Math.sqrt((1 - x * x) ** 2 + (x / qq) ** 2);
        if (/^lp/.test(type)) return 1 / d;
        if (/^hp/.test(type)) return (x * x) / d;
        if (type === 'bp') return ((x / qq) * 1.4) / d;
        if (type === 'notch') return Math.abs(1 - x * x) / d;
        return 1;
      };
      if (type === 'vowel') {
        const m = (Math.log(Math.min(10000, Math.max(100, cut)) / 100) / Math.log(100)) * 4;
        const V = [[800, 1150, 2900], [400, 1700, 2600], [310, 2100, 2900], [450, 800, 2830], [325, 700, 2700]];
        const i = Math.min(3, m | 0);
        return V[i].reduce((s, a, k) => { const c = a + (V[i + 1][k] - a) * (m - i); const y = f / c; const Q = 5 + res * 16; return s + ((y / Q) / Math.sqrt((1 - y * y) ** 2 + (y / Q) ** 2)) * [1, 0.5, 0.25][k]; }, 0);
      }
      return /24$/.test(type) ? one(0.55) * one(q) : one(q);
    };
    g.beginPath();
    for (let x = 0; x <= w; x += 2) g.lineTo(x, h * 0.36 - (20 * Math.log10(mag(xf(x, w)) + 1e-6) / 36) * h * 0.62);
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.globalAlpha = 0.16;
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = 1;
    const x = fx(cut, w);
    const y = h * (0.86 - res * 0.72);
    g.fillStyle = tok('i1');
    g.fillRect(x - 5, y - 5, 10, 10);
    void sr;
  };
  return html`<div class="view" ref=${ref} data-tip="Drag: left-right cutoff, up-down resonance" style="cursor:move" onPointerDown=${(e) => {
    const r = ref.current.getBoundingClientRect();
    const go = (ev) => put({ [ids[0]]: xf(Math.min(r.width, Math.max(0, ev.clientX - r.left)), r.width), [ids[1]]: Math.min(1, Math.max(0, (0.86 - (ev.clientY - r.top) / r.height) / 0.72)) });
    go(e);
    drag(e, (_, __, ev) => go(ev));
  }}><${Canvas} draw=${draw} deps=${[type, cut, res, color]} /></div>`;
}
export { SVF };

// ---------------------------------------------------------------- envelopes
export function EnvView({ envs, color, put, type }) {
  const ref = useRef();
  const [w8, setW] = useState(0);
  const warp = (t) => Math.pow(t, 0.42);
  const pts = (e, w, h) => {
    const u = (w - 14) / 3.4;
    const n = (id) => toNorm(paramSpec(type, id), e.p[id]);
    const a = 6 + n(e.k + 'A') * u;
    const d = a + 4 + n(e.k + 'D') * u;
    const s = d + u * 0.32;
    const r = s + 4 + n(e.k + 'R') * u;
    const y = (v) => 8 + (1 - v) * (h - 16);
    return { a: [a, y(1)], d: [d, y(e.p[e.k + 'S'])], s: [s, y(e.p[e.k + 'S'])], r: [r, y(0)], u, y };
  };
  const draw = (g, w, h) => {
    g.fillStyle = tok('g0');
    g.fillRect(0, 0, w, h);
    envs.forEach((e, i) => {
      const q = pts(e, w, h);
      g.beginPath();
      g.moveTo(6, h - 8);
      g.lineTo(...q.a);
      g.quadraticCurveTo(q.a[0] + (q.d[0] - q.a[0]) * 0.25, q.d[1], ...q.d);
      g.lineTo(...q.s);
      g.quadraticCurveTo(q.s[0] + (q.r[0] - q.s[0]) * 0.25, h - 8, ...q.r);
      g.strokeStyle = i ? tok('i2') : color;
      g.lineWidth = i ? 1.5 : 2;
      g.setLineDash(i ? [4, 3] : []);
      g.stroke();
      g.setLineDash([]);
      if (!i) {
        g.globalAlpha = 0.16;
        g.fillStyle = color;
        g.fill();
        g.globalAlpha = 1;
        g.fillStyle = tok('i1');
        for (const p of [q.a, q.d, q.r]) g.fillRect(p[0] - 3.5, p[1] - 3.5, 7, 7);
      }
    });
    setFont(g, 10, 600);
    let x = w - 8;
    [...envs].reverse().forEach((e, k) => {
      const tw = g.measureText(e.label).width;
      g.fillStyle = envs.length - 1 - k ? tok('i2') : color;
      g.fillText(e.label, x - tw, 15);
      x -= tw + 12;
    });
  };
  void warp;
  void w8;
  void setW;
  return html`<div class="view" ref=${ref} data-tip="Drag the corners: attack, decay and sustain, release" onPointerDown=${(e) => {
    const r = ref.current.getBoundingClientRect();
    const env = envs[0];
    const q = pts(env, r.width, r.height);
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const [k] = [['a', q.a], ['d', q.d], ['r', q.r]].map(([n, p]) => [n, Math.hypot(p[0] - x, p[1] - y)]).sort((a, b) => a[1] - b[1])[0];
    const id = env.k + { a: 'A', d: 'D', r: 'R' }[k];
    const sp = paramSpec(type, id);
    const n0 = toNorm(sp, env.p[id]);
    const s0 = env.p[env.k + 'S'];
    drag(e, (dx, dy) => {
      const o = { [id]: fromNorm(sp, n0 + dx / q.u) };
      if (k === 'd') o[env.k + 'S'] = Math.min(1, Math.max(0, s0 - dy / (r.height - 16)));
      put(o);
    });
  }}><${Canvas} draw=${draw} deps=${[JSON.stringify(envs.map((e) => [e.p[e.k + 'A'], e.p[e.k + 'D'], e.p[e.k + 'S'], e.p[e.k + 'R']])), color]} /></div>`;
}

// ---------------------------------------------------------------- dynamics
export function CompView({ track, p, put, color, kind }) {
  const hist = useRef(new Float32Array(160));
  const thr = kind === 'limiter' ? p.ceil - p.gain : p.thr;
  const ref = useRef();
  const draw = (g, w, h) => {
    g.fillStyle = tok('g0');
    g.fillRect(0, 0, w, h);
    const s = h;
    const X = (d) => ((d + 60) / 60) * s;
    const Y = (d) => h - ((d + 60) / 60) * h;
    g.fillStyle = '#ece7dc10';
    for (const d of [-48, -36, -24, -12]) {
      g.fillRect(X(d), 0, 1, h);
      g.fillRect(0, Y(d), s, 1);
    }
    g.strokeStyle = tok('g6');
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(s, 0);
    g.stroke();
    g.beginPath();
    for (let d = -60; d <= 0; d += 1) {
      let o;
      if (kind === 'limiter') o = Math.min(p.ceil, d + p.gain);
      else if (kind === 'gate') o = d < p.thr ? Math.max(-60, d + p.range) : d;
      else {
        const ov = d - p.thr;
        const sl = 1 / p.ratio - 1;
        let t = 0;
        if (2 * ov > p.knee) t = ov * sl;
        else if (2 * ov > -p.knee && p.knee > 0) t = (sl * (ov + p.knee / 2) ** 2) / (2 * p.knee);
        o = d + t + p.gain;
      }
      g.lineTo(X(d), Y(Math.min(0, o)));
    }
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = tok('i1');
    g.fillRect(X(Math.max(-60, thr)) - 1, 0, 2, h);
    // gain reduction over the last few seconds
    const H = hist.current;
    H.copyWithin(0, 1);
    H[159] = -(A.meters.get(track.id)?.gr || 0);
    const x0 = s + 8;
    const gw = w - x0;
    g.fillStyle = tok('g1');
    g.fillRect(x0, 0, gw, h);
    setFont(g, 9.5, 500);
    for (const d of [3, 6, 12]) {
      g.fillStyle = '#ece7dc12';
      g.fillRect(x0, (d / 20) * h, gw, 1);
      g.fillStyle = tok('i3');
      g.fillText('-' + d, x0 + 3, (d / 20) * h - 2);
    }
    g.beginPath();
    g.moveTo(x0, 0);
    for (let i = 0; i < 160; i++) g.lineTo(x0 + (i / 159) * gw, Math.min(h, (H[i] / 20) * h));
    g.lineTo(w, 0);
    g.fillStyle = tok('solo');
    g.globalAlpha = 0.75;
    g.fill();
    g.globalAlpha = 1;
  };
  return html`<div class="view" ref=${ref} data-tip="Drag the line to set the threshold" style="cursor:ew-resize" onPointerDown=${(e) => {
    if (kind === 'limiter') return;
    const r = ref.current.getBoundingClientRect();
    const go = (ev) => {
      const x = ev.clientX - r.left;
      if (x < r.height + 6) put('thr', Math.min(0, Math.max(-60, (x / r.height) * 60 - 60)));
    };
    go(e);
    drag(e, (_, __, ev) => go(ev));
  }}><${Canvas} live draw=${draw} deps=${[p]} /></div>`;
}

// ---------------------------------------------------------------- simple pictures
const Pic = ({ draw, deps }) => html`<div class="view"><${Canvas} draw=${(g, w, h) => { g.fillStyle = tok('g0'); g.fillRect(0, 0, w, h); draw(g, w, h); }} deps=${deps} /></div>`;

export function SatView({ p, color }) {
  return html`<${Pic} deps=${[p, color]} draw=${(g, w, h) => {
    const k = Math.pow(10, p.drive / 20);
    const f = SHAPERS[p.type];
    let m = 0;
    for (let i = -50; i <= 50; i++) m = Math.max(m, Math.abs(f((i / 50) * k)));
    g.fillStyle = '#ece7dc18';
    g.fillRect(0, h / 2, w, 1);
    g.fillRect(w / 2, 0, 1, h);
    g.beginPath();
    for (let x = 0; x <= w; x++) g.lineTo(x, h / 2 - (f(((x / w) * 2 - 1) * k) / m) * (h / 2 - 8));
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }} />`;
}
export function DelayView({ p, color }) {
  return html`<${Pic} deps=${[p, color, S.doc.tempo]} draw=${(g, w, h) => {
    const sec = p.sync === 'free' ? p.time / 1000 : (SYNC[p.sync] * 60) / S.doc.tempo;
    const span = Math.max(2, Math.min(8, sec * 9));
    g.fillStyle = '#ece7dc18';
    g.fillRect(0, h / 2, w, 1);
    g.fillStyle = tok('i1');
    g.fillRect(6, 8, 3, h - 16);
    let a = 1;
    for (let i = 1; i * sec < span && i < 60; i++) {
      a *= Math.min(1, p.fb);
      const v = i === 1 ? 1 : a / Math.min(1, p.fb || 1);
      if (v < 0.02) break;
      const up = !p.ping || i % 2 === 1;
      const dn = !p.ping || i % 2 === 0;
      const x = 6 + ((i * sec) / span) * (w - 14);
      const bh = v * (h / 2 - 8);
      g.fillStyle = color;
      if (up) g.fillRect(x, h / 2 - bh, 3, bh);
      if (dn) g.fillRect(x + (p.off * sec / span) * (w - 14), h / 2 + 1, 3, bh);
    }
    setFont(g, 10, 500);
    g.fillStyle = tok('i3');
    g.fillText('L', w - 12, 13);
    g.fillText('R', w - 12, h - 5);
    g.fillText(`${Math.round(sec * 1000)} ms`, 14, h - 6);
  }} />`;
}
export function ReverbView({ p, color }) {
  return html`<${Pic} deps=${[p, color]} draw=${(g, w, h) => {
    const span = Math.max(1, Math.min(12, p.decay * 1.15 + p.pre / 1000));
    const X = (t) => 6 + (t / span) * (w - 12);
    const x0 = X(p.pre / 1000);
    g.fillStyle = tok('i1');
    g.fillRect(5, 8, 3, h - 16);
    const gated = p.type === 'gated';
    // every band of the tail dies at its own speed
    for (let b = 0; b < 14; b++) {
      const f = 60 * Math.pow(2, b * 0.62);
      const k = f > p.damp ? Math.pow(p.damp / f, 0.8) : f < p.lo ? 0.75 : 1;
      const T = p.decay * k;
      const y = h - 8 - (b / 14) * (h - 18);
      const len = gated ? p.decay * 0.35 : T;
      const end = X(Math.min(span, p.pre / 1000 + len));
      const gr = g.createLinearGradient(x0, 0, Math.max(x0 + 1, end), 0);
      gr.addColorStop(0, color);
      gr.addColorStop(gated ? 0.92 : 0.6, color + (gated ? 'cc' : '55'));
      gr.addColorStop(1, color + '00');
      g.fillStyle = gr;
      g.fillRect(x0 + 2, y - 4, Math.max(2, end - x0), 5);
    }
    setFont(g, 10, 500);
    g.fillStyle = tok('i3');
    g.fillText(`${p.decay.toFixed(1)} s`, w - 34, 14);
  }} />`;
}
export function PumpView({ p, color }) {
  return html`<${Pic} deps=${[p, color]} draw=${(g, w, h) => {
    g.beginPath();
    for (let x = 0; x <= w; x++) {
      const ph = (((x / w) * 4 - p.off) % 1 + 1) % 1;
      const q = ph / p.len;
      const v = q < 1 ? 1 - p.depth * (1 - Math.pow(q, p.curve)) : 1;
      g.lineTo(x, h - 8 - v * (h - 16));
    }
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.globalAlpha = 0.16;
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = 1;
  }} />`;
}
export function CrushView({ p, color }) {
  return html`<${Pic} deps=${[p, color]} draw=${(g, w, h) => {
    const q = Math.pow(2, p.bits - 1);
    const hold = Math.max(1, (w / 110) * Math.min(24, 48000 / p.rate) * 0.9);
    const f = (x) => Math.sin((x / w) * 4 * Math.PI) * 0.7 + Math.sin((x / w) * 13 * Math.PI) * 0.2;
    g.strokeStyle = tok('g6');
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= w; x++) g.lineTo(x, h / 2 - f(x) * (h / 2 - 8));
    g.stroke();
    g.beginPath();
    let v = 0;
    let nx = 0;
    for (let x = 0; x <= w; x++) {
      if (x >= nx) {
        v = Math.round(f(x) * q) / q;
        nx += hold;
      }
      g.lineTo(x, h / 2 - v * (h / 2 - 8));
    }
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }} />`;
}
/** FM operator layout for the chosen algorithm. */
const ALGO = { 1: [[4, 3], [3, 2], [2, 1]], 2: [[4, 2], [3, 2], [2, 1]], 3: [[4, 3], [3, 1], [2, 1]], 4: [[4, 3], [2, 1]], 5: [[4, 1], [4, 2], [4, 3]], 6: [[4, 3]], 7: [[4, 1], [3, 1], [2, 1]], 8: [] };
const POS = { 1: { 1: [1, 3], 2: [1, 2], 3: [1, 1], 4: [1, 0] }, 2: { 1: [1, 2], 2: [1, 1], 3: [0.5, 0], 4: [1.5, 0] }, 3: { 1: [1, 2], 2: [0.5, 1], 3: [1.5, 1], 4: [1.5, 0] }, 4: { 1: [0.5, 1], 2: [0.5, 0], 3: [1.5, 1], 4: [1.5, 0] }, 5: { 1: [0, 1], 2: [1, 1], 3: [2, 1], 4: [1, 0] }, 6: { 1: [0, 1], 2: [1, 1], 3: [2, 1], 4: [2, 0] }, 7: { 1: [1, 1], 2: [0, 0], 3: [1, 0], 4: [2, 0] }, 8: { 1: [0, 0], 2: [0.7, 0], 3: [1.4, 0], 4: [2.1, 0] } };
export function AlgoView({ p, color }) {
  return html`<${Pic} deps=${[p, color]} draw=${(g, w, h) => {
    const P = POS[p.algo];
    const rows = Math.max(...Object.values(P).map((x) => x[1])) + 1;
    const cw = Math.min(58, w / 3.4);
    const ch = Math.min(40, (h - 18) / rows);
    const mid = Object.values(P).reduce((s, x) => s + x[0], 0) / 4;
    const X = (k) => w / 2 + (P[k][0] - mid) * cw;
    const Y = (k) => h / 2 + (P[k][1] - (rows - 1) / 2) * ch - 4;
    const carry = [1, 2, 3, 4].filter((k) => !ALGO[p.algo].some(([a]) => a === k));
    g.strokeStyle = tok('i3');
    g.lineWidth = 1.5;
    for (const [a, b] of ALGO[p.algo]) {
      g.beginPath();
      g.moveTo(X(a), Y(a));
      g.lineTo(X(b), Y(b));
      g.stroke();
    }
    for (const k of carry) {
      g.beginPath();
      g.moveTo(X(k), Y(k));
      g.lineTo(X(k), Y(k) + 20);
      g.stroke();
    }
    setFont(g, 11, 700);
    g.textAlign = 'center';
    for (let k = 1; k <= 4; k++) {
      g.globalAlpha = 0.3 + 0.7 * p['l' + k];
      g.fillStyle = carry.includes(k) ? color : tok('i2');
      g.fillRect(X(k) - 11, Y(k) - 10, 22, 20);
      g.globalAlpha = 1;
      g.fillStyle = tok('ink');
      g.fillText(String(k), X(k), Y(k) + 4);
    }
    g.textAlign = 'left';
  }} />`;
}
export { cx, use, set, onFrame };
