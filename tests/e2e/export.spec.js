/* Image export (Phase 3): the serialised SVG must be well-formed, cropped to
   the drawing, and rasterisable to PNG.
   Run with: npx playwright test tests/e2e/export.spec.js */
const { test, expect } = require('@playwright/test');

async function loadTraffic(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
  await page.evaluate(() => {
    const ex = window.AC.examples.find((e) => e.id === 'traffic');
    window.CircuitLab.loadProject(ex.build(), { fit: true });
  });
  await page.waitForTimeout(500);
}

test.describe('image export', () => {
  test('breadboard view exports a well-formed, cropped SVG', async ({ page }) => {
    await loadTraffic(page);
    const out = await page.evaluate(() => {
      const res = window.CircuitLab.currentViewSvg();
      const doc = new DOMParser().parseFromString(res.svg, 'image/svg+xml');
      return {
        parseError: !!doc.querySelector('parsererror'),
        tag: doc.documentElement.tagName,
        width: doc.documentElement.getAttribute('width'),
        height: doc.documentElement.getAttribute('height'),
        viewBox: doc.documentElement.getAttribute('viewBox'),
        boxes: doc.querySelectorAll('rect').length,
        texts: doc.querySelectorAll('text').length,
        hasStyle: doc.querySelectorAll('style').length > 0,
        w: res.width,
        h: res.height,
      };
    });
    expect(out.parseError).toBe(false);
    expect(out.tag).toBe('svg');
    expect(out.hasStyle).toBe(true);
    /* Cropped to the drawing, not the 1200x800 fallback. */
    expect(out.w === 1200 && out.h === 800).toBe(false);
    expect(out.w).toBeGreaterThan(0);
    expect(out.h).toBeGreaterThan(0);
    expect(Number(out.width)).toBe(Math.round(out.w));
    expect(out.viewBox.split(' ')).toHaveLength(4);
    /* Real content came along. */
    expect(out.texts).toBeGreaterThan(10);
    expect(out.boxes).toBeGreaterThan(1);
  });

  test('schematic view exports the sheet, not the breadboard', async ({ page }) => {
    await loadTraffic(page);
    const out = await page.evaluate(() => {
      if (!window.CircuitLab.schematicMode) window.CircuitLab.toggleSchematic();
      const res = window.CircuitLab.currentViewSvg();
      const doc = new DOMParser().parseFromString(res.svg, 'image/svg+xml');
      return {
        parseError: !!doc.querySelector('parsererror'),
        texts: doc.querySelectorAll('text').length,
        groups: doc.querySelectorAll('g').length,
        w: res.width,
        h: res.height,
      };
    });
    expect(out.parseError).toBe(false);
    expect(out.texts).toBeGreaterThan(10);
    /* The schematic is a wide, short sheet — a very different aspect ratio
       from the tall breadboard view. */
    expect(out.w).toBeGreaterThan(out.h);
  });

  test('exported SVG has no live-view transform or UI chrome', async ({ page }) => {
    await loadTraffic(page);
    const svg = await page.evaluate(() => window.CircuitLab.currentViewSvg().svg);
    expect(svg).not.toContain('class="tooltip"');
    expect(svg).not.toContain('class="marquee"');
    expect(svg).not.toContain('xmlns="http://www.w3.org/2000/svg" xmlns="');
  });

  test('PNG export rasterises at 2x and names the file after the project', async ({ page }) => {
    await loadTraffic(page);
    const got = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const orig = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function () {
            resolve({ name: this.download, href: this.href.slice(0, 22) });
            HTMLAnchorElement.prototype.click = orig;
          };
          window.CircuitLab.exportPNG();
          setTimeout(() => {
            HTMLAnchorElement.prototype.click = orig;
            resolve(null);
          }, 4000);
        })
    );
    expect(got).not.toBeNull();
    expect(got.name).toMatch(/\.png$/);
    expect(got.href).toBe('data:image/png;base64,');
  });
});

