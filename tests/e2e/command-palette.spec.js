const { test, expect } = require('@playwright/test');

test('command palette: open with Ctrl+K, filter, and run a command', async ({ page }) => {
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
  await expect(page.locator('.topbar')).toBeVisible();

  await page.keyboard.press('Control+k');
  await expect(page.locator('#commandModal')).toBeVisible();
  await expect(page.locator('#commandInput')).toBeFocused();

  const items = page.locator('.command-item');
  await expect(items.first()).toBeVisible();

  // Filter down to the examples command.
  await page.locator('#commandInput').fill('blink');
  const blinkItem = page.locator('.command-item-label', { hasText: 'Blink' }).first();
  await expect(blinkItem).toBeVisible();

  // Run the top result (loads the Blink example).
  await blinkItem.click();
  await expect.poll(() => page.evaluate(() => document.getElementById('commandModal').open)).toBe(false);
  await expect(page.locator('#projectName')).toHaveValue('Blink');

  // Reopen, navigate with arrows, and close with Escape.
  await page.keyboard.press('Control+k');
  await expect(page.locator('#commandModal')).toBeVisible();
  await page.locator('#commandInput').press('ArrowDown');
  await page.locator('#commandInput').press('Escape');
  await expect.poll(() => page.evaluate(() => document.getElementById('commandModal').open)).toBe(false);

  expect(errors, 'no page errors').toEqual([]);
});
