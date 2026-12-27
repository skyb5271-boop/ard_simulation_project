# CircuitLab — Improvement Plan

_Written against the code as it stands at v1.1.2 (≈20 k lines: `js/app.js` 4848, `js/canvas.js` 1602,
`js/catalog.js` 1453, `js/sim.js` 1368, `js/schematic.js` 847, `css/app.css` 4320)._

The site is already unusually complete for a static app: a C++-ish interpreter, a working simulator,
18 parts, examples, projects, schematic view, tests, docs and a service worker. So the biggest wins are
no longer "features" — they are **trust** (does the simulator behave like the real board?),
**sharing** (can someone else see what I built?) and **reach** (can I use it on a phone or with a
keyboard?). The order below is deliberate: each step makes the next one cheaper.

---

## Principles that should guide every step

1. **Never break `file://`.** The no-build, double-click-the-file property is the project's best
   feature. No bundler, no npm at runtime, no `import` from `js/`.
2. **Trust beats polish.** A simulator that is honest about its limits is more useful than one that
   silently guesses. Wherever behaviour is approximated, say so in the UI.
3. **Every new part costs ~10 places.** `catalog.js`, `parts-art.js`, `sim.js`, `runtime.js`,
   `schematic.js`, `canvas.js`, `examples.js`, i18n, tests, changelog. Budget for that before adding
   a part.
4. **One module, one test suite.** The existing `tests/*.js` suites are the safety net for the two
   pending refactors; keep them green and extend them first.

---

## Phase 0 — Make the plan measurable (½ day)

Do this before touching behaviour, so later phases can prove they helped.

| #   | Task                                                                                                                                                               | Why first                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 0.1 | **Wire the existing checks into one gate:** `npm run check` → eslint + prettier + `tests/*.js` + `playwright test` + `node tools/schematic-audit.js`.              | The schematic audit already exits non-zero on overlap; a future symbol change can silently reintroduce it. |
| 0.2 | **Add a `tests/fidelity-test.js` skeleton** with a table of "real Arduino says X, we say Y" cases (one line per behaviour). Start with the cases Phase 1 will fix. | Makes simulator accuracy a tracked number, not a vibe.                                                     |
| 0.3 | **Add a coverage hint to `docs/manual-qa.md`**: which parts/modes have automated coverage and which are manual-only (today: schematic gesture paths, plotter, tour).      | Stops the manual matrix from becoming fiction.                                                             |

**Done when:** `npm run check` is green in CI-less form and `fidelity-test.js` reports a score.

---

## Phase 1 — Simulator honesty (highest user value, 1–2 weeks)

This is the phase that raises the ceiling of the whole product. Today several things look supported
but are approximations or silently ignored. Each one is a "my real sketch behaves differently" bug.

Fix in this order (cheapest/most visible first):

1. **`attachInterrupt()` / `digitalPinToInterrupt()`** — currently warns and does nothing
   (`runtime.js:822`). Interrupts are how students read rotary encoders and buttons. Minimum viable:
   queue rising/falling edge events between `loop()` iterations and dispatch them (with the caveat
   that they run between statements, not preemptively — documented in the UI).
2. **`shiftOut()` / `shiftIn()`** — stubbed to `return 0` (`runtime.js:820`). These are the gateway to
   74HC595 shift registers, the classic "more LEDs than pins" lesson. Implement as bit-banged writes
   on the two clock/data nets so a future shift-register part works without touching the interpreter.
3. **`pulseIn()` on HC-SR04 echo** — there _is_ a real `sim.pulseIn()` (`sim.js:538`); the open
   question is whether the HC-SR04 drives an actual echo pulse into it. Verify and cover with a test.
   This is the one function that decides whether distance sensors "work".
4. **ADC realism** — `readAnalog` already quantises potentiometer dividers to 0–1023
   (`sim.js:280`), but it only knows about a few part types. Generalise it to any resistor network
   with the board's 5 V reference, and assert that `analogWrite` on a non-PWM pin stays a plain
   high/low.
5. **`sprintf()`** — currently unsupported (`runtime.js:900`). Implement the common subset (`%d %i %u
%x %s %c %ld %5.2f` with width/zero-padding). It is used in half of all tutorial sketches.
6. **`struct` / `typedef`** — the parser rejects them with a clear message (`parser.js:58`). Either
   implement a minimal version (fixed-size fields, no pointers) or add a documented "supported
   language subset" panel in the Help modal listing exactly what is and is not supported.
7. **`analogReference()` / `analogReadResolution()`** — accepted but ignored; either honour them or
   report that only the default 5 V / 10-bit reference is modelled.

Already working, do **not** re-do: `tone()`/`noTone()` (drives `js/audio.js` via `sim.toneState`),
`Serial.read()`/`available()` plus the serial monitor's input box, `micros()`, `map/constrain`,
`Servo` and `LiquidCrystal` object models, `prefers-reduced-motion` handling in `css/app.css`.

