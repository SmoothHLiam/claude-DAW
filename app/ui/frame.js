// One animation loop for everything that moves with the sound.
import { html, useEffect, useRef } from '../vendor/preact-htm.js';
import { A } from '../audio.js';
import { S } from '../store.js';

const jobs = new Set();
let raf = 0;
const tick = (t) => {
  for (const f of [...jobs]) f(t);
  raf = jobs.size ? requestAnimationFrame(tick) : 0;
};
export function onFrame(f) {
  jobs.add(f);
  if (!raf) raf = requestAnimationFrame(tick);
  return () => jobs.delete(f);
}

export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const C = {};
/** Token colour, cached. */
export const tok = (n) => (C[n] ||= css('--' + n));

/** Segmented level meter. Bars are track colour, then yellow, then red. */
export function Meter({ id, color, w = 9, bars = 2, horizontal, peaks = true }) {
  const ref = useRef();
  const props = useRef();
  props.current = { id, color, bars, horizontal, peaks };
  useEffect(() => {
    let last = '';
    return onFrame(() => {
      const c = ref.current;
      if (!c) return;
      const { id, color, bars, horizontal, peaks } = props.current;
      const m = A.meters.get(id);
      const l = m ? m.l : 0;
      const r = m ? m.r : 0;
      const W = c.clientWidth;
      const H = c.clientHeight;
      if (!W || !H) return;
      const key = `${(l * 400) | 0}/${(r * 400) | 0}/${m ? (m.hold * 400) | 0 : 0}/${color}/${W}/${H}`;
      if (key === last) return;
      last = key;
      const d = Math.min(3, devicePixelRatio || 1);
      if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) {
        c.width = Math.round(W * d);
        c.height = Math.round(H * d);
      }
      const g = c.getContext('2d');
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, W, H);
      const L = horizontal ? W : H;
      const T = horizontal ? H : W;
      const bw = (T - (bars - 1)) / bars;
      const seg = 3;
      const gap = 1;
      const n = Math.floor((L + gap) / (seg + gap));
      const pos = (x) => (x <= 0.001 ? 0 : Math.min(1, Math.max(0, (20 * Math.log10(x) + 60) / 63)));
      const vals = bars === 1 ? [Math.max(l, r)] : [l, r];
      const hold = m && peaks ? pos(m.hold) : 0;
      for (let b = 0; b < bars; b++) {
        const lit = Math.round(pos(vals[b]) * n);
        const hi = Math.round(hold * n) - 1;
        for (let i = 0; i < n; i++) {
          const f = (i + 1) / n;
          const db = f * 63 - 60;
          const on = i < lit || (i === hi && hi > 0);
          g.fillStyle = on ? (db > -0.5 ? tok('rec') : db > -6 ? tok('solo') : color) : tok('g0');
          g.globalAlpha = on ? 1 : 0.9;
          if (horizontal) g.fillRect(i * (seg + gap), b * (bw + 1), seg, bw);
          else g.fillRect(b * (bw + 1), H - (i + 1) * (seg + gap) + gap, bw, seg);
        }
      }
      g.globalAlpha = 1;
    });
  }, []);
  return html`<canvas ref=${ref} class="meter" style=${horizontal ? {} : { width: w + 'px' }} aria-hidden="true"></canvas>`;
}

export const flashAge = (id) => {
  const t = S.flash[id];
  return t === undefined ? 1 : Math.min(1, (performance.now() - t) / 2600);
};
