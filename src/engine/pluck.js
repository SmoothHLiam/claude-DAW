// Plucked String: a tuned delay loop started by a pick, then a body or pickup.
import { DelayLine, Biquad, Rng, SVF, DcBlock, mtof, softclip, clamp } from './dsp.js';
import { PolyBase, velGain } from './voices.js';

// eq: [type, Hz, Q, dB] stages. ideal: how much of the pick is a clean pluck instead of noise.
const BODIES = {
  nylon: { ideal: 0.55, loop: 0.32, lp: 5200, eq: [['peak', 105, 1.6, 5], ['peak', 215, 1.4, 4], ['peak', 420, 1.2, 2], ['hishelf', 4200, 0.7, -5]] },
  steel: { ideal: 0.35, loop: 0.14, lp: 11000, eq: [['peak', 110, 1.6, 3], ['peak', 230, 1.4, 3], ['peak', 2700, 0.9, 3], ['loshelf', 90, 0.7, -3]] },
  electric: { ideal: 0.6, loop: 0.12, lp: 5600, pickup: 0.23, eq: [['peak', 2300, 1.1, 4], ['loshelf', 120, 0.7, -3]] },
  bass: { ideal: 0.85, loop: 0.3, lp: 3400, pickup: 0.16, eq: [['peak', 85, 0.9, 3], ['peak', 720, 0.9, -2], ['peak', 1500, 1, 2]] },
  upright: { ideal: 0.8, loop: 0.52, lp: 1900, eq: [['peak', 62, 1.2, 4], ['peak', 118, 1.3, 4], ['peak', 260, 1.2, 2], ['hishelf', 1800, 0.7, -7]] },
  harp: { ideal: 0.75, loop: 0.18, lp: 9000, eq: [['peak', 190, 1, 2], ['hishelf', 5000, 0.7, -2]] },
  koto: { ideal: 0.4, loop: 0.12, lp: 12000, bend: 0.5, eq: [['peak', 480, 1.6, 4], ['peak', 1500, 1.4, 3], ['loshelf', 160, 0.7, -5]] },
};

class String1 {
  constructor(sr) {
    this.sr = sr;
    this.d = new DelayLine(sr / 24);
    this.z = 0;
  }
  pluck(f, v, p, body, rng, mute) {
    const sr = this.sr;
    const n = Math.max(4, Math.round(sr / f));
    this.d.clear();
    this.z = 0;
    // displacement triangle turned into pulses, mixed with pick noise, then darkened by touch
    const bright = clamp(p.bright * 0.8 + v * 0.35, 0.05, 1) * (1 - mute * 0.5);
    const a = 0.06 + 0.9 * bright * bright;
    const pos = Math.max(2, Math.round(n * p.pos));
    const ideal = body.ideal * (1 - p.pick * 0.5);
    const ex = new Float64Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const tri = i < pos ? i / pos : 1 - (i - pos) / (n - pos);
      ex[i] = (tri * 2 - 1) * ideal * 1.3 + rng.bi() * (1 - ideal) * 0.9;
    }
    // pick position: comb out harmonics that have a node where it is plucked
    const nz = new Float64Array(n);
    for (let i = 0; i < n; i++) nz[i] = ex[i] - ex[(i - pos + n) % n] * 0.72;
    let z = 0;
    for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) nz[i] = z += a * (nz[i] - z);
    let pk = 1e-6;
    for (let i = 0; i < n; i++) mean += nz[i] / n;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs((nz[i] -= mean)));
    const g = 0.75 / pk;
    for (let i = 0; i < n; i++) this.d.write(nz[i] * g);
  }
  /** b: loop damping 0..1, rho: loop gain, len: loop length in samples */
  tick(b, rho, len) {
    const x = this.d.read3(len - 1);
    this.z = x * (1 - b) + this.z * b;
    const y = this.z * rho;
    this.d.write(y);
    return y;
  }
}

