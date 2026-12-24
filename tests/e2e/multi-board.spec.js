const { test, expect } = require('@playwright/test');

/* Two Uno boards: both must be powered and both must follow the sketch. Before
   the fix the second board's 5 V pin read 0.0 V, displayed as a measurement. */
test('a second Arduino board is live', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* localStorage can be unavailable in a locked-down context */
    }
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto('/');

  await page.evaluate(() => {
    const app = window.CircuitLab;
    const parts = [];
    const wires = [];
    for (let i = 0; i < 2; i += 1) {
      const b = { id: 'b' + i, type: 'arduino-uno', x: -400 + i * 420, y: -200, rot: 0, props: {} };
      const m = {
        id: 'm' + i,
        type: 'multimeter',
        x: -400 + i * 420,
        y: 120,
        rot: 0,
        props: { mode: 'voltage' },
      };
      parts.push(b, m);
      wires.push(
        { id: 'w' + i + 'a', a: { part: b.id, pin: '5V' }, b: { part: m.id, pin: 'PROBE' } },
        { id: 'w' + i + 'b', a: { part: b.id, pin: 'GND' }, b: { part: m.id, pin: 'COM' } }
      );
    }
    app.loadProject({
      parts,
      wires,
      code: 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); }',
    });
  });

  await page.locator('#runBtn').click();
  await page.waitForTimeout(1200);

  const readings = await page.evaluate(() => {
    const app = window.CircuitLab;
    const st = app.sim.states();
    return ['m0', 'm1'].map((id) => st[id] && st[id].meter && st[id].meter.display);
  });
  expect(readings[0]).toBe('5.00');
  expect(readings[1]).toBe('5.00');
  expect(errors).toEqual([]);
});
