// Every instrument and effect, described once.
// The engine reads defaults from here, the UI draws knobs from here,
// automation gets its ranges from here, and Claude reads the docs from here.

const P = (id, label, min, max, def, o = {}) => ({ id, label, min, max, def, ...o });
const pct = (id, label, def, o = {}) => P(id, label, 0, 1, def, { unit: '%', ...o });
const hz = (id, label, min, max, def, o = {}) => P(id, label, min, max, def, { unit: 'Hz', curve: 'log', ...o });
const sec = (id, label, min, max, def, o = {}) => P(id, label, min, max, def, { unit: 's', curve: 'log', ...o });
const ms = (id, label, min, max, def, o = {}) => P(id, label, min, max, def, { unit: 'ms', curve: 'log', ...o });
const db = (id, label, min, max, def, o = {}) => P(id, label, min, max, def, { unit: 'dB', ...o });
const st = (id, label, min, max, def, o = {}) => P(id, label, min, max, def, { unit: 'st', step: 1, ...o });
const en = (id, label, opts, def, o = {}) => ({ id, label, opts, def, type: 'enum', ...o });
const sw = (id, label, def, o = {}) => ({ id, label, def, type: 'switch', opts: [false, true], ...o });

/** Tempo-synced lengths in beats (quarter notes). */
export const SYNC = {
  '1/32': 0.125, '1/16T': 1 / 6, '1/16': 0.25, '1/8T': 1 / 3, '1/16D': 0.375, '1/8': 0.5,
  '1/4T': 2 / 3, '1/8D': 0.75, '1/4': 1, '1/2T': 4 / 3, '1/4D': 1.5, '1/2': 2, '1/2D': 3,
  '1/1': 4, '2/1': 8, '4/1': 16,
};
const SYNCS = Object.keys(SYNC);
const syncOr = (id, label, def, o) => en(id, label, ['free', ...SYNCS], def, o);
const LFO = ['sine', 'tri', 'saw', 'square', 'random'];

const adsr = (p, g, a, d, s, r) => [
  sec(p + 'A', 'Attack', 0.001, 8, a, { group: g }),
  sec(p + 'D', 'Decay', 0.01, 12, d, { group: g }),
  pct(p + 'S', 'Sustain', s, { group: g }),
  sec(p + 'R', 'Release', 0.01, 12, r, { group: g }),
];

