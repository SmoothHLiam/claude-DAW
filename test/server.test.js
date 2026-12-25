import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, mkdtempSync, rmSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundle } from '../tools/bundle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const copy = () => {
  const d = mkdtempSync(join(tmpdir(), 'daw-test-'));
  for (const f of ['src', 'app', 'server', 'tools', 'index.html', 'package.json']) cpSync(join(root, f), join(d, f), { recursive: true });
  return d;
};
function mcp(dir, port) {
  const c = spawn(process.execPath, [join(dir, 'server/mcp.js')], { env: { ...process.env, DAW_PORT: String(port) }, stdio: ['pipe', 'pipe', 'ignore'] });
  const wait = new Map();
  let id = 0;
  createInterface({ input: c.stdout }).on('line', (l) => {
    const m = JSON.parse(l);
    wait.get(m.id)?.(m);
  });
  const send = (method, params) => new Promise((ok) => {
    wait.set(++id, ok);
    c.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args) => (await send('tools/call', { name, arguments: args })).result;
  return { c, send, call, end: () => new Promise((ok) => { c.on('exit', ok); c.stdin.end(); }) };
}
const until = async (f, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await f().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('timed out');
};

test('MCP: a whole session, saved to disk, visible in the window', async () => {
  const dir = copy();
  const port = 5170 + (process.pid % 300);
  const m = mcp(dir, port);
  try {
    const init = await m.send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    const { tools } = (await m.send('tools/list')).result;
    assert.ok(tools.length >= 28 && tools.every((t) => t.description && t.inputSchema.type === 'object'));
    await m.call('new_project', { name: 'Session one', tempo: 100 });
    const b = await m.call('batch', { steps: [{ do: 'write_drums', track: 'Drums', sound: 'trap', pattern: { kick: 'x...x...' } }, { do: 'write_notes', track: 'Missing', notes: 'C4:1' }] });
    assert.match(b.content[0].text, /write_drums: Wrote/);
    assert.match(b.content[0].text, /write_notes: FAILED: No track/);
    const heard = await m.call('listen', { from_bar: 1, to_bar: 2 });
    assert.equal(heard.content[1].mimeType, 'image/png');
    assert.equal(Buffer.from(heard.content[1].data, 'base64').subarray(1, 4).toString(), 'PNG');
    assert.equal((await m.call('write_drums', { track: 'Drums' })).isError, true);
    const url = `http://127.0.0.1:${port}`;
    const st = await (await fetch(url + '/api/state')).json();
    assert.equal(st.project.name, 'Session one');
    assert.match(await (await fetch(url + '/')).text(), /Claude DAW/);
    // only this machine, only our files
    assert.equal((await fetch(url + '/api/run', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://elsewhere.example' }, body: '{"name":"undo"}' })).status, 403);
    assert.equal((await fetch(url + '/package.json')).status, 404);
    assert.equal((await fetch(url + '/app/%2e%2e/server/host.js')).status, 404);
    // a second Claude joins the same project instead of opening its own
    const two = mcp(dir, port);
    await two.send('initialize', { protocolVersion: '2025-06-18' });
    assert.match((await two.call('get_project', {})).content[0].text, /Session one/);
    await two.end();
    const x = await m.call('export_audio', { what: 'song', bits: 16 });
    assert.match(x.content[0].text, /Session one\.wav/);
    assert.match((await m.call('undo', {})).content[0].text, /Took back 1/);
  } finally {
    await m.end();
  }
  const saved = JSON.parse(readFileSync(join(dir, 'projects', 'session-one.json'), 'utf8'));
  assert.equal(saved.name, 'Session one');
  assert.ok(existsSync(join(dir, 'renders', 'Session one.wav')));
  assert.ok(!readdirSync(join(dir, 'projects')).some((f) => f.endsWith('.tmp')));
  rmSync(dir, { recursive: true, force: true });
});

test('live sync: a change from the window reaches Claude and other windows', async () => {
  const dir = copy();
  const port = 5480 + (process.pid % 300);
  const s = spawn(process.execPath, [join(dir, 'server/cli.js'), 'start'], { env: { ...process.env, DAW_PORT: String(port), PATH: '' }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  const post = (p, b) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    await until(async () => (await fetch(url + '/api/ping')).ok);
    const ev = await fetch(url + '/api/events?client=other');
    const rd = ev.body.getReader();
    let got = '';
    const pump = (async () => {
      for (;;) {
        const { value, done } = await rd.read();
        if (done) return;
        got += new TextDecoder().decode(value);
      }
    })().catch(() => {});
    await post('/api/patch', { patch: { tempo: 133 }, client: 'me' });
    assert.match((await post('/api/run', { name: 'get_project' })).text, /133 BPM/);
    await until(async () => /event: patch\ndata: .*"tempo":133/.test(got));
    const bad = await post('/api/run', { name: 'add_track', args: { sound: 'zzzz' } });
    assert.equal(bad.error, true);
    await rd.cancel();
    await pump;
  } finally {
    const gone = new Promise((ok) => s.on('exit', ok));
    s.kill();
    await gone;
  }
  rmSync(dir, { recursive: true, force: true });
});

test('the worklet bundle is one self-contained script that plays', () => {
  const src = bundle('src/engine/worklet.js', { root });
  assert.doesNotMatch(src, /^\s*(import|export)\s/m);
  const box = { sampleRate: 48000, currentTime: 0, console, Math, Float32Array, Float64Array, Int16Array, Uint32Array, Map, Set, Object, Array, String, Number, JSON, Infinity, Date };
  box.globalThis = box;
  box.AudioWorkletProcessor = class {
    constructor() {
      this.port = { postMessage: (m) => (box.last = m) };
    }
  };
  box.registerProcessor = (_, c) => (box.P = c);
  vm.createContext(box);
  vm.runInContext(src, box);
  const p = new box.P();
  p.port.onmessage({ data: { t: 'update', tempo: 120, sig: [4, 4], loop: { on: false }, order: ['d', 'm'], tracks: [{ id: 'd', kind: 'inst', inst: { type: 'drums', kit: 'dusty', params: {} }, fx: [], sends: [], auto: {}, regions: [{ id: 'r', start: 0, len: 4, clip: 4, notes: [{ p: 36, s: 0, d: 1, v: 120 }] }], vol: 0, pan: 0 }, { id: 'm', kind: 'master', fx: [], sends: [], auto: {}, regions: [], vol: 0, pan: 0 }] } });
  p.port.onmessage({ data: { t: 'play', from: 0 } });
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    const o = [new Float32Array(128), new Float32Array(128)];
    p.process([], [o]);
    for (const x of o[0]) peak = Math.max(peak, Math.abs(x));
  }
  assert.ok(peak > 0.05, `peak ${peak}`);
  assert.equal(box.last.playing, true);
});
