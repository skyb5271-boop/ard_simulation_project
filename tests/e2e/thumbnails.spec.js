const { test, expect } = require('@playwright/test');

test('example thumbnails render in the examples modal', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await expect(page.locator('#examplesModal')).toBeVisible();
  await expect(page.locator('.example-card .example-thumb svg').first()).toBeVisible();
  const count = await page.locator('.example-card .example-thumb svg').count();
  expect(count).toBeGreaterThan(5);

  expect(errors, 'no page errors').toEqual([]);
});
