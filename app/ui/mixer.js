// Channel strips. Every strip has the same rows in the same order; the row names sit on the left.
import { html, useRef, useEffect } from '../vendor/preact-htm.js';
import { S, set, use, edit, openWindow } from '../store.js';
import { A } from '../audio.js';
import { Icon } from './icons.js';
import { cx, Btn, Fader, Knob, Num, Rename, menu, menuAt, menuHere, drag, dbToPos, posToDb, volText, VOL, Canvas } from './controls.js';
import { onFrame, Meter, tok } from './frame.js';
import { TAPE, colorHex } from '../../src/core/palette.js';
import { EFFECTS, INSTRUMENTS, defaults } from '../../src/core/devices.js';
import { SOUNDS } from '../../src/library/index.js';
import { eqSections } from '../../src/engine/effects.js';
import { biquadCoefs, biquadDb } from '../../src/engine/dsp.js';
import { addEffect, effectMenu, trackMenu, addTrackMenu, addBus } from './actions.js';
import { shown } from './tracks.js';

const PAN = { id: 'pan', label: 'Pan', min: -1, max: 1, def: 0, unit: 'pan' };
const TICKS = [6, 0, -6, -12, -20, -30, -40, -60];

/** Combined response of a chain's EQs, for the thumbnail and the big editor. */
export function eqCurve(sections, freqs, sr = 48000) {
  const cs = sections.map(([t, f, q, g]) => biquadCoefs(t, f, q, g, sr));
  return freqs.map((f) => cs.reduce((s, c) => s + biquadDb(c, f, sr), 0));
}

function EqThumb({ t }) {
  const eq = t.fx.find((f) => f.type === 'eq');
  const open = () => {
    if (eq) openWindow(t.id, eq.id);
    else {
      const id = addEffect(t.id, 'eq', 0);
      openWindow(t.id, id);
    }
  };
  return html`<button type="button" class=${cx('eq-th', !eq && 'none', eq && !eq.on && 'off')} aria-label=${eq ? 'Open EQ' : 'Add an EQ'} data-tip=${eq ? 'Open EQ' : 'Add an EQ'} onClick=${open}>
    ${eq ? html`<${Canvas} deps=${[eq, t.color]} draw=${(g, w, h) => {
      const fr = Array.from({ length: Math.round(w) }, (_, i) => 20 * Math.pow(1000, i / (w - 1)));
      const d = eqCurve(eqSections({ ...defaults('eq'), ...eq.params }), fr);
      const y = (v) => h / 2 - (v / 18) * (h / 2 - 3);
      g.fillStyle = '#ece7dc18';
      g.fillRect(0, Math.round(h / 2), w, 1);
      g.beginPath();
      d.forEach((v, i) => g.lineTo(i, y(v)));
      g.strokeStyle = eq.on ? colorHex(t.color) : tok('i3');
      g.lineWidth = 1.5;
      g.stroke();
      g.lineTo(w, h / 2);
      g.lineTo(0, h / 2);
      g.globalAlpha = 0.2;
      g.fillStyle = g.strokeStyle;
      g.fill();
    }} />` : html`<${Icon} name="plus" size="12" />`}
  </button>`;
}

function GrBar({ id }) {
  const ref = useRef();
  useEffect(() => {
    let last = -1;
    return onFrame(() => {
      const g = Math.min(1, Math.max(0, -(A.meters.get(id)?.gr || 0) / 18));
      if (Math.abs(g - last) < 0.004 || !ref.current) return;
      last = g;
      ref.current.style.transform = `scaleX(${g.toFixed(3)})`;
    });
  }, [id]);
  return html`<div class="gr" data-tip="Gain reduction: how hard the dynamics are working (18 dB full scale)"><i ref=${ref} /></div>`;
}

