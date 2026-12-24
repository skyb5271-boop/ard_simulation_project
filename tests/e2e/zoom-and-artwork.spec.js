const { test, expect } = require('@playwright/test');

/* Guards two things that are easy to break by accident:

   1. the default zoom. Fitting used to allow 125 %, which filled the screen with
      a starter circuit. It is now capped at 50 %. The cap is deliberately a
      CEILING, not a fixed value, so the assertion checks "no more than 50 %"
      rather than "exactly 50 %" -- a circuit too big for the window must still
      be allowed to shrink further, and pinning that down keeps the test honest.
   2. the AC source printing its own rating. It used to show a bare "AC", so the
      value was invisible until Properties was opened. */

async function boot(page) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  await page.goto('/');
}

test('a fitted circuit opens at no more than 50% zoom', async ({ page }) => {
  await boot(page);
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await page.waitForTimeout(800);

  const scale = await page.evaluate(() => window.CircuitLab.canvas.view.scale);
  expect(scale, 'the fitted zoom is capped at 50%').toBeLessThanOrEqual(0.5 + 1e-6);
  expect(scale, 'the circuit is still shown at a usable size').toBeGreaterThan(0.2);
  await expect(page.locator('#zoomReset')).toHaveText('50%');
});

test('zooming in by hand still goes past the 50% default', async ({ page }) => {
  await boot(page);
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await page.waitForTimeout(800);

  const before = await page.evaluate(() => window.CircuitLab.canvas.view.scale);
  await page.locator('#zoomIn').click();
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => window.CircuitLab.canvas.view.scale);
  expect(after, 'the user can still zoom in').toBeGreaterThan(before);
});

test('the AC source prints its voltage and frequency on the part', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.clearBoard({ skipConfirm: true, silent: true });
    app.canvas.addPart('ac-source');
  });
  await page.waitForTimeout(400);

  const read = () =>
    page.evaluate(() => {
      const app = window.CircuitLab;
      const part = app.project.parts.find((p) => p.type === 'ac-source');
      const el = app.canvas.partEls.get(part.id);
      const rating = el.querySelector('[data-role="ac-rating"]');
      return { text: rating ? rating.textContent : null };
    });

  const before = await read();
  expect(before.text, 'the rating is visible before the circuit is ever run').toContain('V');

  /* Changing the value must update the printed rating immediately, without
     pressing Run -- that is the whole point of printing it. */
  await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.type === 'ac-source');
    app.setPartProp(part, 'voltage', 12);
  });
  await page.waitForTimeout(300);

  const after = await read();
  expect(after.text, 'the new voltage is printed').toContain('12');
  expect(after.text, 'the frequency is still shown').toContain('Hz');
});

test('the multimeter keeps its live reading and dial on the new artwork', async ({ page }) => {
  await boot(page);
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await page.waitForTimeout(900);

  /* The real meter instance, not the palette thumbnail. */
  const live = await page.evaluate(() => {
    const app = window.CircuitLab;
    const mm = app.project.parts.find((p) => p.type === 'multimeter');
    const el = app.canvas.partEls.get(mm.id);
    return {
      value: el.querySelector('[data-role="meter-value"]').textContent,
      mode: el.querySelector('[data-role="meter-mode"]').textContent,
      dial: el.querySelector('[data-role="meter-dial"]').getAttribute('transform'),
    };
  });
  expect(live.value, 'a reading is displayed').not.toBe('');
  expect(live.mode).toBe('DC VOLTS');
  expect(live.dial, 'the dial is rotated for the volts position').toBe('rotate(-55 95 168)');

  /* Switching mode must still move the dial and relabel the display. */
  await page.evaluate(() => {
    const app = window.CircuitLab;
    const mm = app.project.parts.find((p) => p.type === 'multimeter');
    app.setPartProp(mm, 'mode', 'current');
  });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const app = window.CircuitLab;
    const mm = app.project.parts.find((p) => p.type === 'multimeter');
    const el = app.canvas.partEls.get(mm.id);
    return {
      mode: el.querySelector('[data-role="meter-mode"]').textContent,
      dial: el.querySelector('[data-role="meter-dial"]').getAttribute('transform'),
    };
  });
  expect(after.mode).toBe('DC AMPS');
  expect(after.dial, 'the dial swings to the amps position').toBe('rotate(0 95 168)');
});

test('the AC source artwork keeps its pins on the part edges', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.clearBoard({ skipConfirm: true, silent: true });
    app.canvas.addPart('ac-source');
  });
  await page.waitForTimeout(400);

  /* Redrawing the part is purely cosmetic, so the two electrical connection
     points must stay on the outline the netlist expects them to be on. If a
     redraw ever shifts a pin, wires would attach in the wrong place while the
     simulator still believed it was connected -- silently wrong, which is the
     worst kind.

     This used to assert literal coordinates (8, 40) and (72, 40) for an 80x80
     part. Those numbers changed when the part was enlarged to match the battery,
     and pinning the test to them would have made a legitimate resize fail while
     proving nothing about the invariant. What actually matters is stated here:
     two pins, one on each side, level with each other, inside the box. */
  const pins = await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.type === 'ac-source');
    return {
      def: AC.partDef(part).pins.map((p) => ({ id: p.id, x: p.x, y: p.y })),
      w: AC.partDef(part).w,
      h: AC.partDef(part).h,
    };
  });
  expect(pins.def.map((p) => p.id)).toEqual(['1', '2']);
  expect(pins.def[0].x).toBeLessThan(pins.def[1].x);
  /* Level with each other, and vertically centred on the body. */
  expect(pins.def[0].y).toBeCloseTo(pins.def[1].y, 3);
  expect(pins.def[0].y).toBeCloseTo(pins.h / 2, 0);
  /* Both inside the footprint, so a wire can always reach them. */
  for (const p of pins.def) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(pins.w);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(pins.h);
  }
  /* The reason the part was enlarged: it must now stand as tall as the battery. */
  const battery = await page.evaluate(() => {
    const d = AC.catalog['battery-9v'];
    return { w: d.w, h: d.h };
  });
  expect(pins.h).toBeGreaterThanOrEqual(battery.h);
});

test('the AC source keeps its live rating after a redraw', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.clearBoard({ skipConfirm: true, silent: true });
    const part = app.canvas.addPart('ac-source');
    const target = app.project.parts[app.project.parts.length - 1];
    app.setPartProp(target, 'voltage', 9);
    app.setPartProp(target, 'frequency', 60);
    return part && true;
  });
  await page.waitForTimeout(400);

  const read = await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.type === 'ac-source');
    const el = app.canvas.partEls.get(part.id);
    return el.querySelector('[data-role="ac-rating"]').textContent;
  });
  expect(read, 'the new values are shown on the part').toContain('9');
  expect(read).toContain('60');
  expect(read).toContain('Hz');
});
