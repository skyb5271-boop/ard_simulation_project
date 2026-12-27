# Theme QA matrix (T3.6)

This document records the theme QA pass required by task **T3.6 — Theme QA
matrix**. It covers the light, dark, and high-contrast (`contrast`) app themes,
the independent editor theme, the responsive breakpoints, keyboard-only use,
reduced motion, and the `file://`/HTTP delivery paths.

## Scope

- **Themes tested:** `light`, `dark`, `contrast` (T3.4).
- **Editor themes tested:** `auto`, `light`, `dark` (T3.5), including every
  combination with the app themes.
- **Surfaces tested:** topbar, palette, canvas/stage (incl. schematic mode),
  code panel (gutter, editor, status footer), properties panel, serial panel,
  status bar, theme menu, more menu, examples modal, help/shortcuts modal,
  warn/info/ok toasts, buttons (primary/soft/ghost/run/danger/disabled), badges,
  `kbd` hints, and the empty-stage hint.
- **Breakpoints tested:** 1440, 1040, 860, and 390 px.

## Method

Because the in-app browser runs at a fixed 762×575 viewport, width-dependent
checks were run by loading `index.html` in same-origin iframes sized to each
breakpoint. Contrast was measured with an injected `window.__audit()` helper
that:

1. walks every HTML text node (SVG-namespace text is skipped — the canvas stays
   light in all themes, so its artwork colors are intentionally fixed),
2. resolves the effective background by blending ancestor backgrounds,
3. computes the WCAG 2.1 contrast ratio, and
4. flags anything below 4.5:1 (or 3:1 for large text).

`window.__overlays()` opens each menu/modal/toast in turn and runs the audit
over it. Theme transitions were disabled during measurement
(`* { transition: none }`) so computed styles are read in a settled state.

## Results — color contrast

Audit results after the fixes below (0 violations = no text under its WCAG
minimum):

| Theme    | Base UI | Theme menu | More menu | Shortcuts modal | Examples modal | Warn toast | Info toast |
| -------- | ------- | ---------- | --------- | --------------- | -------------- | ---------- | ---------- |
| light    | 0       | 0          | 0         | 0               | 0              | 0          | 0          |
| dark     | 0       | 0          | 0         | 0               | 0              | 0          | 0          |
| contrast | 0       | 0          | 0         | 0               | 0              | 0          | 0          |

Selected measured ratios in the `contrast` theme (target ≥ 7:1 where possible):

| Element                     | Ratio    |
| --------------------------- | -------- |
| Body text on panel          | 19.8 : 1 |
| Brand subtitle (`--faint`)  | 13.6 : 1 |
| Status bar text             | 15.9 : 1 |
| Run button (`--on-accent`)  | 14.7 : 1 |
| Checked theme-menu option   | 14.5 : 1 |
| Menu section note           | 12.7 : 1 |
| Focus ring (3px, `#ffd400`) | 14.7 : 1 |

### Issues found and fixed in this pass

| #   | Location                   | Problem                                                       | Fix                                                  |
| --- | -------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- |
| 1   | `.mobile-btn.solid`        | hard-coded `#f0fdfa` text on the accent fill → 1.78:1 in dark | use `var(--on-accent)`                               |
| 2   | `.badge` (base)            | `var(--faint)` too light on `--panel-hover` → 4.16:1 in dark  | use `var(--muted)`                                   |
| 3   | light `--muted`            | 4.27:1 on `--panel-hover` badges                              | darkened `#68758a` → `#5c6779`                       |
| 4   | `.badge.advanced`          | 4.49:1 on its tint                                            | `#b45309` → `#ab4f08`                                |
| 5   | light `--editor-gutter-fg` | 1.81:1 line numbers                                           | `#b3bdcc` → `#6b7280`                                |
| 6   | light `--editor-kbd-fg`    | 4.26:1 `kbd` hints                                            | `#68758a` → `#5c6779`                                |
| 7   | topbar at ≤620px           | 13px horizontal overflow at 390px                             | hide `.btn-label` and tighten `#examplesBtn` padding |

## Results — responsive

`document.documentElement.scrollWidth` equals the viewport width at every
tested breakpoint (no horizontal overflow):

