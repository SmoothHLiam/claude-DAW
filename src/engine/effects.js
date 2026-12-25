// Insert effects. Each works in place on a stereo block:
//   set(p)                    params changed
//   process(L, R, a, b, side) samples a..b; side = [l, r] of the sidechain source, or null
//   tail                      seconds of sound left after the input stops
//   gr                        gain reduction in dB (dynamics only), for the meters
import {
  TAU, Rng, SVF, OnePole, DcBlock, Biquad, DelayLine, Over2, softclip, clamp, dbToGain, gainToDb,
  tauCoef, lfoShape, semis,
} from './dsp.js';
import { SYNC } from '../core/devices.js';
import { VowelFilter } from './poly.js';

const BUTTER = { 12: [0.7071], 24: [0.5412, 1.3066], 48: [0.5098, 0.6013, 0.9, 2.5629] };

/** The active filter sections of an EQ, as [type, freq, q, gain]. Shared with the UI's curve. */
export function eqSections(p) {
  const out = [];
  if (p.hpOn) for (const q of BUTTER[p.hpS] || BUTTER[24]) out.push(['hp', p.hpF, q, 0]);
  if (Math.abs(p.lsG) > 0.05) out.push(['loshelf', p.lsF, p.lsQ, p.lsG]);
  for (let n = 1; n <= 4; n++) if (Math.abs(p['g' + n]) > 0.05) out.push(['peak', p['f' + n], p['q' + n], p['g' + n]]);
  if (Math.abs(p.hsG) > 0.05) out.push(['hishelf', p.hsF, p.hsQ, p.hsG]);
  if (p.lpOn) for (const q of BUTTER[p.lpS] || BUTTER[24]) out.push(['lp', p.lpF, q, 0]);
  return out;
}

class Eq {
  constructor(sr) {
    this.sr = sr;
    this.l = Array.from({ length: 14 }, () => new Biquad());
    this.r = Array.from({ length: 14 }, () => new Biquad());
    this.n = 0;
  }
  set(p) {
    const s = eqSections(p);
    for (let i = this.n; i < s.length; i++) {
      this.l[i].reset();
      this.r[i].reset();
    }
    this.n = s.length;
    s.forEach(([t, f, q, g], i) => {
      this.l[i].set(t, f, q, g, this.sr);
      this.r[i].copy(this.l[i]);
    });
    this.g = dbToGain(p.out);
  }
  process(L, R, a, b) {
    for (let k = 0; k < this.n; k++) {
      const x = this.l[k];
      const y = this.r[k];
      for (let i = a; i < b; i++) {
        L[i] = x.tick(L[i]);
        R[i] = y.tick(R[i]);
      }
    }
    if (this.g !== 1) {
      for (let i = a; i < b; i++) {
        L[i] *= this.g;
        R[i] *= this.g;
      }
    }
  }
}

/** Tempo-locked or free LFO phase shared by the motion effects. */
class Phase {
  constructor(sr, ctx) {
    this.sr = sr;
    this.ctx = ctx;
    this.ph = 0;
    this.rng = new Rng(17);
    this.held = 0;
  }
  /** Phase at block start; sets .inc per sample. */
  begin(sync, rate, n) {
    const c = this.ctx;
    const last = Math.floor(this.ph);
    if (sync !== 'free' && SYNC[sync]) {
      const len = SYNC[sync];
      this.inc = c.bps / len;
      if (c.playing) this.ph = c.beat / len;
    } else this.inc = rate / this.sr;
    const at = this.ph;
    this.ph += this.inc * n;
    if (this.ph > 1e6) this.ph -= 1e6;
    if (Math.floor(at) !== last) this.held = this.rng.bi();
    return at;
  }
}

class Filter {
  constructor(sr, ctx) {
    this.sr = sr;
    this.f = [new SVF(), new SVF(), new SVF(), new SVF()];
    this.v = [new VowelFilter(), new VowelFilter()];
    this.lfo = new Phase(sr, ctx);
    this.env = 0;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, sr, f, v } = this;
    const k = p.drive > 0.003 ? 1 + p.drive * p.drive * 14 : 0;
    const kn = k ? 1 / Math.pow(k, 0.6) : 1;
    let ph = this.lfo.begin(p.sync, p.rate, b - a);
    const four = p.type === 'lp24' || p.type === 'hp24';
    const q = four ? 0.6 * Math.pow(2, p.res * 4.6) : 0.65 * Math.pow(2, p.res * 4.6);
    for (let i0 = a; i0 < b; i0 += 16) {
      const e = Math.min(b, i0 + 16);
      const lv = p.depth ? lfoShape(p.lsh, ph - Math.floor(ph), this.lfo.held) : 0;
      ph += this.lfo.inc * 16;
      const cut = p.cut * Math.pow(2, lv * p.depth * 3.5 + p.env * Math.min(1, this.env * 2.4) * 5);
      if (p.type === 'vowel') {
        const m = Math.log(clamp(cut, 100, 10000) / 100) / Math.log(100);
        v[0].set(m, p.res, sr);
        v[1].set(m, p.res, sr);
      } else {
        f[0].set(cut, four ? 0.6 : q, sr);
        f[1].set(cut, four ? 0.6 : q, sr);
        if (four) {
          f[2].set(cut, q, sr);
          f[3].set(cut, q, sr);
        }
      }
      for (let i = i0; i < e; i++) {
        const dl = L[i];
        const dr = R[i];
        const m = Math.max(Math.abs(dl), Math.abs(dr));
        this.env += (m > this.env ? 0.006 : 0.0004) * (m - this.env);
        let x = k ? softclip(dl * k) * kn : dl;
        let y = k ? softclip(dr * k) * kn : dr;
        switch (p.type) {
          case 'lp24':
            x = f[2].tick(f[0].tick(x));
            y = f[3].tick(f[1].tick(y));
            break;
          case 'lp12':
            x = f[0].tick(x);
            y = f[1].tick(y);
            break;
          case 'hp12':
            f[0].tick(x);
            f[1].tick(y);
            x = f[0].hp;
            y = f[1].hp;
            break;
          case 'hp24':
            f[0].tick(x);
            f[1].tick(y);
            f[2].tick(f[0].hp);
            f[3].tick(f[1].hp);
            x = f[2].hp;
            y = f[3].hp;
            break;
          case 'bp':
            f[0].tick(x);
            f[1].tick(y);
            x = f[0].bp * f[0].k * 1.4;
            y = f[1].bp * f[1].k * 1.4;
            break;
          case 'notch':
            f[0].tick(x);
            f[1].tick(y);
            x -= f[0].k * f[0].bp;
            y -= f[1].k * f[1].bp;
            break;
          default:
            x = v[0].tick(x);
            y = v[1].tick(y);
        }
        L[i] = dl + (x - dl) * p.mix;
        R[i] = dr + (y - dr) * p.mix;
      }
    }
  }
}

