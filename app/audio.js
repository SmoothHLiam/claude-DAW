// The bridge between the window and the sound engine.
import { S, set, onDoc, toast, edit, trackOf } from './store.js';
import { decodeAll, decodeAsset } from '../src/core/assets.js';
import { diffProject, barLen } from '../src/core/project.js';
import { Engine } from '../src/engine/engine.js';
import { handle, status } from '../src/engine/port.js';
import { renderSteps } from '../src/engine/render.js';

export const A = {
  ctx: null, node: null, mode: null,
  meters: new Map(), // id -> {l, r, gr, pl, pr, hold, over}
  cpu: 0,
  pos: 0, posAt: 0, pre: 0, playing: false,
  spec: null, // recent mono samples of the tapped track
  specAt: 0,
};
const assets = new Map(); // id -> decoded
const base = (path) => new URL(path, new URL('.', import.meta.url)).href;

let starting = null;
/** Audio may only start from a click or key press. */
export function start() {
  if (A.ctx && A.ctx.state === 'running') return Promise.resolve(true);
  if (starting) return starting;
  starting = boot().finally(() => {
    starting = null;
  });
  return starting;
}

async function boot() {
  if (A.ctx) {
    await A.ctx.resume();
    return A.ctx.state === 'running';
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    toast('This browser has no audio engine.');
    return false;
  }
  const ctx = new AC({ latencyHint: 'interactive' });
  A.ctx = ctx;
  const resume = ctx.resume();
  try {
    await ctx.audioWorklet.addModule(base('./worklet.bundle.js'));
    A.node = new AudioWorkletNode(ctx, 'claude-daw', { numberOfInputs: 0, outputChannelCount: [2] });
    A.node.port.onmessage = (e) => receive(e.data);
    A.post = (m, tr) => A.node.port.postMessage(m, tr || []);
    A.mode = 'worklet';
  } catch (err) {
    // Some hosts refuse worklets. The same engine can run on the main thread with a bigger buffer.
    console.warn('Worklet unavailable, using the main-thread engine:', err?.message || err);
    const e = new Engine(ctx.sampleRate);
    const N = 1024;
    const sp = ctx.createScriptProcessor(N, 0, 2);
    const l = new Float32Array(128);
    const r = new Float32Array(128);
    let k = 0;
    sp.onaudioprocess = (ev) => {
      const L = ev.outputBuffer.getChannelData(0);
      const R = ev.outputBuffer.getChannelData(1);
      const t = performance.now();
      for (let i = 0; i < N; i += 128) {
        e.process(l, r, 128);
        L.set(l, i);
        R.set(r, i);
      }
      if (++k % 2 === 0) receive(status(e, ev.playbackTime + N / ctx.sampleRate, (performance.now() - t) / ((N / ctx.sampleRate) * 1000)));
    };
    A.node = sp;
    A.post = (m) => handle(e, m, receive);
    A.mode = 'main';
  }
  A.node.connect(ctx.destination);
  await resume;
  full(S.doc);
  A.post({ t: 'click', click: { on: S.click, vol: 0.5 } });
  if (A.tapId) A.post({ t: 'tap', id: A.tapId });
  set({ ready: true });
  return ctx.state === 'running';
}

const pack = (o) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, a && { l: a.l, r: a.r, sr: a.sr, n: a.n }]));
function full(p) {
  for (const [k, a] of Object.entries(p.assets || {})) if (!assets.has(k)) assets.set(k, decodeAsset(a));
  A.post?.({ t: 'update', tempo: p.tempo, sig: p.sig, loop: p.loop, order: p.tracks.map((t) => t.id), assets: pack(Object.fromEntries(assets)), tracks: p.tracks });
}

onDoc((before, after) => {
  const d = diffProject(before, after);
  if (!d) return;
  let as;
  if (d.assets) {
    as = {};
    for (const [k, a] of Object.entries(d.assets)) {
      if (a) {
        assets.set(k, decodeAsset(a));
        as[k] = assets.get(k);
      } else {
        assets.delete(k);
        as[k] = null;
      }
    }
  }
  if (!A.post) return;
  A.post({ t: 'update', tempo: d.tempo, sig: d.sig, loop: d.loop, order: d.order, tracks: d.tracks, assets: as && pack(as) });
});
export const assetData = (id) => assets.get(id);
export const forgetAssets = () => assets.clear();

