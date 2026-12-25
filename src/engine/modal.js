// Things that ring when struck: piano strings, mallets, bells, glass, metal.
// Each overtone is a two-multiply resonator, so rich sounds stay cheap.
import { TAU, OnePole, SVF, mtof, semis, t60Mul, clamp } from './dsp.js';
import { PolyBase, velGain } from './voices.js';

/** [ratio, gain, decay multiplier] per overtone, base decay at C4, extra knock pitch. */
export const MATERIALS = {
  marimba: { T: 1.1, knock: 0.7, m: [[1, 1, 1], [3.93, 0.34, 0.32], [9.24, 0.14, 0.14], [16.3, 0.05, 0.07]] },
  vibes: { T: 6, knock: 0.35, m: [[1, 1, 1], [3.98, 0.2, 0.42], [10.7, 0.09, 0.16], [18.1, 0.03, 0.08]] },
  glock: { T: 3.6, knock: 0.3, m: [[1, 1, 1], [2.756, 0.42, 0.55], [5.404, 0.3, 0.35], [8.933, 0.16, 0.2], [13.34, 0.07, 0.12]] },
  kalimba: { T: 2, knock: 1.1, m: [[1, 1, 1], [2.01, 0.09, 0.5], [5.92, 0.22, 0.14], [11.6, 0.09, 0.07]] },
  musicbox: { T: 2.6, knock: 0.5, m: [[1, 1, 1], [2, 0.12, 0.7], [6.27, 0.3, 0.26], [17.55, 0.07, 0.09]] },
  bell: { T: 8, knock: 0.4, m: [[0.5, 0.5, 1.5], [1, 0.7, 1], [1.183, 0.5, 0.85], [1.506, 0.28, 0.65], [2, 0.9, 0.55], [2.514, 0.3, 0.45], [2.662, 0.26, 0.4], [3.011, 0.32, 0.36], [4.166, 0.22, 0.26], [5.433, 0.16, 0.2], [6.79, 0.1, 0.16], [8.21, 0.06, 0.12]] },
  tubular: { T: 6, knock: 0.5, m: [[0.617, 0.22, 1.2], [1.21, 0.42, 1.05], [2, 1, 1], [2.99, 0.7, 0.72], [4.17, 0.5, 0.5], [5.56, 0.3, 0.36], [7.13, 0.16, 0.25], [8.9, 0.08, 0.18]] },
  steelpan: { T: 1.7, knock: 0.5, m: [[1, 1, 1], [2.003, 0.75, 0.8], [2.99, 0.36, 0.5], [4.02, 0.26, 0.36], [5.08, 0.12, 0.2], [6.2, 0.07, 0.14]] },
  glass: { T: 4, knock: 0.25, m: [[1, 1, 1], [2.32, 0.55, 0.75], [4.25, 0.38, 0.55], [6.63, 0.22, 0.38], [9.38, 0.12, 0.25]] },
  wood: { T: 0.22, knock: 1.3, m: [[1, 1, 1], [2.57, 0.5, 0.6], [4.9, 0.26, 0.32], [7.3, 0.12, 0.2]] },
  metal: { T: 2.8, knock: 0.6, m: [[1, 0.8, 1], [1.47, 0.6, 0.9], [2.09, 0.7, 0.8], [2.56, 0.5, 0.7], [3.39, 0.45, 0.6], [4.08, 0.4, 0.5], [5.21, 0.28, 0.4], [6.3, 0.22, 0.3], [7.9, 0.16, 0.24], [9.6, 0.1, 0.18]] },
};

const MAX = 48;

