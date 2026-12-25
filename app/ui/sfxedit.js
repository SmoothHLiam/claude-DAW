// The FX Designer's editor: every layer is a lane you can draw on.
import { html, useRef, useState } from '../vendor/preact-htm.js';
import { S } from '../store.js';
import { A } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Select, Num, Knob, Canvas, drag, cx } from './controls.js';
import { tok, onFrame } from './frame.js';
import { setFont } from './draw.js';
import { sfxLength } from '../../src/engine/sfx.js';
import { MATERIALS } from '../../src/engine/modal.js';

const SRC = [{ head: 'Tones' }, ...['sine', 'tri', 'saw', 'square', 'fm'], { head: 'Noise' }, ...['noise', 'pink', 'brown', 'crackle'], { head: 'Objects' }, ...['hit', 'metal', 'pluck', 'voice']];
const NAME = { sine: 'Sine', tri: 'Triangle', saw: 'Saw', square: 'Square', fm: 'FM', noise: 'White noise', pink: 'Pink noise', brown: 'Brown noise', crackle: 'Crackle', hit: 'Struck object', metal: 'Metal buzz', pluck: 'String', voice: 'Voice' };
const tonal = (s) => !['noise', 'pink', 'brown'].includes(s);
const CURVES = { amp: { label: 'Loudness', lo: 0, hi: 1, def: 1 }, freq: { label: 'Pitch', lo: 20, hi: 12000, log: true, def: 440 }, filter: { label: 'Filter', lo: 30, hi: 16000, log: true, def: 2000 }, pan: { label: 'Pan', lo: -1, hi: 1, def: 0 } };
const P = (label, min, max, def, o = {}) => ({ label, min, max, def, ...o });
const LH = 58;

const get = (l, k) => (k === 'filter' ? l.filter?.freq : l[k]);
const asPts = (l, k) => {
  const v = get(l, k);
  if (Array.isArray(v)) return v;
  if (k === 'amp') return [[0, 1], [0.3, 0]];
  return [[0, v ?? CURVES[k].def]];
};
const lenOf = (l) => {
  const a = asPts(l, 'amp');
  return a[a.length - 1][0];
};
const norm = (k, v) => {
  const c = CURVES[k];
  return c.log ? Math.log(Math.max(c.lo, v) / c.lo) / Math.log(c.hi / c.lo) : (v - c.lo) / (c.hi - c.lo);
};
const denorm = (k, n) => {
  const c = CURVES[k];
  n = Math.min(1, Math.max(0, n));
  return c.log ? c.lo * Math.pow(c.hi / c.lo, n) : c.lo + n * (c.hi - c.lo);
};
const say = (k, v) => (k === 'amp' ? Math.round(v * 100) + '%' : k === 'pan' ? (Math.abs(v) < 0.02 ? 'centre' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100)) : v >= 1000 ? (v / 1000).toFixed(2) + ' kHz' : Math.round(v) + ' Hz');
const r4 = (x) => Math.round(x * 10000) / 10000;

