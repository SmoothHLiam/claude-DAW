// Project, transport, counter, master level.
import { html, useRef, useEffect, useState } from '../vendor/preact-htm.js';
import { S, set, use, edit, undo, redo, togglePanel, openClaude } from '../store.js';
import { A, beatNow, toggle, record, rewind, setClick, resetPeaks } from '../audio.js';
import { Icon } from './icons.js';
import { Btn, Num, Slider, menuAt, menu, cx, dbToPos, posToDb, volText } from './controls.js';
import { onFrame, Meter, tok } from './frame.js';
import { projectMenu } from './actions.js';
import { barLen } from '../../src/core/project.js';
import { SCALES, pcName, useFlats } from '../../src/core/music.js';

const TEMPO = { label: 'Tempo', min: 20, max: 400, def: 120 };
const VOLN = { label: 'Master volume', min: 0, max: 1, def: dbToPos(0) };

function Counter() {
  const refs = { bar: useRef(), beat: useRef(), six: useRef(), time: useRef() };
  const { tempo, sig, key, phone } = use((s) => ({ tempo: s.doc.tempo, sig: s.doc.sig, key: s.doc.key, phone: s.phone }));
  useEffect(() => {
    const last = {};
    const put = (k, v) => {
      const el = refs[k].current;
      if (el && (last[k] !== v || !el.firstChild)) el.textContent = last[k] = v;
    };
    return onFrame(() => {
      const b = beatNow();
      const p = S.doc;
      const bl = barLen(p);
      const unit = 4 / p.sig[1];
      const neg = b < -1e-6;
      const bar = Math.floor(b / bl + 1e-6);
      const inBar = b - bar * bl;
      const beat = Math.floor(inBar / unit + 1e-6);
      const s16 = Math.floor((inBar - beat * unit) / 0.25 + 1e-6);
      put('bar', neg ? String(bar) : String(bar + 1));
      put('beat', String(beat + 1));
      put('six', String(s16 + 1));
      const sec = Math.max(0, (b * 60) / p.tempo);
      put('time', `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}.${Math.floor((sec % 1) * 10)}`);
    });
  }, []);
  const sigs = [[4, 4], [3, 4], [2, 4], [5, 4], [6, 8], [7, 8], [12, 8]];
  const flats = useFlats(key);
  return html`<div class="counter" aria-label="Position">
    <div class="c bar-c"><b ref=${refs.bar}></b><small>bar</small></div>
    <div class="c"><b ref=${refs.beat}></b><small>beat</small></div>
    ${!phone && html`<div class="c"><b ref=${refs.six}></b><small>16th</small></div>
    <div class="c time"><b ref=${refs.time}></b><small>time</small></div>`}
    <div class="c set"><${Num} spec=${TEMPO} value=${tempo} px=${420} tip="Drag, scroll or double-click to type" fmt=${(v) => (Math.round(v * 100) / 100).toString()} onChange=${(v) => edit('tempo', (ed) => { ed.p.tempo = Math.round(v * 10) / 10; }, { merge: 'tempo' })} /><small>tempo</small></div>
    ${!phone && html`<div class="c set"><button type="button" onClick=${(e) => menuAt(e, sigs.map((x) => ({ label: x.join('/'), checked: x.join() === sig.join(), run: () => edit('time signature', (ed) => { ed.p.sig = x; }) })))}>${sig.join('/')}</button><small>time sig</small></div>
    <div class="c set key"><button type="button" onClick=${(e) => {
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      menu({ x: r.left, y: r.bottom + 4, el }, [{ head: 'Key' }, ...Array.from({ length: 12 }, (_, i) => ({ label: pcName(i, flats), checked: i === key.root, run: () => edit('key', (ed) => { ed.p.key = { ...key, root: i }; }) })), { head: 'Scale' }, ...Object.keys(SCALES).map((k) => ({ label: k, checked: k === key.scale, run: () => edit('scale', (ed) => { ed.p.key = { ...key, scale: k }; }) }))]);
    }}>${pcName(key.root, flats)} ${({ major: 'maj', minor: 'min' })[key.scale] || key.scale.split(' ').map((w) => w.slice(0, 3)).join(' ')}</button><small>key</small></div>`}
  </div>`;
}

function Cpu() {
  const ref = useRef();
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 20) return;
      const c = Math.min(1, Math.max(0, A.cpu));
      if (ref.current) {
        ref.current.style.transform = `scaleX(${c.toFixed(3)})`;
        ref.current.className = c > 0.85 ? 'hot' : '';
        ref.current.parentElement.dataset.tip = `Audio load ${Math.round(c * 100)}%`;
      }
    });
  }, []);
  return html`<span class="cpu"><i ref=${ref} /></span>`;
}

