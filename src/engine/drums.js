// Drum Machine: every pad is synthesised from a few layers.
//
// Voice recipe (all layers optional):
//   body  {f, p, pt, p2, pt2, d, h, a, g, w}   sine with pitch drop. f end Hz, p start multiple,
//                                              pt drop time, d decay (T60 s), h hold, w harmonics 0..1
//   modes {f, d, g, m:[[ratio, gain, decay]...]}  ringing body (drum shells, wood, bells)
//   noise {g, hp, lp, bp, q, d, a, h, n, sp, c}   filtered noise; n bursts spaced sp s (claps)
//   metal {g, f, hp, bp, d, h, r}              six clashing square waves (hats, cymbals, cowbell)
//   click {g, f, d}                            tick at the very front
//   drv, lp, hp, bits, rate                    per-voice colour

import { TAU, Rng, SVF, OnePole, DelayLine, softclip, dbToGain, semis, t60Mul, clamp } from './dsp.js';
import { KITS } from '../library/kits.js';
import { TRIMS } from '../library/trims.js';

const METAL = [1, 1.4826, 1.8002, 2.5459, 2.6303, 3.8967];
const N = 128;

class NoiseLayer {
  constructor() {
    this.hp = new SVF();
    this.lp = new SVF();
    this.bp = new SVF();
  }
  start(c, sr, k) {
    this.c = c;
    this.sr = sr;
    this.t = 0;
    this.e = 1;
    this.g = (c.g ?? 1) * k.gain;
    this.dec = t60Mul((c.d ?? 0.2) * k.decay, sr);
    this.hold = ((c.h ?? 0) * sr) | 0;
    this.att = Math.max(1, ((c.a ?? 0.0003) * sr) | 0);
    this.n = c.n || 0;
    this.sp = ((c.sp ?? 0.011) * sr) | 0;
    this.bd = t60Mul(0.028, sr);
    this.hp.reset();
    this.lp.reset();
    this.bp.reset();
    this.useHp = !!c.hp;
    this.useLp = !!c.lp || k.bright < 0.999;
    this.useBp = !!c.bp;
    if (c.hp) this.hp.set(c.hp * k.tune, 0.7, sr);
    this.lp.set(Math.min(20000, (c.lp || 18000) * k.bright), 0.65, sr);
    if (c.bp) this.bp.set(c.bp * k.tune, c.q ?? 1, sr);
    this.pink = c.c === 'pink' ? 0 : -1;
    this.pz = 0;
  }
  add(out, n, rng) {
    let { t, e } = this;
    const burstEnd = this.n * this.sp;
    for (let i = 0; i < n; i++) {
      let x = rng.bi();
      if (this.pink >= 0) x = this.pz += 0.12 * (x * 3 - this.pz);
      if (this.useHp) {
        this.hp.tick(x);
        x = this.hp.hp;
      }
      if (this.useBp) {
        this.bp.tick(x);
        x = this.bp.bp * this.bp.k * 1.6;
      }
      if (this.useLp) x = this.lp.tick(x);
      let a;
      if (t < burstEnd) {
        const m = t % this.sp;
        if (m === 0) e = 1;
        e *= this.bd;
        a = e * 0.85;
        if (t === burstEnd - 1) e = 1;
      } else {
        const tt = t - burstEnd;
        if (tt < this.att && !this.n) a = tt / this.att;
        else {
          if (tt > this.hold) e *= this.dec;
          a = e;
        }
      }
      out[i] += x * a * this.g;
      t++;
    }
    this.t = t;
    this.e = e;
    return e > 0.0004 || t <= burstEnd;
  }
}

