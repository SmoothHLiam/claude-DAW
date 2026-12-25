import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { S, set, use, edit, toast, cmd } from '../store.js';
import { Icon } from './icons.js';
import { Btn, Select, cx } from './controls.js';
import { exportAudio, deliver } from './actions.js';
import { songEnd } from '../../src/core/timing.js';
import { SCALES, pcName, useFlats } from '../../src/core/music.js';
import { TAPE } from '../../src/core/palette.js';
import { barLen } from '../../src/core/project.js';

const close = () => set({ dialog: null });
function Box({ title, children, wide, lock }) {
  const ref = useRef();
  useEffect(() => {
    const back = document.activeElement;
    (ref.current.querySelector('[data-first]') || ref.current.querySelector('input,button:not(.ib)') || ref.current).focus();
    return () => back?.focus?.({ preventScroll: true });
  }, []);
  return html`<div class="veil" onPointerDown=${(e) => e.target === e.currentTarget && !lock && close()}>
    <div class=${cx('dialog', wide && 'wide')} role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${ref} onKeyDown=${(e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && !lock) close();
      if (e.key === 'Tab') {
        const f = [...ref.current.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter((x) => !x.disabled);
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) (e.preventDefault(), f[f.length - 1]?.focus());
        else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0]?.focus());
      }
    }}>
      <h2>${title}${!lock && html`<button type="button" class="ib" aria-label="Close" onClick=${close}><${Icon} name="close" size="14" /></button>`}</h2>${children}
    </div></div>`;
}
const Pick = ({ value, options, onChange, label }) => html`<div class="seg big" role="radiogroup" aria-label=${label}>${options.map(([v, l, off]) => html`<button type="button" role="radio" disabled=${off} aria-checked=${v === value} class=${cx(v === value && 'on')} onClick=${() => onChange(v)}>${l}</button>`)}</div>`;

function Export() {
  const doc = S.doc;
  const fx = doc.tracks.filter((t) => t.inst?.type === 'sfx' && t.regions.length);
  const music = doc.tracks.some((t) => t.regions.length && t.inst?.type !== 'sfx');
  const [what, setWhat] = useState(music || !fx.length ? 'song' : 'sfx');
  const [bits, setBits] = useState(24);
  const [sr, setSr] = useState(48000);
  const [stems, setStems] = useState(false);
  const [level, setLevel] = useState('asis');
  const [at, setAt] = useState(null);
  const job = useRef();
  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
    job.current?.cancel();
  }, []);
  const secs = ((what === 'loop' ? doc.loop.end - doc.loop.start : songEnd(doc)) * 60) / doc.tempo;
  const go = async () => {
    setAt(0);
    try {
      const files = await exportAudio({ what, stems: stems && what !== 'sfx', bits, sr, level: level === 'asis' ? null : level }, (v) => alive.current && setAt(v), (j) => (job.current = j));
      if (!alive.current) return;
      close();
      await deliver(files);
    } catch (e) {
      if (e.message !== 'cancelled') toast(`Export failed: ${e.message}`);
      if (alive.current) setAt(null);
    }
  };
  const empty = !songEnd(doc);
  return html`<${Box} title="Export audio" lock=${at !== null}>
    ${empty ? html`<p class="d-p">There is nothing on the timeline yet.</p><div class="d-f"><${Btn} onClick=${close}>Close</${Btn}></div>` : html`
    <div class="d-r"><span>What</span><${Pick} label="What" value=${what} onChange=${setWhat} options=${[['song', 'Whole song'], ['loop', 'Loop range'], ['sfx', `Each effect (${fx.length})`, !fx.length]]} /></div>
    <div class="d-r"><span>Quality</span><${Pick} label="Bit depth" value=${bits} onChange=${setBits} options=${[[16, '16-bit'], [24, '24-bit'], [32, '32-bit float']]} /><${Pick} label="Sample rate" value=${sr} onChange=${setSr} options=${[[44100, '44.1 kHz'], [48000, '48 kHz']]} /></div>
    <div class="d-r"><span>Level</span><${Pick} label="Level" value=${level} onChange=${setLevel} options=${[['asis', 'As mixed'], ['peak', 'Peak at −1 dB'], [-14, '−14 LUFS']]} /></div>
    ${what !== 'sfx' && html`<div class="d-r"><span>Stems</span><button type="button" class=${cx('tog', stems && 'on')} aria-pressed=${stems} onClick=${() => setStems(!stems)}><i />One file per track as well</button></div>`}
    <p class="d-p quiet">${what === 'sfx' ? `${fx.length} WAV files in a ZIP, silence trimmed from the ends.` : what === 'loop' ? `${secs.toFixed(1)} seconds, cut exactly on the loop so it repeats without a gap.` : `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')} plus the reverb tail.`}</p>
    ${at !== null && html`<div class="prog" role="progressbar" aria-valuenow=${Math.round(at * 100)}><i style=${{ transform: `scaleX(${at})` }} /></div>`}
    <div class="d-f">${at === null ? html`<${Btn} onClick=${close}>Cancel</${Btn}><${Btn} cls="primary" data-first onClick=${go}>Export WAV</${Btn}>` : html`<span class="quiet">Rendering ${Math.round(at * 100)}%</span><${Btn} onClick=${() => { job.current?.cancel(); setAt(null); }}>Stop</${Btn}>`}</div>`}
  </${Box}>`;
}

