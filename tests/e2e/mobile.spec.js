/* Phase 4 — reach: touch targets, phone layout and keyboard navigation.
   Run with: npx playwright test tests/e2e/mobile.spec.js */
const { test, expect } = require('@playwright/test');

const PHONE = { width: 390, height: 844 };
const SE = { width: 375, height: 667 };

async function boot(page) {
  await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
  await page.waitForTimeout(500);
}

function boxesOverlap(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y);
}

/* Touch-target audit shared by the layout tests. */
async function smallTargets(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.topbar button, .mobile-tools button, .zoom-controls button')]
      .filter((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && (b.width < 44 || b.height < 44);
      })
      .map((el) => ({
        id: el.id || el.getAttribute('aria-label') || 'btn',
        w: Math.round(el.getBoundingClientRect().width),
        h: Math.round(el.getBoundingClientRect().height),
      }))
  );
}

test.describe('phone layout', () => {
  for (const [name, size] of [
    ['iPhone SE', SE],
    ['iPhone 12', PHONE],
  ]) {
    test(`${name}: no horizontal overflow and the canvas fills the width`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto('/');
      await boot(page);

      const r = await page.evaluate(() => {
        const stage = document.getElementById('stage').getBoundingClientRect();
        return {
          scrollW: document.documentElement.scrollWidth,
          innerW: window.visualViewport ? Math.round(window.visualViewport.width) : window.innerWidth,
          stageW: Math.round(stage.width),
          stageH: Math.round(stage.height),
        };
      });
      /* The page must not be wider than the screen: that is what makes a
         phone layout feel broken (content drifts off the right edge). */
      expect(r.scrollW).toBeLessThanOrEqual(r.innerW);
      expect(r.stageW).toBeGreaterThan(r.innerW * 0.9);
      expect(r.stageH).toBeGreaterThan(300);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('floating tools and zoom controls do not cover each other or the status bar', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await boot(page);
    const r = await page.evaluate(() => {
      const b = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return {
          x: box.x,
          y: box.y,
          right: box.right,
          bottom: box.bottom,
          width: box.width,
          height: box.height,
        };
      };
      return { tools: b('.mobile-tools'), zoom: b('.zoom-controls'), status: b('.statusbar') };
    });
    expect(r.tools).not.toBeNull();
    expect(r.zoom).not.toBeNull();
    expect(boxesOverlap(r.tools, r.zoom)).toBe(false);
    expect(boxesOverlap(r.tools, r.status)).toBe(false);
    expect(boxesOverlap(r.zoom, r.status)).toBe(false);
    await ctx.close();
  });

  test('primary controls meet the 44px touch minimum', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await boot(page);
    expect(await smallTargets(page)).toEqual([]);
    await ctx.close();
  });

  test('undo is reachable without a keyboard on a narrow phone', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: SE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    /* A stored embed/read-only flag from another test would block adding a part,
       so make sure the app comes up as an editable board. */
    await page.addInitScript(() => {
      try {
        globalThis.localStorage.setItem('circuitlab:tourDone', '1');
      } catch (e) {
        /* ignore */
      }
    });
    await page.goto('/');
    await boot(page);
    /* The top-bar undo pair is hidden at this width, so the menu must carry it. */
    const r = await page.evaluate(() => ({
      topbarUndoVisible:
        getComputedStyle(document.getElementById('undoBtn').parentElement).display !== 'none',
      menuUndoExists: !!document.getElementById('menuUndo'),
    }));
    expect(r.topbarUndoVisible).toBe(false);
    expect(r.menuUndoExists).toBe(true);

    /* It works: add a part, then undo from the menu.

       The whole sequence runs inside one evaluate: a part is added, committed and
       then undone, so the assertion is about the delta rather than an absolute
       count. That keeps it independent of whatever project happened to be open
       (another test may have left one in storage) while still proving the menu's
       undo really removes the part. */
    const result = await page.evaluate(async () => {
      window.CircuitLab.commit(true);
      const before = window.CircuitLab.project.parts.length;
      const added = window.CircuitLab.canvas.addPart('led', { x: 300, y: 300 });
      window.CircuitLab.commit();
      const addedId = added && added.id;
      const afterAdd = window.CircuitLab.project.parts.length;

      const undoEl = document.getElementById('menuUndo');
      undoEl.click();
      /* Give the undo a frame to apply. */
      await new Promise((r) => setTimeout(r, 50));
      return {
        before: before,
        afterAdd: afterAdd,
        after: window.CircuitLab.project.parts.length,
        stillThere: window.CircuitLab.project.parts.some((p) => p.id === addedId),
      };
    });
    /* The add took effect, and the menu's undo took it back off the board. */
    expect(result.afterAdd).toBe(result.before + 1);
    expect(result.stillThere).toBe(false);
    expect(result.after).toBe(result.before);
    await ctx.close();
  });
});

test.describe('keyboard reach', () => {
  test('every tab stop has a visible focus indicator', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await boot(page);
    const bad = [];
    for (let i = 0; i < 24; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return null;
        const cs = getComputedStyle(a);
        const b = a.getBoundingClientRect();
        if (!b.width || !b.height) return null;
        const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
        const hasShadow = cs.boxShadow !== 'none';
        return hasOutline || hasShadow
          ? null
          : { id: a.id || a.className || a.tagName, outline: cs.outlineStyle, shadow: cs.boxShadow };
      });
      if (info) bad.push(info);
    }
    expect(bad).toEqual([]);
  });

  test('the code editor shows focus and accepts typing', async ({ page }) => {
    await page.goto('/');
    await boot(page);
    await page.evaluate(() => {
      const ed = document.getElementById('codeInput');
      ed.focus();
    });
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('codeInput'));
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
    });
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBeGreaterThan(0);
    await expect(page.locator('#codeInput')).toBeFocused();
  });

  test('the sketch can be run from the keyboard alone', async ({ page }) => {
    await page.goto('/');
    await boot(page);
    await page.locator('#codeInput').focus();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.CircuitLab.running)).toBe(true);
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.CircuitLab.running)).toBe(false);
  });
});

