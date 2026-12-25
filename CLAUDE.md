# Claude DAW

A digital audio workstation that Claude plays. Plain JavaScript modules, no dependencies, no build step
for development. Read `DESIGN.md` before changing anything you can see.

## Making music or sound effects

Use the `daw` MCP tools (configured in `.mcp.json`). If they aren't available, the same commands run
from a shell: `node server/cli.js run <command> '<json>'` and `node server/cli.js commands` lists them.
The `make-a-beat` and `design-sfx` skills hold the craft. Never hand-edit files in `projects/` while the
server is running; it keeps its own copy.

Write original music. If someone asks for a named song or artist, take the tempo, mood and
instrumentation, and compose something new.

## Working on the code

```
npm start            window at http://localhost:4848
npm test             engine, commands, notation, files, MCP and server
npm run test:window  the window in a real browser (needs Playwright; says so if it's missing)
npm run calibrate    re-measure loudness after changing any kit, patch, effect or instrument
npm run build        dist/ for hosting without the local server
```

- `src/core/commands.js` is the one place where project changes are defined for Claude. A new ability goes
  there, and the window, MCP server, command line and in-page Claude all get it.
- `src/core/devices.js` describes every parameter once. Add it there and it appears in the engine
  defaults, the panels, automation and Claude's docs.
- Projects are never mutated. Change them through `Edit` (copy-on-write) in `src/core/project.js`.
- The engine (`src/engine`) must stay free of DOM and Node APIs, and must not allocate per sample.
- In `src/`, use only named imports and exports with one statement per line start: `tools/bundle.mjs`
  folds modules together with simple rules. No circular imports.
- Colours come from `app/css/tokens.css` and `src/core/palette.js`. Clay (`--claude`) is only for Claude.
- Don't draw a control that does nothing.
