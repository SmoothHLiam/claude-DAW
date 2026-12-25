// The mixer and transport. Give it a project, ask it for blocks of samples.
import { BLOCK, TAU, clamp, dbToGain, gainToDb, Smooth, semis } from './dsp.js';
import { defaults } from '../core/devices.js';
import { compileNotes, autoAt } from '../core/timing.js';
import { createEffect } from './effects.js';
import { Drums } from './drums.js';
import { Poly } from './poly.js';
import { EPiano, Organ, FM } from './keys.js';
import { Piano, Mallet } from './modal.js';
import { Pluck } from './pluck.js';
import { Sfx } from './sfx.js';
import { Sampler, ClipVoice } from './sampler.js';

const INST = { drums: Drums, poly: Poly, epiano: EPiano, organ: Organ, fm: FM, piano: Piano, mallet: Mallet, pluck: Pluck, sfx: Sfx, sampler: Sampler };

export function createInstrument(type, sr, ctx) {
  const C = INST[type];
  return C ? new C(sr, ctx) : null;
}

const SILENT = 1e-5;

class Channel {
  constructor(engine, id) {
    this.e = engine;
    this.id = id;
    this.L = new Float32Array(BLOCK);
    this.R = new Float32Array(BLOCK);
    this.inst = null;
    this.instType = null;
    this.fx = [];
    this.gl = new Smooth(0);
    this.gr = new Smooth(0);
    this.sends = [];
    this.active = []; // sounding notes: {p, e}
    this.live = []; // queued live events: [on, pitch, vel]
    this.seq = null;
    this.cur = 0;
    this.clips = [];
    this.voices = Array.from({ length: 6 }, () => new ClipVoice());
    this.quiet = 1e9;
    this.pkL = 0;
    this.pkR = 0;
    this.gate = 1;
    this.first = true;
    this.sustain = false;
    this.owed = new Set();
  }

  sync(t) {
    const { sr, ctx } = this.e;
    const old = this.t;
    this.t = t;
    // instrument
    if (t.inst) {
      if (this.instType !== t.inst.type) {
        this.inst = createInstrument(t.inst.type, sr, ctx);
        this.instType = t.inst.type;
        this.active = [];
        this.ip = null;
      }
      if (this.inst && (!old || old.inst !== t.inst || !this.ip)) {
        this.ip = { ...defaults(t.inst.type), ...t.inst.params };
        this.inst.setDevice(t.inst, this.ip);
      }
    } else {
      this.inst = null;
      this.instType = null;
    }
    // effects, matched by id so tails survive reordering
    const prev = new Map(this.fx.map((f) => [f.id, f]));
    this.fx = (t.fx || []).map((f) => {
      let x = prev.get(f.id);
      if (!x || x.type !== f.type) x = { id: f.id, type: f.type, dsp: createEffect(f.type, sr, ctx), src: null };
      if (x.src !== f.params) {
        x.src = f.params;
        x.p = { ...defaults(f.type), ...f.params };
        x.dsp?.set(x.p);
      }
      x.on = f.on !== false && !!x.dsp;
      return x;
    });
    // sends keep their smoothed gain
    const ps = new Map(this.sends.map((s) => [s.id, s]));
    this.sends = (t.sends || []).map((s) => ({ g: ps.get(s.id)?.g || new Smooth(0), id: s.id, bus: s.bus, db: s.db, pre: !!s.pre, on: s.on !== false }));
    // automation lanes
    this.auto = Object.entries(t.auto || {}).filter(([, a]) => a.on !== false && a.pts?.length).map(([path, a]) => {
      const k = path.split(':');
      return { kind: k[0], id: k[1], param: k[2], pts: a.pts };
    });
    // events
    if (!old || old.regions !== t.regions) {
      this.seq = compileNotes(t.regions);
      this.compileClips();
      this.seek(this.e.pos);
    }
    this.vol = t.vol ?? 0;
    this.pan = t.pan ?? 0;
    this.trim = dbToGain(t.trim || 0);
    // return overridden params to their stored values when a lane goes away
    if (old && old.auto !== t.auto) {
      if (this.inst && t.inst) {
        this.ip = { ...defaults(t.inst.type), ...t.inst.params };
        this.inst.setDevice(t.inst, this.ip);
      }
      for (const x of this.fx) {
        x.p = { ...defaults(x.type), ...x.src };
        x.dsp?.set(x.p);
      }
    }
  }

