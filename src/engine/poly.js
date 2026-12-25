// Poly Synth: subtractive voice with unison, FM, a zero-delay filter and one LFO.
import { TAU, SVF, ADSR, Rng, softclip, clamp, blep, lfoShape, semis, mtof } from './dsp.js';
import { PolyBase, velGain } from './voices.js';
import { SYNC } from '../core/devices.js';

const CH = 16; // control-rate chunk
const VOWELS = [
  [800, 1150, 2900, 1, 0.5, 0.2], [400, 1700, 2600, 1, 0.32, 0.22], [310, 2100, 2900, 1, 0.22, 0.2],
  [450, 800, 2830, 1, 0.4, 0.12], [325, 700, 2700, 1, 0.25, 0.06],
];

/** Three formants, morphing a > e > i > o > u as m goes 0..1. */
export class VowelFilter {
  constructor() {
    this.f = [new SVF(), new SVF(), new SVF()];
    this.g = [1, 0.5, 0.2];
  }
  set(m, q, sr) {
    const x = clamp(m, 0, 1) * 4;
    const i = Math.min(3, x | 0);
    const t = x - i;
    for (let k = 0; k < 3; k++) {
      const hz = VOWELS[i][k] + (VOWELS[i + 1][k] - VOWELS[i][k]) * t;
      this.g[k] = VOWELS[i][k + 3] + (VOWELS[i + 1][k + 3] - VOWELS[i][k + 3]) * t;
      this.f[k].set(hz, 5 + q * 16, sr);
    }
  }
  tick(x) {
    let y = 0;
    for (let k = 0; k < 3; k++) {
      this.f[k].tick(x);
      y += this.f[k].bp * this.f[k].k * this.g[k];
    }
    return y * 2.2;
  }
  reset() {
    for (const f of this.f) f.reset();
  }
}

class Osc {
  constructor() {
    this.ph = new Float64Array(7);
  }
  start(n, rng, random) {
    for (let u = 0; u < 7; u++) this.ph[u] = random ? rng.next() : 0;
  }
  /** Add n samples of a wave to l/r. mod: optional phase modulation in cycles. */
  add(wave, inc, ratios, gl, gr, uni, l, r, n, level, pw, mod) {
    for (let u = 0; u < uni; u++) {
      let p = this.ph[u];
      const d = inc * ratios[u];
      const a = gl[u] * level;
      const b = gr[u] * level;
      if (d >= 0.48) continue;
      if (mod) {
        for (let i = 0; i < n; i++) {
          p += d;
          if (p >= 1) p -= 1;
          let q = p + mod[i];
          q -= Math.floor(q);
          let s;
          if (wave === 'sine') s = Math.sin(TAU * q);
          else if (wave === 'tri') s = 4 * Math.abs(q - 0.5) - 1;
          else if (wave === 'saw') s = 2 * q - 1 - blep(q, d);
          else {
            let q2 = q + 1 - pw;
            if (q2 >= 1) q2 -= 1;
            s = (q < pw ? 1 : -1) + blep(q, d) - blep(q2, d) - (2 * pw - 1);
          }
          l[i] += s * a;
          r[i] += s * b;
        }
      } else if (wave === 'saw') {
        for (let i = 0; i < n; i++) {
          p += d;
          if (p >= 1) p -= 1;
          let s = 2 * p - 1;
          if (p < d) {
            const t = p / d;
            s -= t + t - t * t - 1;
          } else if (p > 1 - d) {
            const t = (p - 1) / d;
            s -= t * t + t + t + 1;
          }
          l[i] += s * a;
          r[i] += s * b;
        }
      } else if (wave === 'square') {
        const dc = 2 * pw - 1;
        for (let i = 0; i < n; i++) {
          p += d;
          if (p >= 1) p -= 1;
          let q = p + 1 - pw;
          if (q >= 1) q -= 1;
          const s = (p < pw ? 1 : -1) + blep(p, d) - blep(q, d) - dc;
          l[i] += s * a;
          r[i] += s * b;
        }
      } else if (wave === 'tri') {
        for (let i = 0; i < n; i++) {
          p += d;
          if (p >= 1) p -= 1;
          const s = 4 * Math.abs(p - 0.5) - 1;
          l[i] += s * a;
          r[i] += s * b;
        }
      } else {
        for (let i = 0; i < n; i++) {
          p += d;
          if (p >= 1) p -= 1;
          const s = Math.sin(TAU * p);
          l[i] += s * a;
          r[i] += s * b;
        }
      }
      this.ph[u] = p;
    }
  }
}

const bl = new Float64Array(CH);
const br = new Float64Array(CH);
const bm = new Float64Array(CH);
const bz = new Float64Array(CH);

