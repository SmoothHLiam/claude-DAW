import { html, render, useEffect } from './vendor/preact-htm.js';
import { S, set, use, undo, redo, openDoc, togglePanel, toggleDrawer, edit, toast, openClaude } from './store.js';
import { A, toggle, play, stop, record, rewind, locate, setClick } from './audio.js';
import { TopBar } from './ui/topbar.js';
import { Browser } from './ui/browser.js';
import { Inspector } from './ui/inspector.js';
import { Tracks, LookPicker, shown } from './ui/tracks.js';
import { Mixer } from './ui/mixer.js';
import { Notes } from './ui/notes.js';
import { Steps } from './ui/steps.js';
import { Rack, Windows } from './ui/device.js';
import { ClaudePanel } from './ui/claude.js';
import { Keys, keyDown, keyUp } from './ui/keys.js';
import { Dialogs, Toast } from './ui/dialogs.js';
import { MenuHost, TipHost, drag, cx } from './ui/controls.js';
import { Icon } from './ui/icons.js';
import { zoomFit, defaultKeys, splitAt, reveal } from './ui/view.js';
import { copy, paste, duplicate, join, deleteRegions, loopToEnd, setRegions, saveProject, removeTrack, duplicateTrack } from './ui/actions.js';
import { barLen, loadProject } from '../src/core/project.js';
import { buildDemo } from '../src/library/demos.js';
import { connect, restore } from './link.js';
import { setSampler } from './agent.js';
import { setHost } from './ui/save.js';

const DRAWER = [['mixer', 'Mixer', 'mixer', 'X'], ['notes', 'Notes', 'notes', 'P'], ['steps', 'Steps', 'steps', 'E'], ['sound', 'Sound', 'sound', 'B']];
const VIEW = { mixer: Mixer, notes: Notes, steps: Steps, sound: Rack };

function Drawer() {
  const { d, h } = use((s) => ({ d: s.drawer, h: s.drawerH }));
  const V = VIEW[d];
  const size = (e) => {
    if (e.target.closest('button')) return;
    const h0 = S.drawer ? S.drawerH : 0;
    document.body.classList.add('drag-y');
    drag(e, (_, dy) => {
      const n = h0 - dy;
      if (n < 90) set({ drawer: null });
      else set({ drawer: S.drawer || 'mixer', drawerH: Math.min(innerHeight - 220, Math.max(150, n)) });
    }, () => document.body.classList.remove('drag-y'));
  };
  return html`<section class=${cx('drawer', !d && 'shut')} style=${{ height: d ? h + 'px' : 'auto' }}>
    <div class="d-tabs" role="tablist" onPointerDown=${size}>${DRAWER.map(([k, l, ic, key]) => html`<button type="button" role="tab" aria-selected=${d === k} class=${cx(d === k && 'on')} data-tip=${`${d === k ? 'Close' : 'Open'} ${l.toLowerCase()}|${key}`} onClick=${() => toggleDrawer(k)}><${Icon} name=${ic} size="14" />${l}</button>`)}<span class="grip" /></div>
    ${V && html`<div class="d-view"><${V} /></div>`}
  </section>`;
}

const PHONE = [['tracks', 'Tracks', 'browser'], ['steps', 'Edit', 'steps'], ['mixer', 'Mixer', 'mixer'], ['browser', 'Sounds', 'synth'], ['claude', 'Claude', 'claude']];
function PhoneBody() {
  const v = use((s) => s.view);
  const cur = use((s) => s.doc.tracks.find((t) => t.id === s.track));
  const drums = cur?.inst?.type === 'drums';
  return html`<main class="work phone">${v === 'tracks' && html`<div class="centre"><${Tracks} /></div>`}
    ${v === 'steps' && html`<div class="centre edit">${drums ? html`<${Steps} />` : html`<${Notes} />`}<${Rack} /></div>`}
    ${v === 'mixer' && html`<div class="centre"><${Mixer} /></div>`}${v === 'browser' && html`<${Browser} />`}${v === 'claude' && html`<${ClaudePanel} />`}</main>
    <nav class="p-nav">${PHONE.map(([k, l, ic]) => html`<button type="button" class=${cx(v === k && 'on', 'n-' + k)} aria-current=${v === k ? 'page' : undefined} onClick=${() => set({ view: k })}><${Icon} name=${ic} size="18" />${l}</button>`)}<button type="button" onClick=${() => set({ keys: S.keys ? null : defaultKeys() })}><${Icon} name="keys" size="18" />Play</button></nav>`;
}