class Comp {
  constructor(sr) {
    this.sr = sr;
    this.g = 0;
    this.rms = 0;
    this.slow = 0;
    this.hp = [new SVF(), new SVF()];
    this.gr = 0;
  }
  set(p) {
    this.p = p;
    const st = p.style;
    this.ac = tauCoef(Math.max(0.00005, (p.att / 1000) * (st === 'smash' ? 0.3 : 0.6)), this.sr);
    this.rc = tauCoef(p.rel / 1000 / 2, this.sr);
    this.ratio = st === 'smash' ? Math.max(12, p.ratio * 2) : p.ratio;
    this.det = tauCoef(st === 'punch' ? 0.006 : st === 'glue' ? 0.012 : 0.0006, this.sr);
    this.mk = dbToGain(p.gain);
    this.hp[0].set(p.schp, 0.7, this.sr);
    this.hp[1].set(p.schp, 0.7, this.sr);
  }
  process(L, R, a, b, side) {
    const { p, ac, rc, det, mk, hp } = this;
    const sl = side ? side[0] : L;
    const sr = side ? side[1] : R;
    const useHp = p.schp > 22;
    const slope = 1 / this.ratio - 1;
    const kn = p.knee;
    const glue = p.style === 'glue';
    const smash = p.style === 'smash';
    let { g, rms } = this;
    let min = 0;
    for (let i = a; i < b; i++) {
      let x = sl[i];
      let y = sr[i];
      if (useHp) {
        hp[0].tick(x);
        hp[1].tick(y);
        x = hp[0].hp;
        y = hp[1].hp;
      }
      const e = Math.max(x * x, y * y);
      rms += (e > rms ? Math.max(det, 0.02) : det) * (e - rms);
      const lvl = 4.342945 * Math.log(rms + 1e-12);
      const over = lvl - p.thr;
      let t = 0;
      if (2 * over > kn) t = over * slope;
      else if (2 * over > -kn && kn > 0) t = (slope * (over + kn / 2) * (over + kn / 2)) / (2 * kn);
      let r = rc;
      if (glue) {
        this.slow += 0.00002 * (t - this.slow);
        r = rc / (1 - this.slow * 0.25);
      }
      g += (t < g ? ac : r) * (t - g);
      if (g < min) min = g;
      const k = Math.exp(g * 0.1151293) * mk;
      let wl = L[i] * k;
      let wr = R[i] * k;
      if (smash) {
        wl = softclip(wl * 1.5) / 1.4;
        wr = softclip(wr * 1.5) / 1.4;
      } else if (glue) {
        wl = softclip(wl * 0.9) / 0.9;
        wr = softclip(wr * 0.9) / 0.9;
      }
      L[i] += (wl - L[i]) * p.mix;
      R[i] += (wr - R[i]) * p.mix;
    }
    this.g = g;
    this.rms = rms;
    this.gr = min;
  }
}

class Limiter {
  constructor(sr) {
    this.sr = sr;
    this.la = Math.max(16, Math.round(0.0016 * sr));
    this.dl = new DelayLine(this.la + 8);
    this.dr = new DelayLine(this.la + 8);
    this.win = new Float64Array(this.la + 1).fill(1); // needed gain, ring
    this.box = new Float64Array(this.la).fill(1);
    this.i = 0;
    this.sum = this.la;
    this.env = 1;
    this.min = 1;
    this.minAge = 0;
    this.gr = 0;
    this.latency = this.la;
  }
  set(p) {
    this.gain = dbToGain(p.gain);
    this.ceil = dbToGain(p.ceil);
    this.rc = tauCoef(p.rel / 1000 / 2.2, this.sr);
  }
  process(L, R, a, b) {
    const { la, win, box, ceil, gain } = this;
    let lo = 1;
    for (let i = a; i < b; i++) {
      const x = L[i] * gain;
      const y = R[i] * gain;
      const pk = Math.max(Math.abs(x), Math.abs(y));
      const need = pk > ceil ? ceil / pk : 1;
      const w = this.i % la;
      win[w] = need;
      if (need <= this.min) {
        this.min = need;
        this.minAge = 0;
      } else if (++this.minAge >= la) {
        // the old minimum left the window: search again
        let m = 1;
        let age = 0;
        for (let k = 0; k < la; k++) {
          const v = win[(w - k + la) % la];
          if (v < m) {
            m = v;
            age = k;
          }
        }
        this.min = m;
        this.minAge = age;
      }
      this.env = Math.min(this.min, this.env + (1 - this.env) * this.rc);
      this.sum += this.env - box[w];
      box[w] = this.env;
      this.i++;
      const g = Math.min(1, this.sum / la);
      if (g < lo) lo = g;
      this.dl.write(x);
      this.dr.write(y);
      L[i] = clamp(this.dl.at(la - 1) * g, -ceil, ceil);
      R[i] = clamp(this.dr.at(la - 1) * g, -ceil, ceil);
    }
    if (this.i > 1e9) this.i %= la;
    this.gr = gainToDb(lo);
  }
}

