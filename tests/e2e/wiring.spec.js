const { test, expect } = require('@playwright/test');

test('wiring UX: right-click menu and copy/paste', async ({ page }) => {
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
  await expect(page.locator('#scene')).toBeVisible();

  // Right-click the Arduino part to open the context menu.
  const part = page.locator('.part').first();
  await expect(part).toBeVisible();
  await part.click({ button: 'right' });
  await expect(page.locator('#contextMenu')).toBeVisible();
  await expect(page.locator('#contextMenu button')).toContainText(['Rotate']);

  // Rotate via the menu.
  await page.locator('#contextMenu button', { hasText: 'Rotate' }).click();
  await expect(page.locator('#contextMenu')).toBeHidden();

  // Select a part and copy/paste via keyboard; part count should grow.
  const before = await page.evaluate(() => window.CircuitLab.project.parts.length);
  await part.click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => page.evaluate(() => window.CircuitLab.project.parts.length)).toBe(before + 1);

  expect(errors, 'no page errors').toEqual([]);
});