function App() {
  const { p, phone, keys } = use((s) => ({ p: s.panels, phone: s.phone, keys: !!s.keys }));
  return html`<div class=${cx('app', phone && 'is-phone')}><${TopBar} />
    ${phone ? html`<${PhoneBody} />` : html`<main class="work">${p.browser && html`<${Browser} />`}${p.inspector && html`<${Inspector} />`}<div class="centre"><${Tracks} /><${Drawer} /></div>${p.claude && html`<${ClaudePanel} />`}</main>`}
  </div><${Windows} />${keys && html`<${Keys} />`}<${LookPicker} /><${Dialogs} /><${MenuHost} /><${Toast} /><${TipHost} />`;
}

// ---------------------------------------------------------------- shortcuts
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.dialog && !['busy'].includes(S.dialog.kind)) {
    set({ dialog: null });
    return;
  }
  if (typing(e) || S.dialog || S.menu) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  const go = (f) => {
    e.preventDefault();
    f();
  };
  if (mod) {
    const m = {
      z: () => (e.shiftKey ? redo() : undo()), y: redo, s: saveProject, e: () => set({ dialog: { kind: 'export' } }), k: () => set({ keys: S.keys ? null : defaultKeys() }),
      c: () => copy(), x: () => copy(true), v: () => paste(A.pos), d: () => (S.regions.length ? duplicate() : S.track && duplicateTrack(S.track)), j: join,
      t: () => { const ids = S.regions.length ? S.regions : []; for (const id of ids) splitAt(id, A.pos); if (!ids.length) toast('Select a region to split it at the playhead.'); },
      a: () => set({ regions: S.doc.tracks.flatMap((t) => t.regions.map((r) => r.id)) }),
    }[k];
    if (m) go(m);
    return;
  }
  if (e.key === ' ') {
    // space always means play, even when a button has focus
    if (!e.repeat) go(toggle);
    else e.preventDefault();
    return;
  }
  if (keyDown(e)) {
    e.preventDefault();
    return;
  }
  if (e.altKey) return;
  const bar = barLen(S.doc);
  const t = S.doc.tracks.find((x) => x.id === S.track);
  const list = shown(S.doc);
  const flip = (key) => t && edit(key, (ed) => { ed.track(t.id)[key] = !t[key]; });
  const step = (d) => {
    const i = list.findIndex((x) => x.id === S.track);
    const n = list[Math.min(list.length - 1, Math.max(0, i + d))];
    if (n) set({ track: n.id });
  };
  const inWidget = e.target.closest?.('[role=slider],[role=spinbutton],[role=listbox],button');
  if (e.key === 'Enter' && e.target.closest?.('button,[role=button]')) return;
  const map = {
    enter: () => rewind(), r: record, c: () => edit('loop', (ed) => { ed.p.loop = { ...ed.p.loop, on: !ed.p.loop.on }; }), k: () => setClick(!S.click),
    x: () => toggleDrawer('mixer'), p: () => toggleDrawer('notes'), e: () => toggleDrawer('steps'), b: () => toggleDrawer('sound'), y: () => togglePanel('browser'), i: () => togglePanel('inspector'),
    '/': () => { if (S.phone) set({ view: 'claude' }); else openClaude(); requestAnimationFrame(() => document.getElementById('ask')?.focus()); },
    a: () => set({ autoView: !S.autoView }), z: zoomFit, 1: () => set({ tool: 'pointer' }), 2: () => set({ tool: 'pencil' }), 3: () => set({ tool: 'cut' }), '?': () => set({ dialog: { kind: 'help' } }),
    m: () => (e.shiftKey && S.regions.length ? setRegions('mute region', (r) => ({ mute: !r.mute })) : flip('mute')), s: () => flip('solo'), l: () => S.regions.forEach(loopToEnd),
    ',': () => { locate(Math.max(0, (Math.ceil(A.pos / bar - 1e-6) - 1) * bar)); reveal(A.pos); }, '.': () => { locate((Math.floor(A.pos / bar + 1e-6) + 1) * bar); reveal(A.pos); },
    delete: () => (S.regions.length ? deleteRegions() : null), backspace: () => (S.regions.length ? deleteRegions() : null),
    ...(inWidget ? {} : { arrowup: () => step(-1), arrowdown: () => step(1) }), escape: () => set({ regions: [], look: null }),
  };
  const f = map[k];
  if (f) go(f);
});
addEventListener('keyup', keyUp);
addEventListener('contextmenu', (e) => !typing(e) && e.preventDefault());
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

