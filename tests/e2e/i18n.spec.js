const { test, expect } = require('@playwright/test');

test('i18n: switching to French updates the chrome', async ({ page }) => {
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
  await expect(page.locator('#examplesBtn .btn-label')).toHaveText('Examples');

  // Open settings -> Appearance -> Language -> French.
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settingsModal')).toBeVisible();
  await page.selectOption('#setLanguage', 'fr');
  await page.locator('#settingsDoneBtn').click();

  await expect(page.locator('#examplesBtn .btn-label')).toHaveText('Exemples');
  await expect(page.locator('#tab-code [data-i18n="app.code"]')).toHaveText('Code');

  expect(errors, 'no page errors').toEqual([]);
});

test('i18n: Arabic switches the chrome and the document direction', async ({ page }) => {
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
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settingsModal')).toBeVisible();
  await page.selectOption('#setLanguage', 'ar');
  await page.locator('#settingsDoneBtn').click();

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('#examplesBtn .btn-label')).toHaveText('أمثلة');
  await expect(page.locator('#runLabel')).toHaveText('تشغيل');
  await expect(page.locator('#tab-serial')).toContainText('تسلسلي');
  await expect(page.locator('#settingsBtn')).toHaveAttribute('title', 'الإعدادات');

  // Back to English restores LTR and the English labels.
  await page.keyboard.press('Control+,');
  await page.selectOption('#setLanguage', 'en');
  await page.locator('#settingsDoneBtn').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#examplesBtn .btn-label')).toHaveText('Examples');
  await expect(page.locator('#runLabel')).toHaveText('Run');

  expect(errors, 'no page errors').toEqual([]);
});
