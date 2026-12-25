// The inspector: the selected region, the selected track, and its channel next to the output.
import { html, useState } from '../vendor/preact-htm.js';
import { S, set, use, edit } from '../store.js';
import { cx, Num, Select, Rename, Btn } from './controls.js';
import { Icon } from './icons.js';
import { colorHex } from '../../src/core/palette.js';
import { barLen, barToBeat, beatToBar } from '../../src/core/project.js';
import { GRIDS } from '../../src/core/timing.js';
import { EFFECTS, INSTRUMENTS } from '../../src/core/devices.js';
import { SOUNDS } from '../../src/library/index.js';
import { Strip } from './mixer.js';
import { setRegions } from './actions.js';

export const Row = ({ label, children, tip }) => html`<div class="row-f" data-tip=${tip}><span class="r-l">${label}</span><span class="r-v">${children}</span></div>`;
const N = (label, min, max, def, o = {}) => ({ label, min, max, def, ...o });
const mixed = (xs) => (xs.every((x) => x === xs[0]) ? xs[0] : undefined);

function RegionBox() {
  const rs = use((s) => s.regions.map((id) => s.doc.tracks.flatMap((t) => t.regions).find((r) => r.id === id)).filter(Boolean));
  const doc = use((s) => s.doc);
  if (!rs.length) return html`<div class="box quiet-box">Select a region to change its timing and feel.</div>`;
  const one = rs.length === 1 ? rs[0] : null;
  const all = (f) => mixed(rs.map(f));
  const bl = barLen(doc);
  const put = (label, k, v) => setRegions(label, (r) => ({ [k]: typeof v === 'function' ? v(r) : v }), `${k}/${S.regions.join()}`);
  const q = (k, v) => setRegions(k, (r) => ({ q: { grid: 'off', amt: 1, swing: 0.5, sgrid: '1/16', ...r.q, [k]: v } }), `q${k}/${S.regions.join()}`);
  const notes = rs.every((r) => !r.asset);
  const audio = rs.every((r) => r.asset);
  return html`<div class="box">
    <h2><span>Region</span>${one ? html`<${Rename} value=${one.name} onChange=${(v) => put('name', 'name', v)} />` : html`<em>${rs.length} selected</em>`}</h2>
    ${one && html`<${Row} label="Starts at bar"><${Num} spec=${N('Start', 1, 999, 1, { step: 0.25 })} value=${Math.round(beatToBar(doc, one.start) * 1000) / 1000} fmt=${(v) => String(+v.toFixed(3))} onChange=${(v) => put('move', 'start', barToBeat(doc, v))} /></${Row}>
      <${Row} label="Length, bars"><${Num} spec=${N('Length', 0.0625, 999, 1, { step: 0.25 })} value=${one.len / bl} fmt=${(v) => String(+v.toFixed(3))} onChange=${(v) => setRegions('resize', (r) => (r.len > r.clip + 1e-6 ? { len: v * bl } : { len: v * bl, clip: v * bl }), 'len')} /></${Row}>
      <${Row} label="Loop every" tip="Length of the part that repeats"><${Num} spec=${N('Loop', 0.0625, 999, 1, { step: 0.25 })} value=${one.clip / bl} fmt=${(v) => (one.len > one.clip + 1e-6 ? `${+v.toFixed(3)} bar${v === 1 ? '' : 's'}` : 'off')} onChange=${(v) => put('loop length', 'clip', Math.min(one.len, v * bl))} /></${Row}>`}
    ${notes && html`<${Row} label="Quantize" tip="Pull notes onto a grid as they play. The notes themselves stay put"><${Select} value=${all((r) => r.q?.grid || 'off')} options=${[{ value: 'off', label: 'Off' }, ...GRIDS]} onChange=${(v) => q('grid', v)} format=${(v) => v ?? 'Mixed'} label="Quantize" align="right" /></${Row}>
      ${all((r) => r.q?.grid || 'off') !== 'off' && html`<${Row} label="Strength"><${Num} spec=${N('Strength', 0, 1, 1, { unit: '%' })} value=${all((r) => r.q?.amt ?? 1) ?? 1} onChange=${(v) => q('amt', v)} /></${Row}>`}
      <${Row} label="Swing" tip="How late the off-beats land"><${Num} spec=${N('Swing', 0.5, 0.75, 0.5, { unit: '%' })} value=${all((r) => r.q?.swing ?? 0.5) ?? 0.5} onChange=${(v) => q('swing', v)} /><${Select} cls="tiny" value=${all((r) => r.q?.sgrid || '1/16') ?? '1/16'} options=${['1/8', '1/16']} onChange=${(v) => q('sgrid', v)} label="Swing grid" align="right" /></${Row}>
      <${Row} label="Humanize" tip="Small, repeatable changes in timing and velocity"><${Num} spec=${N('Humanize', 0, 1, 0, { unit: '%' })} value=${all((r) => r.hum || 0) ?? 0} onChange=${(v) => put('humanize', 'hum', v)} /></${Row}>
      <${Row} label="Transpose"><${Num} spec=${N('Transpose', -36, 36, 0, { unit: 'st', step: 1 })} value=${all((r) => r.tr || 0) ?? 0} onChange=${(v) => put('transpose', 'tr', v)} /></${Row}>
      <${Row} label="Velocity"><${Num} spec=${N('Velocity', -99, 99, 0, { step: 1 })} value=${all((r) => r.vel || 0) ?? 0} fmt=${(v) => (v > 0 ? '+' : '') + v} onChange=${(v) => put('velocity', 'vel', v)} /></${Row}>`}
    ${audio && html`<${Row} label="Gain"><${Num} spec=${N('Gain', -40, 24, 0, { unit: 'dB' })} value=${all((r) => r.gain || 0) ?? 0} onChange=${(v) => put('gain', 'gain', Math.round(v * 10) / 10)} /></${Row}>
      <${Row} label="Fade in"><${Num} spec=${N('Fade in', 0, 10, 0, { unit: 's', curve: 'sq' })} value=${all((r) => r.fadeIn || 0) ?? 0} onChange=${(v) => put('fade', 'fadeIn', v)} /></${Row}>
      <${Row} label="Fade out"><${Num} spec=${N('Fade out', 0, 10, 0, { unit: 's', curve: 'sq' })} value=${all((r) => r.fadeOut || 0) ?? 0} onChange=${(v) => put('fade', 'fadeOut', v)} /></${Row}>
      <${Row} label="Pitch"><${Num} spec=${N('Pitch', -24, 24, 0, { unit: 'st', step: 1 })} value=${all((r) => r.pitch || 0) ?? 0} onChange=${(v) => put('pitch', 'pitch', v)} /></${Row}>
      <${Row} label="Reverse"><button type="button" class=${cx('flip', all((r) => !!r.reverse) && 'on')} aria-pressed=${!!all((r) => !!r.reverse)} onClick=${() => put('reverse', 'reverse', (r) => !r.reverse)}>${all((r) => !!r.reverse) ? 'On' : 'Off'}</button></${Row}>`}
  </div>`;
}

