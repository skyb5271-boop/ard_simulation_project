const { test, expect } = require('@playwright/test');

test('circuit inspector: opens, renders BOM and nets', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.clear();
    } catch (e) {
      /* ignore */
    }
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.keyboard.press('Control+k');
  await page.locator('#commandInput').fill('inspect');
  await page.locator('.command-item-label', { hasText: 'Inspect' }).first().click();

  await expect(page.locator('#inspectModal')).toBeVisible();
  await expect(page.locator('#inspectBom')).toContainText('Arduino Uno');
  await expect(page.locator('#inspectWarnings')).toBeVisible();
  await expect(page.locator('#inspectNets')).toBeVisible();

  /* Power budget: two rows, each showing a "used / limit" reading and a bar. */
  await expect(page.locator('#inspectPowerSection')).toBeVisible();
  await expect(page.locator('#inspectPower .pb-row')).toHaveCount(2);
  await expect(page.locator('#inspectPower')).toContainText('200 mA');
  await expect(page.locator('#inspectPower')).toContainText('500 mA');
  await expect(page.locator('#inspectPower .pb-bar')).toHaveCount(2);

  await page.locator('#inspectCloseBtn').click();
  await expect.poll(() => page.evaluate(() => document.getElementById('inspectModal').open)).toBe(false);

  expect(errors, 'no page errors').toEqual([]);
});