**Done when:** at least 12 fidelity cases pass and the Help modal has a truthful "Simulator scope"
section. **Do not** claim Arduino compatibility beyond that list.

---

## Phase 2 — Sharing (biggest growth lever, ~1 week)

Right now a circuit can be exported as JSON and that is it. Nobody can show a friend a link.

1. **URL-encoded projects** — compress the project JSON (`CompressionStream` or a small LZ) into the
   hash: `#/p/<payload>`. Keep it client-only: no backend, no accounts. Add "Copy link" next to
   export, and open-from-hash on load. Cap length and fall back to "download JSON" when too big.
2. **Embed mode** — `index.html?embed=1&chromeless=1` renders only the canvas + Run button, with
   `postMessage` for run/stop. This makes it usable in a blog post or a classroom LMS.
3. **Shareable examples in the README/docs** — one link per built-in example, generated by the same
   encoder. Instant demo material.
4. **Import guards** — since a shared link is untrusted input: validate schema, clamp numbers, refuse
   unknown part types with a friendly message (this is also a security fix — see Phase 5).

**Done when:** every example has a shareable URL, and a malformed payload shows a toast instead of
a broken canvas.

---

## Phase 3 — Schematic and breadboard quality (the thing the user just felt)

The schematic now has a measurable collision audit; keep that momentum and extend the idea to the
breadboard view, which has never had the same scrutiny.

1. **Breadboard auto-arrange** — a "Tidy" button that picks hole positions from the netlist (like the
   schematic layout engine, but on the 63×2 grid). This is the single most-requested kind of feature
   for breadboard UIs and reuses `schematic-layout.js`'s channel logic.
2. **Wire legibility at a glance** — optional "wire ends" labels (net names) and a hover highlight of
   the whole net a wire belongs to.
3. **Schematic: multi-sheet / zoom-to-net** — clicking a GND flag dims everything not on that net.
   Cheap to add (a class on the layer) and very useful on 13-part sheets like `knight`.
4. **Schematic: print/export SVG + PNG** — a `schematic-export.js` that serialises the existing
   model. Teachers want to paste it into worksheets.
5. **Extend `tools/schematic-audit.js` to the breadboard view** (overlapping parts, wires crossing
   artwork) so both views are held to the same standard.

**Done when:** `Tidy` works on all 15 examples without overlap, and schematic export produces a
vector file.

---

## Phase 4 — Keyboard, touch and reach (~1 week)

`docs/manual-qa.md` lists 390 px as a target width, which the current three-pane layout cannot deliver.

1. **Mobile layout** — below 860 px: canvas fills the screen, palette becomes a bottom sheet, editor
   becomes a slide-up panel. Wiring on touch: tap pin → tap pin (this already exists as a fallback —
   make it the primary path on touch devices).
2. **Full keyboard circuit editing** — tab through parts/pins, arrow keys to move a part by one hole,
   `W` to start a wire, `Delete` to remove. The a11y spec passes today; "usable without a mouse" is a
   higher bar than "no critical violations".
3. **Reduced-motion coverage check** — `css/app.css` already has five `prefers-reduced-motion`
   blocks; confirm the canvas flame/smoke/ember animations (drawn in JS, not CSS) also respect it.
   That is the one place the media query cannot reach.
4. **i18n completeness** — `js/i18n.js` has en/fr only; either finish the dictionary coverage check
   (a test that every `t()` key exists) or state clearly that only en/fr are supported.

**Done when:** the app is usable at 390 px touch-only and the QA matrix's mobile rows are ticked.

---

## Phase 5 — Correctness and engineering hygiene (parallel, ongoing)

Runs alongside everything; each item is small and prevents a class of bug.

1. **Harden remote input** (before Phase 2 ships): strict project schema, size limits, no `innerHTML`
   from project data (they are already `escapeHtml`-guarded in most places — audit the rest), and a
   CSP that matches `docs/deployment.md`.
2. **Split `js/app.js` (4848 lines)** — the honest approach for a no-build app: add three more
   `<script>` files (`js/app-panels.js`, `js/app-projects.js`, `js/app-commands.js`) and keep
   `App` as a namespace of pure functions/objects it mixes in. No module system needed; the suites
   keep it honest. Do this **after** Phase 1–2 so you do not refactor boxes you are about to move.
3. **Pin the simulator clock** — expose a `speed` control (0.25×–4×) and a deterministic mode
   (`?seed=`) for tests. Determinism is what makes bug reports reproducible.
4. **Service worker versioning** — `CACHE = 'circuitlab-v1'` is a hard-coded string; derive it from
   the build hash in `tools/build.js` so a deploy cannot serve stale JS.
5. **Test the schematic gestures** — the new audit covers geometry; nothing covers drag/select in
   schematic mode (the one path most likely to regress).

