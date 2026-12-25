// Drum kits, as synthesis recipes (see src/engine/drums.js for the voice format).
// Pad keys are the same in every kit, so a pattern can move between kits.

export const PADS = [
  ['kick', 36, 'Kick'], ['snare', 38, 'Snare'], ['clap', 39, 'Clap'], ['rim', 37, 'Rim'],
  ['hat', 42, 'Closed hat'], ['pedal', 44, 'Pedal hat'], ['open', 46, 'Open hat'], ['shaker', 70, 'Shaker'],
  ['lowtom', 45, 'Low tom'], ['midtom', 47, 'Mid tom'], ['hitom', 50, 'High tom'], ['conga', 63, 'Conga'],
  ['cowbell', 56, 'Cowbell'], ['perc', 60, 'Perc'], ['ride', 51, 'Ride'], ['crash', 49, 'Crash'],
];
const NOTE = Object.fromEntries(PADS.map(([k, n]) => [k, n]));
const LABEL = Object.fromEntries(PADS.map(([k, , l]) => [k, l]));

// pan, choke group and mono behaviour that every kit shares unless it says otherwise
const BASE = {
  kick: { mono: true }, snare: {}, clap: { pan: 0.05 }, rim: { pan: -0.2 },
  hat: { pan: 0.28, ck: 1 }, pedal: { pan: 0.28, ck: 1 }, open: { pan: 0.28, ck: 1 }, shaker: { pan: -0.42 },
  lowtom: { pan: 0.5 }, midtom: { pan: 0.08 }, hitom: { pan: -0.42 }, conga: { pan: -0.35 },
  cowbell: { pan: 0.38 }, perc: { pan: -0.5 }, ride: { pan: 0.42 }, crash: { pan: -0.42 },
};
// Each entry is [offset dB, voice, overrides]. 0 dB = balanced: measured trims live in trims.js.
const kit = (name, desc, tags, voices) => ({
  name, desc, tags,
  pads: Object.entries(voices).map(([k, [g, v, x]]) => ({ k, n: NOTE[k], name: LABEL[k], g, ...BASE[k], ...x, v })),
});

const SHELL = [[1, 1, 1], [1.59, 0.55, 0.7], [2.14, 0.32, 0.5], [2.3, 0.24, 0.45], [2.65, 0.16, 0.36], [2.92, 0.1, 0.3]];
const WOOD = [[1, 1, 1], [2.57, 0.45, 0.6], [4.9, 0.22, 0.35], [7.1, 0.1, 0.25]];
const GLASS = [[1, 1, 1], [2.32, 0.6, 0.8], [4.25, 0.4, 0.6], [6.63, 0.25, 0.4], [9.38, 0.12, 0.3]];
const METALLIC = [[1, 0.9, 1], [1.47, 0.6, 0.9], [2.09, 0.7, 0.8], [2.56, 0.5, 0.7], [3.39, 0.45, 0.6], [4.08, 0.35, 0.5], [5.21, 0.25, 0.4]];

// ---- reusable voices ----
const hat = (d, o = {}) => ({ metal: { g: 0.9, f: 215, hp: 7400, d, r: 0.7, ...o }, noise: { g: 0.35, hp: 8200, d: d * 0.8 } });
const acHat = (d, f = 262) => ({ metal: { g: 0.6, f, hp: 6200, d, r: 1 }, noise: { g: 0.55, hp: 7000, lp: 15000, d: d * 0.9 }, click: { g: 0.12, f: 5200, d: 0.004 } });
const cym = (d, f, hp, g = 0.55) => ({ metal: { g, f, hp, d, r: 1 }, noise: [{ g: 0.4, hp: hp * 1.1, d: d * 0.75, a: 0.001 }, { g: 0.45, hp: 3000, lp: 9000, d: 0.12 }] });
const ride = (f = 330) => ({ metal: { g: 0.34, f, hp: 5200, d: 2.0, r: 0.8 }, modes: { f: 3100, d: 0.7, g: 0.12, m: [[1, 1, 1], [1.34, 0.7, 0.9], [1.71, 0.6, 0.7]] }, click: { g: 0.3, f: 4200, d: 0.006 } });
const tom = (f, d = 0.42) => ({ body: { f, p: 1.7, pt: 0.035, d, g: 0.95, w: 0.05 }, modes: { f: f * 1.02, d: d * 0.7, g: 0.22, m: SHELL }, noise: { g: 0.16, hp: 400, lp: 4200, d: 0.05 } });
const anTom = (f, d = 0.5) => ({ body: { f, p: 1.35, pt: 0.05, d, g: 1 }, noise: { g: 0.12, hp: 200, lp: 2200, d: 0.12 } });
const conga = (f) => ({ body: { f, p: 1.18, pt: 0.02, d: 0.26, g: 0.8 }, modes: { f: f * 1.5, d: 0.09, g: 0.3, m: SHELL }, noise: { g: 0.18, bp: 1900, q: 1.2, d: 0.025 } });
const bell = (f = 262, d = 0.42) => ({ metal: { g: 0.95, f, bp: 900, q: 1.1, hp: 420, d, r: 0 }, click: { g: 0.2, f: 1800, d: 0.005 } });
const shaker = (d = 0.09, a = 0.014) => ({ noise: { g: 0.9, bp: 7200, q: 0.9, hp: 4200, d, a } });

