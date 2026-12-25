---
name: make-a-beat
description: Make, extend or mix a beat, loop, instrumental or full song in Claude DAW with the daw tools. Use when someone asks for a beat, drums, a bass line, chords, a melody, a genre ("lofi", "trap", "house"), a longer arrangement, or a better mix in this project.
---

# Make a beat

You have the `daw` tools (MCP) or, from a shell, `node server/cli.js run <command> '<json>'`.
The person can watch and listen at http://localhost:4848. Tell them once, at the start.

## The loop you work in

1. **Decide** tempo, key, feel and four to seven parts. Say it in one sentence, then build.
2. **Write** with one `batch`: `new_project`, then `add_track` and `write_*` for each part.
3. **`listen`** to bars you just wrote. Read the numbers and look at the spectrogram.
4. **Fix** the one or two things that matter most. Listen again only if you changed the balance.
5. **Arrange** with `copy_bars`, then add, thin out and automate. Add section markers.
6. **`export_audio`** when they want a file.

Work on 4 or 8 bars until they are good. A weak loop repeated is a weak song.

## Starting points

| Style | BPM | Swing | Kit | Drums | Harmony and bass |
|---|---|---|---|---|---|
| Boom bap | 84-96 | .58-.62 | dusty | kick on 1 and the "and" of 2, hard snare on 2 and 4, ghost snare before 4 | short jazzy loop, `upright-walk` |
| Lo-fi | 68-86 | .58-.64 | dusty, velvet | sparse kick, rim or soft snare, humanize .4+ | maj9 and m9 chords, `dusty-keys`, `felt-upright`, quiet `steady-rain` |
| Trap | 130-150 | none | trap, subboom | clap on beat 3 of each bar, hats in 1/16 with `t` `q` rolls | dark minor bells, `long-sub` with overlapping notes so it slides |
| Drill | 138-146 | none | trap | snare on 3 then late 4, skipping hats | sliding `knock-sub`, sparse keys |
| House | 118-126 | .54-.57 | warehouse, velvet | four on the floor, clap on 2 and 4, open hat between kicks | off-beat bass, stabs, `pump` on pads |
| Techno | 130-142 | none | concrete | kick every beat, hats in 1/16, few surprises | one evolving sound, automate its filter |
| UK garage | 130-134 | .62-.66 | warehouse | kick on 1, skip beat 3, busy swung hats and rims | `deep-organ` bass, `chop-vox` |
| Drum and bass | 170-176 | none | breakneck | kick 1, snare 2 and 4, extra kick late in the bar | `cellar-reese`, long pads |
| Synthwave | 84-112 | none | nightdrive | gated snare on 2 and 4, straight 1/8 hats | `three-osc` in 1/8 notes, `chorus-poly` |
| Funk, soul | 92-112 | .53-.56 | studio | ghost notes everywhere, tight hats | `finger-bass`, `clav-snap`, `velvet-tines` |

## What makes it sound good

**Drums.** Write 2 or 4 bars, not 1: change the last kick or add a ghost note at the end. Alternate
`x` and `o` on hats so they breathe. Ghost snares (`g`) sit just before or after the backbeat. Give
hand-played styles `humanize` .2-.4; keep trap and techno near 0.

**Bass.** Start on the chord root. Land with the kick on beat 1. Leave holes. Stay between E1 and G2.
One octave jump or a passing note into the next chord is enough movement.

**Chords.** Four chords or fewer. Use 7ths and 9ths for soul, lo-fi and house; plain triads for trap
and synthwave. `strum` 15-30 ms on keys and guitar. Let `write_chords` pick voicings, and use
`bass_track` to get matching roots.

**Melody.** A short idea of 3 to 6 notes. Say it, repeat it, change its ending. Rest at least a third
of the time. Keep it above the chords.

**Contrast.** In every section something should be missing that arrives later.

## Mixing

Library sounds are level-matched, so begin at 0 dB and move faders by ear and by `listen`:

- Drums loudest, bass 2-5 dB under them, keys and pads 6-10 dB under, melody between.
- `eq` with `hpOn` at 100-200 Hz on everything that isn't kick or bass.
- Kick and bass fighting: `comp` on the bass with `side` set to the drum track, thr -28, ratio 4, att 2, rel 110.
- Pads that breathe: `pump` depth .5-.8.
- Space: sends, not inserts. `reverb` -20 to -12, `echo` -22 to -14. Kick and bass stay dry.
- Width: pan percussion and guitars, chorus on pads, never the bass.
- Glue: on `master`, `comp` style glue, ratio 2, 1-3 dB of reduction, then the limiter's `gain` until about -14 to -10 LUFS.

Reading `listen`:

| It says | Try |
|---|---|
| sub or bass dominates | high-pass the others, turn the bass down 2 dB, shorten kick `decay` |
| low-mid hot | cut 250-400 Hz on keys and pads |
| high or air thin | `eq` high shelf +2 on drums or master, brighter hats, add a shaker |
| almost mono | pan, chorus, more reverb send |
| crest under 7 dB | less limiter gain |

## Arrangement recipe (32 bars)

1-4 intro: chords and texture. 5-12 drums and bass in. 13-20 melody joins, a second hat or shaker.
21-24 drop the drums, filter the chords down with `automate`, end with `place_sfx` riser and
`end_there: true`. 25-32 everything back plus one new layer. Then let the last chord ring.

## Finishing

Say in a sentence or two what you made and suggest one next step. If they want a file, use
`export_audio` and give the path. For something to loop in a game or video, use `what: "loop"`.