---

## Phase 6 — Depth, after the foundation (months, optional)

Only start these once Phases 1–4 are done; each is a large multiplier on maintenance cost.

| Idea                                                                                                   | Value                                        | Cost                                                    |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------- |
| **Oscilloscope / logic analyzer view** (reuse the plotter canvas, sample pins per step)                | Very high for teaching                       | Medium                                                  |
| **Stepper motor, DHT11/22, shift register (74HC595), IR receiver** — the top four "missing parts"      | High                                         | High (~10 files each)                                   |
| **Multi-board** (Nano, Mega, ESP32 stub with different pin maps)                                       | Medium                                       | High — the simulator assumes Uno pin IDs in many places |
| **Lesson mode**: a project may carry a set of checkpoints ("LED must blink at 2 Hz") with auto-grading | High for education                           | High                                                    |
| **Real Arduino C++ via emscripten** (replace the interpreter)                                          | Removes the language-subset problem entirely | Very high; only worth it if teaching demand is real     |

---

## Suggested calendar

| Week | Focus                                                             |
| ---- | ----------------------------------------------------------------- |
| 1    | Phase 0 + start Phase 1 items 1–3 (interrupts, shiftOut, pulseIn) |
| 2    | Finish Phase 1, write the "Simulator scope" doc                   |
| 3    | Phase 2 (share links, embed, import guards)                       |
| 4    | Phase 3 items 1, 3, 4                                             |
| 5    | Phase 4 (mobile + keyboard)                                       |
| 6    | Phase 5.2 refactor `app.js`, harden SW caching                    |

---

## What I would do first, if only one thing

**Phase 1.1 + 1.2 + 1.5** (`attachInterrupt`, `shiftOut`, `sprintf`) and **Phase 2.1** (share links).

The first three close the gaps that make real tutorial sketches behave differently here, and the
share link is what turns a private tool into something a class can use. Both are contained changes
with the existing test suites as the guard rail — exactly the kind of work this codebase is well set
up for.

---

## Status (implementation log)

| Phase | Item                                                                                                      | State       |
| ----- | --------------------------------------------------------------------------------------------------------- | ----------- |
| 0     | `npm run check` gate (lint → format → unit → fidelity → share → audit → e2e)                              | done        |
| 1     | `attachInterrupt` / `detachInterrupt` between `loop()` iterations                                         | done        |
| 1     | `shiftOut` / `shiftIn` + `MSBFIRST` / `LSBFIRST` / `INTERNAL` / `DEFAULT` / `EXTERNAL` / `NOT_A_PIN`      | done        |
| 1     | `sprintf()` (printf subset) and correct `Serial.println(v, places)`                                       | done        |
| 1     | Help → “Simulator scope: what is and isn’t modelled”                                                      | done        |
| 2     | Share links (`#/p/…`, deflate when available, 400-part / 2000-wire import caps)                           | done        |
| 2     | Embed mode (`?embed=1`, `&run=0`, read-only canvas)                                                       | done        |
| 3     | Net highlighting on wire select                                                                           | done        |
| 3     | SVG / PNG export of the current view                                                                      | done        |
| 3     | Tidy parts onto the breadboard (idempotent)                                                               | done        |
| 3     | Schematic audit gates the build; zero blocking collisions                                                 | done        |
| 3.5   | Schematic readability: pin stubs, direct L-routes, one lane per net, signal-order placement               | done        |
| 4     | Touch targets (44px), phone layout, drawer clearance, undo in the menu, focus rings, touch wire selection | done        |
| 5     | Service-worker cache versioning + precache list derived from the build                                    | done        |
| 5–6   | `app.js` split, oscilloscope, extra ICs, lesson mode                                                      | not started |

### Verification

The `npm run check` gate covers everything above: 215 unit tests, 30/30 fidelity cases,
49 share-codec tests, the service-worker manifest check, the schematic geometry audit, the wire-connectivity
check (dangling ends, diagonals, body-crossing budget) and
41 Playwright journeys (share links, embed mode, export, net highlighting, phone layout
and touch drawing).

### Schematic readability (phase 3.5)

Measured across the 15 built-in examples, before → after:

| Measure                                           | Before | After |
| ------------------------------------------------- | ------ | ----- |
| Collisions reported by `tools/schematic-audit.js` | 107    | 19    |
| of which blocking                                 | 1      | 0     |
| Different nets drawn as one identical wire        | 67     | 0     |
| Pins without a visible stub                       | 60     | 0     |
| Wire segments crossing a symbol body              | 100+   | 18    |
| Dangling wire ends / diagonal segments            | —      | 0     |

Body crossings remain the one known weakness. They are budgeted in
`tests/schematic-connect-test.js` and may only go down; fixing them properly needs a grid
router rather than the channel allocator used today.