const HELP = [
  ['Playing', [['Space', 'Play or stop'], ['Return', 'Back to the start'], ['R', 'Record'], ['C', 'Loop on or off'], ['K', 'Metronome'], [', and .', 'Back or forward a bar'], ['⌘K', 'On-screen keyboard']]],
  ['Windows', [['X', 'Mixer'], ['P', 'Notes'], ['E', 'Steps'], ['B', 'Sound'], ['Y', 'Browser'], ['I', 'Inspector'], ['/', 'Ask Claude'], ['A', 'Automation']]],
  ['Editing', [['1 2 3', 'Pointer, pencil, scissors'], ['⌘Z  ⇧⌘Z', 'Undo, redo'], ['⌘C  ⌘X  ⌘V', 'Copy, cut, paste at the playhead'], ['⌘D', 'Repeat the selection after itself'], ['⌘T', 'Split at the playhead'], ['⌘J', 'Join regions'], ['L', 'Loop the region'], ['⌫', 'Delete']]],
  ['Tracks', [['↑ ↓', 'Select a track'], ['M  S', 'Mute, solo'], ['Z', 'Fit the song or selection'], ['⌘E', 'Export'], ['Shift while dragging', 'Fine control, no snapping'], ['Alt while dragging', 'Copy'], ['Double-click a control', 'Reset it']]],
];
const isMac = /Mac|iP/.test(navigator.platform || '');
const k1 = (k) => (isMac ? k : k.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace('⌫', 'Delete'));
const Help = () => html`<${Box} title="Keyboard shortcuts" wide><div class="help">${HELP.map(([h, ks]) => html`<section><h3>${h}</h3>${ks.map(([k, d]) => html`<div><kbd>${k1(k)}</kbd><span>${d}</span></div>`)}</section>`)}</div></${Box}>`;

