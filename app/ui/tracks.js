// The tracks area: headers, ruler, regions, automation.
import { html, useRef, useEffect, useLayoutEffect, useState } from '../vendor/preact-htm.js';
import { S, set, use, subscribe, edit, commit, cmd, snapTo, snapDown, snapStep, trackOf, regionOf, openWindow, toast } from '../store.js';
import { A, beatNow, locate, play, setClick } from '../audio.js';
import { Icon, TRACK_ICONS } from './icons.js';
import { Btn, Select, Slider, Knob, Rename, menu, menuAt, menuHere, drag, cx, posToDb, dbToPos, volText } from './controls.js';
import { onFrame, Meter, tok, flashAge } from './frame.js';
import { grid, region as drawRegion, setFont } from './draw.js';
import { TAPE, colorHex } from '../../src/core/palette.js';
import { barLen, autoSpec, beatToBar, Edit } from '../../src/core/project.js';
import { autoAt, songEnd } from '../../src/core/timing.js';
import { deviceSpec, toNorm, fromNorm, formatValue } from '../../src/core/devices.js';
import { trackMenu, regionMenu, dropOn, dropBeat, addTrackMenu } from './actions.js';
import { reveal, zoomTo, zoomFit, setScroller, scrollerIs, heads, defaultKeys, splitAt } from './view.js';

export const RULER = 46;
const VOLN = { id: 'vol', label: 'Volume', min: 0, max: 1, def: dbToPos(0) };
const PAN = { id: 'pan', label: 'Pan', min: -1, max: 1, def: 0, unit: 'pan' };

export const shown = (doc) => doc.tracks.filter((t) => t.kind === 'inst' || t.kind === 'audio');
const contentBeats = () => Math.max(songEnd(S.doc) + barLen(S.doc) * 12, barLen(S.doc) * 32, S.doc.loop.end + barLen(S.doc) * 4);

// ---------------------------------------------------------------- header
function Head({ id }) {
  const t = use((s) => s.doc.tracks.find((x) => x.id === id));
  const { sel, rec, auto, rowH, phone, flash } = use((s) => ({ sel: s.track === id, rec: s.recording && s.track === id, auto: s.autoView, rowH: s.rowH, phone: s.phone, flash: !!s.flash[id] }));
  if (!t) return null;
  const put = (k, v, merge) => edit(k === 'vol' ? 'volume' : k, (ed) => { ed.track(id)[k] = v; }, { merge: merge && `${k}/${id}` });
  const small = rowH < 52;
  const lanes = laneOptions(t);
  const lane = laneOf(t);
  const reorder = (e) => {
    if (e.button) return;
    let moved = false;
    const list = shown(S.doc);
    const i0 = list.findIndex((x) => x.id === id);
    let i = i0;
    drag(e, (_, dy) => {
      if (Math.abs(dy) < 6 && !moved) return;
      moved = true;
      document.body.classList.add('drag-y');
      const to = Math.min(list.length - 1, Math.max(0, i0 + Math.round(dy / S.rowH)));
      if (to !== i) {
        const by = to - i;
        i = to;
        edit('reorder tracks', (ed) => {
          const T = ed.p.tracks;
          const me = T.find((x) => x.id === id);
          const others = shown(ed.p).filter((x) => x.id !== id);
          const rest = T.filter((x) => x.id !== id);
          const at = to >= others.length ? rest.indexOf(others[others.length - 1]) + 1 : rest.indexOf(others[to]);
          rest.splice(at, 0, me);
          ed.p.tracks = rest;
        }, { merge: 'order' + id });
      }
    }, (ev) => {
      document.body.classList.remove('drag-y');
      if (!moved) lookMenu(ev, t);
    });
  };
  return html`<div class=${cx('head', sel && 'sel', small && 'small', flash && 'flash')} style=${{ height: rowH + 'px', '--tape': colorHex(t.color) }} data-track=${id}
    onPointerDown=${() => S.track !== id && set({ track: id })}
    onContextMenu=${(e) => (set({ track: id }), menuHere(e, trackMenu(t)))}>
    <button type="button" class="tile" aria-label="Icon, colour and order" data-tip="Click for icon and colour, drag to reorder" onPointerDown=${reorder}><${Icon} name=${t.icon} size=${phone ? 14 : 18} /></button>
    <div class="h-main">
      <div class="h-top"><${Rename} cls="h-name" value=${t.name} onChange=${(v) => put('name', v)} /></div>
      ${!phone && !small && html`<div class="h-ctl">
        ${auto && lanes.length
          ? html`<${Select} cls="lane" value=${lane} options=${lanes.map((l) => ({ value: l.path, label: l.label, note: t.auto[l.path] ? '•' : '' }))} onChange=${(p) => set({ lanes: { ...S.lanes, [id]: p } })} label="Automation lane" />
            <${Btn} cls="mini" icon="trash" tip="Clear this lane" disabled=${!t.auto[lane]} onClick=${() => edit('clear automation', (ed) => { const x = ed.track(id); x.auto = { ...x.auto }; delete x.auto[lane]; })} />`
          : html`<${Msr} t=${t} put=${put} rec=${rec} />
            <${Slider} width=${66} spec=${VOLN} value=${dbToPos(t.vol)} tip=${`Volume ${volText(t.vol)} dB`} onChange=${(p) => { const d = Math.round(posToDb(p) * 10) / 10; put('vol', Math.abs(d) < 0.35 ? 0 : d, true); }} />
            <${Knob} size=${20} show=${false} spec=${PAN} value=${t.pan} onChange=${(v) => put('pan', v, true)} />`}
      </div>`}
      ${(phone || small) && html`<div class="h-ctl"><${Msr} t=${t} put=${put} rec=${rec} mini /></div>`}
    </div>
    <${Meter} id=${id} color=${colorHex(t.color)} w=${5} bars=${1} peaks=${false} />
  </div>`;
}
export function Msr({ t, put, rec, mini }) {
  return html`<div class="msr">
    <button type="button" class=${cx('m', t.mute && 'on')} aria-pressed=${t.mute} data-tip="Mute|M" aria-label="Mute" onClick=${(e) => (e.stopPropagation(), put('mute', !t.mute))}>M</button>
    <button type="button" class=${cx('s', t.solo && 'on')} aria-pressed=${t.solo} data-tip="Solo|S. Alt-click for this one only" aria-label="Solo" onClick=${(e) => {
      e.stopPropagation();
      if (e.altKey) edit('solo', (ed) => { for (const x of [...ed.p.tracks]) if (x.solo !== (x.id === t.id)) ed.track(x).solo = x.id === t.id; });
      else put('solo', !t.solo);
    }}>S</button>
    ${!mini && t.kind === 'inst' && html`<button type="button" class=${cx('r', S.track === t.id && 'armed', rec && 'on')} data-tip="Records from the keyboard when selected" aria-label="Record on this track" onClick=${() => set({ track: t.id, keys: S.keys || defaultKeys() })}>R</button>`}
  </div>`;
}

