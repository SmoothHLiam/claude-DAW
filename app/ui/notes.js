// The note editor (piano roll).
import { html, useRef, useState, useEffect, useLayoutEffect } from '../vendor/preact-htm.js';
import { S, set, use, subscribe, edit, regionOf, snapTo, snapDown, snapStep, toast } from '../store.js';
import { A, beatNow, noteOn, noteOff, locate } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Select, Num, Slider, drag, cx, menuHere } from './controls.js';
import { onFrame, tok } from './frame.js';
import { setFont } from './draw.js';
import { SNAP_OPTIONS } from './tracks.js';
import { colorHex } from '../../src/core/palette.js';
import { barLen } from '../../src/core/project.js';
import { inScale, noteName, useFlats, snapToKey } from '../../src/core/music.js';
import { playedNotes, jitter } from '../../src/core/timing.js';

const KEYS = 56;
const TOP = 22;
const VEL = 58;
const VELO = { label: 'Velocity', min: 1, max: 127, def: 96, step: 1 };
const ZX = { label: 'Zoom time', min: 8, max: 480, def: 64, curve: 'log' };
const ZY = { label: 'Note height', min: 8, max: 26, def: 13 };
const black = (p) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

export const NoSelection = ({ what }) => html`<div class="nothing"><p>${what}</p></div>`;

export function Notes() {
  const id = use((s) => s.editing);
  const [t, r] = regionOf(id);
  if (!r) return html`<${NoSelection} what="Double-click a region to edit its notes, or double-click an empty lane to make one." />`;
  return html`<${Roll} key=${id} id=${id} />`;
}