| Viewport | scrollWidth | Result                     |
| -------- | ----------- | -------------------------- |
| 1440 px  | 1440        | OK                         |
| 1040 px  | 1040        | OK                         |
| 860 px   | 860         | OK                         |
| 390 px   | 390         | OK (was 403 before fix #7) |

Editor comments and code lines that exceed the editor width scroll inside the
editor, not the page (the only "overflow" entries the checker reports are
inside scroll containers such as `div.tabs` and code tokens).

## Results — keyboard only

- Tabbing from the top of the document walks: Examples → theme button → more
  menu → Run → palette parts → canvas chips/zoom → code tabs → restart → side
  hide/close → properties. Order is logical and no control is skipped.
- **Every** focusable element shows a visible focus ring: 2px accent
  (`--focus-ring`) in light/dark, 3px yellow in `contrast`.
- Theme menu is fully keyboard operable: `ArrowDown`/`ArrowUp` on the button
  opens it and focuses the current option; arrows move between options; `Enter`
  applies the theme, closes the menu, and returns focus to the button.
  `aria-expanded`/`aria-checked` stay in sync.
- Modals (help/shortcuts, examples) move focus inside on open and close on
  `Escape`.

## Results — reduced motion

`prefers-reduced-motion: reduce` is honored in three places:

- Global: all animations/transitions are reduced to `0.001ms` and smooth
  scrolling is disabled (`css/app.css`, global media block).
- Burn/fault overlays: `.burn-flame`/`.fault-mark` animations are disabled,
  smoke/embers hidden, and the glow kept at a readable static opacity.
- Stage error chip: its pulse animation is disabled.

T2.4 (stage vignette, part `drop-shadow`) and T3.4 (contrast theme) add only
static backgrounds/filters and introduce no new animation, so they are
unaffected by the preference.

## Results — delivery paths

- **HTTP** (`http://localhost:8123/index.html`): fully verified — all audits,
  Lighthouse runs, and screenshots in this document were captured over HTTP.
- **`file://`**: the in-app browser does not support `file://` navigation, so it
  cannot be automated here. The app is a static site with relative asset paths
  (`css/`, `js/`, `assets/`) and no fetch/XHR at load, so it is expected to work
  from disk. This should be re-confirmed manually by opening `index.html`
  directly in a browser (all three themes + editor theme).

## Lighthouse

Accessibility / Best Practices / SEO scores (remaining failures are
pre-existing and unrelated to theming):

| Theme    | Accessibility | Best Practices | SEO  | Notes                                       |
| -------- | ------------- | -------------- | ---- | ------------------------------------------- |
| light    | 0.94          | 1.00           | 1.00 | —                                           |
| dark     | 0.94          | 1.00           | 1.00 | `color-contrast` failure resolved by fix #1 |
| contrast | 0.94          | 1.00           | 1.00 | —                                           |

The two remaining audit failures in every theme are `aria-required-children`
and `label-content-name-mismatch`, which are outside the scope of T3.6.

## Hard-coded color audit

No hard-coded white/black **chrome** colors remain — all chrome reads from
theme tokens. The following fixed colors are intentional and documented:

- **Canvas/artwork** (`#ffffff` pin strokes, `.wire-halo`/`.wire-shine`,
  schematic junction `#111827`, `.sel-outline`/`.temp-wire` accent strokes):
  the canvas stays light in every theme, so these are not theme leftovers.
  The `contrast` theme swaps `.sel-outline`/`.temp-wire` to black for a
  stronger cue.
- **Brand mark** gradient (`#12857b`→`#0b5a54`, `#eafffb` text): deliberate
  branding; flattened to the accent fill with black text in `contrast`.
- **Device artwork** (meter LCD gradient, silkscreen): physical-part look.
- **Pin tooltip** (`.pin-tip`, `#16202c` on `#e9f1fa`): a deliberately dark
  tooltip on the light canvas, 15.6:1 contrast.

## Screenshots

| File                               | Description                                     |
| ---------------------------------- | ----------------------------------------------- |
| `theme-quality-images/theme-light.png`         | Light theme, full app                           |
| `theme-quality-images/theme-dark.png`          | Dark theme, full app                            |
| `theme-quality-images/theme-contrast.png`      | High-contrast theme, full app                   |
| `theme-quality-images/theme-menu-contrast.png` | Theme menu open in the contrast theme           |
| `theme-quality-images/examples-modal-dark.png` | Examples modal in the dark theme                |
| `theme-quality-images/schematic-light.png`     | Schematic mode (flat, crisp) in the light theme |
| `theme-quality-images/mobile-390-light.png`    | Light theme rendered at 390 px                  |

## Acceptance

- [x] No unreadable text — 0 contrast violations in every theme, panel, modal,
      menu, toast, and state.
- [x] No hard-coded white/black leftovers — chrome is fully tokenized; the
      remaining fixed colors are intentional canvas/brand artwork (listed above).
- [x] All themes documented — light, dark, and contrast (plus the independent
      editor theme) are covered in this document.
