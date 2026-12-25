// Ready-made parts. Each one is just saved arguments for write_drums / write_chords / write_notes.
// Melodic loops are written with roman numerals or in C minor / C major and move to the project's key.
// [name, style, [tempo from, to], part, sound]
const L = {
  // ---- drums
  'dusty-head-nod': ['Head Nod', 'Boom bap', [82, 96], { pattern: { kick: 'x......x..x.....x.....x...x.....', snare: '....X.......X..g....X.......X...', hat: 'x.o.x.o.x.o.x.o.x.o.x.oox.o.x.o.' }, swing: 0.6, humanize: 0.35 }, 'dusty'],
  'late-shuffle': ['Late Shuffle', 'Lo-fi', [68, 86], { pattern: { kick: 'x.....x...x.....x..x......x.....', snare: '....x.......x.......x.......x..g', rim: '..........g...............g.....', hat: 'x.o.x.o.x.o.x.o.x.o.x.o.x.oo..o.', open: '............................x...' }, swing: 0.62, humanize: 0.5 }, 'dusty'],
  'brushed-lofi': ['Brushed', 'Lo-fi', [66, 84], { pattern: { kick: 'x.........x.....x.......x.x.....', snare: '....o..g....o.......o..g....o.g.', shaker: 'o.g.x.g.o.g.x.g.' }, swing: 0.58, humanize: 0.5 }, 'velvet'],
  'steel-trap': ['Steel Trap', 'Trap', [130, 150], { pattern: { kick: 'x.........x...x.......x.........', snare: '........X...............X.......', clap: '........x...............x.......', hat: 'x.x.x.x.x.x.t.x.x.x.x.x.x.d.q.x.', open: '..............x.................' }, humanize: 0.12 }, 'trap'],
  'half-time-ice': ['Half-time Ice', 'Trap', [136, 156], { pattern: { kick: 'x.....x.........x.........x..x..', clap: '........X...............X.......', hat: 'x.x.x.d.x.x.x.x.x.t.x.x.x.x.d.d.', perc: '...........x..........x.........' }, humanize: 0.12 }, 'subboom'],
  'sliding-drill': ['Sliding Drill', 'Drill', [138, 146], { pattern: { kick: 'x.....x...x.......x..x..........', snare: '......X.......X.......X....X....', hat: 'x..x..x.x..x..t.x..x..x.x..d..x.', rim: '...........g..............g.....' }, humanize: 0.15 }, 'trap'],
  'four-floor': ['Four Floor', 'House', [118, 128], { pattern: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'g.o.g.o.g.o.g.o.', open: '..x...x...x...x.', shaker: 'gogxgogxgogxgogx' }, swing: 0.54, humanize: 0.2 }, 'warehouse'],
  'deep-floor': ['Deep Floor', 'Deep house', [116, 124], { pattern: { kick: 'x...x...x...x...x...x...x...x...', clap: '....x.......x.......x.......x..g', open: '..x...x...x...x...x...x...x...x.', shaker: 'o.gxo.gxo.gxo.gx', conga: '......x..x.x..........x..x.x..o.', rim: '...x......x........x......x.x...' }, swing: 0.57, humanize: 0.3 }, 'velvet'],
  'garage-skip': ['Garage Skip', 'UK garage', [128, 134], { pattern: { kick: 'x.........x.....x......x..x.....', snare: '....x.......x.......x.......x...', hat: '..xo..xo..xo..xo..xo..xx..xo.oxo', rim: '.......x.....x.........x.....x..', open: '..............x...............x.' }, swing: 0.64, humanize: 0.25 }, 'warehouse'],
  'concrete-floor': ['Concrete Floor', 'Techno', [130, 142], { pattern: { kick: 'X...X...X...X...', open: '..x...x...x...x.', hat: 'gogogogogogogogo', perc: '...x..x....x....', clap: '............x...' }, humanize: 0.08 }, 'concrete'],
  'minimal-tick': ['Minimal Tick', 'Minimal', [124, 130], { pattern: { kick: 'x...x...x...x...x...x...x...x..o', rim: '..x..x....x..x....x..x....x.x...', hat: '..o...o...o...o...o...o...o.g.o.', perc: '.......x...............x..x.....' }, swing: 0.53, humanize: 0.12 }, 'tin'],
  'two-step-rush': ['Two-step Rush', 'Drum & bass', [170, 176], { pattern: { kick: 'x.........x.....x.........x..x..', snare: '....X.......X.......X.......X...', hat: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.xo', ride: 'x...x...x...x...', rim: '.......g.g.....g.......g.g.g...g' }, humanize: 0.2 }, 'breakneck'],
  'chopped-break': ['Chopped Break', 'Jungle', [160, 174], { pattern: { kick: 'x.x.......xx....x.x.......x.....', snare: '....X..g.g..X..g....X..g.gg.X.Xo', hat: 'x.x.x.x.x.x.x.x.x.x.x.xox.x.x...', open: '..............................x.' }, swing: 0.53, humanize: 0.3 }, 'breakneck'],
  'neon-backbeat': ['Neon Backbeat', 'Synthwave', [84, 112], { pattern: { kick: 'x...x...x...x...x...x...x...x.x.', snare: '....X.......X.......X.......X...', hat: 'x.x.x.x.x.x.x.x.', hitom: '..............................x.', midtom: '...............................x' } }, 'nightdrive'],
  'live-pocket': ['Live Pocket', 'Funk', [92, 112], { pattern: { kick: 'x.....x..xx.....x.x...x...x.....', snare: '....X..g.g..X..g....X..g.g..X.g.', hat: 'xoxoxoxoxoxoxoxoxoxoxoxoxoxox...', open: '..............................x.' }, swing: 0.54, humanize: 0.35 }, 'studio'],
  'straight-eights': ['Straight Eights', 'Rock', [100, 140], { pattern: { kick: 'x.......x.x.....x.....x.x.x.....', snare: '....X.......X.......X.......X...', hat: 'X.o.X.o.X.o.X.o.', crash: 'x...............................' }, humanize: 0.3 }, 'studio'],
  'slow-soul': ['Slow Soul', 'Soul', [62, 80], { pattern: { kick: 'x......x..x.....x.....xx..x.....', snare: '....X.......X..g....X.......X...', hat: 'x.x.x.xgx.x.x.x.x.x.x.xgx.x.x.x.', ride: '................................' }, swing: 0.6, humanize: 0.4 }, 'studio'],
  'pressure-drop': ['Pressure Drop', 'Reggae', [68, 84], { pattern: { kick: '........x...............x.......', rim: '........x..o............x..o..g.', hat: 'x.o.x.oox.o.x.o.x.o.x.oox.o.x.oo' }, swing: 0.6, humanize: 0.35 }, 'studio'],
  'log-roller': ['Log Roller', 'Afro house', [110, 122], { pattern: { kick: 'x...x...x...x...', shaker: 'xogoxogoxogoxogo', conga: '..x..x.x..x..x.x', lowtom: '......x.......x.', rim: 'x..x..x...x.x...', clap: '............x...' }, swing: 0.55, humanize: 0.3 }, 'street'],
  'dembow-bounce': ['Dembow Bounce', 'Reggaeton', [88, 100], { pattern: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.', shaker: 'g.g.g.g.g.g.g.g.' }, humanize: 0.15 }, 'subboom'],
  'robot-funk': ['Robot Funk', 'Electro', [108, 130], { pattern: { kick: 'x..x......x.....x..x....x.x.....', snare: '....x.......x.......x.......x...', hat: 'x.xxx.xxx.xxx.xxx.xxx.xxx.xxx.x.', cowbell: '..x..x.x..x..x....x..x.x..x.....', open: '..............x...............x.' } }, 'subboom'],
  'level-one': ['Level One', 'Chiptune', [120, 160], { pattern: { kick: 'x...x...x...x...x...x...x.x.x...', snare: '....x.......x.......x.......x.xx', hat: 'x.xxx.xxx.xxx.xx' } }, 'eightbit'],
  'war-drums': ['War Drums', 'Cinematic', [70, 110], { pattern: { kick: 'X.......X.....x.X.......X...x.x.', lowtom: '..x.x.....x.x.....x.x...x.x.x.x.', midtom: '......x.......x.......x...x...x.', snare: '............................o.xX', crash: 'x...............................' }, humanize: 0.3 }, 'titan'],
  'kitchen-shuffle': ['Kitchen Shuffle', 'Found sound', [76, 104], { pattern: { kick: 'x.....x...x.....x.....x..x......', snare: '....x.......x.......x.......x...', hat: 'x.o.x.oox.o.x.o.', rim: '......x..x............x..x..x...', cowbell: '..............................x.' }, swing: 0.6, humanize: 0.4 }, 'kitchen'],
  // ---- chords
  'sunday-turn': ['Sunday Turn', 'Neo soul', [66, 96], { chords: 'iv9 | v7 | i9 | i9', key: 'C minor', rhythm: 'x.....x...x.....', strum: 18, humanize: 0.4 }, 'velvet-tines'],
  'rain-window': ['Rain Window', 'Lo-fi', [64, 90], { chords: 'IVmaj9 | iii7 | ii9 | Imaj9', key: 'C major', rhythm: 'x.......x.o.....', strum: 24, humanize: 0.5, swing: 0.58 }, 'dusty-keys'],
  'cold-front': ['Cold Front', 'Trap', [120, 160], { chords: 'i | VI | iv | V', key: 'C minor', style: 'open' }, 'polar-pad'],
  'floor-filler': ['Floor Filler', 'House', [116, 130], { chords: 'i7 | i7 | VImaj7 | VII', key: 'C minor', rhythm: 'x..x..x...x..x..', gate: 0.55, humanize: 0.1 }, 'warehouse-piano'],
  'one-finger-stab': ['One-finger Stab', 'Deep house', [116, 126], { notes: '[C4]:.35 .:.4 C4:.25 .:.5 C4:.35 .:.65 Eb4:.35 .:.4 C4:.25 .:.5', key: 'C minor' }, 'deep-stab'],
  'chrome-sunset': ['Chrome Sunset', 'Synthwave', [84, 116], { chords: 'i | VI | III | VII', key: 'C minor', style: 'spread' }, 'chorus-poly'],
  'open-road': ['Open Road', 'Pop', [90, 128], { chords: 'I | V | vi | IV', key: 'C major', rhythm: 'x...x.x.x...x.x.', strum: 14, humanize: 0.3 }, 'steel-strum'],
  'smoke-ring': ['Smoke Ring', 'Jazz', [70, 140], { chords: 'ii9 V13 | Imaj9 vi7 | ii9 V7b9 | Imaj9', key: 'C major', style: 'drop2', rhythm: 'x..x......x.....', swing: 0.62, humanize: 0.4 }, 'smoky-vibes'],
  'holding-breath': ['Holding Breath', 'Ambient', [50, 90], { chords: 'Iadd9 | Iadd9 | IVmaj7 | vi7', key: 'C major', style: 'spread' }, 'shimmer-veil'],
  // ---- bass
  'root-and-fifth': ['Root and Fifth', 'Boom bap', [80, 100], { notes: 'C2:.75 .:.75 C2:.5 G1:.5 .:.5 Bb1:.5 .:.5 | Ab1:.75 .:.75 Ab1:.5 G1:.75 .:.25 G1:.5 Bb1:.5', key: 'C minor', humanize: 0.3 }, 'upright-walk'],
  'offbeat-rubber': ['Offbeat Rubber', 'House', [116, 130], { notes: '.:.5 C2:.4 .:.6 C2:.4 .:.6 C2:.25 .:.25 Eb2:.4 .:.1 G1:.4 .:.1', key: 'C minor' }, 'rubber-bass'],
  'slide-808': ['Slide', 'Trap', [130, 156], { notes: 'C2:2.5 .:.5 C2:.8 Eb2:.4 C2:1.8 .:2 | Ab1:2.5 .:.5 Ab1:.8 G1:2.2 .:.5 G2:.5 G1:1', key: 'C minor' }, 'long-sub'],
  'acid-sixteen': ['Acid Sixteen', 'Acid', [120, 138], { notes: 'C2:.25@110 C2:.25@70 C3:.3@120 C2:.25@70 Eb2:.3@100 C2:.25@70 .:.15 Bb1:.25@90 C2:.25@115 C3:.25@80 .:.25 C2:.3@120 G2:.25@90 Eb2:.25@80 C2:.25@70 Bb1:.25@100', key: 'C minor' }, 'acid-line'],
  'pocket-walk': ['Pocket Walk', 'Funk', [92, 114], { notes: 'C2:.4@115 .:.35 C2:.2@70 .:.05 Eb2:.4 .:.1 F2:.4 .:.1 G2:.25@110 .:.25 C3:.2@115 .:.3 Bb2:.4 G2:.4 .:.2', key: 'C minor', humanize: 0.25 }, 'finger-bass'],
  'rolling-reese': ['Rolling Reese', 'Drum & bass', [168, 178], { notes: 'C2:1.4 .:.1 C2:.4 Eb2:1 .:.1 D2:1 | C2:1.4 .:.1 G1:.5 Ab1:1 Bb1:1', key: 'C minor' }, 'cellar-reese'],
  'eighth-drive': ['Eighth Drive', 'Synthwave', [84, 120], { notes: 'C2:.45 C2:.45 .:.05 C2:.45 .:.05 C2:.45 .:.1 C2:.45 .:.05 C2:.45 .:.05 C3:.45 .:.05 C2:.45 .:.1', key: 'C minor' }, 'three-osc'],
  // ---- melody
  'winter-bells': ['Winter Bells', 'Trap', [130, 156], { notes: 'G5:.5 Eb5:.5 C5:1 .:.5 D5:.5 Eb5:1 | G5:.5 Eb5:.5 Ab5:1 .:.5 G5:.5 D5:1', key: 'C minor' }, 'ice-bell'],
  'kalimba-porch': ['Porch', 'Lo-fi', [66, 92], { notes: 'E5:.5 G5:.5 C5:.75 D5:.25 E5:1 .:1 | D5:.5 E5:.5 A4:.75 C5:.25 G4:1 .:1', key: 'C major', humanize: 0.4, swing: 0.58 }, 'thumb-kalimba'],
  'climbing-arp': ['Climbing Arp', 'Trance', [124, 140], { chords: 'i | VI | III | VII', key: 'C minor', arp: 'up', rate: '1/16', octaves: 2, gate: 0.6 }, 'gate-pluck'],
  'glass-steps': ['Glass Steps', 'Melodic house', [118, 126], { chords: 'i9 | VImaj7', key: 'C minor', arp: 'updown', rate: '1/16D', octaves: 2, gate: 0.7 }, 'glass-pluck'],
  'cruiser': ['Cruiser', 'G-funk', [88, 100], { notes: 'G5:.75 F5:.25 Eb5:.5 C5:1 .:.5 Bb4:.5 C5:.5 | Eb5:.75 F5:.25 G5:1.5 Bb5:.5 C6:1', key: 'C minor' }, 'west-whistle'],
  'boss-room': ['Boss Room', 'Chiptune', [130, 160], { notes: 'C5:.25 .:.25 C5:.25 Eb5:.25 .:.25 C5:.25 Gb5:.25 F5:.25 Eb5:.25 .:.25 C5:.25 Bb4:.25 C5:.5 .:.5', key: 'C minor' }, 'pocket-chip'],
};

export const LOOPS = Object.fromEntries(
  Object.entries(L).map(([id, [name, style, tempo, part, sound]]) => [
    id,
    { id, kind: 'loop', name, style, tempo, part, sound, type: part.pattern ? 'drums' : part.arp ? 'arp' : part.chords ? 'chords' : /bass|sub|walk|acid|reese|osc/.test(sound) ? 'bass' : 'melody', desc: `${style}, ${tempo[0]}-${tempo[1]} BPM` },
  ]),
);
