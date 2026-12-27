# CircuitLab — Arduino Circuit Simulator

A static, build-free web app for building Arduino circuits on a breadboard, wiring
parts with jumper wires, and running real Arduino C++ sketches in the browser.

## Project status

This project was built with the help of AI. Its interface somewhat mimics the
Tinkercad website. Some parts are still incomplete and need further work, testing
and development — in particular the 3D board view and the schematic view.

## Open it

Double-click `index.html`, or serve the folder over HTTP:

```
npx serve .
```

Everything is a classic `<script>` loaded from `index.html`, so it works from
`file://` with no install, bundler or server.

### Desktop app (Windows .exe)

The same app also ships as a native desktop program wrapped in Electron:

| File                                                       | What it is                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `release/CircuitLab-1.1.2-x64-portable.exe`                | Single 64-bit portable executable — double-click to run, no install (Windows 10/11).            |
| `release/CircuitLab-1.1.2-x64-setup.exe`                   | 64-bit installer with Start Menu / desktop shortcuts (Windows 10/11).                           |
| `release/CircuitLab-1.1.2-ia32-portable.exe`               | Single 32-bit (x86) portable executable for Windows 10/11.                                      |
| `release/CircuitLab-1.1.2-ia32-setup.exe`                  | 32-bit (x86) installer for Windows 10/11.                                                       |
| `release/win-unpacked/CircuitLab.exe`                      | Unpacked 64-bit folder build (runs without installing).                                         |
| `release-win7-8/CircuitLab-1.1.2-win7-8-portable.exe`      | Portable build for **Windows 7 SP1 / 8 / 8.1** (Electron 22, Chromium 108), contains x64 + x86. |
| `release-win7-8/CircuitLab-1.1.2-win7-8-setup.exe`         | Installer for Windows 7 SP1 / 8 / 8.1, contains x64 + x86.                                      |
| `release-win7-8/CircuitLab-1.1.2-win7-8-x64-portable.exe`  | Per-architecture 64-bit Win 7/8 builds.                                                         |
| `release-win7-8/CircuitLab-1.1.2-win7-8-ia32-portable.exe` | Per-architecture 32-bit (x86) Win 7/8 builds.                                                   |

The Windows 7/8 builds live in `release-win7-8/` and are produced by
`npm run desktop:build-win7`. They use the same app inside an Electron 22 shell —
the last Electron line that supports Windows 7/8/8.1. Windows 7 needs Service
Pack 1 and the SHA-2 code-signing update (KB4474419 / KB4490628) for any modern
Chromium-based program to start; Windows 7/8 and Electron 22 no longer receive
security updates, so prefer the Windows 10/11 builds when you can.

Projects, settings and the window layout are stored on the PC (per-user app data),
not in a browser profile. To run the shell from source use `npm run desktop`, and to
rebuild the executables use `npm run desktop:build` (adds `desktop/` files and the
icon from `desktop/icon.ico`; regenerate the icon with `npm run desktop:icon`).
Set `CIRCUITLAB_USER_DATA=<folder>` before launching to keep everything in a
portable folder instead. `npm run test:desktop` launches the shell and checks that
an example runs, serial output appears, rename works and the project persists.

## What you can do

- The palette shows every part as its real artwork, grouped into **Basic components**
  then **Advanced components**.
- Drag parts from the library onto the canvas (or click a part to drop it in the middle).
- Snap parts onto breadboard holes, rotate them, and draw jumper wires pin-to-pin:
  drag from one pin to another, or click one pin and then another (a plain hover never wires).
- Wires always render above the components and use straight 90° runs. Select a wire to
  pick a preset or custom colour, or press `R` to flip the bend between horizontal-first
  and vertical-first. Automatic colours follow the usual convention (red = 5 V,
  black = GND, distinct colours for signals).
- Press **Run** (or `Ctrl+Enter`) to execute the sketch. `delay()` actually suspends
  and resumes the program, so timing and blinking match real time.
- Watch LEDs, RGB LEDs, the 7-segment display, the LCD, the servo and the serial monitor
  react live. Sensors (photoresistor, TMP36, HC-SR04) have sliders in the properties panel.
- Components react to wiring faults: an over-driven LED/RGB LED burns out with layered flames,
  rising smoke, drifting embers, a heat glow and a one-shot ignition flash/shockwave (and stays
  damaged until the circuit is fixed); reversed or damaged parts get a pulsing halo, expanding
  rings and a glowing warning badge, and a 5 V-to-GND short raises a board error.
- Load one of the built-in examples, download/save a project as JSON, or keep working —
  the current circuit is auto-saved in `localStorage`.
- Code in **C++** or with **Scratch blocks**: pick the language in the Code panel and
  the program is converted automatically in both directions — C++ becomes blocks,
  blocks compile back to C++; C++ that has no block shape is kept as readable “C++”
  blocks so nothing is lost.
- Interface languages: **English**, **Français** and **العربية** — pick one in Settings →
  Appearance → Language. Arabic switches the whole interface to right-to-left.
- Open the **3D board** view next to **Schematic** to inspect a detailed 3D Arduino
  UNO: orbit/zoom/pan, pin markers with hover names, top and ports views, auto-rotate,
  and live status LEDs (ON, L for pin 13/PWM, TX/RX flashes) driven by the running
  simulation. The model is procedural (three.js), works offline, and switches with the
  app theme. Rebuild the bundled viewer with `npm run build:arduino3d`.
