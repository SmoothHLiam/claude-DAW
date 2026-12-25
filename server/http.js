// The local web server: the window's files, live sync, and a door for Claude Code.
// It listens on this machine only and refuses requests that come from other sites.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { serveStatic } from './static.js';
import { loadProject } from '../src/core/project.js';

const body = (req, max = 80e6) => new Promise((ok, no) => {
  const parts = [];
  let n = 0;
  req.on('data', (c) => {
    n += c.length;
    if (n > max) {
      no(new Error('too large'));
      req.destroy();
    } else parts.push(c);
  });
  req.on('end', () => {
    try {
      ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {});
    } catch (e) {
      no(e);
    }
  });
  req.on('error', no);
});

export const hasClaude = () => {
  const r = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 8000 });
  return r.status === 0;
};

export function serve(host, { port, root, ask = false }) {
  const streams = new Map();
  host.listeners.add((type, data) => {
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of streams.values()) res.write(msg);
  });
  const chat = { session: null, child: null };
  const local = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    const json = (code, o) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(o));
    };
    // a page on another site can reach localhost through the browser: turn it away
    const from = req.headers.origin;
    if (!local.has(req.headers.host || '') || (from && !local.has(from.replace(/^https?:\/\//, '')))) return json(403, { error: 'This server only talks to this machine.' });
    try {
      if (!url.pathname.startsWith('/api/')) return await serveStatic(root, url.pathname, res);
      const at = `${req.method} ${url.pathname}`;
      if (at === 'GET /api/ping') return json(200, { app: 'claude-daw', name: host.project.name });
      if (at === 'GET /api/state') return json(200, { project: host.project, ask });
      if (at === 'GET /api/events') {
        const id = url.searchParams.get('client') || String(Math.random());
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('event: hello\ndata: {}\n\n');
        streams.set(id, res);
        host.windows = streams.size;
        const beat = setInterval(() => res.write(': \n\n'), 25000);
        req.on('close', () => {
          clearInterval(beat);
          if (streams.get(id) === res) streams.delete(id);
          host.windows = streams.size;
        });
        return undefined;
      }
      if (req.method !== 'POST') return json(404, { error: 'Not found' });
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'Send JSON.' });
      const m = await body(req);
      if (at === 'POST /api/patch') {
        host.patch(m.patch, m.client);
        return json(200, { ok: true });
      }
      if (at === 'POST /api/open') {
        host.open(loadProject(m.project), m.client);
        return json(200, { ok: true });
      }
      if (at === 'POST /api/run') {
        const r = await host.run(String(m.name), m.args || {});
        return json(200, { text: r.text, error: r.error, image: r.image?.toString('base64') });
      }
      if (at === 'POST /api/ask') return await askClaude(m, req, res, json);
      return json(404, { error: 'Not found' });
    } catch (e) {
      if (!res.headersSent) json(400, { error: String(e.message || e) });
      else res.end();
      return undefined;
    }
  });

  /** Run Claude Code with only the DAW's tools and stream back what it says. */
  function askClaude(m, req, res, json) {
    if (!ask) return json(503, { error: 'Claude Code isn\'t installed on this machine.' });
    if (chat.child) return json(409, { error: 'Claude is still working on the last request.' });
    const text = String(m.text || '').slice(0, 8000);
    if (!text) return json(400, { error: 'Ask for something.' });
    const cfg = JSON.stringify({ mcpServers: { daw: { command: process.execPath, args: [join(root, 'server', 'mcp.js')], env: { DAW_PORT: String(port), DAW_IN_WINDOW: '1' } } } });
    const args = ['-p', `${text}${m.selected ? `\n\n(Selected track in the window: ${m.selected})` : ''}`, '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--mcp-config', cfg, '--tools', '', '--allowedTools', 'mcp__daw',
      '--append-system-prompt', 'You are working inside a DAW window. The person watches and hears each change. Use the daw tools, prefer batch for writing whole parts, call listen once after substantial work and fix what matters. Finish with one or two plain sentences: what you made and one idea for next.'];
    if (chat.session) args.push('--resume', chat.session);
    const child = spawn('claude', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    chat.child = child;
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    const send = (o) => res.write(JSON.stringify(o) + '\n');
    let buf = '';
    let err = '';
    let said = false;
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        let e;
        try {
          e = JSON.parse(l);
        } catch {
          continue;
        }
        if (e.session_id) chat.session = e.session_id;
        if (e.type === 'assistant') for (const c of e.message?.content || []) if (c.type === 'text' && c.text.trim()) (said = true), send({ text: c.text.trim() });
        if (e.type === 'result' && e.is_error) send({ error: String(e.result || 'Claude Code stopped with an error.') });
        else if (e.type === 'result' && !said && e.result) send({ text: e.result });
      }
    });
    child.stderr.on('data', (d) => (err = (err + d).slice(-600)));
    child.on('error', (e) => {
      send({ error: e.message });
      res.end();
      chat.child = null;
    });
    child.on('close', (code) => {
      if (code && !said) {
        send({ error: err.trim() || `Claude Code exited with code ${code}.` });
        chat.session = null;
      }
      chat.child = null;
      res.end();
    });
    res.on('close', () => !child.killed && child.exitCode === null && child.kill());
    return undefined;
  }

  return new Promise((ok, no) => {
    server.once('error', no);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}

export const DEFAULT_PORT = 4848;
export const portFromEnv = () => +process.env.DAW_PORT || DEFAULT_PORT;
/** Is a DAW already running there? */
export async function ping(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(900) });
    const j = await r.json();
    return j.app === 'claude-daw' ? j : null;
  } catch {
    return null;
  }
}