function receive(m) {
  if (m.t === 'rec') {
    recNote(m);
    return;
  }
  if (m.t !== 's') return;
  A.pos = m.pos;
  A.posAt = m.time;
  A.pre = m.pre;
  A.playing = m.playing;
  A.cpu += 0.12 * (m.cpu - A.cpu);
  if (m.aud !== A.aud) {
    A.aud = m.aud;
    if (!m.aud) set({ audition: null });
  }
  for (const [id, l, r, gr] of m.m) {
    let x = A.meters.get(id);
    if (!x) A.meters.set(id, (x = { l: 0, r: 0, gr: 0, hold: 0, holdT: 0, max: 0 }));
    x.l = Math.max(l, x.l * 0.86);
    x.r = Math.max(r, x.r * 0.86);
    x.gr += (gr - x.gr) * (gr < x.gr ? 0.8 : 0.2);
    const p = Math.max(l, r);
    if (p > x.max) x.max = p;
    if (p >= x.hold || performance.now() - x.holdT > 1400) {
      x.hold = p;
      x.holdT = performance.now();
    }
  }
  if (m.tap) {
    const N = 4096;
    A.spec ||= new Float32Array(N);
    A.spec.copyWithin(0, m.tap.length);
    A.spec.set(m.tap, N - m.tap.length);
    A.specAt = performance.now();
  }
}
export function resetPeaks() {
  for (const m of A.meters.values()) m.max = 0;
}

/** The beat you are hearing right now. */
export function beatNow() {
  if (!A.ctx || !A.playing) return A.pos;
  if (A.pre > 0) return A.pos - Math.max(0, A.pre - (A.ctx.currentTime - A.posAt) * (S.doc.tempo / 60));
  const lat = (A.ctx.outputLatency || A.ctx.baseLatency || 0) * 1;
  let b = A.pos + (A.ctx.currentTime - A.posAt - lat) * (S.doc.tempo / 60);
  const lp = S.doc.loop;
  if (lp.on && b >= lp.end && A.pos < lp.end) b = lp.start + ((b - lp.start) % (lp.end - lp.start || 1));
  return Math.max(0, b);
}

// ---------------------------------------------------------------- transport
export async function play(from) {
  if (!(await start())) return;
  if (from !== undefined) A.pos = from;
  const lp = S.doc.loop;
  if (lp.on && from === undefined && (A.pos >= lp.end - 1e-6 || A.pos < lp.start - 1e-6)) A.pos = lp.start;
  A.back = A.pos;
  A.post({ t: 'play', from: A.pos, pre: 0 });
  A.playing = true;
  set({ playing: true });
}
export function stop() {
  if (!A.post) return;
  A.post({ t: 'stop' });
  A.playing = false;
  if (S.recording) finishRec();
  set({ playing: false, recording: false });
}
export const toggle = () => (S.playing ? stop() : play());
export function locate(beat) {
  A.pos = Math.max(0, beat);
  A.posAt = A.ctx?.currentTime || 0;
  A.post?.({ t: 'locate', beat: A.pos });
  set({});
}
/** First press goes back to where playback began (or the loop), second to the top. */
export function rewind() {
  const lp = S.doc.loop;
  const home = lp.on && Math.abs(A.pos - lp.start) > 0.01 && A.pos > lp.start ? lp.start : 0;
  locate(home);
}
export function setClick(on) {
  set({ click: on });
  A.post?.({ t: 'click', click: { on, vol: 0.5 } });
}

// ---------------------------------------------------------------- playing and recording
let take = null;
const midiTarget = () => trackOf()?.inst && S.track;
export async function noteOn(p, v = 100, id = midiTarget()) {
  if (!id) return;
  await start();
  A.post?.({ t: 'on', id, p, v, rec: S.recording && id === take?.track });
}
export function noteOff(p, id = midiTarget()) {
  if (!id) return;
  A.post?.({ t: 'off', id, p, rec: S.recording && id === take?.track });
}
export const pedal = (on, id = midiTarget()) => id && A.post?.({ t: 'pedal', id, on });