// ---------------------------------------------------------------- start
const mq = matchMedia('(max-width: 760px)');
const fit = () => {
  const phone = mq.matches;
  const ch = { phone };
  if (phone !== S.phone) Object.assign(ch, { view: 'tracks', rowH: phone ? 58 : 64 });
  // keep room for the timeline in narrow windows
  if (!phone && innerWidth < 1180 && !S.sized) ch.panels = { ...S.panels, browser: innerWidth > 980, inspector: false };
  if (!phone && !S.sized) ch.drawerH = Math.min(424, Math.max(220, Math.round(innerHeight * 0.49)));
  S.sized = true;
  set(ch);
};
fit();
mq.addEventListener('change', fit);

const host = window.claude?.use ? window.claude : null;
const frame = () => new Promise((ok) => requestAnimationFrame(ok));
/** Resolves once the last change is on screen. */
const drawn = () => frame().then(frame);
let opened = null;
async function boot(kept) {
  const want = new URLSearchParams(location.search).get('demo');
  const live = !want && location.protocol.startsWith('http') && (await connect());
  if (!live) {
    const saved = kept?.doc ? loadProject(kept.doc) : want ? null : await restore();
    openDoc(saved || buildDemo(want || 'night-bus'));
  }
  opened = S.doc;
  const root = document.getElementById('root');
  root.textContent = '';
  render(html`<${App} />`, root);
  locate(S.doc.loop.on ? S.doc.loop.start : 0);
  const fitted = drawn().then(() => (zoomFit(), S.zoom));
  // inside claude.ai the page can borrow Claude and save files
  if (host) {
    set({ claude: { ...S.claude, hosted: 'asking' } });
    setHost(host.use('downloads').catch(() => null));
    host.use('sample').catch(() => null).then(async (s) => {
      set({ claude: { ...S.claude, hosted: s ? 'yes' : 'no' } });
      if (!s) return;
      setSampler(s);
      if (S.phone || innerWidth <= 1300) return;
      const zoom = await fitted;
      set({ panels: { ...S.panels, claude: true } });
      // the panel takes room from the timeline: keep the whole song in view, unless someone has zoomed already
      await drawn();
      if (S.zoom === zoom) zoomFit();
    });
  }
}
// a new version of the hosted page reloads it: take the open project across
host?.hot?.snapshot?.(() => ({ doc: opened && S.doc !== opened && JSON.stringify(S.doc).length < 4e6 ? S.doc : null }));
if (host?.hot?.ready) host.hot.ready(boot);
else boot(host?.hot?.data);
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { DAW: { S, A, set, play, stop, edit } });
