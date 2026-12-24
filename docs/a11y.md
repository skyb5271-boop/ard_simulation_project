# Accessibility (T9.3)

CircuitLab targets WCAG 2.1 AA for the app chrome. This file records what was
audited, what was fixed, and the known limitations.

## Automated audit

`tests/e2e/a11y.spec.js` runs `@axe-core/playwright` (WCAG 2 A/AA tags) against
the main view and the Settings modal and fails on any **critical** or
**serious** violation. Color contrast is disabled in the automated run because
the palette is tuned per theme by design; contrast is reviewed manually.

Run it with:

```
npx playwright test tests/e2e/a11y
```

### Fixed in this pass

- **tablist children** — the side-panel action buttons (restart / hide / close)
  were siblings of the `role="tablist"` tabs. They now live in a
  `role="toolbar"` next to the tablist, so the tablist only contains tabs.
- **separator values** — the panel resize splitters (`role="separator"`) now
  carry `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, kept in sync in
  `App.syncSplitterAria`.
- **aria-expanded on a textbox** — removed an invalid `aria-expanded` from the
  command-palette input.

## Keyboard path

Every primary action is reachable by keyboard:

- `Ctrl/⌘ K` command palette (fuzzy search over all actions).
- `Ctrl/⌘ ,` Settings.
- `Ctrl/⌘ Enter` run, `Ctrl/⌘ .` stop (see the Help modal for the full list).
- Tab order: topbar → palette → canvas → side tabs → panels; modals trap focus.
- Splitters are focusable (`tabindex=0`) and expose their value to assistive
  tech; arrow-key resizing is a planned follow-up.

## Screen reader

- Run/Stop and the statusbar expose `aria-live` status text.
- Serial output is a labelled log region.
- Toasts use `role="status"`.
- Modals are native `<dialog>` with labelled titles and focus trapping; Escape
  closes them.
- The command palette exposes the list via `aria-controls`/`aria-activedescendant`.

## Known limitations

- **The SVG canvas is inherently visual.** Breadboard placement and wiring
  cannot be fully conveyed by a screen reader. Parts are focusable and the
  Properties panel exposes their settings as real form controls, which is the
  accessible equivalent for editing. A text "outline" of the circuit is
  available via the circuit inspector (BOM + nets, T6.4).
- **Drag-and-drop from the palette** has a keyboard fallback: focusing a part
  and pressing Enter adds it to the canvas.
- **Wiring** requires pointer input; the inspector and BOM provide a
  non-visual read of connectivity.
