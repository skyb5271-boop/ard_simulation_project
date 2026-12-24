const { test, expect } = require('@playwright/test');

/* Switching between the breadboard and schematic views must not silently
   re-frame (auto-zoom) the circuit. The user's zoom and pan are remembered per
   mode and restored when they switch back. */

const readView = (page) =>
  page.evaluate(() => {
    const v = window.CircuitLab && window.CircuitLab.canvas && window.CircuitLab.canvas.view;
    return v ? { x: v.x, y: v.y, scale: v.scale } : null;
  });

test('view toggle preserves zoom and pan', async ({ page }) => {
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

  // Zoom and pan to a deliberately odd view.
  await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    c.view = { x: -123, y: -45, scale: 1.9 };
    c.applyView();
  });
  const before = await readView(page);
  expect(before.scale).toBeCloseTo(1.9, 3);

  // Toggle to schematic (first time frames the schematic).
  await page.evaluate(() => document.getElementById('schematicBtn').click());
  await expect
    .poll(() => page.evaluate(() => document.getElementById('scene').classList.contains('schematic')))
    .toBe(true);

  // Toggle back to breadboard — the original view should be intact.
  await page.evaluate(() => document.getElementById('schematicBtn').click());
  await expect
    .poll(() => page.evaluate(() => document.getElementById('scene').classList.contains('schematic')))
    .toBe(false);
  const after = await readView(page);

  expect(after.scale).toBeCloseTo(before.scale, 3);
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.y).toBeCloseTo(before.y, 1);

  expect(errors, 'no page errors').toEqual([]);
});