function Lane({ l, i, span, curve, color, sel, put, pick }) {
  const ref = useRef();
  const [hot, setHot] = useState(null);
  const c = l.src === 'crackle' && curve === 'freq' ? 'freq' : curve;
  const has = c !== 'filter' || l.filter;
  const usable = has && (c !== 'freq' || tonal(l.src));
  const pts = usable ? asPts(l, c) : [];
  const X = (t, w) => 4 + (((l.at || 0) + t) / span) * (w - 8);
  const Y = (v, h) => h - 5 - norm(c, v) * (h - 10);
  const draw = (g, w, h) => {
    g.fillStyle = sel ? '#1c1a18' : tok('g0');
    g.fillRect(0, 0, w, h);
    const st = [0.01, 0.05, 0.1, 0.5, 1, 2, 5].find((s) => (s / span) * w > 34) || 10;
    for (let t = 0; t < span; t += st) {
      g.fillStyle = '#ece7dc0e';
      g.fillRect(4 + (t / span) * (w - 8), 0, 1, h);
    }
    const A0 = asPts(l, 'amp');
    const reps = l.rep ? Math.min(60, l.rep.n || 1) : 1;
    for (let r = reps - 1; r >= 0; r--) {
      const off = r * (l.rep?.every || 0);
      g.beginPath();
      g.moveTo(X(off + A0[0][0], w), h - 4);
      for (const [t, v] of A0) g.lineTo(X(off + t, w), h - 4 - v * (h - 9));
      g.lineTo(X(off + A0[A0.length - 1][0], w), h - 4);
      g.globalAlpha = l.off ? 0.12 : r ? 0.16 : c === 'amp' ? 0.42 : 0.24;
      g.fillStyle = color;
      g.fill();
      g.globalAlpha = 1;
    }
    if (usable) {
      const end = Math.max(lenOf(l), pts[pts.length - 1][0]);
      g.beginPath();
      g.moveTo(X(0, w), Y(pts[0][1], h));
      for (const [t, v] of pts) g.lineTo(X(t, w), Y(v, h));
      g.lineTo(X(end, w), Y(pts[pts.length - 1][1], h));
      g.strokeStyle = l.off ? tok('g6') : c === 'amp' ? color : tok('i1');
      g.lineWidth = 1.75;
      g.stroke();
      pts.forEach(([t, v], k) => {
        g.fillStyle = hot === k ? '#fff' : tok('i1');
        g.fillRect(X(t, w) - 3.5, Y(v, h) - 3.5, 7, 7);
      });
      if (hot !== null && pts[hot]) {
        const s = `${pts[hot][0] < 1 ? Math.round(pts[hot][0] * 1000) + ' ms' : pts[hot][0].toFixed(2) + ' s'}  ${say(c, pts[hot][1])}`;
        setFont(g, 10.5, 600);
        const tw = g.measureText(s).width + 10;
        const x = Math.min(w - tw - 2, Math.max(2, X(pts[hot][0], w) + 8));
        const y = Y(pts[hot][1], h) > h / 2 ? 3 : h - 19;
        g.fillStyle = tok('i1');
        g.fillRect(x, y, tw, 16);
        g.fillStyle = tok('ink');
        g.fillText(s, x + 5, y + 12);
      }
    } else {
      setFont(g, 11, 500);
      g.fillStyle = tok('i3');
      g.fillText(c === 'filter' ? 'No filter. Double-click to add one.' : 'This source has no pitch.', 10, h / 2 + 4);
    }
  };
  const write = (p, merge) => {
    const v = p.length === 1 && c !== 'amp' ? r4(p[0][1]) : p.map(([t, x]) => [r4(t), r4(x)]);
    put(i, c === 'filter' ? { filter: { type: 'lp', q: 0.8, ...l.filter, freq: v } } : { [c]: v }, merge);
  };
  const near = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let k = null;
    let d = 10;
    pts.forEach(([t, v], q) => {
      const z = Math.hypot(X(t, r.width) - x, Y(v, r.height) - y);
      if (z < d) {
        d = z;
        k = q;
      }
    });
    return { k, x, y, r };
  };
  const down = (e) => {
    pick(i);
    const { k, r } = near(e);
    const sec = span / (r.width - 8);
    if (k === null) {
      const at0 = l.at || 0;
      drag(e, (dx) => put(i, { at: Math.max(0, r4(at0 + dx * sec)) }, 'at'));
      return;
    }
    if (e.altKey && pts.length > (c === 'amp' ? 2 : 1)) {
      write(pts.filter((_, q) => q !== k));
      setHot(null);
      return;
    }
    const p0 = pts[k];
    const n0 = norm(c, p0[1]);
    drag(e, (dx, dy) => {
      const lo = k ? pts[k - 1][0] + 0.0005 : 0;
      const hi = k < pts.length - 1 ? pts[k + 1][0] - 0.0005 : 60;
      const t = k === 0 ? pts[0][0] : Math.min(hi, Math.max(lo, p0[0] + dx * sec));
      write(pts.map((q, z) => (z === k ? [t, denorm(c, n0 - dy / (r.height - 10))] : q)), 'pt' + k);
      setHot(k);
    });
  };
  const dbl = (e) => {
    const { k, x, y, r } = near(e);
    if (!usable) {
      if (c === 'filter') write([[0, 2000]]);
      return;
    }
    if (k !== null) {
      if (pts.length > (c === 'amp' ? 2 : 1)) write(pts.filter((_, q) => q !== k));
      return;
    }
    const t = Math.max(0, ((x - 4) / (r.width - 8)) * span - (l.at || 0));
    write([...pts, [t, denorm(c, (r.height - 5 - y) / (r.height - 10))]].sort((a, b) => a[0] - b[0]));
  };
  return html`<div class="lane-c" ref=${ref} onPointerDown=${down} onDblClick=${dbl} onPointerMove=${(e) => !e.buttons && setHot(near(e).k)} onPointerLeave=${() => setHot(null)}><${Canvas} draw=${draw} deps=${[l, span, curve, sel, hot, color]} /></div>`;
}

