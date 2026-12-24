# CircuitLab baseline (T0.1)

Recorded: 2026-11-10T19:18:31Z

## Environment

| Item | Value |
|---|---|
| OS | Linux 6.6.116 x86_64 |
| Node | v22.22.0 |
| npm | 10.9.4 |
| Python | 3.11.2 |
| Git HEAD | `4ccb09d` Initial commit |
| Browser | None installed in this environment (no Chromium, Firefox, Playwright, or Chrome) |

## Automated tests

All three Node suites were run from `/workspace`. Baseline is **295 passing tests** (40 + 64 + 191).

```
node tests/interp-test.js
40 passed, 0 failed

node tests/circuit-test.js
64 passed, 0 failed

node tests/components-test.js
191 passed, 0 failed
```

Total: **295 passed, 0 failed.**

## HTTP load

A local `python3 http.server` on `127.0.0.1:8765` served every app asset with HTTP 200:

- `/` and `/index.html` (21496 bytes, `text/html`)
- `/css/app.css` (49761 bytes)
- All 14 classic scripts referenced by `index.html`, including `js/parts-art.js` (585212 bytes)

Equivalent of `npx serve .` for static files. No missing assets.

## `file://` load

`index.html` is `file://`-ready:

- All `src` / `href` paths are relative (`css/app.css`, `js/*.js`). No leading `/`.
- Favicon is an inline `data:` URI.
- 14 classic `<script src>` tags, no `type="module"`.
- No runtime CDN, remote font, `fetch()`, or `import` of network URLs in app JS/CSS/HTML.
- Artwork is inlined in `js/parts-art.js`, so the app does not need `assets/parts/*` at runtime.

A GUI browser was not available here, so the page was not opened visually. Structural checks above are the evidence that double-clicking `index.html` can load the same local files.

## Console / screenshots

| Check | Result |
|---|---|
| Browser console | Not captured: no GUI or headless browser in this environment |
| Screenshot 1440 px | Not taken (no browser) |
| Screenshot 390 px | Not taken (no browser) |

Existing static previews already in the repo (not captured in this task):

- `tests/components-preview.png`
- `tests/wires-preview.png`

Re-capture live UI screenshots in T0.6 (Playwright smoke) or T9.2 once a browser is available.

## App snapshot notes

- Persistence key: `circuitlab:v1`
- Layout: CSS grid `.workspace` with `238px / 1fr / 432px`
- Light theme only; serial panel is already dark
- No dark mode, settings modal, resizable panels, or build tooling
- Global namespace: `window.AC`

## Remaining risk

Visual and console checks are deferred until a browser exists (T0.6 Playwright). Automated Node tests and static asset loading are green.
