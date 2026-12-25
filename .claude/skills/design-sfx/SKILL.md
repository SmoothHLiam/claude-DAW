---
name: design-sfx
description: Design sound effects in Claude DAW with the daw tools - UI sounds, game sounds, impacts, whooshes, weapons, creatures, machines, ambiences - as single effects or whole packs, and export them as trimmed WAV files. Use when someone asks for a sound effect, a sound pack, foley or a noise of any kind in this project.
---

# Design a sound effect

`design_sfx` builds a sound from layers. `describe_device` with type `sfx` lists every field.
`list_sounds` with kind `sfx` has 90+ finished effects: use one as `base`, or read its layers with
`get_project` and learn from it.

## Method

1. **Picture the event.** What touches what, how heavy is it, how far away, how long does it last?
2. **Split it into layers.** Almost everything is three things in sequence:
   - *Transient* (0-30 ms): click, crack, tap. Noise through `bp`, or a very short tone.
   - *Body* (30-300 ms): the weight and material. Falling sine, `hit` with a material, filtered noise.
   - *Tail* (after): ring, debris, air, room. Longer, quieter, darker.
3. **Bend everything.** Real sounds never hold still. Give pitch, filter and loudness three or more points.
4. **`design_sfx`, then `listen`** with only that track. Compare the pitch and brightness table and the
   spectrogram with the picture in your head.
5. **Adjust one thing at a time**, two or three rounds. Then move on.

Levels are matched for you. Start at 0 seconds unless a delay is the point: late sounds feel laggy.

## Recipes

| Sound | Layers |
|---|---|
| UI click | noise `bp` 3 kHz, 10 ms + sine 420>180 Hz, 50 ms |
| Confirm / cancel | two short `hit` marimba or tri notes, up for yes, down for no |
| Coin, pickup | square with `arp` steps [0,7,12] rate 18, `lp` 7 kHz, 0.35 s |
| Jump | square 210>560 Hz in 0.13 s |
| Laser | saw 3800>1400>180 Hz in 0.22 s + `fm` ratio 2.7 falling index |
| Punch | sine 190>62 Hz + pink noise `lp` 4 k>700 + 18 ms `bp` click |
| Explosion | brown noise `lp` 1200>120 over 2 s + sine 95>34 Hz with drive + noise crack |
| Whoosh | noise through `bp` 400>3400>600, amp rises then falls, pan across |
| Glass | noise burst `hp` 3 k + `hit` glass, `rep` n 16 every .03 jitter .9 scatter 13 |
| Metal | `hit` metal 200-900 Hz + short `hp` noise; two at unrelated pitches sound bigger |
| Door | latch click, creak (`saw` 50-120 Hz, `vib` random, `bp` q 5), thump (sine 120>52) |
| Footstep | `crackle` or `hit` wood + low sine thud; `params: {vary: 0.5}` so repeats differ |
| Riser | noise `bp` 300>9000 and saw 110>880 over the length, amp ending high; place with `end_there` |
| Engine | saw 40-60 Hz with `trem` 20 Hz, `lp` 520, drive; `gate: true` |
| Rain, fire | pink or white bed + two `crackle` layers at different rates; 8-10 s, `gate: true` |
| Creature | `voice` 50-90 Hz with a moving `vowel`, `vib` random 25 Hz, drive |
| Magic | rising `bp` noise + `fm` tone + `hit` glass with `rep` scatter; plenty of reverb |
| Robot | square or `voice` with `arp`, `crush` bits 4-8 |

Size: lower pitch, slower curves, longer tail, more reverb. Small: higher, faster, drier.
Distance: `lp` around 2-4 kHz, less transient, more reverb send. Expensive: subtle, layered, soft edges.
Retro: `crush`, square waves, `arp`, no reverb.

## Packs

- Start with `new_project` at tempo 60 (one beat is one second) and a short bar such as `2/4`.
- One track per effect. Name tracks the way the files should be named: `Menu open`, `Coin small`.
- Decide what the pack shares (a material, a scale, a reverb) and keep it in every sound. Tune the
  musical ones to one key.
- Make related sounds from each other: same layers, pitch up for "small", longer for "big".
- Hit sounds and footsteps: make 3 variants, or set `vary`.
- Finish with `export_audio` `{"what": "sfx"}`: one trimmed WAV per effect in `renders/<name>/`.

## Checking

- `listen` advice about a late start or low peak matters. So does a tail longer than the game needs.
- Interface sounds: under 0.3 s, little below 200 Hz, not harsh at 2-4 kHz. They get heard thousands of times.
- Impacts: the pitch column should fall. Whooshes: brightness should rise then fall.
