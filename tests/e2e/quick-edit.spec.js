const { test, expect } = require('@playwright/test');

/* Double-clicking a part opens a quick-edit popover so a resistor value, an LED
   colour or a battery type can be changed without going through the Properties
   tab. Every click must re-solve the circuit straight away. */

async function bootWithBlink(page) {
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
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="blink"]').click();
  await expect(page.locator('#examplesModal')).not.toBeVisible();
  return errors;
}

/* Blink has no battery, and the board/breadboard expose no editable props, so
   tests must target a part that really has something to quick-edit. */
async function openOnEditablePart(page) {
  return page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => Object.keys(p.props || {}).length > 0);
    if (!part) return null;
    app.canvas.select({ kind: 'part', id: part.id });
    app.openQuickEdit(part, { clientX: 500, clientY: 400 });
    return part.id;
  });
}

test('double-clicking a part opens the quick-edit popover', async ({ page }) => {
  const errors = await bootWithBlink(page);

  // Fill the popover exactly as the canvas would, without needing a pixel hit.
  await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.type === 'resistor') || app.project.parts[0];
    app.canvas.select({ kind: 'part', id: part.id });
    app.openQuickEdit(part, { clientX: 520, clientY: 420 });
  });

  const qe = page.locator('#quickEdit');
  await expect(qe).toBeVisible();
  await expect(qe.locator('.quickedit-title')).not.toBeEmpty();
  // The free-entry field is always there, and a part with standard values
  // offers the catalogue dropdown (chips are kept for props without a list).
  await expect(qe.locator('[data-qe-input]').first()).toBeVisible();
  const hasSelect = await qe.locator('[data-qe-select]').count();
  const hasChip = await qe.locator('.quickedit-chip').count();
  expect(hasSelect + hasChip).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});

test('the standard-value dropdown changes the value and re-solves the circuit', async ({ page }) => {
  await bootWithBlink(page);

  const before = await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.type === 'resistor') || app.project.parts[0];
    app.canvas.select({ kind: 'part', id: part.id });
    app.openQuickEdit(part, { clientX: 500, clientY: 400 });
    return Number(part.props.value);
  });

  // Choose a different standard value from the dropdown.
  const picked = await page.evaluate(() => {
    const app = window.CircuitLab;
    const part = app.project.parts.find((p) => p.id === app.els.quickEdit.dataset.part);
    const sel = app.els.quickEdit.querySelector('[data-qe-select]');
    const other = Array.from(sel.options).find(
      (o) => o.value !== 'custom' && Number(o.value) !== Number(part.props.value)
    );
    const value = Number(other.value);
    sel.value = other.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { value, now: Number(part.props.value) };
  });

  expect(picked.now).toBe(picked.value);
  expect(picked.now).not.toBe(before);

  // The popover stays open so several presets can be tried in a row.
  await expect(page.locator('#quickEdit')).toBeVisible();
});

test('an LED colour swatch repaints the part', async ({ page }) => {
  await bootWithBlink(page);

  const result = await page.evaluate(() => {
    const app = window.CircuitLab;
    const led = app.project.parts.find((p) => p.type === 'led');
    app.canvas.select({ kind: 'part', id: led.id });
    app.openQuickEdit(led, { clientX: 480, clientY: 380 });
    const swatches = Array.from(app.els.quickEdit.querySelectorAll('[data-qe-color]'));
    const target = swatches.find((s) => s.getAttribute('data-qe-color') !== String(led.props.color));
    const wanted = target.getAttribute('data-qe-color');
    target.click();
    return { wanted, now: String(led.props.color), count: swatches.length };
  });

  expect(result.count).toBeGreaterThan(1);
  expect(result.now).toBe(result.wanted);
});

test('Escape closes the popover', async ({ page }) => {
  await bootWithBlink(page);

  await openOnEditablePart(page);
  await expect(page.locator('#quickEdit')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('#quickEdit')).toBeHidden();
});

test('the blank area of the schematic dismisses the popover', async ({ page }) => {
  await bootWithBlink(page);

  await openOnEditablePart(page);
  await expect(page.locator('#quickEdit')).toBeVisible();

  await page.mouse.click(1200, 820);
  await expect(page.locator('#quickEdit')).toBeHidden();
});

