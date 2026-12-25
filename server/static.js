// Serves the window's files. Only the folders it needs; nothing else on disk is reachable.
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { bundle } from '../tools/bundle.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
const OPEN = ['app', 'src'];
const BUNDLES = { '/app/worklet.bundle.js': 'src/engine/worklet.js', '/app/worker.bundle.js': 'src/engine/worker.js' };

export async function serveStatic(root, path, res) {
  const send = (code, type, body) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
    res.end(body);
  };
  if (BUNDLES[path]) return send(200, TYPES['.js'], bundle(BUNDLES[path], { root }));
  const rel = path === '/' ? 'index.html' : normalize(decodeURIComponent(path)).replace(/^[/\\]+/, '');
  const top = rel.split(sep)[0];
  if (rel !== 'index.html' && (!OPEN.includes(top) || rel.includes('..'))) return send(404, 'text/plain', 'Not found');
  try {
    const file = join(root, rel);
    if (!(await stat(file)).isFile()) throw 0;
    return send(200, TYPES[extname(file)] || 'application/octet-stream', await readFile(file));
  } catch {
    return send(404, 'text/plain', 'Not found');
  }
}
