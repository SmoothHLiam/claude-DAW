// FX Designer: a sound effect is a stack of layers, each with drawn curves.
//
// Layer fields (all optional except src):
//   src    sine tri saw square fm | noise pink brown crackle | metal hit pluck voice
//   at     start time, seconds
//   amp    [[sec, 0..1], ...]  perceived loudness; the last time is the layer's length
//   gain   dB
//   freq   Hz or [[sec, Hz], ...]     (crackle: clicks per second)
//   pan    -1..1 or [[sec, pan], ...]
//   filter {type: lp|lp24|hp|hp24|bp, freq: Hz or curve, q}
//   fm     {ratio, amt: number or curve}       vib {rate, depth, shape}   depth in semitones
//   trem   {rate, depth, shape}                drive 0..1        crush {bits, rate}
//   uni    1..5 voices, det cents              arp {steps: [semitones], rate}
//   rep    {n, every, gain, pitch, jitter, scatter}   repeats; gain dB and pitch st per repeat,
//                                              jitter 0..1 of timing, scatter random st
//   mat    material for src "hit" (see modal.js), decay multiplier
//   vowel  0..4 (a e i o u) or curve for src "voice"
import { TAU, SVF, Rng, DelayLine, softclip, clamp, blep, lfoShape, semis, t60Mul, dbToGain } from './dsp.js';
import { Bank, MATERIALS } from './modal.js';
import { VowelFilter } from './poly.js';

const CH = 16;
const METAL = [1, 1.4826, 1.8002, 2.5459, 2.6303, 3.8967];
const buf = new Float64Array(CH);
const hl = new Float64Array(CH);
const hr = new Float64Array(CH);

const isCurve = (x) => Array.isArray(x);
/** Compile a number or [[t,v]...] into sorted arrays. */
function comp(x, def, log) {
  const pts = isCurve(x) ? x.filter((q) => Array.isArray(q) && q.length >= 2 && Number.isFinite(+q[0]) && Number.isFinite(+q[1])) : [[0, Number.isFinite(+x) && x !== null && x !== undefined ? +x : def]];
  if (!pts.length) pts.push([0, def]);
  const s = pts.map((q) => [+q[0], +q[1]]).sort((a, b) => a[0] - b[0]);
  return { t: s.map((q) => q[0]), v: s.map((q) => (log ? Math.log(Math.max(0.5, q[1])) : q[1])), n: s.length, log };
}
function at(c, time) {
  const { t, v, n } = c;
  if (n === 1 || time <= t[0]) return c.log ? Math.exp(v[0]) : v[0];
  let i = 1;
  while (i < n && time > t[i]) i++;
  if (i === n) return c.log ? Math.exp(v[n - 1]) : v[n - 1];
  const y = v[i - 1] + ((v[i] - v[i - 1]) * (time - t[i - 1])) / (t[i] - t[i - 1] || 1e-9);
  return c.log ? Math.exp(y) : y;
}

const DEF_FREQ = { noise: 1000, pink: 1000, brown: 1000, crackle: 40, metal: 220, voice: 130 };