function Project() {
  const p = use((s) => s.doc);
  const fl = useFlats(p.key);
  const field = (label, el) => html`<div class="d-r"><span>${label}</span>${el}</div>`;
  return html`<${Box} title="Project settings">
    ${field('Name', html`<input class="txt" data-first value=${p.name} maxlength="80" onChange=${(e) => e.target.value.trim() && edit('rename project', (ed) => { ed.p.name = e.target.value.trim(); })} />`)}
    ${field('Tempo', html`<input class="txt short" type="number" min="20" max="400" step="0.1" value=${p.tempo} onChange=${(e) => cmd('set_project', { tempo: +e.target.value || p.tempo }, 'tempo')} /><span class="quiet">BPM</span>`)}
    ${field('Time', html`<${Select} value=${p.sig.join('/')} options=${['4/4', '3/4', '2/4', '5/4', '6/8', '7/8', '12/8']} onChange=${(v) => cmd('set_project', { time_signature: v }, 'time signature')} label="Time signature" />`)}
    ${field('Key', html`<${Select} value=${p.key.root} options=${Array.from({ length: 12 }, (_, i) => ({ value: i, label: pcName(i, fl) }))} onChange=${(v) => edit('key', (ed) => { ed.p.key = { ...p.key, root: v }; })} label="Key" /><${Select} value=${p.key.scale} options=${Object.keys(SCALES)} onChange=${(v) => edit('scale', (ed) => { ed.p.key = { ...p.key, scale: v }; })} label="Scale" />`)}
    <div class="d-f"><${Btn} cls="primary" onClick=${close}>Done</${Btn}></div>
  </${Box}>`;
}

function Marker({ d }) {
  const ref = useRef();
  const [color, setColor] = useState(d.color);
  const save = () => {
    const name = ref.current.value.trim();
    if (name) edit('section marker', (ed) => { ed.p.markers = [...ed.p.markers.filter((m) => m.id !== d.id && Math.abs(m.at - d.at) > 1e-6), { id: d.id || ed.uid('m'), at: d.at, name, color }]; });
    close();
  };
  return html`<${Box} title=${`Section at bar ${Math.round(d.at / barLen(S.doc)) + 1}`}>
    <div class="d-r"><span>Name</span><input class="txt" data-first ref=${ref} value=${d.name} placeholder="Verse, drop, bridge" maxlength="40" onKeyDown=${(e) => e.key === 'Enter' && save()} /></div>
    <div class="d-r"><span>Colour</span><div class="look-c">${Object.entries(TAPE).map(([k, h]) => html`<button type="button" class=${cx(k === color && 'on')} style=${{ background: h }} aria-label=${k} onClick=${() => setColor(k)}></button>`)}</div></div>
    <div class="d-f">${d.id && html`<${Btn} onClick=${() => { edit('remove marker', (ed) => { ed.p.markers = ed.p.markers.filter((m) => m.id !== d.id); }); close(); }}>Remove</${Btn}>`}<span class="sp" /><${Btn} onClick=${close}>Cancel</${Btn}><${Btn} cls="primary" onClick=${save}>Save</${Btn}></div>
  </${Box}>`;
}
const Confirm = ({ d }) => html`<${Box} title=${d.title}><p class="d-p">${d.text}</p><div class="d-f">${d.alt && html`<${Btn} onClick=${d.onAlt}>${d.alt}</${Btn}>`}<span class="sp" /><${Btn} onClick=${close}>Cancel</${Btn}><${Btn} cls="primary" data-first onClick=${() => { close(); d.run(); }}>${d.yes}</${Btn}></div></${Box}>`;
function Busy({ d }) {
  const v = use((s) => s.progress || 0);
  return html`<${Box} title=${d.title} lock><div class="prog" role="progressbar" aria-valuenow=${Math.round(v * 100)}><i style=${{ transform: `scaleX(${v})` }} /></div></${Box}>`;
}

export function Dialogs() {
  const d = use((s) => s.dialog);
  if (!d) return null;
  if (d.kind === 'export') return html`<${Export} />`;
  if (d.kind === 'help') return html`<${Help} />`;
  if (d.kind === 'project') return html`<${Project} />`;
  if (d.kind === 'marker') return html`<${Marker} d=${d} />`;
  if (d.kind === 'confirm') return html`<${Confirm} d=${d} />`;
  if (d.kind === 'busy') return html`<${Busy} d=${d} />`;
  return null;
}
export function Toast() {
  const t = use((s) => s.toast);
  return t && html`<div class="toast" role="status">${t}</div>`;
}