function TrackBox({ t }) {
  const buses = use((s) => s.doc.tracks.filter((x) => x.kind === 'bus'));
  const [open, setOpen] = useState(true);
  if (!t) return null;
  const put = (k, v) => edit(k, (ed) => { ed.track(t.id)[k] = v; }, { merge: `${k}/${t.id}` });
  const s = SOUNDS[t.sound];
  return html`<div class="box" style=${{ '--tape': colorHex(t.color) }}>
    <h2><button type="button" class=${cx('fold', open && 'open')} aria-expanded=${open} aria-label="Track settings" onClick=${() => setOpen(!open)}><${Icon} name="right" size="12" /></button><span>${t.kind === 'bus' ? 'Bus' : t.kind === 'master' ? 'Output' : 'Track'}</span><${Rename} value=${t.name} onChange=${(v) => put('name', v)} /></h2>
    ${open && html`
      ${t.inst && html`<${Row} label="Sound"><button type="button" class="linkish" data-tip="Open the instrument" onClick=${() => set({ drawer: 'sound' })}>${s?.name || INSTRUMENTS[t.inst.type].name}</button></${Row}>`}
      <${Row} label="Colour"><button type="button" class="swatch" aria-label="Colour and icon" onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); set({ look: { track: t.id, x: r.left - 120, y: r.bottom + 4 } }); }}></button></${Row}>
      ${t.kind !== 'master' && html`<${Row} label="Goes to"><${Select} value=${t.out || 'master'} options=${[{ value: 'master', label: 'Master' }, ...buses.filter((b) => b.id !== t.id).map((b) => ({ value: b.id, label: b.name }))]} onChange=${(v) => put('out', v)} label="Output" align="right" /></${Row}>`}
      <${Row} label="Level match" tip="Offset measured for this sound so it sits right at 0 dB"><${Num} spec=${N('Level match', -40, 40, 0, { unit: 'dB' })} value=${t.trim || 0} onChange=${(v) => put('trim', Math.round(v * 10) / 10)} /></${Row}>`}
  </div>`;
}

export function Inspector() {
  const t = use((s) => s.doc.tracks.find((x) => x.id === s.track));
  const out = use((s) => {
    const me = s.doc.tracks.find((x) => x.id === s.track);
    return s.doc.tracks.find((x) => x.id === (me?.out && me.out !== 'master' ? me.out : null)) || s.doc.tracks.find((x) => x.kind === 'master');
  });
  const rows = Math.max(t?.fx.length || 0, out?.fx.length || 0) + 1;
  return html`<aside class="inspector panel" aria-label="Inspector">
    <div class="i-top"><${RegionBox} /><${TrackBox} key=${t?.id} t=${t} /></div>
    <div class="i-strips">${t && t.kind !== 'master' && html`<${Strip} id=${t.id} rows=${rows} compact />`}${out && html`<${Strip} id=${out.id} rows=${rows} compact />`}</div>
  </aside>`;
}