function lookMenu(e, t) {
  const r = document.querySelector(`.head[data-track="${t.id}"] .tile`)?.getBoundingClientRect() || { left: e.clientX, bottom: e.clientY };
  set({ menu: null, look: { track: t.id, x: r.left, y: r.bottom + 4 } });
}
/** Icon and colour picker. */
export function LookPicker() {
  const l = use((s) => s.look);
  const t = use((s) => s.look && s.doc.tracks.find((x) => x.id === s.look.track));
  if (!l || !t) return null;
  const put = (k, v) => edit(k, (ed) => { ed.track(t.id)[k] = v; });
  return html`<div class="menu-back" onPointerDown=${() => set({ look: null })}></div>
    <div class="look" style=${{ left: Math.min(innerWidth - 236, l.x) + 'px', top: Math.min(innerHeight - 200, l.y) + 'px', '--tape': colorHex(t.color) }}>
      <div class="look-c">${Object.entries(TAPE).map(([k, h]) => html`<button type="button" class=${cx(t.color === k && 'on')} style=${{ background: h }} aria-label=${k} data-tip=${k} onClick=${() => put('color', k)}></button>`)}</div>
      <div class="look-i">${TRACK_ICONS.map((k) => html`<button type="button" class=${cx(t.icon === k && 'on')} aria-label=${k} onClick=${() => put('icon', k)}><${Icon} name=${k} size="16" /></button>`)}</div>
    </div>`;
}

// ---------------------------------------------------------------- automation lanes
const laneOf = (t) => (S.lanes?.[t.id] && autoSpec(t, S.lanes[t.id]) ? S.lanes[t.id] : Object.keys(t.auto || {}).find((k) => autoSpec(t, k)) || 'vol');
function laneOptions(t) {
  const out = ['vol', 'pan', ...t.sends.map((s) => `send:${s.id}`)];
  if (t.inst) out.push(...deviceSpec(t.inst.type).params.filter((p) => !p.type).map((p) => `inst:${p.id}`));
  for (const f of t.fx) out.push(...deviceSpec(f.type).params.filter((p) => !p.type).map((p) => `fx:${f.id}:${p.id}`));
  return out.map((path) => ({ path, label: autoSpec(t, path)?.label })).filter((x) => x.label);
}
const laneNorm = (sp, path, v) => (path === 'vol' || path.startsWith('send') ? dbToPos(v) : toNorm(sp, v));
const laneVal = (sp, path, n) => (path === 'vol' || path.startsWith('send') ? Math.round(posToDb(n) * 10) / 10 : fromNorm(sp, n));

