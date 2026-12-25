// npm run test:window: drives the real window in Chromium the way a person would.
// Needs Playwright (npm i --no-save playwright), which the app itself doesn't use.
//   node test/window.mjs            the source files
//   node test/window.mjs --dist     the hosted build, after npm run build
//   node test/window.mjs mixer      only tests with "mixer" in the name
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '../server/static.js';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.log('Skipped: Playwright is not installed. Run: npm i --no-save playwright');
  process.exit(0);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.argv.includes('--dist');
const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
const BASE = dist ? '/claude-DAW/' : '/';
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
const server = createServer((q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  if (!dist) return serveStatic(root, path, r);
  // GitHub Pages serves a project from a folder, so the build has to work from one
  const file = join(root, 'dist', path === BASE ? 'index.html' : path.slice(BASE.length));
  if (!path.startsWith(BASE) || path.includes('..') || !existsSync(file)) return r.writeHead(404).end();
  return r.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] || 'text/plain' }).end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const URL_ = `http://localhost:${server.address().port}${BASE}`;

// ---------------------------------------------------------------- helpers
const TESTS = [];
const test = (name, run, before) => TESTS.push({ name, run, before });
const ok = (c, m) => {
  if (!c) throw new Error(m || 'assertion failed');
};
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m || ''}: got ${a}, wanted ${b}`);
/** Evaluate an expression against the app's state; `x` is an optional argument. */
const get = (p, expr, x) => p.evaluate(([s, a]) => new Function('S', 'x', 'return ' + s)(DAW.S, a), [expr, x]);
const track = (name) => `S.doc.tracks.find(t=>t.name===${JSON.stringify(name)})`;
const BASS = track('Bass');
/** (beat, row) on the timeline to a point on screen. */
async function timeline(p) {
  const b = await p.locator('.lanes').boundingBox();
  const [sx, sy, zoom, row] = await p.evaluate(() => {
    const e = document.querySelector('.t-scroll');
    return [e.scrollLeft, e.scrollTop, DAW.S.zoom, DAW.S.rowH];
  });
  return (beat, r, fy = 0.6) => [b.x + beat * zoom - sx, b.y + (r + fy) * row - sy];
}
async function drag(p, [x0, y0], [x1, y1], key) {
  await p.mouse.move(x0, y0);
  if (key) await p.keyboard.down(key);
  await p.mouse.down();
  await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 });
  await p.mouse.move(x1, y1, { steps: 4 });
  await p.mouse.up();
  if (key) await p.keyboard.up(key);
  await p.waitForTimeout(40);
}
const open = (p, name, drawer) => p.evaluate(([n, d]) => {
  const t = DAW.S.doc.tracks.find((x) => x.name === n);
  DAW.set({ track: t.id, editing: t.regions[0]?.id, drawer: d });
}, [name, drawer]).then(() => p.waitForTimeout(200));
const download = async (p, click) => {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 40000 }), click()]);
  return { name: d.suggestedFilename(), data: readFileSync(await d.path()) };
};

// ---------------------------------------------------------------- timeline
test('regions: move, copy, resize, split, join, delete, undo', async (p) => {
  const at = await timeline(p);
  const r = await get(p, `${BASS}.regions[0]`);
  const now = (k) => get(p, `${BASS}.regions.find(r=>r.id===x).${k}`, r.id);
  const count = () => get(p, `${BASS}.regions.length`);
  await drag(p, at(r.start + 4, 2), at(r.start + 12, 2));
  near(await now('start'), r.start + 8, 0.01, 'moved');
  await p.keyboard.press('Control+z');
  near(await now('start'), r.start, 0.01, 'undone');
  await drag(p, at(r.start + 4, 2), at(r.start - 28, 2), 'Alt');
  ok((await count()) === 3, 'alt-drag copies');
  await p.keyboard.press('Control+z');
  await p.evaluate(() => DAW.set({ regions: [] }));
  const [ex, ey] = at(r.start + r.len, 2, 0.75);
  await drag(p, [ex - 3, ey], [ex - 3 - 8 * (await get(p, 'S.zoom')), ey]);
  near(await now('len'), r.len - 8, 0.01, 'resized');
  await p.keyboard.press('Control+z');
  await p.keyboard.press('3');
  await p.mouse.click(...at(r.start + 8, 2));
  ok((await count()) === 3, 'split');
  await p.keyboard.press('1');
  await p.keyboard.press('Control+j');
  ok((await count()) === 2, 'joined');
  await p.keyboard.press('Delete');
  ok((await count()) === 1, 'deleted');
});

test('pencil draws a region, double-click opens it', async (p) => {
  const at = await timeline(p);
  await p.keyboard.press('2');
  await drag(p, at(0, 2), at(8, 2));
  const r = await get(p, `${BASS}.regions[0]`);
  ok(r.start === 0 && r.len >= 7.9, `drew ${r.start} ${r.len}`);
  await p.keyboard.press('1');
  await p.mouse.dblclick(...at(4, 2));
  ok((await get(p, 'S.drawer')) === 'notes', 'notes open');
});

test('rubber band, copy and paste at the playhead', async (p) => {
  const at = await timeline(p);
  await drag(p, at(117, 1.9), at(70, 3.5));
  const n = await get(p, 'S.regions.length');
  ok(n >= 2, `selected ${n}`);
  await p.keyboard.press('Control+c');
  await p.evaluate(() => { DAW.A.pos = 120; });
  await p.keyboard.press('Control+v');
  ok((await get(p, 'S.doc.tracks.flatMap(t=>t.regions).filter(r=>r.start>=120).length')) === n, 'pasted');
});

test('ruler: playhead, loop range, section names', async (p) => {
  const b = await p.locator('.ruler').boundingBox();
  const z = await get(p, 'S.zoom');
  await p.mouse.click(b.x + 32 * z, b.y + 36);
  near(await p.evaluate(() => DAW.A.pos), 32, 0.6, 'playhead');
  await drag(p, [b.x + 4 * z, b.y + 20], [b.x + 20 * z, b.y + 20]);
  const l = await get(p, 'S.doc.loop');
  ok(l.on && Math.abs(l.start - 4) < 0.1 && Math.abs(l.end - 20) < 0.1, JSON.stringify(l));
  await p.keyboard.press('c');
  ok(!(await get(p, 'S.doc.loop.on')), 'loop off');
  await p.mouse.dblclick(b.x + 40.5 * z, b.y + 8);
  await p.fill('.dialog input', 'Bridge');
  await p.keyboard.press('Enter');
  ok(await get(p, "S.doc.markers.some(m=>m.name==='Bridge')"), 'section added');
});

test('automation: add and delete points', async (p) => {
  await p.keyboard.press('a');
  const at = await timeline(p);
  await p.mouse.click(...at(24, 2, 0.4));
  await p.mouse.click(...at(48, 2, 0.8));
  const count = () => get(p, `${BASS}.auto.vol?.pts.length||0`);
  const n = await count();
  ok(n >= 2, `points ${n}`);
  // where the last point is drawn: the volume scale from 6 dB at the top to silence at the bottom
  const [beat, db] = await get(p, `${BASS}.auto.vol.pts.at(-1)`);
  const law = [[0, -90], [0.03, -60], [0.13, -40], [0.24, -30], [0.38, -20], [0.58, -10], [0.8, 0], [1, 6]];
  const i = Math.max(1, law.findIndex(([, d]) => db <= d));
  const pos = law[i - 1][0] + ((db - law[i - 1][1]) / (law[i][1] - law[i - 1][1])) * (law[i][0] - law[i - 1][0]);
  const [x, y] = at(beat, 2, 0);
  await p.keyboard.down('Alt');
  await p.mouse.click(x, y + 6 + (1 - pos) * 50);
  await p.keyboard.up('Alt');
  ok((await count()) === n - 1, 'deleted');
});

// ---------------------------------------------------------------- editors
test('steps: toggle, velocity, paint, erase, fill, length', async (p) => {
  await open(p, 'Drums', 'steps');
  const c = await p.locator('.steps-box canvas').boundingBox();
  const cell = (row, i) => [c.x + 12 + i * ((c.width - 8 - 15) / 16) + Math.floor(i / 4) * 5, c.y + 20 + row * 23 + 10];
  const count = (n) => get(p, `${track('Drums')}.regions[0].notes.filter(q=>q.p===${n}).length`);
  ok((await count(38)) === 0, 'no snare yet');
  await p.mouse.click(...cell(1, 4));
  ok((await count(38)) === 1, 'snare on');
  const [x, y] = cell(1, 4);
  await drag(p, [x, y], [x, y + 40]);
  ok((await get(p, `${track('Drums')}.regions[0].notes.find(q=>q.p===38).v`)) < 70, 'velocity down');
  await drag(p, cell(3, 0), cell(3, 7));
  ok((await count(37)) >= 7, 'painted');
  await drag(p, cell(3, 0), cell(3, 7));
  ok((await count(37)) === 0, 'erased');
  await p.locator('.pad-m').nth(2).click();
  await p.getByRole('menuitem', { name: 'Backbeat' }).click();
  ok((await count(39)) === 2, 'filled');
  await p.getByLabel('Pattern length').click();
  await p.getByRole('menuitem', { name: '2 bars' }).click();
  ok((await get(p, `${track('Drums')}.regions[0].clip`)) === 8 && (await count(39)) === 4, 'pattern doubled');
});

test('notes: add, move, transpose, delete', async (p) => {
  await p.evaluate(() => {
    const t = DAW.S.doc.tracks.find((x) => x.name === 'Bass');
    DAW.edit('t', (ed) => ed.setRegion(t.regions[0].id, { notes: [{ p: 48, s: 1, d: 1, v: 100 }], q: undefined, hum: 0 }));
    DAW.set({ snap: '1/4' });
  });
  await open(p, 'Bass', 'notes');
  const b = await p.locator('.roll-in canvas').boundingBox();
  const [sx, sy, zx, zy] = await p.evaluate(() => {
    const e = document.querySelector('.roll-box');
    return [e.scrollLeft, e.scrollTop, DAW.S.rollX, DAW.S.rollY];
  });
  const at = (beat, pitch) => [b.x + 56 + beat * zx - sx, b.y + 22 + (127 - pitch + 0.5) * zy - sy];
  const notes = () => get(p, `${BASS}.regions[0].notes`);
  await drag(p, at(1.5, 48), at(3.5, 50));
  const n = (await notes())[0];
  ok(n.s === 3 && n.p === 50, `moved to ${n.s} ${n.p}`);
  await p.mouse.dblclick(...at(0.3, 45));
  ok((await notes()).length === 2, 'added');
  await p.mouse.click(...at(3.5, 50));
  await p.keyboard.press('Shift+ArrowUp');
  ok((await notes()).some((q) => q.p === 62), 'octave up');
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Delete');
  ok((await notes()).length === 0, 'cleared');
});

test('sound-effect editor: draw a point, add a layer, vary', async (p) => {
  await open(p, 'Riser', 'sound');
  const l = await p.locator('.lane-c').first().boundingBox();
  await p.mouse.dblclick(l.x + l.width * 0.4, l.y + 15);
  const layers = () => get(p, `${track('Riser')}.inst.layers`);
  ok((await layers())[0].amp.length === 4, 'point added');
  await p.getByLabel('Add a layer').click();
  await p.getByRole('menuitem', { name: 'Struck object' }).click();
  ok((await layers()).length === 4 && (await layers())[3].src === 'hit', 'layer added');
  const before = JSON.stringify(await layers());
  await p.getByRole('button', { name: /Vary/ }).first().click();
  ok(JSON.stringify(await layers()) !== before, 'varied');
});

// ---------------------------------------------------------------- mixer and sound
test('mixer: fader, mute, solo, sends, effects', async (p) => {
  await p.evaluate(() => DAW.set({ drawer: 'mixer' }));
  const s = p.locator('.mixer .strip').nth(2);
  const cap = await s.locator('.fader b').boundingBox();
  await drag(p, [cap.x + 10, cap.y + 8], [cap.x + 10, cap.y + 34]);
  ok((await get(p, `${BASS}.vol`)) < -3, 'fader down');
  await s.locator('.fader').dblclick({ position: { x: 14, y: 50 } });
  ok((await get(p, `${BASS}.vol`)) === 0, 'double-click resets');
  await s.getByRole('button', { name: 'Mute' }).click();
  await s.getByRole('button', { name: 'Solo' }).click();
  ok(await get(p, `${BASS}.mute&&${BASS}.solo`), 'mute and solo');
  const send = await s.locator('.send').first().boundingBox();
  await drag(p, [send.x + 5, send.y + 9], [send.x + 45, send.y + 9]);
  ok((await get(p, `${BASS}.sends.length`)) === 1, 'send made');
  const n = await get(p, `${BASS}.fx.length`);
  await s.getByLabel('Add an effect').click();
  await p.getByRole('menuitem', { name: 'Reverb' }).click();
  ok((await get(p, `${BASS}.fx.length`)) === n + 1, 'effect added');
  ok((await p.locator('.float .dev').count()) === 1, 'its window opened');
  await p.locator('.float').getByLabel('Close').click();
  await s.locator('.slot.fx .led').first().click();
  ok((await get(p, `${BASS}.fx[0].on`)) === false, 'bypassed');
  const a = await s.locator('.slot.fx .s-n').last().boundingBox();
  await drag(p, [a.x + 20, a.y + 10], [a.x + 20, a.y - 45]);
  ok((await get(p, `${BASS}.fx[0].type`)) === 'reverb', 'reordered');
  await s.locator('.slot.fx').first().click({ button: 'right' });
  await p.getByRole('menuitem', { name: 'Remove' }).click();
  ok((await get(p, `${BASS}.fx.length`)) === n, 'removed');
});

test('knobs: drag, reset, arrow keys, typed values', async (p) => {
  await open(p, 'Pad', 'sound');
  const k = p.locator('.d-poly').getByRole('slider', { name: 'Detune' });
  await k.scrollIntoViewIfNeeded();
  const b = await k.boundingBox();
  const value = () => get(p, `${track('Pad')}.inst.params.det??14`);
  await drag(p, [b.x + 15, b.y + 15], [b.x + 15, b.y - 45]);
  ok((await value()) > 40, `drag ${await value()}`);
  await k.dblclick();
  ok((await value()) === 14, 'reset');
  await k.focus();
  await p.keyboard.press('ArrowUp');
  ok((await value()) > 14, 'arrow key');
  await p.locator('.counter .num').dblclick();
  await p.keyboard.type('98.5');
  await p.keyboard.press('Enter');
  ok((await get(p, 'S.doc.tempo')) === 98.5, 'typed tempo');
});

test('EQ picture can be dragged', async (p) => {
  await p.locator('.mixer .strip').nth(2).locator('.eq-th').click();
  const v = await p.locator('.eqv').boundingBox();
  const x = v.x + (Math.log(1800 / 20) / Math.log(1000)) * v.width;
  await drag(p, [x, v.y + v.height / 2], [x + 40, v.y + v.height / 2 - 40]);
  const e = await get(p, `${BASS}.fx.find(f=>f.type==='eq').params`);
  ok(e.g3 > 5 && e.f3 > 1900, JSON.stringify(e));
});

test('browser: search, preview, add, drag a loop in', async (p) => {
  await p.fill('#find', 'dark bell');
  await p.waitForTimeout(60);
  ok((await p.locator('.b-i').count()) >= 1, 'results');
  await p.locator('.b-i').first().click();
  await p.waitForTimeout(400);
  const n = await get(p, 'S.doc.tracks.length');
  await p.locator('.b-i').first().hover();
  await p.locator('.b-i .b-add').first().click();
  ok((await get(p, 'S.doc.tracks.length')) === n + 1, 'track added');
  await p.fill('#find', '');
  await p.getByRole('tab', { name: 'Loops' }).click();
  const [x, y] = (await timeline(p))(16, 0);
  const box = await p.locator('.lanes').boundingBox();
  await p.locator('.b-i[data-id="four-floor"]').dragTo(p.locator('.lanes'), { targetPosition: { x: x - box.x, y: y - box.y } });
  const got = await get(p, "S.doc.tracks.flatMap(t=>t.regions.filter(r=>r.name==='Four Floor').map(r=>t.name+'@'+r.start)).join()");
  ok(got === 'Drums@16', `dropped: ${got}`);
});

// ---------------------------------------------------------------- playing, recording, files
test('plays, meters move, stops', async (p) => {
  await p.locator('.transport .play').click();
  await p.waitForTimeout(1200);
  const r = await p.evaluate(() => ({ mode: DAW.A.mode, on: DAW.S.playing, pos: DAW.A.pos, peak: DAW.A.meters.get('master')?.max || 0 }));
  ok(r.mode === 'worklet' && r.on && r.peak > 0.05, JSON.stringify(r));
  await p.keyboard.press('Space');
  ok(!(await get(p, 'S.playing')), 'stopped');
});

test('recording from the computer keyboard writes notes', async (p) => {
  await p.evaluate(() => {
    const t = DAW.S.doc.tracks.find((x) => x.name === 'Glass');
    DAW.edit('x', (ed) => {
      ed.track(t.id).regions = [];
      ed.p.loop = { on: false, start: 0, end: 8 };
    });
    DAW.set({ track: t.id, countIn: false });
    DAW.A.pos = 0;
  });
  await p.keyboard.press('Control+k');
  await p.waitForTimeout(150);
  await p.locator('.transport .rec').click();
  await p.waitForTimeout(500);
  for (const k of ['a', 'd', 'g']) {
    await p.keyboard.down(k);
    await p.waitForTimeout(170);
    await p.keyboard.up(k);
    await p.waitForTimeout(90);
  }
  await p.waitForTimeout(200);
  await p.keyboard.press('Space');
  const got = await get(p, `(${track('Glass')}.regions[0]?.notes||[]).map(n=>n.p).join()`);
  ok(got === '60,64,67', `played ${got}`);
  ok(!(await get(p, 'S.recording||S.playing')), 'stopped');
});

test('export writes WAV files of the right length', async (p) => {
  await p.evaluate(() => DAW.edit('x', (ed) => { ed.p.loop = { on: true, start: 32, end: 36 }; }));
  const go = () => p.getByRole('button', { name: 'Export WAV' }).click();
  await p.keyboard.press('Control+e');
  await p.getByRole('radio', { name: 'Loop range' }).click();
  const one = await download(p, go);
  ok(one.data.toString('latin1', 0, 4) === 'RIFF', 'is a WAV');
  near(one.data.readUInt32LE(40) / (48000 * 6), (4 * 60) / 121, 0.001, 'exact loop length');
  await p.keyboard.press('Control+e');
  await p.getByRole('radio', { name: /Each effect/ }).click();
  const many = await download(p, go);
  ok(many.data.toString('latin1', 0, 2) === 'PK' && many.name.endsWith('.zip'), many.name);
});

test('import: audio and a saved project', async (p) => {
  const n = 22050;
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0);
  w.writeUInt32LE(36 + n * 2, 4);
  w.write('WAVEfmt ', 8);
  w.writeUInt32LE(16, 16);
  w.writeUInt16LE(1, 20);
  w.writeUInt16LE(1, 22);
  w.writeUInt32LE(44100, 24);
  w.writeUInt32LE(88200, 28);
  w.writeUInt16LE(2, 32);
  w.writeUInt16LE(16, 34);
  w.write('data', 36);
  w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(i * 0.06) * 20000 * (1 - i / n)), 44 + i * 2);
  const load = async (name, file) => {
    await p.locator('.proj').click();
    const [c] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('menuitem', { name }).click()]);
    await c.setFiles(file);
    await p.waitForTimeout(500);
  };
  await load('Import audio or MIDI', { name: 'thud.wav', mimeType: 'audio/wav', buffer: w });
  const t = await get(p, "S.doc.tracks.find(t=>t.kind==='audio')");
  ok(t?.regions[0].asset, 'audio region');
  near(t.regions[0].len, (0.5 * 121) / 60, 0.05, 'length in beats');
  await p.locator('.proj').click();
  const saved = await download(p, () => p.getByRole('menuitem', { name: 'Save project file' }).click());
  const text = saved.data.toString().replace('"name":"Slow Kiln"', '"name":"Reopened"');
  await load('Open project file', { name: 'song.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  if (await p.locator('.dialog').count()) await p.getByRole('button', { name: 'Open anyway' }).click();
  await p.waitForTimeout(200);
  ok((await get(p, 'S.doc.name')) === 'Reopened', 'project reopened');
  ok(await get(p, "S.doc.tracks.some(t=>t.kind==='audio'&&S.doc.assets[t.regions[0].asset])"), 'audio kept');
});

test('work survives a reload', async (p) => {
  await p.goto(URL_ + '?debug');
  await p.waitForTimeout(500);
  await p.evaluate(() => DAW.edit('x', (ed) => { ed.p.name = 'Kept'; }));
  await p.waitForTimeout(1100);
  await p.reload();
  await p.waitForTimeout(600);
  ok((await get(p, 'S.doc.name')) === 'Kept', await get(p, 'S.doc.name'));
});

test('menus from the keyboard, Escape, drawer keys', async (p) => {
  await p.locator('.proj').focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(60);
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Escape');
  ok(!(await p.locator('.menu').count()), 'menu closed');
  await p.keyboard.press('?');
  ok(await p.locator('.dialog').count(), 'help open');
  await p.keyboard.press('Escape');
  ok(!(await p.locator('.dialog').count()), 'help closed');
  for (const [k, d] of [['x', null], ['x', 'mixer'], ['p', 'notes'], ['e', 'steps'], ['b', 'sound']]) {
    await p.keyboard.press(k);
    ok((await get(p, 'S.drawer')) === d, `${k} opened ${await get(p, 'S.drawer')}`);
  }
});

// ---------------------------------------------------------------- inside claude.ai, with a stand-in for the host page
const hosted = (p, { saves = true } = {}) => p.addInitScript((canSave) => {
  const seen = (window.seen = { saved: [] });
  const sample = async (input, o) => {
    seen.bytes = JSON.stringify(input).length;
    o.onText({ text: 'On it.', delta: 'On it.' });
    const use = (n, args) => o.tools.find((t) => t.name === n).execute(args, { signal: o.signal });
    await use('look', {});
    await use('edit', { commands: [
      { name: 'add_track', args: { name: 'Bells', sound: 'ice-bell' } },
      { name: 'write_notes', args: { track: 'Bells', bar: 1, notes: 'G5:1 Bb5:1 D6:2' } },
      { name: 'write_drums', args: { track: 'Bells', pattern: { kick: 'x' } } },
    ] });
    seen.heard = await use('listen', { from_bar: 1, to_bar: 3 });
    o.onText({ text: 'Added bells.', delta: '' });
    return { text: 'Added bells.', truncated: false, modelTierApplied: 'default' };
  };
  sample.limits = async () => ({ maxPromptBytes: 262144, tools: { maxCount: 8 }, modelTiers: ['default', 'inherit'] });
  const downloads = { save: async ({ filename, data }) => seen.saved.push(`${filename} ${data.type} ${data.size > 100}`) };
  // the host hands the page's last snapshot back after an update
  const hot = { snapshot: (f) => { window.snap = f; }, ready: (start) => start(JSON.parse(sessionStorage.kept || '{}')) };
  window.claude = { hot, use: async (n) => ({ sample, downloads: canSave ? downloads : null })[n] || null };
}, saves);

test('hosted: ask Claude, it edits and listens, take it back', async (p) => {
  await p.evaluate(() => DAW.set({ panels: { browser: false, inspector: false, claude: true } }));
  await p.fill('#ask', 'add a bell melody');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !DAW.S.claude.busy && DAW.S.claude.log.length > 3, null, { timeout: 30000 });
  ok(await get(p, track('Bells')), 'track written');
  ok(await get(p, "S.claude.log.some(m=>m.role==='did'&&m.bad)"), 'the bad command is reported');
  const seen = await p.evaluate(() => window.seen);
  ok(/LUFS/.test(seen.heard), 'listen gave Claude numbers');
  ok(seen.bytes < 60000, `briefing is ${seen.bytes} bytes`);
  await p.getByRole('button', { name: 'Take it back' }).click();
  ok(!(await get(p, track('Bells'))), 'taken back');
}, hosted);

test('hosted: the Claude panel opens and the whole song stays in view', async (p) => {
  await p.waitForSelector('.claude .c-try');
  await p.waitForTimeout(150);
  const [end, right] = await p.evaluate(() => {
    const b = [...document.querySelectorAll('.lanes')][0].getBoundingClientRect();
    const last = Math.max(...DAW.S.doc.tracks.flatMap((t) => t.regions.map((r) => r.start + r.len)));
    return [b.left + last * DAW.S.zoom, document.querySelector('.t-scroll').getBoundingClientRect().right];
  });
  ok(end <= right + 1, `song ends at ${Math.round(end)}, the timeline at ${Math.round(right)}`);
}, hosted);

test('hosted: files are saved through the host page', async (p) => {
  await p.locator('.proj').click();
  await p.getByRole('menuitem', { name: 'Save project file' }).click();
  await p.evaluate(() => DAW.edit('x', (ed) => { ed.p.loop = { on: true, start: 32, end: 36 }; }));
  await p.keyboard.press('Control+e');
  await p.getByRole('radio', { name: 'Loop range' }).click();
  await p.getByRole('button', { name: 'Export WAV' }).click();
  await p.waitForFunction(() => window.seen.saved.length === 2, null, { timeout: 20000 });
  const saved = await p.evaluate(() => window.seen.saved);
  ok(/\.json application\/json true/.test(saved[0]) && /\.zip application\/zip true/.test(saved[1]), saved.join(' | '));
}, hosted);

test('hosted: says so when files can\'t be saved', async (p) => {
  await p.locator('.proj').click();
  await p.getByRole('menuitem', { name: 'Save project file' }).click();
  await p.waitForTimeout(100);
  const t = await p.locator('.toast').innerText();
  ok(/can't save files/.test(t), t);
}, (p) => hosted(p, { saves: false }));

test('hosted: a page update keeps the open project', async (p) => {
  ok((await p.evaluate(() => window.snap().doc)) === null, 'nothing to carry before an edit');
  await p.evaluate(() => {
    DAW.edit('x', (ed) => { ed.p.name = 'Carried'; });
    sessionStorage.kept = JSON.stringify(window.snap());
  });
  await p.reload();
  await p.waitForFunction(() => window.DAW && document.querySelector('.lanes'));
  ok((await get(p, 'S.doc.name')) === 'Carried', await get(p, 'S.doc.name'));
}, hosted);

test('hosted: says so when Claude isn\'t available', async (p) => {
  await p.locator('.btn.ask').click();
  ok(/can't work from this view/.test(await p.locator('.c-con').innerText()), 'explains itself');
  ok(!(await p.locator('.c-ask').count()), 'no box to type in');
}, (p) => p.addInitScript(() => { window.claude = { use: async () => null }; }));

// ---------------------------------------------------------------- run, three at a time
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const shots = mkdtempSync(join(tmpdir(), 'daw-window-'));
const list = TESTS.filter((t) => !only || t.name.includes(only));
let next = 0;
let failed = 0;
const worker = async () => {
  while (next < list.length) {
    const t = list[next++];
    const c = await browser.newContext({ viewport: { width: 1512, height: 900 }, acceptDownloads: true });
    const p = await c.newPage();
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e.message)));
    p.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && errors.push(m.text()));
    await t.before?.(p);
    const t0 = Date.now();
    try {
      await p.goto(URL_ + '?demo=slow-kiln&debug');
      await p.waitForFunction(() => window.DAW && document.querySelector('.lanes'));
      await p.waitForTimeout(350);
      await t.run(p);
      ok(!errors.length, `errors on the page: ${errors.join(' | ')}`);
      console.log(`ok    ${t.name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      failed++;
      const shot = join(shots, t.name.replace(/\W+/g, '-') + '.png');
      await p.screenshot({ path: shot }).catch(() => {});
      console.log(`FAIL  ${t.name}\n      ${String(e.message).split('\n')[0]}${errors.length ? `\n      ${errors[0]}` : ''}\n      ${shot}`);
    }
    await c.close();
  }
};
await Promise.all([worker(), worker(), worker()]);
await browser.close();
server.close();
console.log(`${list.length - failed} of ${list.length} passed`);
process.exit(failed ? 1 : 0);
