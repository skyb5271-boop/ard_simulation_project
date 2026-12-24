# CircuitLab — AI Implementation Plan

**Project:** CircuitLab — static Arduino circuit simulator  
**Source snapshot:** `workspace (5).zip`  
**Plan version:** 1.0  
**Generated:** 2026-11-10  
**Purpose:** A complete, ordered work plan that an AI coding assistant can apply task by task.

---

## 0. How to use this document

### 0.1 Kickoff prompt (copy this to the AI)

> You are working on **CircuitLab**, a static, build-free Arduino circuit simulator. Read this entire document before changing anything. Then execute the tasks in order, **one task at a time**. For each task: inspect the relevant files, make the smallest coherent change, run the tests, update the progress tracker, and report what changed plus the acceptance criteria you verified. Do not start the next task until the current one is complete. Do not introduce a framework or a runtime CDN dependency. Preserve `file://` support and keep all existing tests green.

### 0.2 Execution rules

1. **One task per response/commit.** Use the task ID in the commit message.
2. **Read before writing.** Search for the referenced symbols; line numbers in this document are anchors and may shift.
3. **Minimal diff.** Do not refactor unrelated code.
4. **No new runtime dependencies** unless the task explicitly asks for one. Dev-only dependencies are allowed (tests, lint, build).
5. **Preserve the no-build development path.** `index.html` must still work by double-clicking it.
6. **Preserve classic script order** in `index.html` unless the task explicitly changes the loading strategy.
7. **Do not modify** `assets/parts/*` or the Fritzing attribution/licensing unless the task explicitly says so.
8. **Ask before** deleting files, changing the project format, or changing public globals (`AC.*`).
9. **Test after every task:**
   ```
   node tests/interp-test.js
   node tests/circuit-test.js
   node tests/components-test.js
   ```
   All must pass. Baseline is **295 passing tests** (40 + 64 + 191).
10. **Manual checks** at 1440 px, 1040 px, 860 px, and 390 px wide; light theme; keyboard only; reduced motion.
11. **Update this file** at the end of each task: tick the checkbox and fill the tracker.
12. **Report format:** task ID, files changed, behavior changed, tests run, screenshots/manual checks, remaining risk.

### 0.3 Definition of done (every task)

- [ ] Code implemented.
- [ ] Existing tests still pass.
- [ ] New behavior verified manually.
- [ ] No new console errors or warnings.
- [ ] Works with keyboard and with `prefers-reduced-motion`.
- [ ] Responsive at the four widths above.
- [ ] This plan updated (checkbox + tracker).
- [ ] Commit message: `feat(T3.1): add theme infrastructure` / `fix(T1.1): ...` / `chore(T0.2): ...`.

### 0.4 Project snapshot

**What it is:** A static web app for building Arduino circuits on a breadboard, wiring parts, and running a real Arduino C++ subset in the browser. No bundler, no server required for development.

**File map**

| File                   | Role                                                    |
| ---------------------- | ------------------------------------------------------- |
| `index.html`           | App shell, SVG defs, panels, modals, script order       |
| `css/app.css`          | Layout, panels, components, responsive rules            |
| `js/core.js`           | Constants, geometry, pin helpers, wire routing          |
| `js/lexer.js`          | Arduino C++ lexer                                       |
| `js/parser.js`         | Pratt parser producing an AST                           |
| `js/runtime.js`        | Arduino API + generator-based interpreter               |
| `js/runner.js`         | Cooperative scheduler                                   |
| `js/catalog.js`        | Part definitions, pins, artwork, per-part updates       |
| `js/parts-art.js`      | Inlined + sanitized Fritzing SVG artwork (~585 KB)      |
| `js/netlist.js`        | Union-find connectivity                                 |
| `js/sim.js`            | Electrical/component state per frame                    |
| `js/examples.js`       | Built-in example projects                               |
| `js/editor.js`         | Code editor, line numbers, highlighting, error markers  |
| `js/canvas.js`         | SVG scene, snapping, selection, wiring, zoom/pan        |
| `js/app.js`            | App shell, project state, history, run loop, panels     |
| `js/audio.js`          | Web Audio buzzer                                        |
| `tests/*.js`           | Node test suites                                        |
| `tools/build-parts.js` | Regenerates `js/parts-art.js` from `assets/parts/*.svg` |

**Key architecture facts**

- Global namespace: `window.AC`.
- All scripts are classic `<script>` tags in `index.html`; order matters.
- Persistence: `circuitlab:v2` (settings + last project), with one-time migration from `circuitlab:v1`.
- Current settings shape:
  ```js
  {
    (speed, muted, tab, paletteHidden, sideHidden, schematic);
  }
  ```
- Layout: CSS grid `.workspace` with fixed `238px / 1fr / 432px`.
- CSS design tokens live in `:root` at the top of `css/app.css`.
- There is no dark mode, no settings modal, no resizable panels, and no build tooling.
- The serial panel is already dark (`#panel-serial`), while the rest of the app is light.

### 0.5 Hard constraints

- **No framework migration.** Do not convert to React/Vue/Svelte.
- **No runtime CDN.** Fonts and assets must be local or system fonts.
- **No breaking project format.** Existing exported JSON must keep opening.
- **No breaking `AC` API** without a compatibility shim.
- **Do not inline secrets.**
- **Do not use `localStorage` for large blobs** (use IndexedDB for projects).
- **Keep the app usable offline from `file://`**; PWA/service-worker features apply only to HTTP deployments.
- **Respect licensing:** artwork is CC BY-SA 3.0; see `assets/ATTRIBUTION.md`.

### 0.6 Progress tracker

Update the status as you go: `TODO`, `WIP`, `DONE`, `BLOCKED`.