class Multi {
  constructor(sr) {
    this.sr = sr;
    this.ch = [0, 1].map(() => Array.from({ length: 12 }, () => new SVF()));
    this.lv = [0, 0, 0];
    this.gd = [0, 0, 0];
    this.gr = 0;
  }
  set(p) {
    this.p = p;
    for (const c of this.ch) {
      for (let i = 0; i < 4; i++) c[i].set(p.xl, 0.7071, this.sr);
      for (let i = 4; i < 12; i++) c[i].set(p.xh, 0.7071, this.sr);
    }
    this.at = [0.02, 0.008, 0.003].map((t) => tauCoef(t * p.time, this.sr));
    this.rt = [0.18, 0.11, 0.07].map((t) => tauCoef(t * p.time, this.sr));
    this.bg = [p.lo, p.mid, p.hi].map(dbToGain);
    this.og = dbToGain(p.out);
  }
  split(c, x, out) {
    c[0].tick(x);
    c[1].tick(x);
    c[2].tick(c[0].lp);
    c[3].tick(c[1].hp);
    const lo = c[2].lp;
    const rest = c[3].hp;
    c[4].tick(rest);
    c[5].tick(rest);
    c[6].tick(c[4].lp);
    c[7].tick(c[5].hp);
    out[1] = c[6].lp;
    out[2] = c[7].hp;
    // keep the low band in phase with the other two
    c[8].tick(lo);
    c[9].tick(lo);
    c[10].tick(c[8].lp);
    c[11].tick(c[9].hp);
    out[0] = c[10].lp + c[11].hp;
  }
  process(L, R, a, b) {
    const { p, ch, lv, gd, at, rt, bg, og } = this;
    const l = (this.ol ||= [0, 0, 0]);
    const r = (this.or ||= [0, 0, 0]);
    let low = 0;
    for (let i = a; i < b; i++) {
      this.split(ch[0], L[i], l);
      this.split(ch[1], R[i], r);
      let x = 0;
      let y = 0;
      for (let k = 0; k < 3; k++) {
        const e = Math.max(Math.abs(l[k]), Math.abs(r[k]));
        lv[k] += (e > lv[k] ? 0.02 : 0.0012) * (e - lv[k]);
        const db = 8.685889 * Math.log(lv[k] + 1e-7);
        const hiT = -27 - k * 3;
        const loT = -44 - k * 3;
        let t = 0;
        if (db > hiT) t = (hiT - db) * 0.72;
        else if (db < loT) t = Math.min(16, (loT - db) * 0.6) * clamp((db + 84) / 22, 0, 1);
        t *= p.amt;
        gd[k] += (t < gd[k] ? at[k] : rt[k]) * (t - gd[k]);
        if (gd[k] < low) low = gd[k];
        const g = Math.exp(gd[k] * 0.1151293) * bg[k] * (1 + p.amt * 0.9);
        x += l[k] * g;
        y += r[k] * g;
      }
      L[i] += (x * og - L[i]) * p.mix;
      R[i] += (y * og - R[i]) * p.mix;
    }
    this.gr = low;
  }
}

class Gate {
  constructor(sr) {
    this.sr = sr;
    this.e = 0;
    this.g = 0;
    this.h = 0;
    this.gr = 0;
  }
  set(p) {
    this.p = p;
    this.ac = tauCoef(p.att / 1000 / 2, this.sr);
    this.rc = tauCoef(p.rel / 1000 / 3, this.sr);
    this.floor = dbToGain(p.range);
    this.open = dbToGain(p.thr);
    this.close = dbToGain(p.thr - 4);
  }
  process(L, R, a, b) {
    for (let i = a; i < b; i++) {
      const m = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      this.e += (m > this.e ? 0.2 : 0.002) * (m - this.e);
      if (this.e > this.open) this.h = (this.p.hold / 1000) * this.sr;
      else if (this.e < this.close && this.h > 0) this.h--;
      const t = this.h > 0 ? 1 : this.floor;
      this.g += (t > this.g ? this.ac : this.rc) * (t - this.g);
      L[i] *= this.g;
      R[i] *= this.g;
    }
    this.gr = gainToDb(this.g);
  }
}

class Transient {
  constructor(sr) {
    this.sr = sr;
    this.e = [0, 0, 0, 0];
    this.s = 0;
    this.c = [tauCoef(0.0005, sr), tauCoef(0.02, sr), tauCoef(0.05, sr), tauCoef(0.5, sr)];
  }
  set(p) {
    this.p = p;
    this.g = dbToGain(p.out);
  }
  process(L, R, a, b) {
    const { e, p } = this;
    const [f, m, r, l] = this.c;
    for (let i = a; i < b; i++) {
      const x = Math.max(Math.abs(L[i]), Math.abs(R[i])) + 1e-6;
      e[0] += (x > e[0] ? f : r) * (x - e[0]);
      e[1] += (x > e[1] ? m : r) * (x - e[1]);
      e[3] += (x > e[3] ? f : l) * (x - e[3]);
      let d = 0;
      if (p.att) d += p.att * Math.min(14, Math.max(0, 8.685889 * Math.log((e[0] + 1e-6) / (e[1] + 1e-6)))) * 1.2;
      if (p.sus) d += p.sus * Math.min(18, Math.max(0, 8.685889 * Math.log((e[3] + 1e-6) / (e[0] + 1e-6)))) * 0.9 * (x > 0.0006 ? 1 : 0);
      this.s += 0.03 * (clamp(d, -24, 18) - this.s);
      const g = Math.exp(this.s * 0.1151293) * this.g;
      L[i] *= g;
      R[i] *= g;
    }
  }
}

class Pump {
  constructor(sr, ctx) {
    this.ctx = ctx;
    this.g = 1;
    this.gr = 0;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, ctx } = this;
    const len = SYNC[p.rate] || 1;
    let ph = ctx.beat / len - p.off;
    const inc = ctx.bps / len;
    let lo = 1;
    for (let i = a; i < b; i++) {
      let t = 1;
      if (ctx.playing) {
        const x = (ph - Math.floor(ph)) / p.len;
        t = x < 1 ? 1 - p.depth * (1 - Math.pow(x, p.curve)) : 1;
        ph += inc;
      }
      this.g += (t < this.g ? 0.012 : 0.05) * (t - this.g);
      if (this.g < lo) lo = this.g;
      L[i] *= this.g;
      R[i] *= this.g;
    }
    this.gr = gainToDb(lo);
  }
}

const tubeFn = (x) => (x >= 0 ? softclip(x) : softclip(x * 0.72) * 1.12);
/** Transfer curves, shared with the UI's picture of them. */
export const SHAPERS = {
  tape: (x) => softclip(x + 0.045 * x * x) - 0.0,
  tube: tubeFn,
  clip: (x) => (x > 0.9 ? 0.9 + softclip((x - 0.9) * 2) * 0.1 : x < -0.9 ? -0.9 + softclip((x + 0.9) * 2) * 0.1 : x),
  fold: (x) => Math.sin(x * 1.5708),
  fuzz: (x) => softclip(x * 5 + 0.35) * 0.9 - 0.3,
};