class Voice {
  constructor(sr) {
    this.sr = sr;
    this.on = false;
    this.rng = new Rng(1);
    this.noises = [new NoiseLayer(), new NoiseLayer(), new NoiseLayer()];
    this.mp = new Float64Array(6);
    this.mi = new Float64Array(6);
    this.mhp = new SVF();
    this.mhp2 = new SVF();
    this.mbp = new SVF();
    this.r1 = new Float64Array(12);
    this.r2 = new Float64Array(12);
    this.rb = new Float64Array(12);
    this.rc = new Float64Array(12);
    this.outLp = new SVF();
    this.outHp = new SVF();
    this.tilt = new OnePole();
  }
  start(pad, v, seed, human, kit) {
    const sr = this.sr;
    const c = pad.v;
    const rng = this.rng;
    rng.seed(seed);
    const hv = human;
    const tune = semis((kit.tune || 0) + (pad.tune || 0) + rng.bi() * hv * 0.5);
    const decay = (kit.decay ?? 1) * (pad.decay ?? 1) * (1 + rng.bi() * hv * 0.15);
    const vel = clamp(v + rng.bi() * hv * 0.06, 0.02, 1);
    this.pad = pad;
    this.note = pad.n;
    this.on = true;
    this.t = 0;
    this.fade = 1;
    this.fadeMul = 1;
    this.drv = clamp((c.drv || 0) + (pad.drive || 0), 0, 1.6);
    this.amp = Math.pow(vel, 1.5) * dbToGain((pad.g || 0) + (pad.level || 0));
    const pan = clamp((pad.pan || 0) + (pad.pan0 || 0), -1, 1);
    this.gl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
    this.gr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
    const tone = clamp((kit.tone || 0) + (pad.tone || 0), -1, 1);
    const bright = (0.45 + 0.55 * vel) * Math.pow(2, tone < 0 ? tone * 2.4 : 0);

    const b = c.body;
    this.body = !!b;
    if (b) {
      const drop = 0.55 + 0.45 * vel;
      this.ph = 0;
      this.f = (b.f * tune * TAU) / sr;
      this.pa = ((b.p ?? 1) - 1) * drop;
      this.pm = Math.exp(-1 / ((b.pt ?? 0.02) * sr));
      this.pb = b.p2 || 0;
      this.pm2 = Math.exp(-1 / ((b.pt2 ?? 0.15) * sr));
      this.be = 1;
      this.bd = t60Mul((b.d ?? 0.3) * decay, sr);
      this.bh = ((b.h ?? 0) * decay * sr) | 0;
      this.ba = Math.max(1, ((b.a ?? 0.0006) * sr) | 0);
      this.bg = b.g ?? 1;
      this.bw = 1 + (b.w || 0) * 7 + (this.drv > 0 ? this.drv * 2 : 0);
      this.bn = 1 / softclip(this.bw);
    }
    const m = c.modes;
    this.nm = 0;
    if (m) {
      this.nm = Math.min(12, m.m.length);
      for (let i = 0; i < this.nm; i++) {
        const [ratio, gain, dr] = m.m[i];
        const w = (TAU * Math.min(m.f * tune * ratio * (1 + rng.bi() * hv * 0.01), sr * 0.45)) / sr;
        const r = t60Mul((m.d ?? 0.2) * (dr ?? 1) * decay, sr);
        this.rb[i] = 2 * r * Math.cos(w);
        this.rc[i] = -r * r;
        const hi = Math.exp(-Math.max(0, ratio - 1) * (1 - vel) * 0.5);
        this.r1[i] = Math.sin(w) * gain * (m.g ?? 1) * hi; // y[0]
        this.r2[i] = 0;
      }
      this.me = 1;
      this.mt = t60Mul((m.d ?? 0.2) * decay * 1.6, sr);
    }
    const ns = c.noise ? (Array.isArray(c.noise) ? c.noise : [c.noise]) : [];
    this.nn = Math.min(3, ns.length);
    for (let i = 0; i < this.nn; i++) this.noises[i].start(ns[i], sr, { gain: 1 + tone * 0.35, decay, tune, bright });
    const me = c.metal;
    this.metal = !!me;
    if (me) {
      for (let i = 0; i < 6; i++) {
        this.mp[i] = rng.next();
        this.mi[i] = ((me.f ?? 205) * tune * METAL[i]) / sr;
      }
      this.mhp.reset();
      this.mhp2.reset();
      this.mbp.reset();
      const hpf = (me.hp ?? 7000) * Math.pow(2, tone * 0.5) * (1.12 - 0.12 * vel);
      this.mhp.set(hpf, 0.75, sr);
      this.mhp2.set(hpf * 0.9, 0.6, sr);
      this.mbpOn = !!me.bp;
      if (me.bp) this.mbp.set(me.bp * tune, me.q ?? 1.2, sr);
      this.xe = 1;
      this.xd = t60Mul((me.d ?? 0.1) * decay, sr);
      this.xh = ((me.h ?? 0) * sr) | 0;
      this.xg = me.g ?? 1;
      this.xr = me.r ?? 0.6;
    }
    const k = c.click;
    this.click = !!k;
    if (k) {
      this.ce = 1;
      this.cd = t60Mul(k.d ?? 0.008, sr);
      this.ci = (TAU * (k.f ?? 2500) * Math.sqrt(tune)) / sr;
      this.cp = 0;
      this.cg = (k.g ?? 0.4) * (0.3 + 0.7 * vel) * (1 + tone * 0.6);
    }
    this.lpOn = !!c.lp || tone < 0;
    if (this.lpOn) {
      this.outLp.reset();
      this.outLp.set((c.lp || 16000) * Math.pow(2, tone < 0 ? tone * 3 : 0), 0.65, sr);
    }
    this.hpOn = !!c.hp;
    if (this.hpOn) {
      this.outHp.reset();
      this.outHp.set(c.hp, 0.7, sr);
    }
    this.bits = c.bits ? Math.pow(2, c.bits - 1) : 0;
    this.hold = c.rate ? Math.max(1, sr / c.rate) : 0;
    this.hc = 0;
    this.hv = 0;
  }
  choke(sec) {
    this.fadeMul = Math.exp(-1 / ((sec / 4) * this.sr));
  }
  process(L, R, from, to, tmp) {
    const n = to - from;
    tmp.fill(0, 0, n);
    let alive = false;
    if (this.body) {
      let { ph, pa, pb, be, t } = this;
      for (let i = 0; i < n; i++) {
        pa *= this.pm;
        pb *= this.pm2;
        ph += this.f * (1 + pa + pb);
        if (t > this.bh) be *= this.bd;
        const a = t < this.ba ? t / this.ba : 1;
        let s = Math.sin(ph);
        if (this.bw > 1) s = softclip(s * this.bw * (0.4 + 0.6 * be)) * this.bn;
        tmp[i] += s * be * a * this.bg;
        t++;
      }
      this.ph = ph % TAU;
      this.pa = pa;
      this.pb = pb;
      this.be = be;
      if (be > 0.0004) alive = true;
    }
    for (let k = 0; k < this.nm; k++) {
      let a = this.r1[k];
      let b = this.r2[k];
      const c1 = this.rb[k];
      const c2 = this.rc[k];
      for (let i = 0; i < n; i++) {
        tmp[i] += a;
        const y = c1 * a + c2 * b;
        b = a;
        a = y;
      }
      this.r1[k] = a;
      this.r2[k] = b;
    }
    if (this.nm) {
      for (let i = 0; i < n; i++) this.me *= this.mt;
      if (this.me > 0.0005) alive = true;
    }
    for (let k = 0; k < this.nn; k++) if (this.noises[k].add(tmp, n, this.rng)) alive = true;
    if (this.metal) {
      const { mp, mi, xr } = this;
      let xe = this.xe;
      let t = this.t;
      for (let i = 0; i < n; i++) {
        let s = 0;
        let q0 = 0;
        let q1 = 0;
        let q2 = 0;
        let q3 = 0;
        for (let j = 0; j < 6; j++) {
          let p = mp[j] + mi[j];
          if (p >= 1) p -= 1;
          mp[j] = p;
          const v = p < 0.5 ? 1 : -1;
          s += v;
          if (j === 0) q0 = v;
          else if (j === 1) q1 = v;
          else if (j === 4) q2 = v;
          else if (j === 5) q3 = v;
        }
        let x = (s + (q0 * q3 + q1 * q2) * 1.5 * xr) * 0.2 + this.rng.bi() * 0.25 * xr;
        if (this.mbpOn) {
          this.mbp.tick(x);
          x = this.mbp.bp * this.mbp.k * 1.4;
        }
        this.mhp.tick(x);
        this.mhp2.tick(this.mhp.hp);
        if (t > this.xh) xe *= this.xd;
        tmp[i] += this.mhp2.hp * xe * this.xg;
        t++;
      }
      this.xe = xe;
      if (xe > 0.0004) alive = true;
    }
    if (this.click) {
      for (let i = 0; i < n; i++) {
        this.ce *= this.cd;
        this.cp += this.ci;
        tmp[i] += (Math.sin(this.cp) * 0.7 + this.rng.bi() * 0.5) * this.ce * this.cg;
      }
      if (this.ce > 0.001) alive = true;
      else this.click = false;
    }
    const { amp, gl, gr } = this;
    const dg = this.drv > 0 ? 1 + this.drv * 5 : 0;
    const dn = dg ? 1 / softclip(dg) : 1;
    for (let i = 0; i < n; i++) {
      let x = tmp[i];
      if (dg) x = softclip(x * dg) * dn;
      if (this.hold) {
        this.hc -= 1;
        if (this.hc <= 0) {
          this.hc += this.hold;
          this.hv = this.bits ? Math.round(x * this.bits) / this.bits : x;
        }
        x = this.hv;
      } else if (this.bits) x = Math.round(x * this.bits) / this.bits;
      if (this.lpOn) x = this.outLp.tick(x);
      if (this.hpOn) {
        this.outHp.tick(x);
        x = this.outHp.hp;
      }
      this.fade *= this.fadeMul;
      x *= amp * this.fade;
      L[from + i] += x * gl;
      R[from + i] += x * gr;
    }
    this.t += n;
    if (!alive || this.fade < 0.001) this.on = false;
  }
}