export function compileLayer(l) {
  const amp = comp(l.amp ?? [[0, 1], [0.3, 0]], 1, false);
  if (amp.n === 1) {
    amp.t.push(0.3);
    amp.v.push(0);
    amp.n = 2;
  }
  const f = l.filter;
  const r = l.rep;
  return {
    src: l.src || 'sine',
    at: Math.max(0, +l.at || 0),
    amp,
    len: Math.min(60, amp.t[amp.n - 1]),
    gain: dbToGain(clamp(+l.gain || 0, -60, 18)),
    freq: comp(l.freq, DEF_FREQ[l.src] || 440, true),
    pan: comp(l.pan ?? 0, 0, false),
    filter: f ? { type: f.type || 'lp', freq: comp(f.freq, 2000, true), q: clamp(+f.q || 0.8, 0.3, 30) } : null,
    fm: l.fm || l.src === 'fm' ? { ratio: +(l.fm?.ratio ?? 1.41), amt: comp(l.fm?.amt ?? 3, 3, false) } : null,
    vib: l.vib ? { rate: +l.vib.rate || 6, depth: +(l.vib.depth ?? 0.5), shape: l.vib.shape || 'sine' } : null,
    trem: l.trem ? { rate: +l.trem.rate || 8, depth: clamp(+(l.trem.depth ?? 0.5), 0, 1), shape: l.trem.shape || 'sine' } : null,
    drive: clamp(+l.drive || 0, 0, 1),
    crush: l.crush ? { bits: clamp(+l.crush.bits || 8, 1, 16), rate: clamp(+l.crush.rate || 12000, 100, 96000) } : null,
    uni: clamp(Math.round(+l.uni || 1), 1, 5),
    det: +(l.det ?? 15),
    arp: l.arp?.steps?.length ? { steps: l.arp.steps.map(Number), rate: +l.arp.rate || 12 } : null,
    rep: r ? { n: clamp(Math.round(+r.n || 1), 1, 200), every: Math.max(0.002, +r.every || 0.1), gain: +r.gain || 0, pitch: +r.pitch || 0, jitter: clamp(+r.jitter || 0, 0, 1), scatter: Math.max(0, +r.scatter || 0) } : null,
    mat: MATERIALS[l.mat] ? l.mat : 'metal',
    decay: clamp(+l.decay || 1, 0.02, 10),
    vowel: comp(l.vowel ?? 0, 0, false),
  };
}

/** Seconds from trigger to silence, ignoring reverb. */
export function sfxLength(layers) {
  let end = 0;
  for (const l of layers || []) {
    const c = compileLayer(l);
    const reps = c.rep ? (c.rep.n - 1) * c.rep.every : 0;
    end = Math.max(end, c.at + c.len + reps);
  }
  return end;
}