test.describe('net highlight', () => {
  test('selecting a wire dims everything not on its net', async ({ page }) => {
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      const c = window.CircuitLab.canvas;
      const wire = c.project.wires[0];
      c.select({ kind: 'wire', id: wire.id });
      const dimClass = document.getElementById('layerWires').classList.contains('net-dimmed');
      const lit = document.querySelectorAll('#layerWires .wire-g.net-on').length;
      const dimmed = [...document.querySelectorAll('#layerWires .wire-g:not(.net-on)')];
      const opacity = dimmed.length ? Number(getComputedStyle(dimmed[0]).opacity) : 1;
      c.select(null);
      return {
        dimClass,
        lit,
        dimmedCount: dimmed.length,
        opacity,
        cleared: document.querySelectorAll('#layerWires .wire-g.net-on').length,
        clearedClass: document.getElementById('layerWires').classList.contains('net-dimmed'),
      };
    });
    expect(r.dimClass).toBe(true);
    expect(r.lit).toBeGreaterThan(0);
    expect(r.dimmedCount).toBeGreaterThan(0);
    expect(r.opacity).toBeLessThan(0.5);
    expect(r.cleared).toBe(0);
    expect(r.clearedClass).toBe(false);
  });
});

test.describe('tidy', () => {
  test('pulls a nudged part onto a hole and is idempotent', async ({ page }) => {
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      const c = window.CircuitLab.canvas;
      const part = c.project.parts.find((p) => p.type !== 'breadboard' && p.type !== 'arduino-uno');
      part.x += 3.7;
      part.y += 2.2;
      const before = { x: part.x, y: part.y };
      const moved = c.tidy();
      const after = { x: part.x, y: part.y };
      return { before, after, moved, again: c.tidy() };
    });
    expect(r.moved).toBe(1);
    expect(r.before).not.toEqual(r.after);
    expect(r.again).toBe(0);
  });
});

test.describe('breadboard depth', () => {
  /* The breadboard view is lit from the upper left, like the reference photo:
     each part casts a contact shadow and carries a soft highlight. The schematic
     view stays deliberately flat. */
  test('parts carry a shadow filter and a form-light overlay', async ({ page }) => {
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      /* The big boards deliberately use the deeper boardShadow filter, so this
         test samples a small part for the contact shadow. */
      const arts = [...document.querySelectorAll('#layerParts > .part .part-art')];
      const small = arts.find((n) => !/boardShadow/.test(getComputedStyle(n).filter));
      const form = document.querySelector('.part-form');
      return {
        parts: document.querySelectorAll('.part').length,
        forms: document.querySelectorAll('.part-form').length,
        everyArtHasFilter: arts.every((n) => getComputedStyle(n).filter !== 'none'),
        smallFilter: small ? getComputedStyle(small).filter : '',
        blend: form ? getComputedStyle(form).mixBlendMode : '',
        fill: form ? form.getAttribute('fill') : '',
      };
    });
    expect(r.forms).toBe(r.parts);
    expect(r.everyArtHasFilter).toBe(true);
    expect(r.smallFilter).toContain('partShadow');
    expect(r.blend).toBe('soft-light');
    expect(r.fill).toBe('url(#formLight)');
  });

  test('the form-light gradient has only light stops', async ({ page }) => {
    /* A dark stop would blend as a visible veil over the artwork once the SVG
       is exported, where there is no part behind it to blend against. */
    await loadTraffic(page);
    const stops = await page.evaluate(() =>
      [...document.querySelectorAll('#formLight stop')].map((s) => ({
        color: s.getAttribute('stop-color'),
        opacity: parseFloat(s.getAttribute('stop-opacity')),
      }))
    );
    expect(stops.length).toBeGreaterThan(1);
    stops.forEach((s) => expect(s.color.toLowerCase()).toBe('#ffffff'));
    stops.forEach((s) => expect(s.opacity).toBeLessThanOrEqual(0.35));
  });

  test('the schematic view stays flat', async ({ page }) => {
    await loadTraffic(page);
    await page.evaluate(() => {
      if (!window.CircuitLab.schematicMode) window.CircuitLab.toggleSchematic();
    });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => ({
      forms: document.querySelectorAll('.part-form').length,
      arts: document.querySelectorAll('.part-art').length,
    }));
    expect(r.forms).toBe(0);
    expect(r.arts).toBe(0);
  });
});

