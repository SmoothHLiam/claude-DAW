// Offline rendering away from the window, so the interface keeps moving.
import { renderSteps } from './render.js';

const cancelled = new Set();
self.onmessage = async ({ data }) => {
  if (data.cancel) {
    cancelled.add(data.cancel);
    return;
  }
  const { id, project, opts } = data;
  try {
    const it = renderSteps(project, opts);
    let last = 0;
    for (;;) {
      const s = it.next();
      if (s.done) {
        const r = s.value;
        const copy = (x) => new Float32Array(x);
        const out = { ...r, l: copy(r.l), r: copy(r.r), stems: Object.fromEntries(Object.entries(r.stems).map(([k, v]) => [k, { l: copy(v.l), r: copy(v.r) }])) };
        self.postMessage({ id, done: out }, [out.l.buffer, out.r.buffer, ...Object.values(out.stems).flatMap((v) => [v.l.buffer, v.r.buffer])]);
        return;
      }
      if (s.value - last > 0.01) {
        last = s.value;
        self.postMessage({ id, progress: s.value });
        await new Promise((ok) => setTimeout(ok, 0)); // let a cancel through
        if (cancelled.has(id)) {
          cancelled.delete(id);
          return;
        }
      }
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
