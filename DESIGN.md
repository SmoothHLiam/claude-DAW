# Claude DAW: design brief

A digital audio workstation where Claude makes beats and sound effects, and a
person can watch, play, edit and mix every bit of it.

It follows the working conventions of a professional DAW (browser and inspector
on the left, tracks in the middle, editors and mixer underneath, one row order
for every channel strip) because people already know them. Everything you
actually look at or hear is original: name, icons, palette, control shapes,
device names, patches, sounds and demo songs.

## The idea: tape on a console

The picture in mind is a studio desk late in a session. Graphite metal, ivory
legends, and strips of coloured board tape with names written on in marker.

- **Track colour is tape.** Regions are flat pieces of matte tape with dark ink
  on them. The same colour runs through that track's icon tile, its mixer label,
  its meter, its knobs and its instrument slot. Read the colour, find the track.
- **Everything else is graphite and ivory.** A switched-on control lights up
  ivory. No blue or green slabs of UI colour.
- **Clay belongs to Claude.** `--claude` appears only where Claude is working:
  its panel, its caret on the timeline, the outline on something it just changed.
  Never use it for ordinary UI.

## Tokens

All values live in `app/css/tokens.css`. Nothing else may hard-code a colour.

| Role | Token | Value |
|---|---|---|
| Wells, timeline floor | `--g0` | `#0f0e0d` |
| Lanes | `--g1` | `#171614` |
| Panels | `--g2` | `#1f1d1b` |
| Headers, raised | `--g3` | `#282623` |
| Control face | `--g4` | `#34312d` |
| Control hover | `--g5` | `#423e39` |
| Ivory ink / lit control | `--i1` | `#ece7dc` |
| Secondary ink | `--i2` | `#b5aea2` |
| Quiet ink | `--i3` | `#8a8378` |
| Loop | `--loop` | `#5fb0a4` |
| Record | `--rec` | `#ec5a48` |
| Solo | `--solo` | `#f0c24b` |
| Mute | `--mute` | `#84b4d8` |
| Claude | `--claude` | `#d97757` |

Tape palette: sixteen matte colours at one lightness, so dark ink always reads
on them. Defined once in `src/core/palette.js`.

## Type

Archivo variable, one family. Width does the work that a second family would:

- 88% width, 500 weight: every legend, menu and value.
- 100% width: names (tracks, patches, projects).
- 112% width, tabular figures: the counter.

Sizes: 11 dense legends, 12 controls and lists, 13 names and headings, 22
counter. Meter scales may go to 9.

## Shape

- Cut, not moulded. 3px radius on controls, 2px on tape, square panels.
- 1px seams between panels in `--g0`. No drop shadows except on things that
  float (windows, menus, drags).
- Icons: own set, 16px grid, 1.5px strokes, butt caps, mitred joins.
- Knob: flat disc, one ivory pointer, value arc in track colour.
- Fader: wide low cap with a centre line, on a 4px slot.
- Meter: stacked 3px segments with 1px gaps, tape colour, then yellow, then red.
- A looped region repeats with a notch cut at every repeat.

## Density

Measured against pro-DAW working density at 1x: 24px controls, 28px menu bars,
64px default track height, 72px mixer strips, 20px list rows.

## Rules

- Every control that is drawn works. If a feature isn't built, its control isn't
  drawn.
- Anything a person can do, Claude can do through a command, and the reverse.
  Both go through `src/core/commands.js`.
- What you hear live and what gets rendered come from the same engine code.
- Motion only as feedback: Claude's edits flash once, menus don't animate.
  `prefers-reduced-motion` turns the flash off.

## Architecture

```
src/core/     project model, commands, music notation, analysis, file IO  (no DOM, no audio)
src/engine/   DSP: instruments, effects, mixer graph, transport           (no DOM, no Node)
src/library/  kits, patches, sound effects, loops, demo songs             (plain data)
app/          the window: Preact + canvas, no build step
server/       zero-dependency web server, live sync, MCP server, CLI
```

The engine is plain JavaScript processing blocks of samples. It runs in an
AudioWorklet for live playback, in a Worker for export, and in Node for Claude's
headless renders, so all three produce the same sound.