class Sat {
  constructor(sr) {
    this.sr = sr;
    this.o = [new Over2(), new Over2()];
    this.d = [new DcBlock(), new DcBlock()];
    this.t = [new OnePole(), new OnePole()];
    this.t.forEach((x) => x.set(900, sr));
  }
  set(p) {
    this.p = p;
    this.fn = SHAPERS[p.type] || SHAPERS.tape;
    this.k = dbToGain(p.drive);
    const pw = { tape: 0.62, tube: 0.62, clip: 0.55, fold: 0.42, fuzz: 0.3 }[p.type] ?? 0.6;
    this.g = dbToGain(p.out) / Math.pow(this.k, pw) / (p.type === 'fuzz' ? 2.4 : 1);
    this.lo = dbToGain(-p.tone * 6);
    this.hi = dbToGain(p.tone * 6);
  }
  process(L, R, a, b) {
    const { p, k, g, fn, lo, hi } = this;
    for (let c = 0; c < 2; c++) {
      const B = c ? R : L;
      const o = this.o[c];
      const d = this.d[c];
      const t = this.t[c];
      for (let i = a; i < b; i++) {
        const x = B[i];
        let y = d.tick(o.run(x * k, fn)) * g;
        if (p.tone) {
          const l = t.lp(y);
          y = l * lo + (y - l) * hi;
        }
        B[i] = x + (y - x) * p.mix;
      }
    }
  }
}

class Crush {
  constructor(sr) {
    this.sr = sr;
    this.c = 0;
    this.hl = 0;
    this.hr = 0;
    this.rng = new Rng(4);
    this.f = [new SVF(), new SVF()];
  }
  set(p) {
    this.p = p;
    this.q = Math.pow(2, p.bits - 1);
    this.h = this.sr / p.rate;
    this.f.forEach((f) => f.set(p.lp, 0.7, this.sr));
  }
  process(L, R, a, b) {
    const { p, q, h, f } = this;
    const lp = p.lp < 19500;
    const deep = p.bits < 15.9;
    for (let i = a; i < b; i++) {
      this.c -= 1;
      if (this.c <= 0) {
        this.c += h * (1 + p.jit * this.rng.bi() * 0.9);
        this.hl = deep ? Math.round(L[i] * q) / q : L[i];
        this.hr = deep ? Math.round(R[i] * q) / q : R[i];
      }
      let x = this.hl;
      let y = this.hr;
      if (lp) {
        x = f[0].tick(x);
        y = f[1].tick(y);
      }
      L[i] += (x - L[i]) * p.mix;
      R[i] += (y - R[i]) * p.mix;
    }
  }
}

class Lofi {
  constructor(sr, ctx) {
    this.sr = sr;
    this.ctx = ctx;
    this.d = [new DelayLine(sr * 0.05), new DelayLine(sr * 0.05)];
    this.rng = new Rng(21);
    this.hp = [new SVF(), new SVF()];
    this.lp = [new SVF(), new SVF()];
    this.nh = new OnePole();
    this.nh.set(3500, sr);
    this.nb = new SVF();
    this.nb.set(2600, 0.8, sr);
    this.w = 0;
    this.f = 0;
    this.dr = 0;
    this.imp = 0;
    this.awake = 0;
  }
  set(p) {
    this.p = p;
    this.hp.forEach((f) => f.set(20 + p.age * p.age * 260, 0.7, this.sr));
    this.lp.forEach((f) => f.set(17000 * Math.pow(0.17, p.age), 0.75, this.sr));
  }
  process(L, R, a, b) {
    const { p, sr, d, rng, hp, lp, ctx } = this;
    const wi = (TAU * 0.62) / sr;
    const fi = (TAU * 7.3) / sr;
    const wd = p.wow * p.wow * 0.0042 * sr;
    const fd = p.flut * p.flut * 0.00042 * sr;
    const base = wd * 1.3 + fd * 2 + 8;
    const k = 1 + p.age * 1.8;
    const kn = 1 / Math.pow(k, 0.7);
    const mono = p.age * 0.35;
    for (let i = a; i < b; i++) {
      const x0 = L[i];
      const y0 = R[i];
      d[0].write(x0);
      d[1].write(y0);
      this.w += wi;
      this.f += fi;
      this.dr += 0.00008 * (rng.bi() - this.dr);
      const t = base + wd * (Math.sin(this.w) * 0.75 + Math.sin(this.w * 0.37) * 0.35 + this.dr * 14) + fd * (Math.sin(this.f) + Math.sin(this.f * 1.71) * 0.5);
      let x = d[0].read3(Math.max(2, t));
      let y = d[1].read3(Math.max(2, t * 1.004));
      hp[0].tick(x);
      hp[1].tick(y);
      x = lp[0].tick(softclip(hp[0].hp * k) * kn);
      y = lp[1].tick(softclip(hp[1].hp * k) * kn);
      const m = (x + y) * 0.5;
      x += (m - x) * mono;
      y += (m - y) * mono;
      if (Math.abs(x0) + Math.abs(y0) > 0.0004) this.awake = sr * 0.6;
      else if (this.awake > 0) this.awake--;
      const nz = ctx.playing ? 1 : Math.min(1, this.awake / (sr * 0.3));
      if (nz > 0) {
        const h = p.hiss > 0 ? this.nh.hp(rng.bi()) * p.hiss * p.hiss * 0.035 : 0;
        if (p.crack > 0 && rng.next() < (p.crack * 9) / sr) this.imp = (0.15 + rng.next() * rng.next()) * (rng.next() < 0.5 ? -1 : 1);
        this.imp *= 0.965;
        this.nb.tick(this.imp + (p.crack > 0 && rng.next() < p.crack * 0.004 ? rng.bi() * 0.25 : 0));
        const c = this.nb.bp * p.crack * 0.32;
        x += (h + c) * nz;
        y += (h * 0.8 + c * 0.85) * nz;
      }
      L[i] = x0 + (x - x0) * p.mix;
      R[i] = y0 + (y - y0) * p.mix;
    }
    this.w %= TAU * 100;
    this.f %= TAU * 100;
  }
  get tail() {
    return 0.6;
  }
}

