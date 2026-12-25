// Device panels: the same panel sits in the Sound tab and in floating windows.
import { html, useState, useRef } from '../vendor/preact-htm.js';
import { S, set, use, edit, openWindow, closeWindow, cmd } from '../store.js';
import { A, noteOn, noteOff } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Select, Knob, Num, menuAt, drag, cx } from './controls.js';
import { colorHex, ROLE_COLOR } from '../../src/core/palette.js';
import { INSTRUMENTS, EFFECTS, defaults, coerceTo, SYNC } from '../../src/core/devices.js';
import { SOUNDS, PATCHES, KIT_SOUNDS, SFX, PATCH_CATS, SFX_CATS } from '../../src/library/index.js';
import { resolveKit } from '../../src/engine/drums.js';
import { EqView, FilterView, EnvView, CompView, SatView, DelayView, ReverbView, PumpView, CrushView, AlgoView } from './views.js';
import { SfxEditor } from './sfxedit.js';
import { addEffect, effectMenu, previewSound } from './actions.js';

function Control({ p, v, put, big, track }) {
  if (p.type === 'switch') return html`<button type="button" class=${cx('tog', v && 'on')} aria-pressed=${!!v} data-tip=${p.desc} onClick=${() => put(p.id, !v)}><i />${p.label}</button>`;
  if (p.type === 'track') {
    return html`<div class="sel-c"><span class="k-l">${p.label}</span><${TrackPick} v=${v} put=${(x) => put(p.id, x)} not=${track.id} /></div>`;
  }
  if (p.type === 'pattern') {
    const s = v.replace(/[\s|]/g, '').padEnd(16, '.').slice(0, 16);
    return html`<div class="pat">${[...s].map((c, i) => html`<button type="button" class=${cx(c !== '.' && 'on', c === 'o' && 'half', i % 4 === 0 && 'b')} aria-label=${`Step ${i + 1}`} aria-pressed=${c !== '.'} onClick=${() => put(p.id, s.slice(0, i) + (c === '.' ? 'x' : c === 'x' ? 'o' : '.') + s.slice(i + 1))}></button>`)}</div>`;
  }
  if (p.type === 'enum') {
    const short = p.opts.length <= 5 && p.opts.join('').length < 24;
    if (short) return html`<div class="sel-c"><span class="k-l">${p.label}</span><div class="seg" role="radiogroup" aria-label=${p.label}>${p.opts.map((o) => html`<button type="button" role="radio" aria-checked=${o === v} class=${cx(o === v && 'on')} onClick=${() => put(p.id, o)}>${o}</button>`)}</div></div>`;
    return html`<div class="sel-c"><span class="k-l">${p.label}</span><${Select} value=${v} options=${p.opts} onChange=${(o) => put(p.id, o)} label=${p.label} /></div>`;
  }
  if (p.ui === 'bar') {
    return html`<div class="drawbar" tabindex="0" role="slider" aria-label=${`Drawbar ${p.label}`} aria-valuemin="0" aria-valuemax="8" aria-valuenow=${v} onKeyDown=${(e) => { const k = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (k) { e.preventDefault(); e.stopPropagation(); put(p.id, coerceTo(p, v + k)); } }} onPointerDown=${(e) => { const v0 = v; drag(e, (_, dy) => put(p.id, coerceTo(p, v0 + dy / 9))); }}><i style=${{ height: 8 + v * 9 + 'px' }}><b>${v}</b></i><span class="k-l">${p.label}</span></div>`;
  }
  return html`<${Knob} spec=${p} value=${v} size=${big ? 40 : 32} onChange=${(x) => put(p.id, x)} />`;
}
function TrackPick({ v, put, not }) {
  const ts = use((s) => s.doc.tracks.filter((t) => t.kind !== 'master' && t.id !== not));
  return html`<${Select} value=${v || ''} options=${[{ value: '', label: 'Off' }, ...ts.map((t) => ({ value: t.id, label: t.name }))]} onChange=${put} label="Sidechain source" />`;
}