class PolyVoice {
  constructor(sr, i) {
    this.sr = sr;
    this.o1 = new Osc();
    this.o2 = new Osc();
    this.sp = 0;
    this.ae = new ADSR(sr);
    this.fe = new ADSR(sr);
    this.fl = [new SVF(), new SVF()];
    this.fr = [new SVF(), new SVF()];
    this.vl = new VowelFilter();
    this.vr = new VowelFilter();
    this.rng = new Rng(100 + i * 31);
    this.cur = 60;
    this.t = 0;
    this.dr = 0;
  }
  start(note, v, p, rng, owner, legato) {
    this.target = note;
    const fresh = !this.on;
    if (p.gl > 0.0005 && owner.last >= 0) {
      if (fresh || !legato) this.cur = fresh ? owner.last : this.cur;
    } else this.cur = note;
    owner.last = note;
    this.v = v;
    if (legato && !fresh) return;
    this.t = 0;
    this.dv = this.rng.bi() * p.drift * 0.09;
    this.dp = this.rng.next() * TAU;
    if (fresh) {
      const random = p.uni > 1 || p.drift > 0.45;
      this.o1.start(7, this.rng, random);
      this.o2.start(7, this.rng, random);
      this.sp = 0;
      for (const f of this.fl) f.reset();
      for (const f of this.fr) f.reset();
      this.vl.reset();
      this.vr.reset();
    }
    this.ae.on(false);
    this.fe.on(true);
  }
  release() {
    this.ae.off();
    this.fe.off();
  }
  render(L, R, from, to, p, own) {
    const { sr, ae, fe } = this;
    ae.set(p.aA, p.aD, p.aS, p.aR);
    fe.set(p.fA, p.fD, p.fS, p.fR);
    const uni = p.uni | 0;
    const stereo = uni > 1 && p.spread > 0.01;
    const { ratios, gl, gr, one } = own.uniTab;
    const amp = own.gain * velGain(this.v, p.vel) * 0.26;
    const two = p.l2 > 0.001;
    const fm = p.fm > 0.002;
    const glide = p.gl > 0.0005 ? 1 - Math.exp(-CH / (sr * p.gl * 0.35)) : 1;
    const l24 = p.ft === 'lp24';
    const drv = p.fdrv > 0.005 ? 1 + p.fdrv * p.fdrv * 14 : 0;
    const dn = drv ? 1 / Math.pow(drv, 0.6) : 1;
    let lfo = own.lfoPh;
    for (let at = from; at < to; at += CH) {
      const n = Math.min(CH, to - at);
      const lv = lfoShape(p.lsh, lfo - Math.floor(lfo), own.lfoRnd);
      lfo += own.lfoInc * n;
      this.cur += (this.target - this.cur) * glide;
      if (Math.abs(this.target - this.cur) < 0.003) this.cur = this.target;
      let pitch = this.cur + this.dv + Math.sin(this.dp + this.t * 2.1) * p.drift * 0.05;
      if (p.penv !== 0) pitch += p.penv * Math.exp(-this.t / (p.pdec * 0.4));
      if (p.lpi > 0) pitch += lv * p.lpi * Math.min(1, this.t * 4);
      this.t += n / sr;
      const f1 = mtof(pitch + p.o1 * 12) / sr;
      const f2 = mtof(pitch + p.o1 * 12 + p.s2 + p.d2 / 100) / sr;
      const pw = p.lpw > 0 ? clamp(p.pw + lv * p.lpw * 0.45, 0.04, 0.96) : p.pw;
      for (let i = 0; i < n; i++) bl[i] = br[i] = 0;
      if (fm) {
        for (let i = 0; i < n; i++) bm[i] = bz[i] = 0;
        const keep = this.o2.ph[0];
        this.o2.add(p.w2, f2, one, one, one, 1, bm, bz, n, p.fm * p.fm * 1.3, 0.5, null);
        if (two) this.o2.ph[0] = keep;
      }
      this.o1.add(p.w1, f1, ratios, gl, gr, uni, bl, br, n, p.l1, pw, fm ? bm : null);
      if (two) this.o2.add(p.w2, f2, ratios, gl, gr, uni, bl, br, n, p.l2, pw, null);
      if (p.sub > 0.001) {
        const d = (f1 / 2) * TAU;
        for (let i = 0; i < n; i++) {
          this.sp += d;
          const s = Math.sin(this.sp) * p.sub * 1.1;
          bl[i] += s;
          br[i] += s;
        }
        if (this.sp > 1e4) this.sp %= TAU;
      }
      if (p.noise > 0.001) {
        for (let i = 0; i < n; i++) {
          const x = this.rng.bi() * p.noise * 0.8;
          bl[i] += x;
          br[i] += stereo ? this.rng.bi() * p.noise * 0.8 : x;
        }
      }
      // filter
      const env = fe.v;
      const q = p.res;
      const oct = p.fenv * 6 * env + (p.fkey * (pitch - 60)) / 12 + p.lcu * lv * 2.5 + p.fvel * (this.v - 0.75) * 3;
      const cut = p.cut * Math.pow(2, oct);
      const vow = p.ft === 'vowel';
      if (vow) {
        const m = Math.log(clamp(cut, 100, 10000) / 100) / Math.log(100);
        this.vl.set(m, q, sr);
        if (stereo) this.vr.set(m, q, sr);
      } else {
        const res = l24 ? 0.55 * Math.pow(2, q * 5) : 0.6 * Math.pow(2, q * 4.6);
        this.fl[0].set(cut, l24 ? 0.55 + q * 0.5 : res, sr);
        if (l24) this.fl[1].set(cut, res, sr);
        if (stereo) {
          this.fr[0].set(cut, l24 ? 0.55 + q * 0.5 : res, sr);
          if (l24) this.fr[1].set(cut, res, sr);
        }
      }
      // hold loudness roughly level as resonance rises
      const comp = 1 / (1 + q * 0.7);
      const a = amp * comp * (p.lam > 0 ? 1 - p.lam * (0.5 - 0.5 * lv) : 1);
      const F0 = this.fl[0];
      const F1 = this.fl[1];
      const G0 = this.fr[0];
      const G1 = this.fr[1];
      for (let i = 0; i < n; i++) {
        fe.tick();
        const e = ae.tick() * a;
        let x = bl[i];
        if (drv) x = softclip(x * drv) * dn;
        if (vow) x = this.vl.tick(x);
        else {
          F0.tick(x);
          x = l24 ? F1.tick(F0.lp) : p.ft === 'lp12' ? F0.lp : p.ft === 'bp' ? F0.bp * F0.k * 1.5 : F0.hp;
        }
        L[at + i] += x * e;
        if (stereo) {
          let y = br[i];
          if (drv) y = softclip(y * drv) * dn;
          if (vow) y = this.vr.tick(y);
          else {
            G0.tick(y);
            y = l24 ? G1.tick(G0.lp) : p.ft === 'lp12' ? G0.lp : p.ft === 'bp' ? G0.bp * G0.k * 1.5 : G0.hp;
          }
          R[at + i] += y * e;
        } else R[at + i] += x * e;
      }
      if (ae.stage === 0) {
        this.on = false;
        return;
      }
    }
  }
}

