# Claude DAW

A digital audio workstation where Claude makes beats and sound effects, and you can hear, watch, play and
change everything it writes.

```bash
npm start
```

Open http://localhost:4848. There is nothing to install: it needs Node 20 or newer and no packages.

## Making things with Claude

**In the window.** Press `/` and ask: "a dusty boom-bap beat at 88 with a sleepy Rhodes", or "twelve menu
sounds for a cosy farming game". This uses the Claude Code you already have installed.

**From Claude Code.** Run `claude` in this folder and ask for the same things. It finds the DAW's tools
through `.mcp.json`, and the open window follows along live, with Claude's edits outlined as they land.

Claude can't hear, so the DAW gives it other senses. `listen` renders the music and reports loudness,
frequency balance, stereo, timing and pitch, with a spectrogram to look at. It writes, listens, and fixes.

Everything Claude does is a normal edit. Undo it, mute it, move the notes, open the plug-in and turn the knob.

## Doing it by hand

| | |
|---|---|
| **Tracks** | Drag, copy, split and loop regions. Automation for every knob. |
| **Steps** | Drum grid. Drag up and down in a step for velocity, across to paint. |
| **Notes** | Piano roll with key shading, legato, velocity lane. |
| **Mixer** | Effects, sends, buses, sidechain, metering. |
| **Sound** | Every instrument and effect with live pictures you can drag. |
| **FX Designer** | Sound effects from layers with drawn pitch, loudness, filter and pan curves. |
| **Browser** | 14 drum kits, 70 instruments, 94 sound effects, 46 loops, 22 effects. |

`Space` plays, `R` records from the on-screen keyboard (`⌘K`), `?` shows every shortcut. Drop in audio or
MIDI files. Export WAV mixes, seamless loops, stems, or one file per sound effect.

Nothing is sampled. Every sound is synthesised in `src/engine`, so there is nothing to license.

## From a terminal

```bash
npm run daw -- run write_drums '{"track":"Drums","sound":"dusty","pattern":{"kick":"x..x..x.","snare":"....x..."}}'
npm run daw -- sfx laser-zap laser.wav
npm run daw -- render slow-kiln mix.wav --bars 21-29 --stems
```

## How it fits together

One engine, written in plain JavaScript, runs in the browser's audio thread for playback, in a worker for
export and in Node for Claude, so all three sound the same. One set of commands drives the window, the MCP
server and the command line. `DESIGN.md` explains the look and the structure.

Your projects are saved in `projects/`, exports in `renders/`.

Every push to the default branch tests the code and publishes the window to GitHub Pages
(`.github/workflows/pages.yml`). Turn it on once under Settings, Pages, Source: GitHub Actions.

`npm run build` makes `dist/`, a version of the window for any static host. It runs without the local server and
keeps your work in the browser. Published on claude.ai, its Claude panel uses the visitor's own Claude.

Archivo typeface: SIL Open Font License. Preact and HTM: MIT and Apache-2.0.
