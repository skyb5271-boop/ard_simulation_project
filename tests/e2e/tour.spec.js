const { test, expect } = require('@playwright/test');

test('onboarding tour: replay from help, step through, skip', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.locator('#helpLink').click();
  await expect(page.locator('#helpModal')).toBeVisible();
  await page.locator('#replayTourBtn').click();

  await expect(page.locator('#tourOverlay')).toBeVisible();
  await expect(page.locator('#tourTitle')).toHaveText('Add parts');

  await page.locator('#tourNext').click();
  await expect(page.locator('#tourTitle')).toHaveText('The workbench');

  await page.locator('#tourSkip').click();
  await expect(page.locator('#tourOverlay')).toBeHidden();

  expect(errors, 'no page errors').toEqual([]);
});
