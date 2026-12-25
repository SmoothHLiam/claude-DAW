// Ears for Claude: loudness, balance, stereo, timing and pitch, as numbers and plain words.
import { FFT, gainToDb } from '../engine/dsp.js';

export const BANDS = [
  ['sub', 20, 60], ['bass', 60, 150], ['low-mid', 150, 500], ['mid', 500, 2000], ['high-mid', 2000, 5000], ['high', 5000, 10000], ['air', 10000, 20000],
];
// Typical share of each band in a finished modern mix, in dB below the total.
const TARGET = [-9, -4.5, -6.5, -9.5, -14, -18, -23];
const db10 = (x) => (x <= 1e-12 ? -120 : 10 * Math.log10(x));
const r1 = (x) => Math.round(x * 10) / 10;

function filterMs(x, sr) {
  // BS.1770 K-weighting for any sample rate: high shelf, then high-pass
  const k1 = Math.tan((Math.PI * 1681.974450955533) / sr);
  const Q1 = 0.7071752369554196;
  const vh = Math.pow(10, 3.999843853973347 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const d1 = 1 + k1 / Q1 + k1 * k1;
  const a = [(vh + (vb * k1) / Q1 + k1 * k1) / d1, (2 * (k1 * k1 - vh)) / d1, (vh - (vb * k1) / Q1 + k1 * k1) / d1, (2 * (k1 * k1 - 1)) / d1, (1 - k1 / Q1 + k1 * k1) / d1];
  const k2 = Math.tan((Math.PI * 38.13547087602444) / sr);
  const Q2 = 0.5003270373238773;
  const d2 = 1 + k2 / Q2 + k2 * k2;
  const b = [1, -2, 1, (2 * (k2 * k2 - 1)) / d2, (1 - k2 / Q2 + k2 * k2) / d2];
  const hop = Math.round(sr * 0.1);
  const n = Math.max(1, Math.ceil(x.length / hop));
  const out = new Float64Array(n);
  let z1 = 0;
  let z2 = 0;
  let w1 = 0;
  let w2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = a[0] * v + z1;
    z1 = a[1] * v - a[3] * y + z2;
    z2 = a[2] * v - a[4] * y;
    const u = b[0] * y + w1;
    w1 = b[1] * y - b[3] * u + w2;
    w2 = b[2] * y - b[4] * u;
    out[(i / hop) | 0] += u * u;
  }
  for (let i = 0; i < n; i++) out[i] /= hop;
  return out;
}

/** Integrated, momentary-max and short-term-max loudness in LUFS. */
export function loudness(l, r, sr) {
  const a = filterMs(l, sr);
  const b = filterMs(r, sr);
  const n = a.length;
  const blocks = [];
  let mMax = 1e-12;
  let sMax = 1e-12;
  for (let i = 0; i < n; i++) {
    let m = 0;
    let c = 0;
    for (let k = 0; k < 4 && i + k < n; k++, c++) m += a[i + k] + b[i + k];
    if (c === 4 || i === 0) {
      m /= Math.max(c, n < 4 ? n : 4);
      blocks.push(m);
      if (m > mMax) mMax = m;
    }
    if (i + 30 <= n || i === 0) {
      let s = 0;
      const q = Math.min(30, n - i);
      for (let k = 0; k < q; k++) s += a[i + k] + b[i + k];
      s /= q;
      if (s > sMax) sMax = s;
    }
  }
  const L = (x) => -0.691 + db10(x);
  let g = blocks.filter((x) => L(x) > -70);
  if (!g.length) return { lufs: -70, momentary: L(mMax), short: L(sMax) };
  const rel = L(g.reduce((s, x) => s + x, 0) / g.length) - 10;
  g = g.filter((x) => L(x) > rel);
  return { lufs: L(g.reduce((s, x) => s + x, 0) / g.length), momentary: L(mMax), short: L(sMax) };
}

export function peakRms(l, r) {
  let p = 0;
  let e = 0;
  let clip = 0;
  for (let i = 0; i < l.length; i++) {
    const a = Math.abs(l[i]);
    const b = Math.abs(r[i]);
    const m = a > b ? a : b;
    if (m > p) p = m;
    if (m >= 0.9999) clip++;
    e += l[i] * l[i] + r[i] * r[i];
  }
  return { peak: gainToDb(p), rms: db10(e / (2 * l.length || 1)), clip };
}

