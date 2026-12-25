// The step editor for drums. Rows are pads; a step's height is its velocity.
import { html, useRef, useState, useLayoutEffect, useMemo } from '../vendor/preact-htm.js';
import { S, set, use, subscribe, edit, regionOf } from '../store.js';
import { beatNow, noteOn, noteOff } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Select, Num, drag, cx, menuHere } from './controls.js';
import { onFrame, tok } from './frame.js';
import { setFont } from './draw.js';
import { colorHex } from '../../src/core/palette.js';
import { barLen } from '../../src/core/project.js';
import { SYNC, formatValue } from '../../src/core/devices.js';
import { euclid } from '../../src/core/music.js';
import { jitter } from '../../src/core/timing.js';
import { resolveKit } from '../../src/engine/drums.js';
import { NoSelection } from './notes.js';

const NAMES = 132;
const LEVEL = { label: 'Pad level', min: -30, max: 12, def: 0, unit: 'dB' };
const SW = { label: 'Swing', min: 0.5, max: 0.75, def: 0.5, unit: '%' };
const HUM = { label: 'Humanize', min: 0, max: 1, def: 0, unit: '%' };

export function Steps() {
  const id = use((s) => s.editing);
  const cur = use((s) => s.doc.tracks.find((t) => t.id === s.track));
  let [t, r] = regionOf(id);
  if (t?.inst?.type !== 'drums' && cur?.inst?.type === 'drums' && cur.regions.length) {
    t = cur;
    r = cur.regions[0];
  }
  if (!r || t.inst?.type !== 'drums') return html`<${NoSelection} what="Select a drum region to program it in steps." />`;
  return html`<${Grid} key=${r.id} id=${r.id} />`;
}