  compileClips() {
    this.clips = [];
    const bpm = this.e.tempo;
    for (const r of this.t.regions || []) {
      if (!r.asset || r.mute) continue;
      for (let at = r.start; at < r.start + r.len - 1e-6; at += r.clip) {
        const beats = Math.min(r.clip, r.start + r.len - at);
        this.clips.push({
          id: r.id, asset: r.asset, s: at, e: at + beats, sec: (beats * 60) / bpm, offset: r.offset || 0,
          g: dbToGain(r.gain || 0), fadeIn: r.fadeIn, fadeOut: r.fadeOut, pitch: r.pitch, reverse: r.reverse,
        });
        if (!(r.clip > 0)) break;
      }
    }
    this.clips.sort((a, b) => a.s - b.s);
  }

  seek(beat) {
    const s = this.seq;
    let i = 0;
    if (s) {
      let hi = s.n;
      while (i < hi) {
        const m = (i + hi) >> 1;
        if (s.s[m] < beat - 1e-9) i = m + 1;
        else hi = m;
      }
    }
    this.cur = i;
    let c = 0;
    while (c < this.clips.length && this.clips[c].s < beat - 1e-9) c++;
    this.ccur = c;
  }

  /** Start notes and clips that are already under way at `beat`. */
  chase(beat) {
    const s = this.seq;
    if (this.inst && s && this.instType !== 'drums' && this.instType !== 'sfx') {
      for (let i = 0; i < this.cur; i++) {
        if (s.e[i] > beat + 0.06 && s.s[i] < beat) {
          this.inst.noteOn(s.p[i], s.v[i]);
          this.active.push({ p: s.p[i], e: s.e[i] });
        }
      }
    }
    for (let i = 0; i < this.ccur; i++) {
      const c = this.clips[i];
      if (c.e > beat) this.startClip(c, ((beat - c.s) * 60) / this.e.tempo);
    }
  }

  startClip(c, off) {
    const a = this.e.ctx.assets.get(c.asset);
    if (!a) return;
    const v = this.voices.find((x) => !x.on) || this.voices[0];
    v.start(c, a, off, this.e.sr);
  }

  stopNotes() {
    for (const n of this.active) this.inst?.noteOff(n.p);
    this.active = [];
    for (const v of this.voices) if (v.on) v.stop();
  }

  offLive(p) {
    if (this.sustain) this.owed.add(p);
    else this.inst?.noteOff(p);
  }

  /** Render samples a..b. `span` is the beat range covered, or 0 when stopped. */
  render(a, b, beat, bps, playing) {
    const { L, R, inst } = this;
    let has = false;
    if (inst) {
      for (const [on, p, v] of this.live) {
        if (on) inst.noteOn(p, v);
        else this.offLive(p);
      }
      this.live.length = 0;
      let at = a;
      if (playing) {
        const s = this.seq;
        const end = beat + (b - a) * bps;
        for (;;) {
          // next event: a note ending or a note starting
          let next = Infinity;
          let kind = 0;
          let idx = -1;
          for (let i = 0; i < this.active.length; i++) {
            if (this.active[i].e < next) {
              next = this.active[i].e;
              kind = 1;
              idx = i;
            }
          }
          if (this.cur < s.n && s.s[this.cur] < next) {
            next = s.s[this.cur];
            kind = 2;
          }
          if (next >= end - 1e-12) break;
          const off = clamp(a + Math.round((next - beat) / bps), at, b);
          if (off > at) {
            if (inst.active) inst.process(L, R, at, off);
            at = off;
          }
          if (kind === 1) {
            inst.noteOff(this.active[idx].p);
            this.active.splice(idx, 1);
          } else {
            const p = s.p[this.cur];
            const same = this.active.findIndex((n) => n.p === p);
            if (same >= 0) {
              inst.noteOff(p);
              this.active.splice(same, 1);
            }
            inst.noteOn(p, s.v[this.cur]);
            this.active.push({ p, e: s.e[this.cur] });
            this.cur++;
          }
        }
      }
      if (b > at && inst.active) inst.process(L, R, at, b);
      has = inst.active;
    }
    if (playing) {
      const end = beat + (b - a) * bps;
      while (this.ccur < this.clips.length && this.clips[this.ccur].s < end - 1e-12) {
        const c = this.clips[this.ccur++];
        const off = clamp(a + Math.round((c.s - beat) / bps), a, b);
        const v = this.voices.find((x) => !x.on) || this.voices[0];
        const as = this.e.ctx.assets.get(c.asset);
        if (as) {
          v.start(c, as, 0, this.e.sr);
          v.render(L, R, off, b);
          v.fresh = true;
        }
      }
    }
    for (const v of this.voices) {
      if (v.on) {
        if (v.fresh) v.fresh = false;
        else v.render(L, R, a, b);
        has = true;
      }
    }
    return has;
  }

