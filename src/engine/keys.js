// Electric piano (pickup model), drawbar organ and four-operator FM.
import { TAU, SVF, OnePole, DcBlock, ADSR, softclip, mtof, semis, t60Mul, clamp } from './dsp.js';
import { PolyBase, velGain } from './voices.js';

// ---------------------------------------------------------------- electric piano
// A struck tine moves almost sinusoidally. The tone comes from the pickup: it sees a
// curved magnetic field, so bigger swings bend the wave and bring out the bark.
class EPVoice {
  constructor(sr) {
    this.sr = sr;
    this.lp = new SVF();
    this.hp = new DcBlock();
    this.nlp = new OnePole();
  }
  start(note, v, p, rng) {
    const sr = this.sr;
    const f = mtof(note + rng.bi() * 0.02);
    const w = (TAU * f) / sr;
    const reed = p.model === 'reed';
    const key = Math.pow(2, (60 - note) / 26);
    this.v = v;
    this.reed = reed;
    const T = clamp(p.decay * key * (reed ? 0.7 : 1), 0.15, 20);
    const swing = 0.16 + 1.0 * Math.pow(v, 1.7) * (0.35 + p.bark * 1.15);
    this.s = 0;
    this.c = swing;
    const r = t60Mul(T, sr);
    this.rc = r * Math.cos(w);
    this.rs = r * Math.sin(w);
    // overtone of the metal itself
    const over = reed ? 6.1 : 7.13;
    const w2 = Math.min((TAU * f * over) / sr, 2.6);
    const r2 = t60Mul(clamp(0.55 * key, 0.06, 0.9), sr);
    this.s2 = 0;
    this.c2 = p.bell * Math.pow(v, 1.3) * (reed ? 0.1 : 0.26) * clamp(1.35 - (note - 48) / 60, 0.25, 1.3);
    this.rc2 = r2 * Math.cos(w2);
    this.rs2 = r2 * Math.sin(w2);
    this.off = reed ? 0 : 0.42 + p.bark * 0.2;
    this.a = 0.42 + 0.42 * p.bark;
    this.g = velGain(v, p.vel) * (reed ? 0.42 : 0.5) * (0.75 / Math.sqrt(swing + 0.12));
    this.lp.set(clamp((900 + 9500 * p.bright * p.bright) * (0.45 + 0.75 * v) * Math.pow(2, (note - 60) / 30), 300, 16000), 0.62, sr);
    this.lp.reset();
    this.hp.x = this.hp.y = 0;
    this.ne = p.hammer * 0.5 * (0.3 + v);
    this.nd = t60Mul(0.05, sr);
    this.nlp.set(reed ? 900 : 520, sr);
    this.rel = 1;
    this.rm = 1;
    this.t = 0;
    this.level = 1;
    this.lm = r;
    const pan = clamp((note - 60) / 40, -1, 1) * p.width * 0.6;
    this.gl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
    this.gr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
    this.rng = rng;
  }
  release(p) {
    this.rm = t60Mul(p.rel * 1.6, this.sr);
    this.ne += p.hammer * 0.06;
  }
  render(L, R, from, to, p, own) {
    let { s, c, s2, c2, rel, ne, level } = this;
    const { rc, rs, rc2, rs2, rm, reed, off, a, rng } = this;
    const g = this.g * own.gain;
    const tr = own.trem;
    for (let i = from; i < to; i++) {
      const ns = s * rc + c * rs;
      c = c * rc - s * rs;
      s = ns;
      const n2 = s2 * rc2 + c2 * rs2;
      c2 = c2 * rc2 - s2 * rs2;
      s2 = n2;
      let y;
      if (reed) {
        const x = s + s2 * 0.8;
        y = x / (1.02 - a * softclip(x * 0.8));
      } else {
        const x = (s + s2) * 0.95 + off;
        const d = 1 + 1.9 * x * x;
        y = ((c + s2 * 1.6) * x * 3.1) / (d * d) + c * 0.1;
      }
      ne *= this.nd;
      y += this.nlp.lp(rng.bi()) * ne * 2.4;
      y = this.lp.tick(this.hp.tick(y));
      rel *= rm;
      level *= this.lm;
      y *= g * rel;
      const m = tr ? tr[i] : 0;
      L[i] += y * this.gl * (1 + m);
      R[i] += y * this.gr * (1 - m);
    }
    this.s = s;
    this.c = c;
    this.s2 = s2;
    this.c2 = c2;
    this.rel = rel;
    this.ne = ne;
    this.level = level;
    if (rel * level < 0.0004) this.on = false;
  }
}