- Toggle **Schematic** for a real, auto-generated schematic: each part becomes a tidy IEEE
  symbol, arranged in a clean flow with orthogonal wires on separate routing channels,
  junction dots, and labelled **GND / 5V** power flags. Click a symbol to select its part;
  the view fits the sheet automatically.
- **Command palette** (`Ctrl/⌘ K`) searches every action and part; **Settings** (`Ctrl/⌘ ,`)
  has project metadata, theme, editor, simulation, panels, and storage. Export/import your
  settings as JSON.
- **Projects** live in an in-browser library (IndexedDB) with auto-generated thumbnails:
  save, reopen, duplicate and delete circuits. The current project auto-saves to `localStorage`.
- **Serial plotter** next to the monitor: parse `value` or `a,b,c` or `label:value` lines and
  watch live auto-scaled traces, then export CSV.
- **Circuit inspector**: a grouped BOM, a netlist with reference designators, and warnings
  for floating parts or an LED with no series resistor; export BOM (CSV) or netlist (JSON).
- Right-click the canvas for rotate / duplicate / copy / delete on parts and
  flip-bend / next-colour / delete on wires; `Ctrl/⌘ C` / `V` copy and paste.
- A short **guided tour** runs on first launch and can be replayed from Help. Switch
  **Language** (English / Français) in Settings → Appearance.
- Installable as a PWA: a manifest and service worker cache the app for offline use when it is
  hosted over HTTP(S) (see `docs/deployment.md`).

### Keyboard

| Key                            | Action                                  |
| ------------------------------ | --------------------------------------- |
| `Ctrl+Enter`                   | Run / stop                              |
| `Ctrl+K` / `Ctrl+,`            | Command palette / Settings              |
| `Ctrl+A` / `Ctrl+C` / `Ctrl+V` | Select all / copy / paste the selection |
| `Ctrl+Z` / `Ctrl+Shift+Z`      | Undo / redo                             |
| `Delete`                       | Delete selection                        |
| `R`                            | Rotate selection                        |
| `Space` + drag                 | Pan the canvas                          |
| Wheel                          | Zoom                                    |

## Supported parts

Arduino Uno R3, half breadboard, 9V battery, LED, resistor, capacitor, pushbutton, potentiometer,
piezo buzzer, RGB LED, 7-segment display, 16×2 LCD, servo, photoresistor, TMP36,
HC-SR04 ultrasonic sensor, digital multimeter (voltage / current / resistance).

## Project layout

```
index.html            app shell and script order
css/app.css           layout, panels, responsive rules
assets/fonts/         self-hosted Inter and JetBrains Mono (OFL)
js/core.js            constants, geometry, pin helpers, wire routing
js/lexer.js           Arduino C++ lexer
js/parser.js          Pratt parser producing an AST
js/runtime.js         Arduino API + generator-based interpreter
js/runner.js          cooperative scheduler around the interpreter
js/catalog.js         part definitions, pins, artwork and per-part updates
js/parts-art.js       inlined + sanitized Fritzing SVG artwork
js/netlist.js         union-find connectivity (wires, rails, breadboard rows)
js/sim.js             electrical/component state each frame
js/examples.js        the built-in example projects
js/editor.js          code editor with line numbers and error markers
js/canvas.js          SVG scene, snapping, selection, wire drawing, zoom/pan
js/app.js             application shell, project state, history, run loop
js/audio.js           Web Audio buzzer
tests/interp-test.js  interpreter tests (Node, no dependencies)
tests/circuit-test.js netlist + example + simulation tests (Node, no dependencies)
tests/components-test.js per-component behaviour tests (Node, no dependencies)
tests/settings-test.js settings schema v2 + v1 migration tests (Node, no dependencies)
tools/build-parts.js  regenerates js/parts-art.js from assets/parts/*.svg
```

Run the test suites with:

```
npm test
```

Or individually:

```
node tests/interp-test.js
node tests/circuit-test.js
node tests/components-test.js
node tests/settings-test.js
```

Browser smoke (Playwright; install Chromium first):

```
npm run test:e2e
```

## Development

```
npm install
npm test
npm run serve
npm run build      # production bundle in dist/ (hashed, cache-busted)
npm run serve:dist # preview the build over HTTP
```

Hosting, required server headers and caching are covered in
[`docs/deployment.md`](docs/deployment.md); accessibility in [`docs/accessibility.md`](docs/accessibility.md);
the manual QA matrix in [`docs/manual-qa.md`](docs/manual-qa.md).

See `CONTRIBUTING.md` for setup, tests, and the PR checklist. See `CHANGELOG.md` for unreleased notes. Editor defaults live in `.editorconfig`.

## Artwork and attribution

Component and breadboard artwork is adapted from the
[Fritzing project](https://github.com/fritzing/fritzing-parts), licensed
**CC BY-SA 3.0**. See [`assets/ATTRIBUTION.md`](assets/ATTRIBUTION.md) for the full list
and licence terms. The artwork is open-licensed.

The code (layout, simulator, editor, app shell) is original to this project and
licensed under MIT. See `LICENSE`. Artwork remains CC BY-SA 3.0 as documented in
`assets/ATTRIBUTION.md`. UI fonts (Inter, JetBrains Mono) are SIL OFL 1.1; see
`assets/fonts/LICENSE`. Third-party components used by the app are credited in
`assets/ATTRIBUTION.md`, including three.js (MIT, license text in
`assets/licenses/three.js-LICENSE.txt`).