export const INSTRUMENTS = {
  drums: {
    name: 'Drum Machine', short: 'Drums', icon: 'drums',
    desc: 'Sixteen synthesised pads. Pick a kit, then shape each pad (tune, decay, tone, drive, level, pan).',
    params: [
      st('tune', 'Tune', -12, 12, 0, { group: 'Kit' }),
      P('decay', 'Decay', 0.2, 2.5, 1, { unit: 'x', curve: 'log', group: 'Kit' }),
      P('tone', 'Tone', -1, 1, 0, { unit: '%', group: 'Kit', desc: 'dark to bright' }),
      pct('drive', 'Drive', 0, { group: 'Kit' }),
      pct('room', 'Room', 0, { group: 'Kit', desc: 'short built-in ambience' }),
      pct('human', 'Human', 0.15, { group: 'Kit', desc: 'small per-hit variation' }),
      db('level', 'Level', -24, 12, 0, { group: 'Kit' }),
    ],
    padParams: [
      P('tune', 'Tune', -24, 24, 0, { unit: 'st' }),
      P('decay', 'Decay', 0.1, 4, 1, { unit: 'x', curve: 'log' }),
      P('tone', 'Tone', -1, 1, 0, { unit: '%' }),
      pct('drive', 'Drive', 0),
      db('level', 'Level', -30, 12, 0),
      P('pan', 'Pan', -1, 1, 0, { unit: 'pan' }),
    ],
  },

  poly: {
    name: 'Poly Synth', short: 'Poly', icon: 'synth',
    desc: 'Two oscillators, sub, noise, FM, unison, multimode filter, two envelopes, LFO. Basses, leads, pads, plucks, brass, strings.',
    params: [
      en('w1', 'Wave', ['saw', 'square', 'tri', 'sine'], 'saw', { group: 'Osc 1' }),
      st('o1', 'Octave', -3, 3, 0, { group: 'Osc 1', unit: 'oct' }),
      pct('l1', 'Level', 0.8, { group: 'Osc 1' }),
      P('pw', 'Pulse', 0.05, 0.95, 0.5, { unit: '%', group: 'Osc 1', desc: 'pulse width of square waves' }),
      en('w2', 'Wave', ['saw', 'square', 'tri', 'sine'], 'saw', { group: 'Osc 2' }),
      st('s2', 'Semi', -24, 24, 0, { group: 'Osc 2' }),
      P('d2', 'Fine', -50, 50, 7, { unit: 'ct', group: 'Osc 2' }),
      pct('l2', 'Level', 0, { group: 'Osc 2' }),
      pct('sub', 'Sub', 0, { group: 'Mix', desc: 'sine one octave down' }),
      pct('noise', 'Noise', 0, { group: 'Mix' }),
      pct('fm', 'FM', 0, { group: 'Mix', desc: 'osc 2 modulates osc 1 phase' }),
      P('uni', 'Voices', 1, 7, 1, { step: 1, group: 'Unison' }),
      P('det', 'Detune', 0, 100, 14, { unit: 'ct', group: 'Unison' }),
      pct('spread', 'Spread', 0.6, { group: 'Unison' }),
      en('ft', 'Type', ['lp24', 'lp12', 'bp', 'hp', 'vowel'], 'lp24', { group: 'Filter' }),
      hz('cut', 'Cutoff', 20, 20000, 8000, { group: 'Filter' }),
      pct('res', 'Reso', 0.1, { group: 'Filter' }),
      pct('fdrv', 'Drive', 0, { group: 'Filter' }),
      P('fenv', 'Env', -1, 1, 0, { unit: '%', group: 'Filter', desc: 'filter envelope depth, +-6 octaves' }),
      pct('fkey', 'Key', 0.3, { group: 'Filter', desc: 'cutoff follows pitch' }),
      pct('fvel', 'Vel', 0.2, { group: 'Filter', desc: 'velocity opens the filter' }),
      ...adsr('a', 'Amp env', 0.004, 0.4, 0.7, 0.2),
      ...adsr('f', 'Filter env', 0.004, 0.4, 0.2, 0.3),
      P('penv', 'Depth', -36, 36, 0, { unit: 'st', group: 'Pitch env' }),
      sec('pdec', 'Time', 0.005, 4, 0.06, { group: 'Pitch env' }),
      en('lsh', 'Shape', LFO, 'sine', { group: 'LFO' }),
      hz('lrt', 'Rate', 0.05, 30, 4.5, { group: 'LFO' }),
      syncOr('lsy', 'Sync', 'free', { group: 'LFO' }),
      P('lpi', 'Pitch', 0, 12, 0, { unit: 'st', group: 'LFO', curve: 'sq' }),
      pct('lcu', 'Cutoff', 0, { group: 'LFO' }),
      pct('lam', 'Amp', 0, { group: 'LFO' }),
      pct('lpw', 'Pulse', 0, { group: 'LFO' }),
      en('mode', 'Mode', ['poly', 'mono', 'legato'], 'poly', { group: 'Voice' }),
      sec('gl', 'Glide', 0, 2, 0, { curve: 'sq', group: 'Voice' }),
      pct('drift', 'Drift', 0.15, { group: 'Voice', desc: 'analogue wander' }),
      pct('vel', 'Vel', 0.5, { group: 'Voice', desc: 'velocity to loudness' }),
      db('level', 'Level', -24, 12, 0, { group: 'Voice' }),
    ],
  },

  epiano: {
    name: 'Electric Piano', short: 'E-Piano', icon: 'keys',
    desc: 'Modelled tine and reed electric pianos. Play softly for bell tones, harder for bark.',
    params: [
      en('model', 'Model', ['tine', 'reed'], 'tine', { group: 'Tone' }),
      pct('bark', 'Bark', 0.4, { group: 'Tone', desc: 'pickup overdrive on hard notes' }),
      pct('bell', 'Bell', 0.4, { group: 'Tone', desc: 'tine attack level' }),
      pct('bright', 'Bright', 0.5, { group: 'Tone' }),
      pct('hammer', 'Hammer', 0.25, { group: 'Tone', desc: 'mechanical thump' }),
      sec('decay', 'Decay', 0.3, 12, 4, { group: 'Shape' }),
      sec('rel', 'Release', 0.02, 4, 0.18, { group: 'Shape' }),
      pct('trem', 'Tremolo', 0, { group: 'Motion', desc: 'stereo tremolo depth' }),
      hz('trate', 'Rate', 0.3, 12, 4.2, { group: 'Motion' }),
      pct('width', 'Width', 0.6, { group: 'Motion' }),
      pct('vel', 'Vel', 0.7, { group: 'Shape' }),
      db('level', 'Level', -24, 12, 0, { group: 'Shape' }),
    ],
  },

  piano: {
    name: 'Piano', short: 'Piano', icon: 'piano',
    desc: 'Modal piano. Low hardness gives a muffled felt upright; high gives a bright grand.',
    params: [
      pct('hard', 'Hardness', 0.4, { group: 'Hammer', desc: 'felt to bright' }),
      pct('mech', 'Mechanics', 0.2, { group: 'Hammer', desc: 'key and hammer noise' }),
      P('decay', 'Decay', 0.2, 2, 1, { unit: 'x', curve: 'log', group: 'String' }),
      sec('rel', 'Release', 0.02, 4, 0.2, { group: 'String' }),
      P('chorus', 'Unison', 0, 12, 1.2, { unit: 'ct', group: 'String', desc: 'string detune, high = honky-tonk' }),
      pct('width', 'Width', 0.6, { group: 'Out' }),
      pct('vel', 'Vel', 0.7, { group: 'Out' }),
      db('level', 'Level', -24, 12, 0, { group: 'Out' }),
    ],
  },

  mallet: {
    name: 'Mallets & Bells', short: 'Mallets', icon: 'mallet',
    desc: 'Struck objects: marimba, vibes, glockenspiel, kalimba, music box, bells, steel pan, glass, wood, metal.',
    params: [
      en('mat', 'Material', ['marimba', 'vibes', 'glock', 'kalimba', 'musicbox', 'bell', 'tubular', 'steelpan', 'glass', 'wood', 'metal'], 'marimba', { group: 'Object' }),
      pct('hard', 'Mallet', 0.45, { group: 'Object', desc: 'soft yarn to hard plastic' }),
      pct('pos', 'Position', 0.3, { group: 'Object', desc: 'where it is struck' }),
      P('warp', 'Warp', -1, 1, 0, { unit: '%', group: 'Object', desc: 'squeeze or stretch the overtones' }),
      P('decay', 'Decay', 0.1, 5, 1, { unit: 'x', curve: 'log', group: 'Shape' }),
      sec('rel', 'Release', 0.02, 8, 0.6, { group: 'Shape' }),
      pct('noise', 'Knock', 0.2, { group: 'Shape' }),
      pct('trem', 'Tremolo', 0, { group: 'Motion' }),
      hz('trate', 'Rate', 0.3, 12, 5, { group: 'Motion' }),
      pct('width', 'Width', 0.5, { group: 'Motion' }),
      pct('vel', 'Vel', 0.7, { group: 'Shape' }),
      db('level', 'Level', -24, 12, 0, { group: 'Shape' }),
    ],
  },

  pluck: {
    name: 'Plucked String', short: 'Pluck', icon: 'string',
    desc: 'String model for guitars, basses, harp and koto. Damp it for palm mutes, drive it for electric.',
    params: [
      en('body', 'Body', ['nylon', 'steel', 'electric', 'bass', 'upright', 'harp', 'koto'], 'nylon', { group: 'String' }),
      pct('bright', 'Bright', 0.5, { group: 'String' }),
      sec('decay', 'Decay', 0.1, 12, 3, { group: 'String' }),
      pct('damp', 'Mute', 0, { group: 'String', desc: 'palm mute' }),
      P('pos', 'Position', 0.03, 0.5, 0.18, { unit: '%', group: 'Pick', desc: 'bridge to middle' }),
      pct('pick', 'Pick', 0.35, { group: 'Pick', desc: 'attack noise' }),
      pct('dbl', 'Double', 0, { group: 'Pick', desc: 'second detuned string' }),
      sec('rel', 'Release', 0.01, 4, 0.12, { group: 'Out' }),
      pct('drive', 'Drive', 0, { group: 'Out' }),
      sec('gl', 'Slide', 0, 1, 0, { curve: 'sq', group: 'Out', desc: 'glide between notes (makes it mono)' }),
      pct('vel', 'Vel', 0.6, { group: 'Out' }),
      db('level', 'Level', -24, 12, 0, { group: 'Out' }),
    ],
  },

  fm: {
    name: 'FM Synth', short: 'FM', icon: 'fm',
    desc: 'Four sine operators. Glassy keys, metallic basses, bells, growls.',
    params: [
      P('algo', 'Algorithm', 1, 8, 1, { step: 1, group: 'Global', desc: '1 = 4>3>2>1 stack; 2 = (3+4)>2>1; 3 = 4>3>1 + 2>1; 4 = 4>3 + 2>1; 5 = 4>(1,2,3); 6 = 4>3 +1+2; 7 = (2+3+4)>1; 8 = all parallel' }),
      pct('fb', 'Feedback', 0, { group: 'Global', desc: 'operator 4 into itself' }),
      ...[1, 2, 3, 4].flatMap((n) => [
        P('r' + n, 'Ratio', 0.25, 16, n === 1 ? 1 : n === 2 ? 2 : 1, { unit: 'x', curve: 'log', group: 'Op ' + n }),
        pct('l' + n, 'Level', n === 1 ? 0.9 : n === 2 ? 0.4 : 0, { group: 'Op ' + n }),
        sec('a' + n, 'Attack', 0.001, 8, 0.002, { group: 'Op ' + n }),
        sec('d' + n, 'Decay', 0.01, 12, n === 1 ? 1.5 : 0.6, { group: 'Op ' + n }),
        pct('s' + n, 'Sustain', n === 1 ? 0.3 : 0.1, { group: 'Op ' + n }),
      ]),
      sec('rel', 'Release', 0.01, 8, 0.3, { group: 'Global' }),
      pct('mvel', 'Vel > mod', 0.5, { group: 'Global' }),
      P('vib', 'Vibrato', 0, 2, 0, { unit: 'st', curve: 'sq', group: 'Global' }),
      pct('width', 'Width', 0.3, { group: 'Global' }),
      pct('vel', 'Vel', 0.5, { group: 'Global' }),
      db('level', 'Level', -24, 12, 0, { group: 'Global' }),
    ],
  },

  organ: {
    name: 'Drawbar Organ', short: 'Organ', icon: 'organ',
    desc: 'Nine drawbars with percussion and key click. Put a Rotary after it.',
    params: [
      ...[['16', 8], ['5⅓', 6], ['8', 8], ['4', 4], ['2⅔', 0], ['2', 0], ['1⅗', 0], ['1⅓', 0], ['1', 0]].map(([l, d], i) =>
        P('b' + (i + 1), l, 0, 8, d, { step: 1, group: 'Drawbars', ui: 'bar' })),
      pct('perc', 'Percussion', 0.3, { group: 'Tone' }),
      pct('click', 'Click', 0.3, { group: 'Tone' }),
      pct('drive', 'Drive', 0.2, { group: 'Tone' }),
      pct('vib', 'Vibrato', 0.2, { group: 'Tone' }),
      db('level', 'Level', -24, 12, 0, { group: 'Tone' }),
    ],
  },

  sfx: {
    name: 'FX Designer', short: 'FX', icon: 'sfx',
    desc: 'Sound effects built from layers. Each layer is a source with drawn pitch, loudness, filter and pan curves.',
    params: [
      P('pitch', 'Pitch', -24, 24, 0, { unit: 'st', group: 'All layers' }),
      P('speed', 'Length', 0.25, 4, 1, { unit: 'x', curve: 'log', group: 'All layers' }),
      pct('vary', 'Vary', 0, { group: 'All layers', desc: 'random change on every trigger, for footsteps and hits' }),
      pct('drive', 'Drive', 0, { group: 'All layers' }),
      sw('track', 'Key track', false, { group: 'All layers', desc: 'pitch follows the note played (C4 = as designed)' }),
      sw('gate', 'Gate', false, { group: 'All layers', desc: 'fade out when the note ends, for ambiences and engines' }),
      db('level', 'Level', -24, 12, 0, { group: 'All layers' }),
    ],
  },

  sampler: {
    name: 'Sampler', short: 'Sampler', icon: 'sample',
    desc: 'Plays an imported or rendered audio file across the keyboard.',
    params: [
      P('root', 'Root', 0, 127, 60, { step: 1, unit: 'note', group: 'Sample' }),
      pct('start', 'Start', 0, { group: 'Sample' }),
      pct('end', 'End', 1, { group: 'Sample' }),
      sw('loop', 'Loop', false, { group: 'Sample' }),
      sw('rev', 'Reverse', false, { group: 'Sample' }),
      sw('gate', 'Gate', false, { group: 'Sample', desc: 'stop when the note ends' }),
      sec('a', 'Attack', 0.001, 4, 0.001, { group: 'Shape' }),
      sec('rel', 'Release', 0.005, 6, 0.05, { group: 'Shape' }),
      hz('cut', 'Cutoff', 40, 20000, 20000, { group: 'Shape' }),
      pct('vel', 'Vel', 0.6, { group: 'Shape' }),
      db('level', 'Level', -24, 12, 0, { group: 'Shape' }),
    ],
  },
};

