// Demo projects, written entirely with the same commands Claude uses. All original.
import { runSync } from '../core/commands.js';
import { newProject } from '../core/project.js';

export const DEMOS = {
  'night-bus': {
    name: 'Night Bus', desc: 'Lo-fi hip-hop, 78 BPM', steps: [
      ['new_project', { name: 'Night Bus', tempo: 78, key: 'F major' }],
      ['set_project', { markers: [{ bar: 1, name: 'Rain' }, { bar: 5, name: 'Head nod' }, { bar: 13, name: 'Window' }, { bar: 21, name: 'Last stop' }] }],
      ['add_track', { name: 'Drums', sound: 'dusty', volume: -1, sends: { reverb: -22 }, params: { room: 0.12 }, pads: { snare: { tune: -1 }, hat: { level: -1.5 } } }],
      ['add_track', { name: 'Upright', sound: 'upright-walk', volume: -1 }],
      ['add_track', { name: 'Keys', sound: 'dusty-keys', volume: 0 }],
      ['add_track', { name: 'Vibes', sound: 'smoky-vibes', volume: -4, pan: 0.25 }],
      ['add_track', { name: 'Kalimba', sound: 'thumb-kalimba', volume: -5, pan: -0.3 }],
      ['add_track', { name: 'Tape pad', sound: 'tape-pad', volume: -6 }],
      ['place_sfx', { sound: 'steady-rain', at_bars: [1, 4, 7, 10, 13, 16, 19, 22], volume: -9 }],
      ['write_chords', { track: 'Keys', bar: 1, chords: 'Bbmaj9 | Am7 D7b9 | Gm9 | C13', rhythm: 'x.....x.....o...', strum: 26, velocity: 80, repeat: 6, swing: 0.58, humanize: 0.5, low: 'D3', high: 'D5', name: 'Rain chords' }],
      ['write_drums', { track: 'Drums', bar: 5, pattern: { kick: 'x......x..x.....x.....x...x....x', snare: '....X.......X..g....X..g....X...', hat: 'x.o.x.o.x.o.x.oox.o.x.o.x.o.x.o.', rim: '..........g...............g.....' }, until_bar: 13, swing: 0.61, humanize: 0.4, name: 'Head nod' }],
      ['write_drums', { track: 'Drums', bar: 13, pattern: { kick: 'x......x..x.....x..x......x.....', snare: '....X.......X..g....X.......X.go', hat: 'x.o.x.o.x.o.x.oox.o.xgo.x.o.x...', open: '..............................x.', rim: '..........g...........g...g.....' }, until_bar: 21, swing: 0.61, humanize: 0.4, name: 'Window' }],
      ['write_drums', { track: 'Drums', bar: 21, pattern: { kick: 'x.........x.....x...............', rim: '....x.......x.......x.......x...', shaker: 'o.g.x.g.o.g.x.g.' }, until_bar: 25, swing: 0.6, humanize: 0.45, name: 'Last stop' }],
      ['write_notes', { track: 'Upright', bar: 5, notes: [[0, 'Bb1', 1.4, 104], [1.75, 'F2', 0.2, 70], [2, 'Bb1', 0.9, 92], [3.25, 'C2', 0.6, 84], [4, 'A1', 1.2, 100], [5.5, 'E2', 0.4, 80], [6, 'D2', 1.2, 98], [7.5, 'F#2', 0.4, 82], [8, 'G1', 1.5, 104], [9.75, 'D2', 0.2, 72], [10, 'G2', 0.9, 90], [11.25, 'F2', 0.6, 84], [12, 'C2', 1.4, 100], [13.75, 'G1', 0.2, 74], [14, 'C2', 0.7, 92], [15, 'E2', 0.45, 86], [15.5, 'A1', 0.45, 84]], bars: 4, repeat: 5, swing: 0.58, humanize: 0.35, name: 'Walk' }],
      ['write_notes', { track: 'Vibes', bar: 9, notes: [[1, 'D5', 0.5, 84], [1.5, 'F5', 0.5, 78], [2, 'A5', 1.5, 92], [5, 'G5', 0.5, 80], [5.5, 'E5', 0.5, 74], [6, 'F#5', 1.4, 86], [9, 'Bb5', 0.5, 86], [9.5, 'A5', 0.5, 78], [10, 'F5', 1, 82], [11, 'D5', 1, 76], [13, 'E5', 0.5, 80], [13.5, 'G5', 0.5, 80], [14, 'A5', 1.6, 88]], bars: 4, repeat: 1, swing: 0.6, humanize: 0.5, name: 'Glance' }],
      ['write_notes', { track: 'Kalimba', bar: 13, notes: [[0, 'F5', 0.5, 92], [0.5, 'A5', 0.5, 84], [1, 'C6', 0.75, 96], [2.5, 'A5', 0.5, 80], [3, 'F5', 1, 84], [4, 'E5', 0.5, 90], [4.5, 'G5', 0.5, 82], [5, 'C6', 0.75, 94], [6, 'A5', 0.5, 82], [6.5, 'F#5', 1, 86], [8, 'D5', 0.5, 92], [8.5, 'F5', 0.5, 82], [9, 'Bb5', 0.75, 96], [10.5, 'A5', 0.5, 80], [11, 'G5', 1, 84], [12, 'E5', 0.5, 90], [12.5, 'G5', 0.5, 82], [13, 'D6', 1, 98], [14.5, 'C6', 0.5, 84], [15, 'A5', 0.8, 78]], bars: 4, repeat: 2, swing: 0.58, humanize: 0.45, name: 'Streetlights' }],
      ['copy_region', { region: '$Glance', to_bars: [17], track: 'Vibes' }],
      ['write_chords', { track: 'Tape pad', bar: 13, chords: 'Bbmaj7 | Am7 | Gm7 | C9sus4', style: 'spread', low: 'F3', high: 'A5', velocity: 70, repeat: 3, name: 'Fog' }],
      ['automate', { track: 'Tape pad', target: 'cut', points: [[13, 500], [21, 1500], [25, 380]] }],
      ['set_effects', { track: 'master', effects: [{ type: 'eq', params: { hsF: 7000, hsG: -1.5, lsF: 80, lsG: 1 } }, { type: 'comp', params: { thr: -16, ratio: 2, att: 30, rel: 200, style: 'glue', gain: 2 } }, { type: 'limiter', params: { gain: 4, ceil: -1 } }] }],
      ['set_project', { loop_bars: [5, 13] }],
    ],
  },
  'slow-kiln': {
    name: 'Slow Kiln', desc: 'Deep house, 121 BPM', steps: [
      ['new_project', { name: 'Slow Kiln', tempo: 121, key: 'G minor' }],
      ['set_project', { markers: [{ bar: 1, name: 'Heat' }, { bar: 9, name: 'Groove' }, { bar: 17, name: 'Break' }, { bar: 21, name: 'Glow' }] }],
      ['add_track', { name: 'Drums', sound: 'velvet', volume: 0, sends: { reverb: -24 }, pads: { kick: { level: 1, drive: 0.15 }, clap: { level: 1 } } }],
      ['add_track', { name: 'Hands', sound: 'street', volume: -5, sends: { reverb: -18 } }],
      ['add_track', { name: 'Bass', sound: 'rubber-bass', volume: 0 }],
      ['add_track', { name: 'Stab', sound: 'deep-stab', volume: -1, sends: { echo: -13 } }],
      ['add_track', { name: 'Glass', sound: 'glass-pluck', volume: -6, pan: 0.2, sends: { echo: -14 } }],
      ['add_track', { name: 'Vox', sound: 'chop-vox', volume: -4, pan: -0.15 }],
      ['add_track', { name: 'Pad', sound: 'chorus-poly', volume: -3, effects: [{ type: 'pump', params: { depth: 0.75, len: 0.65 } }] }],
      ['write_drums', { track: 'Drums', bar: 1, pattern: { kick: 'x...x...x...x...', hat: '..o...o...o...o.' }, until_bar: 9, swing: 0.56, humanize: 0.2, name: 'Heat' }],
      ['write_drums', { track: 'Drums', bar: 9, pattern: { kick: 'x...x...x...x...x...x...x...x...', clap: '....x.......x.......x.......x..g', open: '..x...x...x...x...x...x...x...x.', hat: 'g.o.g.o.g.o.g.o.g.o.g.o.g.o.g.oo', shaker: 'o.gxo.gxo.gxo.gx' }, until_bar: 17, swing: 0.56, humanize: 0.25, name: 'Groove' }],
      ['write_drums', { track: 'Drums', bar: 17, pattern: { clap: '....x.......x...', shaker: 'o.gxo.gxo.gxo.gx' }, until_bar: 21, swing: 0.56, humanize: 0.25, name: 'Break' }],
      ['copy_region', { region: '$Groove', to_bars: [21], track: 'Drums' }],
      ['write_drums', { track: 'Hands', bar: 5, pattern: { conga: '......x..x.x..........x..x.x..o.', lowtom: '...x......x.......x.......x.....', rim: 'x..x..x...x.x...x..x..x...x..x..', ride: '........o...............o.......' }, until_bar: 29, swing: 0.56, humanize: 0.4, name: 'Hands' }],
      ['write_notes', { track: 'Bass', bar: 9, notes: '.:.5 G1:.4 .:.35 G1:.2 .:.05 Bb1:.4 .:.6 G1:.4 .:.1 F1:.4 .:.1 F1:.4 .:.1 | .:.5 Eb1:.4 .:.35 Eb1:.2 .:.05 Eb2:.4 .:.6 F1:.4 .:.1 D2:.4 .:.1 F1:.4 .:.1', bars: 2, until_bar: 17, swing: 0.55, name: 'Offbeat' }],
      ['copy_region', { region: '$Offbeat', to_bars: [21], track: 'Bass' }],
      ['write_notes', { track: 'Stab', bar: 1, notes: [[0, 'G4', 0.3, 104], [0.75, 'G4', 0.25, 78], [2.5, 'G4', 0.35, 96], [3.25, 'F4', 0.3, 88], [4, 'Eb4', 0.3, 104], [4.75, 'Eb4', 0.25, 78], [6.5, 'F4', 0.35, 96], [7.25, 'D4', 0.3, 88]], bars: 2, until_bar: 29, swing: 0.56, humanize: 0.2, name: 'Stabs' }],
      ['write_chords', { track: 'Glass', bar: 13, chords: 'Gm9 | Ebmaj7', arp: 'updown', rate: '1/16D', octaves: 2, gate: 0.6, low: 'G4', high: 'F5', velocity: 78, until_bar: 29, name: 'Sparks' }],
      ['write_notes', { track: 'Vox', bar: 21, notes: [[0.5, 'D5', 0.3, 100], [1, 'D5', 0.2, 80], [1.5, 'F5', 0.75, 104], [3, 'D5', 0.3, 84], [4.5, 'C5', 0.3, 98], [5, 'Bb4', 0.5, 90], [6.25, 'C5', 0.25, 84], [6.5, 'D5', 1.2, 102]], bars: 2, until_bar: 29, swing: 0.56, name: 'Chops' }],
      ['write_chords', { track: 'Pad', bar: 9, chords: 'Gm9 | Ebmaj9 F6', style: 'open', velocity: 74, until_bar: 29, name: 'Glow' }],
      ['automate', { track: 'Stab', target: 'cut', points: [[1, 170], [9, 520, 0.3], [17, 480], [21, 1700, 0.4], [29, 700]] }],
      ['automate', { track: 'Pad', target: 'cut', points: [[9, 500], [17, 900], [21, 3200, 0.5], [29, 1200]] }],
      ['place_sfx', { sound: 'riser-4s', at_bars: [21], end_there: true, volume: -7 }],
      ['place_sfx', { sound: 'deep-boom', at_bars: [9, 21], volume: -6 }],
      ['set_effects', { track: 'Bass', add: true, effects: [{ type: 'comp', params: { side: 'Drums', thr: -26, ratio: 4, att: 2, rel: 110, schp: 20 } }] }],
      ['set_effects', { track: 'master', effects: [{ type: 'comp', params: { thr: -14, ratio: 2, att: 30, rel: 150, style: 'glue', gain: 1.5 } }, { type: 'limiter', params: { gain: 4.5, ceil: -1 } }] }],
      ['set_project', { loop_bars: [21, 29] }],
    ],
  },
  'cold-storage': {
    name: 'Cold Storage', desc: 'Dark trap, 142 BPM', steps: [
      ['new_project', { name: 'Cold Storage', tempo: 142, key: 'C# minor' }],
      ['set_project', { markers: [{ bar: 1, name: 'Frost' }, { bar: 9, name: 'Drop' }, { bar: 25, name: 'Thaw' }] }],
      ['add_track', { name: 'Drums', sound: 'trap', volume: 0, sends: { reverb: -26 } }],
      ['add_track', { name: '808', sound: 'long-sub', volume: 0 }],
      ['add_track', { name: 'Bells', sound: 'ice-bell', volume: -1 }],
      ['add_track', { name: 'Choir', sound: 'ah-choir', volume: -3 }],
      ['add_track', { name: 'Pluck', sound: 'temple-koto', volume: -5, pan: 0.3, sends: { echo: -16 } }],
      ['write_notes', { track: 'Bells', bar: 1, notes: [[0, 'G#5', 0.5, 98], [0.5, 'E5', 0.5, 84], [1, 'C#5', 1, 92], [2.5, 'D#5', 0.5, 84], [3, 'E5', 0.75, 92], [4, 'G#5', 0.5, 98], [4.5, 'E5', 0.5, 84], [5, 'A5', 1.5, 100], [7, 'G#5', 0.75, 88], [8, 'F#5', 0.5, 96], [8.5, 'E5', 0.5, 82], [9, 'C#5', 1, 90], [10.5, 'B4', 0.5, 82], [11, 'C#5', 0.75, 90], [12, 'D#5', 1, 94], [13, 'B#4', 1.5, 96], [15, 'G#4', 0.9, 84]], bars: 4, until_bar: 29, humanize: 0.15, name: 'Icicles' }],
      ['write_chords', { track: 'Choir', bar: 5, chords: 'C#m | A | F#m | G#', style: 'open', low: 'C#3', high: 'G#4', velocity: 80, until_bar: 29, name: 'Breath' }],
      ['write_drums', { track: 'Drums', bar: 9, pattern: { kick: 'x.........x...x.......x.....x...x......x..x...........x..x......', snare: '........X...............X...............X...............X.......', clap: '........x...............x...............x...............x.....g.', hat: 'x.x.x.x.x.x.t.x.x.x.x.x.x.d.q.x.x.x.x.d.x.x.x.x.x.x.t.x.x.d.q.q.', open: '..............x.................................x...............', perc: '......................x.....................x...................' }, until_bar: 25, humanize: 0.12, name: 'Steel' }],
      ['write_notes', { track: '808', bar: 9, notes: [[0, 'C#2', 2.4, 112], [2.5, 'C#2', 0.9, 98], [3.5, 'E2', 0.4, 100], [5.5, 'C#2', 1.4, 104], [7, 'G#1', 0.9, 96], [8, 'A1', 1.7, 112], [9.75, 'A1', 0.7, 96], [10.5, 'A2', 0.45, 104], [11, 'A1', 2.2, 100], [13.5, 'G#1', 1.4, 104], [14.25, 'G#2', 0.6, 96], [15, 'B1', 0.9, 100]], bars: 4, until_bar: 25, name: 'Slides' }],
      ['write_notes', { track: 'Pluck', bar: 17, notes: [[1.5, 'C#6', 0.25, 90], [1.75, 'B5', 0.25, 76], [2, 'G#5', 0.5, 84], [5.5, 'C#6', 0.25, 90], [5.75, 'E6', 0.25, 84], [6, 'C#6', 0.5, 88], [9.5, 'B5', 0.25, 88], [9.75, 'A5', 0.25, 76], [10, 'F#5', 0.5, 82], [13.5, 'G#5', 0.25, 90], [13.75, 'A5', 0.25, 78], [14, 'G#5', 0.75, 86]], bars: 4, until_bar: 25, humanize: 0.2, name: 'Answers' }],
      ['place_sfx', { sound: 'reverse-swell', at_bars: [9, 17], end_there: true, volume: -8 }],
      ['place_sfx', { sound: 'trailer-hit', at_bars: [9], volume: -9 }],
      ['place_sfx', { sound: 'open-wind', at_bars: [1, 5, 25], volume: -8 }],
      ['set_effects', { track: 'master', effects: [{ type: 'sat', params: { type: 'tape', drive: 4 } }, { type: 'limiter', params: { gain: 4, ceil: -1 } }] }],
      ['set_project', { loop_bars: [9, 17] }],
    ],
  },
  'pocket-quest': {
    name: 'Pocket Quest', desc: 'Sixteen game sounds, one per bar', steps: [
      ['new_project', { name: 'Pocket Quest SFX', tempo: 60, key: 'C major', time_signature: '2/4' }],
      ...[['coin-grab', 'Pickup'], ['gem-sparkle', 'Rare pickup'], ['hop', 'Jump'], ['double-hop', 'Double jump'], ['land-soft', 'Land'], ['air-dash', 'Dash'], ['took-damage', 'Hurt'], ['health-up', 'Heal'], ['sword-swing', 'Swing'], ['sword-clash', 'Parry'], ['pixel-blast', 'Enemy down'], ['chest-open', 'Chest'], ['checkpoint', 'Checkpoint'], ['level-up', 'Level up'], ['teleport', 'Warp'], ['game-over', 'Game over']]
        .map(([base, name], i) => ['design_sfx', { name, base, bar: i + 1 }]),
      ['set_project', { markers: [{ bar: 1, name: 'Collect' }, { bar: 3, name: 'Move' }, { bar: 7, name: 'Fight' }, { bar: 12, name: 'World' }], loop_bars: [] }],
    ],
  },
};

/** Build a demo by running its commands. "$Name" refers to the region written under that name. */
export function buildDemo(id) {
  let p = newProject();
  for (const [cmd, args] of DEMOS[id].steps) {
    const a = { ...args };
    if (typeof a.region === 'string' && a.region[0] === '$') {
      a.region = p.tracks.flatMap((t) => t.regions).find((r) => r.name === a.region.slice(1))?.id;
    }
    const r = runSync(p, cmd, a);
    if (r.warn.length) throw new Error(`${id} / ${cmd}: ${r.warn.join('; ')}`);
    p = r.project;
  }
  return p;
}
