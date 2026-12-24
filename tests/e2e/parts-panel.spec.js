const { test, expect } = require('@playwright/test');

async function addPart(page, type) {
  const item = page.locator('.part-item[data-type="' + type + '"]').first();
  if (!(await item.isVisible().catch(() => false))) {
    // open the parts drawer if the palette is collapsed on this viewport
    const toggle = page.locator('#partsToggle, [data-action="toggle-parts"]').first();
    if (await toggle.isVisible().catch(() => false)) await toggle.click();
  }
  await item.click();
}

test.describe('parts property panel', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.clear();
      } catch (e) {
        /* ignore */
      }
    });
  });

  test('LED exposes a hue slider, hex field and derived electrical limits', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto('/');
    await addPart(page, 'led');

    const hue = page.locator('.led-hue');
    const hex = page.locator('.led-hex');
    await expect(hue).toBeVisible();
    await expect(hex).toBeVisible();
    await expect(page.locator('[data-led-row="maxCurrent"]')).toHaveText(/\d+ mA/);

    // Drive the hue slider to green and check the drawing + readout follow.
    await hue.evaluate((el) => {
      el.value = '120';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(hex).toHaveValue(/#00ff00/i);

    // Typing a hex updates the electrical readout too.
    await hex.fill('#0000ff');
    await hex.dispatchEvent('input');
    await expect(page.locator('[data-led-row="wavelength"]')).toHaveText(/\d+ nm|broadband/);
    expect(errors, 'no page errors').toEqual([]);
  });

  test('battery shows voltage presets and a charge control', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto('/');
    await addPart(page, 'battery-9v');

    const presets = page.locator('.prop-preset');
    await expect(presets.first()).toBeVisible();
    const count = await presets.count();
    expect(count).toBeGreaterThanOrEqual(4);

    // Clicking a preset updates the voltage input.
    const vInput = page.locator('input[data-key="voltage"]');
    const target = presets.filter({ hasText: /^5V$/ }).first();
    await target.click();
    await expect(vInput).toHaveValue('5');
    await expect(target).toHaveClass(/active/);

    // Charge is a range control.
    await expect(page.locator('input[data-key="charge"][type="range"]')).toBeVisible();
    expect(errors, 'no page errors').toEqual([]);
  });
});