/** Small random changes to every number: a relative of the sound, not a stranger. */
export function mutate(layers, amount = 0.22) {
  const j = (a) => 1 + (Math.random() * 2 - 1) * a;
  const cv = (v, a, lo, hi) => (Array.isArray(v) ? v.map(([t, x], k) => [r4(k ? t * j(amount * 0.5) : t), Math.min(hi, Math.max(lo, r4(x * j(a))))]).sort((p, q) => p[0] - q[0]) : v === undefined ? v : Math.min(hi, Math.max(lo, r4(v * j(a)))));
  return layers.map((l) => {
    const k = j(amount * 0.8);
    const f = Array.isArray(l.freq) ? l.freq.map(([t, x]) => [t, r4(x * k * j(amount * 0.4))]) : l.freq && r4(l.freq * k);
    return {
      ...l,
      ...(l.amp && { amp: l.amp.map(([t, v], q) => [r4(q ? t * j(amount * 0.6) : t), v === 0 || v === 1 ? v : Math.min(1, r4(v * j(amount)))]).sort((a, b) => a[0] - b[0]) }),
      ...(f && { freq: f }), ...(l.at && { at: r4(l.at * j(amount * 0.5)) }),
      ...(l.filter && { filter: { ...l.filter, freq: cv(l.filter.freq, amount * 1.4, 20, 18000), q: l.filter.q && r4(l.filter.q * j(amount)) } }),
      ...(l.fm && { fm: { ratio: r4((l.fm.ratio || 1.4) * j(amount * 0.5)), amt: cv(l.fm.amt, amount, 0, 40) } }),
      ...(l.rep && { rep: { ...l.rep, every: r4(l.rep.every * j(amount * 0.6)) } }),
    };
  });
}

