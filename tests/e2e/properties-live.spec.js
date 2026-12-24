const { test, expect } = require('@playwright/test');

/* The properties panel shows a live "Current / Brightness" block for a part
   while the sketch runs, so you can see what a load is actually drawing. */

test('properties panel shows live current and brightness for a running LED', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="blink"]').click();
  await expect(page.locator('#examplesModal')).not.toBeVisible();

  // Run the sketch.
  await page.evaluate(() => {
    const app = window.CircuitLab;
    if (app.run) app.run();
  });
  await page.waitForTimeout(700);

  // Select the LED so its properties fill in, and give the loop a couple of frames.
  await page.evaluate(() => {
    const app = window.CircuitLab;
    const led = app.project.parts.find((p) => p.type === 'led');
    app.canvas.select({ kind: 'part', id: led.id });
    app.selectTab('props');
    app.refreshLiveReading();
  });
  await page.waitForTimeout(400);

  const live = page.locator('.live-group');
  await expect(live).toBeVisible();
  await expect(live).toContainText('Current');
  await expect(live).toContainText('Brightness');
  // A blinking LED alternates between lit and dark, so accept either phase:
  // the block must report a real current, not the "---" placeholder.
  await expect(live).toContainText(/mA|A/);

  expect(errors, 'no page errors').toEqual([]);
});