function Peak({ id }) {
  const ref = useRef();
  useEffect(() => {
    let last = '';
    return onFrame(() => {
      const m = A.meters.get(id);
      const db = m && m.max > 0.00003 ? 20 * Math.log10(m.max) : -Infinity;
      const t = db === -Infinity ? '' : db.toFixed(1);
      if (t !== last && ref.current) {
        ref.current.textContent = last = t;
        ref.current.classList.toggle('over', db > -0.05);
      }
    });
  }, [id]);
  return html`<button type="button" class="pk" ref=${ref} aria-label="Highest peak, click to reset" data-tip="Highest peak. Click to reset" onClick=${() => { for (const m of A.meters.values()) m.max = 0; }}></button>`;
}

function Slot({ t, f, i }) {
  const e = EFFECTS[f.type];
  const flip = () => edit(f.on ? 'bypass' : 'enable', (ed) => ed.setFx(t.id, f.id, { on: !f.on }));
  const remove = () => edit('remove effect', (ed) => { const x = ed.track(t.id); x.fx = x.fx.filter((q) => q.id !== f.id); });
  const move = (to) => edit('reorder effects', (ed) => {
    const x = ed.track(t.id);
    const l = x.fx.filter((q) => q.id !== f.id);
    l.splice(to, 0, f);
    x.fx = l;
  }, { merge: 'fxo' + f.id });
  const down = (ev) => {
    if (ev.button) return;
    let moved = false;
    const i0 = i;
    drag(ev, (_, dy) => {
      if (!moved && Math.abs(dy) < 8) return;
      moved = true;
      const list = S.doc.tracks.find((x) => x.id === t.id).fx;
      const to = Math.min(list.length - 1, Math.max(0, i0 + Math.round(dy / 21)));
      if (list[to].id !== f.id) move(to);
    }, () => !moved && openWindow(t.id, f.id));
  };
  return html`<div class=${cx('slot fx', !f.on && 'off')} onContextMenu=${(ev) => menuHere(ev, [
    { label: 'Open', run: () => openWindow(t.id, f.id) }, { label: f.on ? 'Bypass' : 'Turn on', icon: 'power', run: flip },
    { label: 'Move up', disabled: !i, run: () => move(i - 1) }, { label: 'Move down', disabled: i >= t.fx.length - 1, run: () => move(i + 1) },
    '-', { label: 'Remove', icon: 'trash', danger: true, run: remove },
  ])}>
    <button type="button" class="led" aria-label=${`${e.name} ${f.on ? 'on' : 'off'}`} aria-pressed=${f.on} data-tip=${f.on ? 'Bypass' : 'Turn on'} onClick=${flip}></button>
    <button type="button" class="s-n" onPointerDown=${down} onKeyDown=${(ev) => (ev.key === 'Enter' || ev.key === ' ') && openWindow(t.id, f.id)}>${e.short}</button>
  </div>`;
}

/** Send level: drag across. One row per bus, so rows line up over the whole mixer. */
function Send({ t, bus }) {
  const s = t.sends.find((x) => x.bus === bus.id);
  const on = s && s.on !== false && s.db > -59.5;
  const put = (db) => edit('send', (ed) => {
    const x = ed.track(t.id);
    const have = x.sends.find((q) => q.bus === bus.id);
    if (have) x.sends = x.sends.map((q) => (q === have ? { ...q, db, on: true } : q));
    else x.sends = [...x.sends, { id: ed.uid('s'), bus: bus.id, db, on: true, pre: false }];
  }, { merge: `send/${t.id}/${bus.id}` });
  const p = on ? dbToPos(s.db) : 0;
  const el = useRef();
  const down = (e) => {
    if (e.button) return;
    const w = el.current.clientWidth;
    const r = el.current.getBoundingClientRect();
    let at = on ? p : (e.clientX - r.left) / w;
    if (!on) put(Math.round(posToDb(at) * 10) / 10);
    let last = 0;
    el.current.focus({ preventScroll: true });
    drag(e, (dx, _, ev) => {
      at = Math.min(1, Math.max(0, at + ((dx - last) / w) * (ev.shiftKey ? 0.15 : 1)));
      last = dx;
      put(at < 0.02 ? -60 : Math.round(posToDb(at) * 10) / 10);
    });
  };
  const clear = () => s && edit('remove send', (ed) => { const x = ed.track(t.id); x.sends = x.sends.filter((q) => q !== s); });
  return html`<div ref=${el} class=${cx('send', on && 'on', s?.pre && 'pre')} tabindex="0" role="slider" aria-label=${`Send to ${bus.name}`} aria-valuemin="-60" aria-valuemax="6" aria-valuenow=${on ? s.db : -60} aria-valuetext=${on ? s.db.toFixed(1) + ' dB' : 'off'} data-tip=${`${bus.name}: drag across${s?.pre ? ' (before the fader)' : ''}`}
    onPointerDown=${down} onDblClick=${clear} onContextMenu=${(e) => menuHere(e, [{ label: 'Before the fader', checked: s?.pre, disabled: !s, run: () => edit('send mode', (ed) => { const x = ed.track(t.id); x.sends = x.sends.map((q) => (q.id === s.id ? { ...q, pre: !q.pre } : q)); }) }, { label: 'Turn off', disabled: !s, run: clear }])}
    onKeyDown=${(e) => {
      const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (k) (e.preventDefault(), e.stopPropagation(), put(Math.max(-60, Math.min(6, (on ? s.db : -30) + k))));
    }}><i style=${{ width: p * 100 + '%' }} /><span>${on ? s.db.toFixed(0) : ''}</span></div>`;
}

