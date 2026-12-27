# Playwright smoke test (T0.6)

Local browser smoke coverage for CircuitLab. Node suites remain the CI gate.

## Run

```
npx playwright install --with-deps chromium
npm run test:e2e
```

The test starts `npx serve .` on port 3000 (or reuses an existing server), loads the app, opens the Blink example, presses Run, and switches to Serial. A screenshot is written to `test-results/smoke-1440.png` (gitignored).

## CI follow-up

`.github/workflows/ci.yml` still runs only the three Node suites. Adding Playwright to GitHub Actions is deferred because it needs:

- `npx playwright install --with-deps chromium` (or the official Playwright Docker image)
- extra job time and cache for browser binaries
- `npm run test:e2e` as a separate job so a browser flake does not hide Node failures

Suggested later job (not enabled in T0.6):

```yaml
e2e:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with:
        node-version: 20
    - run: npm ci
    - run: npx playwright install --with-deps chromium
    - run: npm run test:e2e
```