const AMPS = {
  clean: { k: 5, k2: 1.2, hp: 60, lp: 5600, eq: [['peak', 2400, 0.8, 3], ['peak', 420, 0.8, -3]] },
  crunch: { k: 26, k2: 2.2, hp: 110, lp: 4900, eq: [['peak', 2100, 0.9, 4], ['peak', 480, 0.8, -2]] },
  lead: { k: 120, k2: 4, hp: 150, lp: 4600, eq: [['peak', 1500, 0.8, 5], ['peak', 380, 0.9, -3]] },
  bass: { k: 14, k2: 1.6, hp: 34, lp: 3400, eq: [['peak', 90, 0.8, 4], ['peak', 900, 0.8, 2]] },
};
class Amp {
  constructor(sr) {
    this.sr = sr;
    this.c = [0, 1].map(() => ({
      hp: new SVF(), o1: new Over2(), o2: new Over2(), dc: new DcBlock(), dc2: new DcBlock(),
      t: [new Biquad(), new Biquad(), new Biquad()], cab: [new Biquad(), new Biquad(), new Biquad(), new Biquad(), new Biquad()],
    }));
  }
  set(p) {
    this.p = p;
    const m = AMPS[p.type] || AMPS.crunch;
    this.m = m;
    for (const c of this.c) {
      c.hp.set(m.hp, 0.7, this.sr);
      c.t[0].set('loshelf', 140, 0.7, p.bass, this.sr);
      c.t[1].set('peak', 750, 0.7, p.mid, this.sr);
      c.t[2].set('hishelf', 2600, 0.7, p.treb, this.sr);
      c.cab[0].set('hp', 72, 0.8, 0, this.sr);
      c.cab[1].set(m.eq[0][0], m.eq[0][1], m.eq[0][2], m.eq[0][3], this.sr);
      c.cab[2].set(m.eq[1][0], m.eq[1][1], m.eq[1][2], m.eq[1][3], this.sr);
      c.cab[3].set('lp', m.lp, 0.62, 0, this.sr);
      c.cab[4].set('lp', m.lp * 1.15, 0.9, 0, this.sr);
    }
    this.k = 0.7 + m.k * p.gain * p.gain;
    this.g = (dbToGain(p.out) * 0.8) / Math.pow(this.k, 0.42);
  }
  process(L, R, a, b) {
    const { p, k, g, m } = this;
    for (let ch = 0; ch < 2; ch++) {
      const B = ch ? R : L;
      const c = this.c[ch];
      for (let i = a; i < b; i++) {
        c.hp.tick(B[i]);
        let y = c.dc.tick(c.o1.run(c.hp.hp * k, tubeFn));
        y = c.dc2.tick(c.o2.run(y * m.k2, tubeFn));
        y = c.t[2].tick(c.t[1].tick(c.t[0].tick(y)));
        if (p.cab) for (let q = 0; q < 5; q++) y = c.cab[q].tick(y);
        B[i] = y * g;
      }
    }
  }
}

class Chorus {
  constructor(sr) {
    this.sr = sr;
    this.d = [new DelayLine(sr * 0.08), new DelayLine(sr * 0.08)];
    this.ph = 0;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, sr, d } = this;
    const base = (p.time / 1000) * sr;
    const dep = Math.min(base * 0.85, p.depth * p.depth * 0.0075 * sr);
    const inc = (TAU * p.rate) / sr;
    for (let i = a; i < b; i++) {
      const x = L[i];
      const y = R[i];
      d[0].write(x);
      d[1].write(y);
      this.ph += inc;
      const s0 = Math.sin(this.ph);
      const s1 = Math.sin(this.ph + 2.094);
      const s2 = Math.sin(this.ph * 0.81 + 4.189);
      const a0 = d[0].read3(base + dep * s0);
      const a1 = d[1].read3(base * 1.13 + dep * s1);
      const a2 = (d[0].read3(base * 0.87 + dep * s2) + d[1].read3(base * 0.93 - dep * s2)) * 0.5;
      const wl = (a0 + a2 * 0.7) * 0.72;
      const wr = (a1 + a2 * 0.7) * 0.72;
      const m = (wl + wr) * 0.5;
      const l = m + (wl - m) * p.width * 1.25;
      const r = m + (wr - m) * p.width * 1.25;
      L[i] = x * (1 - p.mix * 0.5) + l * p.mix;
      R[i] = y * (1 - p.mix * 0.5) + r * p.mix;
    }
    this.ph %= TAU * 100;
  }
}

class Flanger {
  constructor(sr) {
    this.sr = sr;
    this.d = [new DelayLine(sr * 0.05), new DelayLine(sr * 0.05)];
    this.ph = 0;
    this.f = [0, 0];
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, sr, d, f } = this;
    const base = (p.time / 1000) * sr;
    const inc = (TAU * p.rate) / sr;
    for (let i = a; i < b; i++) {
      this.ph += inc;
      for (let c = 0; c < 2; c++) {
        const B = c ? R : L;
        const x = B[i];
        const lf = 0.5 + 0.5 * Math.sin(this.ph + c * 1.2);
        const t = 1.5 + base * (1 - p.depth * lf * 0.96);
        d[c].write(x + softclip(f[c] * p.fb));
        const w = d[c].read3(t);
        f[c] = w;
        B[i] = x * (1 - p.mix * 0.5) + w * p.mix;
      }
    }
    this.ph %= TAU;
  }
}

class Phaser {
  constructor(sr) {
    this.sr = sr;
    this.z = [new Float64Array(6), new Float64Array(6)];
    this.fb = [0, 0];
    this.ph = 0;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, sr, z, fb } = this;
    const inc = (TAU * p.rate) / sr;
    for (let i0 = a; i0 < b; i0 += 16) {
      const e = Math.min(b, i0 + 16);
      this.ph += inc * (e - i0);
      for (let c = 0; c < 2; c++) {
        const B = c ? R : L;
        const f = clamp(p.freq * Math.pow(2, Math.sin(this.ph + c * 0.9) * p.depth * 2.2), 30, sr * 0.4);
        const t = Math.tan((Math.PI * f) / sr);
        const k = (t - 1) / (t + 1);
        const s = z[c];
        for (let i = i0; i < e; i++) {
          const x = B[i];
          let y = x + fb[c] * p.fb * 0.92;
          for (let q = 0; q < 6; q++) {
            const o = k * y + s[q];
            s[q] = y - k * o;
            y = o;
          }
          fb[c] = y;
          B[i] = x * (1 - p.mix * 0.5) + y * p.mix;
        }
      }
    }
    this.ph %= TAU;
  }
}

class Trem {
  constructor(sr, ctx) {
    this.lfo = new Phase(sr, ctx);
    this.a = 1;
    this.b = 1;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p } = this;
    let ph = this.lfo.begin(p.sync, p.rate, b - a);
    const { inc, held } = this.lfo;
    const sp = p.spread * 0.5;
    for (let i = a; i < b; i++) {
      const u = ph - Math.floor(ph);
      let v = ph + sp;
      v -= Math.floor(v);
      const gl = 1 - p.depth * (0.5 - 0.5 * lfoShape(p.shape, u, held));
      const gr = 1 - p.depth * (0.5 - 0.5 * lfoShape(p.shape, v, held));
      this.a += 0.02 * (gl - this.a);
      this.b += 0.02 * (gr - this.b);
      L[i] *= this.a;
      R[i] *= this.b;
      ph += inc;
    }
  }
}

