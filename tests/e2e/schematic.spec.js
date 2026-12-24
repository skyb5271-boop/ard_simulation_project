const { test, expect } = require('@playwright/test');

test('schematic view: auto-lays out symbols and wires', async ({ page }) => {
  /* This test drives several redraws, each of which re-lays out the whole
     schematic. Under a loaded machine (the full suite in parallel) that can take
     a while, so it gets a budget larger than the default 30s. */
  test.setTimeout(90000);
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
  await expect(page.locator('.part-item').first()).toBeVisible();

  // Load the Blink example.
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="blink"]').click();
  await expect(page.locator('#examplesModal')).not.toBeVisible();

  // Switch to schematic view.
  await page.evaluate(() => window.AC && document.getElementById('schematicBtn').click());
  await expect
    .poll(() => page.evaluate(() => document.getElementById('scene').classList.contains('schematic')))
    .toBe(true);

  // Symbols, wires and net flags are drawn.
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('#layerSch .sch-part').length))
    .toBeGreaterThan(2);
  const wires = await page.evaluate(() => document.querySelectorAll('#layerSch .sch-wire').length);
  expect(wires).toBeGreaterThan(0);
  const flags = await page.evaluate(() => document.querySelectorAll('#layerSch .sch-flag').length);
  expect(flags).toBeGreaterThan(0);

  // Breadboard layers are hidden.
  const partsHidden = await page.evaluate(() => {
    const el = document.getElementById('layerParts');
    return getComputedStyle(el).display === 'none';
  });
  expect(partsHidden).toBe(true);

  // Clicking a symbol selects its part (properties panel shows it).
  await page.locator('#layerSch .sch-part').first().click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.querySelector('#layerSch .sch-part.selected');
        return !!el;
      })
    )
    .toBe(true);

  // Switch back to breadboard: real parts and wires come back.
  await page.evaluate(() => document.getElementById('schematicBtn').click());
  await expect
    .poll(() => page.evaluate(() => document.getElementById('scene').classList.contains('schematic')))
    .toBe(false);
  /* Forward progress: returning to the breadboard view brings the real parts
     back and empties the schematic layer.

     This waits for the parts to come back first (the visible, user-facing part
     of the switch), then checks the layer after the redraw has settled. The
     layer is cleared inside the same renderAll() call, so no polling loop is
     needed; polling it with a hard timeout only turned a slow machine into a
     failure. */
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('#layerParts .part').length), {
      timeout: 30000,
    })
    .toBeGreaterThan(0);
  await page.waitForFunction(() => document.querySelectorAll('#layerSch .sch-part').length === 0, null, {
    timeout: 30000,
  });
  const schLeft = await page.evaluate(() => document.querySelectorAll('#layerSch .sch-part').length);
  expect(schLeft).toBe(0);

  expect(errors, 'no page errors').toEqual([]);
});
