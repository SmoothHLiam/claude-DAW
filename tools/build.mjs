// npm run build: dist/ holds everything needed to host the window without the local server.
// The modules are copied as they are; only the audio engine is folded into single files,
// because audio worklets can't import modules in every browser.
import { cpSync, mkdirSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from './bundle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const f of ['index.html', 'app', 'src']) cpSync(join(root, f), join(dist, f), { recursive: true });
writeFileSync(join(dist, 'app/worklet.bundle.js'), bundle('src/engine/worklet.js', { root }));
writeFileSync(join(dist, 'app/worker.bundle.js'), bundle('src/engine/worker.js', { root }));
// these only run inside the two bundles
for (const f of ['worklet.js', 'worker.js']) rmSync(join(dist, 'src/engine', f));

const files = [];
const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : files.push(join(d, f))));
walk(dist);
const size = files.reduce((s, f) => s + statSync(f).size, 0);
console.log(`dist/ ${files.length} files, ${(size / 1024).toFixed(0)} KB`);
if (process.argv.includes('--list')) for (const f of files) console.log(relative(dist, f));