/** Four-line reverb used for the kit's Room knob. */
class Room {
  constructor(sr) {
    this.d = [1117, 1361, 1559, 1801].map((x) => new DelayLine((x * sr) / 48000 + 8));
    this.len = [1117, 1361, 1559, 1801].map((x) => ((x * sr) / 48000) | 0);
    this.lp = [0, 0, 0, 0];
    this.g = this.len.map((l) => Math.pow(10, (-3 * l) / (0.42 * sr)));
    this.hp = new OnePole();
    this.hp.set(180, sr);
    this.idle = 1e9;
  }
  process(srcL, srcR, L, R, from, to, amt) {
    const { d, len, lp, g } = this;
    for (let i = from; i < to; i++) {
      const x = this.hp.hp((srcL[i] + srcR[i]) * 0.5);
      let a = d[0].at(len[0] - 1);
      let b = d[1].at(len[1] - 1);
      let c = d[2].at(len[2] - 1);
      let e = d[3].at(len[3] - 1);
      a = lp[0] += 0.42 * (a * g[0] - lp[0]);
      b = lp[1] += 0.42 * (b * g[1] - lp[1]);
      c = lp[2] += 0.42 * (c * g[2] - lp[2]);
      e = lp[3] += 0.42 * (e * g[3] - lp[3]);
      const h = (a + b + c + e) * 0.5;
      d[0].write(x + a - h);
      d[1].write(x + b - h);
      d[2].write(-x + c - h);
      d[3].write(x + e - h);
      L[i] += (a - c + e * 0.4) * amt;
      R[i] += (b - e + c * 0.4) * amt;
    }
  }
}

