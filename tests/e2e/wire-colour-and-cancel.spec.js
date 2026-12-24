const { test, expect } = require('@playwright/test');

/* Two problems reported from real use:

   1. Picking a wire colour was trial and error. The palette was a row of twelve
      unlabelled 23 px dots, so the only way to learn what a dot was, was to
      click it and look at the wire. It is now a grid of named chips plus a
      visible custom well and a typable hex field.
   2. Right-clicking twice in quick succession while dragging a wire did
      nothing. Right-click was ignored outright and the browser menu suppressed,
      so a half-drawn wire stayed live and kept following the pointer with no
      obvious way to drop it. Right-click now cancels. */

async function boot(page, example) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="' + (example || 'meter') + '"]').click();
  await page.waitForTimeout(900);
}

const pinAt = (page, type, index) =>
  page.evaluate(
    ([t, i]) => {
      const app = window.CircuitLab;
      const part = app.project.parts.find((p) => p.type === t);
      const def = AC.partDef(part);
      const hit = document.querySelector(
        '.part[data-id="' + part.id + '"] [data-pin="' + def.pins[i].id + '"].pin-hit'
      );
      const b = hit.getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    },
    [type, index]
  );

test('the wire colour palette names every colour instead of showing bare dots', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.canvas.select({ kind: 'wire', id: app.project.wires[0].id });
  });
  await page.waitForTimeout(300);

  const names = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.wc-name')).map((e) => e.textContent.trim())
  );
  /* Named, not guessed: the common colours must all be readable. */
  expect(names).toContain('Auto');
  expect(names).toContain('Red');
  expect(names).toContain('Black');
  expect(names).toContain('Blue');
  expect(names.length, 'every preset is labelled').toBeGreaterThan(8);

  /* The chips must be big enough to click comfortably, not 23 px dots. */
  const box = await page.evaluate(() => {
    const b = document.querySelector('.wc-swatch').getBoundingClientRect();
    return { w: b.width, h: b.height };
  });
  expect(box.h, 'chips are a comfortable click target').toBeGreaterThan(20);
  expect(box.w, 'chips are wide enough to hold a label').toBeGreaterThan(60);
});

test('a named colour applies in one click and the hex field accepts a typed colour', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.canvas.select({ kind: 'wire', id: app.project.wires[0].id });
  });
  await page.waitForTimeout(300);

  /* One click on a named swatch, no hunting. */
  await page.locator('.wc-swatch', { hasText: 'Purple' }).first().click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.CircuitLab.project.wires[0].color)).toBe('#8e24aa');

  /* And a typed hex must be honoured. */
  await page.locator('.wire-hex').fill('#123456');
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.CircuitLab.project.wires[0].color)).toBe('#123456');
});

test('a partial hex is ignored rather than snapping the wire to black', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = window.CircuitLab;
    app.canvas.select({ kind: 'wire', id: app.project.wires[0].id });
  });
  await page.waitForTimeout(300);

  await page.locator('.wc-swatch', { hasText: 'Green' }).first().click();
  await page.waitForTimeout(150);
  const chosen = await page.evaluate(() => window.CircuitLab.project.wires[0].color);

  /* Type an incomplete value, the way a person types a hex code. */
  await page.locator('.wire-hex').fill('#12');
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(() => window.CircuitLab.project.wires[0].color),
    'a half-typed hex leaves the colour alone'
  ).toBe(chosen);
});

test('right-clicking twice while dragging a wire cancels it', async ({ page }) => {
  await boot(page);
  const a = await pinAt(page, 'resistor', 0);

  /* Start a wire and release, leaving it live. */
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 120, a.y - 70, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => !!window.CircuitLab.canvas.pending), 'wire is live').toBe(true);

  const wiresBefore = await page.evaluate(() => window.CircuitLab.project.wires.length);

  /* Two quick right-clicks, close together. */
  await page.mouse.click(a.x + 200, a.y - 120, { button: 'right' });
  await page.waitForTimeout(60);
  await page.mouse.click(a.x + 205, a.y - 122, { button: 'right' });
  await page.waitForTimeout(300);

  const after = await page.evaluate(() => ({
    pending: !!window.CircuitLab.canvas.pending,
    temp: window.CircuitLab.canvas.tempPath,
    waypoints: window.CircuitLab.canvas.waypoints.length,
    wires: window.CircuitLab.project.wires.length,
  }));
  expect(after.pending, 'the wire is cancelled').toBe(false);
  expect(after.temp, 'no ghost path is left behind').toBeFalsy();
  expect(after.waypoints, 'collected corners are discarded').toBe(0);
  expect(after.wires, 'no wire was created').toBe(wiresBefore);

  /* The pointer must not drag a path around any more. */
  await page.mouse.move(a.x + 350, a.y - 200, { steps: 6 });
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(() => window.CircuitLab.canvas.tempPath),
    'nothing follows the pointer'
  ).toBeFalsy();
});

test('right-click on a settled board does not disturb anything', async ({ page }) => {
  await boot(page);
  const before = await page.evaluate(() => ({
    parts: window.CircuitLab.project.parts.length,
    wires: window.CircuitLab.project.wires.length,
  }));
  await page.mouse.click(400, 400, { button: 'right' });
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => ({
    parts: window.CircuitLab.project.parts.length,
    wires: window.CircuitLab.project.wires.length,
  }));
  expect(after).toEqual(before);
});
