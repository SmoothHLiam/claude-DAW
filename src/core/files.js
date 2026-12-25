// WAV, ZIP and MIDI, written by hand so the project needs no packages.

/** Float samples to a WAV file. bits: 16, 24 or 32 (float). */
export function wav(l, r, sr, bits = 16) {
  const n = l.length;
  const by = bits / 8;
  const size = n * 2 * by;
  const b = new ArrayBuffer(44 + size);
  const v = new DataView(b);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + size, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2 * by, true);
  v.setUint16(32, 2 * by, true);
  v.setUint16(34, bits, true);
  str(36, 'data');
  v.setUint32(40, size, true);
  let o = 44;
  let seed = 1;
  const tpdf = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    const a = (seed >>> 16) / 65536;
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    return a + (seed >>> 16) / 65536 - 1;
  };
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 2; c++) {
      const x = c ? r[i] : l[i];
      if (bits === 16) {
        // dither, except in true silence
        const q = Math.round(x * 32767 + (x === 0 ? 0 : tpdf()));
        v.setInt16(o, q > 32767 ? 32767 : q < -32768 ? -32768 : q, true);
      } else if (bits === 24) {
        let q = Math.round(x * 8388607);
        q = q > 8388607 ? 8388607 : q < -8388608 ? -8388608 : q;
        v.setUint8(o, q & 255);
        v.setUint8(o + 1, (q >> 8) & 255);
        v.setUint8(o + 2, (q >> 16) & 255);
      } else v.setFloat32(o, x, true);
      o += by;
    }
  }
  return new Uint8Array(b);
}

/** Read a PCM or float WAV into {l, r, sr, n}. */
export function readWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file.');
  let o = 12;
  let f = null;
  while (o + 8 <= v.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') {
      f = { k: v.getUint16(o + 8, true), ch: v.getUint16(o + 10, true), sr: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
      if (f.k === 0xfffe) f.k = v.getUint16(o + 32, true);
    } else if (id === 'data' && f) {
      const by = f.bits / 8;
      const n = Math.floor(Math.min(size, v.byteLength - o - 8) / (by * f.ch));
      const l = new Float32Array(n);
      const r = f.ch > 1 ? new Float32Array(n) : l;
      const at = (p) => (f.k === 3 ? v.getFloat32(p, true) : f.bits === 16 ? v.getInt16(p, true) / 32768 : f.bits === 24 ? (v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608 : f.bits === 32 ? v.getInt32(p, true) / 2147483648 : (v.getUint8(p) - 128) / 128);
      for (let i = 0; i < n; i++) {
        const p = o + 8 + i * by * f.ch;
        l[i] = at(p);
        if (f.ch > 1) r[i] = at(p + by);
      }
      return { l, r, sr: f.sr, n };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('This WAV file has no audio in it.');
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(b, c = 0xffffffff) {
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** Uncompressed ZIP from [{name, data: Uint8Array}]. */
export function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const dir = [];
  let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);
    h.setUint32(10, 0x5c210000, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, f.data.length, true);
    h.setUint32(22, f.data.length, true);
    h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const d = new DataView(new ArrayBuffer(46));
    d.setUint32(0, 0x02014b50, true);
    d.setUint16(4, 20, true);
    d.setUint16(6, 20, true);
    d.setUint16(8, 0x0800, true);
    d.setUint32(12, 0x5c210000, true);
    d.setUint32(16, crc, true);
    d.setUint32(20, f.data.length, true);
    d.setUint32(24, f.data.length, true);
    d.setUint16(28, name.length, true);
    d.setUint32(42, at, true);
    dir.push(new Uint8Array(d.buffer), name);
    at += 30 + name.length + f.data.length;
  }
  const size = dir.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, at, true);
  const all = [...parts, ...dir, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of all) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}