export function Strip({ id, compact, rows }) {
  const t = use((s) => s.doc.tracks.find((x) => x.id === id));
  const buses = use((s) => s.doc.tracks.filter((x) => x.kind === 'bus'));
  const { sel, rec, flash } = use((s) => ({ sel: s.track === id, rec: s.recording && s.track === id, flash: !!s.flash[id] }));
  if (!t) return null;
  const put = (k, v, merge) => edit(k === 'vol' ? 'volume' : k, (ed) => { ed.track(id)[k] = v; }, { merge: merge && `${k}/${id}` });
  const s = SOUNDS[t.sound];
  const master = t.kind === 'master';
  const n = Math.max(rows ?? 0, t.fx.length + 1);
  const add = (e) => menuAt(e, effectMenu((k) => openWindow(id, addEffect(id, k))));
  const label = t.inst ? (t.inst.type === 'drums' ? s?.name || 'Drums' : s?.name || INSTRUMENTS[t.inst.type].short) : t.kind === 'audio' ? 'Audio' : t.kind === 'bus' ? 'Bus' : 'Output';
  return html`<div class=${cx('strip', sel && !compact && 'sel', compact && 'compact', flash && 'flash', t.kind)} style=${{ '--tape': colorHex(t.color) }} onPointerDown=${() => !compact && S.track !== id && set({ track: id })} onContextMenu=${(e) => !compact && menuHere(e, t.kind === 'master' ? [] : trackMenu(t))}>
    ${t.inst
      ? html`<button type="button" class="slot inst" data-tip=${`Open ${INSTRUMENTS[t.inst.type].name}`} onClick=${() => openWindow(id, 'inst')}>${compact && html`<${Icon} name=${t.icon} size="12" />`}<span>${label}</span></button>`
      : html`<div class="slot inst plain">${compact && html`<${Icon} name=${t.icon} size="12" />`}<span>${label}</span></div>`}
    <${EqThumb} t=${t} />
    <${GrBar} id=${id} />
    <div class="slots" style=${{ height: n * 21 + 'px' }}>
      ${t.fx.map((f, i) => html`<${Slot} key=${f.id} t=${t} f=${f} i=${i} />`)}
      <button type="button" class="slot add" aria-label="Add an effect" data-tip="Add an effect" onClick=${add}><${Icon} name="plus" size="12" /></button>
    </div>
    <div class="sends" style=${{ height: Math.max(1, buses.length) * 19 + 'px' }}>${!master && buses.map((b) => (b.id === id ? html`<div class="send none" />` : html`<${Send} key=${b.id} t=${t} bus=${b} />`))}</div>
    ${master ? html`<div class="slot out plain"><span>Speakers</span></div>` : html`<button type="button" class="slot out" aria-label="Output" data-tip="Where this channel goes" onClick=${(e) => menuAt(e, [{ label: 'Master', checked: (t.out || 'master') === 'master', run: () => put('out', 'master') }, ...buses.filter((b) => b.id !== id).map((b) => ({ label: b.name, checked: t.out === b.id, run: () => put('out', b.id) }))])}><span>${t.out && t.out !== 'master' ? buses.find((b) => b.id === t.out)?.name : 'Master'}</span></button>`}
    <div class="dbs"><${Knob} size=${32} show=${false} spec=${PAN} value=${t.pan} onChange=${(v) => put('pan', v, true)} /><div><${Num} cls="db" spec=${VOL} value=${t.vol} px=${220} fmt=${volText} tip="Volume in dB. Double-click to type" onChange=${(v) => put('vol', Math.round(v * 10) / 10, true)} /><${Peak} id=${id} /></div></div>
    <div class="fm">
      <${Fader} value=${t.vol} label=${`${t.name} volume`} onChange=${(v) => put('vol', v, true)} />
      <div class="scale" aria-hidden="true">${TICKS.map((d) => html`<span style=${{ bottom: `calc(${dbToPos(d)} * (100% - 16px) + 8px)` }}>${d > 0 ? '+' + d : Math.abs(d)}</span>`)}</div>
      <${Meter} id=${id} color=${colorHex(t.color)} w=${11} bars=${2} />
    </div>
    <div class="msr">
      <button type="button" class=${cx('m', t.mute && 'on')} aria-pressed=${t.mute} aria-label="Mute" data-tip="Mute|M" onClick=${() => put('mute', !t.mute)}>M</button>
      ${!master && html`<button type="button" class=${cx('s', t.solo && 'on')} aria-pressed=${t.solo} aria-label="Solo" data-tip="Solo|S. Alt-click for this one only" onClick=${(e) => {
        if (e.altKey) edit('solo', (ed) => { for (const x of [...ed.p.tracks]) if (x.solo !== (x.id === id)) ed.track(x).solo = x.id === id; });
        else put('solo', !t.solo);
      }}>S</button>`}
    </div>
    <div class="tape-n"><${Rename} value=${t.name} onChange=${(v) => put('name', v)} /></div>
  </div>`;
}

