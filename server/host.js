// Holds the open project, runs commands on it, keeps it on disk, and tells every window.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync, renameSync } from 'node:fs';
import { join, basename } from 'node:path';
import { newProject, loadProject, applyPatch, diffProject, barToBeat, barLen, beatToBar } from '../src/core/project.js';
import { COMMANDS, runCommand, command, describeProject } from '../src/core/commands.js';
import { songEnd } from '../src/core/timing.js';
import { decodeAll } from '../src/core/assets.js';
import { render } from '../src/engine/render.js';
import { loudness, peakRms } from '../src/core/analyze.js';
import { DEMOS, buildDemo } from '../src/library/demos.js';
import { wav } from '../src/core/files.js';
import { picture } from './picture.js';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';
const clean = (s) => String(s).replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'sound';

export class Host {
  constructor(root) {
    this.root = root;
    this.dir = join(root, 'projects');
    this.out = join(root, 'renders');
    this.listeners = new Set();
    this.past = [];
    this.future = [];
    this.saveT = null;
    this.file = null;
    const last = this.latest();
    if (last) this.load(last);
    else {
      this.project = buildDemo('night-bus');
      this.file = null; // nothing is written until something changes
    }
  }
  emit(type, data) {
    for (const f of this.listeners) f(type, data);
  }
  files() {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => ({ f, t: statSync(join(this.dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.f);
  }
  latest() {
    return this.files()[0];
  }
  load(f) {
    try {
      this.project = loadProject(JSON.parse(readFileSync(join(this.dir, f), 'utf8')));
      this.file = f;
    } catch (e) {
      if (!this.project) {
        this.project = newProject();
        this.file = null;
      }
      throw e;
    }
  }
  save() {
    clearTimeout(this.saveT);
    this.saveT = null;
    mkdirSync(this.dir, { recursive: true });
    if (!this.file) {
      const base = slug(this.project.name);
      let f = `${base}.json`;
      for (let i = 2; existsSync(join(this.dir, f)); i++) f = `${base}-${i}.json`;
      this.file = f;
    }
    // write beside, then swap, so a crash never leaves half a file
    const to = join(this.dir, this.file);
    writeFileSync(to + '.tmp', JSON.stringify(this.project));
    renameSync(to + '.tmp', to);
    return to;
  }
  saveSoon() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.save(), 400);
    this.saveT.unref?.();
  }
  /** Take a new version of the project. */
  put(next, { by = 'you', client, label, touched } = {}) {
    const before = this.project;
    if (next === before) return;
    this.past.push(before);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.project = next;
    this.emit('patch', { patch: diffProject(before, next), by, client, label, touched });
    this.saveSoon();
  }
  patch(patch, client) {
    this.put(applyPatch(this.project, patch), { client });
  }
  open(project, client, file = null) {
    if (this.saveT) this.save();
    this.project = project;
    this.file = file;
    this.past = [];
    this.future = [];
    this.emit('project', { project, client });
    if (!file) this.saveSoon();
  }

  /** Run a command by name. Returns {text, image?, error?}. */
  async run(name, args = {}, { by = 'claude' } = {}) {
    try {
      const r = EXTRA[name] ? await EXTRA[name].run(this, args) : await this.command(name, args, by);
      const out = typeof r === 'string' ? { text: r } : r;
      if (by === 'claude' && name !== 'batch') this.emit('did', { name, text: out.text.split('\n')[0].slice(0, 220) });
      return out;
    } catch (e) {
      if (by === 'claude' && name !== 'batch') this.emit('did', { name, text: e.message, bad: true });
      return { text: e.message, error: true };
    }
  }
  async command(name, args, by) {
    let image;
    const env = {
      render: async (p, o) => render(p, { sr: 44100, ...o, assets: decodeAll(p.assets) }),
      heard: (audio) => {
        if (args.picture === false) return;
        const spb = 60 / this.project.tempo;
        const from = barToBeat(this.project, args.from_bar ?? 1);
        const bars = [];
        for (let b = Math.ceil(from / barLen(this.project)) * barLen(this.project); (b - from) * spb < audio.l.length / audio.sr; b += barLen(this.project)) bars.push((b - from) * spb);
        image = picture(audio, bars.length > 48 ? bars.filter((_, i) => i % 4 === 0) : bars);
      },
    };
    const { picture: _, ...clean } = args;
    const before = this.project;
    const r = await runCommand(before, name, name === 'listen' ? clean : args, env);
    if (r.project !== before) {
      if (name === 'new_project') {
        this.open(r.project);
        this.past = [before];
      } else {
        // something may have changed in the window while a slow command ran
        const next = this.project === before ? r.project : applyPatch(this.project, diffProject(before, r.project));
        this.put(next, { by, label: name.replace(/_/g, ' '), touched: r.touched });
      }
    }
    return { text: r.text + (image ? '\nPicture: waveform above, spectrogram below (30 Hz to 16 kHz, dotted lines at 100 Hz, 1 kHz, 10 kHz; vertical lines are bars).' : ''), image };
  }

  exportAudio(a) {
    const p = this.project;
    const sr = a.sample_rate === 44100 ? 44100 : 48000;
    const bits = [16, 24, 32].includes(a.bits) ? a.bits : 24;
    const assets = decodeAll(p.assets);
    mkdirSync(this.out, { recursive: true });
    const level = (o) => {
      if (a.loudness === undefined || a.loudness === null) return o;
      const pk = peakRms(o.l, o.r).peak;
      const g = Math.pow(10, Math.min(+a.loudness - loudness(o.l, o.r, o.sr).lufs, -1 - pk) / 20);
      for (const c of [o.l, o.r]) for (let i = 0; i < c.length; i++) c[i] *= g;
      return o;
    };
    const write = (rel, o) => {
      const to = join(this.out, rel);
      mkdirSync(join(to, '..'), { recursive: true });
      writeFileSync(to, wav(o.l, o.r, sr, bits));
      const q = peakRms(o.l, o.r);
      return `${to} (${(o.l.length / sr).toFixed(2)} s, ${loudness(o.l, o.r, sr).lufs.toFixed(1)} LUFS, peak ${q.peak.toFixed(1)} dB)`;
    };
    const name = clean(a.name || p.name);
    if (a.what === 'sfx') {
      const want = a.tracks?.map((x) => String(x).toLowerCase());
      const list = p.tracks.filter((t) => t.inst?.type === 'sfx' && t.regions.length && (!want || want.includes(t.id) || want.includes(t.name.toLowerCase())));
      if (!list.length) throw new Error('There are no sound-effect tracks to export.');
      return [`Exported ${list.length} effects:`, ...list.map((t) => {
        const r = t.regions[0];
        const q = { ...p, tracks: p.tracks.map((x) => (x.id === t.id ? { ...x, regions: [r] } : x)) };
        const o = render(q, { from: r.start, to: r.start + r.len, sr, solo: [t.id], tail: 5, assets });
        let n = o.l.length;
        while (n > 64 && Math.abs(o.l[n - 1]) < 0.0004 && Math.abs(o.r[n - 1]) < 0.0004) n--;
        n = Math.min(o.l.length, n + 480);
        const cut = { l: o.l.slice(0, n), r: o.r.slice(0, n), sr };
        for (let i = 0; i < Math.min(n, 288); i++) {
          cut.l[n - 1 - i] *= i / 288;
          cut.r[n - 1 - i] *= i / 288;
        }
        return '  ' + write(join(name, `${clean(t.name)}.wav`), level(cut));
      })].join('\n');
    }
    const from = a.from_bar ? barToBeat(p, a.from_bar) : a.what === 'loop' ? p.loop.start : 0;
    const to = a.to_bar ? barToBeat(p, a.to_bar) : a.what === 'loop' ? p.loop.end : songEnd(p);
    if (!(to > from)) throw new Error('There is nothing to export in that range.');
    const loop = a.what === 'loop';
    const o = level(render(p, { from, to, sr, stems: a.stems, exact: loop, tail: loop ? 0 : 8, assets }));
    const out = [`Exported ${write(`${name}${loop ? ' loop' : ''}.wav`, o)}`];
    for (const [id, s] of Object.entries(o.stems || {})) if (peakRms(s.l, s.r).peak > -80) out.push('  ' + write(join(`${name} stems`, `${clean(p.tracks.find((t) => t.id === id).name)}.wav`), { ...s, sr }));
    return out.join('\n');
  }
}

const S = (description) => ({ type: 'string', description });
const N = (description) => ({ type: 'number', description });
/** Commands that need the disk, the clock or the open window. */
export const EXTRA = {
  batch: {
    desc: 'Run several commands in one call, in order. Use this to write a whole beat at once. Each step is {"do": "write_drums", ...its arguments}. A failed step is reported and the rest still run.',
    props: { steps: { type: 'array', description: 'Steps, e.g. [{"do":"add_track","name":"Drums","sound":"dusty"},{"do":"write_drums","track":"Drums","pattern":{...}}].', items: { type: 'object', properties: { do: { type: 'string' } }, required: ['do'] } } }, required: ['steps'],
    async run(h, a) {
      const out = [];
      let image;
      for (const s of a.steps || []) {
        const { do: name, args, ...rest } = s;
        const r = await h.run(name, { ...rest, ...args });
        if (r.image) image = r.image;
        out.push(`${name}: ${r.error ? 'FAILED: ' : ''}${r.text}`);
      }
      return { text: out.join('\n') || 'No steps given.', image };
    },
  },
  export_audio: {
    desc: 'Render WAV files into renders/. what: song (default), loop (cut exactly on the loop range, repeats without a gap), or sfx (every sound effect as its own trimmed file).',
    props: { what: { type: 'string', enum: ['song', 'loop', 'sfx'] }, name: S('File name, default the project name.'), from_bar: N('First bar.'), to_bar: N('Bar to stop at.'), tracks: { type: 'array', items: { type: 'string' }, description: 'For sfx: only these tracks.' }, stems: { type: 'boolean', description: 'Also write one file per track.' }, bits: { type: 'number', enum: [16, 24, 32] }, sample_rate: { type: 'number', enum: [44100, 48000] }, loudness: N('Target LUFS, e.g. -14. Default: as mixed.') },
    run: (h, a) => h.exportAudio(a),
  },
  save_project: {
    desc: 'Projects save themselves after every change. Use this to save a copy under a new name.', props: { name: S('New name for the copy.') },
    run(h, a) {
      if (a.name) {
        h.save();
        h.file = null;
        h.put({ ...h.project, name: String(a.name).slice(0, 80) }, { by: 'claude', label: 'save as' });
      }
      return `Saved ${h.save()}`;
    },
  },
  open_project: {
    desc: `Open a saved project, or a demo to learn from: ${Object.keys(DEMOS).join(', ')}.`, props: { name: S('Name from list_projects, or a demo id.') }, required: ['name'],
    run(h, a) {
      const id = slug(a.name);
      const f = h.files().find((x) => x === a.name || x === `${id}.json` || basename(x, '.json') === id);
      if (f) h.open(loadProject(JSON.parse(readFileSync(join(h.dir, f), 'utf8'))), undefined, f);
      else if (DEMOS[id]) h.open(buildDemo(id));
      else throw new Error(`No project "${a.name}". Saved: ${h.files().map((x) => basename(x, '.json')).join(', ') || 'none yet'}. Demos: ${Object.keys(DEMOS).join(', ')}.`);
      return `Opened ${describeProject(h.project)}`;
    },
  },
  list_projects: {
    desc: 'List saved projects and demos.', props: {}, read: true,
    run: (h) => `Saved: ${h.files().map((f) => basename(f, '.json') + (f === h.file ? ' (open)' : '')).join(', ') || 'none yet'}\nDemos: ${Object.entries(DEMOS).map(([k, d]) => `${k} (${d.desc})`).join(', ')}`,
  },
  undo: {
    desc: 'Take back the last change, or several.', props: { steps: N('How many, default 1.') },
    run(h, a) {
      let n = 0;
      for (let i = 0; i < Math.max(1, a.steps || 1) && h.past.length; i++, n++) {
        const back = h.past.pop();
        h.future.push(h.project);
        const before = h.project;
        h.project = back;
        h.emit('patch', { patch: diffProject(before, back), by: 'claude', label: 'undo' });
      }
      if (!n) return 'Nothing to undo.';
      h.saveSoon();
      return `Took back ${n} change${n === 1 ? '' : 's'}. ${describeProject(h.project).split('\n')[0]}`;
    },
  },
  transport: {
    desc: 'Play, stop or move the playhead in the open window, so the person can hear it.', props: { action: { type: 'string', enum: ['play', 'stop', 'locate'] }, bar: N('Bar to start from.') }, required: ['action'],
    run(h, a) {
      const beat = a.bar !== undefined ? barToBeat(h.project, a.bar) : undefined;
      if (!h.windows) return 'No window is open, so there is nothing to play through. The person can open the address from the server instructions.';
      h.emit('transport', { action: a.action, beat });
      return `${{ play: 'Playing', stop: 'Stopped', locate: 'Moved' }[a.action]}${beat !== undefined ? ` at bar ${beatToBar(h.project, beat)}` : ''}. (A browser only starts sound after the person has clicked in the window once.)`;
    },
  },
};

/** Every tool, in the order Claude should meet them. */
export function tools() {
  const from = (n) => {
    const c = command(n);
    const props = n === 'listen' ? { ...c.props, picture: { type: 'boolean', description: 'false leaves out the spectrogram image.' } } : c.props;
    return { name: n, desc: c.desc, props, required: c.required, read: c.read };
  };
  const ex = (n) => ({ name: n, ...EXTRA[n] });
  const core = COMMANDS.map((c) => c.name);
  return [...core.slice(0, 5).map(from), ex('batch'), ...core.slice(5).map(from), ex('export_audio'), ex('transport'), ex('undo'), ex('open_project'), ex('list_projects'), ex('save_project')];
}
