// The browser: kits, instruments, sound effects, loops and effects. Click to hear, drag to use.
import { html, useRef, useState, useMemo, useEffect } from '../vendor/preact-htm.js';
import { S, set, use, trackOf } from '../store.js';
import { Icon } from './icons.js';
import { cx, Btn } from './controls.js';
import { KIT_SOUNDS, PATCHES, PATCH_CATS, SFX, SFX_CATS, LOOPS, searchSounds } from '../../src/library/index.js';
import { EFFECTS, EFFECT_CATS } from '../../src/core/devices.js';
import { ROLE_COLOR, colorHex } from '../../src/core/palette.js';
import { sfxLength } from '../../src/engine/sfx.js';
import { previewSound, previewLoop, useSound, addSoundTrack, addEffect, dropOn } from './actions.js';
import { A } from '../audio.js';

const TABS = [['patches', 'Sounds', 'synth'], ['kits', 'Drums', 'drums'], ['sfx', 'FX', 'sfx'], ['loops', 'Loops', 'loop'], ['effects', 'Effects', 'reverb']];
const LOOP_KIND = { drums: 'Drums', chords: 'Chords', bass: 'Bass', melody: 'Melody', arp: 'Arpeggios' };
const FX = Object.entries(EFFECTS).map(([id, e]) => ({ id, kind: 'effect', name: e.name, cat: e.cat, desc: e.desc, icon: 'reverb', role: 'bus' }));

const POOLS = {
  patches: () => PATCH_CATS.map((c) => [c, Object.values(PATCHES).filter((p) => p.cat === c)]),
  kits: () => [['Kits', Object.values(KIT_SOUNDS)]],
  sfx: () => SFX_CATS.map((c) => [c, Object.values(SFX).filter((p) => p.cat === c)]),
  loops: () => Object.entries(LOOP_KIND).map(([k, l]) => [l, Object.values(LOOPS).filter((x) => x.type === k)]),
  effects: () => EFFECT_CATS.map((c) => [c, FX.filter((e) => e.cat === c)]),
};
const iconOf = (x) => (x.kind === 'loop' ? { drums: 'drums', chords: 'keys', bass: 'bass', melody: 'lead', arp: 'pluck' }[x.type] : x.icon);
const roleOf = (x) => (x.kind === 'loop' ? { drums: 'drums', chords: 'keys', bass: 'bass', melody: 'lead', arp: 'arp' }[x.type] : x.role);