export class Poly extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 12, (i) => new PolyVoice(sr, i));
    this.stack = [];
    this.last = -1;
    this.lfoPh = 0;
    this.lfoInc = 0;
    this.lfoRnd = 0;
    this.lfoRng = new Rng(5);
    this.uniTab = { ratios: new Float64Array(7), gl: new Float64Array(7), gr: new Float64Array(7), one: new Float64Array(7).fill(1) };
  }
  changed() {
    const p = this.p;
    const n = p.uni | 0;
    const { ratios, gl, gr } = this.uniTab;
    const g = 1 / Math.pow(n, 0.55);
    for (let u = 0; u < n; u++) {
      const x = n === 1 ? 0 : (2 * u) / (n - 1) - 1;
      ratios[u] = semis((x * p.det * (1 + 0.12 * Math.sin(u * 5.1))) / 100 / 2);
      const pan = (u & 1 ? 1 : -1) * Math.abs(x) * p.spread * 0.95;
      gl[u] = g * Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
      gr[u] = g * Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
    }
  }
  pre(n) {
    const p = this.p;
    const c = this.ctx;
    const prev = this.lfoPh;
    if (p.lsy !== 'free' && SYNC[p.lsy]) {
      const len = SYNC[p.lsy];
      this.lfoInc = c.bps / len;
      if (c.playing) this.lfoPh = c.beat / len;
      else this.lfoPh = (this.next ?? 0) % 4096;
    } else {
      this.lfoInc = p.lrt / this.sr;
      this.lfoPh = (this.next ?? 0) % 4096;
    }
    if (Math.floor(this.lfoPh) !== Math.floor(prev)) this.lfoRnd = this.lfoRng.bi();
    this.next = this.lfoPh + this.lfoInc * n;
  }
  reseed() {
    super.reseed();
    this.lfoRng.seed(5);
    this.next = 0;
    this.last = -1;
    this.voices.forEach((v, i) => v.rng.seed(100 + i * 31));
  }
  noteOn(note, vel) {
    if (this.p.mode === 'poly') {
      super.noteOn(note, vel);
      return;
    }
    const v = this.voices[0];
    const over = this.stack.length > 0 && v.on;
    this.stack = this.stack.filter((s) => s !== note);
    this.stack.push(note);
    v.start(note, vel / 127, this.p, this.rng, this, over && this.p.mode === 'legato');
    v.note = note;
    v.on = true;
    v.held = true;
    v.age = ++this.clock;
  }
  noteOff(note) {
    if (this.p.mode === 'poly' || !this.stack.length) {
      super.noteOff(note);
      return;
    }
    const v = this.voices[0];
    this.stack = this.stack.filter((s) => s !== note);
    if (v.note !== note) return;
    if (this.stack.length) {
      const back = this.stack[this.stack.length - 1];
      v.target = back;
      v.note = back;
      if (this.p.gl <= 0.0005) v.cur = back;
      this.last = back;
    } else {
      v.held = false;
      v.release(this.p);
    }
  }
  allOff() {
    this.stack = [];
    super.allOff();
  }
  kill() {
    this.stack = [];
    super.kill();
  }
}