const mix = (def = 1, o = {}) => pct('mix', 'Mix', def, { group: 'Out', ...o });

export const EFFECTS = {
  eq: {
    name: 'EQ', short: 'EQ', cat: 'Tone',
    desc: 'Eight-band equaliser: low cut, low shelf, four bells, high shelf, high cut.',
    params: [
      sw('hpOn', 'On', false, { group: 'Low cut' }), hz('hpF', 'Freq', 20, 2000, 30, { group: 'Low cut' }), en('hpS', 'Slope', [12, 24, 48], 24, { group: 'Low cut', unit: 'dB/oct' }),
      hz('lsF', 'Freq', 20, 2000, 90, { group: 'Low shelf' }), db('lsG', 'Gain', -24, 24, 0, { group: 'Low shelf' }), P('lsQ', 'Q', 0.3, 2, 0.7, { group: 'Low shelf', curve: 'log' }),
      ...[[1, 220], [2, 600], [3, 1800], [4, 4500]].flatMap(([n, f]) => [
        hz('f' + n, 'Freq', 20, 20000, f, { group: 'Bell ' + n }), db('g' + n, 'Gain', -24, 24, 0, { group: 'Bell ' + n }), P('q' + n, 'Q', 0.2, 18, 1, { group: 'Bell ' + n, curve: 'log' }),
      ]),
      hz('hsF', 'Freq', 500, 20000, 9000, { group: 'High shelf' }), db('hsG', 'Gain', -24, 24, 0, { group: 'High shelf' }), P('hsQ', 'Q', 0.3, 2, 0.7, { group: 'High shelf', curve: 'log' }),
      sw('lpOn', 'On', false, { group: 'High cut' }), hz('lpF', 'Freq', 200, 20000, 18000, { group: 'High cut' }), en('lpS', 'Slope', [12, 24, 48], 24, { group: 'High cut', unit: 'dB/oct' }),
      db('out', 'Output', -24, 24, 0, { group: 'Out' }),
    ],
  },
  filter: {
    name: 'Filter', short: 'Filter', cat: 'Tone',
    desc: 'Resonant filter with LFO and envelope follower. Sweeps, wobbles, auto-wah, telephone.',
    params: [
      en('type', 'Type', ['lp24', 'lp12', 'bp', 'hp12', 'hp24', 'notch', 'vowel'], 'lp24', { group: 'Filter' }),
      hz('cut', 'Cutoff', 20, 20000, 1200, { group: 'Filter' }), pct('res', 'Reso', 0.2, { group: 'Filter' }), pct('drive', 'Drive', 0, { group: 'Filter' }),
      en('lsh', 'Shape', LFO, 'sine', { group: 'LFO' }), syncOr('sync', 'Sync', '1/4', { group: 'LFO' }), hz('rate', 'Rate', 0.02, 30, 1, { group: 'LFO' }), P('depth', 'Depth', -1, 1, 0, { unit: '%', group: 'LFO' }),
      P('env', 'Follow', -1, 1, 0, { unit: '%', group: 'Follow', desc: 'loudness opens or closes the filter' }), mix(1),
    ],
  },
  comp: {
    name: 'Compressor', short: 'Comp', cat: 'Dynamics',
    desc: 'Evens out level or adds punch. Can duck from another track (side: a track id such as the kick).',
    params: [
      db('thr', 'Threshold', -60, 0, -18, { group: 'Dynamics' }), P('ratio', 'Ratio', 1, 20, 4, { unit: ':1', curve: 'log', group: 'Dynamics' }), db('knee', 'Knee', 0, 24, 6, { group: 'Dynamics' }),
      ms('att', 'Attack', 0.1, 200, 10, { group: 'Time' }), ms('rel', 'Release', 5, 2000, 120, { group: 'Time' }),
      en('style', 'Style', ['clean', 'punch', 'glue', 'smash'], 'clean', { group: 'Time' }),
      db('gain', 'Make-up', -12, 24, 0, { group: 'Out' }), mix(1),
      { id: 'side', label: 'Listen to', type: 'track', def: '', group: 'Sidechain', desc: 'track id whose signal drives the compressor' },
      hz('schp', 'SC low cut', 20, 1000, 20, { group: 'Sidechain' }),
    ],
  },
  limiter: {
    name: 'Limiter', short: 'Limit', cat: 'Dynamics',
    desc: 'Look-ahead brick wall. Push the gain for loudness; output never passes the ceiling.',
    params: [db('gain', 'Gain', 0, 24, 0, { group: 'Limit' }), db('ceil', 'Ceiling', -12, 0, -1, { group: 'Limit' }), ms('rel', 'Release', 5, 1000, 80, { group: 'Limit' })],
  },
  multi: {
    name: 'Multiband', short: 'Multi', cat: 'Dynamics',
    desc: 'Three-band up-and-down compression. A little glues a mix, a lot gives hyped modern drums and synths.',
    params: [
      pct('amt', 'Amount', 0.35, { group: 'Squeeze' }), P('time', 'Time', 0.25, 4, 1, { unit: 'x', curve: 'log', group: 'Squeeze' }),
      db('lo', 'Low', -12, 12, 0, { group: 'Bands' }), db('mid', 'Mid', -12, 12, 0, { group: 'Bands' }), db('hi', 'High', -12, 12, 0, { group: 'Bands' }),
      hz('xl', 'Low split', 60, 500, 130, { group: 'Bands' }), hz('xh', 'High split', 1000, 8000, 2800, { group: 'Bands' }), db('out', 'Output', -18, 12, 0, { group: 'Out' }), mix(1),
    ],
  },
  gate: {
    name: 'Gate', short: 'Gate', cat: 'Dynamics', desc: 'Mutes the signal below a threshold.',
    params: [db('thr', 'Threshold', -80, 0, -40, { group: 'Gate' }), ms('att', 'Attack', 0.05, 50, 0.5, { group: 'Gate' }), ms('hold', 'Hold', 0, 500, 30, { group: 'Gate', curve: 'sq' }), ms('rel', 'Release', 5, 2000, 80, { group: 'Gate' }), db('range', 'Range', -80, 0, -80, { group: 'Gate' })],
  },
  transient: {
    name: 'Transient', short: 'Trans', cat: 'Dynamics', desc: 'Sharper or softer hits, longer or shorter tails.',
    params: [P('att', 'Attack', -1, 1, 0.3, { unit: '%', group: 'Shape' }), P('sus', 'Sustain', -1, 1, 0, { unit: '%', group: 'Shape' }), db('out', 'Output', -12, 12, 0, { group: 'Out' })],
  },
  pump: {
    name: 'Pump', short: 'Pump', cat: 'Dynamics', desc: 'Tempo-locked volume dip on every beat: the sidechain feel without routing.',
    params: [en('rate', 'Rate', ['1/8', '1/4', '1/2', '1/1'], '1/4', { group: 'Pump' }), pct('depth', 'Depth', 0.7, { group: 'Pump' }), P('len', 'Length', 0.1, 1, 0.6, { unit: '%', group: 'Pump', desc: 'how much of the step the dip lasts' }), P('curve', 'Curve', 0.3, 4, 1.4, { group: 'Pump', curve: 'log' }), P('off', 'Offset', 0, 1, 0, { unit: '%', group: 'Pump' })],
  },
  sat: {
    name: 'Saturator', short: 'Sat', cat: 'Colour', desc: 'Warmth to destruction. tape, tube, clip, fold, fuzz.',
    params: [en('type', 'Type', ['tape', 'tube', 'clip', 'fold', 'fuzz'], 'tape', { group: 'Drive' }), db('drive', 'Drive', 0, 48, 9, { group: 'Drive' }), P('tone', 'Tone', -1, 1, 0, { unit: '%', group: 'Drive' }), db('out', 'Output', -24, 12, 0, { group: 'Out' }), mix(1)],
  },
  crush: {
    name: 'Bitcrusher', short: 'Crush', cat: 'Colour', desc: 'Fewer bits, lower sample rate. Old samplers, game consoles, broken speakers.',
    params: [P('bits', 'Bits', 1, 16, 10, { group: 'Crush' }), hz('rate', 'Rate', 200, 48000, 14000, { group: 'Crush' }), pct('jit', 'Jitter', 0, { group: 'Crush' }), hz('lp', 'Low-pass', 200, 20000, 20000, { group: 'Out' }), mix(1)],
  },
  lofi: {
    name: 'Tape & Vinyl', short: 'Lo-Fi', cat: 'Colour', desc: 'Wow, flutter, hiss, crackle and a worn top end.',
    params: [pct('wow', 'Wow', 0.3, { group: 'Pitch' }), pct('flut', 'Flutter', 0.2, { group: 'Pitch' }), pct('age', 'Age', 0.4, { group: 'Tone', desc: 'narrower bandwidth, more saturation' }), pct('hiss', 'Hiss', 0.1, { group: 'Noise' }), pct('crack', 'Crackle', 0.2, { group: 'Noise' }), mix(1)],
  },
  amp: {
    name: 'Amp', short: 'Amp', cat: 'Colour', desc: 'Pre-amp, three-band tone and speaker cabinet.',
    params: [en('type', 'Type', ['clean', 'crunch', 'lead', 'bass'], 'crunch', { group: 'Amp' }), pct('gain', 'Gain', 0.4, { group: 'Amp' }), P('bass', 'Bass', -12, 12, 0, { unit: 'dB', group: 'Tone' }), P('mid', 'Mid', -12, 12, 0, { unit: 'dB', group: 'Tone' }), P('treb', 'Treble', -12, 12, 0, { unit: 'dB', group: 'Tone' }), sw('cab', 'Cabinet', true, { group: 'Amp' }), db('out', 'Output', -24, 12, 0, { group: 'Out' })],
  },
  chorus: {
    name: 'Chorus', short: 'Chorus', cat: 'Motion', desc: 'Widens and thickens with short moving delays. Three voices.',
    params: [hz('rate', 'Rate', 0.05, 8, 0.7, { group: 'Motion' }), pct('depth', 'Depth', 0.4, { group: 'Motion' }), ms('time', 'Delay', 3, 40, 14, { group: 'Motion' }), pct('width', 'Width', 1, { group: 'Out' }), mix(0.5)],
  },
  flanger: {
    name: 'Flanger', short: 'Flange', cat: 'Motion', desc: 'Jet-plane comb sweep.',
    params: [hz('rate', 'Rate', 0.02, 8, 0.25, { group: 'Motion' }), pct('depth', 'Depth', 0.7, { group: 'Motion' }), ms('time', 'Delay', 0.2, 12, 2, { group: 'Motion' }), P('fb', 'Feedback', -0.95, 0.95, 0.5, { unit: '%', group: 'Motion' }), mix(0.5)],
  },
  phaser: {
    name: 'Phaser', short: 'Phase', cat: 'Motion', desc: 'Six-stage swirl.',
    params: [hz('rate', 'Rate', 0.02, 8, 0.35, { group: 'Motion' }), pct('depth', 'Depth', 0.7, { group: 'Motion' }), hz('freq', 'Centre', 100, 6000, 800, { group: 'Motion' }), P('fb', 'Feedback', 0, 0.95, 0.4, { unit: '%', group: 'Motion' }), mix(0.5)],
  },
  trem: {
    name: 'Tremolo', short: 'Trem', cat: 'Motion', desc: 'Volume wobble; full spread turns it into auto-pan.',
    params: [en('shape', 'Shape', LFO, 'sine', { group: 'Motion' }), syncOr('sync', 'Sync', '1/8', { group: 'Motion' }), hz('rate', 'Rate', 0.1, 30, 5, { group: 'Motion' }), pct('depth', 'Depth', 0.5, { group: 'Motion' }), pct('spread', 'Spread', 0, { group: 'Motion', desc: 'left/right offset, 100% = auto-pan' })],
  },
  rotary: {
    name: 'Rotary', short: 'Rotary', cat: 'Motion', desc: 'Spinning horn and drum speaker.',
    params: [en('speed', 'Speed', ['stop', 'slow', 'fast'], 'slow', { group: 'Rotor' }), pct('depth', 'Doppler', 0.6, { group: 'Rotor' }), pct('drive', 'Drive', 0.2, { group: 'Rotor' }), pct('width', 'Mic width', 0.8, { group: 'Out' }), mix(1)],
  },
  stutter: {
    name: 'Stutter', short: 'Stutter', cat: 'Motion', desc: 'Sixteen-step volume gate for chopped pads and glitches.',
    params: [en('rate', 'Step', ['1/32', '1/16', '1/8', '1/16T', '1/8T'], '1/16', { group: 'Gate' }), { id: 'pat', label: 'Pattern', type: 'pattern', def: 'x.x.x.x.x.x.x.x.', group: 'Gate' }, pct('len', 'Length', 0.7, { group: 'Gate' }), pct('smooth', 'Smooth', 0.15, { group: 'Gate' }), pct('depth', 'Depth', 1, { group: 'Gate' })],
  },
  delay: {
    name: 'Delay', short: 'Delay', cat: 'Space', desc: 'Stereo or ping-pong echo with filters, wobble and ducking.',
    params: [syncOr('sync', 'Time', '1/8D', { group: 'Time' }), ms('time', 'Free time', 1, 2000, 350, { group: 'Time' }), P('off', 'R offset', -0.5, 0.5, 0, { unit: '%', group: 'Time' }), P('fb', 'Feedback', 0, 1.05, 0.38, { unit: '%', group: 'Echo' }), sw('ping', 'Ping-pong', true, { group: 'Echo' }), hz('hp', 'Low cut', 20, 2000, 180, { group: 'Tone' }), hz('lp', 'High cut', 500, 20000, 5000, { group: 'Tone' }), pct('mod', 'Wobble', 0.1, { group: 'Tone' }), pct('sat', 'Warmth', 0.2, { group: 'Tone' }), pct('duck', 'Duck', 0, { group: 'Out', desc: 'echoes step back while you play' }), mix(0.3)],
  },
  reverb: {
    name: 'Reverb', short: 'Reverb', cat: 'Space', desc: 'Rooms, plates, halls and shimmer. On a send bus keep mix at 100%.',
    params: [en('type', 'Space', ['room', 'plate', 'hall', 'cathedral', 'shimmer', 'gated'], 'plate', { group: 'Space' }), sec('decay', 'Decay', 0.1, 20, 1.8, { group: 'Space' }), P('size', 'Size', 0.2, 2, 1, { unit: 'x', group: 'Space' }), ms('pre', 'Pre-delay', 0, 250, 12, { group: 'Space', curve: 'sq' }), hz('damp', 'Damping', 500, 20000, 6500, { group: 'Tone', desc: 'high end dies faster below this' }), hz('lo', 'Low cut', 20, 1000, 160, { group: 'Tone' }), pct('mod', 'Motion', 0.3, { group: 'Tone' }), pct('width', 'Width', 1, { group: 'Out' }), mix(0.25)],
  },
  shifter: {
    name: 'Shifter', short: 'Shift', cat: 'Special', desc: 'Pitch shift, frequency shift or ring modulation. Robots, monsters, metal.',
    params: [en('mode', 'Mode', ['pitch', 'freq', 'ring'], 'pitch', { group: 'Shift' }), P('semi', 'Semitones', -24, 24, 0, { unit: 'st', group: 'Shift' }), P('hz', 'Hertz', -2000, 2000, 100, { unit: 'Hz', curve: 'sym', group: 'Shift' }), pct('fb', 'Feedback', 0, { group: 'Shift' }), mix(1)],
  },
  width: {
    name: 'Stereo & Gain', short: 'Stereo', cat: 'Utility', desc: 'Width, bass-to-mono, gain, polarity.',
    params: [P('width', 'Width', 0, 2, 1, { unit: '%', group: 'Stereo' }), hz('mono', 'Mono below', 20, 500, 20, { group: 'Stereo' }), db('gain', 'Gain', -48, 24, 0, { group: 'Out' }), sw('inv', 'Flip polarity', false, { group: 'Out' })],
  },
};