// ---------------------------------------------------------------- the area
export function Tracks() {
  const ids = use((s) => shown(s.doc).map((t) => t.id));
  const { zoom, rowH, phone, tool } = use((s) => ({ zoom: s.zoom, rowH: s.rowH, phone: s.phone, tool: s.tool }));
  const beats = use(() => contentBeats());
  const wrap = useRef();
  const lanes = useRef();
  const ruler = useRef();
  const ph = useRef();
  const st = useRef({}); // hover, marquee, drag feedback
  const HEADS = phone ? 104 : 252;

  const size = (c) => {
    const w = c.clientWidth;
    const h = c.clientHeight;
    const d = Math.min(3, devicePixelRatio || 1);
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
      c.width = Math.round(w * d);
      c.height = Math.round(h * d);
    }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    return [g, w, h];
  };

  const paint = () => {
    if (!lanes.current) return;
    const [g, w, h] = size(lanes.current);
    const sc = wrap.current;
    const px = S.zoom;
    const from = sc.scrollLeft / px;
    const top = sc.scrollTop;
    const list = shown(S.doc);
    g.fillStyle = tok('g0');
    g.fillRect(0, 0, w, h);
    const y0 = -top;
    const bottom = Math.min(h, y0 + list.length * S.rowH);
    list.forEach((t, i) => {
      const y = y0 + i * S.rowH;
      if (y > h || y + S.rowH < 0) return;
      g.fillStyle = t.id === S.track ? '#22201d' : tok('g1');
      g.fillRect(0, y, w, S.rowH - 1);
    });
    const lp = S.doc.loop;
    if (bottom > 0) {
      g.save();
      g.beginPath();
      g.rect(0, 0, w, bottom);
      g.clip();
      grid(g, 0, w, bottom, from, px);
      if (lp.on) {
        g.fillStyle = '#5fb0a40b';
        g.fillRect((lp.start - from) * px, 0, (lp.end - lp.start) * px, bottom);
      }
      g.restore();
    }
    list.forEach((t, i) => {
      const y = y0 + i * S.rowH;
      if (y > h || y + S.rowH < 0) return;
      const lane = t.id === S.track ? '#22201d' : tok('g1');
      if (S.autoView) g.globalAlpha = 0.42;
      for (const r of t.regions) {
        const x = (r.start - from) * px;
        const rw = r.len * px;
        if (x > w || x + rw < 0) continue;
        drawRegion(g, t, r, x, y + 2, rw, S.rowH - 5, px, { sel: S.regions.includes(r.id), vw: w, lane });
        const age = flashAge(r.id);
        if (age < 1) {
          g.save();
          g.globalAlpha = 1 - age * age;
          g.strokeStyle = tok('claude');
          g.lineWidth = 2;
          g.strokeRect(x + 1, y + 3, Math.max(4, rw - 2), S.rowH - 7);
          setFont(g, 10, 600);
          const tw = g.measureText('Claude').width + 10;
          g.fillStyle = tok('claude');
          g.fillRect(Math.max(0, x), y + S.rowH - 17, tw, 14);
          g.fillStyle = tok('ink');
          g.fillText('Claude', Math.max(0, x) + 5, y + S.rowH - 6.5);
          g.restore();
        }
      }
      g.globalAlpha = 1;
      if (S.autoView) drawLane(g, t, y, w, from, px);
    });
    const m = st.current.marquee;
    if (m) {
      g.fillStyle = '#ece7dc18';
      g.strokeStyle = '#ece7dc90';
      g.lineWidth = 1;
      const x = Math.min(m.x0, m.x1) - sc.scrollLeft;
      const y = Math.min(m.y0, m.y1) - top;
      g.fillRect(x, y, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      g.strokeRect(x + 0.5, y + 0.5, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    }
    const d = st.current.drop;
    if (d) {
      g.fillStyle = '#ece7dc26';
      g.strokeStyle = tok('i1');
      const y = y0 + Math.min(list.length, d.row) * S.rowH;
      if (d.whole) g.fillRect(0, y, w, S.rowH - 1);
      else {
        const x = (d.beat - from) * px;
        g.fillRect(x, y + 2, Math.max(8, d.len * px), S.rowH - 5);
        g.strokeRect(x + 0.5, y + 2.5, Math.max(8, d.len * px), S.rowH - 5);
      }
    }
    if (!list.length) {
      setFont(g, 13, 500);
      g.fillStyle = tok('i3');
      g.fillText('No tracks yet. Drag a sound in from the browser, or ask Claude for a beat.', 20, 36);
    }
    paintRuler();
  };

  const drawLane = (g, t, y, w, from, px) => {
    const path = laneOf(t);
    const sp = autoSpec(t, path);
    if (!sp) return;
    const a = t.auto[path];
    const H = S.rowH - 14;
    const Y = (v) => y + 6 + (1 - laneNorm(sp, path, v)) * H;
    const col = colorHex(t.color);
    g.save();
    g.beginPath();
    g.rect(0, y, w, S.rowH - 1);
    g.clip();
    g.strokeStyle = col;
    g.lineWidth = 1.75;
    g.setLineDash(a ? [] : [4, 4]);
    g.beginPath();
    if (!a) {
      const v = sp.get(t);
      g.moveTo(0, Y(v));
      g.lineTo(w, Y(v));
      g.stroke();
    } else {
      const pts = a.pts;
      g.moveTo(0, Y(autoAt(pts, from)));
      const step = 3;
      for (let x = 0; x <= w; x += step) g.lineTo(x, Y(autoAt(pts, from + x / px)));
      g.stroke();
      g.lineTo(w, y + S.rowH);
      g.lineTo(0, y + S.rowH);
      g.globalAlpha = 0.14;
      g.fillStyle = col;
      g.fill();
      g.globalAlpha = 1;
      for (const p of pts) {
        const x = (p[0] - from) * px;
        if (x < -6 || x > w + 6) continue;
        g.fillStyle = tok('g0');
        g.beginPath();
        g.rect(x - 3.5, Y(p[1]) - 3.5, 7, 7);
        g.fill();
        g.stroke();
      }
    }
    g.setLineDash([]);
    const h = st.current.lane;
    if (h && h.t === t.id) {
      const v = h.v;
      const text = formatValue({ ...sp, type: undefined }, v);
      setFont(g, 11, 600);
      const tw = g.measureText(text).width + 10;
      const x = Math.min(w - tw - 4, Math.max(4, (h.b - from) * px + 8));
      const yy = Math.min(y + S.rowH - 18, Math.max(y + 2, Y(v) - 20));
      g.fillStyle = tok('i1');
      g.fillRect(x, yy, tw, 16);
      g.fillStyle = tok('ink');
      g.fillText(text, x + 5, yy + 12);
    }
    g.restore();
  };

  const paintRuler = () => {
    const [g, w, h] = size(ruler.current);
    const px = S.zoom;
    const from = wrap.current.scrollLeft / px;
    const bar = barLen(S.doc);
    const X = (b) => (b - from) * px;
    g.fillStyle = tok('g2');
    g.fillRect(0, 0, w, h);
    g.fillStyle = tok('g0');
    g.fillRect(0, 16, w, 9);
    // section flags
    setFont(g, 10, 600);
    const mk = [...S.doc.markers].sort((a, b) => a.at - b.at);
    mk.forEach((m, i) => {
      const x = X(m.at);
      const end = i + 1 < mk.length ? X(mk[i + 1].at) : X(Math.max(songEnd(S.doc), m.at + bar));
      if (x > w || end < 0) return;
      const tw = Math.min(end - x - 1, 1e4);
      g.fillStyle = colorHex(m.color);
      g.fillRect(Math.round(x), 1, Math.max(3, tw), 14);
      if (tw > 14) {
        g.save();
        g.beginPath();
        g.rect(x, 0, tw - 3, 16);
        g.clip();
        g.fillStyle = tok('ink');
        g.fillText(m.name, Math.max(x, 0) + 5, 11.5);
        g.restore();
      }
    });
    // loop bracket
    const lp = S.doc.loop;
    const a = X(lp.start);
    const b = X(lp.end);
    if (b > a) {
      g.fillStyle = lp.on ? tok('loop') : tok('g5');
      g.fillRect(a, 18, b - a, 5);
      g.fillRect(a, 16, 3, 9);
      g.fillRect(b - 3, 16, 3, 9);
    }
    // bars and beats
    const every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * bar * px >= 34) || 128;
    const tick = [0.25, 0.5, 1, bar].find((s) => s * px >= 7);
    if (tick) {
      for (let x = Math.floor(from / tick) * tick; X(x) < w; x += tick) {
        const isBar = Math.abs(x / bar - Math.round(x / bar)) < 1e-6;
        const isBeat = Math.abs(x - Math.round(x)) < 1e-6;
        g.fillStyle = isBar ? tok('i3') : tok('g6');
        const th = isBar ? 0 : isBeat ? 6 : 3;
        g.fillRect(Math.round(X(x)), h - th, 1, th);
      }
    }
    setFont(g, 11, 500);
    const b0 = Math.floor(from / bar / every) * every;
    for (let n = Math.max(0, b0); X(n * bar) < w; n += every) {
      const x = Math.round(X(n * bar));
      const inL = lp.on && n * bar >= lp.start - 1e-6 && n * bar < lp.end - 1e-6;
      g.fillStyle = tok('g6');
      g.fillRect(x, 25, 1, h - 25);
      g.fillStyle = inL ? tok('i1') : tok('i2');
      g.fillText(String(n + 1), x + 5, 38);
    }
    g.fillStyle = tok('g0');
    g.fillRect(0, h - 1, w, 1);
  };

  useLayoutEffect(() => {
    const el = wrap.current;
    setScroller(el);
    paint();
    const un = subscribe(paint);
    const ro = new ResizeObserver(paint);
    ro.observe(wrap.current);
    document.fonts?.ready.then(paint);
    let lastBeat = -1;
    let lastZoom = 0;
    const stop = onFrame(() => {
      const b = beatNow();
      if ((b !== lastBeat || S.zoom !== lastZoom) && ph.current) {
        lastZoom = S.zoom;
        ph.current.style.transform = `translateX(${(Math.max(0, b) * S.zoom).toFixed(2)}px)`;
        if (S.follow && S.playing && !st.current.busy && b > lastBeat) {
          const sc = wrap.current;
          const vw = sc.clientWidth - heads();
          const x = b * S.zoom;
          if (x > sc.scrollLeft + vw - 24 && x < sc.scrollLeft + vw + 200) sc.scrollLeft = x - vw * 0.08;
          else if (x < sc.scrollLeft && lastBeat * S.zoom >= sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 40);
        } else if (S.follow && S.playing && b < lastBeat - 0.5) reveal(b);
        lastBeat = b;
      }
      if (Object.keys(S.flash).length) paint();
    });
    return () => {
      un();
      ro.disconnect();
      stop();
      if (scrollerIs(el)) setScroller(null);
    };
  }, []);

  // ------------------------------------------------------------ pointer work on the lanes
  const where = (e) => {
    const r = lanes.current.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const sc = wrap.current;
    const list = shown(S.doc);
    const row = Math.floor((y + sc.scrollTop) / S.rowH);
    return { x, y, beat: Math.max(0, (x + sc.scrollLeft) / S.zoom), row, t: list[row], cx: x + sc.scrollLeft, cy: y + sc.scrollTop };
  };
  const hit = (w) => {
    if (!w.t) return null;
    const px = S.zoom;
    for (let i = w.t.regions.length - 1; i >= 0; i--) {
      const r = w.t.regions[i];
      const x = w.beat - r.start;
      if (x < 0 || x > r.len) continue;
      const edge = Math.min(8, (r.len * px) / 4);
      const y = (w.cy % S.rowH) / S.rowH;
      if ((r.len - x) * px < edge) return { r, zone: y < 0.45 ? 'loop' : 'end' };
      if (x * px < edge) return { r, zone: 'start' };
      return { r, zone: 'body' };
    }
    return null;
  };
  const lanePoint = (w) => {
    const t = w.t;
    if (!t) return null;
    const path = laneOf(t);
    const sp = autoSpec(t, path);
    const pts = t.auto[path]?.pts || [];
    const H = S.rowH - 14;
    const yy = w.cy - w.row * S.rowH - 6;
    const n = Math.min(1, Math.max(0, 1 - yy / H));
    const i = pts.findIndex((p) => Math.abs(p[0] - w.beat) * S.zoom < 7 && Math.abs(laneNorm(sp, path, p[1]) - n) * H < 9);
    return { t, path, sp, pts, n, i };
  };
  const move = (e) => {
    if (e.buttons) return;
    const w = where(e);
    let c = 'default';
    if (S.autoView) {
      const l = lanePoint(w);
      c = l ? (l.i >= 0 ? 'grab' : 'crosshair') : 'default';
      const v = l && (l.i >= 0 ? l.pts[l.i][1] : null);
      const nl = v === null || !l ? null : { t: l.t.id, b: l.pts[l.i][0], v };
      if (JSON.stringify(nl) !== JSON.stringify(st.current.lane)) {
        st.current.lane = nl;
        paint();
      }
    } else {
      const h = hit(w);
      if (S.tool === 'cut') c = h ? 'col-resize' : 'default';
      else if (S.tool === 'pencil') c = h ? 'pointer' : 'crosshair';
      if (h && S.tool !== 'cut') c = h.zone === 'body' ? (S.tool === 'pencil' ? 'pointer' : 'grab') : h.zone === 'loop' ? 'alias' : 'ew-resize';
    }
    lanes.current.style.cursor = c;
  };

  const laneDown = (e, w) => {
    const l = lanePoint(w);
    if (!l?.sp) return;
    set({ track: l.t.id });
    const { t, path, sp } = l;
    const H = S.rowH - 14;
    if (l.i >= 0 && (e.altKey || e.detail === 2)) {
      edit('delete automation point', (ed) => {
        const x = ed.track(t.id);
        const pts = l.pts.filter((_, k) => k !== l.i);
        x.auto = { ...x.auto };
        if (pts.length) x.auto[path] = { on: true, pts };
        else delete x.auto[path];
      });
      return;
    }
    let pts = l.pts.map((p) => [...p]);
    let me;
    if (l.i >= 0) me = pts[l.i];
    else {
      me = [snapTo(w.beat), laneVal(sp, path, l.n)];
      if (!pts.length && w.beat > 0.5) pts.push([0, sp.get(t)]);
      pts.push(me);
    }
    const y0 = w.cy;
    const n0 = laneNorm(sp, path, me[1]);
    const b0 = me[0];
    const write = () => {
      pts = [...pts].sort((a, b) => a[0] - b[0]);
      edit('automation', (ed) => {
        const x = ed.track(t.id);
        x.auto = { ...x.auto, [path]: { on: true, pts: pts.map((p) => [...p]) } };
      }, { merge: `auto/${t.id}/${path}` });
      st.current.lane = { t: t.id, b: me[0], v: me[1] };
    };
    write();
    lanes.current.style.cursor = 'grabbing';
    drag(e, (dx, dy, ev) => {
      me[0] = Math.max(0, snapTo(b0 + dx / S.zoom, ev.shiftKey ? 0 : snapStep()));
      me[1] = laneVal(sp, path, Math.min(1, Math.max(0, n0 - dy / H)));
      write();
    }, () => {
      st.current.lane = null;
      paint();
    });
  };

  const down = (e) => {
    if (e.button === 1) return;
    const w = where(e);
    if (e.button === 2) return;
    if (S.autoView) {
      laneDown(e, w);
      return;
    }
    const h = hit(w);
    if (w.t && S.track !== w.t.id) set({ track: w.t.id });
    if (S.tool === 'cut') {
      if (h) splitAt(h.r.id, snapTo(w.beat));
      return;
    }
    if (!h) {
      if (S.tool === 'pencil' && w.t?.inst) {
        const s = snapDown(w.beat);
        const step = Math.max(snapStep() || 0.25, 0.25);
        let id = null;
        edit('new region', (ed) => { id = ed.addRegion(w.t.id, { name: w.t.name, start: s, len: Math.max(step, barLen(S.doc)), clip: Math.max(step, barLen(S.doc)), notes: [] }).id; });
        set({ regions: [id], editing: id });
        drag(e, (dx) => {
          const end = Math.max(s + step, snapTo(w.beat + dx / S.zoom));
          if (Math.abs(dx) > 4) edit('new region', (ed) => ed.setRegion(id, { len: end - s, clip: end - s }), { merge: 'mk' + id });
        });
        return;
      }
      // rubber band
      const keep = e.shiftKey ? S.regions : [];
      set({ regions: keep });
      const m = { x0: w.cx, y0: w.cy, x1: w.cx, y1: w.cy };
      drag(e, (dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 4) return;
        m.x1 = m.x0 + dx;
        m.y1 = m.y0 + dy;
        st.current.marquee = m;
        const a = Math.min(m.x0, m.x1) / S.zoom;
        const b = Math.max(m.x0, m.x1) / S.zoom;
        const r0 = Math.floor(Math.min(m.y0, m.y1) / S.rowH);
        const r1 = Math.floor(Math.max(m.y0, m.y1) / S.rowH);
        const got = shown(S.doc).flatMap((t, i) => (i >= r0 && i <= r1 ? t.regions.filter((r) => r.start < b && r.start + r.len > a).map((r) => r.id) : []));
        set({ regions: [...new Set([...keep, ...got])] });
      }, () => {
        st.current.marquee = null;
        paint();
      });
      return;
    }
    const id = h.r.id;
    const already = S.regions.includes(id);
    if (e.shiftKey) {
      set({ regions: already ? S.regions.filter((x) => x !== id) : [...S.regions, id] });
      if (already) return;
    } else if (!already) set({ regions: [id] });
    set({ editing: h.r.asset ? null : id });
    st.current.busy = true;
    const done = () => {
      st.current.busy = false;
      document.body.classList.remove('drag-x', 'drag-g');
    };
    const base = S.doc;
    const px = S.zoom;
    if (h.zone !== 'body') {
      document.body.classList.add('drag-x');
      const r0 = h.r;
      drag(e, (dx, _, ev) => {
        const step = ev.shiftKey ? 0 : snapStep();
        const min = Math.max(0.0625, step || 0.0625);
        if (h.zone === 'start') {
          const s = Math.min(r0.start + r0.len - min, Math.max(0, snapTo(r0.start + dx / px, step)));
          const cut = s - r0.start;
          const sec = (cut * 60) / S.doc.tempo;
          edit('trim', (ed) => {
            if (r0.len > r0.clip + 1e-6) ed.setRegion(id, { ...r0, start: s, len: r0.len - cut });
            else if (r0.asset) ed.setRegion(id, { ...r0, start: s, len: r0.len - cut, clip: r0.clip - cut, offset: Math.max(0, (r0.offset || 0) + sec) });
            else ed.setRegion(id, { ...r0, start: s, len: r0.len - cut, clip: r0.clip - cut, notes: r0.notes.map((n) => ({ ...n, s: n.s - cut })).filter((n) => n.s >= -1e-6) });
          }, { merge: 'trim' + id });
        } else {
          const end = Math.max(r0.start + min, snapTo(r0.start + r0.len + dx / px, step));
          const len = end - r0.start;
          edit(h.zone === 'loop' ? 'loop region' : 'resize', (ed) => ed.setRegion(id, h.zone === 'loop' || r0.len > r0.clip + 1e-6 ? { len } : { len, clip: len }), { merge: 'size' + id });
        }
      }, done);
      return;
    }
    // move, or duplicate with Alt
    let copies = null;
    drag(e, (dx, dy, ev) => {
      if (!copies && Math.abs(dx) < 4 && Math.abs(dy) < 6) return;
      document.body.classList.add('drag-g');
      const list = shown(base);
      const sel = S.regions.length && (copies || S.regions.includes(id)) ? copies?.src || S.regions : [id];
      copies ||= { src: [...sel], dup: ev.altKey, ids: null };
      const step = ev.shiftKey ? 0 : snapStep();
      const db = snapTo(h.r.start + dx / px, step) - h.r.start;
      const rows = Math.round(dy / S.rowH);
      const pairs = copies.src.map((rid) => {
        for (const t of base.tracks) {
          const r = t.regions.find((x) => x.id === rid);
          if (r) return [t, r];
        }
        return null;
      }).filter(Boolean);
      const minS = Math.min(...pairs.map(([, r]) => r.start));
      const shift = Math.max(-minS, db);
      const ed = new Edit(base);
      const ids = [];
      for (const [t, r] of pairs) {
        const i = list.findIndex((x) => x.id === t.id);
        const to = list[Math.min(list.length - 1, Math.max(0, i + rows))];
        const ok = to && to.kind === t.kind ? to : t;
        if (!copies.dup) ed.removeRegion(r.id);
        const n = { ...r, start: r.start + shift };
        const tr = ed.track(ok.id);
        if (copies.dup) ids.push(ed.addRegion(ok.id, n).id);
        else {
          tr.regions = [...tr.regions, n].sort((a, b) => a.start - b.start);
          ids.push(r.id);
        }
      }
      commit(ed.p, copies.dup ? 'duplicate' : 'move', { merge: 'move' + id });
      set({ regions: ids });
      // scroll when pushing against an edge
      const rc = lanes.current.getBoundingClientRect();
      if (ev.clientX > rc.right - 24) wrap.current.scrollLeft += 12;
      else if (ev.clientX < rc.left + 24) wrap.current.scrollLeft -= 12;
    }, done);
  };

  const dbl = (e) => {
    if (S.autoView || S.tool !== 'pointer') return;
    const w = where(e);
    const h = hit(w);
    if (h) {
      if (h.r.asset) return;
      const t = w.t;
      set({ editing: h.r.id, regions: [h.r.id], drawer: t.inst?.type === 'drums' ? 'steps' : 'notes' });
    } else if (w.t?.inst) {
      const bar = barLen(S.doc);
      const s = Math.floor(w.beat / bar) * bar;
      let id;
      edit('new region', (ed) => { id = ed.addRegion(w.t.id, { name: w.t.name, start: s, len: bar, clip: bar, notes: [] }).id; });
      set({ regions: [id], editing: id, drawer: w.t.inst.type === 'drums' ? 'steps' : 'notes' });
    }
  };
  const ctx = (e) => {
    const w = where(e);
    const h = hit(w);
    if (w.t) set({ track: w.t.id });
    if (h) {
      if (!S.regions.includes(h.r.id)) set({ regions: [h.r.id] });
      menuHere(e, regionMenu(w.t, h.r, snapTo(w.beat)));
    } else if (w.t) menuHere(e, trackMenu(w.t, snapDown(w.beat)));
    else menuHere(e, addTrackMenu());
  };
  const wheel = (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const r = lanes.current.getBoundingClientRect();
      zoomTo(S.zoom * Math.exp(-e.deltaY * 0.0045), e.clientX - r.left);
    } else if (e.altKey) {
      e.preventDefault();
      set({ rowH: Math.min(160, Math.max(34, S.rowH - Math.sign(e.deltaY) * 4)) });
    }
  };
  useEffect(() => {
    const el = wrap.current;
    el.addEventListener('wheel', wheel, { passive: false });
    // a selected region can be dragged by touch; anything else scrolls
    const ts = (e) => {
      const p = e.touches[0];
      const w = where(p);
      const h = hit(w);
      if (S.autoView || (h && S.regions.includes(h.r.id))) e.preventDefault();
    };
    lanes.current.addEventListener('touchstart', ts, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  // ------------------------------------------------------------ ruler
  const rulerDown = (e) => {
    if (e.button) return;
    const r = ruler.current.getBoundingClientRect();
    const y = e.clientY - r.top;
    const at = (ev) => Math.max(0, (ev.clientX - r.left + wrap.current.scrollLeft) / S.zoom);
    const b = at(e);
    const bar = barLen(S.doc);
    if (y < 16) {
      const m = [...S.doc.markers].sort((p, q) => p.at - q.at).filter((x) => x.at <= b + 1e-6).pop();
      if (m && b <= Math.max(songEnd(S.doc), m.at + bar)) locate(m.at);
      return;
    }
    if (y < 26) {
      const lp = S.doc.loop;
      const put = (o, merge = 'loop') => edit('loop range', (ed) => { ed.p.loop = { ...ed.p.loop, ...o }; }, { merge });
      const near = (x) => Math.abs(x - b) * S.zoom < 8;
      const step = Math.max(snapStep(), 1);
      if (near(lp.start) || near(lp.end)) {
        const isEnd = near(lp.end);
        drag(e, (_, __, ev) => {
          const v = snapTo(at(ev), step);
          if (isEnd) put({ on: true, end: Math.max(S.doc.loop.start + step, v) });
          else put({ on: true, start: Math.min(S.doc.loop.end - step, v) });
        });
      } else if (b > lp.start && b < lp.end) {
        let moved = false;
        drag(e, (dx) => {
          if (Math.abs(dx) < 4 && !moved) return;
          moved = true;
          const s = Math.max(0, snapTo(lp.start + dx / S.zoom, step));
          put({ start: s, end: s + lp.end - lp.start });
        }, () => !moved && put({ on: !S.doc.loop.on }, null));
      } else {
        const s = snapDown(b, step);
        drag(e, (dx, _, ev) => {
          if (Math.abs(dx) < 4) return;
          const v = snapTo(at(ev), step);
          put({ on: true, start: Math.min(s, v), end: Math.max(s + step, v) });
        });
      }
      return;
    }
    const go = (ev) => locate(snapTo(at(ev), ev.shiftKey ? 0 : Math.min(1, snapStep() || 0)));
    go(e);
    st.current.busy = true;
    drag(e, (_, __, ev) => go(ev), () => (st.current.busy = false));
  };
  const rulerDbl = (e) => {
    const r = ruler.current.getBoundingClientRect();
    const y = e.clientY - r.top;
    const b = Math.max(0, (e.clientX - r.left + wrap.current.scrollLeft) / S.zoom);
    if (y < 16) {
      const bar = barLen(S.doc);
      const at = Math.floor(b / bar) * bar;
      const m = S.doc.markers.find((x) => Math.abs(x.at - at) < 1e-6);
      set({ dialog: { kind: 'marker', at, id: m?.id, name: m?.name || '', color: m?.color || 'chalk' } });
    } else if (y > 26) play(snapDown(b, 1));
  };
  const rulerMove = (e) => {
    const r = ruler.current.getBoundingClientRect();
    const y = e.clientY - r.top;
    const b = (e.clientX - r.left + wrap.current.scrollLeft) / S.zoom;
    const lp = S.doc.loop;
    ruler.current.style.cursor = y < 16 ? 'pointer' : y < 26 ? (Math.abs(b - lp.start) * S.zoom < 8 || Math.abs(b - lp.end) * S.zoom < 8 ? 'ew-resize' : b > lp.start && b < lp.end ? 'grab' : 'crosshair') : 'default';
  };

  // ------------------------------------------------------------ drops from the browser or the desktop
  const over = (e) => {
    const types = [...e.dataTransfer.types];
    if (!types.includes('text/daw') && !types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const w = where(e);
    const d = S.dragging;
    const next = { row: w.row, beat: dropBeat(d?.kind, w.beat), len: d?.len || barLen(S.doc), whole: d && ['patch', 'kit', 'effect'].includes(d.kind) };
    if (JSON.stringify(next) !== JSON.stringify(st.current.drop)) {
      st.current.drop = next;
      paint();
    }
  };
  const drop = (e) => {
    e.preventDefault();
    const w = where(e);
    st.current.drop = null;
    const raw = e.dataTransfer.getData('text/daw');
    dropOn({ item: raw ? JSON.parse(raw) : null, files: [...(e.dataTransfer.files || [])], track: w.t, beat: w.beat });
    paint();
  };

  const H = ids.length * rowH + 72;
  return html`<section class="tracks" aria-label="Tracks">
    <${Bar} />
    <div class="t-scroll" ref=${wrap} onScroll=${paint}>
      <div class="t-inner" style=${{ width: HEADS + beats * zoom + 'px', height: RULER + H + 'px', '--heads': HEADS + 'px' }}>
        <div class="t-ruler">
          <div class="t-corner"><${Btn} icon="plus" cls="add" onClick=${(e) => menuAt(e, addTrackMenu())} tip="Add a track">${!phone && 'Track'}</${Btn}><span class="sp" />${!phone && html`<span class="quiet">${ids.length} track${ids.length === 1 ? '' : 's'}</span>`}</div>
          <canvas ref=${ruler} class="ruler" onPointerDown=${rulerDown} onPointerMove=${rulerMove} onDblClick=${rulerDbl} aria-label="Timeline ruler"></canvas>
        </div>
        <div class="t-body">
          <div class="t-heads">${ids.map((id) => html`<${Head} key=${id} id=${id} />`)}</div>
          <canvas ref=${lanes} class="lanes" onPointerDown=${down} onPointerMove=${move} onDblClick=${dbl} onContextMenu=${ctx} onDragOver=${over} onDragLeave=${() => { st.current.drop = null; paint(); }} onDrop=${drop} aria-label="Regions"></canvas>
        </div>
        <div class="ph" ref=${ph}><i /></div>
      </div>
    </div>
  </section>`;
}

// ---------------------------------------------------------------- toolbar
const SNAPS = [{ value: 'auto', label: 'Auto' }, { value: 'bar', label: 'Bar' }, ...['1/2', '1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'].map((x) => ({ value: x, label: x })), { value: 'off', label: 'Off' }];
export const SNAP_OPTIONS = SNAPS;
const ZX = { id: 'z', label: 'Zoom time', min: 2.5, max: 420, def: 26, curve: 'log' };
const ZY = { id: 'y', label: 'Track height', min: 34, max: 160, def: 64, curve: 'log' };
function Bar() {
  const s = use((x) => ({ tool: x.tool, snap: x.snap, follow: x.follow, auto: x.autoView, zoom: x.zoom, rowH: x.rowH, phone: x.phone }));
  return html`<div class="bar">
    <div class="group">
      <${Btn} icon="pointer" on=${s.tool === 'pointer'} tip="Pointer: select, move, resize|1" onClick=${() => set({ tool: 'pointer' })} />
      <${Btn} icon="pencil" on=${s.tool === 'pencil'} tip="Pencil: draw regions|2" onClick=${() => set({ tool: 'pencil' })} />
      <${Btn} icon="cut" on=${s.tool === 'cut'} tip="Scissors: split regions|3" onClick=${() => set({ tool: 'cut' })} />
    </div>
    <${Btn} icon="auto" on=${s.auto} tip="Show automation|A" onClick=${() => set({ autoView: !s.auto })}>${!s.phone && 'Automation'}</${Btn}>
    <span class="sp" />
    ${!s.phone && html`<label class="lab">Snap</label>`}
    <${Select} value=${s.snap} options=${SNAPS} onChange=${(v) => set({ snap: v })} label="Snap" tip="Grid that edits stick to. Hold Shift to ignore it" />
    <${Btn} icon="follow" on=${s.follow} tip="Follow the playhead" onClick=${() => set({ follow: !s.follow })} />
    <${Btn} icon="fit" tip="Fit the song, or the selection|Z" onClick=${zoomFit} />
    ${!s.phone && html`<div class="zooms"><${Icon} name="zoomy" size="14" /><${Slider} width=${54} spec=${ZY} value=${s.rowH} tip="Track height" onChange=${(v) => set({ rowH: Math.round(v) })} /><${Icon} name="zoomx" size="14" /><${Slider} width=${70} spec=${ZX} value=${s.zoom} tip="Zoom|Ctrl + scroll" onChange=${(v) => zoomTo(v)} /></div>`}
  </div>`;
}
