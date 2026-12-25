// The Claude panel: ask for something, watch it get made, take it back if you don't like it.
import { html, useRef, useEffect, useState } from '../vendor/preact-htm.js';
import { S, use, set } from '../store.js';
import { ask, stopAsk, undoTurn } from '../agent.js';
import { Icon } from './icons.js';
import { Btn, cx } from './controls.js';
import { songEnd } from '../../src/core/timing.js';

const FRESH = ['A dusty boom-bap beat at 88 with a sleepy Rhodes', 'Dark trap, 140, bells and a sliding 808', 'Twelve menu sounds for a cosy farming game', 'A heavy spaceship door: hiss, slide, clunk'];
const MORE = ['Add a bass line that follows the kick', 'Build this into a full song with a breakdown', 'Listen to the mix and fix the balance', 'Make the drums hit harder'];
const VERB = {
  add_track: 'Added a track', write_drums: 'Wrote drums', write_notes: 'Wrote notes', write_chords: 'Wrote chords', add_loop: 'Added a loop', set_effects: 'Set effects', edit_effect: 'Adjusted an effect', edit_track: 'Adjusted a track',
  automate: 'Drew automation', design_sfx: 'Designed a sound', place_sfx: 'Placed a sound', listen: 'Listened', copy_bars: 'Copied a section', clear_bars: 'Cleared bars', edit_region: 'Changed a region', copy_region: 'Copied a region',
  remove_regions: 'Removed regions', remove_track: 'Removed a track', new_project: 'Started fresh', set_project: 'Set up the project', export_audio: 'Exported audio',
};
const short = (t) => t.replace(/^(Wrote|Added|Made|Now|Placed|New project|Updated)\s+/, '').replace(/\b[tr]\d+\b (on [tr]?\w+ )?/g, '').replace(/\(f\d+\)/g, '').slice(0, 150);

export function ClaudePanel() {
  const c = use((s) => s.claude);
  const empty = use((s) => !songEnd(s.doc));
  const phone = use((s) => s.phone);
  const box = useRef();
  const log = useRef();
  const [text, setText] = useState('');
  useEffect(() => {
    log.current.scrollTop = 1e9;
  }, [c.log]);
  useEffect(() => {
    // only when the person opened it: never take the keyboard away mid-edit
    if (!phone && S.wantAsk) box.current?.focus({ preventScroll: true });
    S.wantAsk = false;
  }, []);
  const go = (t = text) => {
    if (!t.trim() || c.busy) return;
    setText('');
    ask(t);
  };
  const can = !!c.available;
  // group consecutive actions
  const items = [];
  for (const m of c.log) {
    const last = items[items.length - 1];
    if (m.role === 'did') {
      if (last?.role === 'dids') last.list.push(m);
      else items.push({ role: 'dids', id: m.id, list: [m] });
    } else items.push(m);
  }
  return html`<aside class="claude panel" aria-label="Claude">
    <header><${Icon} name="claude" /><b>Claude</b><span class="quiet">${{ page: 'in this window', server: 'through Claude Code', watch: 'connected from Claude Code' }[c.available] || ''}</span><span class="sp" />${c.log.length > 0 && html`<${Btn} cls="mini" icon="trash" tip="Clear the conversation" onClick=${() => set({ claude: { ...S.claude, log: [] } })} />`}<button type="button" class="ib" aria-label="Close" onClick=${() => set({ panels: { ...S.panels, claude: false }, view: 'tracks' })}><${Icon} name="close" size="14" /></button></header>
    <div class="c-log" ref=${log} aria-live="polite">
      ${!c.log.length && html`<div class="c-hi">
        <p>Describe a beat or a sound. Claude writes it on the timeline as real tracks, notes and effects, checks the mix by measuring it, and you can change any of it by hand.</p>
        ${can ? html`<div class="c-try">${(empty ? FRESH : [...MORE.slice(0, 3), FRESH[2]]).map((t) => html`<button type="button" onClick=${() => go(t)}>${t}</button>`)}</div>` : html`<${Connect} hosted=${c.hosted} />`}
      </div>`}
      ${items.map((m) => {
        if (m.role === 'you') return html`<div key=${m.id} class="c-you">${m.text}</div>`;
        if (m.role === 'claude') return m.text || m.live ? html`<div key=${m.id} class=${cx('c-say', m.live && 'live')}>${m.text ? m.text.split(/\n{2,}/).map((p) => html`<p>${p.replace(/\*\*/g, '')}</p>`) : html`<p class="quiet">Thinking…</p>`}</div>` : null;
        if (m.role === 'dids') return html`<ul key=${m.id} class="c-did">${m.list.map((d) => html`<li class=${cx(d.bad && 'bad', d.name === 'listen' && 'ear')}><b>${d.bad ? 'Couldn\'t ' + d.name.replace(/_/g, ' ') : VERB[d.name] || d.name.replace(/_/g, ' ')}</b><span>${short(d.text)}</span></li>`)}</ul>`;
        if (m.role === 'sum') return html`<div key=${m.id} class="c-sum"><span class="quiet">${m.n} change${m.n === 1 ? '' : 's'} in ${m.secs} s</span>${m === items[items.length - 1] && html`<button type="button" class="linkish" onClick=${() => { undoTurn(m.n); set({ claude: { ...S.claude, log: S.claude.log.filter((x) => x.id !== m.id) } }); }}>Take it back</button>`}</div>`;
        return html`<div key=${m.id} class=${cx('c-note', m.bad && 'bad')}>${m.text}</div>`;
      })}
    </div>
    ${can && c.available !== 'watch' && html`<form class="c-ask" onSubmit=${(e) => (e.preventDefault(), go())}>
      <textarea id="ask" ref=${box} rows="3" value=${text} placeholder=${empty ? 'What should it sound like?' : 'Ask for a change or something new'} aria-label="Ask Claude" onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) (e.preventDefault(), go());
        if (e.key === 'Escape') e.target.blur();
      }}></textarea>
      ${c.busy ? html`<${Btn} icon="stop" onClick=${stopAsk}>Stop</${Btn}>` : html`<button type="submit" class="btn go" disabled=${!text.trim()} aria-label="Send"><${Icon} name="send" /></button>`}
    </form>`}
  </aside>`;
}

function Connect({ hosted }) {
  const [ok, set1] = useState(false);
  if (hosted) return html`<div class="c-con"><p>${hosted === 'asking' ? 'Connecting to Claude…' : 'Claude can\'t work from this view. Open the page on claude.ai while signed in, or run the DAW on your own computer with Claude Code.'}</p></div>`;
  // on GitHub Pages the address says which repository this is
  const owner = /^([\w-]+)\.github\.io$/.exec(location.hostname)?.[1];
  const name = location.pathname.split('/')[1];
  const repo = owner && name && `https://github.com/${owner}/${name}`;
  const cmdt = (repo ? `git clone ${repo}\ncd ${name}\n` : '') + 'claude "Open the DAW project and make a beat"';
  return html`<div class="c-con">
    <p>Everything else works here, but Claude needs the DAW on your own computer, with Claude Code and Node 20 or newer. ${repo ? html`Get <a href=${repo} target="_blank" rel="noopener">the code</a> and start Claude in it:` : 'From the project folder:'}</p>
    <pre>${cmdt}</pre>
    <${Btn} onClick=${() => navigator.clipboard?.writeText(cmdt).then(() => set1(true)).catch(() => {})}>${ok ? 'Copied' : repo ? 'Copy commands' : 'Copy command'}</${Btn}>
    <p class="quiet">Claude Code finds the DAW's tools by itself. Open http://localhost:4848 to watch it work.</p>
  </div>`;
}