export const EFFECT_CATS = ['Tone', 'Dynamics', 'Colour', 'Motion', 'Space', 'Special', 'Utility'];

export const deviceSpec = (type) => INSTRUMENTS[type] || EFFECTS[type];

const cache = new Map();
/** Param spec by id for a device type. */
export function paramSpec(type, id) {
  let m = cache.get(type);
  if (!m) {
    m = new Map((deviceSpec(type)?.params || []).map((p) => [p.id, p]));
    cache.set(type, m);
  }
  return m.get(id);
}

const defCache = new Map();
/** Defaults for a device type as a frozen object. */
export function defaults(type) {
  let d = defCache.get(type);
  if (!d) {
    d = Object.freeze(Object.fromEntries((deviceSpec(type)?.params || []).map((p) => [p.id, p.def])));
    defCache.set(type, d);
  }
  return d;
}

/** Keep a value inside its spec; returns undefined for an unknown param. */
export function coerce(type, id, v) {
  const p = paramSpec(type, id);
  return p ? coerceTo(p, v) : undefined;
}
export function coerceTo(p, v) {
  if (p.type === 'switch') return v === true || v === 'true' || v === 1 || v === 'on';
  if (p.type === 'enum') {
    const hit = p.opts.find((o) => String(o).toLowerCase() === String(v).toLowerCase());
    return hit === undefined ? p.def : hit;
  }
  if (p.type === 'track') return v ? String(v) : '';
  if (p.type === 'pattern') return String(v || p.def).slice(0, 64);
  let n = Number(v);
  if (!Number.isFinite(n)) return p.def;
  if (p.step) n = Math.round(n / p.step) * p.step;
  return Math.min(p.max, Math.max(p.min, n));
}

