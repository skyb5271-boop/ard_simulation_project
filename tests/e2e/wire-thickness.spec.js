const { test, expect } = require('@playwright/test');

/* Wire customization, thickness half. The user asked for a slider rather than
   presets, so the control is a range input and every wire layer scales with it.

   A wire is drawn as several stacked paths -- shadow, glow, edge, line, shine --
   plus the two end plugs. Setting each width by hand would let them drift out of
   step, so they all derive from one --wire-w custom property carried on the
   wire's group. These tests check the property drives the layers, that the ends
   grow with the wire, and that a circuit without a stored thickness looks
   exactly as it did before. */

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

async function widths(page) {
  return page.evaluate(() => {
    const g = document.querySelector('.wire-g');
    const w = (sel) => {
      const el = g.querySelector(sel);
      return el ? parseFloat(getComputedStyle(el).strokeWidth) : null;
    };
    return {
      var: getComputedStyle(g).getPropertyValue('--wire-w').trim(),
      line: w('.wire'),
      shine: w('.wire-shine'),
      edge: w('.wire-edge'),
      glow: w('.wire-glow'),
      plug: parseFloat(g.querySelector('.wire-plug').getAttribute('r')),
    };
  });
}

async function setThickness(page, value) {
  await page.evaluate(() => {
    const w = window.CircuitLab.project.wires[0];
    window.CircuitLab.canvas.select({ kind: 'wire', id: w.id });
  });
  await page.waitForTimeout(250);
  await page.evaluate((v) => {
    const el = document.querySelector('input[data-wire-key="thickness"]');
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(250);
}

test('a wire without a stored thickness keeps its original weight', async ({ page }) => {
  await boot(page);
  const w = await widths(page);
  expect(w.var).toBe('1');
  expect(w.line).toBeCloseTo(3.6, 1);
  expect(w.shine).toBeCloseTo(1.15, 1);
});

test('the thickness slider is offered for a selected wire', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const wire = window.CircuitLab.project.wires[0];
    window.CircuitLab.canvas.select({ kind: 'wire', id: wire.id });
  });
  await page.waitForTimeout(250);
  const slider = page.locator('input[data-wire-key="thickness"]');
  await expect(slider).toHaveCount(1);
  await expect(slider).toHaveAttribute('min', '0.5');
  await expect(slider).toHaveAttribute('max', '2.5');
});

test('every wire layer scales together when thickness changes', async ({ page }) => {
  await boot(page);
  /* Measure the wire BEFORE selecting it: a selected wire is drawn slightly
     heavier, so comparing against that width would fold the selection
     highlight into the ratio and make the numbers meaningless. */
  const before = await widths(page);

  await setThickness(page, 2.5);
  const thick = await widths(page);
  expect(parseFloat(thick.var)).toBeCloseTo(2.5, 1);
  expect(thick.line).toBeGreaterThan(before.line);
  expect(thick.shine).toBeGreaterThan(before.shine);
  expect(thick.edge).toBeGreaterThan(before.edge);
  expect(thick.glow).toBeGreaterThan(before.glow);

  /* The layers keep their proportions, so a thick wire is the same shape as a
     thin one rather than a fat line with a hairline highlight. Compare the
     selected wire at two thicknesses so the highlight cancels out. */
  await setThickness(page, 1);
  const normal = await widths(page);
  await setThickness(page, 2.5);
  const thickSel = await widths(page);
  expect(thickSel.line / normal.line).toBeCloseTo(2.5, 1);
  expect(thickSel.shine / normal.shine).toBeCloseTo(2.5, 1);

  await setThickness(page, 0.5);
  const thin = await widths(page);
  expect(thin.line).toBeLessThan(normal.line);
  expect(thin.shine).toBeLessThan(normal.shine);
});

test('the end plugs grow with the wire so the ends still match', async ({ page }) => {
  await boot(page);
  const before = await widths(page);
  await setThickness(page, 2.5);
  const after = await widths(page);
  expect(after.plug).toBeGreaterThan(before.plug);
});

test('the thickness label describes the weight in words', async ({ page }) => {
  await boot(page);
  const labelAt = async (v) => {
    await setThickness(page, v);
    return page.evaluate(() => {
      const el = document.querySelector('[data-value-for="thickness"]');
      return el ? el.textContent.trim() : null;
    });
  };
  expect(await labelAt(1)).toBe('Normal');
  expect(await labelAt(0.5)).toBe('Thin');
  expect(await labelAt(2.5)).toBe('Thick');
});
