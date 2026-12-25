// Sampler, and the player for audio regions on the timeline.
import { SVF, clamp, semis, t60Mul } from './dsp.js';
import { PolyBase, velGain } from './voices.js';

/** Cubic read from a Float32Array. */
export function cubic(a, x, n) {
  const i = Math.floor(x);
  const f = x - i;
  const y1 = i >= 0 && i < n ? a[i] : 0;
  const y2 = i + 1 >= 0 && i + 1 < n ? a[i + 1] : 0;
  if (f === 0) return y1;
  const y0 = i - 1 >= 0 && i - 1 < n ? a[i - 1] : 0;
  const y3 = i + 2 >= 0 && i + 2 < n ? a[i + 2] : 0;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * f + c2) * f + c1) * f + y1;
}

class SampleVoice {
  constructor(sr) {
    this.sr = sr;
    this.fl = new SVF();
    this.fr = new SVF();
  }
  start(note, v, p, rng, own) {
    const s = own.sample;
    this.s = s;
    if (!s) {
      this.pos = 1;
      this.b = 0;
      return;
    }
    this.a = Math.floor(s.n * Math.min(p.start, p.end));
    this.b = Math.max(this.a + 1, Math.floor(s.n * Math.max(p.start, p.end)));
    this.inc = (s.sr / this.sr) * semis(note - p.root) * (p.rev ? -1 : 1);
    this.pos = p.rev ? this.b - 1 : this.a;
    this.g = velGain(v, p.vel);
    this.e = 0;
    this.ei = 1 / Math.max(1, p.a * this.sr);
    this.rel = 1;
    this.rm = 1;
    this.fl.reset();
    this.fr.reset();
    this.fl.set(p.cut, 0.7, this.sr);
    this.fr.set(p.cut, 0.7, this.sr);
  }
  release(p) {
    if (p.gate || p.loop) this.rm = t60Mul(p.rel * 1.5, this.sr);
  }
  render(L, R, from, to, p, own) {
    const s = this.s;
    if (!s || this.b <= 0) {
      this.on = false;
      return;
    }
    const g = this.g * own.gain;
    const filt = p.cut < 19500;
    const edge = 0.003 * this.sr * Math.abs(this.inc);
    for (let i = from; i < to; i++) {
      let left = this.inc > 0 ? this.b - this.pos : this.pos - this.a;
      if (left <= 0) {
        if (!p.loop) {
          this.on = false;
          return;
        }
        this.pos = this.inc > 0 ? this.a : this.b - 1;
        left = this.b - this.a;
      }
      this.e = Math.min(1, this.e + this.ei);
      this.rel *= this.rm;
      let a = this.e * this.rel * g;
      if (!p.loop && left < edge) a *= left / edge;
      let x = cubic(s.l, this.pos, s.n);
      let y = s.r === s.l ? x : cubic(s.r, this.pos, s.n);
      if (filt) {
        x = this.fl.tick(x);
        y = this.fr.tick(y);
      }
      L[i] += x * a;
      R[i] += y * a;
      this.pos += this.inc;
    }
    if (this.rel < 0.0004) this.on = false;
  }
}

export class Sampler extends PolyBase {
  constructor(sr, ctx) {
    super(sr, ctx, 16, () => new SampleVoice(sr));
    this.sample = null;
  }
  changed(inst) {
    if (inst) this.asset = inst.asset;
    this.sample = this.ctx.assets.get(this.asset) || null;
  }
}

/** Plays one audio region. Times are in samples of the output rate. */
export class ClipVoice {
  start(clip, sample, offsetSec, sr) {
    this.on = true;
    this.id = clip.id;
    this.s = sample;
    this.rate = (sample.sr / sr) * semis(clip.pitch || 0);
    this.g = clip.g;
    const len = clip.sec; // audible length in seconds
    this.len = len * sr;
    this.t = offsetSec * sr;
    this.fi = Math.max(0.0015, clip.fadeIn || 0) * sr;
    this.fo = Math.max(0.003, clip.fadeOut || 0) * sr;
    this.rev = !!clip.reverse;
    this.base = (clip.offset || 0) * sample.sr;
    this.dec = 1;
  }
  stop() {
    this.dec = 0.99;
  }
  render(L, R, from, to) {
    const { s, rate, g } = this;
    let amp = this.k ?? 1;
    for (let i = from; i < to; i++) {
      if (this.t >= this.len) {
        this.on = false;
        this.k = 1;
        return;
      }
      const src = this.rev ? s.n - 1 - this.base - this.t * rate : this.base + this.t * rate;
      if (src < -2 || src > s.n + 2) {
        if (!this.rev && src > s.n) {
          this.on = false;
          this.k = 1;
          return;
        }
      }
      let a = g * amp;
      if (this.t < this.fi) a *= this.t / this.fi;
      const left = this.len - this.t;
      if (left < this.fo) a *= left / this.fo;
      amp *= this.dec;
      L[i] += cubic(s.l, src, s.n) * a;
      R[i] += (s.r === s.l ? cubic(s.l, src, s.n) : cubic(s.r, src, s.n)) * a;
      this.t++;
    }
    this.k = amp;
    if (amp < 0.001) {
      this.on = false;
      this.k = 1;
    }
  }
}

export const clipGain = clamp;
