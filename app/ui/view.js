// Scroll position and zoom of the timeline, reachable from anywhere.
import { S, set, edit, regionOf } from '../store.js';
import { A } from '../audio.js';
import { splitRegion } from '../../src/core/commands.js';

const V = { el: null };
export const setScroller = (el) => (V.el = el);
export const scrollerIs = (el) => V.el === el;
export const heads = () => (S.phone ? 104 : 252);

/** Bring a beat into view. */
export function reveal(beat, center) {
  if (!V.el) return;
  const vw = V.el.clientWidth - heads();
  const x = beat * S.zoom;
  if (center || x < V.el.scrollLeft || x > V.el.scrollLeft + vw - 40) V.el.scrollLeft = Math.max(0, x - vw * (center ? 0.4 : 0.1));
}
export function zoomTo(z, anchorX) {
  z = Math.min(420, Math.max(2.5, z));
  if (!V.el) return set({ zoom: z });
  const vw = V.el.clientWidth - heads();
  const ax = anchorX ?? Math.min(vw / 2, Math.max(0, A.pos * S.zoom - V.el.scrollLeft));
  const beat = (V.el.scrollLeft + ax) / S.zoom;
  set({ zoom: z });
  requestAnimationFrame(() => {
    if (V.el) V.el.scrollLeft = beat * z - ax;
  });
}
/** Fit the selection, or the whole song. */
export function zoomFit() {
  if (!V.el) return;
  const ids = S.regions;
  const rs = S.doc.tracks.flatMap((t) => t.regions).filter((r) => !ids.length || ids.includes(r.id));
  if (!rs.length) return;
  const a = ids.length ? Math.min(...rs.map((r) => r.start)) : 0;
  const b = Math.max(...rs.map((r) => r.start + r.len));
  const z = Math.min(420, Math.max(2.5, (V.el.clientWidth - heads() - 40) / (b - a || 4)));
  set({ zoom: z });
  requestAnimationFrame(() => {
    V.el.scrollLeft = Math.max(0, a * z - 16);
  });
}
export const defaultKeys = () => ({ x: Math.max(8, innerWidth / 2 - 330), y: Math.max(60, innerHeight - 300) });

export function splitAt(id, beat) {
  const [t, r] = regionOf(id);
  if (!r || beat <= r.start + 1e-6 || beat >= r.start + r.len - 1e-6) return;
  let n;
  edit('split', (ed) => {
    const [a, b] = splitRegion(r, beat, ed.p.tempo);
    ed.setRegion(id, a);
    n = ed.addRegion(t.id, b).id;
  });
  set({ regions: [id, n] });
}
