// A picture of a sound: waveform on top, spectrogram below. Lets Claude see what it made.
import { deflateSync } from 'node:zlib';
import { crc32 } from '../src/core/files.js';
import { FFT } from '../src/engine/dsp.js';

const W = 960;
const WH = 110;
const SH = 300;
const GAP = 6;

export function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 7 })), chunk('IEND', Buffer.alloc(0))]);
}

const RAMP = [[15, 14, 13], [52, 38, 46], [116, 58, 60], [190, 96, 62], [232, 158, 86], [248, 228, 190]];
const heat = (t) => {
  const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1);
  const i = x | 0;
  const f = x - i;
  return RAMP[i].map((c, k) => c + (RAMP[i + 1][k] - c) * f);
};

/** marks: seconds where a vertical line goes (bars). */
export function picture({ l, r, sr }, marks = []) {
  const H = WH + GAP + SH;
  const px = new Uint8Array(W * H * 3).fill(15);
  const put = (x, y, c) => {
    const o = (y * W + x) * 3;
    px[o] = c[0];
    px[o + 1] = c[1];
    px[o + 2] = c[2];
  };
  const n = l.length;
  for (let x = 0; x < W; x++) {
    const a = Math.floor((x / W) * n);
    const b = Math.max(a + 1, Math.floor(((x + 1) / W) * n));
    let lo = 0;
    let hi = 0;
    for (let i = a; i < b && i < n; i++) {
      const v = (l[i] + r[i]) / 2;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const m = WH / 2;
    for (let y = Math.max(0, Math.round(m - hi * m)); y <= Math.min(WH - 1, Math.round(m - lo * m)); y++) put(x, y, [219, 168, 90]);
  }
  const fft = new FFT(4096);
  const P = new Float32Array(2048);
  const short = new FFT(1024);
  const Q = new Float32Array(512);
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) m[i] = (l[i] + r[i]) / 2;
  for (let x = 0; x < W; x++) {
    const c = Math.floor(((x + 0.5) / W) * n);
    fft.power(m, c - 2048, P);
    short.power(m, c - 512, Q);
    for (let y = 0; y < SH; y++) {
      const f = 30 * Math.pow(16000 / 30, 1 - y / (SH - 1));
      // a long window for low notes glides into a short one for crisp highs
      const k = Math.min(1, Math.max(0, Math.log2(f / 700) / 1.6));
      const a = 10 * Math.log10(P[Math.min(2047, Math.round((f * 4096) / sr))] + 1e-12) + 3;
      const b = 10 * Math.log10(Q[Math.min(511, Math.round((f * 1024) / sr))] + 1e-12);
      const db = a + (b - a) * k + Math.log2(f / 100) * 2.5;
      put(x, WH + GAP + y, heat((db + 88) / 78));
    }
  }
  for (const t of marks) {
    const x = Math.round(((t * sr) / n) * W);
    if (x > 0 && x < W) for (let y = 0; y < H; y += 2) put(x, y, [120, 112, 100]);
  }
  // frequency guides at 100 Hz, 1 kHz, 10 kHz
  for (const f of [100, 1000, 10000]) {
    const y = WH + GAP + Math.round((1 - Math.log(f / 30) / Math.log(16000 / 30)) * (SH - 1));
    for (let x = 0; x < W; x += 6) put(x, y, [150, 142, 128]);
  }
  return png(W, H, px);
}
