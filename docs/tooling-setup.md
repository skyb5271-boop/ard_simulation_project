# Tooling baseline (T0.2)

Existing source was not reformatted in T0.2. `eslint:recommended` is enabled with three rules turned off so lint can run without a codebase-wide cleanup.

## `npm run format:check`

Prettier 3 with `.prettierrc` (`singleQuote: true`, `printWidth: 110`, `trailingComma: "es5"`) reports style issues in these existing files. Do not run `npm run format` across the repo until a dedicated formatting task.

Ignored by `.prettierignore` (generated or binary): `js/parts-art.js`, `assets/`, `package-lock.json`, `*.png`.

Baseline exception list (would change if Prettier `--write` were applied):

- `CircuitLab_AI_Implementation_Plan.md`
- `README.md`
- `css/app.css`
- `docs/project-baseline.md`
- `index.html`
- `js/app.js`
- `js/canvas.js`
- `js/catalog.js`
- `js/core.js`
- `js/editor.js`
- `js/examples.js`
- `js/lexer.js`
- `js/netlist.js`
- `js/parser.js`
- `js/runtime.js`
- `js/sim.js`
- `tests/circuit-test.js`
- `tests/component-gallery.html`
- `tests/components-test.js`
- `tests/fritzing-bb.html`
- `tests/fritzing-connectors.html`
- `tests/fritzing-gallery.html`
- `tests/fritzing-measure.html`
- `tests/interp-test.js`
- `tests/measure-data.js`
- `tools/build-parts.js`

New files added from T0.2 onward should match Prettier.

## `npm run lint`

ESLint 9 flat config (`eslint.config.mjs`):

- Browser globals for `js/`
- Node globals for `tests/` and `tools/`
- `js/parts-art.js` ignored
- Disabled on existing code: `no-unused-vars`, `no-constant-condition`, `no-useless-catch`

## Dependencies

`package.json` has no `dependencies` (runtime). Dev-only: `eslint`, `prettier`.