export function resolveKit(inst) {
  const id = KITS[inst?.kit] ? inst.kit : 'dusty';
  const kit = KITS[id];
  const trim = TRIMS.kits[id] || {};
  const over = inst?.pads || {};
  const pads = kit.pads.map((q) => {
    const p = { ...q, g: q.g + (trim[q.k] || 0) };
    const o = over[p.k];
    return o ? { ...p, ...o, g: p.g, pan0: p.pan, pan: o.pan || 0, v: o.v ? { ...p.v, ...o.v } : p.v } : { ...p, pan0: p.pan, pan: 0 };
  });
  for (const k of Object.keys(over)) {
    if (!pads.some((p) => p.k === k) && over[k].v && over[k].n) pads.push({ name: k, g: 0, ...over[k], k });
  }
  return { ...kit, pads };
}

export class Drums {
  constructor(sr) {
    this.sr = sr;
    this.voices = Array.from({ length: 28 }, () => new Voice(sr));
    this.tmp = new Float32Array(N);
    this.dl = new Float32Array(N);
    this.dr = new Float32Array(N);
    this.room = new Room(sr);
    this.roomTail = 0;
    this.count = 0;
    this.map = new Map();
    this.p = {};
  }
  setDevice(inst, p) {
    this.p = p;
    const key = inst.kit + JSON.stringify(inst.pads || 0);
    if (key !== this.key) {
      this.key = key;
      this.map.clear();
      for (const pad of resolveKit(inst).pads) this.map.set(pad.n, pad);
    }
  }
  setParam(id, v) {
    this.p[id] = v;
  }
  reseed() {
    this.count = 0;
  }
  noteOn(note, vel) {
    const pad = this.map.get(note);
    if (!pad) return;
    let same = 0;
    for (const v of this.voices) {
      if (!v.on) continue;
      if (pad.ck && v.pad.ck === pad.ck) v.choke(0.012);
      else if (v.note === note) {
        same++;
        if (pad.mono || same > 2) v.choke(0.01);
      }
    }
    let slot = this.voices.find((v) => !v.on);
    if (!slot) slot = this.voices.reduce((a, b) => (a.t > b.t ? a : b));
    slot.start(pad, vel / 127, ++this.count * 7919 + note, this.p.human ?? 0.15, this.p);
  }
  noteOff() {}
  allOff() {}
  kill() {
    for (const v of this.voices) v.on = false;
  }
  get active() {
    return this.roomTail > 0 || this.voices.some((v) => v.on);
  }
  process(L, R, from, to) {
    const { dl, dr, p } = this;
    dl.fill(0, from, to);
    dr.fill(0, from, to);
    let any = false;
    for (const v of this.voices) {
      if (v.on) {
        v.process(dl, dr, from, to, this.tmp);
        any = true;
      }
    }
    if (p.room > 0) {
      if (any) this.roomTail = this.sr * 0.7;
      if (this.roomTail > 0) {
        this.room.process(dl, dr, dl, dr, from, to, p.room * 0.75);
        this.roomTail -= to - from;
      }
    } else this.roomTail = 0;
    const g = dbToGain(p.level) * 0.62;
    const dg = p.drive > 0 ? 1 + p.drive * p.drive * 9 : 0;
    const dn = dg ? (1 / Math.pow(dg, 0.62)) * g : g;
    for (let i = from; i < to; i++) {
      if (dg) {
        L[i] += softclip(dl[i] * dg) * dn;
        R[i] += softclip(dr[i] * dg) * dn;
      } else {
        L[i] += dl[i] * g;
        R[i] += dr[i] * g;
      }
    }
  }
}
