/* Share links and embed mode (Phase 2).
   Run with: npx playwright test tests/e2e/share.spec.js */
const { test, expect } = require('@playwright/test');

const EXAMPLES = {
  blink: (AC) => AC.examples.find((e) => e.id === 'blink').build(),
  seven: (AC) => AC.examples.find((e) => e.id === 'seven').build(),
};

async function boot(page, hash) {
  await page.goto('/' + (hash || ''));
  await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
}

test.describe('share links', () => {
  test('copies a link that reopens the same circuit in a clean browser', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await boot(page);
    await page.evaluate((src) => {
      const AC = window.AC;
      const build = new Function('AC', 'return (' + src + ')(AC)');
      window.CircuitLab.loadProject(build(AC), { fit: true });
    }, EXAMPLES.seven.toString());
    await page.waitForTimeout(300);

    const before = await page.evaluate(() => ({
      parts: window.CircuitLab.project.parts.length,
      wires: window.CircuitLab.project.wires.length,
      name: window.CircuitLab.project.name,
    }));

    const url = await page.evaluate(async () => {
      const res = await window.AC.Share.encode(window.CircuitLab.project, {
        base: location.href.split('#')[0],
      });
      return res.url;
    });
    expect(url).toContain('#/p/');
    /* A share link must stay short enough to paste into a chat message. */
    expect(url.length).toBeLessThan(8000);

    /* A brand-new context has no IndexedDB and no saved settings. */
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await page2.goto(url);
    await page2.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    await page2.waitForTimeout(400);

    const after = await page2.evaluate(() => ({
      parts: window.CircuitLab.project.parts.length,
      wires: window.CircuitLab.project.wires.length,
      name: window.CircuitLab.project.name,
    }));
    expect(after).toEqual(before);

    await ctx.close();
    await ctx2.close();
  });

  test('a damaged share link warns and still opens the app', async ({ page }) => {
    await page.goto('/#/p/zzzznotacircuit');
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    /* The app keeps working with some project loaded. */
    const parts = await page.evaluate(() => window.CircuitLab.project.parts.length);
    expect(parts).toBeGreaterThan(0);
    await expect(page.locator('#stage')).toBeVisible();
  });

  test('the canvas can be used after a shared circuit opens', async ({ page }) => {
    await boot(page);
    const url = await page.evaluate(async () => {
      const AC = window.AC;
      window.CircuitLab.loadProject(AC.examples[0].build(), { fit: true });
      const res = await AC.Share.encode(window.CircuitLab.project, { base: location.href.split('#')[0] });
      return res.url;
    });
    await page.goto('about:blank');
    await page.goto(url);
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    await page.waitForTimeout(400);
    /* Editing a shared copy must work (it is not read-only). */
    const added = await page.evaluate(() => {
      const before = window.CircuitLab.project.parts.length;
      window.CircuitLab.canvas.addPart('led', { x: 400, y: 300 });
      return window.CircuitLab.project.parts.length - before;
    });
    expect(added).toBe(1);
  });
});

test.describe('embed mode', () => {
  test('?embed=1 hides the chrome, fills the frame and is read-only', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 560 });
    await page.goto('/?embed=1');
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    await page.waitForTimeout(600);

    await expect(page.locator('#stage')).toBeVisible();
    for (const sel of ['.topbar', '.statusbar', '.palette', '.side']) {
      await expect(page.locator(sel)).toBeHidden();
    }

    const box = await page.locator('#stage').boundingBox();
    expect(Math.round(box.width)).toBe(900);
    expect(Math.round(box.height)).toBe(560);

    /* Read-only: adding a part is refused. */
    const grew = await page.evaluate(() => {
      const before = window.CircuitLab.project.parts.length;
      window.CircuitLab.canvas.addPart('led', { x: 100, y: 100 });
      return window.CircuitLab.project.parts.length !== before;
    });
    expect(grew).toBe(false);
    expect(await page.evaluate(() => window.CircuitLab.canvas.readOnly)).toBe(true);
  });

  test('embed still zooms so the viewer can look around', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 560 });
    await page.goto('/?embed=1');
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    await page.waitForTimeout(600);
    const before = await page.evaluate(() => window.CircuitLab.canvas.view.scale);
    await page.mouse.move(450, 280);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => window.CircuitLab.canvas.view.scale);
    expect(after).toBeGreaterThan(before);
  });

  test('?run=0 does not autostart the sketch', async ({ page }) => {
    await page.goto('/?embed=1&run=0');
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => window.CircuitLab.running)).toBe(false);
  });
});
