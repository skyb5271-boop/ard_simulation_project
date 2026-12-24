const { test, expect } = require('@playwright/test');

/* Wire settings in the double-click panel.
 
   Until now colour and thickness were only reachable by selecting a wire and
   opening the Properties tab. Double-clicking a wire now opens a compact panel
   with both, so a busy board can be recoloured without leaving the canvas.
 
   The colour control is a row of NAMED chips, not bare dots. The Properties
   panel was rebuilt that way for a reason: unlabelled dots made choosing a
   colour trial and error, and the popover would have reintroduced exactly that. */

async function boot(page) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await expect(page.locator('#examplesModal')).not.toBeVisible();
  await page.waitForTimeout(700);
}

/* Double-click the middle of the first wire's drawn path.
 
   A synthetic `dblclick` event is not enough on its own: the canvas listens on
   the scene and resolves the wire from the event target, so the event has to
   start from an element that really carries `data-wire`. Dispatching on the
   wire-hit path keeps the handler on its normal code path. */
async function doubleClickWire(page) {
  return page.evaluate(() => {
    const hit = document.querySelector('path.wire-hit[data-wire]');
    if (!hit) return null;
    const wireId = hit.getAttribute('data-wire');
    hit.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: 400, clientY: 300 })
    );
    return wireId;
  });
}

test('double-clicking a wire offers colour and thickness', async ({ page }) => {
  await boot(page);
  const wireId = await doubleClickWire(page);
  expect(wireId).toBeTruthy();

  const panel = page.locator('#quickEdit');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-wire', wireId);
  /* Colour chips, one per named preset plus Auto. */
  const chips = panel.locator('[data-qe-wire-color]');
  expect(await chips.count()).toBe(11);
  /* And the thickness slider, on the same range as the Properties panel. */
  const slider = panel.locator('[data-qe-wire-width]');
  await expect(slider).toHaveCount(1);
  await expect(slider).toHaveAttribute('min', '0.5');
  await expect(slider).toHaveAttribute('max', '2.5');
});

test('every colour chip is named, not a bare dot', async ({ page }) => {
  await boot(page);
  await doubleClickWire(page);
  const names = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#quickEdit [data-qe-wire-color]')).map((b) =>
      (b.textContent || '').trim()
    )
  );
  expect(names.length).toBe(11);
  /* Auto first, then the ten named presets. */
  expect(names[0]).toBe('Auto');
  expect(names).toContain('Red');
  expect(names).toContain('Blue');
  expect(names).toContain('Black');
  /* No blank labels: a chip with no text would be an unlabelled dot again. */
  expect(names.filter((n) => n.length === 0)).toEqual([]);
});

test('picking a colour recolours the wire and keeps the panel open', async ({ page }) => {
  await boot(page);
  const wireId = await doubleClickWire(page);
  const panel = page.locator('#quickEdit');

  await panel.locator('[data-qe-wire-color="#e53935"]').click();
  await page.waitForTimeout(250);

  const state = await page.evaluate((id) => {
    const w = window.CircuitLab.project.wires.find((x) => x.id === id);
    const g = document.querySelector('.wire-g[data-id="' + id + '"] .wire');
    return { stored: (w && w.color) || '', stroke: g ? g.getAttribute('stroke') : null };
  }, wireId);
  expect(state.stored.toLowerCase()).toBe('#e53935');
  /* The wire on the canvas actually changed, not just the model. */
  expect((state.stroke || '').toLowerCase()).toBe('#e53935');
  /* Re-opening to show the new selection would be jarring; the panel stays. */
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-qe-wire-color="#e53935"]')).toHaveClass(/is-active/);
});

test('Auto clears the override and the wire returns to its net colour', async ({ page }) => {
  await boot(page);
  const wireId = await doubleClickWire(page);
  const panel = page.locator('#quickEdit');

  await panel.locator('[data-qe-wire-color="#e53935"]').click();
  await page.waitForTimeout(200);
  await panel.locator('[data-qe-wire-color=""]').click();
  await page.waitForTimeout(250);

  const stored = await page.evaluate((id) => {
    const w = window.CircuitLab.project.wires.find((x) => x.id === id);
    return (w && w.color) || '';
  }, wireId);
  expect(stored).toBe('');
});

test('the thickness slider redraws the wire live and commits once', async ({ page }) => {
  await boot(page);
  const wireId = await doubleClickWire(page);
  const panel = page.locator('#quickEdit');

  const before = await page.evaluate(() => {
    const g = document.querySelector('.wire-g');
    return getComputedStyle(g).getPropertyValue('--wire-w').trim();
  });

  await panel.locator('[data-qe-wire-width]').evaluate((el) => {
    el.value = '2.5';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(200);

  const live = await page.evaluate((id) => {
    const g = document.querySelector('.wire-g[data-id="' + id + '"]');
    return {
      var: g ? getComputedStyle(g).getPropertyValue('--wire-w').trim() : null,
      stored: (window.CircuitLab.project.wires.find((x) => x.id === id) || {}).thickness,
    };
  }, wireId);
  /* Redrawn while dragging, before any commit. */
  expect(parseFloat(live.var)).toBeCloseTo(2.5, 1);

  await panel.locator('[data-qe-wire-width]').evaluate((el) => {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(200);
  const committed = await page.evaluate(
    (id) => (window.CircuitLab.project.wires.find((x) => x.id === id) || {}).thickness,
    wireId
  );
  expect(committed).toBeCloseTo(2.5, 1);
  expect(parseFloat(before)).toBe(1);
});

test('the panel follows the wire it belongs to, and closes when it is deleted', async ({ page }) => {
  await boot(page);
  const wireId = await doubleClickWire(page);
  const panel = page.locator('#quickEdit');
  await expect(panel).toBeVisible();

  const before = await page.evaluate(() => window.CircuitLab.project.wires.length);
  await panel.locator('[data-qe-wire-delete]').click();
  await page.waitForTimeout(250);
  await expect(panel).toBeHidden();
  const state = await page.evaluate(
    (id) => ({
      count: window.CircuitLab.project.wires.length,
      stillThere: window.CircuitLab.project.wires.some((w) => w.id === id),
    }),
    wireId
  );
  /* Exactly the wire that was open is gone, not the whole circuit. */
  expect(state.count).toBe(before - 1);
  expect(state.stillThere).toBe(false);
});