export function Browser() {
  const { tab, cat, aud, phone } = use((s) => ({ tab: s.browserTab, cat: s.browserCat, aud: s.audition, phone: s.phone }));
  const cur = use((s) => s.doc.tracks.find((t) => t.id === s.track));
  const [q, setQ] = useState('');
  const [pickd, pick] = useState(null);
  const list = useRef();
  const groups = useMemo(() => {
    const g = POOLS[tab]();
    if (!q.trim()) return cat ? g.filter(([c]) => c === cat) : g;
    const pool = g.flatMap(([, x]) => x);
    return [['Results', searchSounds(q, pool)]];
  }, [tab, q, cat]);
  useEffect(() => {
    list.current.scrollTop = 0;
    pick(null);
  }, [tab, cat]);
  const cats = POOLS[tab]().map(([c]) => c);
  const flat = groups.flatMap(([, x]) => x);
  const item = flat.find((x) => x.id === pickd);
  const hear = (x) => {
    pick(x.id);
    if (x.kind === 'effect') return;
    if (x.kind === 'loop') previewLoop(x);
    else previewSound(x);
  };
  const add = (x) => {
    if (x.kind === 'effect') cur && addEffect(cur.id, x.id);
    else if (x.kind === 'loop') dropOn({ item: x, track: cur, beat: A.pos });
    else if (x.kind === 'sfx') addSoundTrack(x.id, Math.round(A.pos * 4) / 4);
    else addSoundTrack(x.id);
    if (phone) set({ view: 'tracks' });
  };
  const canUse = item && ['patch', 'kit'].includes(item.kind) && cur?.inst && cur.inst.type !== 'sfx';
  const onKey = (e) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) {
      e.preventDefault();
      e.stopPropagation();
      const i = flat.findIndex((x) => x.id === pickd);
      const n = flat[Math.min(flat.length - 1, Math.max(0, i + d))];
      if (n) {
        hear(n);
        list.current.querySelector(`[data-id="${n.id}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter' && item) {
      e.preventDefault();
      canUse ? useSound(item.id) : add(item);
    }
  };
  return html`<aside class="browser panel" aria-label="Browser">
    <div class="b-tabs" role="tablist">${TABS.map(([k, l, ic]) => html`<button type="button" role="tab" aria-selected=${tab === k} class=${cx(tab === k && 'on')} onClick=${() => set({ browserTab: k, browserCat: null })}><${Icon} name=${ic} /><span>${l}</span></button>`)}</div>
    <div class="b-find"><${Icon} name="search" size="14" /><input id="find" type="search" placeholder=${`Search ${TABS.find((t) => t[0] === tab)[1].toLowerCase()}`} value=${q} onInput=${(e) => setQ(e.target.value)} onKeyDown=${(e) => (e.key === 'Escape' ? (setQ(''), e.target.blur()) : onKey(e), e.stopPropagation())} aria-label="Search the library" /></div>
    ${cats.length > 1 && !q && html`<div class="b-cats">${[null, ...cats].map((c) => html`<button type="button" class=${cx((cat || null) === c && 'on')} onClick=${() => set({ browserCat: c })}>${c || 'All'}</button>`)}</div>`}
    <div class="b-list" ref=${list} role="listbox" tabindex="0" aria-label="Library" onKeyDown=${onKey}>
      ${groups.map(([c, xs]) => xs.length > 0 && html`<div key=${c}>${(groups.length > 1 || q) && html`<h3>${c}<small>${xs.length}</small></h3>`}
        ${xs.map((x) => html`<div key=${x.id} data-id=${x.id} role="option" aria-selected=${pickd === x.id} class=${cx('b-i', pickd === x.id && 'on', aud === x.id && 'aud', cur?.sound === x.id && 'cur')} style=${{ '--tape': colorHex(ROLE_COLOR[roleOf(x)]) }} draggable
          onDragStart=${(e) => { S.dragging = { kind: x.kind, len: x.kind === 'sfx' ? (sfxLength(x.inst.layers) * S.doc.tempo) / 60 : null }; e.dataTransfer.setData('text/daw', JSON.stringify({ kind: x.kind, id: x.id })); e.dataTransfer.effectAllowed = 'copy'; }}
          onDragEnd=${() => (S.dragging = null)}
          onClick=${() => hear(x)} onDblClick=${() => (x.kind === 'patch' || x.kind === 'kit' ? useSound(x.id) : add(x))}>
          <span class="b-ic"><${Icon} name=${iconOf(x)} size="14" /></span><span class="b-n">${x.name}</span>
          <small>${x.kind === 'loop' ? x.style : x.kind === 'sfx' ? sfxLength(x.inst.layers).toFixed(1) + ' s' : ''}</small>
          <button type="button" class="b-add" aria-label=${`Add ${x.name}`} data-tip=${x.kind === 'effect' ? 'Add to the selected track' : x.kind === 'loop' ? 'Add at the playhead' : 'Add on a new track'} onClick=${(e) => (e.stopPropagation(), add(x))} onDblClick=${(e) => e.stopPropagation()}><${Icon} name="plus" size="14" /></button>
        </div>`)}</div>`)}
      ${!flat.length && html`<p class="empty">Nothing called “${q}”. Try a mood or a job: dark, soft, impact, arp.</p>`}
    </div>
    <div class="b-foot">${item
      ? html`<p>${item.desc}</p><div class="row">${canUse && html`<${Btn} onClick=${() => useSound(item.id)} tip="Swap the sound, keep the notes">Use on ${cur.name}</${Btn}>`}<${Btn} onClick=${() => add(item)}>${item.kind === 'effect' ? `Add to ${cur?.name || 'track'}` : item.kind === 'loop' ? 'Add at playhead' : 'New track'}</${Btn}></div>`
      : html`<p class="quiet">${phone ? 'Tap to hear it. The plus puts it in your project.' : 'Click to hear it. Drag it onto the timeline, or double-click to use it.'}</p>`}</div>
  </aside>`;
}