/** Average power in each band, dB relative to the total; plus centroid. */
export function spectrum(l, r, sr, size = 4096, frames = 300) {
  const fft = new FFT(size);
  const P = new Float64Array(size / 2);
  const tmp = new Float32Array(size / 2);
  const m = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) m[i] = (l[i] + r[i]) * 0.5;
  const s = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) s[i] = (l[i] - r[i]) * 0.5;
  const hop = Math.max(size / 2, Math.floor(l.length / frames));
  let c = 0;
  for (let at = 0; at === 0 || at + size <= l.length; at += hop) {
    fft.power(m, at, tmp);
    for (let k = 0; k < tmp.length; k++) P[k] += tmp[k];
    fft.power(s, at, tmp);
    for (let k = 0; k < tmp.length; k++) P[k] += tmp[k];
    c++;
  }
  const hz = sr / size;
  let tot = 0;
  let cen = 0;
  for (let k = 1; k < P.length; k++) {
    P[k] /= c;
    if (k * hz >= 20) {
      tot += P[k];
      cen += P[k] * k * hz;
    }
  }
  const bands = BANDS.map(([, lo, hi]) => {
    let e = 0;
    for (let k = Math.max(1, Math.ceil(lo / hz)); k * hz < hi && k < P.length; k++) e += P[k];
    return db10(e / (tot || 1));
  });
  return { bands, centroid: tot ? cen / tot : 0, power: P, hz };
}

export function stereo(l, r) {
  let ll = 0;
  let rr = 0;
  let lr = 0;
  for (let i = 0; i < l.length; i++) {
    ll += l[i] * l[i];
    rr += r[i] * r[i];
    lr += l[i] * r[i];
  }
  const m = ll + rr + 2 * lr;
  const s = ll + rr - 2 * lr;
  return { corr: ll && rr ? lr / Math.sqrt(ll * rr) : 1, width: m > 0 ? Math.sqrt(Math.max(0, s) / m) : 0, balance: db10(rr / (ll || 1e-12)) };
}

/** Times (s) and strengths where new sounds start. */
export function onsets(l, r, sr) {
  const hop = Math.round(sr * 0.005);
  const n = Math.floor(l.length / hop);
  const e = new Float64Array(n);
  let z = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < hop; k++) {
      const x = l[i * hop + k] + r[i * hop + k];
      s += (x - z) * (x - z) + x * x * 0.02;
      z = x;
    }
    e[i] = Math.log10(1e-8 + s / hop);
  }
  const out = [];
  let last = -99;
  for (let i = 0; i < n; i++) {
    let base = 0;
    let c = 0;
    for (let k = 2; k <= 8; k++) if (i - k >= 0) {
      base += e[i - k];
      c++;
    }
    base = c ? base / c : -8;
    const rise = e[i] - base;
    if (rise > 0.55 && e[i] > -5.6 && i - last > 9 && (i + 1 >= n || e[i] >= e[i + 1] - 0.35)) {
      out.push({ t: (i * hop) / sr, k: rise });
      last = i;
    }
  }
  return out;
}

/** Strongest pitch in a window, by autocorrelation. 0 when there is none. */
export function pitchAt(x, at, sr, size = 2048) {
  const n = Math.min(size, x.length - at);
  if (n < 256) return 0;
  let e = 0;
  for (let i = 0; i < n; i++) e += x[at + i] * x[at + i];
  if (e / n < 1e-7) return 0;
  const minL = Math.floor(sr / 4000);
  const maxL = Math.min(Math.floor(sr / 32), Math.floor(n * 0.7));
  const c = new Float64Array(maxL + 2);
  let best = 0;
  for (let lag = minL; lag <= maxL; lag++) {
    let s = 0;
    let q = 0;
    const m = n - lag;
    for (let i = 0; i < m; i += 1) {
      s += x[at + i] * x[at + i + lag];
      q += x[at + i] * x[at + i] + x[at + i + lag] * x[at + i + lag];
    }
    c[lag] = q > 0 ? (2 * s) / q : 0;
    if (c[lag] > best) best = c[lag];
  }
  if (best < 0.55) return 0;
  for (let lag = minL + 1; lag < maxL; lag++) {
    if (c[lag] > best * 0.9 && c[lag] >= c[lag - 1] && c[lag] >= c[lag + 1]) {
      const a = c[lag - 1];
      const b = c[lag];
      const d = c[lag + 1];
      const f = (a - d) / (2 * (a - 2 * b + d) || 1);
      return sr / (lag + (Math.abs(f) < 1 ? f : 0));
    }
  }
  return 0;
}

/** A short table of how a sound moves: time, level, pitch, brightness. Good for sound effects. */
export function contour(l, r, sr, rows = 12) {
  const n = l.length;
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) m[i] = (l[i] + r[i]) * 0.5;
  const out = [];
  const fft = new FFT(1024);
  const P = new Float32Array(512);
  const step = Math.max(1, Math.floor(n / rows));
  for (let k = 0; k < rows; k++) {
    const at = Math.min(n - 1, k * step);
    let e = 0;
    let c = 0;
    for (let i = at; i < Math.min(n, at + step); i++, c++) e += m[i] * m[i];
    fft.power(m, at, P);
    let tot = 0;
    let cen = 0;
    for (let b = 1; b < 512; b++) {
      tot += P[b];
      cen += (P[b] * b * sr) / 1024;
    }
    out.push({ t: at / sr, db: db10(e / (c || 1)), hz: pitchAt(m, at, sr), bright: tot > 1e-12 ? cen / tot : 0 });
  }
  return out;
}