/** A bank of decaying sines, summed to left and right. */
export class Bank {
  constructor() {
    this.a = new Float64Array(MAX);
    this.b = new Float64Array(MAX);
    this.c1 = new Float64Array(MAX);
    this.c2 = new Float64Array(MAX);
    this.pl = new Float64Array(MAX);
    this.pr = new Float64Array(MAX);
    this.n = 0;
  }
  clear() {
    this.n = 0;
  }
  add(freq, gain, t60, pan, sr) {
    if (this.n >= MAX || freq > sr * 0.42 || freq < 12 || Math.abs(gain) < 0.0004) return;
    const k = this.n++;
    const w = (TAU * freq) / sr;
    const r = t60Mul(t60, sr);
    this.c1[k] = 2 * r * Math.cos(w);
    this.c2[k] = -r * r;
    this.a[k] = Math.sin(w) * gain;
    this.b[k] = 0;
    this.pl[k] = 1 - Math.max(0, pan);
    this.pr[k] = 1 + Math.min(0, pan);
  }
  /** Adds to l/r scratch buffers, n samples. */
  render(l, r, n) {
    for (let k = 0; k < this.n; k++) {
      let a = this.a[k];
      let b = this.b[k];
      const c1 = this.c1[k];
      const c2 = this.c2[k];
      const pl = this.pl[k];
      const pr = this.pr[k];
      for (let i = 0; i < n; i++) {
        l[i] += a * pl;
        r[i] += a * pr;
        const y = c1 * a + c2 * b;
        b = a;
        a = y;
      }
      this.a[k] = a;
      this.b[k] = b;
    }
  }
}

const tl = new Float64Array(128);
const tr = new Float64Array(128);

class RingVoice {
  constructor(sr) {
    this.sr = sr;
    this.bank = new Bank();
    this.nf = new SVF();
  }
  begin(v, p, rng, T, attack, knockHz, knock, knockT) {
    this.rng = rng;
    this.t = 0;
    this.rel = 1;
    this.rm = 1;
    this.att = Math.max(1, attack * this.sr);
    this.level = 1;
    this.lm = t60Mul(T, this.sr);
    this.ne = knock;
    this.nd = t60Mul(knockT, this.sr);
    this.nf.reset();
    this.nf.set(knockHz, 0.9, this.sr);
    this.g = velGain(v, p.vel);
  }
  release(p) {
    this.rm = t60Mul(p.rel * 1.5, this.sr);
  }
  render(L, R, from, to, p, own) {
    const n = to - from;
    for (let i = 0; i < n; i++) tl[i] = tr[i] = 0;
    this.bank.render(tl, tr, n);
    const g = this.g * own.gain;
    const tm = own.trem;
    for (let i = 0; i < n; i++) {
      const a = this.t < this.att ? this.t / this.att : 1;
      this.t++;
      this.rel *= this.rm;
      let x = 0;
      if (this.ne > 0.0004) {
        this.ne *= this.nd;
        this.nf.tick(this.rng.bi());
        x = this.nf.bp * this.nf.k * this.ne;
      }
      const e = a * this.rel * g;
      const m = tm ? tm[from + i] : 0;
      L[from + i] += (tl[i] + x) * e * (1 + m);
      R[from + i] += (tr[i] + x) * e * (1 - m);
    }
    for (let i = 0; i < n; i++) this.level *= this.lm;
    if (this.rel * this.level < 0.0005) this.on = false;
  }
}