export function TopBar() {
  const s = use((x) => ({ name: x.doc.name, playing: x.playing, rec: x.recording, loop: x.doc.loop.on, click: x.click, count: x.countIn, b: x.panels.browser, i: x.panels.inspector, c: x.panels.claude, busy: x.claude.busy, can: x.past.length, fut: x.future.length, phone: x.phone, link: x.link, keys: !!x.keys }));
  const m = use((x) => x.doc.tracks.find((t) => t.kind === 'master'));
  const loop = () => edit('loop', (ed) => { ed.p.loop = { ...ed.p.loop, on: !ed.p.loop.on }; });
  return html`<header class="top">
    <div class="t-left">
      <button type="button" class="proj" aria-haspopup="menu" onClick=${(e) => menuAt(e, projectMenu())}><svg class="mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M2 4 18 2.500 16.800 16 3.200 17.500z" /><path class="mk" d="M6 12.500V9M9 13V6.500M12 12V8M15 11V9.500" /></svg><b>${s.name}</b><${Icon} name="down" size="12" /></button>
      ${!s.phone && html`<div class="group"><${Btn} icon="undo" tip="Undo|⌘Z" disabled=${!s.can} onClick=${undo} /><${Btn} icon="redo" tip="Redo|⇧⌘Z" disabled=${!s.fut} onClick=${redo} /></div>
      <div class="group"><${Btn} icon="browser" on=${s.b} tip="Browser: sounds and loops|Y" onClick=${() => togglePanel('browser')} /><${Btn} icon="inspector" on=${s.i} tip="Inspector|I" onClick=${() => togglePanel('inspector')} /></div>`}
      ${s.link && html`<span class=${cx('link', s.link)} data-tip=${s.link === 'on' ? 'Live: Claude Code can edit this project' : 'Connection to the local server was lost'}>${s.link === 'on' ? 'Live' : 'Offline'}</span>`}
    </div>
    <div class="t-mid">
      <div class="group transport">
        <${Btn} icon="start" tip="Back to the start|↩" onClick=${rewind} />
        <${Btn} icon=${s.playing ? 'stop' : 'play'} cls="play" on=${s.playing} tip=${s.playing ? 'Stop|Space' : 'Play|Space'} label=${s.playing ? 'Stop' : 'Play'} onClick=${toggle} />
        <${Btn} icon="record" cls="rec" on=${s.rec} tip="Record notes on the selected track|R" onClick=${record} />
        <${Btn} icon="loop" cls="cyc" on=${s.loop} tip="Loop the marked range|C" onClick=${loop} />
      </div>
      <${Counter} />
      ${!s.phone && html`<div class="group"><${Btn} icon="metronome" on=${s.click} tip="Metronome|K" onClick=${() => setClick(!s.click)} /><${Btn} icon="countin" on=${s.count} tip="Count in one bar before recording" onClick=${() => set({ countIn: !s.count })} /></div>`}
    </div>
    <div class="t-right">
      ${!s.phone && html`<${Cpu} />
      <div class="mst"><${Meter} id="master" color=${tok('i2')} horizontal bars=${2} /><${Slider} width=${96} spec=${VOLN} value=${dbToPos(m.vol)} tip=${`Master ${volText(m.vol)} dB`} onChange=${(p) => { const d = Math.round(posToDb(p) * 10) / 10; edit('master volume', (ed) => { ed.track(m.id).vol = Math.abs(d) < 0.35 ? 0 : d; }, { merge: 'mv' }); }} /></div>
      <${Btn} icon="keys" on=${s.keys} tip="Play from the computer keyboard|⌘K" onClick=${() => set({ keys: s.keys ? null : { x: innerWidth / 2 - 330, y: innerHeight - 300 } })} />
      <${Btn} icon="export" tip="Export audio|⌘E" onClick=${() => set({ dialog: { kind: 'export' } })}>Export</${Btn}>`}
      <button type="button" class=${cx('btn ask', s.c && 'on', s.busy && 'busy')} aria-pressed=${s.c} data-tip="Make beats and sound effects with Claude|/" onClick=${() => (S.panels.claude ? togglePanel('claude') : openClaude())}><${Icon} name="claude" />${!s.phone && 'Claude'}</button>
      <claude-people></claude-people><claude-comment></claude-comment><claude-share></claude-share>
    </div>
  </header>`;
}
export { resetPeaks };