export function Mixer() {
  const { tr, bus, master, rows } = use((s) => {
    const l = shown(s.doc);
    const b = s.doc.tracks.filter((t) => t.kind === 'bus');
    return { tr: l.map((t) => t.id).join(), bus: b.map((t) => t.id + '|' + t.name).join(), master: s.doc.tracks.find((t) => t.kind === 'master')?.id, rows: Math.max(3, ...s.doc.tracks.map((t) => t.fx.length + 1)) };
  });
  const phone = use((s) => s.phone);
  const ids = tr ? tr.split(',') : [];
  const buses = bus ? bus.split(',').map((x) => x.split('|')) : [];
  return html`<div class="mixer" style=${{ '--rows': rows, '--buses': Math.max(1, buses.length) }}>
    ${!phone && html`<div class="m-labels" aria-hidden="true"><span class="l-i">Sound</span><span class="l-e">EQ</span><span class="l-g">Dynamics</span><span class="l-f">Effects</span><div class="l-s">${buses.length ? buses.map(([, n]) => html`<span>${n}</span>`) : html`<span>Sends</span>`}</div><span class="l-o">Goes to</span><span class="l-d">Volume</span><span class="l-d2">Peak</span></div>`}
    <div class="m-strips">
      ${ids.map((id) => html`<${Strip} key=${id} id=${id} rows=${rows} />`)}
      <button type="button" class="m-add" aria-label="Add a track" data-tip="Add a track" onClick=${(e) => menuAt(e, addTrackMenu())}><${Icon} name="plus" /></button>
      <span class="m-gap" />
      ${buses.map(([id]) => html`<${Strip} key=${id} id=${id} rows=${rows} />`)}
      <div class="m-master"><${Strip} id=${master} rows=${rows} /></div>
    </div>
  </div>`;
}
export { TAPE, menu, addBus, Btn };