/** 0..1 knob position for a value, and back. */
export function toNorm(p, v) {
  if (p.type === 'enum') return Math.max(0, p.opts.indexOf(v)) / Math.max(1, p.opts.length - 1);
  if (p.curve === 'log') return Math.log(Math.max(v, p.min) / p.min) / Math.log(p.max / p.min);
  if (p.curve === 'sq') return Math.sqrt((v - p.min) / (p.max - p.min));
  if (p.curve === 'sym') {
    const m = Math.max(Math.abs(p.min), p.max);
    return 0.5 + (Math.sign(v) * Math.sqrt(Math.abs(v) / m)) / 2;
  }
  return (v - p.min) / (p.max - p.min);
}
export function fromNorm(p, n) {
  n = Math.min(1, Math.max(0, n));
  let v;
  if (p.type === 'enum') return p.opts[Math.round(n * (p.opts.length - 1))];
  if (p.curve === 'log') v = p.min * Math.pow(p.max / p.min, n);
  else if (p.curve === 'sq') v = p.min + n * n * (p.max - p.min);
  else if (p.curve === 'sym') {
    const m = Math.max(Math.abs(p.min), p.max);
    const k = (n - 0.5) * 2;
    v = Math.sign(k) * k * k * m;
  } else v = p.min + n * (p.max - p.min);
  if (p.step) v = Math.round(v / p.step) * p.step;
  return Math.min(p.max, Math.max(p.min, v));
}