  runFx(a, b, has) {
    const { L, R } = this;
    if (!has) {
      for (let i = a; i < b; i++) {
        if (L[i] > SILENT || L[i] < -SILENT || R[i] > SILENT || R[i] < -SILENT) {
          has = true;
          break;
        }
      }
    }
    if (has) this.quiet = 0;
    else {
      this.quiet += b - a;
      let tail = 0.3;
      for (const f of this.fx) if (f.on) tail += f.dsp.tail || 0.05;
      if (this.quiet > tail * this.e.sr) return false;
    }
    for (const f of this.fx) {
      if (!f.on) continue;
      let side = null;
      if (f.p.side) {
        const s = this.e.ch.get(f.p.side);
        if (s && s !== this) side = [s.L, s.R];
      }
      f.dsp.process(L, R, a, b, side);
    }
    const g = this.trim;
    if (g !== 1) {
      for (let i = a; i < b; i++) {
        L[i] *= g;
        R[i] *= g;
      }
    }
    return true;
  }
}

export class Engine {
  constructor(sr) {
    this.sr = sr;
    this.tempo = 120;
    this.sig = [4, 4];
    this.ctx = { sr, bps: 120 / 60 / sr, beat: 0, playing: false, assets: new Map() };
    this.ch = new Map();
    this.order = []; // channel ids in processing order
    this.master = null;
    this.pos = 0;
    this.playing = false;
    this.loop = { on: false, start: 0, end: 16 };
    this.click = { on: false, vol: 0.5 };
    this.pre = 0;
    this.ck = { on: false, ph: 0, e: 0, f: 1000 };
    this.taps = null;
    this.aud = null;
    this.out = [];
    this.stopAt = Infinity;
  }

  /** Load or update. `msg.tracks` may hold only the tracks that changed; `order` lists all ids. */
  update(msg) {
    if (msg.assets) {
      for (const [id, a] of Object.entries(msg.assets)) {
        if (a) this.ctx.assets.set(id, a);
        else this.ctx.assets.delete(id);
      }
    }
    if (msg.tempo && msg.tempo !== this.tempo) {
      this.tempo = msg.tempo;
      this.ctx.bps = msg.tempo / 60 / this.sr;
      for (const c of this.ch.values()) if (c.t) {
        c.compileClips();
        c.seek(this.pos);
      }
    }
    if (msg.sig) this.sig = msg.sig;
    if (msg.loop) this.loop = msg.loop;
    if (msg.click) this.click = msg.click;
    if (msg.order) {
      const keep = new Set(msg.order);
      for (const id of [...this.ch.keys()]) if (!keep.has(id)) this.ch.delete(id);
      this.ids = msg.order;
    }
    for (const t of msg.tracks || []) {
      let c = this.ch.get(t.id);
      if (!c) {
        c = new Channel(this, t.id);
        this.ch.set(t.id, c);
      }
      c.sync(t);
      if (msg.assets) {
        c.inst?.changed?.(t.inst);
        c.compileClips();
        c.seek(this.pos);
      }
    }
    if (msg.assets && !msg.tracks?.length) {
      for (const c of this.ch.values()) c.inst?.changed?.(c.t.inst);
    }
    this.plan();
  }

  setProject(p) {
    this.update({ tempo: p.tempo, sig: p.sig, loop: p.loop, order: p.tracks.map((t) => t.id), tracks: p.tracks });
  }

