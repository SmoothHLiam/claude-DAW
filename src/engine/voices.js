// Shared voice allocation for the pitched instruments.
import { Rng, dbToGain } from './dsp.js';

export class PolyBase {
  constructor(sr, ctx, count, make) {
    this.sr = sr;
    this.ctx = ctx;
    this.p = {};
    this.rng = new Rng(77);
    this.clock = 0;
    this.voices = Array.from({ length: count }, (_, i) => make(i));
    for (const v of this.voices) {
      v.on = false;
      v.held = false;
      v.age = 0;
      v.note = -1;
    }
    this.gain = 1;
  }
  setDevice(inst, p) {
    this.p = p;
    this.gain = dbToGain(p.level || 0);
    this.changed?.(inst);
  }
  setParam(id, v) {
    this.p[id] = v;
    if (id === 'level') this.gain = dbToGain(v);
    else this.changed?.();
  }
  reseed() {
    this.rng.seed(77);
  }
  alloc(note) {
    let best = null;
    let score = -1;
    for (const v of this.voices) {
      if (!v.on) return v;
      // prefer released, then oldest
      const s = (v.held ? 0 : 1e9) + (this.clock - v.age) + (v.note === note ? 5e8 : 0);
      if (s > score) {
        score = s;
        best = v;
      }
    }
    return best;
  }
  noteOn(note, vel) {
    const v = this.alloc(note);
    v.start(note, vel / 127, this.p, this.rng, this);
    v.note = note;
    v.on = true;
    v.held = true;
    v.age = ++this.clock;
  }
  noteOff(note) {
    for (const v of this.voices) {
      if (v.on && v.held && v.note === note) {
        v.held = false;
        v.release(this.p);
      }
    }
  }
  allOff() {
    for (const v of this.voices) {
      if (v.on && v.held) {
        v.held = false;
        v.release(this.p);
      }
    }
  }
  kill() {
    for (const v of this.voices) {
      v.on = false;
      v.held = false;
    }
  }
  get active() {
    for (const v of this.voices) if (v.on) return true;
    return false;
  }
  process(L, R, from, to) {
    this.pre?.(to - from);
    for (const v of this.voices) if (v.on) v.render(L, R, from, to, this.p, this);
  }
}

/** Loudness from velocity, with adjustable sensitivity. */
export const velGain = (v, sens) => 1 - sens + sens * Math.pow(v, 1.4) * 1.35;