test.describe('touch drawing', () => {
  test('tapping a wire selects it and highlights its net', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await boot(page);
    /* A wire over open board, not over the breadboard.

       The original version of this test tapped a wire in the blink example, a
       circuit packed with breadboard holes. On a touch screen the browser
       adjusts a tap onto a nearby hit target, so a tap that lands on a wire
       lying across the board is handed to the hole beside it. That is the
       browser doing its job, not a fault in the wire, but it makes the example
       unusable for proving the wire's own behaviour. Two parts far apart give
       the wire a stretch with nothing else to catch the tap. */
    await page.evaluate(() => {
      window.CircuitLab.loadProject(
        {
          parts: [
            { id: 'r1', type: 'resistor', x: -150, y: -90, rot: 0, props: { value: 220 } },
            { id: 'r2', type: 'resistor', x: 120, y: 120, rot: 0, props: { value: 220 } },
          ],
          wires: [{ id: 'w1', a: { part: 'r1', pin: '2' }, b: { part: 'r2', pin: '1' } }],
          code: '',
        },
        { fit: true }
      );
    });
    await page.waitForTimeout(700);

    /* Sample a point that is actually painted on the wire path and far enough
       from any part or pin that a touch cannot be adjusted onto one. */
    const pt = await page.evaluate(() => {
      const hits = [...document.querySelectorAll('#layerWires .wire-hit')];
      for (const el of hits) {
        const len = el.getTotalLength();
        const m = el.getScreenCTM();
        for (let f = 0.2; f < 0.95; f += 0.05) {
          const p0 = el.getPointAtLength(len * f);
          const sx = m.a * p0.x + m.c * p0.y + m.e;
          const sy = m.b * p0.x + m.d * p0.y + m.f;
          const hit = document.elementFromPoint(sx, sy);
          /* Skip points where the wire crosses a part body: there the part wins
             the tap on purpose, so a tap there proves nothing about wires. */
          const overPart = document.elementsFromPoint(sx, sy).some((el) => el.closest && el.closest('.part'));
          /* A press near a pin belongs to that pin, on purpose: that is how
             wiring starts, and at phone zoom the halo reaches over a wire that
             passes beside it. Skip points that close to any pin, and points
             where the wire crosses a part body, so the tap proves what the test
             claims: a tap on open wire selects the wire. */
          const pins = [...document.querySelectorAll('.pin-hit')].map((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          });
          const nearPin = pins.some((q) => Math.hypot(q.x - sx, q.y - sy) < 12);
          if (hit && hit.getAttribute('class') === 'wire-hit' && !overPart && !nearPin)
            return { x: sx, y: sy };
        }
      }
      return null;
    });
    expect(pt).not.toBeNull();

    await page.touchscreen.tap(pt.x, pt.y);
    await page.waitForTimeout(300);
    const sel = await page.evaluate(() => window.CircuitLab.canvas.selection);
    expect(sel && sel.kind).toBe('wire');
    expect(
      await page.evaluate(() => document.getElementById('layerWires').classList.contains('net-dimmed'))
    ).toBe(true);
    await ctx.close();
  });

  test('two taps on pins draw a wire', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await boot(page);
    await page.waitForTimeout(500);

    const pts = await page.evaluate(() => {
      const pins = [...document.querySelectorAll('[data-pin]')];
      const centre = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      };
      return { first: centre(pins[0]), second: centre(pins[pins.length - 1]) };
    });

    const before = await page.evaluate(() => window.CircuitLab.project.wires.length);
    await page.touchscreen.tap(pts.first.x, pts.first.y);
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => !!window.CircuitLab.canvas.pending)).toBe(true);
    await page.touchscreen.tap(pts.second.x, pts.second.y);
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => window.CircuitLab.project.wires.length);
    expect(after).toBe(before + 1);
    await ctx.close();
  });
});

test.describe('undo onto an empty board', () => {
  /* Regression: sanitizeProject used to reject a project with no parts, so
     applySnapshot bailed out and undo could never return you to an empty
     schematic — undoing the first part you place left it on the board. */
  test('undoing the first part restores an empty board', async ({ page }) => {
    await page.goto('/');
    await boot(page);
    const r = await page.evaluate(async () => {
      const empty = window.AC.examples.find((e) => e.id === 'blink').build();
      empty.parts = [];
      empty.wires = [];
      window.CircuitLab.loadProject(empty);
      await new Promise((res) => setTimeout(res, 400));
      window.CircuitLab.commit(true);

      window.CircuitLab.canvas.addPart('led', { x: 300, y: 300 });
      window.CircuitLab.commit();
      const added = window.CircuitLab.project.parts.length;

      window.CircuitLab.undo();
      await new Promise((res) => setTimeout(res, 60));
      return { added, undone: window.CircuitLab.project.parts.length };
    });
    expect(r.added).toBe(1);
    expect(r.undone).toBe(0);
  });

  test('a project with no parts is accepted as valid', async ({ page }) => {
    await page.goto('/');
    await boot(page);
    const r = await page.evaluate(() => {
      const san = window.CircuitLab.sanitizeProject({ name: 'blank', code: '', parts: [], wires: [] });
      return { ok: !!san, parts: san ? san.parts.length : null };
    });
    expect(r.ok).toBe(true);
    expect(r.parts).toBe(0);
  });
});