export const KITS = {
  dusty: kit('Dusty Break', 'Boom-bap and lo-fi: rounded kick, crunchy 12-bit snare, soft worn hats', ['hip-hop', 'lofi', 'boom bap', 'vintage'], {
    kick: [0, { body: { f: 57, p: 2.9, pt: 0.018, d: 0.34, w: 0.12 }, noise: { g: 0.22, lp: 1500, d: 0.03 }, click: { g: 0.16, f: 1700, d: 0.006 }, drv: 0.32, lp: 4200, rate: 22000 }],
    snare: [0, { body: { f: 188, p: 1.5, pt: 0.012, d: 0.13, g: 0.75 }, modes: { f: 192, d: 0.1, g: 0.2, m: SHELL }, noise: [{ g: 0.8, hp: 900, lp: 7200, d: 0.2 }, { g: 0.3, bp: 3300, q: 1.2, d: 0.08 }], drv: 0.34, bits: 9, rate: 24000 }],
    clap: [0, { noise: { g: 1.1, bp: 1250, q: 0.8, hp: 600, n: 3, sp: 0.011, d: 0.2 }, drv: 0.3, lp: 8000, rate: 22000 }],
    rim: [0, { modes: { f: 480, d: 0.05, g: 0.7, m: WOOD }, click: { g: 0.6, f: 2100, d: 0.008 }, drv: 0.2, lp: 7000 }],
    hat: [0, { ...acHat(0.075, 235), lp: 10500, rate: 24000 }],
    pedal: [0, { ...acHat(0.05, 225), lp: 9000, rate: 24000 }],
    open: [0, { ...acHat(0.42, 235), lp: 10500, rate: 24000 }],
    shaker: [0, { ...shaker(0.08), lp: 10000 }],
    lowtom: [0, { ...tom(92), drv: 0.2, lp: 4500 }], midtom: [0, { ...tom(128), drv: 0.2, lp: 5000 }], hitom: [0, { ...tom(172, 0.36), drv: 0.2, lp: 5500 }],
    conga: [0, { ...conga(205), lp: 6000 }],
    cowbell: [0, { ...bell(262, 0.3), lp: 6000 }],
    perc: [0, { modes: { f: 1150, d: 0.09, g: 0.7, m: WOOD }, click: { g: 0.3, f: 3000, d: 0.004 }, lp: 7000 }],
    ride: [0, { ...ride(300), lp: 9500 }],
    crash: [0, { ...cym(1.7, 290, 3800), lp: 9500 }],
  }),
  studio: kit('Studio Dry', 'Close-miked acoustic kit: natural shells, open snare, real-feel cymbals', ['acoustic', 'rock', 'pop', 'funk', 'soul'], {
    kick: [0, { body: { f: 61, p: 2.2, pt: 0.014, d: 0.26, g: 0.95 }, modes: { f: 64, d: 0.18, g: 0.25, m: SHELL }, noise: { g: 0.3, bp: 3200, q: 0.8, d: 0.018 }, click: { g: 0.3, f: 2900, d: 0.005 } }],
    snare: [0, { body: { f: 196, p: 1.25, pt: 0.01, d: 0.12, g: 0.5 }, modes: { f: 204, d: 0.17, g: 0.34, m: SHELL }, noise: [{ g: 0.7, hp: 1800, lp: 12500, d: 0.23 }, { g: 0.35, bp: 5200, q: 0.8, d: 0.07 }], drv: 0.1 }],
    clap: [0, { noise: { g: 1.1, bp: 1400, q: 0.6, hp: 700, n: 4, sp: 0.009, d: 0.16 } }],
    rim: [0, { modes: { f: 420, d: 0.06, g: 0.8, m: WOOD }, click: { g: 0.6, f: 1900, d: 0.007 } }],
    hat: [0, acHat(0.085)], pedal: [0, acHat(0.055, 245)], open: [0, acHat(0.6)],
    shaker: [0, shaker()],
    lowtom: [0, tom(84, 0.5)], midtom: [0, tom(118, 0.44)], hitom: [0, tom(160, 0.38)],
    conga: [0, conga(214)], cowbell: [0, { modes: { f: 545, d: 0.24, g: 0.7, m: [[1, 1, 1], [1.51, 0.8, 0.9], [2.65, 0.4, 0.5], [3.9, 0.2, 0.3]] }, click: { g: 0.3, f: 2400, d: 0.004 } }],
    perc: [0, { noise: { g: 0.7, hp: 6000, d: 0.12, n: 2, sp: 0.018 }, modes: { f: 5200, d: 0.16, g: 0.25, m: METALLIC } }],
    ride: [0, ride(338)], crash: [0, cym(2.4, 330, 3600)],
  }),
  subboom: kit('Sub Boom', '808-style: long sine kick that carries the bass, snappy snare, ticking hats, clave and cowbell', ['808', 'hip-hop', 'trap', 'bass', 'electro'], {
    kick: [0, { body: { f: 48, p: 3.4, pt: 0.011, p2: 0.25, pt2: 0.09, d: 1.5, h: 0.02, w: 0.06 }, click: { g: 0.16, f: 1500, d: 0.004 }, drv: 0.12 }],
    snare: [0, { body: { f: 178, p: 1.35, pt: 0.02, d: 0.12, g: 0.65 }, modes: { f: 331, d: 0.09, g: 0.3, m: [[1, 1, 1]] }, noise: { g: 0.75, hp: 1600, lp: 11000, d: 0.19 } }],
    clap: [0, { noise: { g: 1.2, bp: 1080, q: 1, hp: 700, n: 3, sp: 0.0105, d: 0.3 } }],
    rim: [0, { modes: { f: 1700, d: 0.035, g: 0.9, m: [[1, 1, 1], [0.28, 0.6, 1.1]] } }],
    hat: [0, hat(0.062)], pedal: [0, hat(0.038)], open: [0, hat(0.48)],
    shaker: [0, shaker(0.05, 0.004)],
    lowtom: [0, anTom(82, 0.6)], midtom: [0, anTom(122, 0.5)], hitom: [0, anTom(168, 0.42)],
    conga: [0, { body: { f: 196, p: 1.12, pt: 0.02, d: 0.32, g: 0.95 } }],
    cowbell: [0, bell(205, 0.5)],
    perc: [0, { modes: { f: 2480, d: 0.06, g: 0.9, m: [[1, 1, 1]] } }],
    ride: [0, { ...cym(1.3, 205, 5200, 0.6) }], crash: [0, cym(2.2, 205, 3300, 0.7)],
  }),
  warehouse: kit('Warehouse', '909-style club kit: punchy kick, bright noise snare, hissing hats, rushing ride', ['909', 'house', 'techno', 'club'], {
    kick: [0, { body: { f: 50, p: 5.2, pt: 0.024, d: 0.5, h: 0.015, w: 0.16 }, click: { g: 0.45, f: 2600, d: 0.005 }, noise: { g: 0.12, hp: 1500, d: 0.012 }, drv: 0.22 }],
    snare: [0, { body: { f: 196, p: 1.9, pt: 0.014, d: 0.13, g: 0.7 }, noise: [{ g: 0.75, hp: 1500, lp: 13500, d: 0.24 }, { g: 0.3, bp: 7000, q: 0.7, d: 0.09 }], drv: 0.12 }],
    clap: [0, { noise: [{ g: 1.15, bp: 1180, q: 0.8, hp: 800, n: 4, sp: 0.0098, d: 0.24 }, { g: 0.2, hp: 5000, d: 0.09 }] }],
    rim: [0, { modes: { f: 500, d: 0.03, g: 0.9, m: [[1, 1, 1], [1.8, 0.8, 0.8], [3.1, 0.6, 0.6]] }, drv: 0.4 }],
    hat: [0, { metal: { g: 0.8, f: 318, hp: 8200, d: 0.07, r: 1 }, noise: { g: 0.5, hp: 9000, d: 0.055 } }],
    pedal: [0, { metal: { g: 0.8, f: 318, hp: 8200, d: 0.042, r: 1 }, noise: { g: 0.5, hp: 9000, d: 0.03 } }],
    open: [0, { metal: { g: 0.75, f: 318, hp: 7600, d: 0.5, h: 0.03, r: 1 }, noise: { g: 0.55, hp: 8400, d: 0.45 } }],
    shaker: [0, shaker(0.075, 0.01)],
    lowtom: [0, anTom(86, 0.52)], midtom: [0, anTom(126, 0.44)], hitom: [0, anTom(172, 0.38)],
    conga: [0, conga(196)], cowbell: [0, bell(214, 0.34)],
    perc: [0, { modes: { f: 880, d: 0.08, g: 0.8, m: WOOD } }],
    ride: [0, { metal: { g: 0.5, f: 344, hp: 5600, d: 1.5, r: 1 }, click: { g: 0.35, f: 4600, d: 0.006 } }],
    crash: [0, cym(2.2, 318, 3900, 0.65)],
  }),
  trap: kit('Trap Steel', 'Hard modern trap: tight distorted kick, stacked snare and clap, razor hats', ['trap', 'drill', 'hip-hop', 'modern'], {
    kick: [0, { body: { f: 52, p: 4.6, pt: 0.014, p2: 0.4, pt2: 0.05, d: 0.42, w: 0.3 }, click: { g: 0.5, f: 3400, d: 0.004 }, drv: 0.55 }],
    snare: [0, { body: { f: 214, p: 1.7, pt: 0.011, d: 0.1, g: 0.6 }, noise: [{ g: 0.85, hp: 1900, lp: 15000, d: 0.17 }, { g: 0.55, bp: 2100, q: 0.9, d: 0.11, n: 2, sp: 0.008 }], drv: 0.3 }],
    clap: [0, { noise: [{ g: 1.1, bp: 1600, q: 0.7, hp: 900, n: 4, sp: 0.008, d: 0.19 }, { g: 0.35, hp: 6200, d: 0.12 }], drv: 0.2 }],
    rim: [0, { modes: { f: 1250, d: 0.045, g: 0.9, m: [[1, 1, 1], [1.62, 0.6, 0.8]] }, click: { g: 0.4, f: 3600, d: 0.004 }, drv: 0.3 }],
    hat: [0, { metal: { g: 0.7, f: 402, hp: 9200, d: 0.045, r: 1 }, noise: { g: 0.6, hp: 9800, d: 0.035 } }],
    pedal: [0, { metal: { g: 0.7, f: 402, hp: 9200, d: 0.026, r: 1 }, noise: { g: 0.6, hp: 9800, d: 0.02 } }],
    open: [0, { metal: { g: 0.7, f: 402, hp: 8600, d: 0.36, r: 1 }, noise: { g: 0.6, hp: 9200, d: 0.32 } }],
    shaker: [0, shaker(0.05, 0.006)],
    lowtom: [0, { ...anTom(74, 0.55), drv: 0.3 }], midtom: [0, { ...anTom(110, 0.46), drv: 0.3 }], hitom: [0, { ...anTom(156, 0.4), drv: 0.3 }],
    conga: [0, { body: { f: 330, p: 1.4, pt: 0.02, d: 0.14 } }],
    cowbell: [0, { ...bell(300, 0.5), drv: 0.5 }],
    perc: [0, { modes: { f: 1900, d: 0.12, g: 0.7, m: GLASS } }],
    ride: [0, ride(380)], crash: [0, cym(2.6, 402, 4200, 0.65)],
  }),
  velvet: kit('Velvet', 'Deep house and downtempo: soft kick, brushed clap, warm shakers, wooden percussion', ['deep house', 'lounge', 'downtempo', 'soft'], {
    kick: [0, { body: { f: 49, p: 3.2, pt: 0.02, d: 0.44, h: 0.01, w: 0.04 }, click: { g: 0.12, f: 1200, d: 0.005 }, lp: 5200 }],
    snare: [0, { body: { f: 182, p: 1.3, pt: 0.012, d: 0.1, g: 0.55 }, noise: { g: 0.7, hp: 1200, lp: 7600, d: 0.17, a: 0.0015 } }],
    clap: [0, { noise: { g: 1.15, bp: 1050, q: 0.8, hp: 600, lp: 6400, n: 3, sp: 0.012, d: 0.26 } }],
    rim: [0, { modes: { f: 620, d: 0.05, g: 0.8, m: WOOD } }],
    hat: [0, { metal: { g: 0.55, f: 268, hp: 7800, d: 0.055, r: 0.8 }, noise: { g: 0.5, hp: 8200, lp: 13000, d: 0.05 } }],
    pedal: [0, { metal: { g: 0.55, f: 268, hp: 7800, d: 0.035, r: 0.8 }, noise: { g: 0.4, hp: 8200, d: 0.03 } }],
    open: [0, { metal: { g: 0.5, f: 268, hp: 7200, d: 0.38, r: 0.8 }, noise: { g: 0.55, hp: 7800, lp: 14000, d: 0.36 } }],
    shaker: [0, shaker(0.1, 0.02)],
    lowtom: [0, tom(80, 0.46)], midtom: [0, tom(112, 0.4)], hitom: [0, tom(150, 0.34)],
    conga: [0, conga(188)], cowbell: [0, bell(238, 0.26)],
    perc: [0, { modes: { f: 760, d: 0.1, g: 0.8, m: WOOD } }],
    ride: [0, ride(310)], crash: [0, cym(2, 268, 4200, 0.5)],
  }),
  concrete: kit('Concrete', 'Industrial techno: overdriven rumble kick, metal hits, scraped hats', ['techno', 'industrial', 'dark', 'hard'], {
    kick: [0, { body: { f: 46, p: 6, pt: 0.03, p2: 0.3, pt2: 0.12, d: 0.62, h: 0.03, w: 0.5 }, click: { g: 0.6, f: 2200, d: 0.007 }, noise: { g: 0.18, lp: 900, d: 0.16 }, drv: 0.95 }],
    snare: [0, { body: { f: 160, p: 2.4, pt: 0.018, d: 0.12, g: 0.7 }, modes: { f: 420, d: 0.12, g: 0.3, m: METALLIC }, noise: { g: 0.8, hp: 900, lp: 9000, d: 0.22 }, drv: 0.7 }],
    clap: [0, { noise: { g: 1.3, bp: 900, q: 0.7, hp: 500, n: 3, sp: 0.013, d: 0.3 }, drv: 0.7 }],
    rim: [0, { modes: { f: 740, d: 0.07, g: 0.9, m: METALLIC }, drv: 0.6 }],
    hat: [0, { metal: { g: 0.9, f: 366, hp: 6800, d: 0.06, r: 1 }, drv: 0.4 }],
    pedal: [0, { metal: { g: 0.9, f: 366, hp: 6800, d: 0.035, r: 1 }, drv: 0.4 }],
    open: [0, { metal: { g: 0.85, f: 366, hp: 6200, d: 0.44, r: 1 }, noise: { g: 0.3, hp: 7000, d: 0.4 }, drv: 0.4 }],
    shaker: [0, { ...shaker(0.06, 0.005), drv: 0.5 }],
    lowtom: [0, { ...anTom(68, 0.6), drv: 0.7 }], midtom: [0, { ...anTom(98, 0.5), drv: 0.7 }], hitom: [0, { ...anTom(140, 0.42), drv: 0.7 }],
    conga: [0, { modes: { f: 310, d: 0.2, g: 0.8, m: METALLIC }, drv: 0.5 }],
    cowbell: [0, { modes: { f: 910, d: 0.5, g: 0.6, m: METALLIC }, drv: 0.4 }],
    perc: [0, { modes: { f: 1480, d: 0.34, g: 0.6, m: METALLIC }, noise: { g: 0.3, bp: 3000, q: 2, d: 0.05 }, drv: 0.5 }],
    ride: [0, { ...ride(420), drv: 0.4 }], crash: [0, { ...cym(2.8, 366, 2800, 0.8), drv: 0.5 }],
  }),
  tin: kit('Tin Robot', 'Early drum-box and electro: clicky, thin, charming', ['electro', 'drum machine', 'retro', 'synth pop'], {
    kick: [0, { body: { f: 62, p: 1.6, pt: 0.02, d: 0.24, g: 1 }, click: { g: 0.3, f: 1000, d: 0.004 } }],
    snare: [0, { body: { f: 238, p: 1.1, pt: 0.01, d: 0.07, g: 0.5 }, noise: { g: 0.85, hp: 2600, lp: 10000, d: 0.13 } }],
    clap: [0, { noise: { g: 1.1, bp: 1500, q: 1.4, n: 2, sp: 0.014, d: 0.14 } }],
    rim: [0, { modes: { f: 1850, d: 0.03, g: 0.9, m: [[1, 1, 1]] } }],
    hat: [0, { metal: { g: 0.9, f: 540, hp: 8800, d: 0.05, r: 0.2 } }], pedal: [0, { metal: { g: 0.9, f: 540, hp: 8800, d: 0.03, r: 0.2 } }],
    open: [0, { metal: { g: 0.85, f: 540, hp: 8200, d: 0.28, r: 0.2 } }],
    shaker: [0, { noise: { g: 0.9, bp: 6200, q: 1.6, d: 0.04 } }],
    lowtom: [0, { body: { f: 104, p: 1.12, pt: 0.03, d: 0.28 } }], midtom: [0, { body: { f: 148, p: 1.12, pt: 0.03, d: 0.24 } }], hitom: [0, { body: { f: 208, p: 1.12, pt: 0.03, d: 0.2 } }],
    conga: [0, { body: { f: 392, p: 1.05, pt: 0.02, d: 0.11 } }], cowbell: [0, bell(290, 0.2)],
    perc: [0, { noise: { g: 0.8, bp: 4400, q: 3, n: 5, sp: 0.02, d: 0.04 } }],
    ride: [0, { metal: { g: 0.6, f: 620, hp: 7000, d: 0.8, r: 0.2 } }], crash: [0, { metal: { g: 0.7, f: 540, hp: 5600, d: 1.2, r: 0.3 }, noise: { g: 0.4, hp: 6000, d: 0.9 } }],
  }),
  breakneck: kit('Breakneck', 'Drum & bass: short snapping kick, cracking high snare, busy ride', ['dnb', 'jungle', 'breakbeat', 'fast'], {
    kick: [0, { body: { f: 58, p: 3.8, pt: 0.012, d: 0.24, w: 0.22 }, click: { g: 0.5, f: 3000, d: 0.005 }, noise: { g: 0.2, bp: 2400, q: 0.8, d: 0.02 }, drv: 0.4 }],
    snare: [0, { body: { f: 226, p: 1.8, pt: 0.009, d: 0.11, g: 0.85 }, modes: { f: 236, d: 0.13, g: 0.25, m: SHELL }, noise: [{ g: 0.75, hp: 2000, lp: 14000, d: 0.19 }, { g: 0.45, bp: 4200, q: 0.8, d: 0.06 }], drv: 0.36 }],
    clap: [0, { noise: { g: 1.1, bp: 1700, q: 0.7, n: 3, sp: 0.007, d: 0.13 } }],
    rim: [0, { modes: { f: 520, d: 0.05, g: 0.8, m: WOOD }, click: { g: 0.6, f: 2600, d: 0.006 } }],
    hat: [0, acHat(0.055, 300)], pedal: [0, acHat(0.036, 290)], open: [0, acHat(0.3, 300)],
    shaker: [0, shaker(0.05, 0.008)],
    lowtom: [0, tom(90, 0.32)], midtom: [0, tom(130, 0.28)], hitom: [0, tom(182, 0.24)],
    conga: [0, conga(240)], cowbell: [0, bell(280, 0.2)],
    perc: [0, { modes: { f: 1350, d: 0.06, g: 0.8, m: WOOD } }],
    ride: [0, ride(356)], crash: [0, cym(1.8, 356, 3800, 0.65)],
  }),
  eightbit: kit('Eight Bit', 'Console sound-chip drums: square blips and crushed noise', ['chiptune', 'game', '8-bit', 'retro'], {
    kick: [0, { body: { f: 52, p: 5, pt: 0.03, d: 0.2, w: 1 }, bits: 4, rate: 11000 }],
    snare: [0, { noise: { g: 1, hp: 700, d: 0.14 }, body: { f: 180, p: 2, pt: 0.02, d: 0.05, g: 0.5, w: 1 }, bits: 4, rate: 13000 }],
    clap: [0, { noise: { g: 1, hp: 1200, n: 2, sp: 0.016, d: 0.1 }, bits: 4, rate: 12000 }],
    rim: [0, { body: { f: 1200, p: 1, d: 0.03, w: 1 }, bits: 4, rate: 16000 }],
    hat: [0, { noise: { g: 1, hp: 5000, d: 0.04 }, bits: 4, rate: 20000 }], pedal: [0, { noise: { g: 1, hp: 5000, d: 0.022 }, bits: 4, rate: 20000 }],
    open: [0, { noise: { g: 1, hp: 4500, d: 0.2 }, bits: 4, rate: 20000 }],
    shaker: [0, { noise: { g: 1, hp: 6000, d: 0.03, a: 0.006 }, bits: 4, rate: 22000 }],
    lowtom: [0, { body: { f: 90, p: 2.4, pt: 0.05, d: 0.2, w: 1 }, bits: 4, rate: 11000 }], midtom: [0, { body: { f: 140, p: 2.4, pt: 0.05, d: 0.18, w: 1 }, bits: 4, rate: 11000 }], hitom: [0, { body: { f: 210, p: 2.4, pt: 0.05, d: 0.16, w: 1 }, bits: 4, rate: 11000 }],
    conga: [0, { body: { f: 420, p: 1.6, pt: 0.02, d: 0.09, w: 1 }, bits: 4, rate: 12000 }],
    cowbell: [0, { body: { f: 800, p: 1, d: 0.12, w: 1 }, bits: 4, rate: 14000 }],
    perc: [0, { body: { f: 1600, p: 0.5, pt: 0.02, d: 0.07, w: 1 }, bits: 4, rate: 14000 }],
    ride: [0, { noise: { g: 1, hp: 6500, d: 0.35 }, bits: 3, rate: 18000 }], crash: [0, { noise: { g: 1, hp: 2000, d: 0.7 }, bits: 4, rate: 13000 }],
  }),
  nightdrive: kit('Night Drive', 'Eighties drama: gated snare, falling toms, wide claps', ['synthwave', '80s', 'pop', 'gated'], {
    kick: [0, { body: { f: 53, p: 4, pt: 0.02, d: 0.34, w: 0.15 }, click: { g: 0.4, f: 2300, d: 0.006 }, drv: 0.2 }],
    snare: [0, { body: { f: 176, p: 1.8, pt: 0.02, d: 0.18, g: 0.75 }, noise: [{ g: 0.75, hp: 700, lp: 9500, d: 0.5, h: 0.13 }, { g: 0.4, bp: 2600, q: 0.7, d: 0.1 }], drv: 0.25 }],
    clap: [0, { noise: { g: 1.15, bp: 1200, q: 0.7, hp: 700, n: 4, sp: 0.012, d: 0.38 } }],
    rim: [0, { modes: { f: 560, d: 0.06, g: 0.8, m: WOOD }, click: { g: 0.5, f: 2200, d: 0.006 } }],
    hat: [0, hat(0.07, { f: 286 })], pedal: [0, hat(0.04, { f: 286 })], open: [0, hat(0.42, { f: 286 })],
    shaker: [0, shaker(0.07)],
    lowtom: [0, { body: { f: 76, p: 2.4, pt: 0.09, d: 0.7, w: 0.1 }, noise: { g: 0.3, bp: 1100, q: 0.7, d: 0.12 }, drv: 0.2 }],
    midtom: [0, { body: { f: 112, p: 2.4, pt: 0.08, d: 0.6, w: 0.1 }, noise: { g: 0.3, bp: 1400, q: 0.7, d: 0.11 }, drv: 0.2 }],
    hitom: [0, { body: { f: 164, p: 2.4, pt: 0.07, d: 0.5, w: 0.1 }, noise: { g: 0.3, bp: 1800, q: 0.7, d: 0.1 }, drv: 0.2 }],
    conga: [0, conga(220)], cowbell: [0, bell(270, 0.3)], perc: [0, { modes: { f: 2200, d: 0.24, g: 0.6, m: GLASS } }],
    ride: [0, ride(340)], crash: [0, cym(3, 286, 3200, 0.7)],
  }),
  street: kit('Street Percussion', 'Hands and sticks: congas, bongos, woodblock, clave, tambourine, shakers', ['percussion', 'latin', 'afro', 'world'], {
    kick: [0, { body: { f: 66, p: 1.6, pt: 0.02, d: 0.3 }, modes: { f: 70, d: 0.2, g: 0.3, m: SHELL }, noise: { g: 0.15, lp: 1800, d: 0.03 } }],
    snare: [0, { body: { f: 300, p: 1.2, pt: 0.01, d: 0.09, g: 0.6 }, modes: { f: 310, d: 0.12, g: 0.35, m: SHELL }, noise: { g: 0.35, bp: 3200, q: 0.8, d: 0.05 } }],
    clap: [0, { noise: { g: 1.1, bp: 1500, q: 0.8, n: 5, sp: 0.007, d: 0.11 } }],
    rim: [0, { modes: { f: 2350, d: 0.09, g: 0.8, m: [[1, 1, 1], [2.7, 0.2, 0.4]] } }, { name: 'Clave' }],
    hat: [0, { noise: { g: 0.7, hp: 7000, d: 0.09 }, modes: { f: 6400, d: 0.12, g: 0.2, m: METALLIC } }, { name: 'Tambourine' }],
    pedal: [0, shaker(0.05, 0.004), { name: 'Shaker short' }], open: [0, { noise: { g: 0.7, hp: 6400, d: 0.3, n: 4, sp: 0.03 }, modes: { f: 6100, d: 0.3, g: 0.2, m: METALLIC } }, { name: 'Tambourine roll', ck: 0 }],
    shaker: [0, shaker(0.11, 0.022)],
    lowtom: [0, conga(146), { name: 'Low conga' }], midtom: [0, conga(262), { name: 'Low bongo' }], hitom: [0, conga(392), { name: 'High bongo' }],
    conga: [0, conga(204), { name: 'High conga' }],
    cowbell: [0, { modes: { f: 590, d: 0.26, g: 0.8, m: [[1, 1, 1], [1.49, 0.8, 0.9], [2.7, 0.35, 0.5]] } }],
    perc: [0, { modes: { f: 940, d: 0.08, g: 0.9, m: WOOD } }, { name: 'Woodblock' }],
    ride: [0, { modes: { f: 4180, d: 1.6, g: 0.5, m: [[1, 1, 1], [2.41, 0.6, 0.7], [3.9, 0.3, 0.5]] } }, { name: 'Triangle' }],
    crash: [0, { noise: { g: 0.6, bp: 3600, q: 4, n: 9, sp: 0.028, d: 0.06 } }, { name: 'Guiro' }],
  }),
  kitchen: kit('Kitchen Sink', 'Found sounds: pots, glasses, cutlery, cardboard, tape rips', ['found sound', 'foley', 'quirky', 'lofi'], {
    kick: [0, { body: { f: 74, p: 1.5, pt: 0.02, d: 0.16, g: 0.9 }, noise: { g: 0.5, lp: 700, d: 0.09 } }, { name: 'Cardboard box' }],
    snare: [0, { noise: [{ g: 0.7, bp: 2300, q: 0.7, d: 0.09 }, { g: 0.6, hp: 4200, d: 0.14 }], modes: { f: 340, d: 0.07, g: 0.4, m: WOOD } }, { name: 'Newspaper' }],
    clap: [0, { noise: { g: 1, bp: 2600, q: 0.8, n: 6, sp: 0.013, d: 0.05 } }, { name: 'Tape rip' }],
    rim: [0, { modes: { f: 1320, d: 0.05, g: 0.9, m: WOOD } }, { name: 'Chopping board' }],
    hat: [0, { modes: { f: 5200, d: 0.07, g: 0.6, m: METALLIC }, noise: { g: 0.3, hp: 8000, d: 0.03 } }, { name: 'Fork' }],
    pedal: [0, { modes: { f: 6100, d: 0.045, g: 0.6, m: METALLIC } }, { name: 'Spoon' }], open: [0, { modes: { f: 3900, d: 0.5, g: 0.5, m: METALLIC } }, { name: 'Cutlery drawer' }],
    shaker: [0, { noise: { g: 0.9, bp: 5200, q: 1, d: 0.1, a: 0.02 } }, { name: 'Rice jar' }],
    lowtom: [0, { modes: { f: 172, d: 0.7, g: 0.8, m: METALLIC } }, { name: 'Big pot' }], midtom: [0, { modes: { f: 318, d: 0.5, g: 0.8, m: METALLIC } }, { name: 'Saucepan' }], hitom: [0, { modes: { f: 610, d: 0.4, g: 0.7, m: METALLIC } }, { name: 'Lid' }],
    conga: [0, { modes: { f: 260, d: 0.12, g: 0.9, m: WOOD } }, { name: 'Drawer' }],
    cowbell: [0, { modes: { f: 1720, d: 1.1, g: 0.6, m: GLASS } }, { name: 'Wine glass' }], perc: [0, { modes: { f: 2650, d: 0.4, g: 0.6, m: GLASS } }, { name: 'Bottle' }],
    ride: [0, { modes: { f: 3300, d: 0.9, g: 0.5, m: GLASS } }, { name: 'Tumbler' }],
    crash: [0, { modes: { f: 2100, d: 0.7, g: 0.35, m: GLASS }, noise: { g: 0.7, hp: 3500, n: 7, sp: 0.022, d: 0.3 } }, { name: 'Dropped plate' }],
  }),
  titan: kit('Titan', 'Trailer percussion: huge low drums, anvils, sub drops', ['cinematic', 'trailer', 'epic', 'film'], {
    kick: [0, { body: { f: 38, p: 2.6, pt: 0.05, p2: 0.3, pt2: 0.25, d: 1.9, w: 0.12 }, modes: { f: 58, d: 0.7, g: 0.3, m: SHELL }, noise: [{ g: 0.4, lp: 900, d: 0.3 }, { g: 0.25, bp: 2200, q: 0.7, d: 0.05 }], drv: 0.3 }],
    snare: [0, { body: { f: 112, p: 1.7, pt: 0.03, d: 0.5 }, modes: { f: 120, d: 0.5, g: 0.35, m: SHELL }, noise: { g: 0.6, hp: 300, lp: 6000, d: 0.4 }, drv: 0.3 }],
    clap: [0, { noise: { g: 1.2, bp: 800, q: 0.5, n: 6, sp: 0.017, d: 0.8 }, drv: 0.2 }],
    rim: [0, { modes: { f: 260, d: 0.16, g: 0.9, m: WOOD }, click: { g: 0.7, f: 1500, d: 0.01 }, drv: 0.3 }],
    hat: [0, acHat(0.12, 200)], pedal: [0, acHat(0.08, 200)], open: [0, acHat(0.9, 200)],
    shaker: [0, shaker(0.14, 0.03)],
    lowtom: [0, { ...tom(56, 1.1), drv: 0.3 }], midtom: [0, { ...tom(82, 0.9), drv: 0.3 }], hitom: [0, { ...tom(118, 0.75), drv: 0.3 }],
    conga: [0, { ...tom(176, 0.5), drv: 0.2 }],
    cowbell: [0, { modes: { f: 820, d: 2.4, g: 0.6, m: METALLIC }, click: { g: 0.5, f: 3200, d: 0.008 } }, { name: 'Anvil' }],
    perc: [0, { body: { f: 30, p: 3.2, pt: 0.5, d: 2.6, w: 0.1 } }, { name: 'Sub drop', mono: true }],
    ride: [0, { modes: { f: 196, d: 4.5, g: 0.5, m: METALLIC }, noise: { g: 0.15, bp: 900, q: 0.6, d: 1.4, a: 0.2 } }, { name: 'Gong' }],
    crash: [0, cym(4.2, 220, 2400, 0.8)],
  }),
};

/** Pad key for a MIDI note, and the other way round. */
export const padForNote = (n) => PADS.find((p) => p[1] === n)?.[0];
export const noteForPad = (k) => NOTE[k];
export const PAD_ALIASES = {
  bd: 'kick', k: 'kick', kick1: 'kick', bass: 'kick', bassdrum: 'kick', sub: 'kick', sd: 'snare', s: 'snare', sn: 'snare', cp: 'clap', claps: 'clap',
  hh: 'hat', ch: 'hat', hihat: 'hat', closed: 'hat', closedhat: 'hat', hats: 'hat', oh: 'open', openhat: 'open', ohat: 'open', ph: 'pedal', pedalhat: 'pedal',
  lt: 'lowtom', mt: 'midtom', ht: 'hitom', tom1: 'hitom', tom2: 'midtom', tom3: 'lowtom', hightom: 'hitom', cb: 'cowbell', rd: 'ride', cr: 'crash', cym: 'crash', cymbal: 'crash',
  rs: 'rim', rimshot: 'rim', sidestick: 'rim', sh: 'shaker', cg: 'conga', percussion: 'perc', tambourine: 'perc', tamb: 'perc',
};