export class EPiano extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 16, () => new EPVoice(sr));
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
        this.tb[i] = Math.sin(this.tp) * p.trem * 0.75;
      }
      this.tp %= TAU;
      this.trem = this.tb;
    } else this.trem = null;
    super.process(L, R, from, to);
  }
}

// ---------------------------------------------------------------- organ
const HARM = [1, 3, 2, 4, 6, 8, 10, 12, 16]; // relative to the 16' pipe
const TSIZE = 2048;

class OrganVoice {
  constructor(sr) {
    this.sr = sr;
    this.env = new ADSR(sr);
    this.hp = new OnePole();
    this.hp.set(2600, sr);
  }
  start(note, v, p, rng, own) {
    if (!this.on) this.ph = rng.next();
    this.inc = mtof(note - 12) / this.sr;
    this.env.set(0.003, 0.05, 1, 0.012);
    this.env.on(false);
    this.click = p.click * 0.35;
    this.cd = t60Mul(0.012, this.sr);
    this.rng = rng;
    // percussion only sounds on the first note of a phrase
    this.perc = own.heldCount === 0 ? p.perc * 0.9 : 0;
    this.pd = t60Mul(0.55, this.sr);
    this.pp = 0;
    own.heldCount++;
  }
  release(p) {
    this.env.off();
    this.click = p.click * 0.12;
  }
  render(L, R, from, to, p, own) {
    const { table } = own;
    const g = own.gain * 0.16;
    let ph = this.ph;
    for (let i = from; i < to; i++) {
      ph += this.inc * own.vb[i];
      if (ph >= 1) ph -= 1;
      const x = ph * TSIZE;
      const k = x | 0;
      const f = x - k;
      let y = table[k] + (table[k + 1] - table[k]) * f;
      if (this.perc > 0.001) {
        this.pp += this.inc * 4;
        this.perc *= this.pd;
        y += Math.sin(TAU * this.pp) * this.perc;
      }
      if (this.click > 0.0005) {
        this.click *= this.cd;
        y += this.hp.hp(this.rng.bi()) * this.click;
      }
      y *= this.env.tick() * g;
      L[i] += y;
      R[i] += y;
    }
    this.ph = ph;
    if (this.env.stage === 0) this.on = false;
  }
}

export class Organ extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 16, () => new OrganVoice(sr));
    this.table = new Float32Array(TSIZE + 1);
    this.vb = new Float64Array(128);
    this.vp = 0;
    this.heldCount = 0;
    this.sl = new Float32Array(128);
    this.sr2 = new Float32Array(128);
  }
  changed() {
    const p = this.p;
    const key = HARM.map((_, i) => p['b' + (i + 1)]).join();
    if (key === this.key) return;
    this.key = key;
    let sum = 0;
    this.table.fill(0);
    HARM.forEach((h, i) => {
      const d = p['b' + (i + 1)];
      if (d < 0.5) return;
      const a = Math.pow(10, (-3 * (8 - d)) / 20);
      sum += a * a;
      for (let k = 0; k <= TSIZE; k++) this.table[k] += a * Math.sin((TAU * h * k) / TSIZE);
    });
    const n = 1 / Math.sqrt(Math.max(0.3, sum));
    for (let k = 0; k <= TSIZE; k++) this.table[k] *= n;
  }
  noteOff(note) {
    super.noteOff(note);
    this.heldCount = this.voices.filter((v) => v.on && v.held).length;
  }
  allOff() {
    super.allOff();
    this.heldCount = 0;
  }
  kill() {
    super.kill();
    this.heldCount = 0;
  }
  process(L, R, from, to) {
    const p = this.p;
    const d = (TAU * 6.8) / this.sr;
    for (let i = from; i < to; i++) {
      this.vp += d;
      this.vb[i] = 1 + Math.sin(this.vp) * p.vib * 0.006;
    }
    this.vp %= TAU;
    const { sl, sr2 } = this;
    sl.fill(0, from, to);
    sr2.fill(0, from, to);
    super.process(sl, sr2, from, to);
    const k = 1 + p.drive * 7;
    const n = 1 / Math.pow(k, 0.75);
    for (let i = from; i < to; i++) {
      const y = p.drive > 0.005 ? softclip(sl[i] * k) * n * 1.15 : sl[i];
      L[i] += y;
      R[i] += y;
    }
  }
}

