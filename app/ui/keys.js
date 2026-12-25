// Playing from the computer keyboard (and MIDI, where the browser allows it).
import { html, useState, useEffect, useRef } from '../vendor/preact-htm.js';
import { S, set, use, toast } from '../store.js';
import { noteOn, noteOff, pedal } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Num, drag, cx } from './controls.js';
import { colorHex } from '../../src/core/palette.js';
import { SCALES, noteName, useFlats, keyName } from '../../src/core/music.js';
import { resolveKit } from '../../src/engine/drums.js';

const WHITE = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', "'"];
const BLACK = { w: 0, e: 1, t: 3, y: 4, u: 5, o: 7, p: 8 };
const WOFF = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17];
const BOFF = { w: 1, e: 3, t: 6, y: 8, u: 10, o: 13, p: 15 };
const PADS = ['z', 'x', 'c', 'v', 'a', 's', 'd', 'f', 'q', 'w', 'e', 'r', '1', '2', '3', '4'];
const VEL = { label: 'Velocity', min: 1, max: 127, def: 100, step: 1 };

const K = { oct: 4, vel: 100, lock: false, chords: false, sus: false, held: new Map() };
let redraw = null;

const target = () => S.doc.tracks.find((t) => t.id === S.track && t.inst);
/** Notes a key plays under the current settings. */
function notesFor(k) {
  const t = target();
  if (!t) return [];
  if (t.inst.type === 'drums') {
    const i = PADS.indexOf(k);
    const p = resolveKit(t.inst).pads[i];
    return i >= 0 && p ? [p.n] : [];
  }
  const base = 12 * (K.oct + 1);
  const sc = SCALES[S.doc.key.scale];
  const deg = (d) => S.doc.key.root + base + 12 * Math.floor(d / sc.length) + sc[((d % sc.length) + sc.length) % sc.length] - (S.doc.key.root > 7 ? 12 : 0);
  const w = WHITE.indexOf(k);
  if (K.lock || K.chords) {
    if (w < 0) return [];
    return K.chords ? [deg(w), deg(w + 2), deg(w + 4), ...(sc.length === 7 ? [deg(w + 6)] : [])] : [deg(w)];
  }
  if (w >= 0) return [base + WOFF[w]];
  return BOFF[k] !== undefined ? [base + BOFF[k]] : [];
}
function press(k, v = K.vel) {
  if (K.held.has(k)) return;
  const ns = notesFor(k);
  if (!ns.length) return;
  K.held.set(k, { ns, id: S.track });
  ns.forEach((n, i) => noteOn(n, Math.max(1, v - i * 5), S.track));
  redraw?.();
}
function release(k) {
  const h = K.held.get(k);
  if (!h) return;
  K.held.delete(k);
  for (const n of h.ns) noteOff(n, h.id);
  redraw?.();
}
const releaseAll = () => [...K.held.keys()].forEach(release);