const vlq = (n) => {
  const b = [n & 127];
  while ((n >>= 7)) b.unshift((n & 127) | 128);
  return b;
};
/** Standard MIDI file from tracks [{name, drums, notes: [[beat, length, pitch, velocity]...]}]. */
export function midi({ tempo, sig, tracks }) {
  const PPQ = 480;
  const text = (t, s) => [0xff, t, ...vlq(new TextEncoder().encode(s).length), ...new TextEncoder().encode(s)];
  const chunk = (id, data) => [...id].map((c) => c.charCodeAt(0)).concat([(data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255], data);
  const us = Math.round(60000000 / tempo);
  const head = [0, ...[0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255], 0, 0xff, 0x58, 4, sig[0], Math.log2(sig[1]), 24, 8, 0, 0xff, 0x2f, 0];
  const out = [...chunk('MThd', [0, 1, 0, tracks.length + 1, PPQ >> 8, PPQ & 255]), ...chunk('MTrk', head)];
  let ch = 0;
  for (const t of tracks) {
    const c = t.drums ? 9 : ch++ % 9;
    const ev = [];
    for (const [s, d, p, v] of t.notes) {
      ev.push([Math.round(s * PPQ), 1, 0x90 | c, p, Math.round(v)], [Math.max(Math.round(s * PPQ) + 1, Math.round((s + d) * PPQ)), 0, 0x80 | c, p, 0]);
    }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const data = [0, ...text(3, t.name)];
    let at = 0;
    for (const [tick, , ...msg] of ev) {
      data.push(...vlq(tick - at), ...msg);
      at = tick;
    }
    data.push(0, 0xff, 0x2f, 0);
    out.push(...chunk('MTrk', data));
  }
  return new Uint8Array(out);
}

/** Read notes, tempo and names out of a MIDI file. */
export function readMidi(b) {
  let o = 0;
  const u32 = () => ((b[o++] << 24) | (b[o++] << 16) | (b[o++] << 8) | b[o++]) >>> 0;
  const u16 = () => (b[o++] << 8) | b[o++];
  const vl = () => {
    let n = 0;
    for (;;) {
      const x = b[o++];
      n = (n << 7) | (x & 127);
      if (!(x & 128)) return n;
    }
  };
  if (String.fromCharCode(...b.slice(0, 4)) !== 'MThd') throw new Error('Not a MIDI file.');
  o = 4;
  const hl = u32();
  u16();
  const nt = u16();
  const ppq = u16();
  o = 8 + hl;
  const res = { tempo: 0, sig: null, tracks: [] };
  for (let t = 0; t < nt && o < b.length; t++) {
    const id = String.fromCharCode(...b.slice(o, o + 4));
    o += 4;
    const len = u32();
    const end = o + len;
    if (id !== 'MTrk') {
      o = end;
      continue;
    }
    let tick = 0;
    let st = 0;
    const by = new Map();
    let name = '';
    const open = new Map();
    while (o < end) {
      tick += vl();
      let x = b[o];
      if (x & 128) {
        st = x;
        o++;
      } else x = st;
      if (x === 0xff) {
        const ty = b[o++];
        const n = vl();
        if (ty === 0x51 && !res.tempo) res.tempo = 60000000 / ((b[o] << 16) | (b[o + 1] << 8) | b[o + 2]);
        if (ty === 0x58 && !res.sig) res.sig = [b[o], 1 << b[o + 1]];
        if (ty === 3) name = new TextDecoder().decode(b.slice(o, o + n));
        o += n;
      } else if (x === 0xf0 || x === 0xf7) o += vl();
      else {
        const k = x & 0xf0;
        const c = x & 15;
        const p = b[o++];
        const v = k === 0xc0 || k === 0xd0 ? 0 : b[o++];
        if (k === 0x90 && v > 0) open.set(c * 128 + p, [tick, v]);
        else if (k === 0x80 || (k === 0x90 && v === 0)) {
          const q = open.get(c * 128 + p);
          if (q) {
            open.delete(c * 128 + p);
            if (!by.has(c)) by.set(c, []);
            by.get(c).push({ s: q[0] / ppq, d: (tick - q[0]) / ppq, p, v: q[1] });
          }
        }
      }
    }
    o = end;
    for (const [c, notes] of by) res.tracks.push({ name: name || `Channel ${c + 1}`, drums: c === 9, notes });
  }
  return res;
}
