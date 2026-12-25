#!/usr/bin/env node
// npm start, plus a few things that are handy from a terminal or a script.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Host, tools } from './host.js';
import { serve, ping, hasClaude, portFromEnv } from './http.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [cmd = 'start', ...rest] = process.argv.slice(2);
const port = portFromEnv();
const flag = (n) => {
  const i = rest.indexOf('--' + n);
  return i < 0 ? undefined : rest[i + 1]?.startsWith('--') || rest[i + 1] === undefined ? true : rest[i + 1];
};
const HELP = `Claude DAW

  npm start                         open the window at http://localhost:${port}
  npm run daw -- run <command> '<json>'    run one command on the open project, e.g.
                                    run write_drums '{"track":"Drums","pattern":{"kick":"x...x..."}}'
  npm run daw -- commands           list every command
  npm run daw -- render <file.json|demo> [out.wav] [--stems] [--bars 5-13]
  npm run daw -- sfx <id> [out.wav] render one library sound effect

Set DAW_PORT to use another port.`;

if (cmd === 'start') {
  if (await ping(port)) {
    console.log(`Claude DAW is already running at http://localhost:${port}`);
    process.exit(0);
  }
  const host = new Host(root);
  const ask = hasClaude();
  try {
    await serve(host, { port, root, ask });
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken by something else. Try: DAW_PORT=${port + 1} npm start` : e.message);
    process.exit(1);
  }
  console.log(`Claude DAW   http://localhost:${port}\nProject      ${host.project.name}\nClaude       ${ask ? 'ready in the window, or run "claude" in this folder' : 'install Claude Code to ask for beats in the window'}`);
  const quit = () => {
    if (host.saveT) host.save();
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
} else if (cmd === 'run') {
  const [name, json = '{}'] = rest;
  let args;
  try {
    args = JSON.parse(json);
  } catch (e) {
    console.error(`The arguments aren't valid JSON: ${e.message}`);
    process.exit(1);
  }
  let r;
  if (await ping(port)) r = await fetch(`http://127.0.0.1:${port}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, args }) }).then((x) => x.json());
  else {
    const host = new Host(root);
    r = await host.run(name, { picture: false, ...args });
    if (host.saveT) host.save();
  }
  (r.error ? console.error : console.log)(r.text);
  process.exit(r.error ? 1 : 0);
} else if (cmd === 'commands') {
  for (const t of tools()) console.log(`${t.name}\n  ${t.desc.split('\n')[0]}\n  ${Object.keys(t.props).map((k) => (t.required?.includes(k) ? k + '*' : k)).join(', ')}\n`);
} else if (cmd === 'render' || cmd === 'sfx') {
  const { loadProject, newProject, barToBeat } = await import('../src/core/project.js');
  const { runSync } = await import('../src/core/commands.js');
  const { render } = await import('../src/engine/render.js');
  const { DEMOS, buildDemo } = await import('../src/library/demos.js');
  const { decodeAll } = await import('../src/core/assets.js');
  const { wav } = await import('../src/core/files.js');
  const { analyze, describe } = await import('../src/core/analyze.js');
  const [what, out] = rest.filter((x) => !x.startsWith('--') && x !== flag('bars'));
  if (!what) {
    console.log(HELP);
    process.exit(1);
  }
  const p = cmd === 'sfx' ? runSync(newProject({ tempo: 60 }), 'design_sfx', { name: what, base: what, bar: 1 }).project : existsSync(what) ? loadProject(JSON.parse(readFileSync(what, 'utf8'))) : DEMOS[what] ? buildDemo(what) : null;
  if (!p) {
    console.error(`No file or demo called "${what}". Demos: ${Object.keys(DEMOS).join(', ')}`);
    process.exit(1);
  }
  const [a, b] = String(flag('bars') || '').split('-').map(Number);
  const o = render(p, { sr: 48000, stems: !!flag('stems'), assets: decodeAll(p.assets), ...(b ? { from: barToBeat(p, a), to: barToBeat(p, b) } : {}) });
  const to = resolve(out || join(root, 'renders', `${p.name === 'Untitled' ? what : p.name}.wav`));
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, wav(o.l, o.r, 48000, 24));
  for (const [id, s] of Object.entries(o.stems)) writeFileSync(to.replace(/\.wav$/, ` - ${p.tracks.find((t) => t.id === id).name}.wav`), wav(s.l, s.r, 48000, 24));
  console.log(describe(analyze(o, { tempo: p.tempo, kind: cmd === 'sfx' ? 'sfx' : 'mix' }), to));
} else console.log(HELP);
