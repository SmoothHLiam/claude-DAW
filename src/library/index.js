// One place to look sounds up: kits, patches, effects and loops.
import { KITS } from './kits.js';
import { PATCHES, PATCH_CATS } from './patches.js';
import { SFX, SFX_CATS } from './sfx.js';
import { LOOPS } from './loops.js';
import { TRIMS } from './trims.js';
import { INSTRUMENTS } from '../core/devices.js';
import { ROLE_COLOR } from '../core/palette.js';

export const KIT_SOUNDS = Object.fromEntries(
  Object.entries(KITS).map(([id, k]) => [id, { id, kind: 'kit', name: k.name, cat: 'Drums', role: 'drums', icon: 'drums', desc: k.desc, tags: k.tags, inst: { type: 'drums', kit: id, params: {} }, fx: [], sends: {}, lo: 36, hi: 70 }]),
);
export const SOUNDS = { ...KIT_SOUNDS, ...PATCHES, ...SFX };
export { KITS, PATCHES, PATCH_CATS, SFX, SFX_CATS, LOOPS, TRIMS };

// Words people use for things that go by another name here
const ALIAS = {
  808: 'long-sub', '808 bass': 'long-sub', sub: 'long-sub', '909': 'warehouse', rhodes: 'velvet-tines', wurli: 'reed-club', wurlitzer: 'reed-club', dx7: 'glass-keys', piano: 'recital-grand',
  'electric piano': 'velvet-tines', 'e-piano': 'velvet-tines', epiano: 'velvet-tines', organ: 'sunday-drawbars', hammond: 'sunday-drawbars', strings: 'night-strings', choir: 'ah-choir', guitar: 'clean-electric',
  'acoustic guitar': 'steel-strum', bass: 'round-bass', 'synth bass': 'three-osc', reese: 'cellar-reese', pad: 'tape-pad', lead: 'silk-saw', supersaw: 'hyper-stack', pluck: 'soft-pluck', bell: 'ice-bell', bells: 'ice-bell',
  marimba: 'warm-marimba', vibraphone: 'smoky-vibes', vibes: 'smoky-vibes', kalimba: 'thumb-kalimba', glockenspiel: 'pocket-glock', flute: 'breath-pipe', brass: 'poly-brass', horns: 'soft-horns', harp: 'open-harp', koto: 'temple-koto',
  acid: 'acid-line', 303: 'acid-line', chiptune: 'pocket-chip', drums: 'studio', 'trap drums': 'trap', 'lofi drums': 'dusty', explosion: 'deep-boom', laser: 'laser-zap', coin: 'coin-grab', jump: 'hop', whoosh: 'fast-whoosh', riser: 'riser-4s',
  rain: 'steady-rain', wind: 'open-wind', thunder: 'far-thunder', fire: 'campfire', footstep: 'step-gravel', click: 'button-press', 'vinyl scratch': 'record-scratch',
  gun: 'pistol-shot', gunshot: 'pistol-shot', shot: 'pistol-shot', punch: 'body-punch', hit: 'body-punch', sword: 'sword-swing', magic: 'spell-cast', spell: 'spell-cast', heal: 'heal-glow', monster: 'beast-growl', growl: 'beast-growl',
  ghost: 'ghost-moan', alarm: 'red-alert', siren: 'police-siren', engine: 'engine-idle', car: 'engine-idle', water: 'water-drip', splash: 'big-splash', wave: 'shore-wave', ocean: 'shore-wave', bird: 'small-bird', door: 'door-slam', knock: 'door-knock',
  glass: 'glass-smash', notification: 'new-message', error: 'gentle-error', success: 'success-chime', win: 'level-up', lose: 'game-over', hurt: 'took-damage', pickup: 'coin-grab', portal: 'teleport', boom: 'deep-boom', impact: 'trailer-hit', camera: 'camera-shutter',
};
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Rank library entries for a query. */
export function searchSounds(query, pool = Object.values(SOUNDS)) {
  const q = norm(query);
  if (!q) return pool;
  const words = q.split(' ').map((w) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
  const hit = ALIAS[q] || ALIAS[words.join(' ')];
  return pool
    .map((s) => {
      const name = norm(s.name);
      const all = `${name} ${norm(s.id)} ${norm(s.cat || s.style || '')} ${(s.tags || []).join(' ')} ${norm(s.desc || '')}`;
      let k = 0;
      if (s.id === hit) k += 60;
      if (norm(s.id) === q || name === q) k += 100;
      else if (name.startsWith(q)) k += 40;
      for (const w of words) {
        if (name.split(' ').includes(w)) k += 14;
        else if ((s.tags || []).includes(w) || norm(s.cat || s.style || '') === w) k += 10;
        else if (all.includes(w)) k += 4;
        else k -= 6;
      }
      return [k, s];
    })
    .filter(([k]) => k > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, s]) => s);
}

/** Resolve a sound by id, name or everyday word. */
export function findSound(ref, kinds) {
  const pool = Object.values(SOUNDS).filter((s) => !kinds || kinds.includes(s.kind));
  const q = norm(ref);
  const exact = pool.find((s) => s.id === String(ref).trim()) || pool.find((s) => norm(s.id) === q || norm(s.name) === q);
  if (exact) return exact;
  const al = SOUNDS[ALIAS[q] || ALIAS[q.replace(/([^s])s$/, '$1')]];
  if (al && (!kinds || kinds.includes(al.kind))) return al;
  const best = searchSounds(ref, pool);
  if (best.length) return best[0];
  throw new Error(`No sound called "${ref}". Try list_sounds, or an instrument type: ${Object.keys(INSTRUMENTS).join(', ')}.`);
}

/** Track fields for a library sound (instrument, effects, sends, level match, look). */
export function soundTrack(s) {
  const trim = s.kind === 'patch' ? TRIMS.patches[s.id] : s.kind === 'sfx' ? TRIMS.sfx[s.id] : 0;
  return {
    sound: s.id, inst: { ...s.inst, params: { ...s.inst.params } }, fx: s.fx.map((f) => ({ type: f.type, params: { ...f.params } })),
    sends: Object.entries(s.sends || {}).map(([bus, db]) => ({ bus, db })), trim: trim || 0, color: ROLE_COLOR[s.role] || 'coral', icon: s.icon,
  };
}
