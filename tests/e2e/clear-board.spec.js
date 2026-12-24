const { test, expect } = require('@playwright/test');

/* Clear board: the button must empty the canvas completely, and undo must be
   able to bring the circuit back. Both are checked through the real UI, because
   the risk with a destructive button is not the array assignment -- it is that
   the canvas keeps drawing the old parts or that the undo snapshot is taken
   after the parts are already gone. */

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
  await page.waitForTimeout(700);
}

const counts = (page) =>
  page.evaluate(() => {
    const app = window.CircuitLab;
    return {
      parts: app.project.parts.length,
      wires: app.project.wires.length,
      drawnParts: document.querySelectorAll('.part[data-id]').length,
      drawnWires: document.querySelectorAll('.wire').length,
    };
  });

test('the clear-board button removes every part and wire', async ({ page }) => {
  await boot(page);
  page.on('dialog', (d) => d.accept());

  const before = await counts(page);
  expect(before.parts).toBeGreaterThan(0);
  expect(before.wires).toBeGreaterThan(0);

  await page.locator('#clearBoardBtn').click();
  await page.waitForTimeout(300);

  const after = await counts(page);
  expect(after.parts, 'no parts left in the project').toBe(0);
  expect(after.wires, 'no wires left in the project').toBe(0);
  expect(after.drawnParts, 'no part is still drawn on the canvas').toBe(0);
  expect(after.drawnWires, 'no wire is still drawn on the canvas').toBe(0);
});

test('clearing the board can be undone', async ({ page }) => {
  await boot(page);
  page.on('dialog', (d) => d.accept());

  const before = await counts(page);
  await page.locator('#clearBoardBtn').click();
  await page.waitForTimeout(300);
  expect((await counts(page)).parts).toBe(0);

  /* Undo through the real toolbar button, not by calling app.undo(). */
  await page.locator('#undoBtn').click();
  await page.waitForTimeout(300);

  const restored = await counts(page);
  expect(restored.parts, 'undo restores every part').toBe(before.parts);
  expect(restored.wires, 'undo restores every wire').toBe(before.wires);
  expect(restored.drawnParts).toBe(before.parts);
});

test('clearing an already-empty board is a no-op and asks nothing', async ({ page }) => {
  await boot(page);
  page.on('dialog', (d) => d.accept());
  await page.locator('#clearBoardBtn').click();
  await page.waitForTimeout(250);

  /* Second press: nothing to lose, so no confirmation dialog may appear. */
  let asked = false;
  page.on('dialog', () => {
    asked = true;
  });
  await page.locator('#clearBoardBtn').click();
  await page.waitForTimeout(250);

  expect(asked, 'no confirmation on an empty board').toBe(false);
  expect((await counts(page)).parts).toBe(0);
});

test('the board stays empty and usable after clearing', async ({ page }) => {
  await boot(page);
  page.on('dialog', (d) => d.accept());
  await page.locator('#clearBoardBtn').click();
  await page.waitForTimeout(250);

  /* Adding a part to the empty board must work, which proves the canvas was
     reset cleanly rather than left in a broken half-cleared state. */
  await page.evaluate(() => window.CircuitLab.canvas.addPart('resistor'));
  await page.waitForTimeout(250);

  const after = await counts(page);
  expect(after.parts, 'a part can be added again').toBe(1);
  expect(after.drawnParts, 'the new part is drawn').toBe(1);
});
