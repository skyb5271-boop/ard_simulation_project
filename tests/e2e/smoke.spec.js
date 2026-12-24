const { test, expect } = require('@playwright/test');

test('CircuitLab smoke: load Blink, run, open serial', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.clear();
    } catch (e) {
      /* ignore */
    }
  });

  const cspViolations = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Content Security Policy|CSP/i.test(text)) cspViolations.push(text);
  });

  await page.goto('/');

  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('#scene')).toBeVisible();
  await expect(page.locator('#runBtn')).toBeVisible();

  await page.locator('#examplesBtn').click();
  await expect(page.locator('#examplesModal')).toBeVisible();
  await page.locator('.example-card[data-example="blink"]').click();

  await expect(page.locator('#projectName')).toHaveValue('Blink');
  await expect(page.locator('#statusText')).toContainText('Ready');

  await page.locator('#runBtn').click();
  await expect(page.locator('#statusText')).toContainText('Running');
  await expect(page.locator('#runLabel')).toHaveText('Stop');

  await page.locator('.tab[data-tab="serial"]').click();
  await expect(page.locator('#panel-serial')).toBeVisible();
  await expect(page.locator('#serialOut')).toBeVisible();

  await page.screenshot({ path: 'test-results/smoke-1440.png', fullPage: true });

  expect(cspViolations, 'no CSP console violations').toEqual([]);
});