export function Groups({ spec, p, put, track, skip = [] }) {
  const gs = [];
  for (const q of spec.params) {
    if (skip.includes(q.id)) continue;
    const g = gs[gs.length - 1];
    if (g && g[0] === q.group) g[1].push(q);
    else {
      const old = gs.find((x) => x[0] === q.group);
      if (old) old[1].push(q);
      else gs.push([q.group, [q]]);
    }
  }
  return html`<div class="groups">${gs.map(([n, ps]) => html`<div class=${cx('pg', ps[0].ui === 'bar' && 'bars')} key=${n}><h4>${n}</h4><div class="pg-r">${ps.map((q) => html`<${Control} key=${q.id} p=${q} v=${p[q.id]} put=${put} track=${track} />`)}</div></div>`)}</div>`;
}

function DrumPads({ t, p, put }) {
  const pads = resolveKit(t.inst).pads;
  const [k, setK] = useState('kick');
  const cur = pads.find((x) => x.k === k) || pads[0];
  const o = t.inst.pads?.[cur.k] || {};
  const setPad = (id, v) => edit(`${cur.name} ${id}`, (ed) => {
    const x = ed.track(t.id);
    x.inst = { ...x.inst, pads: { ...x.inst.pads, [cur.k]: { ...x.inst.pads?.[cur.k], [id]: v } } };
  }, { merge: `pad/${t.id}/${cur.k}/${id}` });
  const spec = INSTRUMENTS.drums.padParams;
  const changed = Object.keys(o).some((x) => x !== 'v' && o[x]);
  return html`<div class="drm">
    <div class="pads">${pads.slice(0, 16).map((x) => html`<button type="button" key=${x.k} class=${cx('pad', x.k === cur.k && 'on')} onPointerDown=${(e) => {
      if (e.button) return;
      setK(x.k);
      // hitting a pad lower down plays it harder
      const r = e.currentTarget.getBoundingClientRect();
      noteOn(x.n, Math.round(60 + 64 * ((e.clientY - r.top) / r.height)), t.id);
      noteOff(x.n, t.id);
    }}>${x.name}</button>`)}</div>
    <div class="drm-r">
      <div class="pg"><h4>${cur.name}${changed ? html` <button type="button" class="linkish" onClick=${() => edit('reset pad', (ed) => { const x = ed.track(t.id); const q = { ...x.inst.pads }; const keep = q[cur.k]?.v; delete q[cur.k]; if (keep) q[cur.k] = { v: keep, n: cur.n }; x.inst = { ...x.inst, pads: q }; })}>reset</button>` : ''}</h4><div class="pg-r">${spec.map((q) => html`<${Knob} key=${q.id} spec=${q} value=${o[q.id] ?? q.def} size=${36} onChange=${(v) => setPad(q.id, v)} />`)}</div></div>
      <${Groups} spec=${INSTRUMENTS.drums} p=${p} put=${put} track=${t} />
    </div>
  </div>`;
}

/** Step through the library without leaving the panel. */
function SoundPick({ t }) {
  const s = SOUNDS[t.sound];
  const pool = t.inst.type === 'drums' ? Object.values(KIT_SOUNDS) : t.inst.type === 'sfx' ? Object.values(SFX) : Object.values(PATCHES);
  const go = (d) => {
    const near = s ? pool.filter((x) => x.cat === s.cat) : pool;
    const i = near.findIndex((x) => x.id === t.sound);
    cmd('edit_track', { track: t.id, sound: near[(i + d + near.length) % near.length].id }, 'change sound');
  };
  const cats = t.inst.type === 'drums' ? ['Drums'] : t.inst.type === 'sfx' ? SFX_CATS : PATCH_CATS;
  const open = (e) => menuAt(e, cats.flatMap((c) => [cats.length > 1 && { head: c }, ...pool.filter((x) => x.cat === c).map((x) => ({ label: x.name, checked: x.id === t.sound, color: colorHex(ROLE_COLOR[x.role]), run: () => cmd('edit_track', { track: t.id, sound: x.id }, 'change sound') }))]));
  return html`<div class="pick group"><${Btn} cls="nav prev" icon="right" tip="Previous sound" onClick=${() => go(-1)} /><button type="button" class="btn name" aria-haspopup="menu" onClick=${open}>${s?.name || 'Own sound'}</button><${Btn} cls="nav" icon="right" tip="Next sound" onClick=${() => go(1)} /></div>`;
}