function Grid({ id }) {
  use((s) => regionOf(id)[1]);
  const [t, r] = regionOf(id);
  const pads = useMemo(() => resolveKit(t.inst).pads, [t.inst]);
  const [res, setRes] = useState(() => (r.notes.some((n) => Math.abs(n.s * 4 - Math.round(n.s * 4)) > 0.05 && Math.abs(n.s * 8 - Math.round(n.s * 8)) < 0.05) ? '1/32' : '1/16'));
  const step = SYNC[res];
  const n = Math.max(1, Math.round(r.clip / step));
  const cv = useRef();
  const live = useRef();
  live.current = { t, r, pads, step, n };
  const col = useRef(-1);
  const RH = 23;
  const HEAD = 20;

  const geo = () => {
    const w = cv.current.clientWidth;
    const { n, step } = live.current;
    const per = Math.max(1, Math.round(1 / step)); // steps in a beat
    const gaps = Math.ceil(n / per) - 1;
    const cw = Math.max(9, Math.min(44, (w - 8 - gaps * 5) / n));
    return { w, per, cw, x: (i) => i * cw + Math.floor(i / per) * 5 };
  };
  const paint = () => {
    const c = cv.current;
    const { t, r, pads, step, n } = live.current;
    if (!c || !r) return;
    const d = Math.min(3, devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
      c.width = Math.round(w * d);
      c.height = Math.round(h * d);
    }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const { per, cw, x } = geo();
    const tape = colorHex(t.color);
    const bar = barLen(S.doc);
    setFont(g, 10, 500);
    for (let i = 0; i < n; i += per) {
      const abs = r.start + i * step;
      const br = Math.floor(abs / bar + 1e-6);
      const bt = Math.round(abs - br * bar) + 1;
      g.fillStyle = bt === 1 ? tok('i1') : tok('i3');
      g.fillText(bt === 1 ? `Bar ${br + 1}` : String(bt), x(i) + 1, 13);
    }
    const map = new Map();
    for (const q of r.notes) {
      const i = Math.floor(q.s / step + 0.02);
      const k = q.p * 1000 + i;
      const o = map.get(k);
      if (o) o.c++;
      else map.set(k, { v: q.v, off: q.s / step - i, c: 1 });
    }
    pads.forEach((p, row) => {
      const y = HEAD + row * RH;
      for (let i = 0; i < n; i++) {
        const cx0 = x(i);
        const q = map.get(p.n * 1000 + i);
        const beat = Math.floor(i / per) % 2 === 0;
        g.fillStyle = i === col.current ? '#4d4841' : beat ? '#34312d' : '#2a2825';
        g.fillRect(cx0, y, cw - 1.5, RH - 3);
        if (q) {
          const vh = Math.max(3, (q.v / 127) * (RH - 3));
          g.fillStyle = tape;
          g.globalAlpha = 0.26;
          g.fillRect(cx0, y, cw - 1.5, RH - 3);
          g.globalAlpha = 1;
          if (i === col.current) g.fillStyle = tok('i1');
          if (q.c > 1) {
            const sw = (cw - 1.5 - (q.c - 1)) / q.c;
            for (let k = 0; k < q.c; k++) g.fillRect(cx0 + k * (sw + 1), y + RH - 3 - vh, sw, vh);
          } else if (Math.abs(q.off) > 0.12) g.fillRect(cx0 + (cw - 1.5) * Math.min(0.6, q.off), y + RH - 3 - vh, (cw - 1.5) * 0.4, vh);
          else g.fillRect(cx0, y + RH - 3 - vh, cw - 1.5, vh);
        }
      }
    });
  };
  useLayoutEffect(() => {
    paint();
    const un = subscribe(paint);
    const ro = new ResizeObserver(paint);
    ro.observe(cv.current);
    const stop = onFrame(() => {
      const { r, step } = live.current;
      if (!r) return;
      const b = beatNow();
      const i = S.playing && b >= r.start && b < r.start + r.len ? Math.floor(((b - r.start) % r.clip) / step) : -1;
      if (i !== col.current) {
        col.current = i;
        paint();
      }
    });
    return () => {
      un();
      ro.disconnect();
      stop();
    };
  }, []);
  useLayoutEffect(paint);

  const notes = () => regionOf(id)[1].notes;
  const save = (label, ns, merge) => edit(label, (ed) => ed.setRegion(id, { notes: ns }), { merge: merge && `${merge}/${id}` });
  const inCell = (q, p, i) => q.p === p && Math.floor(q.s / step + 0.02) === i;
  const cell = (e) => {
    const c = cv.current.getBoundingClientRect();
    const mx = e.clientX - c.left;
    const row = Math.floor((e.clientY - c.top - HEAD) / RH);
    const { x, cw } = geo();
    let i = -1;
    for (let k = 0; k < n; k++) if (mx >= x(k) && mx < x(k) + cw) i = k;
    return pads[row] && i >= 0 ? { p: pads[row], i, row } : null;
  };
  const down = (e) => {
    if (e.button) return;
    const c = cell(e);
    if (!c) return;
    const have = notes().find((q) => inCell(q, c.p.n, c.i));
    const v0 = have ? have.v : e.shiftKey ? 122 : 100;
    let mode = null;
    const seen = new Set([c.i]);
    if (!have) {
      save('add step', [...notes(), { p: c.p.n, s: c.i * step, d: step * 0.9, v: v0 }], 'st');
      noteOn(c.p.n, v0, t.id);
      noteOff(c.p.n, t.id);
    }
    drag(e, (dx, dy, ev) => {
      if (!mode) {
        if (Math.abs(dy) > 5 && Math.abs(dy) > Math.abs(dx)) mode = 'vel';
        else if (Math.abs(dx) > 7) mode = 'paint';
        else return;
      }
      if (mode === 'vel') {
        const v = Math.round(Math.min(127, Math.max(1, v0 - dy * 1.3)));
        save('velocity', notes().map((q) => (inCell(q, c.p.n, c.i) ? { ...q, v } : q)), 'st');
      } else {
        const k = cell(ev);
        if (!k || seen.has(k.i)) return;
        seen.add(k.i);
        const cur = notes();
        if (have) save('erase steps', cur.filter((q) => !(inCell(q, c.p.n, k.i) || inCell(q, c.p.n, c.i))), 'st');
        else if (!cur.some((q) => inCell(q, c.p.n, k.i))) save('add steps', [...cur, { p: c.p.n, s: k.i * step, d: step * 0.9, v: v0 }], 'st');
      }
    }, () => {
      if (!mode && have) save('remove step', notes().filter((q) => !inCell(q, c.p.n, c.i)));
    });
  };
  const wheel = (e) => {
    const c = cell(e);
    if (!c || !e.altKey) return;
    e.preventDefault();
    save('velocity', notes().map((q) => (inCell(q, c.p.n, c.i) ? { ...q, v: Math.min(127, Math.max(1, q.v - Math.sign(e.deltaY) * 6)) } : q)), 'st');
  };
  const row = (p, label, make) => save(label, [...notes().filter((q) => q.p !== p.n), ...make()]);
  const every = (p, k, off = 0) => row(p, 'fill row', () => Array.from({ length: Math.ceil((n - off) / k) }, (_, i) => ({ p: p.n, s: (off + i * k) * step, d: step * 0.9, v: i % 2 && k < 4 ? 74 : 100 })));
  const per = Math.round(1 / step);
  const rowMenu = (e, p) => menuHere(e, [
    { head: p.name },
    { label: 'Every beat', run: () => every(p, per) }, { label: 'Every half beat', run: () => every(p, per / 2) }, { label: 'Off-beats', run: () => every(p, per, per / 2) },
    { label: 'Every step', run: () => every(p, 1) }, { label: 'Backbeat', run: () => every(p, per * 2, per) },
    '-',
    ...[3, 5, 7, 9].map((k) => ({ label: `${k} hits, spread evenly`, run: () => row(p, 'spread hits', () => [...euclid(k, 16).repeat(Math.ceil(n / 16)).slice(0, n)].map((c, i) => (c === 'x' ? { p: p.n, s: i * step, d: step * 0.9, v: 100 } : null)).filter(Boolean)) })),
    '-',
    { label: 'Shift right one step', run: () => save('shift row', notes().map((q) => (q.p === p.n ? { ...q, s: (q.s + step) % r.clip } : q))) },
    { label: 'Shift left one step', run: () => save('shift row', notes().map((q) => (q.p === p.n ? { ...q, s: (q.s - step + r.clip) % r.clip } : q))) },
    { label: 'Vary velocity', run: () => save('vary velocity', notes().map((q, i) => (q.p === p.n ? { ...q, v: Math.round(Math.min(127, Math.max(20, q.v + jitter(i, Date.now() % 991) * 22))) } : q))) },
    { label: 'Clear row', icon: 'trash', danger: true, run: () => row(p, 'clear row', () => []) },
  ]);
  const setClip = (bars) => edit('pattern length', (ed) => ed.setRegion(id, (o) => {
    const clip = bars * barLen(ed.p);
    const reps = Math.ceil(clip / o.clip);
    const ns = clip > o.clip ? Array.from({ length: reps }, (_, k) => o.notes.map((q) => ({ ...q, s: q.s + k * o.clip }))).flat().filter((q) => q.s < clip - 1e-6) : o.notes.filter((q) => q.s < clip - 1e-6);
    return { clip, len: Math.max(o.len, clip), notes: ns };
  }));
  const qset = (k, v) => edit(k, (ed) => ed.setRegion(id, (o) => (k === 'humanize' ? { hum: v } : { q: { grid: 'off', amt: 1, swing: 0.5, sgrid: '1/16', ...o.q, [k]: v } })), { merge: k + id });
  const bars = r.clip / barLen(S.doc);
  return html`<div class="steps" style=${{ '--tape': colorHex(t.color) }}>
    <div class="bar">
      <span class="r-title"><i class="chip" />${r.name}</span><span class="quiet r-info">${r.notes.length} hits</span>
      <label class="lab">Length</label><${Select} value=${bars} options=${[...new Set([1, 2, 4, 8, bars])].sort((a, b) => a - b).map((b) => ({ value: b, label: `${+b.toFixed(2)} bar${b === 1 ? '' : 's'}` }))} onChange=${setClip} label="Pattern length" />
      <label class="lab">Step</label><${Select} value=${res} options=${['1/8', '1/16', '1/32', '1/8T', '1/16T']} onChange=${setRes} label="Step size" />
      <span class="sp" />
      <label class="lab">Swing</label><${Num} spec=${SW} value=${r.q?.swing ?? 0.5} onChange=${(v) => qset('swing', v)} />
      <label class="lab">Humanize</label><${Num} spec=${HUM} value=${r.hum || 0} onChange=${(v) => qset('humanize', v)} />
      <${Btn} icon="trash" tip="Clear the whole pattern" onClick=${() => save('clear pattern', [])} />
    </div>
    <div class="steps-box">
      <div class="steps-names" style=${{ width: NAMES + 'px' }}><div class="steps-h" style=${{ height: HEAD + 'px' }}>dB</div>${pads.map((p) => html`<div key=${p.k} class="pad-r" style=${{ height: RH + 'px' }} onContextMenu=${(e) => rowMenu(e, p)}>
        <button type="button" class="pad-n" data-tip="Click to hear" onPointerDown=${(e) => { e.preventDefault(); noteOn(p.n, 110, t.id); noteOff(p.n, t.id); }}>${p.name}</button>
        <${Num} cls="pad-l" spec=${LEVEL} value=${t.inst.pads?.[p.k]?.level || 0} fmt=${(v) => v.toFixed(0)} tip="Pad level, dB" onChange=${(v) => edit('pad level', (ed) => { const x = ed.track(t.id); x.inst = { ...x.inst, pads: { ...x.inst.pads, [p.k]: { ...x.inst.pads?.[p.k], level: Math.round(v * 2) / 2 } } }; }, { merge: `pl${p.k}` })} />
        <button type="button" class="pad-m" aria-label=${`${p.name} row actions`} data-tip="Fill, shift, clear" onClick=${(e) => rowMenu(e, p)}><${Icon} name="more" size="12" /></button>
      </div>`)}</div>
      <canvas ref=${cv} style=${{ height: HEAD + pads.length * RH + 4 + 'px', minWidth: n * 10.5 + 'px' }} onPointerDown=${down} onWheel=${wheel} onContextMenu=${(e) => { const c = cell(e); if (c) rowMenu(e, c.p); }} aria-label="Steps. Click to toggle, drag up and down for velocity, drag across to paint"></canvas>
    </div>
  </div>`;
}
export { set, cx, formatValue };
