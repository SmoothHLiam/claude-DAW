// Keeps this window and the local server in step. Without a server, work is kept in the browser.
import { S, set, onDoc, remote, openDoc, toast, diffProject } from './store.js';
import { play, stop, locate, forgetAssets, renderNow } from './audio.js';
import { say } from './agent.js';
import { zoomFit } from './ui/view.js';
import { loadProject } from '../src/core/project.js';

const me = Math.random().toString(36).slice(2);

// ---------------------------------------------------------------- browser storage
const db = () => new Promise((ok, no) => {
  const r = indexedDB.open('claude-daw', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function put(doc) {
  const d = await db();
  d.transaction('docs', 'readwrite').objectStore('docs').put(doc, 'current');
}
export async function restore() {
  try {
    const d = await db();
    const doc = await new Promise((ok, no) => {
      const r = d.transaction('docs').objectStore('docs').get('current');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return doc ? loadProject(doc) : null;
  } catch {
    return null;
  }
}
let saveT = 0;
const saveSoon = () => {
  clearTimeout(saveT);
  saveT = setTimeout(() => put(S.doc).catch(() => {}), 700);
};

// ---------------------------------------------------------------- live server
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
let queue = Promise.resolve();

/** Try the local server. Resolves true when there is one. */
export async function connect() {
  // only our own server on this machine speaks this protocol
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return false;
  let st;
  try {
    const r = await fetch('/api/state', { signal: AbortSignal.timeout?.(1500) });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) return false;
    st = await r.json();
  } catch {
    return false;
  }
  openDoc(loadProject(st.project), { origin: 'remote' });
  set({ link: 'on', claude: { ...S.claude, available: st.ask ? 'server' : 'watch' } });
  const es = new EventSource(`/api/events?client=${me}`);
  let first = true;
  es.addEventListener('hello', async () => {
    set({ link: 'on' });
    if (!first) {
      // the server restarted or we slept: take its version
      const r = await fetch('/api/state').then((x) => x.json()).catch(() => null);
      if (r) openDoc(loadProject(r.project), { origin: 'remote' });
    }
    first = false;
  });
  es.addEventListener('patch', (e) => {
    const m = JSON.parse(e.data);
    if (m.client === me) return;
    remote(m.patch, { by: m.by || 'claude', label: m.label || 'Claude\'s change', touched: m.touched });
    const t = m.touched?.find((id) => S.doc.tracks.some((x) => x.id === id));
    if (t && m.by === 'claude') set({ track: t });
  });
  es.addEventListener('project', (e) => {
    const m = JSON.parse(e.data);
    if (m.client === me) return;
    stop();
    forgetAssets();
    openDoc(loadProject(m.project), { origin: 'remote' });
    locate(0);
    requestAnimationFrame(zoomFit);
    toast(`Opened ${m.project.name}`);
  });
  es.addEventListener('did', (e) => {
    const m = JSON.parse(e.data);
    say({ role: 'did', name: m.name, text: m.text, bad: m.bad });
    if (!S.panels.claude && !S.phone) set({ panels: { ...S.panels, claude: true } });
  });
  es.addEventListener('transport', (e) => {
    const m = JSON.parse(e.data);
    if (m.action === 'play') play(m.beat);
    else if (m.action === 'stop') stop();
    else if (m.action === 'locate') locate(m.beat);
  });
  es.onerror = () => set({ link: 'lost' });
  return true;
}

onDoc((before, after, origin) => {
  if (S.link) {
    if (origin !== 'local') return;
    const patch = diffProject(before, after);
    // a different project altogether: send it whole
    const fresh = !S.past.length && before.tracks.length && !after.tracks.some((t) => before.tracks.includes(t));
    if (patch) queue = queue.then(() => (fresh ? post('/api/open', { project: after, client: me }) : post('/api/patch', { patch, client: me }))).catch(() => set({ link: 'lost' }));
  } else saveSoon();
});
export { renderNow };