/** Returns true when the key was used for playing. */
export function keyDown(e) {
  if (!S.keys || e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.toLowerCase();
  const drums = target()?.inst.type === 'drums';
  if (e.key === 'Tab' && !drums) {
    if (!e.repeat) sustain(true);
    return true;
  }
  if (!drums) {
    if (k === 'z' || k === 'x') {
      releaseAll();
      K.oct = Math.min(8, Math.max(0, K.oct + (k === 'x' ? 1 : -1)));
      redraw?.();
      return true;
    }
    if (k === 'c' || k === 'v') {
      K.vel = Math.min(127, Math.max(1, K.vel + (k === 'v' ? 10 : -10)));
      redraw?.();
      return true;
    }
  }
  if ((drums ? PADS : [...WHITE, ...Object.keys(BLACK)]).includes(k)) {
    if (!e.repeat) press(k);
    return true;
  }
  return false;
}
export function keyUp(e) {
  if (e.key === 'Tab') sustain(false);
  release(e.key.toLowerCase());
}
function sustain(on) {
  if (K.sus === on) return;
  K.sus = on;
  pedal(on, S.track);
  redraw?.();
}

let midi = null;
async function useMidi() {
  try {
    midi = await navigator.requestMIDIAccess();
    const hook = () => {
      for (const i of midi.inputs.values()) {
        i.onmidimessage = ({ data: [st, a, b] }) => {
          const c = st & 0xf0;
          if (c === 0x90 && b > 0) noteOn(a, b);
          else if (c === 0x80 || c === 0x90) noteOff(a);
          else if (c === 0xb0 && a === 64) pedal(b > 63);
        };
      }
    };
    hook();
    midi.onstatechange = hook;
    const n = midi.inputs.size;
    toast(n ? `Listening to ${[...midi.inputs.values()].map((i) => i.name).join(', ')}` : 'No MIDI keyboard found. Plug one in and it will connect.');
  } catch {
    toast('MIDI is not available here.');
  }
}

export function Keys() {
  const at = use((s) => s.keys);
  const t = use((s) => s.doc.tracks.find((x) => x.id === s.track));
  const key = use((s) => s.doc.key);
  const phone = use((s) => s.phone);
  const [, tick] = useState(0);
  const drawn = useRef();
  useEffect(() => {
    redraw = () => tick((x) => x + 1);
    const off = () => releaseAll();
    addEventListener('blur', off);
    return () => {
      redraw = null;
      releaseAll();
      sustain(false);
      removeEventListener('blur', off);
    };
  }, []);
  if (!at) return null;
  const drums = t?.inst?.type === 'drums';
  const free = !K.lock && !K.chords;
  const fl = useFlats(key);
  const hold = (k) => ({
    class: cx(K.held.has(k) && 'down'),
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      press(k);
    },
    onPointerEnter: (e) => e.buttons && press(k),
    onPointerLeave: () => release(k),
    onPointerUp: () => release(k),
    onPointerCancel: () => release(k),
  });
  const move = (e) => {
    if (e.target.closest('button,.num')) return;
    const { x, y } = at;
    drag(e, (dx, dy) => set({ keys: { x: Math.min(innerWidth - 80, Math.max(-300, x + dx)), y: Math.min(innerHeight - 36, Math.max(0, y + dy)) } }));
  };
  const cap = (k) => (k === ';' ? ';' : k.toUpperCase());
  return html`<section class=${cx('float keysw', phone && 'dock')} ref=${drawn} style=${phone ? {} : { left: at.x + 'px', top: at.y + 'px', zIndex: 40 }} aria-label="Keyboard">
    <header onPointerDown=${phone ? undefined : move} style=${{ '--tape': colorHex(t?.color) }}>
      ${t?.inst && html`<span class="d-ic"><${Icon} name=${t.icon} size="14" /></span>`}<b>${t?.inst ? t.name : 'Select an instrument track'}</b>
      <span class="sp" />
      ${!drums && html`<div class="group"><${Btn} icon="minus" tip="Octave down|Z" onClick=${() => { releaseAll(); K.oct = Math.max(0, K.oct - 1); redraw(); }} /><span class="oct">C${K.oct}</span><${Btn} icon="plus" tip="Octave up|X" onClick=${() => { releaseAll(); K.oct = Math.min(8, K.oct + 1); redraw(); }} /></div>`}
      ${!phone && html`<label class="lab">Velocity</label><${Num} spec=${VEL} value=${K.vel} tip="C softer, V harder" onChange=${(v) => { K.vel = v; redraw(); }} />`}
      ${!drums && html`<${Btn} on=${K.lock} tip=${`Every key plays a note of ${keyName(key)}`} onClick=${() => { releaseAll(); K.lock = !K.lock; redraw(); }}>In key</${Btn}><${Btn} on=${K.chords} tip="One key plays a whole chord from the key" onClick=${() => { releaseAll(); K.chords = !K.chords; redraw(); }}>Chords</${Btn}>${!phone && html`<${Btn} on=${K.sus} tip="Sustain|hold Tab" onClick=${() => sustain(!K.sus)}>Sustain</${Btn}>`}`}
      ${!phone && navigator.requestMIDIAccess && html`<${Btn} tip="Play from a MIDI keyboard" onClick=${useMidi}>MIDI</${Btn}>`}
      <button type="button" class="ib" aria-label="Close" onClick=${() => set({ keys: null })}><${Icon} name="close" size="14" /></button>
    </header>
    ${drums
      ? html`<div class="mpc" style=${{ '--tape': colorHex(t.color) }}>${[3, 2, 1, 0].flatMap((r) => [0, 1, 2, 3].map((c) => { const i = r * 4 + c; const p = resolveKit(t.inst).pads[i]; return p && html`<button type="button" key=${i} ...${hold(PADS[i])}><b>${p.name}</b><kbd>${PADS[i].toUpperCase()}</kbd></button>`; }))}</div>`
      : html`<div class=${cx('board', !free && 'scale')} style=${{ '--tape': colorHex(t?.color) }}>
        <div class="wh">${WHITE.map((k) => { const n = notesFor(k)[0]; return html`<button type="button" key=${k} aria-label=${n !== undefined ? noteName(n, fl) : k} ...${hold(k)}><small>${n !== undefined && (!free || n % 12 === 0) ? noteName(n, fl) : ''}</small><kbd>${cap(k)}</kbd></button>`; })}</div>
        ${free && html`<div class="bl">${Object.entries(BLACK).map(([k, i]) => html`<button type="button" key=${k} style=${{ left: `calc(${(i + 1) / 11} * 100% - 2.6%)` }} aria-label=${k} ...${hold(k)}><kbd>${cap(k)}</kbd></button>`)}</div>`}
      </div>`}
  </section>`;
}