class Grain {
  constructor(sr) {
    this.sr = sr;
    this.on = false;
    this.rng = new Rng(1);
    this.ph = new Float64Array(6);
    this.f1 = new SVF();
    this.f2 = new SVF();
  }
  start(c, o) {
    this.c = c;
    this.o = o;
    this.on = true;
    this.t = 0;
    this.rng.seed(o.seed);
    for (let i = 0; i < 6; i++) this.ph[i] = i && c.uni > 1 ? this.rng.next() : c.src === 'metal' ? this.rng.next() : 0;
    this.mp = 0;
    this.z = 0;
    this.z2 = 0;
    this.imp = 0;
    this.hc = 0;
    this.hv = 0;
    this.f1.reset();
    this.f2.reset();
    if (c.src === 'hit') {
      this.bank ||= new Bank();
      const mat = MATERIALS[c.mat];
      const f0 = at(c.freq, 0) * o.pitch;
      this.bank.clear();
      for (const [r, g, d] of mat.m) {
        const f = f0 * r * (1 + this.rng.bi() * 0.004);
        this.bank.add(f, g * 0.42 * Math.exp(-f / 14000), clamp(mat.T * c.decay * d * Math.pow(262 / f0, 0.35), 0.01, 30), this.rng.bi() * 0.3, this.sr);
      }
    }
    if (c.src === 'pluck') {
      this.dl ||= new DelayLine(this.sr / 25);
      this.dl.clear();
      const n = Math.max(3, Math.round(this.sr / (at(c.freq, 0) * o.pitch)));
      let z = 0;
      for (let i = 0; i < n; i++) this.dl.write((z += 0.6 * (this.rng.bi() - z)) * 1.4);
    }
    if (c.src === 'voice') {
      this.vow ||= new VowelFilter();
      this.vow.reset();
    }
  }
  render(L, R, from, to, fade) {
    const { c, o, sr, rng, ph } = this;
    const dt = o.time;
    for (let i0 = from; i0 < to; i0 += CH) {
      const n = Math.min(CH, to - i0);
      const t = this.t * dt;
      const t1 = (this.t + n / sr) * dt;
      this.t += n / sr;
      if (t >= c.len) {
        this.on = false;
        return;
      }
      let a0 = clamp(at(c.amp, t), 0, 1.5);
      let a1 = t1 >= c.len ? 0 : clamp(at(c.amp, t1), 0, 1.5);
      a0 = a0 * a0 * o.gain * fade;
      a1 = a1 * a1 * o.gain * fade;
      let f = at(c.freq, t) * o.pitch;
      if (c.arp) f *= semis(c.arp.steps[Math.min(c.arp.steps.length - 1, Math.floor(t * c.arp.rate)) % c.arp.steps.length]);
      if (c.vib) f *= semis(c.vib.depth * lfoShape(c.vib.shape, (this.t * c.vib.rate) % 1, rng.bi()));
      f = clamp(f, 1, sr * 0.45);
      const d = f / sr;
      switch (c.src) {
        case 'noise':
          for (let i = 0; i < n; i++) buf[i] = rng.bi() * 0.6;
          break;
        case 'pink':
          for (let i = 0; i < n; i++) {
            const w = rng.bi();
            this.z = 0.985 * this.z + w * 0.1;
            this.z2 = 0.82 * this.z2 + w * 0.2;
            buf[i] = (this.z + this.z2 + w * 0.12) * 0.9;
          }
          break;
        case 'brown':
          for (let i = 0; i < n; i++) {
            this.z = this.z * 0.9965 + rng.bi() * 0.055;
            buf[i] = this.z * 1.5;
          }
          break;
        case 'crackle': {
          const p = f / sr;
          for (let i = 0; i < n; i++) {
            if (rng.next() < p) this.imp = (0.25 + 0.75 * rng.next()) * (rng.next() < 0.5 ? -1 : 1) * 1.6;
            this.imp *= 0.94;
            buf[i] = this.imp * (0.6 + 0.4 * rng.bi());
          }
          break;
        }
        case 'metal':
          for (let i = 0; i < n; i++) {
            let s = 0;
            for (let k = 0; k < 6; k++) {
              ph[k] += d * METAL[k];
              if (ph[k] >= 1) ph[k] -= Math.floor(ph[k]);
              s += ph[k] < 0.5 ? 1 : -1;
            }
            buf[i] = s * 0.14;
          }
          break;
        case 'hit':
          for (let i = 0; i < n; i++) hl[i] = hr[i] = 0;
          this.bank.render(hl, hr, n);
          for (let i = 0; i < n; i++) buf[i] = (hl[i] + hr[i]) * 0.7;
          break;
        case 'pluck': {
          const len = Math.max(3, sr / f - 0.5);
          const rho = t60Mul(1.2 * c.decay, sr);
          const g = Math.pow(rho, len);
          for (let i = 0; i < n; i++) {
            const x = this.dl.read3(len - 1);
            const y = (x + this.z) * 0.5 * g;
            this.z = x;
            this.dl.write(y);
            buf[i] = y;
          }
          break;
        }
        case 'voice': {
          this.vow.set(clamp(at(c.vowel, t), 0, 4) / 4, 0.35, sr);
          for (let i = 0; i < n; i++) {
            ph[0] += d;
            if (ph[0] >= 1) ph[0] -= 1;
            const s = 2 * ph[0] - 1 - blep(ph[0], d);
            buf[i] = this.vow.tick(s * 0.55 + rng.bi() * 0.06) * 0.8;
          }
          break;
        }
        default: {
          const uni = c.uni;
          const ug = 0.5 / Math.pow(uni, 0.6);
          const amt = c.fm ? at(c.fm.amt, t) / TAU : 0;
          const mi = c.fm ? d * c.fm.ratio : 0;
          for (let i = 0; i < n; i++) buf[i] = 0;
          const mp0 = this.mp;
          for (let u = 0; u < uni; u++) {
            const du = uni === 1 ? d : d * semis(((2 * u) / (uni - 1) - 1) * (c.det / 100));
            let p = ph[u];
            let m = mp0;
            for (let i = 0; i < n; i++) {
              p += du;
              if (p >= 1) p -= 1;
              let q = p;
              if (c.fm) {
                m += mi;
                q += Math.sin(TAU * m) * amt;
                q -= Math.floor(q);
              }
              let s;
              if (c.src === 'saw') s = 2 * q - 1 - blep(q, du);
              else if (c.src === 'square') {
                const q2 = q >= 0.5 ? q - 0.5 : q + 0.5;
                s = (q < 0.5 ? 1 : -1) + blep(q, du) - blep(q2, du);
                s *= 0.8;
              } else if (c.src === 'tri') s = 4 * Math.abs(q - 0.5) - 1;
              else s = Math.sin(TAU * q) * 1.2;
              buf[i] += s * ug;
            }
            ph[u] = p;
            if (u === uni - 1) this.mp = m % 4096;
          }
        }
      }
      if (c.filter) {
        const fq = clamp(at(c.filter.freq, t) * o.bright, 15, 20000);
        const ty = c.filter.type;
        this.f1.set(fq, ty === 'lp24' || ty === 'hp24' ? 0.6 : c.filter.q, sr);
        if (ty === 'lp') for (let i = 0; i < n; i++) buf[i] = this.f1.tick(buf[i]);
        else if (ty === 'bp') {
          const k = this.f1.k * (1 + Math.min(3, c.filter.q) * 0.35);
          for (let i = 0; i < n; i++) {
            this.f1.tick(buf[i]);
            buf[i] = this.f1.bp * k;
          }
        } else if (ty === 'hp') {
          for (let i = 0; i < n; i++) {
            this.f1.tick(buf[i]);
            buf[i] = this.f1.hp;
          }
        } else {
          this.f2.set(fq, c.filter.q, sr);
          const hp = ty === 'hp24';
          for (let i = 0; i < n; i++) {
            this.f1.tick(buf[i]);
            this.f2.tick(hp ? this.f1.hp : this.f1.lp);
            buf[i] = hp ? this.f2.hp : this.f2.lp;
          }
        }
      }
      if (c.drive > 0) {
        const k = 1 + c.drive * c.drive * 30;
        const g = 1 / Math.pow(k, 0.55);
        for (let i = 0; i < n; i++) buf[i] = softclip(buf[i] * k) * g;
      }
      if (c.crush) {
        const q = Math.pow(2, c.crush.bits - 1);
        const h = sr / c.crush.rate;
        for (let i = 0; i < n; i++) {
          this.hc -= 1;
          if (this.hc <= 0) {
            this.hc += h;
            this.hv = Math.round(buf[i] * q) / q;
          }
          buf[i] = this.hv;
        }
      }
      let g = 1;
      if (c.trem) g = 1 - c.trem.depth * (0.5 - 0.5 * lfoShape(c.trem.shape, (this.t * c.trem.rate) % 1, rng.bi()));
      if (c.trem && this.tg === undefined) this.tg = g;
      const g0 = c.trem ? this.tg : 1;
      this.tg = g;
      const pan = clamp(at(c.pan, t) + o.pan, -1, 1);
      const pl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
      const pr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
      const s0 = a0 * g0;
      const s1 = (a1 * g - s0) / n;
      for (let i = 0; i < n; i++) {
        const x = buf[i] * (s0 + s1 * i);
        L[i0 + i] += x * pl;
        R[i0 + i] += x * pr;
      }
    }
  }
}