class Rotary {
  constructor(sr) {
    this.sr = sr;
    this.lp = new SVF();
    this.hp = new SVF();
    this.lp.set(800, 0.7, sr);
    this.hp.set(800, 0.7, sr);
    this.dh = new DelayLine(sr * 0.01);
    this.dd = new DelayLine(sr * 0.01);
    this.h = 0;
    this.d = 0;
    this.vh = 0.8;
    this.vd = 0.7;
  }
  set(p) {
    this.p = p;
  }
  process(L, R, a, b) {
    const { p, sr } = this;
    const th = { stop: 0, slow: 0.8, fast: 6.7 }[p.speed] ?? 0.8;
    const td = { stop: 0, slow: 0.67, fast: 5.8 }[p.speed] ?? 0.67;
    const k = 1 + p.drive * 8;
    const kn = 1 / Math.pow(k, 0.7);
    const mh = 0.00042 * sr * p.depth;
    const md = 0.00022 * sr * p.depth;
    for (let i = a; i < b; i++) {
      this.vh += 0.00003 * (th - this.vh);
      this.vd += 0.000012 * (td - this.vd);
      this.h += (TAU * this.vh) / sr;
      this.d += (TAU * this.vd) / sr;
      const dl = L[i];
      const dr = R[i];
      const x = softclip((dl + dr) * 0.5 * k) * kn;
      this.lp.tick(x);
      this.hp.tick(x);
      this.dh.write(this.hp.hp);
      this.dd.write(this.lp.lp);
      const s = Math.sin(this.h);
      const c = Math.cos(this.h);
      const s2 = Math.sin(this.d);
      const w = p.width;
      const hl = this.dh.read3(mh * (1.2 + s) + 2) * (1 + 0.42 * p.depth * c);
      const hr = this.dh.read3(mh * (1.2 - s * w - c * (1 - w)) + 2) * (1 - 0.42 * p.depth * (c * w - s * (1 - w)));
      const bl = this.dd.read3(md * (1.2 + s2) + 2) * (1 + 0.2 * p.depth * s2);
      const br = this.dd.read3(md * (1.2 - s2) + 2) * (1 - 0.2 * p.depth * s2 * w);
      L[i] = dl + (hl + bl - dl) * p.mix;
      R[i] = dr + (hr + br - dr) * p.mix;
    }
    this.h %= TAU;
    this.d %= TAU;
  }
}

class Stutter {
  constructor(sr, ctx) {
    this.ctx = ctx;
    this.sr = sr;
    this.g = 1;
  }
  set(p) {
    this.p = p;
    this.steps = [...String(p.pat || 'x').replace(/[\s|]/g, '')].map((c) => (/[xX1-9]/.test(c) ? 1 : /[o]/.test(c) ? 0.45 : 0));
    if (!this.steps.length) this.steps = [1];
  }
  process(L, R, a, b) {
    const { p, ctx, steps } = this;
    const len = SYNC[p.rate] || 0.25;
    let ph = ctx.beat / len;
    const inc = ctx.bps / len;
    const c = tauCoef(0.0008 + p.smooth * 0.03, this.sr);
    for (let i = a; i < b; i++) {
      let t = 1;
      if (ctx.playing) {
        const n = Math.floor(ph + 1e-9);
        const v = steps[((n % steps.length) + steps.length) % steps.length];
        t = 1 - p.depth * (1 - (ph - n < p.len ? v : 0));
        ph += inc;
      }
      this.g += c * (t - this.g);
      L[i] *= this.g;
      R[i] *= this.g;
    }
  }
}

class Delay {
  constructor(sr, ctx) {
    this.sr = sr;
    this.ctx = ctx;
    this.max = sr * 6;
    this.d = [new DelayLine(this.max), new DelayLine(this.max)];
    this.hp = [new OnePole(), new OnePole()];
    this.lp = [new SVF(), new SVF()];
    this.t = 0;
    this.t2 = 0;
    this.ph = 0;
    this.env = 0;
    this.f = [0, 0];
  }
  set(p) {
    this.p = p;
    this.hp.forEach((f) => f.set(p.hp, this.sr));
    this.lp.forEach((f) => f.set(p.lp, 0.6, this.sr));
  }
  get tail() {
    const p = this.p;
    const t = this.t / this.sr || 0.4;
    return p.fb >= 0.98 ? 30 : Math.min(30, t * (1 + Math.log(0.001) / Math.log(Math.max(0.02, p.fb))));
  }
  process(L, R, a, b) {
    const { p, sr, d, hp, lp, f, ctx } = this;
    const beat = 1 / (ctx.bps * sr);
    const sec = p.sync === 'free' ? p.time / 1000 : SYNC[p.sync] * beat;
    const target = clamp(sec * sr, 8, this.max - 64);
    const target2 = clamp(target * (1 + p.off), 8, this.max - 64);
    if (!this.t) {
      this.t = target;
      this.t2 = target2;
    }
    const inc = (TAU * 0.83) / sr;
    const mod = p.mod * p.mod * 0.0035 * sr;
    const ks = 1 + p.sat * 3;
    for (let i = a; i < b; i++) {
      this.t += 0.0004 * (target - this.t);
      this.t2 += 0.0004 * (target2 - this.t2);
      this.ph += inc;
      const m = mod ? mod * (1 + Math.sin(this.ph)) : 0;
      let l = d[0].read3(Math.max(4, this.t + m));
      let r = d[1].read3(Math.max(4, this.t2 + m * 0.8));
      l = lp[0].tick(hp[0].hp(l));
      r = lp[1].tick(hp[1].hp(r));
      const x = L[i];
      const y = R[i];
      let il;
      let ir;
      if (p.ping) {
        il = (x + y) * 0.6 + r * p.fb;
        ir = l * p.fb;
      } else {
        il = x + l * p.fb;
        ir = y + r * p.fb;
      }
      if (p.sat > 0.01 || p.fb > 0.95) {
        il = softclip(il * ks) / ks;
        ir = softclip(ir * ks) / ks;
      }
      d[0].write(il);
      d[1].write(ir);
      if (p.ping) r *= 1 / Math.max(0.35, p.fb) > 1.6 ? 1.35 : 1.1;
      const e = Math.max(Math.abs(x), Math.abs(y));
      this.env += (e > this.env ? 0.004 : 0.00008) * (e - this.env);
      const w = p.mix * (1 - p.duck * Math.min(1, this.env * 5));
      const dry = p.mix > 0.5 ? 2 - 2 * p.mix : 1;
      const wet = p.mix > 0.5 ? w / p.mix : w * 2;
      L[i] = x * dry + l * wet;
      R[i] = y * dry + r * wet;
    }
    this.ph %= TAU * 10;
    f[0] = 0;
  }
}

