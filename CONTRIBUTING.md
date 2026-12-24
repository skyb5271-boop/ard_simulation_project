# Contributing to CircuitLab

## Setup

```
npm install
```

Dev-only tools (`eslint`, `prettier`, `@playwright/test`). The app itself has no runtime npm dependencies.

## Run

Double-click `index.html`, or:

```
npm run serve
```

Keep `file://` support. Do not add a bundler, framework, or runtime CDN.

## Test

```
npm test
```

That runs `tests/interp-test.js`, `tests/circuit-test.js`, `tests/components-test.js`, and `tests/settings-test.js`. The first three must stay green (baseline: 295 tests). The same suites run on push and pull request via `.github/workflows/ci.yml`.

Browser smoke (not in CI yet; see `docs/playwright.md`):

```
npx playwright install --with-deps chromium
npm run test:e2e
```

```
npm run lint
npm run format:check
```

Existing source is not Prettier-clean. See `docs/tooling-baseline.md`. Do not reformat the whole tree in an unrelated PR.

## Pull request checklist

- [ ] Smallest coherent change; no unrelated refactors
- [ ] `npm test` passes
- [ ] No new runtime dependency unless the task explicitly asks for one
- [ ] Classic `<script>` order in `index.html` preserved unless the change is about loading
- [ ] Do not modify `assets/parts/*` or Fritzing attribution unless the task says so
- [ ] Ask before deleting files, changing the project JSON format, or changing public `AC.*` globals
- [ ] New files match `.editorconfig` (UTF-8, LF, 2-space indent)

## License

Code is MIT (`LICENSE`). Artwork remains CC BY-SA 3.0 (`assets/ATTRIBUTION.md`).