export class Sfx {
  constructor(sr) {
    this.sr = sr;
    this.p = {};
    this.layers = [];
    this.grains = Array.from({ length: 40 }, () => new Grain(sr));
    this.queue = []; // {at, layer, o, shot}
    this.shots = [];
    this.now = 0;
    this.alive = 0;
    this.count = 0;
    this.rng = new Rng(3);
    this.sl = new Float32Array(128);
    this.sr2 = new Float32Array(128);
  }
  setDevice(inst, p) {
    this.p = p;
    if (inst.layers !== this.src) {
      this.src = inst.layers;
      this.layers = (inst.layers || []).slice(0, 24).filter((l) => l && !l.off).map(compileLayer);
    }
  }
  setParam(id, v) {
    this.p[id] = v;
  }
  reseed() {
    this.count = 0;
  }
  noteOn(note, vel) {
    const p = this.p;
    const k = ++this.count;
    const rng = this.rng;
    rng.seed(p.vary > 0 ? k * 131 + 7 : 7);
    const va = p.vary;
    const shot = { note, fade: 1, mul: 1 };
    this.shots = this.shots.filter((s) => !s.dead).slice(-12);
    this.shots.push(shot);
    const pitch = semis((p.pitch || 0) + (p.track ? note - 60 : 0) + rng.bi() * va * 3);
    const gain = Math.pow(vel / 127, 1.2) * 1.1 * dbToGain(rng.bi() * va * 3) * 0.5;
    const slow = p.speed * (1 + rng.bi() * va * 0.15);
    const bright = semis(rng.bi() * va * 5);
    this.layers.forEach((c, li) => {
      const reps = c.rep ? c.rep.n : 1;
      for (let r = 0; r < reps; r++) {
        const R = c.rep;
        let when = c.at + (R ? r * R.every : 0);
        if (R && R.jitter && r) when += rng.bi() * R.jitter * R.every;
        const st = R ? r * R.pitch + rng.bi() * R.scatter : 0;
        this.queue.push({
          at: this.now + Math.max(0, when) * slow * this.sr,
          c,
          shot,
          o: { seed: (va > 0 ? k * 977 : 0) + li * 53 + r * 17 + 11, pitch: pitch * semis(st), gain: gain * c.gain * (R ? dbToGain(R.gain * r + rng.bi() * R.jitter * 2) : 1), time: 1 / slow, bright, pan: R && R.scatter ? rng.bi() * 0.35 : 0 },
        });
      }
    });
    this.queue.sort((a, b) => a.at - b.at);
  }
  noteOff(note) {
    if (!this.p.gate) return;
    for (const s of this.shots) if (s.note === note && s.mul === 1) s.mul = t60Mul(0.35, this.sr);
  }
  allOff() {
    if (this.p.gate) for (const s of this.shots) if (s.mul === 1) s.mul = t60Mul(0.35, this.sr);
  }
  kill() {
    this.queue = [];
    this.shots = [];
    this.alive = 0;
    for (const g of this.grains) g.on = false;
  }
  get active() {
    return this.queue.length > 0 || this.alive > 0;
  }
  process(L, R, from, to) {
    const { sl, sr2, queue } = this;
    sl.fill(0, from, to);
    sr2.fill(0, from, to);
    const end = this.now + (to - from);
    let alive = 0;
    for (const g of this.grains) {
      if (g.on) {
        g.render(sl, sr2, from, to, g.shot.fade);
        if (g.on) alive++;
      }
    }
    while (queue.length && queue[0].at < end) {
      const q = queue.shift();
      let g = this.grains.find((x) => !x.on);
      if (!g) g = this.grains.reduce((a, b) => (a.t > b.t ? a : b));
      g.start(q.c, q.o);
      g.shot = q.shot;
      const i = Math.max(from, from + Math.floor(q.at - this.now));
      if (i < to) g.render(sl, sr2, i, to, q.shot.fade);
      alive++;
    }
    this.alive = alive;
    this.now = end;
    for (const s of this.shots) {
      if (s.mul !== 1) {
        s.fade *= Math.pow(s.mul, to - from);
        if (s.fade < 0.0005) {
          s.dead = true;
          for (const g of this.grains) if (g.on && g.shot === s) g.on = false;
          this.queue = this.queue.filter((q) => q.shot !== s);
        }
      }
    }
    const g = dbToGain(this.p.level || 0);
    const d = this.p.drive > 0 ? 1 + this.p.drive * this.p.drive * 20 : 0;
    const dn = d ? g / Math.pow(d, 0.55) : g;
    for (let i = from; i < to; i++) {
      L[i] += d ? softclip(sl[i] * d) * dn : sl[i] * g;
      R[i] += d ? softclip(sr2[i] * d) * dn : sr2[i] * g;
    }
  }
}
