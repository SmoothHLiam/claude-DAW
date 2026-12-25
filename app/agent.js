// Claude inside the window. Three ways in, same commands underneath:
//   page    the host page lends us Claude (published on claude.ai)
//   server  the local server runs Claude Code for us
//   watch   Claude Code is working through the MCP server; we show what it does
import { S, set, commit, flash, toast, undo } from './store.js';
import { A, renderNow } from './audio.js';
import { COMMANDS, runCommand, describeProject, SFX_GUIDE, describeDevice } from '../src/core/commands.js';
import { PATCHES, PATCH_CATS, SFX, SFX_CATS, KIT_SOUNDS, LOOPS } from '../src/library/index.js';
import { EFFECTS, deviceSpec } from '../src/core/devices.js';

let sample = null;
let ctl = null;
export function setSampler(s) {
  sample = s;
  set({ claude: { ...S.claude, available: s ? 'page' : S.claude.available } });
}
const push = (m) => set({ claude: { ...S.claude, log: [...S.claude.log, { id: Math.random(), ...m }].slice(-120) } });
const patchLast = (role, ch) => {
  const l = [...S.claude.log];
  for (let i = l.length - 1; i >= 0; i--) {
    if (l[i].role === role) {
      l[i] = { ...l[i], ...ch };
      break;
    }
  }
  set({ claude: { ...S.claude, log: l } });
};
export const say = push;

// ---------------------------------------------------------------- the briefing
const sig = (c) => {
  const args = Object.entries(c.props).map(([k, p]) => {
    const t = p.enum ? p.enum.join('|') : p.type === 'array' ? '[..]' : p.type === 'object' ? '{..}' : '';
    return (c.required || []).includes(k) ? `${k}*${t && ':' + t}` : `${k}${t && ':' + t}`;
  });
  return `${c.name}(${args.join(', ')}): ${c.desc.split('\n')[0]}`;
};
export function briefing() {
  const cmds = COMMANDS.filter((c) => !c.read).map(sig).join('\n');
  const list = (o, cats) => cats.map((c) => `${c}: ${Object.values(o).filter((x) => x.cat === c).map((x) => x.id).join(' ')}`).join('\n');
  const fx = Object.entries(EFFECTS).map(([k]) => `${k}(${deviceSpec(k).params.map((p) => p.id).join(' ')})`).join('; ');
  return `You are Claude, working inside a digital audio workstation. The person sees and hears every change as you make it. Make what they ask for by calling the tools, then say in one or two plain sentences what you made and one thing they could try next. Don't describe what you are about to do at length; do it.

TOOLS
edit({commands: [{name, args}, ...]}) runs project commands in order. Put a whole beat in one call. Errors come back per command; fix and resend only those.
look({track}) returns the project, or one track with its notes and settings. look({device}) lists an effect's or instrument's parameters with ranges.
listen({from_bar, to_bar, tracks}) renders and measures loudness, frequency balance, stereo and timing, and gives advice. Use it once after writing something substantial, then fix what matters.

COMMANDS (* = required; bars count from 1; beats inside a part count from 0)
${cmds}

DRUM ROWS: x hit, X accent, o soft, g ghost, 1-9 velocity, d/t/q = 2/3/4 fast hits, . rest. 16 characters = one bar of 1/16. Pads: kick snare clap rim hat pedal open shaker lowtom midtom hitom conga cowbell perc ride crash.
NOTES: [[beat, "C3", length, velocity], ...] or "C3:1 Eb3:.5 .:.5 [C4 G4]:2@80". C4 is middle C.
CHORDS: "Fm9 | Bbm9 Eb7 | Abmaj9", one bar per |.

SOUND EFFECT LAYERS (design_sfx)
${SFX_GUIDE}

LIBRARY (ids; sounds are level-matched so 0 dB is a good start)
Kits: ${Object.values(KIT_SOUNDS).map((k) => `${k.id} (${k.tags.slice(0, 3).join(', ')})`).join('; ')}
${list(PATCHES, PATCH_CATS)}
Loops: ${Object.values(LOOPS).map((l) => `${l.id} (${l.style} ${l.type})`).join('; ')}
Sound effects:
${list(SFX, SFX_CATS)}
Effects and their parameters: ${fx}

CRAFT
- Beats: 2 or 4 bar drum parts with small changes, ghost notes, swing 0.54-0.62 and humanize 0.2-0.4 where the style is played by hand; keep trap hats and techno tight. Leave space for the snare. Bass follows the kick and the chord roots. Melodies repeat a short idea and vary its end.
- Arrange: build 8 bars that work, then copy_bars and add, remove or automate to make sections. Add markers.
- Mix: kick and bass loudest, keys and pads 6-10 dB under the drums, high-pass what isn't bass, duck bass or pads from the kick with comp side or pump, reverb on sends.
- Effects: layer a short transient, a body and a tail. Start at 0 s. Use several curve points; real sounds bend. Vary 0.2-0.5 for footsteps and hits.
- Edit what exists when asked to change something; don't start over unless asked. new_project only when they want a fresh one or the project is empty.`;
}