test.describe('board shadow', () => {
  /* The large boards need their own, much deeper shadow: a contact shadow sized
     for a 44px LED is invisible on a 600px board. They also must not regress to
     sharing the small-part filter, which is what made the Uno look flat. */
  test('the Uno and breadboard use the deep board filter', async ({ page }) => {
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      const pick = (t) => document.querySelector(`#layerParts > .part[data-type='${t}'] .part-art`);
      const f = (n) => (n ? getComputedStyle(n).filter : null);
      const small = document.querySelector(
        "#layerParts > .part[data-type='led'] .part-art, #layerParts > .part[data-type='resistor'] .part-art"
      );
      return {
        uno: f(pick('arduino-uno')),
        board: f(pick('breadboard')),
        small: f(small),
      };
    });
    expect(r.uno).toContain('boardShadow');
    expect(r.board).toContain('boardShadow');
    /* Small parts keep the lighter contact shadow. */
    if (r.small) expect(r.small).toContain('partShadow');
  });

  test('the board shadow is materially deeper than the part one', async ({ page }) => {
    /* Compare the declared offsets: the board's must be far larger, or it will be
       invisible at board scale. */
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      const num = (sel, attr) => {
        const n = document.querySelector(sel);
        return n ? parseFloat(n.getAttribute(attr)) : null;
      };
      const partDy = num('#partShadow feDropShadow', 'dy');
      const boardDys = [...document.querySelectorAll('#boardShadow feDropShadow')].map((n) =>
        parseFloat(n.getAttribute('dy'))
      );
      const partBlur = num('#partShadow feDropShadow', 'stdDeviation');
      const boardBlurs = [...document.querySelectorAll('#boardShadow feDropShadow')].map((n) =>
        parseFloat(n.getAttribute('stdDeviation'))
      );
      return { partDy, partBlur, boardDys, boardBlurs };
    });
    const maxBoardDy = Math.max(...r.boardDys);
    const maxBoardBlur = Math.max(...r.boardBlurs);
    expect(maxBoardDy).toBeGreaterThan(r.partDy * 3);
    expect(maxBoardBlur).toBeGreaterThan(r.partBlur * 3);
  });
});

test.describe('shadow tiers by part size', () => {
  /* Shadows scale with the part. A blur tuned for an LED is a hairline on a
     multimeter and a swamp on an LCD, so each size band has its own filter. */
  test('big and medium modules get the deeper tiers, small parts the light one', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
    const r = await page.evaluate(async () => {
      const proj = window.AC.examples.find((e) => e.id === 'blink').build();
      proj.parts = [];
      proj.wires = [];
      window.CircuitLab.loadProject(proj);
      await new Promise((res) => setTimeout(res, 250));
      const types = [
        'arduino-uno',
        'breadboard',
        'lcd',
        'multimeter',
        'buzzer',
        'servo',
        'ultrasonic',
        'battery-9v',
        'ac-source',
        'seven-segment',
        'rgb-led',
        'led',
        'resistor',
        'button',
        'potentiometer',
        'capacitor',
        'tmp36',
        'photoresistor',
      ];
      types.forEach((t, i) =>
        window.CircuitLab.canvas.addPart(t, { x: 120 + (i % 6) * 240, y: 120 + Math.floor(i / 6) * 260 })
      );
      await new Promise((res) => setTimeout(res, 500));
      const out = {};
      document.querySelectorAll('#layerParts > .part').forEach((g) => {
        const f = getComputedStyle(g.querySelector('.part-art')).filter;
        const m = f.match(/#(\w+)/);
        out[g.getAttribute('data-type')] = m ? m[1] : 'none';
      });
      return out;
    });

    /* Every part must have a shadow: a missing tier would look flat. */
    Object.entries(r).forEach(([type, tier]) => {
      expect(tier, 'tier for ' + type).not.toBe('none');
    });

    /* The two boards use the deepest tier. */
    expect(r['arduino-uno']).toBe('boardShadow');
    expect(r['breadboard']).toBe('boardShadow');

    /* Large and upright modules share the middle tier. */
    for (const t of [
      'lcd',
      'multimeter',
      'buzzer',
      'servo',
      'ultrasonic',
      'battery-9v',
      'ac-source',
      'seven-segment',
      'rgb-led',
    ]) {
      expect(r[t], 'tier for ' + t).toBe('moduleShadow');
    }

    /* Genuinely small parts keep the light contact shadow. */
    for (const t of ['led', 'resistor', 'button', 'potentiometer', 'capacitor', 'tmp36', 'photoresistor']) {
      expect(r[t], 'tier for ' + t).toBe('partShadow');
    }
  });

  test('the three tiers increase in depth', async ({ page }) => {
    await loadTraffic(page);
    const r = await page.evaluate(() => {
      const maxBlur = (id) =>
        Math.max(
          ...[...document.querySelectorAll('#' + id + ' feDropShadow')].map((n) =>
            parseFloat(n.getAttribute('stdDeviation'))
          )
        );
      return { part: maxBlur('partShadow'), module: maxBlur('moduleShadow'), board: maxBlur('boardShadow') };
    });
    expect(r.module).toBeGreaterThan(r.part);
    expect(r.board).toBeGreaterThan(r.module);
  });
});
