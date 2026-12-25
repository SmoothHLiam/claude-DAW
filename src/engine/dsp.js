// DSP building blocks. No DOM, no Node, no allocation inside audio loops.

export const TAU = Math.PI * 2;
export const BLOCK = 128;

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dbToGain = (db) => (db <= -90 ? 0 : Math.pow(10, db / 20));
export const gainToDb = (g) => (g <= 1e-6 ? -120 : 20 * Math.log10(g));
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const semis = (s) => Math.pow(2, s / 12);

/** Per-sample coefficient that covers ~63% of the distance in `sec`. */
export const tauCoef = (sec, sr) => (sec <= 0 ? 1 : 1 - Math.exp(-1 / (sec * sr)));
/** Per-sample multiplier that decays by 60 dB in `sec`. */
export const t60Mul = (sec, sr) => (sec <= 0 ? 0 : Math.exp(-6.907755 / (sec * sr)));

/** Cheap tanh: exact at 0, saturates smoothly at +-1. */
export function softclip(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Deterministic noise, so a render is repeatable. */
export class Rng {
  constructor(seed = 1) {
    this.seed(seed);
  }
  seed(seed) {
    // scramble so that neighbouring seeds do not give neighbouring noise
    let s = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ 0x5bd1e995) | 0;
    this.s = s || 0x1234567;
  }
  next() {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x;
    return (x >>> 0) / 4294967296;
  }
  bi() {
    return this.next() * 2 - 1;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
}

/** Pink noise (Kellet's filter bank) from a white source. */
export class Pink {
  constructor(rng) {
    this.r = rng;
    this.a = this.b = this.c = this.d = this.e = this.f = this.g = 0;
  }
  next() {
    const w = this.r.bi();
    this.a = 0.99886 * this.a + w * 0.0555179;
    this.b = 0.99332 * this.b + w * 0.0750759;
    this.c = 0.969 * this.c + w * 0.153852;
    this.d = 0.8665 * this.d + w * 0.3104856;
    this.e = 0.55 * this.e + w * 0.5329522;
    this.f = -0.7616 * this.f - w * 0.016898;
    const p = this.a + this.b + this.c + this.d + this.e + this.f + this.g + w * 0.5362;
    this.g = w * 0.115926;
    return p * 0.11;
  }
}

/** One-pole low-pass. `hp(x)` gives the complementary high-pass. */
export class OnePole {
  constructor() {
    this.z = 0;
    this.a = 1;
  }
  set(freq, sr) {
    this.a = 1 - Math.exp((-TAU * Math.min(freq, sr * 0.49)) / sr);
  }
  lp(x) {
    return (this.z += this.a * (x - this.z));
  }
  hp(x) {
    this.z += this.a * (x - this.z);
    return x - this.z;
  }
  reset() {
    this.z = 0;
  }
}

export class DcBlock {
  constructor() {
    this.x = 0;
    this.y = 0;
  }
  tick(x) {
    const y = x - this.x + 0.9975 * this.y;
    this.x = x;
    this.y = y;
    return y;
  }
}

/** Zero-delay state-variable filter. After tick(): .lp .bp .hp hold the outputs. */
export class SVF {
  constructor() {
    this.s1 = 0;
    this.s2 = 0;
    this.a1 = 1;
    this.a2 = 0;
    this.a3 = 0;
    this.k = 1;
    this.lp = 0;
    this.bp = 0;
    this.hp = 0;
  }
  set(freq, q, sr) {
    const g = Math.tan((Math.PI * clamp(freq, 8, sr * 0.475)) / sr);
    const k = 1 / Math.max(0.05, q);
    this.k = k;
    this.a1 = 1 / (1 + g * (g + k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  tick(x) {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.lp = v2;
    this.bp = v1;
    this.hp = x - this.k * v1 - v2;
    return v2;
  }
  reset() {
    this.s1 = this.s2 = this.lp = this.bp = this.hp = 0;
  }
}

/** RBJ biquad, transposed direct form II. */
export class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = this.b2 = this.a1 = this.a2 = 0;
    this.z1 = this.z2 = 0;
  }
  copy(o) {
    this.b0 = o.b0;
    this.b1 = o.b1;
    this.b2 = o.b2;
    this.a1 = o.a1;
    this.a2 = o.a2;
  }
  set(type, freq, q, gainDb, sr) {
    const c = biquadCoefs(type, freq, q, gainDb, sr);
    this.b0 = c[0];
    this.b1 = c[1];
    this.b2 = c[2];
    this.a1 = c[3];
    this.a2 = c[4];
  }
  tick(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset() {
    this.z1 = this.z2 = 0;
  }
}

/** [b0,b1,b2,a1,a2] normalised. Also used by the UI to draw EQ curves. */
export function biquadCoefs(type, freq, q, gainDb, sr) {
  const w = (TAU * clamp(freq, 5, sr * 0.49)) / sr;
  const cs = Math.cos(w);
  const sn = Math.sin(w);
  const al = sn / (2 * Math.max(0.05, q));
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lp':
      b1 = 1 - cs;
      b0 = b2 = b1 / 2;
      a0 = 1 + al;
      a1 = -2 * cs;
      a2 = 1 - al;
      break;
    case 'hp':
      b1 = -(1 + cs);
      b0 = b2 = -b1 / 2;
      a0 = 1 + al;
      a1 = -2 * cs;
      a2 = 1 - al;
      break;
    case 'bp':
      b0 = al;
      b1 = 0;
      b2 = -al;
      a0 = 1 + al;
      a1 = -2 * cs;
      a2 = 1 - al;
      break;
    case 'notch':
      b0 = b2 = 1;
      b1 = -2 * cs;
      a0 = 1 + al;
      a1 = -2 * cs;
      a2 = 1 - al;
      break;
    case 'ap':
      b0 = 1 - al;
      b1 = -2 * cs;
      b2 = 1 + al;
      a0 = 1 + al;
      a1 = -2 * cs;
      a2 = 1 - al;
      break;
    case 'loshelf': {
      const s = 2 * Math.sqrt(A) * al;
      b0 = A * (A + 1 - (A - 1) * cs + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cs);
      b2 = A * (A + 1 - (A - 1) * cs - s);
      a0 = A + 1 + (A - 1) * cs + s;
      a1 = -2 * (A - 1 + (A + 1) * cs);
      a2 = A + 1 + (A - 1) * cs - s;
      break;
    }
    case 'hishelf': {
      const s = 2 * Math.sqrt(A) * al;
      b0 = A * (A + 1 + (A - 1) * cs + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cs);
      b2 = A * (A + 1 + (A - 1) * cs - s);
      a0 = A + 1 - (A - 1) * cs + s;
      a1 = 2 * (A - 1 - (A + 1) * cs);
      a2 = A + 1 - (A - 1) * cs - s;
      break;
    }
    default: // peak
      b0 = 1 + al * A;
      b1 = -2 * cs;
      b2 = 1 - al * A;
      a0 = 1 + al / A;
      a1 = -2 * cs;
      a2 = 1 - al / A;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** Magnitude in dB of a biquad at `freq`. */
export function biquadDb(c, freq, sr) {
  const w = (TAU * freq) / sr;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  const nr = c[0] + c[1] * c1 + c[2] * c2;
  const ni = -(c[1] * s1 + c[2] * s2);
  const dr = 1 + c[3] * c1 + c[4] * c2;
  const di = -(c[3] * s1 + c[4] * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-20);
}

/** Power-of-two ring buffer with fractional reads. */
export class DelayLine {
  constructor(maxSamples) {
    let n = 2;
    while (n < maxSamples + 4) n <<= 1;
    this.buf = new Float32Array(n);
    this.mask = n - 1;
    this.w = 0;
  }
  write(x) {
    this.w = (this.w + 1) & this.mask;
    this.buf[this.w] = x;
  }
  /** Integer delay; 0 is the sample just written. */
  at(d) {
    return this.buf[(this.w - d) & this.mask];
  }
  read(d) {
    const i = d | 0;
    const f = d - i;
    const a = this.buf[(this.w - i) & this.mask];
    const b = this.buf[(this.w - i - 1) & this.mask];
    return a + (b - a) * f;
  }
  /** Third-order read for modulated and pitched delays. */
  read3(d) {
    const i = d | 0;
    const f = d - i;
    const m = this.mask;
    const p = this.w - i;
    const y0 = this.buf[(p + 1) & m];
    const y1 = this.buf[p & m];
    const y2 = this.buf[(p - 1) & m];
    const y3 = this.buf[(p - 2) & m];
    const c0 = y1;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    return ((c3 * f + c2) * f + c1) * f + c0;
  }
  clear() {
    this.buf.fill(0);
  }
}

/** Analogue-style ADSR: exponential segments, retriggers from its current level. */
export class ADSR {
  constructor(sr) {
    this.sr = sr;
    this.v = 0;
    this.stage = 0; // 0 off, 1 attack, 2 decay/sustain, 3 release
    this.set(0.005, 0.2, 0.7, 0.2);
  }
  set(a, d, s, r) {
    this.ac = tauCoef(Math.max(0.0004, a) / 1.8, this.sr);
    this.dc = tauCoef(Math.max(0.002, d) / 4, this.sr);
    this.rc = tauCoef(Math.max(0.003, r) / 4, this.sr);
    this.s = s;
  }
  on(reset) {
    if (reset) this.v = 0;
    this.stage = 1;
  }
  off() {
    if (this.stage) this.stage = 3;
  }
  kill() {
    this.stage = 0;
    this.v = 0;
  }
  tick() {
    switch (this.stage) {
      case 1:
        this.v += (1.2 - this.v) * this.ac;
        if (this.v >= 1) {
          this.v = 1;
          this.stage = 2;
        }
        break;
      case 2:
        this.v += (this.s - this.v) * this.dc;
        if (this.s < 0.0005 && this.v < 0.0003) this.kill();
        break;
      case 3:
        this.v += (0 - this.v) * this.rc;
        if (this.v < 0.0002) this.kill();
        break;
    }
    return this.v;
  }
}

/** LFO, value in -1..1. Shapes: sine tri saw(up) square random(sample+hold) */
export function lfoShape(shape, ph, held) {
  switch (shape) {
    case 'tri':
      return ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph;
    case 'saw':
      return 2 * ph - 1;
    case 'square':
      return ph < 0.5 ? 1 : -1;
    case 'random':
      return held;
    default:
      return Math.sin(TAU * ph);
  }
}

/** Band-limited step correction. t: phase 0..1, dt: phase increment. */
export function blep(t, dt) {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

/** 2x oversampler: half-band polyphase allpass, ~80 dB rejection. */
const HA = [0.06029739095712437, 0.4125907203610563, 0.7727156537429234];
const HB = [0.21597144456092948, 0.6043586264658363, 0.9238861386532906];
class HalfBand {
  constructor(c) {
    this.c0 = c[0];
    this.c1 = c[1];
    this.c2 = c[2];
    this.x0 = this.x1 = this.x2 = 0;
    this.y0 = this.y1 = this.y2 = 0;
  }
  tick(x) {
    const a = this.c0 * (x - this.y0) + this.x0;
    this.x0 = x;
    this.y0 = a;
    const b = this.c1 * (a - this.y1) + this.x1;
    this.x1 = a;
    this.y1 = b;
    const c = this.c2 * (b - this.y2) + this.x2;
    this.x2 = b;
    this.y2 = c;
    return c;
  }
}
export class Over2 {
  constructor() {
    this.ua = new HalfBand(HA);
    this.ub = new HalfBand(HB);
    this.da = new HalfBand(HA);
    this.db = new HalfBand(HB);
    this.prev = 0;
  }
  /** Run `fn` at twice the sample rate. */
  run(x, fn) {
    const e = fn(this.ua.tick(x));
    const o = fn(this.ub.tick(x));
    const y = 0.5 * (this.da.tick(e) + this.prev);
    this.prev = this.db.tick(o);
    return y;
  }
}

/** A value that glides to its target, for click-free gain and pan. */
export class Smooth {
  constructor(v = 0) {
    this.v = v;
    this.t = v;
    this.step = 0;
  }
  to(t, n) {
    this.t = t;
    this.step = (t - this.v) / n;
  }
  jump(v) {
    this.v = this.t = v;
    this.step = 0;
  }
  tick() {
    if (this.step !== 0) {
      this.v += this.step;
      if ((this.step > 0 && this.v >= this.t) || (this.step < 0 && this.v <= this.t)) {
        this.v = this.t;
        this.step = 0;
      }
    }
    return this.v;
  }
}

/** Piecewise curve [[time,value],...] read with a moving cursor. */
export class Curve {
  /** `log`: interpolate geometrically (right for frequency). */
  constructor(points, log = false, scaleTime = 1) {
    const n = points.length;
    this.t = new Float64Array(n);
    this.v = new Float64Array(n);
    this.n = n;
    this.log = log;
    for (let i = 0; i < n; i++) {
      this.t[i] = points[i][0] * scaleTime;
      this.v[i] = log ? Math.log(Math.max(1e-3, points[i][1])) : points[i][1];
    }
    this.i = 0;
  }
  at(time) {
    const { t, v, n } = this;
    if (n === 0) return 0;
    while (this.i < n - 1 && time >= t[this.i + 1]) this.i++;
    const i = this.i;
    let y;
    if (time <= t[i] || i === n - 1) y = v[i];
    else y = v[i] + ((v[i + 1] - v[i]) * (time - t[i])) / (t[i + 1] - t[i]);
    return this.log ? Math.exp(y) : y;
  }
  get end() {
    return this.n ? this.t[this.n - 1] : 0;
  }
}

/** Real FFT magnitude helper (radix-2, in place on re/im). */
export class FFT {
  constructor(n) {
    this.n = n;
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((TAU * i) / n);
      this.sin[i] = Math.sin((TAU * i) / n);
    }
    this.rev = new Uint32Array(n);
    let bits = 0;
    while (1 << bits < n) bits++;
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.re = new Float32Array(n);
    this.im = new Float32Array(n);
    this.win = new Float32Array(n);
    for (let i = 0; i < n; i++) this.win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / n);
  }
  /** Windowed power spectrum of `src` starting at `off`; returns n/2 powers. */
  power(src, off, out) {
    const { n, re, im, rev, win } = this;
    for (let i = 0; i < n; i++) {
      const s = src[off + i];
      re[rev[i]] = (s === undefined ? 0 : s) * win[i];
      im[i] = 0;
    }
    this.run();
    const k = 16 / (n * n) / 1.5; // Hann: coherent power, noise-gain corrected
    for (let i = 0; i < n / 2; i++) out[i] = (re[i] * re[i] + im[i] * im[i]) * k;
    return out;
  }
  run() {
    const { n, re, im, cos, sin } = this;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tr = re[l] * cos[k] + im[l] * sin[k];
          const ti = im[l] * cos[k] - re[l] * sin[k];
          re[l] = re[j] - tr;
          im[l] = im[j] - ti;
          re[j] += tr;
          im[j] += ti;
        }
      }
    }
  }
}