/** Short display string, e.g. "1.2 kHz", "-6.0 dB", "35%". */
export function formatValue(p, v) {
  if (p.type === 'switch') return v ? 'On' : 'Off';
  if (p.type) return String(v);
  switch (p.unit) {
    case '%': return Math.round(v * 100) + '%';
    case 'Hz':
      if (Math.abs(v) >= 1000) return (v / 1000).toFixed(Math.abs(v) >= 10000 ? 1 : 2) + ' kHz';
      return (Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(Math.abs(v) >= 10 ? 1 : 2)) + ' Hz';
    case 's':
      return v < 1 ? (v * 1000 < 10 ? (v * 1000).toFixed(1) : Math.round(v * 1000)) + ' ms' : v.toFixed(2) + ' s';
    case 'ms': return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ms';
    case 'dB': return (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
    case 'st': return (v > 0 ? '+' : '') + (Number.isInteger(v) ? v : v.toFixed(1)) + ' st';
    case 'oct': return (v > 0 ? '+' : '') + v + ' oct';
    case 'ct': return (v > 0 ? '+' : '') + v.toFixed(p.max > 20 ? 0 : 1) + ' ct';
    case ':1': return v.toFixed(1) + ':1';
    case 'x': return v.toFixed(2) + 'x';
    case 'pan': return v === 0 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100);
    case 'note': return noteLabel(v);
    default: return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteLabel = (n) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