  /** Processing order: sidechain sources first, buses after everything that feeds them. */
  plan() {
    const all = (this.ids || []).map((id) => this.ch.get(id)).filter(Boolean);
    this.master = all.find((c) => c.t.kind === 'master') || null;
    const done = new Set();
    const busy = new Set();
    const out = [];
    const visit = (c) => {
      if (!c || done.has(c) || busy.has(c) || c === this.master) return;
      busy.add(c);
      for (const f of c.fx) if (f.p.side) visit(this.ch.get(f.p.side));
      if (c.t.kind === 'bus') for (const o of all) if (o !== c && (o.t.out === c.id || o.sends.some((s) => s.bus === c.id))) visit(o);
      busy.delete(c);
      done.add(c);
      out.push(c);
    };
    for (const c of all) if (c.t.kind !== 'bus') visit(c);
    for (const c of all) visit(c);
    this.order = out;
    // solo and mute
    const trackSolo = all.some((c) => c.t.solo && c.t.kind !== 'bus' && c.t.kind !== 'master');
    const busSolo = all.some((c) => c.t.solo && c.t.kind === 'bus');
    const any = trackSolo || busSolo;
    for (const c of all) {
      const t = c.t;
      if (t.kind === 'master') {
        c.direct = !t.mute;
        continue;
      }
      if (t.kind === 'bus') c.direct = !t.mute && (!any || t.solo || trackSolo);
      else {
        const viaBus = this.ch.get(t.out)?.t.solo;
        c.direct = !t.mute && (!any || t.solo || !!viaBus);
      }
      for (const s of c.sends) {
        const bs = this.ch.get(s.bus)?.t.solo;
        s.open = s.on && !t.mute && (!any || t.solo || !!bs || t.kind === 'bus');
      }
    }
  }

  play(from, pre = 0) {
    if (from !== undefined) this.pos = from;
    this.playing = true;
    this.pre = pre;
    for (const c of this.ch.values()) {
      c.stopNotes();
      c.inst?.reseed?.();
      c.seek(this.pos);
      if (!pre) c.chase(this.pos);
    }
    this.lastClick = null;
  }
  stop() {
    this.playing = false;
    this.pre = 0;
    for (const c of this.ch.values()) c.stopNotes();
  }
  locate(beat) {
    this.pos = Math.max(0, beat);
    for (const c of this.ch.values()) {
      c.stopNotes();
      c.seek(this.pos);
      if (this.playing && !this.pre) c.chase(this.pos);
    }
    this.lastClick = null;
  }
  /** Silence everything at once. */
  panic() {
    for (const c of this.ch.values()) {
      c.inst?.kill();
      c.active = [];
      c.live = [];
      c.owed.clear();
      for (const v of c.voices) v.on = false;
      for (const f of c.fx) {
        f.dsp = createEffect(f.type, this.sr, this.ctx);
        f.dsp?.set(f.p);
      }
    }
    this.aud = null;
  }
  noteOn(id, p, v) {
    const c = this.ch.get(id);
    if (!c?.inst) return;
    c.owed.delete(p);
    c.live.push([1, p, v]);
  }
  noteOff(id, p) {
    this.ch.get(id)?.live.push([0, p, 0]);
  }
  pedal(id, on) {
    const c = this.ch.get(id);
    if (!c) return;
    c.sustain = on;
    if (!on) {
      for (const p of c.owed) c.inst?.noteOff(p);
      c.owed.clear();
    }
  }

  /** Play a phrase on a throwaway channel, to preview a patch, a loop or a sound effect. */
  audition(track, regions) {
    if (!track) {
      if (this.aud) {
        this.aud.c.stopNotes();
        this.aud.c.inst?.allOff();
        this.aud.end = 0;
      }
      return;
    }
    const c = new Channel(this, '@');
    c.sync({ ...track, id: '@', kind: 'inst', sends: [], auto: {}, regions });
    c.seek(0);
    let end = 0;
    for (const r of regions) end = Math.max(end, r.start + r.len);
    this.aud = { c, pos: 0, end, g: dbToGain(track.vol ?? 0) };
  }

  applyAuto(c, beat) {
    for (const a of c.auto) {
      const v = autoAt(a.pts, beat);
      if (v === a.last) continue;
      a.last = v;
      if (a.kind === 'vol') c.vol = v;
      else if (a.kind === 'pan') c.pan = v;
      else if (a.kind === 'send') {
        const s = c.sends.find((x) => x.id === a.id);
        if (s) s.db = v;
      } else if (a.kind === 'inst' && c.inst) c.inst.setParam(a.id, v);
      else if (a.kind === 'fx') {
        const f = c.fx.find((x) => x.id === a.id);
        if (f?.dsp) {
          f.p[a.param] = v;
          f.dsp.set(f.p);
        }
      }
    }
  }

