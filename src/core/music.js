// Notes, scales, chords and the compact notations Claude writes in.
const LETTER = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** "C4" 60, "Eb2" 39, "f#3" 54, 60 -> 60. Undefined if it is not a note. */
export function toMidi(x, defOct = 4) {
  if (typeof x === 'number') return Number.isFinite(x) ? Math.round(x) : undefined;
  const m = /^\s*([a-gA-G])([#b♯♭]*)(-?\d+)?\s*$/.exec(String(x));
  if (!m) return /^\s*\d+\s*$/.test(String(x)) ? +x : undefined;
  let n = LETTER[m[1].toLowerCase()];
  for (const c of m[2]) n += c === '#' || c === '♯' ? 1 : -1;
  return n + 12 * ((m[3] === undefined ? defOct : +m[3]) + 1);
}
export const noteName = (n, flats) => (flats ? FLATS : SHARPS)[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
export const pcName = (n, flats) => (flats ? FLATS : SHARPS)[((n % 12) + 12) % 12];

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11], 'melodic minor': [0, 2, 3, 5, 7, 9, 11], 'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], 'phrygian dominant': [0, 1, 4, 5, 7, 8, 10],
  'whole tone': [0, 2, 4, 6, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/** "F# minor", "Am", "Eb", "D dorian" -> {root, scale}. */
export function parseKey(s) {
  if (s && typeof s === 'object') return { root: ((s.root | 0) % 12 + 12) % 12, scale: SCALES[s.scale] ? s.scale : 'minor' };
  const m = /^\s*([a-gA-G])([#b♯♭]?)\s*(.*)$/.exec(String(s || ''));
  if (!m) return null;
  const root = (toMidi(m[1] + m[2] + '4') + 1200) % 12;
  const rest = m[3].trim();
  let scale = 'major';
  if (/^(m|min|minor|aeolian)$/i.test(rest) && rest !== 'M') scale = 'minor';
  else if (/^(maj|major|ionian|M)?$/i.test(rest)) scale = 'major';
  else scale = Object.keys(SCALES).find((k) => k === rest.toLowerCase()) || Object.keys(SCALES).find((k) => rest.toLowerCase().includes(k)) || 'minor';
  return { root, scale };
}
export const useFlats = (key) => !!key && [5, 10, 3, 8, 1].includes((key.root + (SCALES[key.scale]?.[2] === 3 ? 3 : 0)) % 12);
export const keyName = (k) => (k ? pcName(k.root, useFlats(k)) + ' ' + k.scale : 'C major');
export const inScale = (n, key) => !key || SCALES[key.scale].includes((((n - key.root) % 12) + 12) % 12);
/** Nearest scale tone. */
export function snapToKey(n, key) {
  for (let d = 0; d < 7; d++) {
    if (inScale(n - d, key)) return n - d;
    if (inScale(n + d, key)) return n + d;
  }
  return n;
}

// ---------------------------------------------------------------- chords
const QUALITY = [
  [/^(maj13|M13|Δ13)/, [0, 4, 7, 11, 14, 21]], [/^(maj11|M11)/, [0, 4, 7, 11, 14, 18]], [/^(maj9|M9|Δ9)/, [0, 4, 7, 11, 14]], [/^(maj7|M7|Δ7?|ma7)/, [0, 4, 7, 11]],
  [/^(mMaj7|mM7|m\(maj7\)|minmaj7|-maj7)/, [0, 3, 7, 11]], [/^(m7b5|min7b5|-7b5|ø7?|hdim7?)/, [0, 3, 6, 10]], [/^(dim7|°7|o7)/, [0, 3, 6, 9]], [/^(dim|°|o(?!m))/, [0, 3, 6]],
  [/^(m13|min13|-13)/, [0, 3, 7, 10, 14, 21]], [/^(m11|min11|-11)/, [0, 3, 7, 10, 14, 17]], [/^(m9|min9|-9)/, [0, 3, 7, 10, 14]], [/^(m7|min7|-7)/, [0, 3, 7, 10]], [/^(m69|m6\/9)/, [0, 3, 7, 9, 14]], [/^(m6|min6|-6)/, [0, 3, 7, 9]],
  [/^(madd9|m\(add9\))/, [0, 3, 7, 14]], [/^(m(?!a)|min|-)/, [0, 3, 7]],
  [/^(aug7|\+7|7#5)/, [0, 4, 8, 10]], [/^(aug|\+)/, [0, 4, 8]], [/^(9sus4|9sus)/, [0, 5, 7, 10, 14]], [/^(7sus4|7sus)/, [0, 5, 7, 10]], [/^sus2sus4/, [0, 2, 5, 7]], [/^sus2/, [0, 2, 7]], [/^sus4?/, [0, 5, 7]],
  [/^(69|6\/9)/, [0, 4, 7, 9, 14]], [/^6/, [0, 4, 7, 9]], [/^13/, [0, 4, 7, 10, 14, 21]], [/^11/, [0, 4, 7, 10, 14, 17]], [/^9/, [0, 4, 7, 10, 14]], [/^7/, [0, 4, 7, 10]], [/^5/, [0, 7]],
  [/^(add9|\(add9\)|2)/, [0, 4, 7, 14]], [/^(maj|M)/, [0, 4, 7]],
];
const ROMAN = { i: 0, ii: 1, iii: 2, iv: 3, v: 4, vi: 5, vii: 6 };

/** "Cm9", "F#7#9", "Ab/C", "VImaj7" (needs key) -> {name, root, ints, bass}; null for a rest ("-", "N.C."). */
export function parseChord(text, key) {
  const src = String(text).trim();
  if (!src || /^(-|\.|_|~|r|rest|n\.?c\.?|%)$/i.test(src)) return null;
  let root;
  let rest;
  let m = /^([A-G])([#b♯♭]?)(.*)$/.exec(src);
  if (m) {
    root = (toMidi(m[1] + m[2] + '4') + 1200) % 12;
    rest = m[3];
  } else if ((m = /^([b#♭♯]?)(vii|vi|iv|v|iii|ii|i|VII|VI|IV|V|III|II|I)(.*)$/.exec(src))) {
    const k = key || { root: 0, scale: 'major' };
    const sc = SCALES[k.scale].length === 7 ? SCALES[k.scale] : SCALES.minor;
    root = (k.root + sc[ROMAN[m[2].toLowerCase()]] + (m[1] ? (/[b♭]/.test(m[1]) ? -1 : 1) : 0) + 12) % 12;
    rest = m[3];
    const minor = m[2] === m[2].toLowerCase();
    if (minor && !/^(m|dim|°|o|ø|hdim|aug|\+|sus)/.test(rest)) rest = 'm' + rest;
  } else throw new Error(`Can't read the chord "${src}". Use names like Cm9, Abmaj7, F#7#9, G/B, or roman numerals like i7, VImaj7.`);
  let bass;
  const sl = /\/([A-G][#b♯♭]?)$/.exec(rest);
  if (sl) {
    bass = (toMidi(sl[1] + '4') + 1200) % 12;
    rest = rest.slice(0, sl.index);
  }
  let ints = [0, 4, 7];
  let tail = rest;
  for (const [re, iv] of QUALITY) {
    const h = re.exec(rest);
    if (h) {
      ints = [...iv];
      tail = rest.slice(h[0].length);
      break;
    }
  }
  // alterations: b5 #5 b9 #9 #11 b13 add9 add11 add13 no3 no5
  for (const a of tail.matchAll(/(no|omit|add|[b#♭♯])\s*(\d+)/g)) {
    const deg = { 2: 14, 3: 4, 4: 17, 5: 7, 6: 9, 9: 14, 11: 17, 13: 21 }[+a[2]];
    if (deg === undefined) continue;
    if (a[1] === 'no' || a[1] === 'omit') ints = ints.filter((x) => x !== deg && !(deg === 4 && x === 3));
    else if (a[1] === 'add') ints.push(deg);
    else {
      const alt = deg + (/[b♭]/.test(a[1]) ? -1 : 1);
      if (deg === 7) ints = ints.filter((x) => x !== 7);
      else if (deg === 14 || deg === 21) ints = ints.filter((x) => x !== deg);
      ints.push(alt);
    }
  }
  ints = [...new Set(ints)].sort((a, b) => a - b);
  return { name: src, root, ints, bass };
}

/** "Cm9 | Abmaj7 Fm7 | G7" -> list of chord texts per bar: [["Cm9"],["Abmaj7","Fm7"],["G7"]] */
export function splitChords(text) {
  if (Array.isArray(text)) return text.map((x) => (Array.isArray(x) ? x : String(x).trim().split(/[\s,]+/).filter(Boolean)));
  const s = String(text).trim();
  const bars = s.includes('|') ? s.split('|') : s.split(/[\s,]+/);
  return bars.map((b) => b.trim().split(/[\s,]+/).filter(Boolean)).filter((b) => b.length);
}

/**
 * Turn chords into voicings that move as little as possible.
 * style: close, open, drop2, shell (3rd+7th only), power, spread
 */
export function voiceChords(chords, { low = 52, high = 76, style = 'close', voices } = {}) {
  let prev = null;
  return chords.map((c) => {
    if (!c) return null;
    let ints = [...c.ints];
    if (style === 'shell') {
      const third = ints.find((x) => x === 3 || x === 4 || x === 5 || x === 2);
      const sev = ints.find((x) => x === 10 || x === 11 || x === 9) ?? 7;
      const col = ints.find((x) => x > 12);
      ints = [third ?? 4, sev, ...(col !== undefined ? [col] : [])];
    } else if (style === 'power') ints = [0, 7, 12];
    else if (ints.length > 4 && !voices) ints = ints.filter((x) => x !== 7); // rich chords read better without the fifth
    const pcs = [...new Set(ints.map((i) => (c.root + i) % 12))];
    // candidate: every inversion in every octave that fits
    let best = null;
    let score = Infinity;
    for (let start = low - 5; start <= high; start++) {
      const pc = ((start % 12) + 12) % 12;
      if (!pcs.includes(pc)) continue;
      const v = [start];
      let n = start;
      const order = [...pcs].map((p) => (((p - pc) % 12) + 12) % 12).sort((a, b) => a - b);
      for (const d of order.slice(1)) v.push(n + d);
      n = start;
      let w = v;
      if ((style === 'open' || style === 'spread') && w.length >= 3) w = w.map((x, i) => (i % 2 === 1 ? x + 12 : x)).sort((a, b) => a - b);
      if (style === 'drop2' && w.length >= 4) {
        const t = [...w];
        t[t.length - 2] -= 12;
        w = t.sort((a, b) => a - b);
      }
      // a sharp nine belongs above the major third: lift it an octave rather than move the hand
      if (c.ints.includes(4) && c.ints.includes(15)) {
        const third = w.findIndex((x) => (x - c.root - 4 + 120) % 12 === 0);
        const nine = w.findIndex((x) => (x - c.root - 3 + 120) % 12 === 0);
        if (third >= 0 && nine >= 0 && w[nine] < w[third]) w = w.map((x, i) => (i === nine ? x + 12 : x)).sort((x, y) => x - y);
      }
      if (w[0] < low - 2 || w[w.length - 1] > high + 2) continue;
      const mid = w.reduce((a, b) => a + b, 0) / w.length;
      let s = Math.abs(mid - (low + high) / 2) * 0.35;
      if (prev) {
        for (const x of w) s += Math.min(...prev.map((y) => Math.abs(x - y)));
        for (const y of prev) s += 0.6 * Math.min(...w.map((x) => Math.abs(x - y)));
      }
      // minor seconds at the bottom sound muddy
      for (let i = 1; i < w.length; i++) if (w[i] - w[i - 1] === 1) s += w[i] < 58 ? 7 : 4;
      if (s < score) {
        score = s;
        best = w;
      }
    }
    if (!best) best = ints.map((i) => low + (((c.root - low) % 12) + 12) % 12 + i);
    if (voices && best.length > voices) best = best.slice(-voices);
    prev = best;
    return best;
  });
}

// ---------------------------------------------------------------- drum strings
const HIT = { x: 100, X: 122, o: 66, g: 40 };
const MULTI = { d: 2, t: 3, q: 4 };
/**
 * "x...o.x." -> hits. x hit, X accent, o soft, g ghost, 1-9 louder, d/t/q = 2/3/4 fast hits
 * inside the step, anything else a rest. Spaces and | are ignored.
 */
export function parseSteps(text) {
  const out = [];
  let i = 0;
  for (const c of String(text)) {
    if (/[\s|]/.test(c)) continue;
    if (HIT[c]) out.push({ i, v: HIT[c], n: 1 });
    else if (MULTI[c]) out.push({ i, v: 92, n: MULTI[c] });
    else if (c >= '1' && c <= '9') out.push({ i, v: Math.round(+c * 13.8), n: 1 });
    i++;
  }
  return { hits: out, length: i };
}
export function stepsToString(notes, steps, step) {
  const s = new Array(steps).fill('.');
  for (const n of notes) {
    const i = Math.round(n.s / step);
    if (i < steps) s[i] = n.v >= 115 ? 'X' : n.v >= 84 ? 'x' : n.v >= 52 ? 'o' : 'g';
  }
  return s.join('');
}
/** Spread `hits` as evenly as possible over `steps`. */
export function euclid(hits, steps, rot = 0) {
  const s = [];
  for (let i = 0; i < steps; i++) s.push((((i + rot) % steps) * hits) % steps < hits ? 'x' : '.');
  return s.join('');
}

// ---------------------------------------------------------------- note strings
/**
 * Notes as text or tuples:
 *   "C3:1 Eb3:.5 .:.5 [C4 Eb4 G4]:2@80"    pitch:beats@velocity, "." rests, [..] chords, runs in order
 *   [[0,"C3",1,100], [1,"Eb3",0.5], ...]    [beat, pitch, length, velocity]
 *   [{s,p,d,v}, ...]
 */
export function parseNotes(input, { step = 0.5, vel = 96 } = {}) {
  const out = [];
  const bad = (x) => {
    throw new Error(`Can't read the note ${JSON.stringify(x)}. Use [beat, "C3", length, velocity] or text like "C3:1 Eb3:.5 .:.5 [C4 G4]:2@80".`);
  };
  const push = (s, p, d, v) => {
    if (Array.isArray(p)) {
      for (const q of p) push(s, q, d, v);
      return;
    }
    const m = toMidi(p);
    if (m === undefined || !Number.isFinite(+s) || !Number.isFinite(+d)) bad([s, p, d, v]);
    out.push({ s: Math.max(0, +s), p: Math.min(127, Math.max(0, m)), d: Math.max(0.02, +d), v: Math.min(127, Math.max(1, Math.round(+(v ?? vel)))) });
  };
  if (Array.isArray(input)) {
    for (const n of input) {
      if (Array.isArray(n)) push(n[0], n[1], n[2] ?? step, n[3] ?? vel);
      else if (n && typeof n === 'object') push(n.s ?? n.start ?? n.beat ?? n.at ?? 0, n.p ?? n.pitch ?? n.note, n.d ?? n.length ?? n.dur ?? n.duration ?? step, n.v ?? n.vel ?? n.velocity ?? vel);
      else bad(n);
    }
    return { notes: out.sort((a, b) => a.s - b.s || a.p - b.p), length: out.reduce((m, n) => Math.max(m, n.s + n.d), 0) };
  }
  let t = 0;
  let d = step;
  const re = /\[([^\]]+)\](?::([\d./]+))?(?:@(\d+))?|([^\s:@|]+)(?::([\d./]+))?(?:@(\d+))?/g;
  const len = (x) => {
    if (x === undefined) return d;
    if (x.includes('/')) {
      const [a, b] = x.split('/').map(Number);
      return a / b;
    }
    return +x;
  };
  for (const m of String(input).replace(/\|/g, ' ').matchAll(re)) {
    if (m[1]) {
      d = len(m[2]);
      push(t, m[1].trim().split(/[\s,]+/), d, m[3] ?? vel);
    } else {
      d = len(m[5]);
      if (!/^[.\-_~r]$/.test(m[4])) push(t, m[4], d, m[6] ?? vel);
    }
    if (!Number.isFinite(d)) bad(m[0]);
    t += d;
  }
  return { notes: out, length: t };
}