| Phase | Task                                 | Status        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----- | ------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | T0.1 Baseline verification           | DONE          | 295 pass (40+64+191). HTTP 200 all assets. file:// paths relative. No browser for screenshots. See docs/baseline.md                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 0     | T0.2 package.json + scripts          | DONE          | npm test 295 pass. Prettier baseline exceptions in docs/tooling-baseline.md. ESLint recommended with 3 rules off. No runtime deps.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0     | T0.3 Editor/config files             | DONE          | MIT code license; artwork stays CC BY-SA 3.0. README links CONTRIBUTING, CHANGELOG, LICENSE, .editorconfig                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 0     | T0.4 defer + CSP                     | DONE          | defer on all 14 scripts, order unchanged. Baseline CSP meta. See docs/security.md                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 0     | T0.5 CI workflow                     | DONE          | .github/workflows/ci.yml runs the three Node suites on push and PR (Node 20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 0     | T0.6 Playwright smoke test           | DONE          | npm run test:e2e passes. Screenshot at test-results/smoke-1440.png. CI job documented in docs/playwright.md                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1     | T1.1 Focus + contrast                | DONE          | :focus-visible ring; --faint #64748b (~4.76:1 on white); --faint-on-dark reserved; input box-shadows kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1     | T1.2 Fonts                           | DONE          | Self-hosted Inter + JetBrains Mono variable woff2, font-display:swap, preload, OFL in assets/fonts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1     | T1.3 Viewport units + safe area      | DONE          | 100vh+100dvh; topbar/statusbar/drawer safe-area; viewport-fit=cover                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1     | T1.4 ARIA live/roles                 | DONE          | toasts status+alert; status/save live; run aria-pressed; stage aria-busy; throttled serialLive                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 1     | T1.5 Native dialog modals            | DONE          | examples/help as dialog; showModal/close + fallback; backdrop click; focus restore                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1     | T1.6 Keyboard palette activation     | DONE          | Enter/Space click path; aria-label; pointerdown skipped when no pointerType                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1     | T1.7 Global reduced motion           | DONE          | Global 0.001ms animations/transitions; burn/fault overlays stay static and readable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2     | T2.1 Tokenize colors/spacing/radius  | DONE          | Chrome uses space/radius/panel/stage/selection tokens; SVG artwork left for T3.2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2     | T2.2 Control height unification      | DONE          | --control-sm/md/lg on topbar, palette search, props, serial. Compact density deferred to T2.5                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2     | T2.3 Topbar overflow                 | DONE          | A topbar settings gear opens the T5.1 dialog; at ≤1230px Examples and Save move out of the topbar into the More menu (`menu-only-narrow`) with focus returned to the More button, and the topbar no longer overflows at 1230/1040/860/620/390 (verified, no console errors). Keyboard order skips the hidden actions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2     | T2.4 Canvas workbench polish         | DONE          | `.stage` radial vignette (`--stage-glow`), `drop-shadow` on `.part` (elevated while dragging), lower-contrast dot grid; schematic mode stays flat/crisp; contrast theme disables the gradient/shadows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2     | T2.5 Density mode                    | DONE          | data-density on html; compact CSS; setting key already in T5.3; control deferred to T5.2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 3     | T3.1 Theme infrastructure            | DONE          | No-flash boot script; color-scheme; dark tokens; applyTheme + system matchMedia. Toggle UI in T3.3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 3     | T3.2 Dark theme tokens               | DONE          | Dark chrome + paper canvas; chrome hexes tokenized; serial stays dark in light, aligned in dark                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3     | T3.3 Theme toggle/system/persistence | DONE          | Topbar sun/moon/monitor menu (system/light/dark), tooltip shows mode, aria-checked radios, keyboard nav, persisted to v2, live OS updates. Tests: settings-test H                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 3     | T3.4 High-contrast theme             | DONE          | `[data-theme="contrast"]` token set (near-black, white text, yellow accent); 3px focus rings; thicker chrome borders; shadows/gradients disabled; `Contrast` menu option. Tests: settings-test G/I                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 3     | T3.5 Editor theme                    | DONE          | `settings.editorTheme` auto/light/dark; `.editor-dark` tokens decoupled from app theme; caret/selection/error-line themed; light comment contrast fixed. Control deferred to T5.2b. Tests: settings-test I                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3     | T3.6 Theme QA matrix                 | DONE          | Audited light/dark/contrast across panels, menus, modals, toasts and states (0 contrast violations); responsive at 1440/1040/860/390; keyboard + reduced-motion verified; Lighthouse a11y 0.94 in all themes; documented in `docs/theme-qa.md` with screenshots                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 4     | T4.1 Splitter markup/CSS             | DONE          | `position:relative` workspace with `--palette-w`/`--side-w`/`--splitter-w`; grid columns use variables; two absolutely-positioned `role="separator"` splitters with hover/focus accent; hidden with their panel and `display:none` ≤1040px (palette rail / side drawer range); 1230/1040px breakpoints now override the variables. Verified 1440/1100/1000/800/600 + hidden-panel cases, no console errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4     | T4.2 Splitter JS + persistence       | DONE          | Pointer drag with `setPointerCapture`, arrow-key/Home/End resize (8/24 px), double-click reset, stage-min clamp (320 px), `paletteWidth`/`sideWidth` persisted; resizable only >1040 px where the panels are not the rail/drawer. 13 new clamp tests (settings 104)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 4     | T4.3 Layout presets + shortcuts      | DONE          | `settings.layout` (build/code/debug/focus/custom) + menu "Layout" section with `role="menuitemradio"` options; manual panel toggles mark `custom`; `Ctrl+B`/`Ctrl+J` toggle panels, `Ctrl+Shift+F` focuses canvas; shortcuts suppressed while typing; help lists them; layout persisted. 7 new layout tests (settings 111)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4     | T4.4 Tabs ARIA + keyboard            | DONE          | Tablist wired per ARIA APG: ids, `aria-controls`↔`aria-labelledby`, roving `tabindex`, `aria-selected`; Arrow/Home/End navigate and select (wrapping); click focuses the active tab; inset `:focus-visible` ring. 11 new nav tests (settings 122)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4     | T4.5 Mobile drawer backdrop/focus    | DONE          | `.drawer-backdrop` behind an open drawer (side ≤860, palette ≤620), dimming the workspace and closing on tap; focus moved into the drawer, Tab/Shift+Tab trapped, rest of the app `inert`+`aria-hidden`, focus returned to the toggle on close; Escape still closes; desktop untouched. 10 new tests (settings 132)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 5     | T5.1 Settings dialog shell           | DONE          | Native `<dialog id="settingsModal">` with header + close, vertical `role="tablist"` nav (Appearance/Editor/Simulation/Canvas/Panels/Storage/About) over a `role="tabpanel"` content area, and a footer (Reset to defaults / Done); opened via `showModal()` from a topbar settings gear (T2.3); Arrow/Home/End nav (reusing `nextTabIndex`), roving `tabindex`, focus returned to the trigger, backdrop-click + Escape close, scrollable and horizontal-nav at ≤620px. 5 new tests (settings 137)                                                                                                                                                                                                                                                                                                                                                                                   |
| 5     | T5.2 Settings sections               | DONE          | Settings-section navigation wired (Appearance, Editor, Simulation, Canvas, Panels, Storage, Project, About); editor tab size, show pin states, autosave, etc.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5     | T5.3 Settings schema v2 + migration  | DONE          | v2 store + v1 migration, defaults, corrupt/quota toasts. 50 settings tests. v1 key kept after migrate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5     | T5.4 Project settings                | DONE          | `sanitizeProject`/`createStarter` carry id/description/board/baud/tags/createdAt/updatedAt; Project settings section (name/description/board/baud/tags/clock); board & baud statusbar chips                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 5     | T5.5 Reset/export/import settings    | DONE          | Storage section gains Export/Import buttons + hidden file input; export writes `{type:'circuitlab-settings',version,settings}`; import validates via `AC.validateSettingsExport` (wrapper or bare object, rejects unknown/invalid) with error toasts; applying routes through `applySettingsObject`; reset already existed. Tests: settings-test P (12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 6     | T6.1 Command palette                 | DONE          | `Ctrl+K`/`Cmd+K` opens a native dialog from anywhere incl. the editor; `AC.fuzzyScore` ranks prefix>substring>subsequence; groups (Run/View/Theme/Project/Examples/Add part) with hints; Up/Down/Home via roving `aria-selected`, Enter runs, Escape closes, click + mousemove highlight; `Ctrl+,` opens settings; `toggleSchematic`/`openExamples` refactored for reuse; help lists shortcuts. Tests: settings-test Q (10) + e2e command-palette                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 6     | T6.2 Multi-project library           | DONE          | New `js/projects.js` IndexedDB layer (db `circuitlab`, store `projects`, `updatedAt` index; list/get/put/remove/duplicate/count; no-op fallback when IDB unavailable). Projects modal (topbar Projects button) with grid cards, SVG thumbnails from `#scene`, New/Open/Duplicate/Delete with confirms; autosave mirrors into the library (throttled 4s); one-time migration seeds library from the autosaved project; settings stay in localStorage; quota/IDB failures toast. Tests: settings-test R (12) + e2e projects                                                                                                                                                                                                                                                                                                                                                           |
| 6     | T6.3 Serial plotter                  | DONE          | New `js/plotter.js`: `AC.parseSerialLine` (comma/space/named `label:value`, negatives/decimals), `AC.RingBuffer` (cap 500), `AC.Plotter` canvas renderer (auto-scale Y, time X, per-series colors, legend with live values, rAF-throttled, ~30fps). Serial panel gains a Monitor/Plotter toggle, Pause/Resume, Clear, CSV export; serial chunks are parsed line-by-line into the plotter (even while hidden). Tests: settings-test S (13) + e2e plotter                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 6     | T6.4 BOM/netlist/check circuit       | DONE          | `AC.inspectCircuit` in netlist.js returns grouped BOM (qty + property values), labeled nets with reference-designator endpoints, and warnings (floating parts, LED without series resistor). Inspector modal shows Checks/BOM/Nets, clickable warnings select the part + open Properties, Export BOM (CSV) and Export netlist (JSON). Opened from the command palette. Tests: circuit-test L (7) + e2e inspect                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 6     | T6.5 Wiring UX improvements          | DONE (6.5a,b) | Right-click context menu on parts (Rotate/Duplicate/Copy/Delete) and wires (Flip elbow/Next colour/Delete) plus background Paste, positioned and clamped to the viewport, closes on outside click/Escape; `canvas.copySelection`/`pasteSelection` with cascading clipboard; `Ctrl+C`/`Ctrl+V` shortcuts; wire colour cycling. Bend-point dragging & minimap (6.5c/6.5d) deferred — L-effort canvas rewrites, existing bend-via-drag preserved. Tests: e2e wiring                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 6     | T6.6 Onboarding tour                 | DONE          | Lightweight spotlight overlay (`.tour-spot` + card) with 5 steps (palette, workbench, run, code, panels); Next/Skip/Escape; `TOUR_KEY` first-run flag auto-starts only when not `navigator.webdriver` (keeps Playwright deterministic); “Take a guided tour” button in Help + command-palette entry replay it; reduced-motion disables transitions. Tests: e2e tour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 6     | T6.7 i18n                            | DONE          | `js/i18n.js` en+fr dictionaries, `AC.i18n.{t,setLanguage,getLanguage,apply}`, English fallback; `data-i18n` on topbar/tabs; Language selector in Settings→Appearance; `settings.language` persists, `<html lang>` updates; identifiers/Arduino API untranslated. Tests: settings-test T (9) + e2e i18n                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 6     | T6.8 Example thumbnails              | DONE          | `AC.makeCircuitThumbnail` in core.js builds a neutral SVG (part bounding boxes from `AC.partBox`, auto-fitted viewBox); examples modal renders a preview per card, cached in `_exampleThumbs` on first build, with icon fallback if rendering fails; no layout shift (fixed 92px thumb). Tests: circuit-test M (5) + e2e thumbnails                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 7     | T7.1 Palette debounce/cache          | DONE          | Search input debounced 120ms (`AC.debounce`); `paletteThumb` caches markup per type in `_thumbCache` Map so rebuilds skip `draw()`; `content-visibility` on groups. Tests: e2e smoke/palette green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 7     | T7.2 Editor highlight optimization   | DONE          | `refresh()` coalesces into one rAF; `_doRefresh` skips highlight when text unchanged and rebuilds gutter only when line count changes; `setValue` refreshes synchronously. No behavior change (lexer tests green)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 7     | T7.3 CSS containment                 | DONE          | `.palette-group { content-visibility:auto; contain-intrinsic-size:220px }`, `.panel { contain:layout paint }` (`.part` containment skipped to avoid clipping popovers/shadows)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 7     | T7.4 Performance mode                | DONE          | `settings.performanceMode` → `data-perf` on `<html>`; hides smoke/embers/flame, drops `.part` drop-shadow filter and stage gradient; Settings→Simulation toggle; persisted, reset-aware. Tests: settings-test A (2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 7     | T7.5 Artwork loading strategy        | DONE          | Decision documented: keep `js/parts-art.js` inlined (~585 KB) for `file://`, rely on `defer` + HTTP compression (see docs/artwork.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 8     | T8.1 PWA manifest + service worker   | DONE          | `manifest.webmanifest` + SVG maskable icons (192/512); `sw.js` cache-first w/ network refresh, skipWaiting/clients.claim, per-URL cache.add; registered only on http(s) & not under webdriver; favicon/theme-color/referrer meta added                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 8     | T8.2 Security headers/CSP            | DONE          | Added `object-src 'none'`, `base-uri 'self'` to meta CSP; `form-action`/`frame-ancestors` documented as server-header-only (meta-ignored). Smoke e2e asserts zero CSP violations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 8     | T8.3 Production build                | DONE          | `tools/build.js` (pure Node, no deps) concatenates scripts in load order + stylesheets into `dist/`, copies manifest/sw/icons, rewrites index.html; `npm run build` / `serve:dist`; verified dist loads with no page errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 8     | T8.4 Cache busting                   | DONE          | Content-hashed bundle names; deploy doc prescribes immutable for hashed assets, no-cache for index/sw; SW CACHE version to bump on asset changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 8     | T8.5 Deployment docs                 | DONE          | `docs/deploy.md`: file:// vs hosted, build, required headers, caching, PWA; plus `docs/artwork.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 9     | T9.1 Test expansion                  | DONE          | Theme resolution, splitter clamping, settings & project round-trips, palette fuzzy filter, plotter parsing and more are covered; `npm test` is the single entry point (40/76/191/215)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 9     | T9.2 Visual regression               | DONE          | Playwright `toHaveScreenshot` baselines (main light/dark, examples modal) in `tests/screenshots/`, `maxDiffPixelRatio` threshold, stable across reruns; update via `--update-snapshots`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 9     | T9.3 Accessibility audit             | DONE          | axe-core (`@axe-core/playwright`) e2e fails on serious/critical on main + Settings; fixed tablist children, separator `aria-valuenow`, invalid `aria-expanded`; limitations in `docs/a11y.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9     | T9.4 Manual QA matrix                | DONE          | `docs/qa.md` matrix: browsers, widths, themes, modes, states, plus load/core/states/panels/a11y/perf/theme checklists and a sign-off grid                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9     | T9.5 Release checklist               | DONE          | Version bumped to 1.1.0; `CHANGELOG.md` 1.1.0 section; README features/shortcuts/build docs; `npm test`, lint (clean), `npm run build`, and 14 Playwright e2e all pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 10    | T10.1 Schematic engine               | DONE          | Auto-layout schematic: `js/schematic.js` symbol library (IEEE symbols, consistent pin anchors, full leads) + `js/schematic-layout.js` flow placement, channel-based orthogonal net routing (no stacked trunks), junction dots, GND/VCC flags, netlist-accurate. Rendered in `#layerSch`; symbols selectable; auto-fit; round-trips with breadboard view. Tests: circuit-test N (11) + e2e schematic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 11    | 11.1 Component fidelity              | DONE          | LED/RGB burn at per-colour continuous forward-current limits (red/orange/yellow 50 mA, green/cyan/pink 30 mA, blue/purple/white 25 mA) instead of only when no resistor is present; LED panel gains a hue slider + hex field + live Vf/wavelength/max-current readout; battery gains a charge slider (alkaline discharge curve) + voltage presets + charge bar; multimeter warns when a voltmeter is wired in series or an ammeter across the supply; Arduino Uno output pins burn out above the ATmega328P's 40 mA absolute maximum (bare LED, short to ground/rail, or too-small resistor), stop driving their net, and raise a board error that clears on rebuild; plus the chip-total 200 mA VCC/GND budget and the ~500 mA 5 V rail budget, both surfaced as live "used / limit" meters in the circuit inspector. Tests: components-test W (15) + X (16) + e2e parts-panel (2) |

### 0.7 Recommended fast path

If you want visible results quickly, do these first, in order:

`T0.1 → T0.2 → T5.3 → T1.1 → T1.2 → T1.3 → T1.6 → T1.5 → T2.1 → T3.1 → T3.2 → T3.3 → T4.1 → T4.2 → T5.1 → T5.2a + T5.2e`

That gives you: a verified baseline, a versioned settings store, accessibility fixes, a real dark/system theme, resizable panels, and the settings shell with Appearance/Panels controls.

### 0.8 Authoritative execution order

> **This order supersedes the phase numbering wherever they differ.** The phase numbers group tasks by topic. The list below is the actual sequence to follow, top to bottom.

**Why this order:** safety net first; storage schema before features that add settings; accessibility before visual redesign; design tokens before themes; themes before canvas polish and theme QA; feature keys before the settings UI; settings before product features; performance and delivery after features stabilize; QA and release last.

#### Batch 0 — Safety net and foundations (1–14)

| #   | Task | Purpose                                     |
| --- | ---- | ------------------------------------------- |
| 1   | T0.1 | Verify baseline and record test status      |
| 2   | T0.2 | Add `package.json` and test scripts         |
| 3   | T0.3 | Add editor/repository config files          |
| 4   | T0.5 | Add CI running the Node suites              |
| 5   | T0.6 | Add Playwright smoke test before UI changes |
| 6   | T0.4 | Add `defer` and a permissive baseline CSP   |
| 7   | T5.3 | Version settings to v2 and migrate storage  |
| 8   | T1.1 | Focus-visible styles and contrast fixes     |
| 9   | T1.2 | Load fonts or remove font names             |
| 10  | T1.3 | Dynamic viewport units and safe areas       |
| 11  | T1.6 | Keyboard activation in the parts palette    |
| 12  | T1.4 | ARIA live regions and roles                 |
| 13  | T1.7 | Global reduced-motion support               |
| 14  | T1.5 | Native `<dialog>` modals                    |

#### Batch 1 — Design system, theme, and density (15–24)

| #   | Task | Purpose                                           |
| --- | ---- | ------------------------------------------------- |
| 15  | T2.1 | Tokenize colors, spacing, and radii               |
| 16  | T2.2 | Unify control heights                             |
| 17  | T2.5 | Density mode: CSS + setting key (control in T5.2) |
| 18  | T3.1 | Theme infrastructure and no-flash init            |
| 19  | T3.2 | Dark theme tokens and component audit             |
| 20  | T3.3 | Theme toggle, system mode, persistence            |
| 21  | T3.5 | Editor theme: CSS + setting key (control in T5.2) |
| 22  | T3.4 | High-contrast theme                               |
| 23  | T2.4 | Canvas workbench/mat polish in both themes        |
| 24  | T3.6 | Theme QA matrix                                   |

#### Batch 2 — Panel workflow (25–29)

| #   | Task | Purpose                                   |
| --- | ---- | ----------------------------------------- |
| 25  | T4.1 | Splitter markup and CSS                   |
| 26  | T4.2 | Splitter dragging, keyboard, persistence  |
| 27  | T4.3 | Layout presets and panel shortcuts        |
| 28  | T4.4 | Tab ARIA and keyboard navigation          |
| 29  | T4.5 | Mobile drawer backdrop and focus handling |

#### Batch 3 — Settings and project (30–34)

| #   | Task | Purpose                                        |
| --- | ---- | ---------------------------------------------- |
| 30  | T5.1 | Settings dialog shell                          |
| 31  | T2.3 | Topbar overflow and settings gear (needs T5.1) |
| 32  | T5.2 | Settings sections (split into T5.2a–T5.2f)     |
| 33  | T5.4 | Project-level settings                         |
| 34  | T5.5 | Settings export/import/reset                   |

#### Batch 4 — Product UX and quick performance wins (35–44)

| #   | Task | Purpose                                        |
| --- | ---- | ---------------------------------------------- |
| 35  | T7.1 | Debounce palette search and cache thumbnails   |
| 36  | T7.3 | CSS containment and content visibility         |
| 37  | T6.1 | Command palette                                |
| 38  | T6.2 | Multi-project library (split into T6.2a–T6.2c) |
| 39  | T6.4 | BOM, netlist, and “check circuit”              |
| 40  | T6.3 | Serial plotter (split into T6.3a–T6.3c)        |
| 41  | T6.5 | Wiring UX improvements                         |
| 42  | T6.8 | Example thumbnails                             |
| 43  | T6.6 | Onboarding tour                                |
| 44  | T6.7 | i18n foundation                                |

#### Batch 5 — Performance, security, and delivery (45–52)

| #   | Task | Purpose                           |
| --- | ---- | --------------------------------- |
| 45  | T7.2 | Optimize editor highlighting      |
| 46  | T7.4 | Performance mode                  |
| 47  | T7.5 | Document artwork loading strategy |
| 48  | T8.2 | Harden CSP and security headers   |
| 49  | T8.1 | PWA manifest and service worker   |
| 50  | T8.3 | Production build                  |
| 51  | T8.4 | Cache busting                     |
| 52  | T8.5 | Deployment documentation          |

#### Batch 6 — QA and release (53–57)

| #   | Task | Purpose                        |
| --- | ---- | ------------------------------ |
| 53  | T9.1 | Expand automated test coverage |
| 54  | T9.2 | Visual regression coverage     |
| 55  | T9.3 | Accessibility audit            |
| 56  | T9.4 | Manual QA matrix               |
| 57  | T9.5 | Release checklist              |

#### Dependency corrections made by this order

- **T5.3 moves to #7**, before any feature that adds a settings key. Use `circuitlab:v2` from that point on. The T3.1 theme snippet must read v2 (with a v1 fallback). Export/import is deferred to T5.5.
- **T2.5 and T3.5 implement their CSS and setting key first**; their controls are added in T5.2. Do not block on the settings UI.
- **T2.3 moves after T5.1**, so the new gear button opens a real dialog instead of a placeholder.
- **T8.2 moves after T3.1**, so the CSP is written with knowledge of the inline theme-init script.
- **T3.6 moves after T2.4 and T2.5**, so theme QA covers the final canvas treatment and density.
- **T7.1 and T7.3 move before the product features**, so the palette stays fast as more parts and commands are added.
- **T9.2 and T9.3 run after Batch 3**, once themes, panels, and settings are stable enough to baseline.

#### Milestones and stop points

| Milestone             | Tasks | Result                                                              |
| --------------------- | ----- | ------------------------------------------------------------------- |
| **M1 — Foundation**   | 1–14  | Safe baseline, settings schema, accessibility fixes, native dialogs |
| **M2 — Modern UI**    | 15–24 | Design tokens, dark/system/high-contrast themes, density, theme QA  |
| **M3 — Workspace**    | 25–29 | Resizable panels, layout presets, tab/mobile accessibility          |
| **M4 — Configurable** | 30–34 | Settings UI, project metadata, settings import/export               |
| **M5 — Product**      | 35–44 | Command palette, project library, plotter, BOM, wiring UX, i18n     |
| **M6 — Production**   | 45–52 | Performance, security, PWA, build, deployment                       |
| **M7 — Release**      | 53–57 | Tests, visual regression, a11y audit, QA, release                   |

Good stopping points: after **#14** (safe but visually unchanged), after **#24** (modern look), and after **#34** (complete workspace + settings). If you stop after #34, the app is already a coherent, shippable improvement.

#### Large tasks to split before starting

These are marked L in the plan and should be split so each piece is one reviewable change:

- **T5.2** → `T5.2a` Appearance, `T5.2b` Editor, `T5.2c` Simulation, `T5.2d` Canvas, `T5.2e` Panels, `T5.2f` Storage.
- **T6.2** → `T6.2a` IndexedDB layer, `T6.2b` Projects modal, `T6.2c` migration + thumbnails.
- **T6.3** → `T6.3a` parser + ring buffer, `T6.3b` canvas renderer, `T6.3c` controls + CSV export.
- **T6.5** → `T6.5a` context menu, `T6.5b` multi-select + copy/paste, `T6.5c` draggable bend points, `T6.5d` minimap.
- **T9.1** → add tests with each feature; use T9.1 only for gaps found at the end.

#### Parallelization notes

If more than one agent/developer is available:

- After Batch 0, `T0.3`, `T0.5`, and `T0.6` can run alongside `T1.x`.
- After Batch 3, `T6.3`, `T6.4`, `T6.5`, and `T6.8` are independent enough to run in parallel.
- `T9.2` and `T9.3` can run in parallel after Batch 3.
- Never parallelize tasks that edit the same file (`css/app.css`, `js/app.js`, `index.html`) without coordinating merge order.

---

# Phase 0 — Baseline and developer tooling

## T0.1 — Verify baseline and create a safety net

**Priority:** P0 · **Effort:** S · **Depends on:** none

**Goal:** Confirm the project is healthy before changes.

**Steps**

1. Run all three test suites and record the output.
2. Open `index.html` from `file://` and via `npx serve .`.
3. Check the browser console for errors.
4. Take a screenshot of the current UI at 1440 px and 390 px.
5. Create `docs/baseline.md` with the test counts, browser versions, and screenshots list.

**Acceptance**

- [x] 295 tests pass.
- [x] App loads from `file://`.
- [x] App loads from HTTP.
- [x] Baseline notes committed.

---

## T0.2 — Add `package.json` and scripts

**Priority:** P1 · **Effort:** S · **Depends on:** T0.1

**Goal:** One command for tests and a place for dev tooling.

**Create `package.json`**

```json
{
  "name": "circuitlab",
  "version": "1.0.0",
  "private": true,
  "description": "Static Arduino circuit simulator",
  "scripts": {
    "serve": "npx serve .",
    "test": "node tests/interp-test.js && node tests/circuit-test.js && node tests/components-test.js",
    "test:interp": "node tests/interp-test.js",
    "test:circuit": "node tests/circuit-test.js",
    "test:components": "node tests/components-test.js",
    "lint": "eslint js tests tools",
    "format": "prettier --write .",
    "format:check": "prettier --check ."
  },
  "devDependencies": {
    "eslint": "^9.0.0",
    "prettier": "^3.0.0"
  }
}
```

**Notes**

- Do not add a runtime dependency.
- Add a `.prettierrc` with `singleQuote: true`, `printWidth: 110`, `trailingComma: "es5"`.
- Add an ESLint flat config that targets browser globals plus Node globals for `tests/` and `tools/`.
- If ESLint is too noisy on the existing code, start with `eslint:recommended` and disable only the rules that block progress; do not reformat the whole codebase in this task.

**Acceptance**

- [x] `npm test` runs all three suites.
- [x] `npm run format:check` passes or has a documented baseline exception list.
- [x] No runtime dependency added.

---

## T0.3 — Add editor/config files

**Priority:** P1 · **Effort:** S · **Depends on:** T0.2

**Create**

- `.editorconfig`:
  ```ini
  root = true

  [*]
  charset = utf-8
  end_of_line = lf
  insert_final_newline = true
  indent_style = space
  indent_size = 2
  trim_trailing_whitespace = true
  ```
- `.gitignore`: `node_modules/`, `dist/`, `.DS_Store`, `*.log`, `test-results/`, `playwright-report/`.
- `LICENSE`: choose one for the code (the artwork is separately CC BY-SA 3.0).
- `CONTRIBUTING.md`: short setup, test, and PR checklist.
- `CHANGELOG.md`: start with `## Unreleased`.

**Acceptance**

- [x] Files exist and are referenced from `README.md`.
- [x] No license conflict with `assets/ATTRIBUTION.md`.

---

## T0.4 — Add `defer` to scripts and a CSP meta tag

**Priority:** P1 · **Effort:** S · **Depends on:** T0.1

**Goal:** Faster parsing and a safer default.

**Steps**

1. In `index.html`, add `defer` to every classic script at the bottom:
   ```html
   <script src="js/core.js" defer></script>
   ```
   Keep the existing order. `defer` preserves execution order for classic scripts.
2. Add a CSP meta tag in `<head>`:
   ```html
   <meta
     http-equiv="Content-Security-Policy"
     content="default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self';"
   />
   ```
3. Document in `docs/security.md` why `'unsafe-inline'` is currently needed (inline SVG and, later, the theme no-flash script). Replace it with hashes in T8.2.

**Acceptance**

- [x] App still loads from `file://` and HTTP.
- [x] No CSP violations in the console.
- [x] Script order preserved.

---

## T0.5 — Add a CI workflow

**Priority:** P2 · **Effort:** S · **Depends on:** T0.2

**Create `.github/workflows/ci.yml`**

```yaml
name: ci
on:
  push:
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: node tests/interp-test.js
      - run: node tests/circuit-test.js
      - run: node tests/components-test.js
```

**Acceptance**

- [x] Workflow runs on push and PR.
- [x] All three suites pass in CI.

---

## T0.6 — Add a Playwright smoke test

**Priority:** P2 · **Effort:** M · **Depends on:** T0.5

**Goal:** Catch browser-only regressions that Node tests cannot see.

**Steps**

1. Add `@playwright/test` as a dev dependency.
2. Create `tests/e2e/smoke.spec.js`:
   - Load the app via `npx serve .` (use Playwright's `webServer` config).
   - Assert the topbar and canvas are visible.
   - Open Examples, load “Blink”, press Run, wait, assert the status says “Running”.
   - Switch to Serial and assert some output or the serial panel is visible.
   - Take a screenshot for visual review.
3. Add `playwright.config.js` with `webServer: { command: 'npx serve .', port: 3000, reuseExistingServer: true }`.

**Acceptance**

- [x] `npx playwright test` passes.
- [x] Screenshot artifact is produced.
- [x] CI job added or documented as a follow-up.

---

# Phase 1 — Quick accessibility and polish wins

## T1.1 — Add global focus styles and fix low-contrast text

**Priority:** P0 · **Effort:** S · **Depends on:** T0.1

**Files:** `css/app.css`

**Steps**

1. Add near the top of the stylesheet:
   ```css
   :focus-visible {
     outline: 2px solid var(--accent);
     outline-offset: 2px;
   }
   ```
2. Do not remove existing `:focus` box-shadows on inputs; add `:focus-visible` for buttons, links, tabs, palette items, and the canvas tools.
3. Raise `--faint` from `#97a3b6` to a value with at least 4.5:1 contrast on white. Suggested: `#64748b`.
4. Audit `.part-label span`, `.palette-group h4`, `.code-foot`, `.statusbar`, `.save-state`, and `.menu-note` after the change.
5. If `--faint` is used on dark backgrounds later, define a separate `--faint-on-dark` token.

**Acceptance**

- [x] Every interactive element has a visible keyboard focus ring.
- [x] Small text meets 4.5:1 contrast on its background.
- [x] No visual regression in the existing layout.

---

## T1.2 — Load fonts or remove font names

**Priority:** P0 · **Effort:** S · **Depends on:** T0.1

**Files:** `index.html`, `css/app.css`, optional `assets/fonts/`

**Current problem:** `--sans` names Inter and `--mono` names JetBrains Mono, but neither is loaded.

**Option A (recommended): self-host**

1. Add `assets/fonts/inter-var.woff2` and `assets/fonts/jetbrains-mono-var.woff2` (SIL/OFL licensed).
2. Add `@font-face` blocks in `css/app.css` with `font-display: swap`.
3. Preload the two files in `<head>`:
   ```html
   <link rel="preload" href="assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin />
   ```
4. Add the font licenses to `assets/ATTRIBUTION.md` or a `assets/fonts/LICENSE` file.

**Option B (simpler): system stack**

- Remove `"Inter"` and `"JetBrains Mono"` from the variables and use a deliberate system stack.

**Acceptance**

- [x] No invisible text while fonts load.
- [x] Fonts work from `file://`.
- [x] Licenses documented.
- [x] Layout does not shift noticeably after font load.

---

## T1.3 — Use dynamic viewport units and safe areas

**Priority:** P0 · **Effort:** S · **Depends on:** T0.1

**Files:** `css/app.css`

**Steps**

1. Replace `100vh` in `.workspace` and mobile drawers with `100dvh`, keeping `100vh` as a fallback:
   ```css
   .workspace {
     height: calc(100vh - 58px - 30px);
     height: calc(100dvh - 58px - 30px);
   }
   ```
2. Add safe-area padding to the topbar, statusbar, and mobile drawers:
   ```css
   .topbar {
     padding-left: max(16px, env(safe-area-inset-left));
   }
   .statusbar {
     padding-bottom: env(safe-area-inset-bottom);
   }
   ```
3. Check the mobile browser chrome (iOS Safari, Android Chrome).

**Acceptance**

- [x] No content hidden behind the browser UI on mobile.
- [x] Desktop layout unchanged.
- [x] Drawers still fit the viewport.

---

## T1.4 — Add ARIA live regions and roles

**Priority:** P0 · **Effort:** S · **Depends on:** T0.1

**Files:** `index.html`, `js/app.js`

**Steps**

1. Add `role="status" aria-live="polite"` to `#toasts`.
2. Add `aria-live="polite"` to `#statusText` and `#saveState`.
3. Add `role="alert"` for error toasts by setting it dynamically in `toast()`.
4. Add `aria-pressed` to the Run button and keep it in sync in `updateRunUI()`.
5. Add `aria-busy="true"` on the stage while the sketch is running, if appropriate.
6. Ensure the serial output region has `aria-live="polite"` only when autoscroll is on; avoid announcing every character. Prefer a throttled announcement or a separate visually hidden status.

**Acceptance**

- [x] Screen readers announce run/stop, save state, errors, and new serial output without flooding.
- [x] No duplicate announcements.

---

## T1.5 — Replace custom modal divs with native `<dialog>`

**Priority:** P1 · **Effort:** M · **Depends on:** T1.4

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Why:** Native dialogs give focus trapping, Escape handling, and a backdrop with less custom code.

**Steps**

1. Change:
   ```html
   <div class="modal-backdrop" id="examplesModal">
     <div class="modal" role="dialog" ...></div>
   </div>
   ```
   to:
   ```html
   <dialog class="modal" id="examplesModal" aria-labelledby="examplesTitle">...</dialog>
   ```
   Remove the `.modal-backdrop` wrapper. Do the same for `#helpModal` and the future settings dialog.
2. Add CSS:
   ```css
   dialog.modal {
     border: 0;
     padding: 0;
     color: var(--ink);
     background: var(--panel);
     border-radius: 16px;
     box-shadow: var(--shadow-lg);
     width: min(920px, calc(100vw - 48px));
     max-height: min(86vh, 880px);
   }
   dialog.modal::backdrop {
     background: rgba(16, 27, 43, 0.45);
     backdrop-filter: blur(3px);
   }
   ```
3. Update `openModal`/`closeModal` to call `showModal()` / `close()`, with a fallback for older browsers.
4. Remove the manual backdrop click handler or replace it with a click check on the dialog's bounds.
5. Keep the existing open/close animations via `[open]` or a class.

**Acceptance**

- [x] Focus moves into the dialog on open and returns to the trigger on close.
- [x] Escape closes the dialog.
- [x] Clicking the backdrop closes it.
- [x] No `role="dialog"` duplication.

---

## T1.6 — Fix keyboard activation of palette parts

**Priority:** P0 · **Effort:** S · **Depends on:** T0.1

**Files:** `js/app.js`

**Problem:** `.part-item` is a `<button>`, but only `pointerdown` is handled (`onPaletteDown`). Pressing Enter/Space does not add the part.

**Steps**

1. In `buildPalette`, add a keyboard/click path:
   ```js
   item.addEventListener('click', (e) => {
     // detail === 0 means keyboard-generated click
     if (e.detail === 0) {
       this.canvas.addPart(type);
       this.closeDrawers();
       this.toast('Added ' + def.name + '.');
     }
   });
   ```
2. Alternatively, add a `keydown` handler for Enter/Space and call `addPart`.
3. Make sure a drag does not also trigger the click path. `pointerdown` already calls `preventDefault`, but test both.
4. Add `aria-label="Add <part name> to the canvas"` to each item.

**Acceptance**

- [x] Tab to a part, press Enter, and the part is added.
- [x] Drag-and-drop still works.
- [x] No duplicate part on a single activation.

---

## T1.7 — Extend reduced-motion support

**Priority:** P1 · **Effort:** S · **Depends on:** T0.1

**Files:** `css/app.css`

**Steps**

1. Add a global block:
   ```css
   @media (prefers-reduced-motion: reduce) {
     *,
     *::before,
     *::after {
       animation-duration: 0.001ms !important;
       animation-iteration-count: 1 !important;
       transition-duration: 0.001ms !important;
       scroll-behavior: auto !important;
     }
   }
   ```
2. Keep the existing burn/fault overrides; they are more specific and should remain.
3. Add a `reduceMotion` setting later in T5.2 that applies a `data-reduce-motion="true"` attribute for users who want it without an OS setting.

**Acceptance**

- [x] OS reduced-motion disables pulse, toast, modal, and chip animations.
- [x] Burn/fault overlays remain understandable without motion.

---

# Phase 2 — General appearance and design system

## T2.1 — Tokenize hard-coded colors, spacing, and radii

**Priority:** P1 · **Effort:** L · **Depends on:** T1.1

**Files:** `css/app.css`

**Goal:** Make themes and density modes possible without hunting for hex values.

**Steps**

1. Extend `:root` with:
   ```css
   --space-1: 4px;
   --space-2: 6px;
   --space-3: 8px;
   --space-4: 12px;
   --space-5: 16px;
   --space-6: 20px;
   --space-7: 24px;
   --radius-sm: 6px;
   --radius-md: 8px;
   --radius-lg: 10px;
   --radius-xl: 16px;
   --panel-raised: #ffffff;
   --panel-hover: #f2f5f9;
   --panel-sunken: #f8fafc;
   --stage-bg: #f6f8fc;
   --grid-dot: #d5ddea;
   --grid-line: #d7dee8;
   --selection: #bfe6e0;
   --focus-ring: var(--accent);
   ```
2. Replace hard-coded values in the chrome first: topbar, palette, side panel, tabs, menus, modals, toasts, statusbar, buttons, inputs, scrollbars.
3. Leave the artwork and physics-related SVG colors for T3.2; they need their own audit.
4. Do not change the visual result in this task. It is a pure refactor. Compare screenshots before/after.

**Acceptance**

- [x] No visual change in light mode.
- [x] New tokens are used by the main chrome.
- [x] Tests pass.

---

## T2.2 — Unify control heights and button styles

**Priority:** P2 · **Effort:** S · **Depends on:** T2.1

**Files:** `css/app.css`

**Current inconsistency:** 34 px buttons, 28 px small buttons, 38 px Run, 32 px inputs, 30 px speed select.

**Steps**

1. Define:
   ```css
   --control-sm: 28px;
   --control-md: 32px;
   --control-lg: 38px;
   ```
2. Use `--control-md` for standard inputs and buttons; keep Run at `--control-lg`.
3. Make `.icon-btn`, `.btn`, `.search input`, `.prop-row input`, and `.serial-input input` consistent.
4. Add a compact variant via `[data-density="compact"]` (implemented in T2.5).

**Acceptance**

- [x] Controls align on the same baseline in the topbar, properties, and serial panels.
- [x] No clipped text.
- [x] Mobile layout still fits.

---

## T2.3 — Reduce topbar clutter with an overflow menu

**Priority:** P1 · **Effort:** M · **Depends on:** T2.1, T5.1 (the settings gear must open a real dialog)

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Problem:** At `max-width: 1230px` the topbar is crowded; Examples/Save/undo/redo/menu/speed/Run compete for space.

**Steps**

1. Add a `#topbarOverflow` menu or reuse `#menu`.
2. At `max-width: 1230px`, hide `#examplesBtn` and `#saveBtn` from the topbar and show them in the overflow menu.
3. Keep Run, undo/redo, and the menu visible at all widths.
4. Add a settings gear button (opens the T5.1 settings dialog) next to the menu.
5. Add tooltips with `title` or a small custom tooltip.

**Acceptance**

- [x] No topbar overflow at 1040 px and 860 px.
- [x] All actions remain reachable.
- [x] Keyboard order is logical.

---

## T2.4 — Add a workbench/mat treatment to the canvas

**Priority:** P2 · **Effort:** M · **Depends on:** T2.1

**Files:** `css/app.css`, `index.html`

**Goal:** Make the breadboard artwork feel physical rather than floating on a flat background.

**Steps**

1. Add a subtle radial gradient or vignette to `.stage`:
   ```css
   .stage {
     background: radial-gradient(1200px 700px at 50% 40%, #ffffff 0%, var(--stage-bg) 70%);
   }
   ```
2. Add a soft shadow behind the breadboard/parts. Prefer a CSS `filter: drop-shadow()` on `.part` or a dedicated backdrop element so wires stay crisp.
3. Keep the dot grid visible but lower contrast.
4. Ensure the schematic mode keeps its own cleaner background.
5. Test with the largest breadboard and the Arduino Uno.

**Acceptance**

- [x] Parts remain readable.
- [x] Wires and pins remain crisp.
- [x] Schematic mode still looks like a schematic.
- [x] Performance is unchanged.

---

## T2.5 — Add a density mode

**Priority:** P2 · **Effort:** M · **Depends on:** T2.1, T5.3 (feature + setting key first; the control is added in T5.2)

**Files:** `css/app.css`, `js/app.js`, `index.html`

**Steps**

1. Add `[data-density="comfortable"]` (default) and `[data-density="compact"]` on `<html>`.
2. Compact mode reduces topbar height, panel padding, palette row height, and editor line height.
3. Add the `density` setting key now; the control is added in T5.2a (Appearance).
4. Persist it in settings.

**Acceptance**

- [x] Compact mode fits more content without clipping.
- [x] All controls remain usable at 860 px.
- [x] Default look is unchanged.

---

# Phase 3 — Themes

## T3.1 — Add theme infrastructure

**Priority:** P1 · **Effort:** M · **Depends on:** T2.1

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Goal:** A theme switch that works without a flash of the wrong theme.

**Steps**

1. Add a small inline script in `<head>` **before** the stylesheet:
   ```html
   <script>
     (function () {
       try {
         var raw = localStorage.getItem('circuitlab:v2') || localStorage.getItem('circuitlab:v1');
         var data = raw ? JSON.parse(raw) : {};
         var theme = (data.settings && data.settings.theme) || 'system';
         var dark =
           theme === 'dark' ||
           (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
         document.documentElement.dataset.theme = dark ? 'dark' : 'light';
       } catch (e) {}
     })();
   </script>
   ```
2. Add `color-scheme: light` to `:root` and `color-scheme: dark` to the dark theme.
3. Add `[data-theme="dark"]` tokens (see T3.2).
4. Add a `theme` key to the settings object and persist it.
5. Listen to `matchMedia('(prefers-color-scheme: dark)')` changes when the setting is `system`.
6. Add a `data-theme` transition on `body` only if `prefers-reduced-motion` is not set.

**Acceptance**

- [x] No flash of light theme on reload.
- [x] Theme persists.
- [x] System changes are picked up live.
- [x] `file://` works.

---

## T3.2 — Implement the dark theme

**Priority:** P1 · **Effort:** L · **Depends on:** T3.1

**Files:** `css/app.css`, `index.html`

**Recommended model:** dark chrome + light “paper” canvas. The Fritzing artwork is light-oriented; darkening it looks muddy.

**Add dark tokens**

```css
:root[data-theme='dark'] {
  color-scheme: dark;
  --bg: #0b1220;
  --panel: #111a2b;
  --panel-soft: #0f172a;
  --panel-raised: #16223a;
  --panel-hover: #1a2944;
  --panel-sunken: #0d1524;
  --line: #22304a;
  --line-strong: #2e4060;
  --ink: #e8eef7;
  --ink-soft: #c3cede;
  --muted: #93a2b8;
  --faint: #7b8aa3;
  --accent: #2dd4bf;
  --accent-strong: #5eead4;
  --accent-soft: #0f2f2c;
  --accent-line: #1d5b55;
  --warn: #fbbf24;
  --danger: #fb7185;
  --code-bg: #0d1524;
  --stage-bg: #0a101c;
  --grid-dot: #1e2b40;
  --grid-line: #1b2740;
  --selection: #134e4a;
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.4);
  --shadow-md: 0 8px 24px rgba(0, 0, 0, 0.45);
  --shadow-lg: 0 26px 60px rgba(0, 0, 0, 0.6);
}
```

**Audit checklist**

- [x] Topbar, brand, project name, save state.
- [x] Undo/redo, Examples, Save, menu, speed, Run.
- [x] Palette search, group headings, part rows, thumbnails, footer.
- [x] Stage chips, hint, zoom controls.
- [x] Side tabs, editor head, gutter, code, footer.
- [x] Serial panel (already dark; align its colors with the new palette).
- [x] Properties: headings, inputs, sliders, pin rows, notes, meter LCD.
- [x] Modals, menus, toasts, statusbar.
- [x] Scrollbars.
- [x] SVG `#dotPattern`, `#schGrid`, `#lcdSheen`, `#glowSoft`.
- [x] Selection outline, wire halo, pin states, fault/burn overlays.
- [x] Disabled states and hover states.

**Canvas rules**

- Keep the canvas mat light (`#f7f9fc` or a warm paper tone) in dark mode, or add a “dim canvas” option.
- Increase wire contrast with a subtle outline or glow if needed.
- Do not apply a global `filter: invert()` to artwork.

**Acceptance**

- [x] All chrome is legible in dark mode.
- [x] No white flashes or white panels.
- [x] Text contrast is at least 4.5:1 for body text.
- [x] The canvas remains usable and attractive.
- [x] Light mode is unchanged.

---

## T3.3 — Add the theme toggle, system mode, and persistence

**Priority:** P1 · **Effort:** S · **Depends on:** T3.2

**Files:** `index.html`, `js/app.js`, `css/app.css`

**Steps**

1. Add a sun/moon icon button in the topbar or menu.
2. Clicking cycles `system → light → dark` or opens a small menu with the three options.
3. Show the current mode in the button tooltip.
4. Persist `settings.theme`.
5. Update `document.documentElement.dataset.theme`.
6. When the OS theme changes and the mode is `system`, update the theme live.
7. Add a `theme` command to the future command palette (T6.1).

**Acceptance**

- [x] Toggle works with mouse and keyboard.
- [x] Setting survives reload.
- [x] System mode reacts to OS changes.
- [x] No flash on reload.

---

## T3.4 — Add a high-contrast theme

**Priority:** P3 · **Effort:** M · **Depends on:** T3.2

**Files:** `css/app.css`, `index.html`

**Goal:** A classroom/projector-friendly theme.

**Steps**

1. Add `[data-theme="contrast"]` with near-black background, white text, and strong accent.
2. Increase border widths and focus ring thickness.
3. Disable subtle shadows and gradients.
4. Add the option to the theme menu.
5. Verify all states (hover, active, disabled, error).

**Acceptance**

- [x] Text contrast is at least 7:1 where possible.
- [x] Focus is unmistakable.
- [x] Color is not the only signal for wires or states.

---

## T3.5 — Add an independent editor theme

**Priority:** P3 · **Effort:** M · **Depends on:** T3.2

**Files:** `css/app.css`, `js/app.js`, `js/editor.js`

**Goal:** The code editor can stay light while the app chrome is dark, or match it.

**Steps**

1. Add `settings.editorTheme`: `auto | light | dark`.
2. Add `.editor-dark` overrides for `.editor-wrap`, `.gutter`, `.editor-highlight`, token colors, selection, and error line.
3. Keep the textarea transparent/caret visible in both themes.
4. Add the `editorTheme` setting key now; the control is added in T5.2b (Editor).
5. Ensure syntax token colors meet contrast.

**Acceptance**

- [x] Editor is readable in both themes.
- [x] Selection and caret are visible.
- [x] Error markers are visible.

---

## T3.6 — Theme QA matrix

**Priority:** P2 · **Effort:** S · **Depends on:** T2.4, T2.5, T3.2–T3.5

**Steps**

1. Test every panel, modal, menu, toast, and state in light/dark/high-contrast.
2. Test at 1440, 1040, 860, and 390 px.
3. Test with keyboard only and with reduced motion.
4. Test `file://` and HTTP.
5. Add screenshots to `docs/theme-qa.md`.

**Acceptance**

- [x] No unreadable text.
- [x] No hard-coded white/black leftovers.
- [x] All themes documented.

---

# Phase 4 — Panel management

## T4.1 — Add splitter markup and CSS

**Priority:** P1 · **Effort:** M · **Depends on:** T2.1

**Files:** `index.html`, `css/app.css`

**Recommended approach:** Keep the existing CSS grid and add absolutely positioned splitters at the panel edges. This is the least invasive change.

**Steps**

1. Add to `.workspace`:
   ```css
   .workspace {
     position: relative;
     --palette-w: 238px;
     --side-w: 432px;
     --splitter-w: 6px;
   }
   ```
2. Replace the fixed grid columns with variables:
   ```css
   .workspace {
     grid-template-columns: var(--palette-w) minmax(0, 1fr) var(--side-w);
   }
   .workspace.palette-hidden {
     grid-template-columns: minmax(0, 1fr) var(--side-w);
   }
   .workspace.side-hidden {
     grid-template-columns: var(--palette-w) minmax(0, 1fr);
   }
   .workspace.palette-hidden.side-hidden {
     grid-template-columns: minmax(0, 1fr);
   }
   ```
3. Add splitter elements inside `.workspace`:
   ```html
   <div
     class="splitter"
     data-splitter="palette"
     role="separator"
     aria-orientation="vertical"
     aria-label="Resize parts panel"
     tabindex="0"
   ></div>
   ```
   Add a second one for `side`.
4. Style them:
   ```css
   .splitter {
     position: absolute;
     top: 0;
     bottom: 0;
     width: var(--splitter-w);
     z-index: 15;
     cursor: col-resize;
     background: transparent;
   }
   .splitter[data-splitter='palette'] {
     left: calc(var(--palette-w) - 3px);
   }
   .splitter[data-splitter='side'] {
     right: calc(var(--side-w) - 3px);
   }
   .splitter::after {
     content: '';
     position: absolute;
     inset: 0 2px;
     background: var(--accent);
     opacity: 0;
     transition: opacity 0.15s;
   }
   .splitter:hover::after,
   .splitter:focus-visible::after {
     opacity: 0.55;
   }
   .workspace.palette-hidden .splitter[data-splitter='palette'],
   .workspace.side-hidden .splitter[data-splitter='side'] {
     display: none;
   }
   @media (max-width: 860px) {
     .splitter {
       display: none;
     }
   }
   ```
5. Update the `@media (max-width: 1230px)` and `1040px` grid overrides to use the variables.

**Acceptance**

- [x] Splitters appear at the panel edges on desktop.
- [x] Hidden panels hide their splitter.
- [x] Mobile drawers are unaffected.

---

## T4.2 — Implement splitter dragging, keyboard, and persistence

**Priority:** P1 · **Effort:** M · **Depends on:** T4.1

**Files:** `js/app.js`, `css/app.css`

**Steps**

1. Add `paletteWidth` and `sideWidth` to settings, with defaults 238 and 432.
2. Apply them on init:
   ```js
   document.documentElement.style.setProperty('--palette-w', this.paletteWidth + 'px');
   ```
3. Add pointer handlers:
   - `pointerdown` captures the splitter, records the start X and start width.
   - `pointermove` computes the new width, clamps it (palette 180–360 px, side 300–640 px), and updates the CSS variable.
   - `pointerup` releases and saves.
   - Use `setPointerCapture` and `touch-action: none`.
4. Add keyboard support:
   - Arrow Left/Right changes the width by 8 px (Shift = 24 px).
   - Home/End jumps to the min/max.
5. Double-click resets to the default width.
6. Persist on pointerup and keyboard change (debounced).
7. Do not allow the stage to become narrower than ~320 px.

**Acceptance**

- [x] Dragging is smooth and does not select text.
- [x] Widths persist across reload.
- [x] Keyboard resizing works.
- [x] Double-click resets.
- [x] Hidden panels and mobile are unaffected.

---

## T4.3 — Add layout presets and panel shortcuts

**Priority:** P2 · **Effort:** M · **Depends on:** T4.2

**Files:** `js/app.js`, `index.html`, `css/app.css`

**Steps**

1. Add a “Layout” section in the menu or settings:
   - **Build:** palette + canvas + side.
   - **Code:** canvas + side, palette hidden.
   - **Debug:** canvas + side on Serial tab, palette hidden.
   - **Focus:** canvas only.
2. Implement as combinations of `paletteHidden` / `sideHidden` and `selectTab`.
3. Add keyboard shortcuts:
   - `Ctrl+B`: toggle palette.
   - `Ctrl+J`: toggle side panel.
   - `Ctrl+Shift+F`: focus canvas (hide both).
4. Add them to the help modal.
5. Persist the last layout.

**Acceptance**

- [x] Presets produce the expected layout.
- [x] Shortcuts do not fire while typing in the editor or an input.
- [x] Help lists the shortcuts.

---

## T4.4 — Improve tab ARIA and keyboard navigation

**Priority:** P2 · **Effort:** S · **Depends on:** T1.4

**Files:** `index.html`, `js/app.js`, `css/app.css`

**Steps**

1. Add `aria-controls` to each `.tab` and `aria-labelledby` to each `.panel`.
2. Add `id` values to tabs and panels.
3. Implement arrow-key navigation between tabs (Left/Right, Home/End).
4. Move focus to the active tab on click.
5. Ensure `aria-selected` is updated.

**Acceptance**

- [x] Tabs are usable with a screen reader.
- [x] Arrow keys switch tabs.
- [x] Focus is visible.

---

## T4.5 — Add a mobile drawer backdrop and focus handling

**Priority:** P2 · **Effort:** M · **Depends on:** T1.5

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Steps**

1. Add a `.drawer-backdrop` element that appears when either drawer is open on `max-width: 860px`.
2. Clicking the backdrop closes the drawers.
3. Add `inert` or `aria-hidden` to the rest of the app while a drawer is open, if practical.
4. Trap focus inside the open drawer.
5. Keep Escape closing the drawers.

**Acceptance**

- [x] Tapping outside closes the drawer.
- [x] Focus does not escape behind the drawer.
- [x] Desktop is unaffected.

---

# Phase 5 — Settings

## T5.1 — Add the settings dialog shell

**Priority:** P1 · **Effort:** M · **Depends on:** T1.5

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Steps**

1. Add a native `<dialog id="settingsModal" class="modal settings-modal">`.
2. Add a header with a title and close button.
3. Add a left navigation column with sections: Appearance, Editor, Simulation, Canvas, Panels, Storage, About.
4. Add a content area and a footer with “Reset to defaults” and “Done”.
5. Add a gear button in the topbar or menu to open it.
6. Use `showModal()` / `close()`.
7. Keep the dialog scrollable on small screens.

**Acceptance**

- [x] Opens and closes with mouse, keyboard, and Escape.
- [x] Focus is trapped.
- [x] Layout works at 390 px.
- [x] No console errors.

---

## T5.2 — Implement settings sections

**Priority:** P1 · **Effort:** L · **Depends on:** T5.1

**Files:** `index.html`, `js/app.js`, `css/app.css`

**Controls to add**

**Appearance**

- Theme: System / Light / Dark / High contrast.
- Density: Comfortable / Compact.
- Reduce motion: on/off.
- Canvas grid: on/off.
- Canvas mat: light / dim.

**Editor**

- Font size: 11–18 px.
- Tab size: 2 / 4.
- Word wrap: on/off.
- Editor theme: Auto / Light / Dark.
- Show line numbers: on/off.

**Simulation**

- Default speed: 0.5× / 1× / 2× / 4×.
- Buzzer volume: 0–100%.
- Pause on error: on/off.
- Show clock: on/off.
- Show pin states: on/off.

**Canvas**

- Snap to grid: on/off.
- Wire style: Jumper / Schematic.
- Auto-color wires: on/off.
- Show pin labels: on/off.

**Panels**

- Palette width, side width.
- Reset layout button.

**Storage**

- Autosave: on/off.
- Autosave delay: 300–3000 ms.
- Export settings.
- Import settings.
- Clear autosaved project.
- Reset all settings.

**Acceptance**

- [ ] Every control is wired to state.
- [ ] Changes apply immediately or on “Apply”, consistently.
- [ ] Settings persist.
- [ ] Reset works.
- [ ] Keyboard accessible.

---

## T5.3 — Version the settings schema and add migration

**Priority:** P1 · **Effort:** M · **Depends on:** T0.1 (executed early, at step #7 of the authoritative order)

**Files:** `js/app.js`

**Steps**

1. Introduce a settings version:
   ```js
   const SETTINGS_VERSION = 2;
   const DEFAULT_SETTINGS = {
     version: SETTINGS_VERSION,
     theme: 'system',
     density: 'comfortable',
     reduceMotion: false,
     paletteWidth: 238,
     sideWidth: 432,
     editorFont: 12.5,
     editorTheme: 'auto',
     tabSize: 2,
     wordWrap: false,
     lineNumbers: true,
     speed: 1,
     muted: false,
     volume: 60,
     pauseOnError: false,
     showClock: true,
     showPinStates: true,
     grid: true,
     snap: true,
     autoColorWires: true,
     showPinLabels: false,
     autosave: true,
     autosaveDelay: 700,
     language: 'en',
   };
   ```
2. Keep existing keys (`speed`, `muted`, `tab`, `paletteHidden`, `sideHidden`, `schematic`) for compatibility.
3. Migrate from `circuitlab:v1` on load. Do not delete the old key until the migration succeeds.
4. Consider writing to `circuitlab:v2` and keeping a one-time migration from v1.
5. Handle corrupt JSON and quota errors gracefully with a toast.

**Acceptance**

- [x] Existing users keep their project and settings.
- [x] Corrupt storage does not break startup.
- [x] New defaults apply when a key is missing.
- [x] Export/import is verified later in T5.5 (do not block this task on it).

---

## T5.4 — Add project-level settings

**Priority:** P2 · **Effort:** M · **Depends on:** T5.1

**Files:** `js/app.js`, `index.html`

**Goal:** Make the project feel like a real project, not just a circuit.

**Add a “Project” section or dialog**

- Name (already exists in the topbar).
- Description.
- Board: Arduino Uno R3 (only option for now, but keep the field).
- CPU clock: 16 MHz (display only).
- Default serial baud: 9600.
- Tags.
- Created/updated timestamps.

**Steps**

1. Add the fields to the project object.
2. Sanitize them on load.
3. Show the board and baud in the status bar or properties.
4. Do not break the existing exported JSON; add fields as optional.

**Acceptance**

- [ ] Project metadata persists and exports.
- [ ] Older project files still open.
- [ ] No simulator behavior change.

---

## T5.5 — Add settings export/import and reset

**Priority:** P2 · **Effort:** S · **Depends on:** T5.3

**Files:** `js/app.js`

**Steps**

1. Export settings as JSON:
   ```json
   { "type": "circuitlab-settings", "version": 2, "settings": { ... } }
   ```
2. Import with validation and a confirmation.
3. Reset to defaults with a confirmation.
4. Clear autosaved project separately from resetting settings.
5. Toast on success/failure.

**Acceptance**

- [ ] Export downloads a valid file.
- [ ] Import applies settings and persists.
- [ ] Reset restores defaults.
- [ ] Invalid files are rejected with a clear message.

---

# Phase 6 — Product and UX improvements

## T6.1 — Add a command palette

**Priority:** P2 · **Effort:** M · **Depends on:** T5.1

**Files:** `index.html`, `css/app.css`, `js/app.js`

**Steps**

1. Add `Ctrl+K` / `Cmd+K` to open a command palette dialog.
2. Commands:
   - Add part (search catalog).
   - Load example.
   - Run / stop.
   - Toggle theme.
   - Toggle palette / side panel.
   - Fit canvas.
   - Open settings.
   - Save / download / open project.
3. Implement fuzzy search and keyboard navigation (Up/Down/Enter/Escape).
4. Show category labels and shortcuts.
5. Ensure `Ctrl+K` works even when the editor is focused, unless it conflicts with an editor shortcut.

**Acceptance**

- [ ] Opens from anywhere.
- [ ] Search and keyboard navigation work.
- [ ] Commands execute correctly.
- [ ] No conflict with the editor.

---

## T6.2 — Add a multi-project library

**Priority:** P2 · **Effort:** L · **Depends on:** T5.3

**Files:** `js/app.js`, new `js/projects.js`, `index.html`, `css/app.css`

**Goal:** Replace the single-project limitation.

**Steps**

1. Create an IndexedDB database `circuitlab` with an object store `projects` (`keyPath: "id"`, index on `updatedAt`).
2. Functions: `list()`, `get(id)`, `put(project)`, `remove(id)`, `duplicate(id)`.
3. Add a “Projects” modal with:
   - Grid/list of projects with name, updated date, parts count, and thumbnail.
   - New, open, duplicate, rename, delete, export.
4. Store a thumbnail as an SVG string serialized from `#scene`, or a lightweight generated preview. Avoid heavy rasterization.
5. Migrate the current `localStorage` project into IndexedDB on first run.
6. Keep `localStorage` for settings only.
7. Handle quota errors with a clear message.

**Acceptance**

- [ ] Create/open/duplicate/rename/delete work.
- [ ] Projects persist across reload.
- [ ] Existing autosave project is migrated.
- [ ] Export/import still work.
- [ ] No data loss on quota errors.

---

## T6.3 — Add a serial plotter

**Priority:** P2 · **Effort:** L · **Depends on:** T1.4

**Files:** `index.html`, `css/app.css`, new `js/plotter.js`, `js/app.js`

**Goal:** Visualize numeric serial output for teaching and debugging.

**Steps**

1. Add a “Plotter” view in the Serial panel (tab or toggle).
2. Parse numeric values from each serial line. Support:
   - Comma-separated values: `1,2,3`.
   - `label:value` pairs.
3. Maintain a ring buffer (e.g. 500 samples).
4. Draw on a `<canvas>` with:
   - Auto-scaling Y axis.
   - Time X axis.
   - One color per series.
   - Legend with current values.
5. Add Pause, Clear, and Export CSV.
6. Do not plot while the panel is hidden unless needed; throttle to ~30 fps.

**Acceptance**

- [ ] Numeric output plots correctly.
- [ ] Multiple series work.
- [ ] Pause/clear/export work.
- [ ] No performance regression when not plotting.

---

## T6.4 — Add BOM, netlist, and “check circuit”

**Priority:** P2 · **Effort:** M · **Depends on:** T5.1

**Files:** `js/app.js`, `js/netlist.js`, `index.html`, `css/app.css`

**Steps**

1. Add a “Circuit” or “Inspect” tab/section with:
   - Parts list (type, quantity, properties).
   - Net list (connected pins, nets).
   - Warnings (short, floating pin, missing resistor, reversed part).
2. Make warnings clickable: selecting one highlights the part/net on the canvas.
3. Add “Export BOM (CSV)” and “Export netlist (JSON)”.
4. Reuse the simulator’s existing warning data where possible.

**Acceptance**

- [ ] BOM matches the canvas.
- [ ] Netlist matches `js/netlist.js`.
- [ ] Clicking a warning selects/highlights the relevant part.
- [ ] Export files are valid.

---

## T6.5 — Improve wiring UX

**Priority:** P3 · **Effort:** L · **Depends on:** T4.3

**Files:** `js/canvas.js`, `js/app.js`, `css/app.css`

**Features**

- Draggable bend points for wires.
- Right-click context menu for parts and wires (rotate, delete, duplicate, color).
- Copy/paste and multi-select (Shift-click, marquee).
- Align/distribute selected parts.
- Minimap for large circuits.
- Optional “snap to grid” toggle.
- Show wire color names in the properties panel.

**Acceptance**

- [ ] Existing wiring behavior is preserved.
- [ ] New interactions are discoverable and documented.
- [ ] Undo/redo covers new actions.
- [ ] Tests still pass.

---

## T6.6 — Add an onboarding tour

**Priority:** P3 · **Effort:** M · **Depends on:** T1.5

**Files:** `js/app.js`, `index.html`, `css/app.css`

**Steps**

1. Show a first-run tour only if `localStorage` has no `tourDone` flag.
2. Steps:
   - Palette: drag a part.
   - Canvas: move/rotate.
   - Wiring: drag pin to pin.
   - Run: press Run.
   - Code: edit the sketch.
3. Use a lightweight overlay with a spotlight/highlight on the target element.
4. Add “Skip” and “Don’t show again”.
5. Add a “Replay tour” button in Help.

**Acceptance**

- [ ] Tour appears once.
- [ ] Can be skipped.
- [ ] Replayable.
- [ ] Works at 390 px.

---

## T6.7 — Add internationalization (i18n)

**Priority:** P3 · **Effort:** L · **Depends on:** T5.3

**Files:** new `js/i18n.js`, `index.html`, `js/app.js`, `js/examples.js`

**Steps**

1. Create a dictionary structure:
   ```js
   AC.i18n = {
     en: { 'app.run': 'Run', ... },
     fr: { 'app.run': 'Exécuter', ... }
   };
   ```
2. Add `data-i18n` attributes to static UI strings.
3. Add `t(key)` and apply it on init and language change.
4. Add a language setting: English / French / System.
5. Start with the topbar, help, settings, and common toasts; do not attempt to translate every part name in one pass.
6. Keep code identifiers and Arduino API names untranslated.

**Acceptance**

- [ ] Language switch updates the UI without reload.
- [ ] Missing keys fall back to English.
- [ ] Layout still fits French strings.
- [ ] Setting persists.

---

## T6.8 — Add example thumbnails

**Priority:** P3 · **Effort:** M · **Depends on:** T6.2

**Files:** `js/app.js`, `js/examples.js`, `css/app.css`

**Steps**

1. For each example, render a small preview of its circuit into an SVG thumbnail.
2. Cache the thumbnails so the examples modal opens quickly.
3. Use them in the example cards instead of generic icons.
4. Add a fallback icon if rendering fails.

**Acceptance**

- [ ] Example cards show recognizable previews.
- [ ] Modal remains fast.
- [ ] No layout shift.

---

# Phase 7 — Performance

## T7.1 — Debounce palette search and cache thumbnails

**Priority:** P2 · **Effort:** S · **Depends on:** T2.1

**Files:** `js/app.js`

**Problem:** `buildPalette()` rebuilds the whole palette on every keystroke and calls `getBBox()` on every thumbnail.

**Steps**

1. Debounce the search input by 120 ms.
2. Cache thumbnail markup per part type:
   ```js
   this._thumbCache = this._thumbCache || new Map();
   ```
3. Avoid `getBBox()` on every rebuild. Compute the viewBox once per type, or use the part's declared dimensions.
4. Use a `DocumentFragment` and append once.
5. Add `content-visibility: auto` to `.palette-group` (see T7.3).

**Acceptance**

- [ ] Typing in search feels instant.
- [ ] Thumbnails do not flicker.
- [ ] No layout regression.

---

## T7.2 — Optimize editor highlighting

**Priority:** P3 · **Effort:** M · **Depends on:** T1.2

**Files:** `js/editor.js`

**Problem:** The whole document is re-highlighted and the gutter rebuilt on every input.

**Steps**

1. Batch refreshes with `requestAnimationFrame`.
2. Skip re-highlighting if the value did not change.
3. Only rebuild the gutter when the line count changes.
4. Consider incremental highlighting for the changed lines if sketches grow.
5. Do not replace the editor with CodeMirror in this task; keep the dependency-free approach.

**Acceptance**

- [ ] Typing remains smooth at 1,000+ lines.
- [ ] Highlighting and error markers still work.
- [ ] No visual regressions.

---

## T7.3 — Add CSS containment and content visibility

**Priority:** P3 · **Effort:** S · **Depends on:** T2.1

**Files:** `css/app.css`

**Steps**

1. Add:
   ```css
   .palette-group {
     content-visibility: auto;
     contain-intrinsic-size: 200px;
   }
   .panel {
     contain: layout paint;
   }
   .part {
     contain: layout style;
   }
   ```
2. Measure before/after with the largest example.
3. Remove any rule that causes visual glitches.

**Acceptance**

- [ ] Large examples scroll smoothly.
- [ ] No clipped popovers or shadows.

---

## T7.4 — Add a performance mode

**Priority:** P3 · **Effort:** M · **Depends on:** T3.2

**Files:** `js/app.js`, `css/app.css`, `js/canvas.js`

**Steps**

1. Add `settings.performanceMode`.
2. When enabled:
   - Disable smoke/embers and heavy filters.
   - Reduce shadow complexity.
   - Cap animation FPS where possible.
   - Skip non-essential glow effects.
3. Add the toggle in Settings → Simulation/Appearance.
4. Respect `prefers-reduced-motion` automatically.

**Acceptance**

- [ ] Performance mode visibly improves low-end devices.
- [ ] The app remains understandable.
- [ ] It can be turned off.

---

## T7.5 — Decide the artwork loading strategy

**Priority:** P3 · **Effort:** M · **Depends on:** T0.4

**Files:** `js/parts-art.js`, `index.html`, `tools/build-parts.js`

**Context:** `js/parts-art.js` is ~585 KB and must stay inlined for `file://`.

**Options**

1. **Keep inlined** and rely on `defer` + HTTP compression. Simplest and safest.
2. **Split by part** into `parts-art-core.js` and `parts-art-advanced.js`, loaded on demand only for HTTP builds. This breaks `file://` unless the advanced file is also included.
3. **Generate a compressed build** for HTTP: gzip/brotli at the server; keep the source as-is.

**Recommendation:** Do option 1 now. Document option 3 for deployment. Revisit option 2 only if startup time becomes a measured problem.

**Acceptance**

- [ ] Startup time documented.
- [ ] `file://` still works.
- [ ] No artwork missing.

---

# Phase 8 — PWA, security, and production build

## T8.1 — Add a PWA manifest and service worker

**Priority:** P2 · **Effort:** M · **Depends on:** T0.4

**Files:** `manifest.webmanifest`, `sw.js`, `index.html`, icons

**Steps**

1. Add a manifest with name, short name, theme color, background color, display `standalone`, and icons.
2. Add a service worker that caches:
   - `index.html`
   - `css/app.css`
   - all `js/*.js`
   - `assets/parts/*` if needed
3. Use a cache version and clean old caches on activate.
4. Register the service worker only on HTTP(S), not `file://`.
5. Add an “Update available” toast with a reload action.
6. Test offline reload.

**Acceptance**

- [ ] App is installable over HTTPS.
- [ ] Offline reload works.
- [ ] `file://` is unaffected.
- [ ] Cache updates do not serve stale code indefinitely.

---

## T8.2 — Harden security headers and CSP

**Priority:** P2 · **Effort:** S · **Depends on:** T0.4, T3.1 (the inline theme-init script must exist first)

**Files:** `index.html`, docs

**Steps**

1. Replace `'unsafe-inline'` with hashes or nonces where possible.
2. Move inline scripts to external files if it does not cause a theme flash.
3. Add `referrer` policy:
   ```html
   <meta name="referrer" content="no-referrer" />
   ```
4. Document recommended server headers:
   - `Content-Security-Policy`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy`
   - `Permissions-Policy`
5. Verify the app still works with the CSP.

**Acceptance**

- [ ] No CSP violations.
- [ ] No inline script without a hash/nonce.
- [ ] Deployment headers documented.

---

## T8.3 — Add a production build

**Priority:** P3 · **Effort:** L · **Depends on:** T0.2

**Files:** `tools/build.js`, `package.json`, `dist/`

**Goal:** Keep the no-build dev path, but produce a minified, cache-friendly `dist/`.

**Steps**

1. Add `esbuild` as a dev dependency.
2. Write `tools/build.js` that:
   - Reads the script order from `index.html`.
   - Concatenates the JS files in order.
   - Minifies with esbuild.
   - Copies `index.html`, `css/`, `assets/`, and the new JS bundle into `dist/`.
   - Rewrites `index.html` to load the bundle.
3. Add `"build": "node tools/build.js"`.
4. Do not require the bundle for development.
5. Verify `dist/index.html` works over HTTP.

**Acceptance**

- [ ] `npm run build` produces a working `dist/`.
- [ ] Source development still works from `file://`.
- [ ] No behavior change.
- [ ] Build is reproducible.

---

## T8.4 — Add cache busting

**Priority:** P3 · **Effort:** S · **Depends on:** T8.3

**Steps**

1. Hash `app.min.js` and `app.min.css` filenames in the production build.
2. Update the HTML references.
3. Keep source filenames unchanged.
4. Document cache headers for the deployment.

**Acceptance**

- [ ] Deploys pick up new assets.
- [ ] Long-term caching is safe.

---

## T8.5 — Write deployment documentation

**Priority:** P3 · **Effort:** S · **Depends on:** T8.1–T8.4

**Create `docs/deploy.md`**

- Static hosting options (GitHub Pages, Netlify, Cloudflare Pages, S3).
- Required headers.
- Cache strategy.
- Service-worker update behavior.
- How to run the production build.
- How to verify offline mode.

**Acceptance**

- [ ] A new contributor can deploy from the docs.
- [ ] The docs match the actual build.

---

# Phase 9 — Testing, QA, and release

## T9.1 — Expand automated tests

**Priority:** P2 · **Effort:** L · **Depends on:** T0.2

**Steps**

1. Add tests for:
   - Settings migration and defaults.
   - Theme resolution (`system`, `light`, `dark`).
   - Splitter clamping.
   - Project import/export round-trip.
   - Command palette filtering.
   - Serial plotter parsing.
2. Keep tests dependency-free where possible; use Playwright for DOM behavior.
3. Add `npm test` as the single entry point.

**Acceptance**

- [ ] New logic has tests.
- [ ] Existing tests remain green.
- [ ] `npm test` is the documented command.

---

## T9.2 — Add visual regression coverage

**Priority:** P3 · **Effort:** M · **Depends on:** T0.6

**Steps**

1. Capture screenshots for:
   - Light and dark themes.
   - Desktop and mobile.
   - Examples modal, settings modal, help modal.
   - Schematic mode.
   - A burned/fault state.
2. Compare with a small threshold.
3. Store baseline images in `tests/screenshots/`.
4. Review changes manually before updating baselines.

**Acceptance**

- [ ] Visual changes are caught.
- [ ] Baselines are easy to update.
- [ ] CI is not flaky.

---

## T9.3 — Run an accessibility audit

**Priority:** P2 · **Effort:** M · **Depends on:** T1.1–T1.7

**Steps**

1. Run Lighthouse/axe on the main page.
2. Test with keyboard only.
3. Test with a screen reader (NVDA/VoiceOver) for:
   - Run/stop.
   - Serial output.
   - Toasts.
   - Modals.
   - Palette.
4. Fix contrast, labels, and focus issues.
5. Document known limitations (the SVG canvas is inherently visual).

**Acceptance**

- [ ] No critical axe violations.
- [ ] Keyboard path covers all actions.
- [ ] Known limitations documented.

---

## T9.4 — Create a manual QA matrix

**Priority:** P2 · **Effort:** S · **Depends on:** T3.6, T4.5

**Create `docs/qa.md`**

**Browsers:** Chrome, Edge, Firefox, Safari (latest).  
**Widths:** 1440, 1230, 1040, 860, 620, 390.  
**Themes:** light, dark, high contrast.  
**Modes:** breadboard, schematic.  
**States:** idle, running, error, burned, fault.

**Checklist**

- [ ] Load from `file://`.
- [ ] Load from HTTP.
- [ ] Drag a part.
- [ ] Wire two pins.
- [ ] Run/stop.
- [ ] Serial send/receive.
- [ ] Load an example.
- [ ] Save/download/open.
- [ ] Undo/redo.
- [ ] Resize panels.
- [ ] Toggle theme.
- [ ] Open settings.
- [ ] Mobile drawers.
- [ ] Keyboard-only flow.
- [ ] Reduced motion.

---

## T9.5 — Release checklist

**Priority:** P2 · **Effort:** S · **Depends on:** T9.1–T9.4

**Steps**

1. Bump the version in `package.json` and `CHANGELOG.md`.
2. Run `npm test`.
3. Run the Playwright smoke test.
4. Run the production build.
5. Verify `dist/` over HTTP.
6. Verify offline mode.
7. Tag the release.
8. Update `README.md` with new features and shortcuts.

**Acceptance**

- [ ] All checks pass.
- [ ] Release notes are written.
- [ ] `README.md` is current.

---

# Appendix A — Suggested commit sequence

Use one commit per task:

```
chore(T0.1): verify baseline and document test status
chore(T0.2): add package.json and test scripts
chore(T0.3): add editor and repository config
chore(T0.4): defer scripts and add CSP
ci(T0.5): add test workflow
test(T0.6): add Playwright smoke test
fix(T1.1): add focus-visible styles and improve contrast
feat(T1.2): self-host UI fonts
fix(T1.3): use dynamic viewport units and safe areas
fix(T1.4): add ARIA live regions
refactor(T1.5): use native dialog elements for modals
fix(T1.6): support keyboard activation in the parts palette
fix(T1.7): extend reduced-motion support
refactor(T2.1): tokenize colors, spacing, and radii
style(T2.2): unify control heights
feat(T2.3): add topbar overflow menu
style(T2.4): add canvas workbench treatment
feat(T2.5): add density mode
feat(T3.1): add theme infrastructure
feat(T3.2): implement dark theme
feat(T3.3): add theme toggle and persistence
feat(T3.4): add high-contrast theme
feat(T3.5): add independent editor theme
test(T3.6): document theme QA
feat(T4.1): add panel splitters
feat(T4.2): persist resizable panel widths
feat(T4.3): add layout presets and shortcuts
fix(T4.4): improve tab ARIA and keyboard navigation
fix(T4.5): add mobile drawer backdrop
feat(T5.1): add settings dialog
feat(T5.2): implement settings sections
feat(T5.3): version settings and migrate storage
feat(T5.4): add project metadata
feat(T5.5): add settings export/import/reset
feat(T6.1): add command palette
feat(T6.2): add multi-project library
feat(T6.3): add serial plotter
feat(T6.4): add BOM, netlist, and circuit check
feat(T6.5): improve wiring interactions
feat(T6.6): add onboarding tour
feat(T6.7): add i18n foundation
feat(T6.8): add example thumbnails
perf(T7.1): debounce palette search and cache thumbnails
perf(T7.2): optimize editor highlighting
perf(T7.3): add CSS containment
feat(T7.4): add performance mode
perf(T7.5): document artwork loading strategy
feat(T8.1): add PWA manifest and service worker
chore(T8.2): harden CSP and headers
build(T8.3): add production build
build(T8.4): add cache busting
docs(T8.5): write deployment guide
test(T9.1): expand automated coverage
test(T9.2): add visual regression tests
test(T9.3): run accessibility audit
docs(T9.4): add manual QA matrix
chore(T9.5): prepare release
```

---

# Appendix B — CSS token reference

| Token             | Light     | Dark      | Used by              |
| ----------------- | --------- | --------- | -------------------- |
| `--bg`            | `#eef1f6` | `#0b1220` | App background       |
| `--panel`         | `#ffffff` | `#111a2b` | Panels, topbar       |
| `--panel-soft`    | `#f7f9fc` | `#0f172a` | Inputs, subtle areas |
| `--panel-raised`  | `#ffffff` | `#16223a` | Menus, popovers      |
| `--panel-hover`   | `#f2f5f9` | `#1a2944` | Hover states         |
| `--line`          | `#dfe4ec` | `#22304a` | Borders              |
| `--line-strong`   | `#c9d2e0` | `#2e4060` | Strong borders       |
| `--ink`           | `#1b2430` | `#e8eef7` | Primary text         |
| `--ink-soft`      | `#3c4859` | `#c3cede` | Secondary text       |
| `--muted`         | `#68758a` | `#93a2b8` | Muted text           |
| `--faint`         | `#64748b` | `#7b8aa3` | Labels, hints        |
| `--accent`        | `#0f766e` | `#2dd4bf` | Primary accent       |
| `--accent-strong` | `#0b5a54` | `#5eead4` | Accent hover         |
| `--accent-soft`   | `#e4f4f1` | `#0f2f2c` | Accent background    |
| `--accent-line`   | `#b9e2dc` | `#1d5b55` | Accent border        |
| `--warn`          | `#b45309` | `#fbbf24` | Warnings             |
| `--danger`        | `#c2410c` | `#fb7185` | Errors               |
| `--code-bg`       | `#fbfcfe` | `#0d1524` | Editor background    |
| `--stage-bg`      | `#f6f8fc` | `#0a101c` | Canvas background    |
| `--grid-dot`      | `#d5ddea` | `#1e2b40` | Dot grid             |
| `--grid-line`     | `#d7dee8` | `#1b2740` | Schematic grid       |
| `--selection`     | `#bfe6e0` | `#134e4a` | Text selection       |

---

# Appendix C — Storage and data reference

**Current key:** `circuitlab:v2` (T5.3). One-time migration from `circuitlab:v1`; the v1 key is kept after a successful write.

**Recommended key:** `circuitlab:v2` for settings + last project, with a one-time migration from v1.

**Settings object (target)**

```js
{
  version: 2,
  theme: 'system',            // system | light | dark | contrast
  density: 'comfortable',     // comfortable | compact
  reduceMotion: false,
  paletteWidth: 238,
  sideWidth: 432,
  editorFont: 12.5,
  editorTheme: 'auto',        // auto | light | dark
  tabSize: 2,
  wordWrap: false,
  lineNumbers: true,
  speed: 1,
  muted: false,
  volume: 60,
  pauseOnError: false,
  showClock: true,
  showPinStates: true,
  grid: true,
  snap: true,
  autoColorWires: true,
  showPinLabels: false,
  autosave: true,
  autosaveDelay: 700,
  language: 'en',
  tab: 'code',                // code | serial | props
  paletteHidden: false,
  sideHidden: false,
  schematic: false
}
```

**Project object (target, optional fields)**

```js
{
  id: 'p_...',
  name: 'Untitled circuit',
  description: '',
  board: 'arduino-uno',
  baud: 9600,
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  parts: [],
  wires: []
}
```

**IndexedDB**

- Database: `circuitlab`
- Store: `projects`
- Key path: `id`
- Index: `updatedAt`
- Do not store huge data URLs; store SVG thumbnails or small raster previews.

---

# Appendix D — Manual verification script

Run this after each task that touches UI:

1. Open `index.html` directly.
2. Check the console.
3. Load “Blink” from Examples.
4. Press Run.
5. Confirm the LED blinks and the status changes.
6. Stop.
7. Drag a new LED from the palette.
8. Wire it.
9. Select it; check Properties.
10. Switch to Serial; send text.
11. Toggle Schematic.
12. Toggle theme (once available).
13. Resize panels (once available).
14. Open Settings (once available).
15. Resize the window to 390 px; open both drawers.
16. Tab through the UI; confirm focus rings.
17. Enable OS reduced motion; confirm animations stop.
18. Reload; confirm the project and settings persist.

---

# Appendix E — Prompt for applying a single task

Copy this when you want the AI to do exactly one item:

> Implement **task T___** from `CircuitLab_AI_Implementation_Plan.md`. Follow the execution rules in section 0.2. Read the relevant files first. Make the smallest coherent change. Run all three test suites. Update the progress tracker and tick the task checkbox. Report: files changed, behavior changed, tests run, manual checks, and any remaining risk. Do not start another task.

---

# Appendix F — What not to do

- Do not convert the project to a framework.
- Do not remove `file://` support.
- Do not rewrite the simulator, parser, or runtime as part of a UI task.
- Do not touch `assets/parts/*` licensing.
- Do not add a runtime CDN.
- Do not use `localStorage` for project libraries or large images.
- Do not combine multiple phases in one commit.
- Do not “fix” unrelated formatting while implementing a task.
- Do not silently change the project JSON format.
- Do not ship a dark theme that inverts the breadboard artwork with a CSS filter.

---

**End of plan.**