test('the popover also carries a battery-type choice', async ({ page }) => {
  await bootWithBlink(page);

  /* The blink example has no battery, so load the meter example, which does. */
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await expect(page.locator('#examplesModal')).not.toBeVisible();

  const cells = await page.evaluate(() => {
    const app = window.CircuitLab;
    const bat = app.project.parts.find((p) => p.type === 'battery-9v');
    if (!bat) return [];
    app.canvas.select({ kind: 'part', id: bat.id });
    app.openQuickEdit(bat, { clientX: 460, clientY: 360 });
    return Array.from(app.els.quickEdit.querySelectorAll('[data-qe-cell]')).map((c) =>
      c.getAttribute('data-qe-cell')
    );
  });

  expect(cells.length).toBeGreaterThan(1);
});

/* After any quick-edit change the circuit must re-solve on its own: the LED
   current must change without pressing Run or reloading anything.

   Only non-destructive presets are used here. 100 ohm would push ~65 mA through
   the red LED and destroy it (correct behaviour, but it makes the reading 0), so
   the test moves UP in resistance instead. */
test('a quick-edit change refreshes the circuit immediately', async ({ page }) => {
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
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await page.waitForTimeout(700);

  const result = await page.evaluate(() => {
    const app = window.CircuitLab;
    const r = app.project.parts.find((p) => p.type === 'resistor');
    const led = app.project.parts.find((p) => p.type === 'led');
    const read = () => (app.sim.states()[led.id].current || 0) * 1000;

    const startR = Number(r.props.value);
    const startI = read();

    // Open the popover and click a LARGER (safe) preset chip.
    app.canvas.select({ kind: 'part', id: r.id });
    app.openQuickEdit(r, { clientX: 600, clientY: 420 });
    const sel = app.els.quickEdit.querySelector('[data-qe-select]');
    const opt = Array.from(sel.options).find((o) => o.value !== 'custom' && Number(o.value) > startR);
    const newR = Number(opt.value);
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));

    const afterI = read();
    return {
      startR,
      startI,
      newR,
      afterI,
      finalR: Number(r.props.value),
      burned: !!app.sim.states()[led.id].burned,
    };
  });

  expect(result.finalR).toBe(result.newR);
  expect(result.burned).toBe(false);
  // A smaller current means the network really re-solved, not a stale reading.
  expect(result.afterI).toBeLessThan(result.startI);
  expect(result.afterI).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

/* A destructive edit must also propagate: the LED has to go dark on its own. */
test('lowering the resistor to a destructive value burns the LED without a re-run', async ({ page }) => {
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
  await page.waitForTimeout(700);

  const out = await page.evaluate(() => {
    const app = window.CircuitLab;
    const r = app.project.parts.find((p) => p.type === 'resistor');
    const led = app.project.parts.find((p) => p.type === 'led');
    app.canvas.select({ kind: 'part', id: r.id });
    app.openQuickEdit(r, { clientX: 600, clientY: 420 });
    const sel = app.els.quickEdit.querySelector('[data-qe-select]');
    const opt = Array.from(sel.options).find(
      (o) => o.value !== 'custom' && Number(o.value) < Number(r.props.value)
    );
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const st = app.sim.states()[led.id];
    return { burned: !!st.burned, current: st.current || 0 };
  });

  expect(out.burned).toBe(true);
  expect(out.current).toBe(0);
});

/* The gesture that actually matters: a double-click on the part's BODY.
   The body group carries `data-id`; only the pin circles carry `data-part`, so
   a handler looking for `data-part` finds a 7px pin and the popover never opens.
   These tests use a real mouse double-click, not a direct call. */
test('a real double-click on the part body opens the popover', async ({ page }) => {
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
  await page.waitForTimeout(600);

  for (const type of ['resistor', 'led', 'battery-9v']) {
    const pt = await page.evaluate((t) => {
      const app = window.CircuitLab;
      const p = app.project.parts.find((x) => x.type === t);
      const el = document.querySelector('.part[data-id="' + p.id + '"]');
      if (!el) return null;
      const b = el.getBoundingClientRect();
      // A point on the body, away from the pins at the edges.
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }, type);

    expect(pt, 'part ' + type + ' has a body element').not.toBeNull();
    await page.evaluate(() => window.CircuitLab.closeQuickEdit());
    await page.mouse.dblclick(pt.x, pt.y);

    const qe = page.locator('#quickEdit');
    await expect(qe, 'popover opens for ' + type).toBeVisible();
    await expect(qe.locator('.quickedit-title')).not.toBeEmpty();
    // Every part offers at least one way to edit it: a standard-value dropdown,
    // preset chips, an LED colour swatch or a battery-type chip.
    const editables =
      (await qe.locator('[data-qe-select]').count()) +
      (await qe.locator('[data-qe-input]').count()) +
      (await qe.locator('.quickedit-chip').count()) +
      (await qe.locator('.quickedit-swatch').count());
    expect(editables, type + ' offers a control').toBeGreaterThan(0);
  }
});