// ---------------------------------------------------------------- FM
class FMVoice {
  constructor(sr) {
    this.sr = sr;
    this.e = [new ADSR(sr), new ADSR(sr), new ADSR(sr), new ADSR(sr)];
    this.ph = new Float64Array(4);
    this.fb = 0;
    this.fb2 = 0;
  }
  start(note, v, p, rng) {
    if (!this.on) this.ph.fill(0);
    this.f = mtof(note + rng.bi() * 0.015) / this.sr;
    this.v = v;
    this.mv = 1 - p.mvel + p.mvel * Math.pow(v, 1.5) * 1.6;
    this.key = Math.pow(2, (60 - note) / 48); // tame brightness up high
    for (let k = 0; k < 4; k++) {
      const n = k + 1;
      this.e[k].set(p['a' + n], p['d' + n], p['s' + n], p.rel);
      this.e[k].on(!this.on);
    }
    this.t = 0;
    const pan = (((note * 7) % 11) / 5 - 1) * p.width * 0.55;
    this.gl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
    this.gr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
  }
  release() {
    for (const e of this.e) e.off();
  }
  render(L, R, from, to, p, own) {
    const { e, ph, sr } = this;
    const g = own.gain * velGain(this.v, p.vel) * 0.24;
    const al = p.algo | 0;
    const M = 2.1 * this.mv * this.key; // modulation depth in cycles at full level
    const l1 = p.l1 * p.l1;
    const l2 = p.l2 * p.l2;
    const l3 = p.l3 * p.l3;
    const l4 = p.l4 * p.l4;
    const S = Math.sin;
    let vib = 1;
    if (p.vib > 0.001) vib = semis(p.vib * S(this.t * TAU * 5.4) * Math.min(1, this.t * 2.5));
    this.t += (to - from) / sr;
    const i1 = this.f * p.r1 * vib;
    const i2 = this.f * p.r2 * vib;
    const i3 = this.f * p.r3 * vib;
    const i4 = this.f * p.r4 * vib;
    const fbk = p.fb * p.fb * 0.24;
    let live = 0;
    for (let i = from; i < to; i++) {
      const e1 = e[0].tick() * l1;
      const e2 = e[1].tick() * l2;
      const e3 = e[2].tick() * l3;
      const e4 = e[3].tick() * l4;
      ph[0] += i1;
      ph[1] += i2;
      ph[2] += i3;
      ph[3] += i4;
      const o4 = S(TAU * (ph[3] + (this.fb + this.fb2) * fbk)) * (e4 + (fbk > 0 ? 1e-9 : 0));
      this.fb2 = this.fb;
      this.fb = l4 > 0 ? o4 / l4 : 0;
      let y;
      switch (al) {
        case 1: {
          const o3 = S(TAU * (ph[2] + o4 * M)) * e3;
          const o2 = S(TAU * (ph[1] + o3 * M)) * e2;
          y = S(TAU * (ph[0] + o2 * M)) * e1;
          break;
        }
        case 2: {
          const o3 = S(TAU * ph[2]) * e3;
          const o2 = S(TAU * (ph[1] + (o3 + o4) * M)) * e2;
          y = S(TAU * (ph[0] + o2 * M)) * e1;
          break;
        }
        case 3: {
          const o3 = S(TAU * (ph[2] + o4 * M)) * e3;
          const o2 = S(TAU * ph[1]) * e2;
          y = S(TAU * (ph[0] + (o2 + o3) * M)) * e1;
          break;
        }
        case 4:
          y = S(TAU * (ph[0] + S(TAU * ph[1]) * e2 * M)) * e1 + S(TAU * (ph[2] + o4 * M)) * e3;
          break;
        case 5:
          y = S(TAU * (ph[0] + o4 * M)) * e1 + S(TAU * (ph[1] + o4 * M)) * e2 + S(TAU * (ph[2] + o4 * M)) * e3;
          break;
        case 6:
          y = S(TAU * ph[0]) * e1 + S(TAU * ph[1]) * e2 + S(TAU * (ph[2] + o4 * M)) * e3;
          break;
        case 7:
          y = S(TAU * (ph[0] + (S(TAU * ph[1]) * e2 + S(TAU * ph[2]) * e3 + o4) * M)) * e1;
          break;
        default:
          y = S(TAU * ph[0]) * e1 + S(TAU * ph[1]) * e2 + S(TAU * ph[2]) * e3 + o4;
      }
      y *= g;
      L[i] += y * this.gl;
      R[i] += y * this.gr;
    }
    for (let k = 0; k < 4; k++) if (ph[k] > 4096) ph[k] -= 4096;
    // carriers decide when the voice is done
    const car = al <= 3 || al === 7 ? [0] : al === 4 ? [0, 2] : al === 8 ? [0, 1, 2, 3] : [0, 1, 2];
    for (const k of car) live += e[k].stage;
    if (!live) this.on = false;
  }
}

export class FM extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 14, () => new FMVoice(sr));
  }
}