export async function record() {
  if (S.recording) {
    finishRec();
    set({ recording: false });
    return;
  }
  const t = trackOf();
  if (!t?.inst) {
    toast('Select an instrument track to record on.');
    return;
  }
  if (!(await start())) return;
  take = { track: t.id, open: new Map(), notes: [], from: A.pos };
  set({ recording: true });
  if (!S.playing) {
    const lp = S.doc.loop;
    if (lp.on && (A.pos >= lp.end || A.pos < lp.start)) A.pos = lp.start;
    take.from = A.pos;
    A.back = A.pos;
    A.post({ t: 'play', from: A.pos, pre: S.countIn ? barLen(S.doc) : 0 });
    A.playing = true;
    set({ playing: true });
  }
}
function recNote(m) {
  if (!take || m.id !== take.track) return;
  if (m.on) {
    // a note played just before the count-in ends belongs to the first beat
    if (m.pre && m.beat < -0.3) return;
    take.open.set(m.p, { s: m.pre ? take.from : m.beat, v: m.v });
  } else {
    const o = take.open.get(m.p);
    if (!o) return;
    take.open.delete(m.p);
    let d = m.beat - o.s;
    const lp = S.doc.loop;
    if (d <= 0 && lp.on) d += lp.end - lp.start;
    take.notes.push({ p: m.p, s: o.s, d: Math.max(0.05, d), v: o.v });
    writeTake();
  }
}
/** Notes appear in the region while you play. */
function writeTake() {
  const { track, notes } = take;
  if (!notes.length) return;
  const bar = barLen(S.doc);
  edit(
    'recording',
    (ed) => {
      const t = ed.track(track);
      const lo = Math.floor(Math.min(...notes.map((n) => n.s)) / bar) * bar;
      const hi = Math.ceil(Math.max(...notes.map((n) => n.s + n.d)) / bar) * bar;
      const under = t.regions.find((r) => !r.asset && r.start <= lo + 1e-6 && r.start + r.len >= hi - 1e-6 && r.len <= r.clip + 1e-6);
      if (take.region && t.regions.some((r) => r.id === take.region)) {
        ed.setRegion(take.region, (r) => {
          const start = Math.min(r.start, lo);
          const len = Math.max(r.start + r.len, hi) - start;
          const kept = take.base.map((n) => ({ ...n, s: n.s + take.baseStart - start }));
          return { start, len, clip: len, notes: [...kept, ...notes.map((n) => ({ ...n, s: n.s - start }))] };
        });
      } else if (under) {
        take.region = under.id;
        take.base = under.notes;
        take.baseStart = under.start;
        ed.setRegion(under.id, (r) => ({ notes: [...r.notes, ...notes.map((n) => ({ ...n, s: n.s - r.start }))] }));
      } else {
        take.base = [];
        take.baseStart = lo;
        take.region = ed.addRegion(track, { name: t.name, start: lo, len: hi - lo, clip: hi - lo, notes: notes.map((n) => ({ ...n, s: n.s - lo })) }).id;
      }
    },
    { merge: 'rec' + track },
  );
}
function finishRec() {
  if (take) for (const [p, o] of take.open) take.notes.push({ p, s: o.s, d: Math.max(0.1, A.pos - o.s), v: o.v });
  if (take?.notes.length) writeTake();
  take = null;
}

/** Preview a sound without touching the project. */
export async function audition(key, track, regions) {
  if (S.audition === key) {
    A.post?.({ t: 'aud', track: null });
    set({ audition: null });
    return;
  }
  if (!(await start())) return;
  A.post({ t: 'aud', track, regions });
  A.aud = true;
  set({ audition: key });
}
export function tap(id) {
  A.tapId = id;
  A.post?.({ t: 'tap', id });
}

// ---------------------------------------------------------------- offline rendering
let worker = null;
let seq = 0;
const jobs = new Map();
/** Render with the engine off the main thread. Returns {promise, cancel}. */
export function renderJob(project, opts = {}, onProgress) {
  const id = ++seq;
  const o = { ...opts, assets: decodeAll(project.assets) };
  let cancel = () => {};
  const promise = new Promise((ok, no) => {
    const local = () => {
      // no workers here: render in slices so the window stays alive
      const it = renderSteps(project, o);
      let dead = false;
      cancel = () => {
        dead = true;
        no(new Error('cancelled'));
      };
      const slice = () => {
        if (dead) return;
        const t = performance.now();
        try {
          while (performance.now() - t < 24) {
            const s = it.next();
            if (s.done) {
              ok(s.value);
              return;
            }
            onProgress?.(s.value);
          }
        } catch (e) {
          no(e);
          return;
        }
        setTimeout(slice, 0);
      };
      slice();
    };
    if (worker === false) {
      local();
      return;
    }
    try {
      worker ||= new Worker(base('./worker.bundle.js'));
    } catch {
      worker = false;
      local();
      return;
    }
    worker.onmessage = ({ data }) => {
      const j = jobs.get(data.id);
      if (!j) return;
      if (data.progress !== undefined) j.onProgress?.(data.progress);
      else {
        jobs.delete(data.id);
        if (data.done) j.ok(data.done);
        else j.no(new Error(data.error));
      }
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      worker = false;
      for (const [k, j] of jobs) {
        jobs.delete(k);
        j.local();
      }
    };
    jobs.set(id, { ok, no, onProgress, local });
    cancel = () => {
      jobs.delete(id);
      worker?.postMessage({ cancel: id });
      no(new Error('cancelled'));
    };
    const { onProgress: _, ...clean } = o;
    worker.postMessage({ id, project, opts: clean });
  });
  return { promise, cancel: () => cancel() };
}
export const renderNow = (project, opts) => renderJob(project, opts).promise;