  segment(L, R, a, b) {
    const { ctx, master } = this;
    const rolling = this.playing && this.pre <= 0;
    const bps = ctx.bps;
    const beat = this.pos;
    const n = b - a;
    ctx.beat = beat;
    ctx.playing = rolling;
    for (const c of this.order) {
      c.L.fill(0, a, b);
      c.R.fill(0, a, b);
    }
    if (master) {
      master.L.fill(0, a, b);
      master.R.fill(0, a, b);
    }
    // buses add their inputs first, so clear once and render in order
    for (const c of this.order) {
      if (rolling && c.auto.length) this.applyAuto(c, beat);
      const has = c.render(a, b, beat, bps, rolling);
      const live = c.runFx(a, b, has);
      if (this.tapId === c.id) this.tapIn(c, a, b);
      const fade = dbToGain(c.vol) * (c.direct ? 1 : 0);
      const th = ((clamp(c.pan, -1, 1) + 1) * Math.PI) / 4;
      const gl = Math.cos(th) * 1.41421356 * fade;
      const gr = Math.sin(th) * 1.41421356 * fade;
      if (c.first) {
        c.gl.jump(gl);
        c.gr.jump(gr);
      } else {
        c.gl.to(gl, BLOCK * 2);
        c.gr.to(gr, BLOCK * 2);
      }
      const { L: cl, R: cr } = c;
      // sends read before the fader is applied
      for (const s of c.sends) {
        const bus = this.ch.get(s.bus);
        if (!bus || bus === c || bus.t.kind !== 'bus') continue;
        const g = s.open ? dbToGain(s.db) * (s.pre ? 1 : dbToGain(c.vol)) : 0;
        if (c.first) s.g.jump(g);
        else s.g.to(g, BLOCK * 2);
        if (!live || (g === 0 && s.g.v === 0)) continue;
        const { L: bl, R: br } = bus;
        for (let i = a; i < b; i++) {
          const k = s.g.tick();
          bl[i] += cl[i] * k;
          br[i] += cr[i] * k;
        }
      }
      if (live) {
        const dest = (c.t.out && c.t.out !== 'master' && this.ch.get(c.t.out)?.t.kind === 'bus' && c.t.out !== c.id ? this.ch.get(c.t.out) : null) || master;
        const dl = dest ? dest.L : L;
        const dr = dest ? dest.R : R;
        const tap = this.capture?.get(c.id);
        for (let i = a; i < b; i++) {
          const x = cl[i] * c.gl.tick();
          const y = cr[i] * c.gr.tick();
          dl[i] += x;
          dr[i] += y;
          const p = x < 0 ? -x : x;
          const q = y < 0 ? -y : y;
          if (p > c.pkL) c.pkL = p;
          if (q > c.pkR) c.pkR = q;
          if (tap) {
            tap[0][this.capAt + i] = x;
            tap[1][this.capAt + i] = y;
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          c.gl.tick();
          c.gr.tick();
        }
      }
      c.first = false;
    }
    if (this.aud) this.renderAudition(a, b, master ? master.L : L, master ? master.R : R);
    if (master) {
      if (rolling && master.auto.length) this.applyAuto(master, beat);
      master.runFx(a, b, false);
      if (this.tapId === master.id) this.tapIn(master, a, b);
      const g = dbToGain(master.vol) * (master.direct ? 1 : 0);
      const th = ((clamp(master.pan, -1, 1) + 1) * Math.PI) / 4;
      master.gl.to(Math.cos(th) * 1.41421356 * g, BLOCK * 2);
      master.gr.to(Math.sin(th) * 1.41421356 * g, BLOCK * 2);
      if (master.first) {
        master.gl.jump(master.gl.t);
        master.gr.jump(master.gr.t);
        master.first = false;
      }
      const { L: ml, R: mr } = master;
      for (let i = a; i < b; i++) {
        const x = ml[i] * master.gl.tick();
        const y = mr[i] * master.gr.tick();
        L[i] = x;
        R[i] = y;
        const p = x < 0 ? -x : x;
        const q = y < 0 ? -y : y;
        if (p > master.pkL) master.pkL = p;
        if (q > master.pkR) master.pkR = q;
      }
    }
    this.metronome(L, R, a, b);
  }

  /** Keep recent samples of one channel for the spectrum display. */
  tapIn(c, a, b) {
    this.tapBuf ||= new Float32Array(2048);
    this.tapN ||= 0;
    for (let i = a; i < b && this.tapN < 2048; i++) this.tapBuf[this.tapN++] = (c.L[i] + c.R[i]) * 0.5;
  }

  renderAudition(a, b, L, R) {
    const { c, g } = this.aud;
    c.L.fill(0, a, b);
    c.R.fill(0, a, b);
    const bps = this.ctx.bps;
    const run = this.aud.pos < this.aud.end;
    const keep = [this.ctx.beat, this.ctx.playing];
    this.ctx.beat = this.aud.pos;
    this.ctx.playing = run;
    const has = c.render(a, b, this.aud.pos, bps, true);
    const live = c.runFx(a, b, has);
    this.ctx.beat = keep[0];
    this.ctx.playing = keep[1];
    if (run) this.aud.pos += (b - a) * bps;
    else if (!live) {
      this.aud = null;
      return;
    } else if (c.active.length) c.stopNotes();
    for (let i = a; i < b; i++) {
      L[i] += c.L[i] * g;
      R[i] += c.R[i] * g;
    }
  }

  metronome(L, R, a, b) {
    const { ck, click, sig, sr } = this;
    if (this.playing && (click.on || this.pre > 0)) {
      const unit = 4 / sig[1];
      const at = this.pre > 0 ? -this.pre : this.pos;
      const k = Math.ceil(at / unit - 1e-6);
      if (k !== this.lastClick && k * unit < at + (b - a) * this.ctx.bps) {
        this.lastClick = k;
        const bar = ((k % sig[0]) + sig[0]) % sig[0] === 0;
        ck.on = true;
        ck.e = 1;
        ck.ph = 0;
        ck.f = bar ? 1760 : 1174;
        ck.at = clamp(a + Math.round((k * unit - at) / this.ctx.bps), a, b - 1);
      }
    }
    if (ck.on) {
      const d = Math.exp(-1 / (0.012 * sr));
      for (let i = Math.max(a, ck.at ?? a); i < b; i++) {
        ck.ph += (TAU * ck.f) / sr;
        const x = (Math.sin(ck.ph) + 0.35 * Math.sin(ck.ph * 2.76)) * ck.e * click.vol * 0.5;
        ck.e *= d;
        L[i] += x;
        R[i] += x;
      }
      ck.at = undefined;
      if (ck.e < 0.0005) ck.on = false;
    }
  }

  /** Fill L/R (length <= 128). */
  process(L, R, n = L.length) {
    let i = 0;
    while (i < n) {
      let seg = n - i;
      const bps = this.ctx.bps;
      if (this.playing) {
        if (this.pre > 0) {
          const left = Math.ceil(this.pre / bps);
          seg = Math.min(seg, Math.max(1, left));
        } else if (this.loop.on && this.pos < this.loop.end - 1e-9) {
          seg = Math.min(seg, Math.max(1, Math.ceil((this.loop.end - this.pos) / bps - 1e-6)));
        }
      }
      const inLoop = this.loop.on && this.pos < this.loop.end - 1e-9 && this.loop.end - this.loop.start > 0.01;
      this.segment(L, R, i, i + seg);
      if (this.playing) {
        if (this.pre > 0) {
          this.pre -= seg * bps;
          if (this.pre <= bps * 0.5) {
            this.pre = 0;
            this.lastClick = null;
            for (const c of this.ch.values()) c.chase(this.pos);
          }
        } else {
          this.pos += seg * bps;
          if (inLoop && this.pos >= this.loop.end - bps * 0.5) {
            this.pos = this.loop.start;
            this.lastClick = null;
            for (const c of this.ch.values()) {
              c.stopNotes();
              c.seek(this.pos);
              c.chase(this.pos);
            }
          }
        }
      }
      i += seg;
    }
  }

  /** Peaks since the last call: [id, left, right, gainReduction] per channel. */
  meters() {
    const out = [];
    for (const c of [...this.order, this.master]) {
      if (!c) continue;
      let gr = 0;
      for (const f of c.fx) if (f.on && f.dsp.gr < gr) gr = f.dsp.gr;
      out.push([c.id, c.pkL, c.pkR, gr]);
      c.pkL = 0;
      c.pkR = 0;
    }
    return out;
  }
}

export { gainToDb, semis };