class PluckVoice {
  constructor(sr) {
    this.sr = sr;
    this.a = new String1(sr);
    this.b = new String1(sr);
    this.eq = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.lp = new SVF();
    this.pk = new DelayLine(sr / 40);
    this.dc = new DcBlock();
    this.rng = new Rng(9);
  }
  start(note, v, p, rng, own) {
    const sr = this.sr;
    const body = BODIES[p.body] || BODIES.nylon;
    this.bd = body;
    this.target = note;
    const slide = p.gl > 0.0005 && this.on;
    if (!slide) this.cur = note;
    this.v = v;
    this.mute = p.damp;
    const f = mtof(note);
    if (!slide || !this.held) {
      this.a.pluck(f, v, p, body, rng, p.damp);
      if (p.dbl > 0.01) this.b.pluck(f, v, p, body, rng, p.damp);
      this.pk.clear();
      this.t = 0;
      this.env = 1;
      this.quiet = 0;
    }
    this.relOn = false;
    if (this.body !== p.body) {
      this.body = p.body;
      body.eq.forEach((e, i) => this.eq[i].set(e[0], e[1], e[2], e[3], sr));
    }
    if (!this.on) {
      for (const q of this.eq) q.reset();
      this.lp.reset();
    }
    this.lp.set(clamp(body.lp * (0.55 + 0.75 * p.bright) * (0.7 + 0.4 * v), 200, 18000), 0.7, sr);
    this.g = velGain(v, p.vel) * 0.6;
    const pan = clamp((note - 55) / 60, -1, 1) * 0.2;
    this.gl = 1 - Math.max(0, pan);
    this.gr = 1 + Math.min(0, pan);
    own.last = note;
  }
  release() {
    this.relOn = true;
  }
  render(L, R, from, to, p, own) {
    const { sr, bd } = this;
    const glide = p.gl > 0.0005 ? 1 - Math.exp(-(to - from) / (sr * p.gl * 0.35)) : 1;
    this.cur += (this.target - this.cur) * glide;
    let note = this.cur;
    if (bd.bend) note += bd.bend * this.v * Math.exp(-this.t * 9);
    const f = mtof(note);
    const T = (this.relOn ? Math.max(0.02, p.rel) : p.decay * Math.pow(2, (52 - note) / 28)) * (1 - this.mute * 0.93);
    const b = clamp(bd.loop + (1 - p.bright) * 0.28 + this.mute * 0.32 - (note - 52) * 0.004, 0.03, 0.88);
    const rho = Math.pow(10, -3 / (f * Math.max(0.015, T)));
    // the loop filter delays the wave by b/(1-b) samples at low frequencies
    const len = Math.max(3, sr / f - b / (1 - b));
    const len2 = Math.max(3, sr / (f * 1.0046) - b / (1 - b));
    const dbl = p.dbl > 0.01;
    const drv = p.drive > 0.005 ? 1 + p.drive * p.drive * 22 : 0;
    const dn = drv ? 1 / Math.pow(drv, 0.62) : 1;
    const pickD = bd.pickup ? (sr / f) * bd.pickup : 0;
    const g = this.g * own.gain;
    const ne = bd.eq.length;
    let pk = 0;
    for (let i = from; i < to; i++) {
      let x = this.a.tick(b, rho, len);
      if (dbl) x = x * (1 - p.dbl * 0.35) + this.b.tick(b, rho, len2) * p.dbl * 0.8;
      if (pickD) {
        this.pk.write(x);
        x = (x - this.pk.read(pickD)) * 0.8;
      }
      for (let k = 0; k < ne; k++) x = this.eq[k].tick(x);
      x = this.lp.tick(x);
      if (drv) x = softclip(x * drv) * dn;
      x = this.dc.tick(x) * g;
      const q = Math.abs(x);
      if (q > pk) pk = q;
      L[i] += x * this.gl;
      R[i] += x * this.gr;
    }
    this.t += (to - from) / sr;
    this.quiet = pk < 0.0003 ? this.quiet + (to - from) : 0;
    if (this.quiet > sr * 0.05) this.on = false;
  }
}

export class Pluck extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 12, () => new PluckVoice(sr));
    this.last = -1;
  }
  alloc(note) {
    if (this.p.gl > 0.0005) return this.voices[0];
    return super.alloc(note);
  }
  noteOn(note, vel) {
    // a string can only sound once: re-picking the same pitch replaces it
    if (!(this.p.gl > 0.0005)) for (const v of this.voices) if (v.on && v.note === note) v.release();
    super.noteOn(note, vel);
  }
}
