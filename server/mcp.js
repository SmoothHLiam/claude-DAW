#!/usr/bin/env node
// MCP server over stdio, no packages needed. If a DAW window's server is already running it joins
// that one; otherwise it opens the project itself and serves the window too, so the person can watch.
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tools, Host } from './host.js';
import { serve, ping, portFromEnv } from './http.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = portFromEnv();
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const log = (...a) => console.error('[daw]', ...a);

let host = null;
let ready = null;
/** Join a running DAW, or become one. */
function connect() {
  ready ||= (async () => {
    if (await ping(port)) return 'joined';
    host = new Host(root);
    try {
      await serve(host, { port, root });
      log(`window at http://localhost:${port}`);
    } catch (e) {
      log(`no window (${e.message}); tools still work`);
    }
    return 'own';
  })();
  return ready;
}
async function call(name, args) {
  const how = await connect();
  if (how === 'own') return host.run(name, args);
  const post = () => fetch(`http://127.0.0.1:${port}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, args }) }).then((r) => r.json());
  try {
    const r = await post();
    return { ...r, image: r.image && Buffer.from(r.image, 'base64') };
  } catch {
    // the other server went away: take over
    ready = null;
    return call(name, args);
  }
}

const LIST = tools();
const NAMES = new Set(LIST.map((t) => t.name));
const INSTRUCTIONS = `A digital audio workstation for making beats and sound effects. ${process.env.DAW_IN_WINDOW ? 'The person is looking at the window now and sees every change; no need to mention its address.' : `Everything you do appears live in a window at http://localhost:${port} : give the person that link when you start.`}
Work like this: new_project (or get_project to continue), then batch with add_track + write_drums / write_notes / write_chords, then listen to measure the result and see a spectrogram, fix what it points out, build sections with copy_bars, and export_audio when it's ready.
For sound effects use design_sfx (describe_device type "sfx" explains layers), listen with tracks:[that track], refine, then export_audio what:"sfx".
Bars count from 1, beats inside a part from 0, C4 is middle C, sounds are level-matched so 0 dB is a good start. Projects save themselves in projects/, audio goes to renders/.`;

async function handle(m) {
  const { id, method, params } = m;
  switch (method) {
    case 'initialize':
      return send({ id, result: { protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'claude-daw', title: 'Claude DAW', version: '1.0.0' }, instructions: INSTRUCTIONS } });
    case 'ping':
      return send({ id, result: {} });
    case 'tools/list':
      return send({
        id,
        result: {
          tools: LIST.map((t) => ({
            name: t.name, title: t.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), description: t.desc,
            inputSchema: { type: 'object', properties: t.props, ...(t.required?.length ? { required: t.required } : {}) },
            annotations: { readOnlyHint: !!t.read, destructiveHint: false, openWorldHint: false },
          })),
        },
      });
    case 'tools/call': {
      if (!NAMES.has(params?.name)) return send({ id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } });
      const r = await call(params.name, params.arguments || {});
      return send({ id, result: { content: [{ type: 'text', text: r.text }, ...(r.image ? [{ type: 'image', data: r.image.toString('base64'), mimeType: 'image/png' }] : [])], ...(r.error ? { isError: true } : {}) } });
    }
    default:
      if (id !== undefined) send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
  return undefined;
}

let queue = Promise.resolve();
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  // tool calls change one project, so they run one after another
  const run = () => handle(m).catch((e) => m.id !== undefined && send({ id: m.id, error: { code: -32603, message: String(e?.message || e) } }));
  if (m.method === 'tools/call') queue = queue.then(run);
  else run();
});
const quit = async () => {
  await queue.catch(() => {});
  if (host?.saveT) host.save();
  process.exit(0);
};
rl.on('close', quit);
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
// open the window early so the person can watch from the first note
connect().catch((e) => log(e.message));
