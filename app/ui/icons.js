// Our own icon set: 16px grid, 1.5px strokes, butt caps, mitred joins.
import { html } from '../vendor/preact-htm.js';

const s = (d) => html`<path d=${d} />`;
const f = (d) => html`<path class="fill" d=${d} />`;

const I = {
  // transport
  start: [f('M3 3h2v10H3zM13 3v10L6 8z')],
  play: [f('M4 2.5v11l9-5.5z')],
  stop: [f('M3.5 3.5h9v9h-9z')],
  record: [html`<circle class="fill" cx="8" cy="8" r="5" />`],
  loop: [s('M2 8.5V5h11M10.5 2.5 13 5l-2.5 2.5M14 7.5V11H3M5.5 13.5 3 11l2.5-2.5')],
  metronome: [s('M5.5 2.5h5l2.5 11H3zM4 10h8M8 10l4.5-6')],
  countin: [s('M2 4v8M5.5 4v8M9 4v8M12.5 4v8M1 12.5 14 3.5')],
  // panels
  browser: [s('M2 3h12v10H2zM6.5 3v10M2 6.5h4.5M2 9.5h4.5')],
  inspector: [s('M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7'), s('M9.5 2.5h2.5v4H9.5zM4.5 9.5H7v4H4.5z')],
  mixer: [s('M3.5 2v12M8 2v12M12.5 2v12'), f('M1.5 9h4v2.5h-4zM6 4h4v2.5H6zM10.5 7h4v2.5h-4z')],
  notes: [f('M2 3h5v2.5H2zM6 7h6v2.5H6zM9 11h5v2.5H9z')],
  steps: [f('M2 3h2.8v2.8H2zM5.8 6.6h2.8v2.8H5.8zM9.6 3h2.8v2.8H9.6zM2 10.2h2.8V13H2zM9.6 10.2h2.8V13H9.6z')],
  sound: [html`<circle cx="8" cy="8" r="5.5" />`, s('M8 8V2.5')],
  keys: [s('M2 3h12v10H2zM6 13V8.5M10 13V8.5'), f('M4.9 3h2.2v5.5H4.9zM8.9 3h2.2v5.5H8.9z')],
  claude: [f('M2 3.5 14 2l-1.2 10.2L2.8 13z')],
  // editing
  pointer: [f('M3.5 1.5v12l3.2-3 2 4.2 2-1-2-4H13z')],
  pencil: [s('M3 13l.8-3.3L11 2.5l2.5 2.5-7.2 7.2zM9.5 4 12 6.5')],
  cut: [s('M8 1.5v13M3.5 4.5 6 7M3.5 11.5 6 9M12.5 4.5 10 7M12.5 11.5 10 9')],
  auto: [s('M2 12 6 6l4 3.5L14 3'), f('M5 5h2v2H5zM9 8.5h2v2H9z')],
  snap: [s('M3 2v6a5 5 0 0 0 10 0V2M3 5h3.2M9.8 5H13M6.2 2v6a1.8 1.8 0 0 0 3.6 0V2')],
  follow: [s('M5 2v12M8 8h6M11.5 5.5 14 8l-2.5 2.5'), f('M3 2h4L5 5z')],
  zoomx: [s('M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5 14.5 8 12 10.5')],
  zoomy: [s('M8 1.5v13M5.5 4 8 1.5 10.5 4M5.5 12 8 14.5 10.5 12')],
  fit: [s('M2 3v10M14 3v10M4.5 8h7M6.5 6l-2 2 2 2M9.5 6l2 2-2 2')],
  undo: [s('M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6')],
  redo: [s('M10.5 3l3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h4')],
  plus: [s('M8 3v10M3 8h10')],
  minus: [s('M3 8h10')],
  dup: [s('M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3')],
  trash: [s('M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9')],
  close: [s('M3.5 3.5l9 9M12.5 3.5l-9 9')],
  search: [html`<circle cx="7" cy="7" r="4.2" />`, s('M10 10l4 4')],
  down: [s('M4 6l4 4 4-4')],
  right: [s('M6 4l4 4-4 4')],
  updown: [s('M5 6l3-3 3 3M5 10l3 3 3-3')],
  more: [f('M2.5 7h2v2h-2zM7 7h2v2H7zM11.5 7h2v2h-2z')],
  power: [s('M8 2v6M4.5 4.2a5 5 0 1 0 7 0')],
  export: [s('M8 10V2M4.8 5.2 8 2l3.2 3.2M2.5 9.5v4h11v-4')],
  import: [s('M8 2v8M4.8 6.8 8 10l3.2-3.2M2.5 9.5v4h11v-4')],
  dice: [s('M2.5 2.5h11v11h-11z'), f('M5 5h1.6v1.6H5zM9.4 5H11v1.6H9.4zM7.2 7.2h1.6v1.6H7.2zM5 9.4h1.6V11H5zM9.4 9.4H11V11H9.4z')],
  ear: [s('M5 12.5c-1.2-1-.8-2.5-1.5-4C2.8 7 3 2 8 2s5.5 4.5 3.5 6.8C10.3 10 10.5 14 7.5 14M6 7c0-3 4-3 4-.5')],
  send: [s('M2.5 8h10M8.5 4l4 4-4 4')],
  help: [s('M5.5 5.5c0-3.5 5.2-3.2 5 0-.1 2-2.5 2-2.5 4'), f('M7.2 11.5h1.7v1.7H7.2z')],
  file: [s('M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3')],
  lock: [s('M3.5 7h9v6.5h-9zM5.5 7V4.5a2.5 2.5 0 0 1 5 0V7')],
  link: [s('M6.5 9.5l3-3M7 4.5l1.5-1.5a3 3 0 0 1 4.5 4.5L11.5 9M9 11.5 7.5 13A3 3 0 0 1 3 8.5L4.5 7')],
  mic: [s('M6 2.5h4v6H6zM3.5 7v1.5h9V7M8 11v3M5.5 14h5')],
  // what a track plays: solid shapes, sit on tape
  drums: [f('M2 5.5 8 3.5l6 2v2L8 9.5l-6-2zM2 9l6 2 6-2v2.5l-6 2-6-2z')],
  bass: [f('M3 3h2v10H3zM6.5 3H8v10H6.5zM9.5 3h1.2v10H9.5zM12.2 3h.8v10h-.8z')],
  synth: [f('M2 4h12v2H2zM2 7.5h2.4V13H2zM5.2 7.5h2.4V13H5.2zM8.4 7.5h2.4V13H8.4zM11.6 7.5H14V13h-2.4z')],
  piano: [f('M2 3h2.6v10H2zM5.7 3h2.6v10H5.7zM9.4 3H12v10H9.4zM12.8 3H14v10h-1.2zM4 3h2.2v5.5H4zM8 3h1.8v5.5H8z')],
  organ: [f('M2 2h1.7v8H2zM4.6 2h1.7v5H4.6zM7.2 2h1.7v10H7.2zM9.8 2h1.7v6H9.8zM12.4 2H14v3.5h-1.6zM1.5 12.7h13V14h-13z')],
  lead: [f('M2 12 7 4v4.5L12 3v9H9.5V8.5L5 12z')],
  pad: [f('M1.5 8c2-5 4-5 6.5 0s4.5 5 6.5 0v3.5c-2 4-4.5 4-6.5 0s-4.5-4-6.5 0z')],
  pluck: [f('M8 2.5 13.5 8 8 13.5 2.5 8zM8 5.7 5.7 8 8 10.3 10.3 8z')],
  mallet: [f('M1.5 5h2v7h-2zM4.7 4.3h2v7h-2zM7.9 3.6h2v7h-2zM11.1 3h2v7h-2z')],
  guitar: [f('M10.5 1.5l4 4-1.5 1.5-1-1-2.2 2.2c1.2 2.4-.6 3.4-1.8 4C6.5 13 3.5 14.5 2.2 13.2S3 9 4 7.5c.6-1 1.6-2.8 4-1.7L10.2 3.6l-1-1z')],
  brass: [f('M1.5 6.5h6L14 2.5v11L7.5 9.5h-6z')],
  voice: [f('M8 2a3 3 0 0 1 3 3v3a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zM3 8h1.5a3.5 3.5 0 0 0 7 0H13a5 5 0 0 1-4.2 4.9V14.5H7.2v-1.6A5 5 0 0 1 3 8z')],
  sfx: [f('M8 1l1.6 4.4L14 3.5 11.2 7.2 15 9l-4.3.6L12 14 8.2 11 5 14.5l.3-4.7L1 9.5l3.7-2.3L2.5 3.5l4 1.7z')],
  audio: [f('M1.5 7H3v2H1.5zM4 4.5h1.5v7H4zM6.5 2H8v12H6.5zM9 5h1.5v6H9zM11.5 3.5H13v9h-1.5zM14 7h1v2h-1z')],
  sample: [f('M2 3h12v10H2zM4 8h1.2V6H4zM6.3 10.5h1.2v-5H6.3zM8.6 11.5h1.2v-7H8.6zM10.9 9.5h1.2v-3h-1.2z')],
  fm: [f('M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z')],
  string: [f('M2 3.5h12V5H2zM2 7.3h12v1.2H2zM2 11h12v.9H2z')],
  bus: [f('M2 2.5h3.5L8 7h6v2H8l-2.5 4.5H2v-2h2.3L6.3 8 4.3 4.5H2z')],
  reverb: [f('M2 2h2v12H2zM5.2 4h1.6v8H5.2zM8 5.5h1.3v5H8zM10.5 6.5h1v3h-1zM12.8 7.3h.8v1.4h-.8z')],
  delay: [f('M2 2.5h2.6v11H2zM6 5h2.2v8.5H6zM9.6 8h1.8v5.5H9.6zM12.8 10.5H14v3h-1.2z')],
  master: [f('M1.5 13 8 2l6.5 11zM8 6.3 5.2 11h5.6z')],
};
for (const [a, b] of Object.entries({ arp: 'pluck', perc: 'drums', strings: 'pad', bell: 'mallet' })) I[a] = I[b];

export const Icon = ({ name, size = 16, cls = '' }) => html`<svg class=${'ic ' + cls} viewBox="0 0 16 16" width=${size} height=${size} aria-hidden="true">${I[name] || I.more}</svg>`;
export const ICONS = Object.keys(I);
export const TRACK_ICONS = ['drums', 'bass', 'synth', 'keys', 'piano', 'organ', 'lead', 'pad', 'pluck', 'mallet', 'guitar', 'brass', 'voice', 'sfx', 'audio', 'sample', 'fm', 'bus', 'reverb', 'delay'];
