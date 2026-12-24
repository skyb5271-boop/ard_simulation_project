const { test, expect } = require('@playwright/test');

async function fresh(page) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.clear();
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
}

test('3D board view: opens, interacts, lights the LED from the simulation and closes', async ({ page }) => {
  /* Software WebGL in headless Chromium is slow, so allow extra time. */
  test.slow();
  await fresh(page);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await expect(page.locator('#board3dBtn')).toBeVisible();
  await expect(page.locator('#board3d')).toBeHidden();

  await page.locator('#board3dBtn').click();
  await expect(page.locator('#stage')).toHaveClass(/board3d-mode/);
  await expect(page.locator('#board3d')).toBeVisible();
  await expect(page.locator('#board3dCanvas canvas')).toBeVisible();
  await expect(page.locator('#board3dBtn')).toHaveAttribute('aria-pressed', 'true');

  // Three.js viewer comes up (WebGL available in the test browser).
  await page.waitForFunction(
    () => window.CircuitLab.board3d && window.CircuitLab.board3d.failed === false && window.AC.Arduino3D,
    null,
    { timeout: 20000 }
  );

  const initial = await page.evaluate(() => {
    const app = window.CircuitLab;
    const v = app.board3d;
    const c = document.querySelector('#board3dCanvas canvas');
    return {
      markers: v.markers.length,
      markersVisible: v.markersVisible,
      canvas: [c.clientWidth, c.clientHeight],
      meta: document.getElementById('board3dMeta').textContent,
      categories: window.AC.Arduino3D.PINS.length,
      visible: v.visible,
      running: v.running,
    };
  });
  expect(initial.markers).toBe(28);
  expect(initial.markersVisible).toBe(false);
  expect(initial.canvas[0]).toBeGreaterThan(100);
  expect(initial.canvas[1]).toBeGreaterThan(100);
  expect(initial.meta).toContain('68.6');
  expect(initial.meta).toContain('28');
  expect(initial.visible).toBe(true);
  expect(initial.running).toBe(true);

  // Pin markers toggle + auto-rotate toggle.
  await page.locator('#b3dMarkers').click();
  await expect(page.locator('#b3dMarkers')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.CircuitLab.board3d.markersVisible)).toBe(true);
  await page.locator('#b3dSpin').click();
  await expect(page.locator('#b3dSpin')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.CircuitLab.board3d.controls.autoRotate)).toBe(true);
  await page.locator('#b3dSpin').click();
  await expect(page.locator('#b3dSpin')).toHaveAttribute('aria-pressed', 'false');

  // Camera presets: top view is straight down with world -Z up; ports view faces the connectors.
  await page.locator('#b3dTop').click();
  await page.waitForFunction(
    () => {
      const v = window.CircuitLab.board3d;
      return v.camera.up.z < -0.9 && v.camera.position.y > 100 && Math.abs(v.camera.position.x) < 0.5;
    },
    null,
    { timeout: 5000 }
  );
  await page.locator('#b3dPorts').click();
  await page.waitForFunction(
    () => {
      const v = window.CircuitLab.board3d;
      return v.camera.position.x < -50 && v.camera.up.y > 0.9;
    },
    null,
    { timeout: 5000 }
  );
  await page.locator('#b3dReset').click();
  await page.waitForFunction(
    () => {
      const v = window.CircuitLab.board3d;
      return v.camera.position.x > 40 && v.camera.up.y > 0.9;
    },
    null,
    { timeout: 5000 }
  );

  // Run the starter blink sketch: D13 goes high and the L LED brightens.
  await page.locator('#runBtn').click();
  await page.waitForFunction(
    () => {
      const app = window.CircuitLab;
      if (!app.board3d) return false;
      const st = app.board3DLiveState();
      return (st.pins.D13 || 0) > 200 && app.board3d.leds.l.emissiveIntensity > 1.4;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  await expect
    .poll(() => page.evaluate(() => window.CircuitLab.board3d.leds.on.emissiveIntensity))
    .toBeGreaterThan(1);
  await page.locator('#runBtn').click();

  // Theme switches are passed to the scene.
  await page.evaluate(() => window.CircuitLab.setTheme('dark', false));
  await expect.poll(() => page.evaluate(() => window.CircuitLab.board3d.theme)).toBe('dark');
  await page.evaluate(() => window.CircuitLab.setTheme('light', false));
  await expect.poll(() => page.evaluate(() => window.CircuitLab.board3d.theme)).toBe('light');

  // Closing returns to the 2D board; the schematic toggle also leaves 3D.
  await page.locator('#board3dBtn').click();
  await expect(page.locator('#stage')).not.toHaveClass(/board3d-mode/);
  await expect(page.locator('#board3d')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.CircuitLab.board3d.visible)).toBe(false);

  await page.locator('#board3dBtn').click();
  await expect(page.locator('#stage')).toHaveClass(/board3d-mode/);
  await page.locator('#schematicBtn').click();
  await expect(page.locator('#stage')).not.toHaveClass(/board3d-mode/);

  expect(errors, 'no page errors').toEqual([]);
});
