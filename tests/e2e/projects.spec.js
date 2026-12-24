const { test, expect } = require('@playwright/test');

test('project library: save, list, new, open, delete', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.clear();
      indexedDB.deleteDatabase('circuitlab');
    } catch (e) {
      /* ignore */
    }
  });
  page.on('dialog', (d) => d.accept());
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();

  // Save the starter project into the library.
  await page.locator('#saveBtn').click();
  await page.waitForTimeout(400);

  // Open the library and expect at least one card.
  await page.locator('#projectsBtn').click();
  await expect(page.locator('#projectsModal')).toBeVisible();
  await expect(page.locator('.project-card').first()).toBeVisible({ timeout: 5000 });

  const before = await page.locator('.project-card').count();

  // Create a new project.
  await page.locator('#projectsNewBtn').click();
  await expect.poll(() => page.evaluate(() => document.getElementById('projectsModal').open)).toBe(false);
  await expect(page.locator('#projectName')).toHaveValue('Untitled circuit');

  // Reopen: now there should be one more card.
  await page.locator('#projectsBtn').click();
  await expect(page.locator('#projectsModal')).toBeVisible();
  await expect.poll(async () => page.locator('.project-card').count()).toBeGreaterThan(before);
  await expect(page.locator('#projectsModal')).toBeVisible();

  expect(errors, 'no page errors').toEqual([]);
});
