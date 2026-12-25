// Audio files inside a project: 16-bit PCM as base64, so a project stays one portable JSON file.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LUT = new Uint8Array(128);
for (let i = 0; i < 64; i++) LUT[ABC.charCodeAt(i)] = i;

export function toBase64(b) {
  if (typeof Buffer !== 'undefined') return Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64');
  const parts = [];
  for (let i = 0; i < b.length; i += 24573) {
    let s = '';
    const end = Math.min(b.length, i + 24573);
    for (let k = i; k < end; k += 3) {
      const x = b[k];
      const y = k + 1 < end ? b[k + 1] : 0;
      const z = k + 2 < end ? b[k + 2] : 0;
      s += ABC[x >> 2] + ABC[((x & 3) << 4) | (y >> 4)] + (k + 1 < end ? ABC[((y & 15) << 2) | (z >> 6)] : '=') + (k + 2 < end ? ABC[z & 63] : '=');
    }
    parts.push(s);
  }
  return parts.join('');
}
export function fromBase64(s) {
  if (typeof Buffer !== 'undefined') {
    const b = Buffer.from(s, 'base64');
    return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  }
  const n = s.length;
  const pad = s[n - 1] === '=' ? (s[n - 2] === '=' ? 2 : 1) : 0;
  const out = new Uint8Array((n / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < n; i += 4) {
    const v = (LUT[s.charCodeAt(i)] << 18) | (LUT[s.charCodeAt(i + 1)] << 12) | (LUT[s.charCodeAt(i + 2) & 127] << 6) | LUT[s.charCodeAt(i + 3) & 127];
    out[o++] = v >> 16;
    if (o < out.length) out[o++] = v >> 8;
    if (o < out.length) out[o++] = v;
  }
  return out;
}

/** {l, r, sr} -> project asset */
export function encodeAsset(name, { l, r, sr }) {
  const mono = !r || r === l;
  const ch = mono ? 1 : 2;
  const pcm = new Int16Array(l.length * ch);
  for (let i = 0; i < l.length; i++) {
    pcm[i * ch] = Math.max(-1, Math.min(1, l[i])) * 32767;
    if (!mono) pcm[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767;
  }
  return { name, sr, ch, n: l.length, data: toBase64(new Uint8Array(pcm.buffer)) };
}
/** project asset -> {l, r, sr, n} */
export function decodeAsset(a) {
  const pcm = new Int16Array(fromBase64(a.data).buffer);
  const l = new Float32Array(a.n);
  const r = a.ch === 2 ? new Float32Array(a.n) : l;
  for (let i = 0; i < a.n; i++) {
    l[i] = pcm[i * a.ch] / 32768;
    if (a.ch === 2) r[i] = pcm[i * 2 + 1] / 32768;
  }
  return { l, r, sr: a.sr, n: a.n };
}
export const decodeAll = (assets) => Object.fromEntries(Object.entries(assets || {}).filter(([, a]) => a?.data).map(([k, a]) => [k, decodeAsset(a)]));
