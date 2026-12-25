// Offline rendering: the same engine, as fast as the machine allows.
import { Engine } from './engine.js';
import { BLOCK } from './dsp.js';
import { songEnd } from '../core/timing.js';

/**
 * Render part of a project.
 * opts: from, to (beats; default whole song), sr, tail (max seconds after the end),
 *       stems (true: also return every channel after its fader), assets (id -> {l,r,sr,n}),
 *       onProgress(0..1), shouldStop(), solo (track ids to hear alone)
 * Returns {l, r, sr, seconds, body, stems}
 */
export function* renderSteps(project, opts = {}) {
  const sr = opts.sr || 44100;
  const e = new Engine(sr);
  for (const [id, a] of Object.entries(opts.assets || {})) e.ctx.assets.set(id, a);
  let p = { ...project, loop: { ...project.loop, on: false } };
  if (opts.solo?.length) {
    const want = new Set(opts.solo);
    p = { ...p, tracks: p.tracks.map((t) => (t.kind === 'master' ? t : { ...t, solo: want.has(t.id), mute: want.has(t.id) ? false : t.mute })) };
  }
  e.setProject(p);
  const from = Math.max(0, opts.from ?? 0);
  const to = Math.max(from + 0.01, opts.to ?? songEnd(p) ?? 4);
  const body = Math.ceil((to - from) / e.ctx.bps);
  const maxTail = Math.ceil((opts.tail ?? 6) * sr);
  const cap = body + maxTail + BLOCK * 2;
  let l = new Float32Array(cap);
  let r = new Float32Array(cap);
  if (opts.stems) {
    e.capture = new Map();
    for (const t of p.tracks) if (t.kind !== 'master') e.capture.set(t.id, [new Float32Array(cap), new Float32Array(cap)]);
  }
  const bl = new Float32Array(BLOCK);
  const br = new Float32Array(BLOCK);
  e.play(from);
  let at = 0;
  let quiet = 0;
  let k = 0;
  while (at < body + maxTail) {
    let n = BLOCK;
    if (at < body) n = Math.min(BLOCK, body - at);
    if (at === body) e.stop();
    e.capAt = at;
    e.process(bl, br, n);
    let pk = 0;
    for (let i = 0; i < n; i++) {
      l[at + i] = bl[i];
      r[at + i] = br[i];
      const x = Math.max(Math.abs(bl[i]), Math.abs(br[i]));
      if (x > pk) pk = x;
    }
    at += n;
    if (at > body) {
      quiet = pk < 0.00025 ? quiet + n : 0;
      if (quiet > sr * 0.25) break;
    }
    if (++k % 64 === 0) yield Math.min(1, at / (body + maxTail * 0.4));
  }
  const end = opts.exact ? Math.min(body, at) : Math.max(body, at - quiet);
  l = l.subarray(0, end);
  r = r.subarray(0, end);
  const stems = {};
  if (opts.stems) for (const [id, [a, b]] of e.capture) stems[id] = { l: a.subarray(0, end), r: b.subarray(0, end) };
  return { l, r, sr, seconds: end / sr, body: body / sr, stems };
}

/** Render in one go (Node, workers). */
export function render(project, opts = {}) {
  const it = renderSteps(project, opts);
  for (;;) {
    const s = it.next();
    if (s.done) return s.value;
    opts.onProgress?.(s.value);
  }
}