export function Device({ trackId, fx, win }) {
  const t = use((s) => s.doc.tracks.find((x) => x.id === trackId));
  if (!t) return null;
  const inst = fx === 'inst';
  const f = inst ? t.inst : t.fx.find((x) => x.id === fx);
  if (!f) return null;
  const spec = inst ? INSTRUMENTS[f.type] : EFFECTS[f.type];
  const p = { ...defaults(f.type), ...f.params };
  const color = colorHex(t.color);
  const put = (id, v) => {
    const vals = typeof id === 'object' ? id : { [id]: v };
    const clean = Object.fromEntries(Object.entries(vals).map(([k, x]) => [k, coerceTo(spec.params.find((q) => q.id === k), x)]));
    edit(spec.short + ' ' + (spec.params.find((q) => q.id === Object.keys(vals)[0])?.label || '').toLowerCase(), (ed) => {
      const x = ed.track(trackId);
      if (inst) x.inst = { ...x.inst, params: { ...x.inst.params, ...clean } };
      else x.fx = x.fx.map((q) => (q.id === fx ? { ...q, params: { ...q.params, ...clean } } : q));
    }, { merge: `${trackId}/${fx}/${Object.keys(vals).join()}` });
  };
  const on = inst || f.on;
  const flip = () => edit(f.on ? 'bypass' : 'enable', (ed) => ed.setFx(trackId, fx, { on: !f.on }));
  const more = (e) => menuAt(e, [
    { label: 'Reset to defaults', run: () => edit('reset ' + spec.name, (ed) => { const x = ed.track(trackId); if (inst) x.inst = { ...x.inst, params: {}, pads: undefined }; else x.fx = x.fx.map((q) => (q.id === fx ? { ...q, params: {} } : q)); }) },
    !win && { label: 'Open in a window', run: () => openWindow(trackId, fx) },
    !inst && '-', !inst && { label: 'Remove', icon: 'trash', danger: true, run: () => edit('remove effect', (ed) => { const x = ed.track(trackId); x.fx = x.fx.filter((q) => q.id !== fx); }) },
  ]);
  let view = null;
  let body = null;
  const T = f.type;
  if (T === 'eq') view = html`<${EqView} track=${t} p=${p} put=${put} color=${color} />`;
  else if (T === 'filter') view = html`<${FilterView} type=${p.type.replace('hp12', 'hp')} cut=${p.cut} res=${p.res} color=${color} put=${put} />`;
  else if (['comp', 'limiter', 'gate'].includes(T)) view = html`<${CompView} track=${t} p=${p} put=${put} color=${color} kind=${T} />`;
  else if (T === 'sat') view = html`<${SatView} p=${p} color=${color} />`;
  else if (T === 'delay') view = html`<${DelayView} p=${p} color=${color} />`;
  else if (T === 'reverb') view = html`<${ReverbView} p=${p} color=${color} />`;
  else if (T === 'pump') view = html`<${PumpView} p=${p} color=${color} />`;
  else if (T === 'crush') view = html`<${CrushView} p=${p} color=${color} />`;
  else if (T === 'fm') view = html`<${AlgoView} p=${p} color=${color} />`;
  else if (T === 'poly') view = html`<div class="two"><${FilterView} type=${p.ft} cut=${p.cut} res=${p.res} color=${color} put=${put} /><${EnvView} type="poly" color=${color} put=${put} envs=${[{ k: 'a', p, label: 'Amp' }, { k: 'f', p, label: 'Filter' }]} /></div>`;
  if (T === 'drums') body = html`<${DrumPads} t=${t} p=${p} put=${put} />`;
  if (T === 'sfx') {
    body = html`<div><${SfxEditor} layers=${f.layers || []} color=${color} setLayers=${(ls, merge) => edit('edit sound effect', (ed) => { const x = ed.track(trackId); x.inst = { ...x.inst, layers: ls.map((l) => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined))) }; }, { merge: merge && `sfx/${trackId}/${merge}` })}
      onPlay=${() => { noteOff(60, t.id); setTimeout(() => { noteOn(60, 100, t.id); setTimeout(() => noteOff(60, t.id), 60); }, 0); }} /><${Groups} spec=${spec} p=${p} put=${put} track=${t} /></div>`;
  }
  return html`<section class=${cx('dev', 'd-' + T, !on && 'off', win && 'win')} style=${{ '--tape': color }} aria-label=${spec.name}>
    <header data-drag=${win ? 'y' : undefined}>
      ${inst ? html`<span class="d-ic"><${Icon} name=${t.icon} size="14" /></span>` : html`<button type="button" class="led" aria-label=${on ? 'Bypass' : 'Turn on'} aria-pressed=${on} data-tip=${on ? 'Bypass' : 'Turn on'} onClick=${flip}></button>`}
      <b>${spec.name}</b>${win && html`<span class="quiet d-t">${t.name}</span>`}
      ${inst && html`<${SoundPick} t=${t} />`}
      <span class="sp" />
      <button type="button" class="ib" aria-label="More" data-tip="Reset, window, remove" onClick=${more}><${Icon} name="more" size="14" /></button>
      ${win && html`<button type="button" class="ib" aria-label="Close" onClick=${() => closeWindow(win.key)}><${Icon} name="close" size="14" /></button>`}
    </header>
    <div class="d-body">${view}${body || html`<${Groups} spec=${spec} p=${p} put=${put} track=${t} />`}</div>
  </section>`;
}