export function SfxEditor({ layers, color, setLayers, onPlay }) {
  const [curve, setCurve] = useState('amp');
  const [sel, setSel] = useState(0);
  const total = Math.max(0.05, sfxLength(layers));
  const span = total * 1.06;
  const put = (i, ch, merge) => setLayers(layers.map((l, k) => (k === i ? { ...l, ...ch } : l)), merge && `${merge}${i}`);
  const l = layers[Math.min(sel, layers.length - 1)];
  const i = Math.min(sel, layers.length - 1);
  const sub = (k, def, ch, merge) => put(i, { [k]: { ...def, ...l[k], ...ch } }, merge || k);
  const add = (src) => {
    setLayers([...layers, { src, amp: [[0, 0.8], [Math.max(0.12, total * 0.6), 0]], ...(tonal(src) ? { freq: src === 'crackle' ? 60 : 330 } : { filter: { type: 'bp', freq: 2000, q: 1 } }), ...(src === 'hit' ? { mat: 'metal' } : {}) }]);
    setSel(layers.length);
  };
  return html`<div class="sfx">
    <div class="sfx-bar">
      <div class="group">${Object.entries(CURVES).map(([k, c]) => html`<${Btn} on=${curve === k} onClick=${() => setCurve(k)} tip=${`Show and draw ${c.label.toLowerCase()} over time`}>${c.label}</${Btn}>`)}</div>
      <span class="quiet">${total < 1 ? Math.round(total * 1000) + ' ms' : total.toFixed(2) + ' s'}</span><span class="sp" />
      <${Btn} icon="dice" tip="Make a close relative of this sound" onClick=${() => { setLayers(mutate(layers)); onPlay?.(); }}>Vary</${Btn}>
      <${Btn} icon="play" tip="Hear it" onClick=${onPlay} label="Hear it" />
    </div>
    <div class="sfx-lanes">${layers.map((q, k) => html`<div key=${k} class=${cx('lay', k === i && 'sel', q.off && 'off')} style=${{ height: LH + 'px' }}>
      <div class="lay-h" onPointerDown=${() => setSel(k)}>
        <button type="button" class="led" aria-pressed=${!q.off} aria-label="Layer on or off" data-tip=${q.off ? 'Turn on' : 'Turn off'} onClick=${() => put(k, { off: !q.off })}></button>
        <div><${Select} value=${q.src} options=${SRC.map((s) => (s.head ? s : { value: s, label: NAME[s] }))} onChange=${(v) => put(k, { src: v })} label="Source" />
        <div class="lay-g"><span class="quiet">Gain</span><${Num} spec=${P('Gain', -48, 18, 0, { unit: 'dB' })} value=${q.gain || 0} onChange=${(v) => put(k, { gain: Math.round(v * 10) / 10 }, 'gain')} /></div></div>
        <button type="button" class="x" aria-label="Remove layer" data-tip="Remove layer" disabled=${layers.length < 2} onClick=${() => { setLayers(layers.filter((_, z) => z !== k)); setSel(Math.max(0, k - 1)); }}><${Icon} name="close" size="12" /></button>
      </div>
      <${Lane} l=${q} i=${k} span=${span} curve=${curve} color=${color} sel=${k === i} put=${put} pick=${setSel} />
    </div>`)}
      ${layers.length < 24 && html`<div class="lay-add"><${Select} value="" options=${SRC.map((s) => (s.head ? s : { value: s, label: NAME[s] }))} onChange=${add} format=${() => 'Add a layer'} label="Add a layer" /><span class="quiet">Drag a lane to move it in time. Double-click to add or remove a point.</span></div>`}
    </div>
    ${l && html`<div class="sfx-det">
      <div class="pg"><h4>Filter</h4><div class="pg-r"><${Select} value=${l.filter?.type || 'off'} options=${[{ value: 'off', label: 'Off' }, { value: 'lp', label: 'Low-pass' }, { value: 'lp24', label: 'Low-pass steep' }, { value: 'hp', label: 'High-pass' }, { value: 'hp24', label: 'High-pass steep' }, { value: 'bp', label: 'Band' }]} onChange=${(v) => (v === 'off' ? put(i, { filter: undefined }) : sub('filter', { freq: 2000, q: 0.8 }, { type: v }))} label="Filter type" />${l.filter && html`<${Knob} spec=${P('Reso', 0.3, 20, 0.8, { curve: 'log' })} value=${l.filter.q ?? 0.8} onChange=${(q) => sub('filter', {}, { q: r4(q) })} />`}</div></div>
      ${l.src === 'hit' && html`<div class="pg"><h4>Object</h4><div class="pg-r"><${Select} value=${l.mat || 'metal'} options=${Object.keys(MATERIALS)} onChange=${(v) => put(i, { mat: v })} label="Material" /><${Knob} spec=${P('Ring', 0.02, 5, 1, { unit: 'x', curve: 'log' })} value=${l.decay ?? 1} onChange=${(v) => put(i, { decay: r4(v) }, 'dec')} /></div></div>`}
      ${l.src === 'voice' && html`<div class="pg"><h4>Mouth</h4><div class="pg-r"><${Knob} spec=${P('Vowel', 0, 4, 0)} value=${Array.isArray(l.vowel) ? l.vowel[0][1] : l.vowel || 0} onChange=${(v) => put(i, { vowel: r4(v) }, 'vow')} tip="a e i o u" /></div></div>`}
      ${['sine', 'tri', 'saw', 'square', 'fm'].includes(l.src) && html`<div class="pg"><h4>FM</h4><div class="pg-r"><${Knob} spec=${P('Amount', 0, 20, 0)} value=${Array.isArray(l.fm?.amt) ? l.fm.amt[0][1] : l.fm?.amt ?? (l.src === 'fm' ? 3 : 0)} onChange=${(v) => (v < 0.02 && l.src !== 'fm' ? put(i, { fm: undefined }, 'fm') : sub('fm', { ratio: 1.41 }, { amt: r4(v) }))} /><${Knob} spec=${P('Ratio', 0.1, 12, 1.41, { unit: 'x', curve: 'log' })} value=${l.fm?.ratio ?? 1.41} onChange=${(v) => sub('fm', { amt: 2 }, { ratio: r4(v) })} /></div></div>
        <div class="pg"><h4>Thicken</h4><div class="pg-r"><${Knob} spec=${P('Voices', 1, 5, 1, { step: 1 })} value=${l.uni || 1} onChange=${(v) => put(i, { uni: v }, 'uni')} /><${Knob} spec=${P('Detune', 0, 80, 15, { unit: 'ct' })} value=${l.det ?? 15} onChange=${(v) => put(i, { det: Math.round(v) }, 'det')} /></div></div>`}
      <div class="pg"><h4>Wobble</h4><div class="pg-r"><${Knob} spec=${P('Pitch', 0, 24, 0, { unit: 'st', curve: 'sq' })} value=${l.vib?.depth || 0} onChange=${(v) => (v < 0.01 ? put(i, { vib: undefined }, 'vib') : sub('vib', { rate: 7 }, { depth: r4(v) }))} /><${Knob} spec=${P('Rate', 0.2, 80, 7, { unit: 'Hz', curve: 'log' })} value=${l.vib?.rate ?? 7} onChange=${(v) => sub('vib', { depth: 0.5 }, { rate: r4(v) })} /><${Knob} spec=${P('Volume', 0, 1, 0, { unit: '%' })} value=${l.trem?.depth || 0} onChange=${(v) => (v < 0.01 ? put(i, { trem: undefined }, 'trem') : sub('trem', { rate: 9 }, { depth: r4(v) }))} /><${Knob} spec=${P('Rate', 0.2, 120, 9, { unit: 'Hz', curve: 'log' })} value=${l.trem?.rate ?? 9} onChange=${(v) => sub('trem', { depth: 0.5 }, { rate: r4(v) })} /></div></div>
      <div class="pg"><h4>Dirt</h4><div class="pg-r"><${Knob} spec=${P('Drive', 0, 1, 0, { unit: '%' })} value=${l.drive || 0} onChange=${(v) => put(i, { drive: r4(v) }, 'drv')} /><${Knob} spec=${P('Bits', 1, 16, 16, { step: 1 })} value=${l.crush?.bits ?? 16} onChange=${(v) => (v >= 16 ? put(i, { crush: undefined }, 'crush') : sub('crush', { rate: 14000 }, { bits: v }))} /><${Knob} spec=${P('Rate', 400, 48000, 48000, { unit: 'Hz', curve: 'log' })} value=${l.crush?.rate ?? 48000} onChange=${(v) => sub('crush', { bits: 12 }, { rate: Math.round(v) })} /></div></div>
      <div class="pg"><h4>Repeat</h4><div class="pg-r"><${Knob} spec=${P('Times', 1, 60, 1, { step: 1 })} value=${l.rep?.n || 1} onChange=${(v) => (v <= 1 ? put(i, { rep: undefined }, 'rep') : sub('rep', { every: 0.08 }, { n: v }))} /><${Knob} spec=${P('Every', 0.004, 2, 0.08, { unit: 's', curve: 'log' })} value=${l.rep?.every ?? 0.08} onChange=${(v) => sub('rep', { n: 4 }, { every: r4(v) })} /><${Knob} spec=${P('Fade', -12, 3, 0, { unit: 'dB' })} value=${l.rep?.gain || 0} onChange=${(v) => sub('rep', { n: 4, every: 0.08 }, { gain: r4(v) })} /><${Knob} spec=${P('Climb', -12, 12, 0, { unit: 'st' })} value=${l.rep?.pitch || 0} onChange=${(v) => sub('rep', { n: 4, every: 0.08 }, { pitch: r4(v) })} /><${Knob} spec=${P('Scatter', 0, 24, 0, { unit: 'st' })} value=${l.rep?.scatter || 0} onChange=${(v) => sub('rep', { n: 4, every: 0.08 }, { scatter: r4(v), jitter: v > 0 ? l.rep?.jitter || 0.5 : l.rep?.jitter })} /></div></div>
    </div>`}
  </div>`;
}
export { S, A, onFrame };