const SPACES = {
  room: { size: 0.42, er: 0.55, dif: 0.7, mod: 0.4, gain: 1.05 },
  plate: { size: 0.72, er: 0.0, dif: 0.75, mod: 1, gain: 1.9 },
  hall: { size: 1.2, er: 0.28, dif: 0.68, mod: 0.8, gain: 1.25 },
  cathedral: { size: 1.9, er: 0.14, dif: 0.62, mod: 0.7, gain: 1.25 },
  shimmer: { size: 1.5, er: 0.0, dif: 0.72, mod: 1.2, gain: 0.85, shimmer: 0.42 },
  gated: { size: 0.62, er: 0.3, dif: 0.75, mod: 0.2, gain: 1.5, gate: true },
};
const LINES = [29.71, 37.13, 41.17, 43.73, 53.33, 61.69, 71.31, 79.93];
const DIFF = [4.771, 3.595, 12.73, 9.307];
const ERT = [[7.1, 0.8], [11.9, -0.62], [17.3, 0.5], [23.9, 0.42], [31.7, -0.33], [41.3, 0.25]];

class Reverb {
  constructor(sr) {
    this.sr = sr;
    this.lines = LINES.map((t) => new DelayLine((t / 1000) * sr * 4.2 + 64));
    this.dif = [0, 1].map((c) => DIFF.map((t) => new DelayLine((t / 1000) * sr * (1 + c * 0.071) + 8)));
    this.pre = [new DelayLine(sr * 0.36), new DelayLine(sr * 0.36)];
    this.lc = [new OnePole(), new OnePole()];
    this.dz = new Float64Array(8);
    this.hz = new Float64Array(8);
    this.len = new Float64Array(8);
    this.g = new Float64Array(8);
    this.v = new Float64Array(8);
    this.ph = 0;
    this.sh = new PitchHeads(sr, 0.09);
    this.shLp = new OnePole();
    this.shLp.set(5200, sr);
    this.env = 0;
    this.hold = 0;
    this.gg = 0;
    this.cs = 0;
  }
  set(p) {
    this.p = p;
    const s = SPACES[p.type] || SPACES.plate;
    this.s = s;
    const size = clamp(s.size * p.size, 0.15, 4);
    const T = s.gate ? 1.4 : p.decay;
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      this.len[k] = (LINES[k] / 1000) * this.sr * size;
      this.g[k] = Math.pow(10, (-3 * LINES[k] * size) / 1000 / T);
      sum += this.g[k] * this.g[k];
    }
    this.out = Math.sqrt(1 - Math.min(0.9995, sum / 8)) * 1.35 * s.gain;
    // long tails still need to be heard: let some of the energy through
    this.out = Math.max(this.out, 0.16 * s.gain);
    this.da = 1 - Math.exp((-TAU * p.damp) / this.sr);
    this.lc.forEach((f) => f.set(p.lo, this.sr));
    this.la = 1 - Math.exp((-TAU * Math.min(30, p.lo * 0.15)) / this.sr);
    this.dl = [0, 1].map((c) => DIFF.map((t) => Math.round((t / 1000) * this.sr * (1 + c * 0.071))));
    this.pd = (p.pre / 1000) * this.sr;
    this.er = ERT.map(([t, g]) => [Math.round((t / 1000) * this.sr * clamp(size * 1.3, 0.4, 2.4)), g * s.er]);
  }
  get tail() {
    return this.s?.gate ? 1.5 : (this.p?.decay || 2) + 0.4;
  }
  process(L, R, a, b) {
    const { p, s, lines, dif, pre, lc, len, g, dz, hz, v, da, la, dl, er, sr } = this;
    const inc = TAU / sr;
    const md = p.mod * s.mod * 0.00033 * sr;
    const cap = 0.36 * sr - 8;
    const wd = p.width;
    const mono = p.mix > 0.5 ? 2 - 2 * p.mix : 1;
    const wet = (p.mix > 0.5 ? 1 : p.mix * 2) * this.out;
    for (let i = a; i < b; i++) {
      const x = L[i];
      const y = R[i];
      pre[0].write(lc[0].hp(x));
      pre[1].write(lc[1].hp(y));
      let l = pre[0].at(this.pd | 0);
      let r = pre[1].at(this.pd | 0);
      let el = 0;
      let e2 = 0;
      if (s.er > 0) {
        for (let k = 0; k < 6; k++) {
          const t = Math.min(cap, er[k][0] + this.pd) | 0;
          el += pre[k & 1].at(t) * er[k][1];
          e2 += pre[1 - (k & 1)].at((t * 1.063) | 0) * er[k][1];
        }
      }
      for (let k = 0; k < 4; k++) {
        const c = k < 2 ? s.dif : s.dif * 0.86;
        let z = dif[0][k].at(dl[0][k] - 1);
        let w = l - z * c;
        dif[0][k].write(w);
        l = z + w * c;
        z = dif[1][k].at(dl[1][k] - 1);
        w = r - z * c;
        dif[1][k].write(w);
        r = z + w * c;
      }
      this.ph += inc;
      const m0 = Math.sin(this.ph * 0.71) * md;
      const m1 = Math.sin(this.ph * 0.93 + 1.7) * md;
      const m2 = Math.sin(this.ph * 0.57 + 3.1) * md;
      const m3 = Math.sin(this.ph * 1.13 + 4.4) * md;
      v[0] = lines[0].read3(len[0] + m0 + md);
      v[1] = lines[1].at(len[1] | 0);
      v[2] = lines[2].read3(len[2] + m1 + md);
      v[3] = lines[3].at(len[3] | 0);
      v[4] = lines[4].read3(len[4] + m2 + md);
      v[5] = lines[5].at(len[5] | 0);
      v[6] = lines[6].read3(len[6] + m3 + md);
      v[7] = lines[7].at(len[7] | 0);
      let ol = v[0] - v[2] + v[4] - v[6] + (v[1] - v[7]) * 0.5;
      let or = v[1] - v[3] + v[5] - v[7] + (v[2] - v[4]) * 0.5;
      for (let k = 0; k < 8; k++) {
        dz[k] += da * (v[k] - dz[k]);
        hz[k] += la * (dz[k] - hz[k]);
        v[k] = (dz[k] - hz[k] * 0.35) * g[k];
      }
      // Hadamard mix
      for (let k = 0; k < 8; k += 2) {
        const q = v[k];
        v[k] = q + v[k + 1];
        v[k + 1] = q - v[k + 1];
      }
      for (let k = 0; k < 8; k += 4) {
        const q0 = v[k];
        const q1 = v[k + 1];
        v[k] = q0 + v[k + 2];
        v[k + 1] = q1 + v[k + 3];
        v[k + 2] = q0 - v[k + 2];
        v[k + 3] = q1 - v[k + 3];
      }
      let sh = 0;
      if (s.shimmer) sh = this.shLp.lp(this.sh.tick((ol + or) * 0.3, 2)) * s.shimmer;
      for (let k = 0; k < 4; k++) {
        const q = v[k];
        lines[k].write((q + v[k + 4]) * 0.35355339 + (k & 1 ? -l : l) * 0.5 + sh);
        lines[k + 4].write((q - v[k + 4]) * 0.35355339 + (k & 1 ? -r : r) * 0.5 - sh);
      }
      ol = ol * 0.55 + el * 1.4;
      or = or * 0.55 + e2 * 1.4;
      if (s.gate) {
        const e = Math.max(Math.abs(x), Math.abs(y));
        this.env += (e > this.env ? 0.05 : 0.002) * (e - this.env);
        if (e > 0.02 && e > this.env * 0.6) this.hold = p.decay * 0.35 * sr;
        else if (this.hold > 0) this.hold--;
        this.gg += (this.hold > 0 ? 0.004 : 0.0016) * ((this.hold > 0 ? 1 : 0) - this.gg);
        ol *= this.gg;
        or *= this.gg;
      }
      const m = (ol + or) * 0.5;
      L[i] = x * mono + (m + (ol - m) * wd) * wet;
      R[i] = y * mono + (m + (or - m) * wd) * wet;
    }
    if (this.ph > 1e5) this.ph -= TAU * 100 * Math.floor(1e5 / (TAU * 100));
  }
}

