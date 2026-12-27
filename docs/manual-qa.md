# Manual QA matrix (T9.4)

Run this before a release. Automated coverage lives in `npm test` (unit) and
`npm run test:e2e` (browser); this matrix covers what those cannot: feel,
cross-browser behavior and visual states.

## Environments

**Browsers:** Chrome, Edge, Firefox, Safari (latest stable of each).
**Widths:** 1440, 1230, 1040, 860, 620, 390 (px).
**Themes:** light, dark, high contrast.
**Modes:** breadboard, schematic.
**States:** idle, running, error, burned, fault.

## Checklist

### Load & layout

- [ ] App loads from `file://` (double-click `index.html`) with no console errors.
- [ ] App loads over `http://` behind `serve` and the service worker registers.
- [ ] No horizontal scrollbar at any listed width.
- [ ] Panels collapse/expand at the 860px breakpoint; splitters are disabled below it.
- [ ] Splitters resize with mouse, clamp at min/max, and persist after reload.

### Core flow

- [ ] Palette search filters; clearing restores all parts; thumbnails render.
- [ ] Drag a part to the board and to the schematic; it snaps to the grid.
- [ ] Wire two pins; the wire routes orthogonally; dragging re-routes it.
- [ ] Load each example; it builds, runs, and the serial output appears.
- [ ] Running again after an error resets cleanly.

### States

- [ ] Idle: statusbar shows Ready; Run enabled.
- [ ] Running: statusbar shows Running; pins glow; Stop enabled.
- [ ] Error (bad code): error line highlighted; message shown; Run re-enabled.
- [ ] Burned (overcurrent): part shows burned state; toast warns.
- [ ] Fault: inspector lists the fault warning.

### Panels & modals

- [ ] Serial monitor / plotter toggle works; plotter auto-scales; CSV exports.
- [ ] Code editor: highlighting, Tab/Enter smart keys, undo.
- [ ] Properties edits apply live.
- [ ] Inspector: BOM, nets, warnings; clicking a warning selects the part.
- [ ] Settings: each section, export/import round-trip, reset.
- [ ] Command palette (`Ctrl/⌘ K`) filters and runs commands.
- [ ] Projects: save, list (with thumbnails), open, duplicate, delete.
- [ ] Help and tour render; the tour spotlights each step and can be skipped.
- [ ] All modals close with Escape and restore focus.

### Accessibility & i18n

- [ ] Full keyboard path: reach and trigger Run, Stop, tabs, modals.
- [ ] Focus is always visible; modals trap focus.
- [ ] Switch language to French: topbar/tabs update; reload keeps the choice.
- [ ] Screen reader announces run state, toasts, and modal titles.

### Performance & offline

- [ ] Performance mode hides smoke/embers and drops shadows (Settings → Simulation).
- [ ] Typing in the editor stays smooth on a large sketch (>500 lines).
- [ ] With the service worker active, reload offline still loads the app.

### Theming

- [ ] Light, dark, and high-contrast all keep text legible on every panel.
- [ ] Schematic mode is legible in each theme.
- [ ] System theme follows the OS setting.

## Automated coverage vs. this matrix

Everything below is covered by `npm test`, `npm run test:fidelity`, `npm run test:audit`
or `npm run test:e2e` (run `npm run check` for the whole gate):

| Covered automatically                                                           | Suite                      |
| ------------------------------------------------------------------------------- | -------------------------- |
| Interpreter: operators, control flow, functions, arrays, String, bit ops        | `tests/interp-test.js`     |
| Netlist building, sim levels, every example circuit, orthogonal schematic wires | `tests/circuit-test.js`    |
| Every part type in `js/catalog.js` (18) — pins, behaviour, schematic symbol     | `tests/components-test.js` |
| Settings persistence and defaults                                               | `tests/settings-test.js`   |
| Arduino API fidelity (pin modes, serial formats, timing, language subset)       | `tests/fidelity-test.js`   |
| Schematic geometry: no text/flag/symbol collisions, no wire through a body      | `tools/schematic-audit.js` |
| Load/run, view toggle, projects, palette, inspector, a11y, themes, tour         | `tests/e2e/*.spec.js`      |

**Manual only (this matrix is the only check):** cross-browser rendering,
touch/tap wiring on real hardware, splitter dragging, schematic drag-to-move
gestures, plotter visual scaling, and tour spotlight position at each viewport
width.

## Sign-off

| Area            | Chrome | Edge | Firefox | Safari |
| --------------- | ------ | ---- | ------- | ------ |
| Layout / widths |        |      |         |        |
| Core flow       |        |      |         |        |
| States          |        |      |         |        |
| Panels & modals |        |      |         |        |
| A11y & i18n     |        |      |         |        |
| Perf & offline  |        |      |         |        |