class PianoVoice extends RingVoice {
  start(note, v, p, rng) {
    const sr = this.sr;
    const f0 = mtof(note);
    const B = 0.00009 + 0.00028 * Math.pow(2, (note - 60) / 13);
    const hard = clamp(p.hard * 0.85 + 0.12, 0, 1) * (0.45 + 0.65 * v);
    const fc = 380 * Math.pow(26, hard) + f0 * 0.75;
    const T0 = clamp(11 * Math.pow(2, (48 - note) / 17), 0.5, 22) * p.decay;
    const bank = this.bank;
    bank.clear();
    const det = p.chorus / 100 / 2;
    const base = clamp((note - 62) / 36, -1, 1) * p.width * 0.45;
    const N = Math.min(22, Math.floor(9500 / f0) + 1);
    let norm = 0;
    const amps = [];
    for (let k = 1; k <= N; k++) {
      const f = k * f0 * Math.sqrt(1 + B * k * k);
      const hit = Math.abs(Math.sin(k * Math.PI * 0.121)) + 0.05;
      const a = (hit / Math.pow(k, 0.55)) * Math.exp(-f / fc);
      amps.push([f, a, k]);
      norm += a * a;
    }
    const g = 0.34 / Math.sqrt(norm + 1e-9);
    for (const [f, a, k] of amps) {
      const T = T0 / (1 + Math.pow(f / 1900, 1.15)) / (1 + k * 0.035);
      const s = (k & 1 ? 1 : -1) * p.width * 0.16;
      // two strings, slightly apart: gives the beating and the long quiet tail
      bank.add(f * semis(det), a * g * 0.62, T * 0.55, base + s, sr);
      bank.add(f * semis(-det), a * g * 0.42, T * 1.5, base - s, sr);
    }
    this.begin(v, p, rng, T0 * 1.5, 0.0009 + (1 - hard) * 0.0045, 260 + hard * 1500, p.mech * 0.16 * (0.4 + v), 0.055);
  }
}

class MalletVoice extends RingVoice {
  start(note, v, p, rng) {
    const sr = this.sr;
    const mat = MATERIALS[p.mat] || MATERIALS.marimba;
    const f0 = mtof(note);
    const T0 = clamp(mat.T * Math.pow(2, (60 - note) / 20), 0.05, 24) * p.decay;
    const hard = p.hard * (0.5 + 0.6 * v);
    const fc = 700 * Math.pow(24, hard) + f0 * 0.7;
    const bank = this.bank;
    bank.clear();
    const base = clamp((note - 66) / 30, -1, 1) * p.width * 0.6;
    let norm = 0;
    const list = mat.m.map(([r, g, d], i) => {
      const ratio = r <= 1 ? r : Math.pow(r, 1 + p.warp * 0.3);
      const f = f0 * ratio;
      const where = i === 0 ? 1 : 0.35 + Math.abs(Math.cos(p.pos * Math.PI * (i + 0.6))) * 0.9;
      const a = g * where * Math.exp(-f / fc) * Math.exp(f0 / fc);
      norm += a * a;
      return [f, a, d];
    });
    const g = 0.4 / Math.sqrt(Math.max(0.25, norm));
    list.forEach(([f, a, d], i) => bank.add(f, a * g, Math.max(0.02, T0 * d), clamp(base + (i & 1 ? 0.2 : -0.2) * p.width, -1, 1), sr));
    this.begin(v, p, rng, T0 * 1.6, 0.0003 + (1 - hard) * 0.0025, clamp(f0 * 2.2, 300, 5000), p.noise * mat.knock * 0.3 * (0.3 + v), 0.02 + (1 - hard) * 0.03);
  }
}

class Ringing extends PolyBase {
  constructor(sr, ctx, n, make) {
    super(sr, ctx, n, make);
    this.tb = new Float64Array(128);
    this.tp = 0;
    this.trem = null;
  }
  process(L, R, from, to) {
    const p = this.p;
    if (p.trem > 0.002) {
      const d = (TAU * p.trate) / this.sr;
      for (let i = from; i < to; i++) {
        this.tp += d;
        this.tb[i] = Math.sin(this.tp) * p.trem * 0.6;
      }
      this.tp %= TAU;
      this.trem = this.tb;
    } else this.trem = null;
    super.process(L, R, from, to);
  }
}
export class Piano extends Ringing {
  constructor(sr, ctx) {
    super(sr, ctx, 16, () => new PianoVoice(sr));
  }
}
export class Mallet extends Ringing {
  constructor(sr, ctx) {
    super(sr, ctx, 20, () => new MalletVoice(sr));
  }
}

export { OnePole };
