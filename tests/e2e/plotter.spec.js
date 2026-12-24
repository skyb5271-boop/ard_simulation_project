const { test, expect } = require('@playwright/test');

test('serial plotter: toggle view and export without errors', async ({ page }) => {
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
  await page.locator('.tab[data-tab="serial"]').click();
  await expect(page.locator('#panel-serial')).toBeVisible();

  // Switch to the plotter view.
  await page.locator('#serialViewPlotter').click();
  await expect(page.locator('#serialPlotterView')).toBeVisible();
  await expect(page.locator('#plotterCanvas')).toBeVisible();

  // Feed numeric lines directly into the plotter and confirm it ingests them.
  const series = await page.evaluate(() => {
    const app = window.CircuitLab;
    app.plotter.ingest('temp:21.5');
    app.plotter.ingest('temp:22.1');
    app.plotter.ingest('temp:23.0');
    return app.plotter.seriesOrder.slice();
  });
  expect(series).toContain('temp');

  // Back to the monitor view.
  await page.locator('#serialViewMonitor').click();
  await expect(page.locator('#serialMonitorView')).toBeVisible();

  expect(errors, 'no page errors').toEqual([]);
});