/** Everything at once. opts.tempo adds beat positions, opts.kind 'mix' | 'sfx' picks the advice. */
export function analyze({ l, r, sr }, opts = {}) {
  const a = { seconds: l.length / sr, ...loudness(l, r, sr), ...peakRms(l, r), ...stereo(l, r) };
  a.crest = a.peak - a.rms;
  const s = spectrum(l, r, sr, l.length < 16384 ? 2048 : 4096);
  a.bands = Object.fromEntries(BANDS.map(([n], i) => [n, r1(s.bands[i])]));
  a.centroid = s.centroid;
  const on = onsets(l, r, sr);
  a.onsets = on.length;
  if (opts.tempo) a.onsetBeats = on.slice(0, 64).map((o) => r1(((o.t * opts.tempo) / 60) * 10) / 10);
  a.onsetTimes = on.slice(0, 64).map((o) => Math.round(o.t * 1000) / 1000);
  a.notes = advice(a, s, opts.kind || 'mix');
  return a;
}

function advice(a, s, kind) {
  const n = [];
  if (a.peak < -60) return ['Silence. Check that the track has notes in this range, is not muted, and that its volume is up.'];
  if (a.clip > 0) n.push(`Clips ${a.clip} samples: lower the master, or put a limiter last on it.`);
  if (kind === 'mix') {
    s.bands.forEach((b, i) => {
      const d = b - TARGET[i];
      const name = BANDS[i][0];
      const [lo, hi] = [BANDS[i][1], BANDS[i][2]];
      if (d > 6 && i > 1) n.push(`${name} (${lo}-${hi} Hz) is about ${Math.round(d)} dB hotter than a typical mix.`);
      else if (d > 5 && i <= 1) n.push(`${name} (${lo}-${hi} Hz) dominates, about ${Math.round(d)} dB over typical. High-pass what isn't kick or bass, or turn them down.`);
      else if (d < -9 && i > 0) n.push(`${name} (${lo}-${hi} Hz) is thin, about ${Math.round(-d)} dB under typical.`);
    });
    if (a.lufs < -20) n.push('Quiet overall. Raise the master limiter gain when the balance is right.');
    if (a.lufs > -8) n.push('Very loud: transients may be flattened.');
    if (a.crest < 7) n.push(`Only ${r1(a.crest)} dB between peaks and average: heavily squashed.`);
    if (a.corr < 0) n.push('Left and right fight each other: it will thin out in mono. Reduce width.');
    else if (a.width < 0.06) n.push('Almost mono. Pan hats and percussion, or send keys and pads to the reverb.');
    if (Math.abs(a.balance) > 2.5) n.push(`Leans ${a.balance > 0 ? 'right' : 'left'} by ${r1(Math.abs(a.balance))} dB.`);
  } else {
    if (a.peak < -12) n.push(`Peaks at ${r1(a.peak)} dB: turn it up for a usable one-shot.`);
    if (a.seconds > 0.3 && a.onsetTimes[0] > 0.06) n.push(`Starts ${Math.round(a.onsetTimes[0] * 1000)} ms late: move the first layer to 0 for a responsive sound.`);
  }
  if (!n.length) n.push(kind === 'mix' ? 'Balanced: nothing stands out.' : 'Level and start look right.');
  return n;
}

/** The report Claude reads. */
export function describe(a, title = '') {
  const bar = (v, t) => (v - t > 0 ? '+' : '') + r1(v - t).toFixed(1);
  const L = [];
  if (title) L.push(title);
  L.push(`${a.seconds.toFixed(2)} s | ${r1(a.lufs)} LUFS (loudest moment ${r1(a.momentary)}) | peak ${r1(a.peak)} dB | crest ${r1(a.crest)} dB`);
  L.push('Bands, dB of total (difference from a typical mix): ' + BANDS.map(([n], i) => `${n} ${a.bands[n].toFixed(1)} (${bar(a.bands[n], TARGET[i])})`).join(', '));
  L.push(`Stereo: correlation ${a.corr.toFixed(2)}, width ${Math.round(a.width * 100)}% | brightness centre ${Math.round(a.centroid)} Hz | ${a.onsets} onsets`);
  L.push(...a.notes.map((x) => '- ' + x));
  return L.join('\n');
}
export function describeContour(rows) {
  return ['time     level    pitch     brightness', ...rows.map((c) => `${c.t.toFixed(3)}s  ${c.db <= -80 ? ' silent ' : c.db.toFixed(1).padStart(6) + 'dB'}  ${(c.hz ? Math.round(c.hz) + 'Hz' : '-').padStart(7)}  ${c.db <= -80 ? '' : Math.round(c.bright) + 'Hz'}`)].join('\n');
}