/** Two crossfaded read heads: simple time-domain pitch shifting. */
class PitchHeads {
  constructor(sr, win) {
    this.w = win * sr;
    this.d = new DelayLine(this.w * 2 + 16);
    this.p = 0;
  }
  tick(x, ratio) {
    this.d.write(x);
    this.p += (1 - ratio) / this.w;
    this.p -= Math.floor(this.p);
    let q = this.p + 0.5;
    if (q >= 1) q -= 1;
    const a = Math.sin(Math.PI * this.p);
    const b = Math.sin(Math.PI * q);
    return this.d.read3(2 + this.p * this.w) * a * a + this.d.read3(2 + q * this.w) * b * b;
  }
}

const HILA = [0.6923878, 0.9360654322959, 0.988229522686, 0.9987488452737].map((x) => x * x);
const HILB = [0.4021921162426, 0.856171088242, 0.9722909545651, 0.9952884791278].map((x) => x * x);
class Hilbert {
  constructor() {
    this.a = HILA.map(() => [0, 0, 0, 0]);
    this.b = HILB.map(() => [0, 0, 0, 0]);
    this.z = 0;
  }
  chain(st, co, x) {
    for (let k = 0; k < 4; k++) {
      const s = st[k];
      const y = co[k] * (x + s[3]) - s[1];
      s[1] = s[0];
      s[0] = x;
      s[3] = s[2];
      s[2] = y;
      x = y;
    }
    return x;
  }
  tick(x) {
    this.i = this.z;
    this.z = this.chain(this.a, HILA, x);
    this.q = this.chain(this.b, HILB, x);
  }
}

class Shifter {
  constructor(sr) {
    this.sr = sr;
    this.h = [new PitchHeads(sr, 0.055), new PitchHeads(sr, 0.055)];
    this.hb = [new Hilbert(), new Hilbert()];
    this.ph = 0;
    this.f = [0, 0];
    this.lp = [new OnePole(), new OnePole()];
    this.lp.forEach((x) => x.set(9000, sr));
  }
  set(p) {
    this.p = p;
    this.r = semis(p.semi);
  }
  process(L, R, a, b) {
    const { p, sr, h, hb, f, r, lp } = this;
    const inc = (TAU * p.hz) / sr;
    for (let i = a; i < b; i++) {
      this.ph += inc;
      const c = Math.cos(this.ph);
      const s = Math.sin(this.ph);
      for (let ch = 0; ch < 2; ch++) {
        const B = ch ? R : L;
        const x = B[i];
        const v = x + softclip(lp[ch].lp(f[ch]) * p.fb * 0.9);
        let y;
        if (p.mode === 'pitch') y = r === 1 ? v : h[ch].tick(v, r);
        else if (p.mode === 'ring') y = v * s * 1.3;
        else {
          hb[ch].tick(v);
          y = hb[ch].i * c - hb[ch].q * s;
        }
        f[ch] = y;
        B[i] = x + (y - x) * p.mix;
      }
    }
    this.ph %= TAU;
  }
  get tail() {
    return this.p?.fb > 0.05 ? 2 : 0.1;
  }
}

class Width {
  constructor(sr) {
    this.sr = sr;
    this.f = [new SVF(), new SVF()];
    this.g = null;
  }
  set(p) {
    this.p = p;
    this.f.forEach((x) => x.set(p.mono, 0.7, this.sr));
    this.t = dbToGain(p.gain) * (p.inv ? -1 : 1);
    if (this.g === null) this.g = this.t;
  }
  process(L, R, a, b) {
    const { p, f } = this;
    const low = p.mono > 21;
    const st = (this.t - this.g) / (b - a || 1);
    for (let i = a; i < b; i++) {
      this.g += st;
      const m = (L[i] + R[i]) * 0.5;
      let s = (L[i] - R[i]) * 0.5 * p.width;
      if (low) {
        f[0].tick(s);
        f[1].tick(f[0].hp);
        s = f[1].hp;
      }
      L[i] = (m + s) * this.g;
      R[i] = (m - s) * this.g;
    }
  }
}

const TYPES = {
  eq: Eq, filter: Filter, comp: Comp, limiter: Limiter, multi: Multi, gate: Gate, transient: Transient, pump: Pump,
  sat: Sat, crush: Crush, lofi: Lofi, amp: Amp, chorus: Chorus, flanger: Flanger, phaser: Phaser, trem: Trem,
  rotary: Rotary, stutter: Stutter, delay: Delay, reverb: Reverb, shifter: Shifter, width: Width,
};

export function createEffect(type, sr, ctx) {
  const C = TYPES[type];
  return C ? new C(sr, ctx) : null;
}
