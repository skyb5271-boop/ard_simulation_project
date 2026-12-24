const { test, expect } = require('@playwright/test');

/* Visual regression (T9.2). Baselines live in tests/screenshots/.
   Update with: npx playwright test visual --update-snapshots */

async function seed(page, theme) {
  await page.addInitScript((t) => {
    try {
      globalThis.localStorage.setItem(
        'circuitlab:v2',
        JSON.stringify({ version: 2, settings: { theme: t, mat: 'light', density: 'comfortable' } })
      );
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  }, theme);
}

/* Wait until the layout has stopped moving, then screenshot.

   These shots raced the entry animation and the web-font load: the examples
   modal measured 766 px immediately after becoming visible and 774 px once the
   fonts had swapped in, so the captured image depended on timing and the test
   failed intermittently -- including on builds that did not contain the change
   under test. Polling the size until it holds still for a few frames removes
   that race, and the font load is awaited explicitly. */
async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        let last = '';
        let stable = 0;
        const tick = () => {
          const key = Array.from(document.querySelectorAll('[class]'))
            .slice(0, 60)
            .map((el) => {
              const r = el.getBoundingClientRect();
              return Math.round(r.width) + 'x' + Math.round(r.height) + '@' + Math.round(r.top);
            })
            .join('|');
          if (key === last) stable += 1;
          else {
            stable = 0;
            last = key;
          }
          if (stable >= 4) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
  );
}

test('visual: light theme main view', async ({ page }) => {
  await seed(page, 'light');
  await page.goto('/');
  await expect(page.locator('.part-item').first()).toBeVisible();
  await settle(page);
  await expect(page).toHaveScreenshot('main-light.png', { animations: 'disabled' });
});

test('visual: dark theme main view', async ({ page }) => {
  await seed(page, 'dark');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.part-item').first()).toBeVisible();
  await settle(page);
  await expect(page).toHaveScreenshot('main-dark.png', {
    animations: 'disabled',
    // small threshold: fonts differ slightly across platforms
    maxDiffPixelRatio: 0.05,
  });
});

test('visual: examples modal', async ({ page }) => {
  await seed(page, 'light');
  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await expect(page.locator('#examplesModal')).toBeVisible();
  await settle(page);
  await expect(page).toHaveScreenshot('examples-modal.png', { animations: 'disabled' });
});