/** The Sound tab: the selected track's whole chain, left to right. */
export function Rack() {
  const t = use((s) => s.doc.tracks.find((x) => x.id === s.track));
  if (!t) return html`<div class="nothing"><p>Select a track to shape its sound.</p></div>`;
  return html`<div class="rack">
    ${t.inst && html`<${Device} key=${t.id + 'inst'} trackId=${t.id} fx="inst" />`}
    ${t.fx.map((f) => html`<${Device} key=${f.id} trackId=${t.id} fx=${f.id} />`)}
    <button type="button" class="rack-add" onClick=${(e) => menuAt(e, effectMenu((k) => addEffect(t.id, k)))}><${Icon} name="plus" /><span>Effect</span></button>
  </div>`;
}

export function Windows() {
  const ws = use((s) => s.windows);
  return ws.map((w) => html`<${Win} key=${w.key} w=${w} />`);
}
function Win({ w }) {
  const ref = useRef();
  const move = (e) => {
    if (e.button || !e.target.closest('[data-drag]') || e.target.closest('button')) return;
    const { x, y } = w;
    drag(e, (dx, dy) => set({ windows: S.windows.map((q) => (q.key === w.key ? { ...q, x: Math.min(innerWidth - 80, Math.max(-200, x + dx)), y: Math.min(innerHeight - 36, Math.max(0, y + dy)) } : q)) }));
  };
  const front = () => {
    const top = Math.max(...S.windows.map((q) => q.z));
    if (w.z < top) set({ windows: S.windows.map((q) => (q.key === w.key ? { ...q, z: top + 1 } : q)) });
  };
  return html`<div class="float" ref=${ref} style=${{ left: w.x + 'px', top: w.y + 'px', zIndex: 20 + w.z }} onPointerDownCapture=${front} onPointerDown=${move} onKeyDown=${(e) => e.key === 'Escape' && closeWindow(w.key)}><${Device} trackId=${w.track} fx=${w.fx} win=${w} /></div>`;
}
export { A, Num, SYNC, previewSound };
