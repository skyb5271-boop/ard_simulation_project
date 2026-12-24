const { test, expect } = require('@playwright/test');
async function load(page) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* localStorage can be unavailable in a locked-down context */
    }
  });
  await page.goto('/');
  await page.locator('#examplesBtn').click();
  await page.locator('.example-card[data-example="meter"]').click();
  await page.waitForTimeout(1200);
}
async function partPt(page, type) {
  return page.evaluate((t) => {
    const app = window.CircuitLab;
    const p = app.project.parts.find((x) => x.type === t);
    const el = document.querySelector('.part[data-id="' + p.id + '"]');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return {
      x: Math.round(b.left + b.width / 2),
      y: Math.round(b.top + b.height / 2),
      cx: b.left + b.width / 2,
      cy: b.top + b.height / 2,
      id: p.id,
    };
  }, type);
}

test('a single click on a part opens its settings, like Tinkercad', async ({ page }) => {
  await load(page);
  const pt = await partPt(page, 'resistor');
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const e = document.getElementById('quickEdit');
    return {
      hidden: e.hidden,
      sel: !!e.querySelector('[data-qe-select]'),
      opts: Array.from(e.querySelectorAll('[data-qe-select] option')).map((o) => o.textContent),
    };
  });
  console.log('CLICK', JSON.stringify(r));
  expect(r.hidden).toBe(false);
  expect(r.sel).toBe(true);
});

test('dragging a part never opens the settings panel', async ({ page }) => {
  await load(page);
  const pt = await partPt(page, 'resistor');
  await page.evaluate(() => window.CircuitLab.closeQuickEdit());
  await page.mouse.move(pt.cx, pt.cy);
  await page.mouse.down();
  await page.mouse.move(pt.cx + 60, pt.cy + 40, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => document.getElementById('quickEdit').hidden);
  console.log('DRAG_HIDDEN', r);
  expect(r).toBe(true);
});

test('the standard-value dropdown changes the part and redraws it', async ({ page }) => {
  await load(page);
  const pt = await partPt(page, 'resistor');
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(300);
  const before = await page.evaluate(
    () => window.CircuitLab.project.parts.find((p) => p.type === 'resistor').props.value
  );
  await page.selectOption('#quickEdit [data-qe-select]', '4700');
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => {
    const p = window.CircuitLab.project.parts.find((x) => x.type === 'resistor');
    return {
      value: p.props.value,
      bands: document.querySelector('.part[data-id="' + p.id + '"]').innerHTML.length,
    };
  });
  console.log('DROPDOWN before', before, 'after', JSON.stringify(after));
  expect(after.value).toBe(4700);
});

test('a typed value outside the list selects Custom and is kept', async ({ page }) => {
  await load(page);
  const pt = await partPt(page, 'resistor');
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(300);
  await page.fill('#quickEdit [data-qe-input]', '1234');
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const p = window.CircuitLab.project.parts.find((x) => x.type === 'resistor');
    const sel = document.querySelector('#quickEdit [data-qe-select]');
    return { value: p.props.value, selected: sel ? sel.value : null };
  });
  console.log('CUSTOM', JSON.stringify(r));
  expect(r.value).toBe(1234);
  expect(r.selected).toBe('custom');
});