// ---------------------------------------------------------------- running commands
const env = {
  render: (p, o) => renderNow(p, { sr: 44100, ...o }),
};
/** Commands from Claude, shown on the timeline as they land. */
export async function perform(name, args) {
  const r = await runCommand(S.doc, name, args, env);
  if (r.project !== S.doc) commit(r.project, name.replace(/_/g, ' '), { by: 'claude', touched: r.touched });
  if (r.touched.length) {
    const t = r.touched.find((id) => S.doc.tracks.some((x) => x.id === id));
    const reg = r.touched.find((id) => S.doc.tracks.some((x) => x.regions.some((q) => q.id === id)));
    set({ ...(t && { track: t }), ...(reg && { editing: reg }) });
    flash(r.touched);
  }
  return r;
}

const TOOLS = [
  {
    name: 'edit', description: 'Run project commands in order. Returns one line per command with ids, or its error.',
    inputSchema: { type: 'object', properties: { commands: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', enum: COMMANDS.filter((c) => !c.read).map((c) => c.name) }, args: { type: 'object' } }, required: ['name'] } } }, required: ['commands'] },
    async execute({ commands }, { signal }) {
      const out = [];
      const list = Array.isArray(commands) ? commands : [];
      if (!list.length) throw new Error('commands must be a list of {name, args}');
      for (const c of list) {
        if (signal.aborted) break;
        const args = { ...(c.args || {}) };
        // accept arguments given beside the name instead of inside args
        for (const [k, v] of Object.entries(c)) if (!['name', 'args'].includes(k)) args[k] = v;
        try {
          const r = await perform(String(c.name), args);
          push({ role: 'did', name: c.name, text: r.text.split('\n')[0] });
          out.push(`${c.name}: ${r.text}`);
        } catch (e) {
          push({ role: 'did', name: c.name, text: e.message, bad: true });
          out.push(`${c.name} FAILED: ${e.message}`);
        }
        await new Promise((ok) => setTimeout(ok, 60)); // let the window draw each step
      }
      return out.join('\n').slice(0, 24000);
    },
  },
  {
    name: 'look', description: 'Read the project. {} for an overview, {track} for one track with notes and settings, {device} for the parameters of an instrument or effect.',
    inputSchema: { type: 'object', properties: { track: { type: 'string' }, device: { type: 'string' } } },
    async execute({ track, device }) {
      if (device) return describeDevice(String(device));
      return (await runCommand(S.doc, 'get_project', track ? { track: String(track) } : {}, env)).text.slice(0, 24000);
    },
  },
  {
    name: 'listen', description: 'Render part of the song and measure it: loudness, balance against a typical mix, stereo, onsets, per-track levels, advice. Give tracks to hear only those; one short sound also returns its pitch and brightness over time.',
    inputSchema: { type: 'object', properties: { from_bar: { type: 'number' }, to_bar: { type: 'number' }, tracks: { type: 'array', items: { type: 'string' } } } },
    async execute(a) {
      push({ role: 'did', name: 'listen', text: 'Listening…' });
      try {
        const r = await runCommand(S.doc, 'listen', a, env);
        patchLast('did', { text: r.text.split('\n').slice(0, 2).join(' · ') });
        return r.text;
      } catch (e) {
        patchLast('did', { text: e.message, bad: true });
        throw e;
      }
    },
  },
];

const ERR = {
  not_granted: 'Claude needs your permission to work on this page. Reload to be asked again.', sampling_disabled: 'Claude isn\'t available for this account.', rate_limited: 'Too many requests for now. Try again in a little while.',
  session_expired: 'Sign in to Claude again, then retry.', refused: 'Claude declined that request. Try asking for something else.', tools_unavailable: 'This app version can\'t let Claude edit the page yet. Try it in a browser.', upstream_error: 'The connection dropped. What was made so far is kept.',
  prompt_too_large: 'This project is too big to send to Claude here. Ask from Claude Code instead.', empty_completion: 'Claude had no answer to that. Try asking in other words.',
};

export async function ask(text) {
  text = text.trim();
  if (!text || S.claude.busy) return;
  const mode = S.claude.available;
  push({ role: 'you', text });
  const before = S.past.length;
  set({ claude: { ...S.claude, busy: true } });
  const t0 = performance.now();
  try {
    if (mode === 'page') await askPage(text);
    else if (mode === 'server') await askServer(text);
    else push({ role: 'note', text: 'Claude isn\'t connected to this window.' });
  } catch (e) {
    if (e?.code !== 'cancelled' && e?.name !== 'AbortError') push({ role: 'note', bad: true, text: ERR[e?.code] || (e?.code ? 'Claude can\'t work from this view right now.' : e?.message) || 'Something went wrong.' });
    else push({ role: 'note', text: 'Stopped. What was made so far is kept.' });
  }
  const n = S.past.length - before;
  if (n > 0) push({ role: 'sum', n, secs: Math.round((performance.now() - t0) / 1000) });
  set({ claude: { ...S.claude, busy: false } });
}
export const stopAsk = () => ctl?.abort();

async function askPage(text) {
  ctl = new AbortController();
  const lim = await sample.limits().catch(() => null);
  if (lim && !lim.tools) throw { code: 'tools_unavailable' };
  // earlier turns, newest last, without the play-by-play
  const past = S.claude.log.slice(0, -1).filter((m) => (m.role === 'you' || m.role === 'claude') && m.text).slice(-8).map((m) => ({ role: m.role === 'you' ? 'user' : 'assistant', content: m.text }));
  const sel = S.doc.tracks.find((t) => t.id === S.track);
  const now = `PROJECT NOW\n${describeProject(S.doc)}\nSelected track: ${sel ? `${sel.id} "${sel.name}"` : 'none'}. Playhead at bar ${(A.pos / ((S.doc.sig[0] * 4) / S.doc.sig[1]) + 1).toFixed(2)}.`;
  push({ role: 'claude', text: '', live: true });
  try {
    const r = await sample([{ role: 'user', content: briefing() }, ...past, { role: 'user', content: `${now}\n\nREQUEST: ${text}` }], {
      tools: TOOLS, signal: ctl.signal, cache: false, modelTier: lim?.modelTiers?.includes('inherit') ? 'inherit' : 'default',
      onText: ({ text: t }) => patchLast('claude', { text: t }),
    });
    patchLast('claude', { text: r.text, live: false });
  } catch (e) {
    patchLast('claude', { text: e?.text || '', live: false });
    throw e;
  }
}

async function askServer(text) {
  ctl = new AbortController();
  const sel = S.doc.tracks.find((t) => t.id === S.track);
  const res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, selected: sel && `${sel.id} "${sel.name}"` }), signal: ctl.signal });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'The local server refused the request.');
  push({ role: 'claude', text: '', live: true });
  const rd = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let got = '';
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        if (!l.trim()) continue;
        const m = JSON.parse(l);
        if (m.text) patchLast('claude', { text: (got = got ? got + '\n\n' + m.text : m.text) });
        if (m.error) throw new Error(m.error);
      }
    }
  } finally {
    patchLast('claude', { live: false });
  }
}

/** Take back everything Claude did in its last turn. */
export function undoTurn(n) {
  for (let i = 0; i < n; i++) undo();
  toast(`Took back ${n} change${n === 1 ? '' : 's'}`);
}