function Roll({ id }) {
  use((s) => regionOf(id)[1]);
  const [, tk] = [0, 0];
  const [t, r] = regionOf(id);
  const { snap, scale, key } = use((s) => ({ snap: s.snap, scale: s.scaleOn !== false, key: s.doc.key }));
  const [tool, setTool] = useState('pointer');
  const [sel, setSel] = useState([]);
  const [zx, setZx] = useState(() => S.rollX || 64);
  const [zy, setZy] = useState(() => S.rollY || 13);
  const box = useRef();
  const cv = useRef();
  const ph = useRef();
  const st = useRef({ heard: new Set() });
  const live = useRef();
  live.current = { t, r, sel, zx, zy, tool, scale };
  const tr = r?.tr || 0;
  S.rollX = zx;
  S.rollY = zy;

  const paint = () => {
    const c = cv.current;
    const b = box.current;
    const { t, r, sel, zx, zy, scale } = live.current;
    if (!c || !r) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const d = Math.min(3, devicePixelRatio || 1);
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
      c.width = Math.round(w * d);
      c.height = Math.round(h * d);
    }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    const ox = KEYS - b.scrollLeft;
    const oy = TOP - b.scrollTop;
    const gb = h - VEL;
    const X = (beat) => ox + beat * zx;
    const Y = (p) => oy + (127 - p) * zy;
    const flats = useFlats(S.doc.key);
    const tape = colorHex(t.color);
    const tr = r.tr || 0;
    g.fillStyle = tok('g1');
    g.fillRect(0, 0, w, h);
    // rows
    const p0 = Math.min(127, Math.floor(127 - (0 - oy + TOP) / zy + 1) + 2);
    for (let p = 127; p >= 0; p--) {
      const y = Y(p);
      if (y > gb || y + zy < TOP) continue;
      const root = (p - S.doc.key.root + 120) % 12 === 0;
      const inn = !scale || inScale(p, S.doc.key);
      g.fillStyle = scale ? (root ? '#322e29' : inn ? '#24221f' : '#151412') : black(p) ? '#1a1816' : '#23211e';
      g.fillRect(KEYS, y, w - KEYS, zy - 1);
    }
    // time grid
    const bar = barLen(S.doc);
    const step = [0.0625, 0.125, 0.25, 0.5, 1, bar].find((s) => s * zx >= 9) || bar;
    for (let x = Math.max(0, Math.floor((KEYS - ox) / zx / step) * step); X(x) < w; x += step) {
      const abs = r.start + x;
      const isBar = Math.abs(abs / bar - Math.round(abs / bar)) < 1e-6;
      const isBeat = Math.abs(abs - Math.round(abs)) < 1e-6;
      g.fillStyle = isBar ? '#ece7dc3a' : isBeat ? '#ece7dc1c' : '#ece7dc0c';
      g.fillRect(Math.round(X(x)), TOP, 1, gb - TOP);
    }
    // outside the loop content
    g.fillStyle = '#0f0e0da8';
    if (X(r.clip) < w) g.fillRect(Math.max(KEYS, X(r.clip)), TOP, w, gb - TOP);
    // where notes actually play once quantise, swing and humanise are applied
    if (r.q || r.hum) {
      g.strokeStyle = '#ece7dc77';
      g.lineWidth = 1;
      for (const n of playedNotes(r)) {
        const o = r.notes[n.i];
        if (Math.abs(n.s - o.s) * zx < 1.5) continue;
        g.strokeRect(X(n.s) + 0.5, Y(n.p) + 0.5, Math.max(2, n.d * zx - 1), zy - 2);
      }
    }
    // notes
    setFont(g, Math.min(11, zy - 3), 600);
    g.textBaseline = 'alphabetic';
    const now = S.playing ? (beatNow() - r.start) % r.clip : -1;
    const inR = S.playing && beatNow() >= r.start && beatNow() < r.start + r.len;
    r.notes.forEach((n, i) => {
      const x = X(n.s);
      const nw = Math.max(3, n.d * zx - 1);
      const y = Y(n.p + tr);
      if (x > w || x + nw < KEYS || y > gb || y + zy < TOP) return;
      const on = sel.includes(i);
      const ring = inR && now >= n.s && now < n.s + n.d;
      g.fillStyle = t.mute || r.mute ? tok('g5') : tape;
      g.fillRect(x, y, nw, zy - 1);
      const soft = (1 - n.v / 127) * 0.5;
      g.fillStyle = `rgba(15,14,13,${soft.toFixed(2)})`;
      g.fillRect(x, y, nw, zy - 1);
      if (on || ring) {
        g.fillStyle = on ? '#ffffff66' : '#ffffff55';
        g.fillRect(x, y, nw, zy - 1);
      }
      if (on) {
        g.strokeStyle = tok('i1');
        g.lineWidth = 1.5;
        g.strokeRect(x + 0.75, y + 0.75, nw - 1.5, zy - 2.5);
      }
      if (zy >= 11 && nw > 24) {
        g.fillStyle = tok('ink');
        g.fillText(noteName(n.p + tr, flats), x + 4, y + zy - 4);
      }
    });
    const m = st.current.marquee;
    if (m) {
      g.fillStyle = '#ece7dc18';
      g.strokeStyle = '#ece7dc90';
      g.lineWidth = 1;
      const a = [Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0)];
      g.fillRect(...a);
      g.strokeRect(...a);
    }
    // velocity lane
    g.fillStyle = tok('g2');
    g.fillRect(0, gb, w, VEL);
    g.fillStyle = tok('g0');
    g.fillRect(0, gb, w, 1);
    r.notes.forEach((n, i) => {
      const x = Math.round(X(n.s));
      if (x < KEYS - 4 || x > w) return;
      const vh = (n.v / 127) * (VEL - 14);
      const on = sel.includes(i);
      g.fillStyle = on ? tok('i1') : tape;
      g.globalAlpha = !sel.length || on ? 1 : 0.45;
      g.fillRect(x, h - 5 - vh, 2, vh);
      g.fillRect(x - 1.5, h - 5 - vh - 2.5, 5, 5);
      g.globalAlpha = 1;
    });
    // keys
    g.fillStyle = tok('g2');
    g.fillRect(0, TOP, KEYS, gb - TOP);
    g.save();
    g.beginPath();
    g.rect(0, TOP, KEYS, gb - TOP);
    g.clip();
    for (let p = 127; p >= 0; p--) {
      const y = Y(p);
      if (y > gb || y + zy < TOP) continue;
      const lit = st.current.key === p;
      const bk = black(p);
      g.fillStyle = lit ? tape : bk ? '#24211e' : '#d8d2c5';
      g.fillRect(bk ? 0 : 0, y, bk ? KEYS - 18 : KEYS - 1, zy - 1);
      if (bk) {
        g.fillStyle = lit ? tape : '#b9b2a5';
        g.fillRect(KEYS - 18, y + (zy - 1) / 2, 17, (zy - 1) / 2);
        g.fillRect(KEYS - 18, y, 17, (zy - 1) / 2);
        g.fillStyle = '#00000022';
        g.fillRect(KEYS - 18, y + (zy - 1) / 2 - 0.5, 17, 1);
      }
      if (p % 12 === 0 || (zy >= 14 && !bk)) {
        setFont(g, Math.min(10, zy - 2), 600);
        g.fillStyle = '#4a453d';
        g.textAlign = 'right';
        g.fillText(noteName(p, flats), KEYS - 5, y + zy - 3.5);
        g.textAlign = 'left';
      }
    }
    g.restore();
    // ruler
    g.fillStyle = tok('g3');
    g.fillRect(0, 0, w, TOP);
    g.save();
    g.beginPath();
    g.rect(KEYS, 0, w - KEYS, TOP);
    g.clip();
    g.fillStyle = tape;
    g.fillRect(X(0), TOP - 4, r.clip * zx, 4);
    setFont(g, 11, 500);
    const every = [1, bar, bar * 2, bar * 4].find((s) => s * zx > 34) || bar * 8;
    for (let x = Math.floor((KEYS - ox) / zx / every) * every; X(x) < w; x += every) {
      if (x < 0) continue;
      const abs = r.start + x;
      const br = Math.floor(abs / bar + 1e-6);
      const bt = Math.round((abs - br * bar) * (S.doc.sig[1] / 4)) + 1;
      g.fillStyle = tok('g6');
      g.fillRect(Math.round(X(x)), 0, 1, TOP);
      g.fillStyle = bt === 1 ? tok('i1') : tok('i3');
      g.fillText(bt === 1 ? String(br + 1) : `${br + 1}.${bt}`, X(x) + 5, 13);
    }
    g.restore();
    g.fillStyle = tok('g3');
    g.fillRect(0, 0, KEYS, TOP);
    g.fillStyle = tok('g0');
    g.fillRect(KEYS - 1, TOP, 1, h);
    void p0;
  };

  const centre = () => {
    const { r, zy } = live.current;
    const b = box.current;
    const ps = r.notes.map((n) => n.p + (r.tr || 0));
    const mid = ps.length ? (Math.min(...ps) + Math.max(...ps)) / 2 : t.inst?.type === 'drums' ? 45 : 62;
    b.scrollTop = Math.max(0, (127 - mid) * zy - (b.clientHeight - TOP - VEL) / 2);
  };
  useLayoutEffect(() => {
    const b = box.current;
    const w = b.clientWidth - KEYS;
    const fit = (w - 16) / r.clip;
    if (fit > 14 && fit < 300) setZx(fit);
    live.current.zx = fit > 14 && fit < 300 ? fit : zx;
    centre();
    paint();
    const un = subscribe(paint);
    const ro = new ResizeObserver(paint);
    ro.observe(b);
    let last = -1;
    const stop = onFrame(() => {
      const { r, zx } = live.current;
      if (!r || !ph.current) return;
      const at = beatNow();
      const inside = at >= r.start && at < r.start + r.len;
      const x = inside ? KEYS + ((at - r.start) % r.clip) * zx : -10;
      if (x !== last) {
        ph.current.style.transform = `translateX(${x.toFixed(2)}px)`;
        ph.current.style.opacity = inside && x - b.scrollLeft >= KEYS ? 1 : 0;
        last = x;
        if (S.playing) paint();
      }
    });
    return () => {
      un();
      ro.disconnect();
      stop();
    };
  }, []);
  useLayoutEffect(paint);

  if (!r) return null;
  const save = (label, notes, merge) => edit(label, (ed) => ed.setRegion(id, { notes }), { merge: merge && `${merge}/${id}` });
  /** normRegion sorts notes, so find the selection again by identity. */
  const saveKeep = (label, notes, picked, merge) => {
    const order = notes.map((n, i) => [n, i]).sort((a, b) => a[0].s - b[0].s || a[0].p - b[0].p);
    save(label, notes, merge);
    setSel(order.map(([, i], k) => (picked.includes(i) ? k : -1)).filter((k) => k >= 0));
  };
  const hear = (p, v = 96) => {
    if (st.current.key === p) return;
    hush();
    st.current.key = p;
    noteOn(p, v, t.id);
    paint();
  };
  const hush = () => {
    if (st.current.key !== undefined && st.current.key !== null) noteOff(st.current.key, t.id);
    st.current.key = null;
    paint();
  };
  const at = (e) => {
    const c = cv.current.getBoundingClientRect();
    const x = e.clientX - c.left;
    const y = e.clientY - c.top;
    const { zx, zy } = live.current;
    return { x, y, h: c.height, beat: (x - KEYS + box.current.scrollLeft) / zx, pitch: Math.min(127, Math.max(0, 127 - Math.floor((y - TOP + box.current.scrollTop) / zy))) };
  };
  const hit = (w) => {
    const { r, zx } = live.current;
    for (let i = r.notes.length - 1; i >= 0; i--) {
      const n = r.notes[i];
      if (n.p + tr !== w.pitch) continue;
      const nw = Math.max(3 / zx, n.d);
      if (w.beat < n.s - 1 / zx || w.beat > n.s + nw) continue;
      const e = Math.min(7, (nw * zx) / 3);
      return { i, n, zone: (n.s + nw - w.beat) * zx < e ? 'end' : (w.beat - n.s) * zx < e && nw * zx > 24 ? 'start' : 'body' };
    }
    return null;
  };
  const grid = () => Math.min(snapStep(zx) || 0, 4) || (S.snap === 'off' ? 0 : 0.25);
  const addAt = (e, w) => {
    const g = grid();
    const s = Math.max(0, snapDown(w.beat, g || 0.0001));
    const d0 = Math.max(g || 0.25, S.noteLen || 0.25);
    const n = { p: w.pitch - tr, s, d: d0, v: S.noteVel || 96 };
    const base = r.notes;
    let d = d0;
    saveKeep('add note', [...base, n], [base.length], 'addn' + s + n.p);
    hear(w.pitch, n.v);
    drag(e, (dx) => {
      if (Math.abs(dx) < 4) return;
      d = Math.max(g || 0.0625, snapTo(w.beat + dx / zx, g) - s);
      saveKeep('add note', [...base, { ...n, d }], [base.length], 'addn' + s + n.p);
    }, () => {
      S.noteLen = d;
      hush();
    });
  };
  const down = (e) => {
    if (e.button) return;
    box.current.focus({ preventScroll: true });
    const w = at(e);
    if (w.y < TOP) {
      const go = (ev) => locate(r.start + Math.max(0, snapTo(at(ev).beat, 0.25)));
      go(e);
      drag(e, (_, __, ev) => go(ev));
      return;
    }
    if (w.y > w.h - VEL) {
      // paint velocities: drag over the stems
      const put = (ev) => {
        const q = at(ev);
        const v = Math.round(Math.min(127, Math.max(1, ((q.h - 5 - q.y) / (VEL - 14)) * 127)));
        const cur = regionOf(id)[1].notes;
        const near = cur.map((n, i) => [Math.abs(n.s - q.beat) * zx, i]).filter(([d, i]) => d < 6 && (!sel.length || sel.includes(i)));
        const ids = near.length ? near.map(([, i]) => i) : [];
        if (ids.length) {
          save('velocity', cur.map((n, i) => (ids.includes(i) ? { ...n, v } : n)), 'vel');
          S.noteVel = v;
        }
      };
      put(e);
      drag(e, (_, __, ev) => put(ev));
      return;
    }
    if (w.x < KEYS) {
      hear(w.pitch);
      drag(e, (_, __, ev) => hear(at(ev).pitch), hush);
      return;
    }
    const h = hit(w);
    if (!h) {
      if (tool === 'pencil') {
        addAt(e, w);
        return;
      }
      const keep = e.shiftKey ? sel : [];
      if (!keep.length) setSel([]);
      const m = { x0: w.x, y0: w.y, x1: w.x, y1: w.y };
      drag(e, (dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 4) return;
        m.x1 = m.x0 + dx;
        m.y1 = m.y0 + dy;
        st.current.marquee = m;
        const b = box.current;
        const a0 = (Math.min(m.x0, m.x1) - KEYS + b.scrollLeft) / zx;
        const a1 = (Math.max(m.x0, m.x1) - KEYS + b.scrollLeft) / zx;
        const hi = 127 - Math.floor((Math.min(m.y0, m.y1) - TOP + b.scrollTop) / zy);
        const lo = 127 - Math.floor((Math.max(m.y0, m.y1) - TOP + b.scrollTop) / zy);
        const got = r.notes.map((n, i) => (n.s < a1 && n.s + n.d > a0 && n.p + tr <= hi && n.p + tr >= lo ? i : -1)).filter((i) => i >= 0);
        setSel([...new Set([...keep, ...got])]);
        paint();
      }, () => {
        st.current.marquee = null;
        paint();
      });
      return;
    }
    if (tool === 'pencil' && h.zone === 'body' && !e.shiftKey) {
      save('delete note', r.notes.filter((_, i) => i !== h.i));
      setSel([]);
      return;
    }
    let s = sel;
    if (e.shiftKey) s = sel.includes(h.i) ? sel.filter((x) => x !== h.i) : [...sel, h.i];
    else if (!sel.includes(h.i)) s = [h.i];
    setSel(s);
    if (!s.includes(h.i)) return;
    const base = r.notes;
    const g = grid();
    hear(h.n.p + tr, h.n.v);
    let moved = false;
    const dup = e.altKey;
    drag(e, (dx, dy, ev) => {
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      const step = ev.shiftKey ? 0 : g;
      if (h.zone === 'body') {
        const db = snapTo(h.n.s + dx / zx, step) - h.n.s;
        const dp = -Math.round(dy / zy);
        const minS = Math.min(...s.map((i) => base[i].s));
        const sh = Math.max(-minS, db);
        const mv = (n) => ({ ...n, s: n.s + sh, p: Math.min(127, Math.max(0, n.p + dp)) });
        if (dup) saveKeep('copy notes', [...base, ...s.map((i) => mv(base[i]))], s.map((_, k) => base.length + k), 'mv');
        else saveKeep('move notes', base.map((n, i) => (s.includes(i) ? mv(n) : n)), s, 'mv');
        hear(h.n.p + tr + dp, h.n.v);
      } else if (h.zone === 'end') {
        const dd = snapTo(h.n.s + h.n.d + dx / zx, step) - (h.n.s + h.n.d);
        saveKeep('resize notes', base.map((n, i) => (s.includes(i) ? { ...n, d: Math.max(step || 0.03, n.d + dd) } : n)), s, 'rs');
        S.noteLen = Math.max(step || 0.03, h.n.d + dd);
      } else {
        const db = Math.min(h.n.d - (step || 0.03), Math.max(-h.n.s, snapTo(h.n.s + dx / zx, step) - h.n.s));
        saveKeep('resize notes', base.map((n, i) => (s.includes(i) ? { ...n, s: Math.max(0, n.s + db), d: Math.max(0.03, n.d - db) } : n)), s, 'rs');
      }
    }, hush);
  };
  const move = (e) => {
    if (e.buttons) return;
    const w = at(e);
    const h = w.x > KEYS && w.y > TOP && w.y < w.h - VEL ? hit(w) : null;
    cv.current.style.cursor = w.y > w.h - VEL ? 'ns-resize' : h ? (h.zone === 'body' ? (tool === 'pencil' ? 'pointer' : 'grab') : 'ew-resize') : tool === 'pencil' && w.x > KEYS ? 'crosshair' : 'default';
  };
  const change = (label, f) => {
    const ids = sel.length ? sel : r.notes.map((_, i) => i);
    saveKeep(label, r.notes.map((n, i) => (ids.includes(i) ? f(n, i) : n)), sel);
  };
  const remove = () => {
    if (!sel.length) return;
    save('delete notes', r.notes.filter((_, i) => !sel.includes(i)));
    setSel([]);
  };
  const ACTIONS = [
    { label: 'Snap to the grid', run: () => change('quantize notes', (n) => ({ ...n, s: snapTo(n.s, grid() || 0.25) })) },
    { label: 'Fit to key', run: () => change('fit to key', (n) => ({ ...n, p: snapToKey(n.p + tr, S.doc.key) - tr })) },
    { label: 'Join up (legato)', run: () => {
      const st0 = [...new Set(r.notes.map((n) => n.s))].sort((a, b) => a - b);
      change('legato', (n) => ({ ...n, d: Math.max(0.05, (st0.find((x) => x > n.s + 0.02) ?? r.clip) - n.s) }));
    } },
    { label: 'Short notes (staccato)', run: () => change('staccato', (n) => ({ ...n, d: Math.max(0.05, n.d * 0.5) })) },
    { label: 'Vary velocity', run: () => change('vary velocity', (n, i) => ({ ...n, v: Math.min(127, Math.max(1, Math.round(n.v + jitter(i, Date.now() % 997) * 14))) })) },
    { label: 'Octave up', key: '⇧↑', run: () => change('octave up', (n) => ({ ...n, p: Math.min(127, n.p + 12) })) },
    { label: 'Octave down', key: '⇧↓', run: () => change('octave down', (n) => ({ ...n, p: Math.max(0, n.p - 12) })) },
    { label: 'Reverse', run: () => {
      const ids = sel.length ? sel : r.notes.map((_, i) => i);
      const a = Math.min(...ids.map((i) => r.notes[i].s));
      const b = Math.max(...ids.map((i) => r.notes[i].s + r.notes[i].d));
      change('reverse', (n) => ({ ...n, s: a + b - n.s - n.d }));
    } },
  ];
  const onKey = (e) => {
    const k = e.key;
    const mod = e.metaKey || e.ctrlKey;
    const eat = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === 'Delete' || k === 'Backspace') {
      eat();
      remove();
    } else if (mod && k.toLowerCase() === 'a') {
      eat();
      setSel(r.notes.map((_, i) => i));
    } else if (mod && k.toLowerCase() === 'c' && sel.length) {
      eat();
      const a = Math.min(...sel.map((i) => r.notes[i].s));
      S.noteClip = sel.map((i) => ({ ...r.notes[i], s: r.notes[i].s - a }));
      toast(`Copied ${sel.length} note${sel.length > 1 ? 's' : ''}`);
    } else if (mod && k.toLowerCase() === 'v' && S.noteClip) {
      eat();
      const s = Math.max(0, snapDown(A.pos - r.start, 0.25)) % r.clip;
      saveKeep('paste notes', [...r.notes, ...S.noteClip.map((n) => ({ ...n, s: n.s + s }))], S.noteClip.map((_, i) => r.notes.length + i));
    } else if (mod && k.toLowerCase() === 'd' && sel.length) {
      eat();
      const a = Math.min(...sel.map((i) => r.notes[i].s));
      const b = Math.max(...sel.map((i) => r.notes[i].s + r.notes[i].d));
      const len = Math.ceil((b - a) * 4 - 0.01) / 4;
      saveKeep('duplicate notes', [...r.notes, ...sel.map((i) => ({ ...r.notes[i], s: r.notes[i].s + len }))], sel.map((_, i) => r.notes.length + i));
    } else if (sel.length && !mod && (k === 'ArrowUp' || k === 'ArrowDown')) {
      eat();
      const d = (k === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
      change('transpose notes', (n) => ({ ...n, p: Math.min(127, Math.max(0, n.p + d)) }));
      const n = r.notes[sel[0]];
      noteOn(n.p + tr + d, n.v, t.id);
      setTimeout(() => noteOff(n.p + tr + d, t.id), 160);
    } else if (sel.length && !mod && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      eat();
      const g = (grid() || 0.0625) * (k === 'ArrowRight' ? 1 : -1);
      change('nudge notes', (n) => ({ ...n, s: Math.max(0, n.s + g) }));
    } else if (k === 'Escape' && sel.length) {
      eat();
      setSel([]);
    }
  };
  const wheel = (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const b = box.current;
      const c = b.getBoundingClientRect();
      const ax = e.clientX - c.left - KEYS;
      const beat = (b.scrollLeft + ax) / live.current.zx;
      const z = Math.min(480, Math.max(8, live.current.zx * Math.exp(-e.deltaY * 0.0045)));
      setZx(z);
      requestAnimationFrame(() => (b.scrollLeft = beat * z - ax));
    }
  };
  useEffect(() => {
    const b = box.current;
    b.addEventListener('wheel', wheel, { passive: false });
    return () => b.removeEventListener('wheel', wheel);
  }, []);
  const one = sel.map((i) => r.notes[i]).filter(Boolean);
  const vel = one.length ? Math.round(one.reduce((a, n) => a + n.v, 0) / one.length) : 0;
  const info = !one.length ? `${r.notes.length} notes` : one.length === 1 ? noteName(one[0].p + tr, useFlats(key)) : `${one.length} notes`;
  return html`<div class="roll" style=${{ '--tape': colorHex(t.color) }}>
    <div class="bar">
      <div class="group"><${Btn} icon="pointer" on=${tool === 'pointer'} tip="Select and move" onClick=${() => setTool('pointer')} /><${Btn} icon="pencil" on=${tool === 'pencil'} tip="Draw and erase notes" onClick=${() => setTool('pencil')} /></div>
      <span class="r-title"><i class="chip" />${r.name}</span>
      <span class="quiet r-info">${info}</span>
      ${one.length > 0 && html`<label class="lab">Velocity</label><${Num} spec=${VELO} value=${vel} onChange=${(v) => change('velocity', (n) => ({ ...n, v: Math.min(127, Math.max(1, n.v + v - vel)) }))} />`}
      <${Btn} icon="more" tip="Change ${sel.length ? 'the selected notes' : 'all notes'}" label="Note actions" onClick=${(e) => menuHere({ preventDefault() {}, stopPropagation() {}, clientX: e.currentTarget.getBoundingClientRect().left, clientY: e.currentTarget.getBoundingClientRect().bottom + 2 }, ACTIONS)} />
      <span class="sp" />
      <${Btn} on=${scale} tip="Shade notes outside the key" onClick=${() => set({ scaleOn: !scale })}>Key</${Btn}>
      <label class="lab">Snap</label><${Select} value=${snap} options=${SNAP_OPTIONS} onChange=${(v) => set({ snap: v })} label="Snap" />
      <div class="zooms"><${Icon} name="zoomy" size="14" /><${Slider} width=${50} spec=${ZY} value=${zy} onChange=${(v) => setZy(Math.round(v))} tip="Note height" /><${Icon} name="zoomx" size="14" /><${Slider} width=${64} spec=${ZX} value=${zx} onChange=${setZx} tip="Zoom|Ctrl + scroll" /></div>
    </div>
    <div class="roll-box" ref=${box} tabindex="0" aria-label=${`Notes of ${r.name}`} onScroll=${paint} onKeyDown=${onKey}>
      <div class="roll-in" style=${{ width: KEYS + Math.max(r.clip, 1) * zx + 80 + 'px', height: TOP + 128 * zy + VEL + 'px' }}>
        <canvas ref=${cv} onPointerDown=${down} onPointerMove=${move} onDblClick=${(e) => { const w = at(e); if (tool === 'pointer' && w.x > KEYS && w.y > TOP && w.y < w.h - VEL) { const h = hit(w); if (h) { save('delete note', r.notes.filter((_, i) => i !== h.i)); setSel([]); } else { const g = grid(); const s = Math.max(0, snapDown(w.beat, g || 0.0001)); saveKeep('add note', [...r.notes, { p: w.pitch - tr, s, d: Math.max(g || 0.25, S.noteLen || 0.25), v: S.noteVel || 96 }], [r.notes.length]); noteOn(w.pitch, 96, t.id); setTimeout(() => noteOff(w.pitch, t.id), 180); } } }}
          onContextMenu=${(e) => { const h = hit(at(e)); if (h && !sel.includes(h.i)) setSel([h.i]); menuHere(e, [...ACTIONS, '-', { label: 'Delete', key: '⌫', icon: 'trash', danger: true, disabled: !sel.length && !h, run: remove }]); }}></canvas>
        <div class="roll-ph" ref=${ph}></div>
      </div>
    </div>
  </div>`;
}
export { cx };
