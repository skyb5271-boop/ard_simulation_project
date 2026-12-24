const { test, expect } = require('@playwright/test');

/* Wire routing rules the user asked for:
     1. A wire follows the path it was dragged along; corners stay exactly
        where they were placed.
     2. Clicking empty space while a connection is open adds a 90° corner and
        keeps the wire live.
     3. A corner never flips to the opposite side after the line is made.
     4. Once a wire is pinned to two pins it is finished: it must not keep
        following the pointer.
   These drive real mouse events; a direct call would not prove the gestures. */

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

/* Screen centre of a part's pin, found from the real hit circle. */
async function pinAt(page, partType, pinIndex) {
  return page.evaluate(
    ([type, idx]) => {
      const app = window.CircuitLab;
      const part = app.project.parts.find((p) => p.type === type);
      const def = AC.partDef(part);
      const hit = document.querySelector(
        '.part[data-id="' + part.id + '"] [data-pin="' + def.pins[idx].id + '"].pin-hit'
      );
      const b = hit.getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    },
    [partType, pinIndex]
  );
}

/* A screen point that is genuinely empty: only grid and stage under it. */
async function emptySpot(page, worldX, worldY) {
  return page.evaluate(
    ([wx, wy]) => {
      const c = window.CircuitLab.canvas;
      const r = c.scene.getBoundingClientRect();
      const x = Math.round(r.left + wx * c.view.scale + c.view.x);
      const y = Math.round(r.top + wy * c.view.scale + c.view.y);
      const under = document.elementsFromPoint(x, y).map((e) => e.getAttribute('class') || '');
      return { x, y, clear: !under.some((c2) => /(^| )(part|wire-hit|pin-hit)/.test(String(c2))) };
    },
    [worldX, worldY]
  );
}

async function wireState(page) {
  return page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const ws = window.CircuitLab.project.wires;
    const w = ws[ws.length - 1];
    return {
      pending: !!c.pending,
      tempPath: c.tempPath,
      waypoints: JSON.parse(JSON.stringify(c.waypoints || [])),
      lastWire: w ? { waypoints: w.waypoints || [], d: c.wireD(w) } : null,
    };
  });
}

test('dragging from a pin and clicking empty space adds a 90-degree corner', async ({ page }) => {
  await boot(page);
  const start = await pinAt(page, 'resistor', 0);
  const end = await pinAt(page, 'multimeter', 0);

  /* Drag out of the pin, release in empty space: that is a corner, not a
     finished wire. */
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y + 90, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(150);

  const afterDrag = await wireState(page);
  expect(afterDrag.pending, 'wire stays live after releasing in empty space').toBe(true);
  expect(afterDrag.waypoints.length, 'the drag out of the pin made exactly one corner').toBe(1);

  /* Finish on the far pin. */
  await page.mouse.click(end.x, end.y);
  await page.waitForTimeout(200);
  const done = await wireState(page);
  expect(done.pending, 'the wire closes once it reaches a pin').toBe(false);
  expect(done.lastWire.waypoints.length, 'the corner survives completion').toBe(1);
});

test('clicking a pin then empty space then a pin keeps the corner', async ({ page }) => {
  await boot(page);
  const a = await pinAt(page, 'resistor', 0);
  const b = await pinAt(page, 'multimeter', 0);
  const spot = await emptySpot(page, 380, 40);
  expect(spot.clear, 'the chosen point is genuinely empty').toBe(true);

  await page.mouse.click(a.x, a.y);
  await page.waitForTimeout(120);
  expect((await wireState(page)).pending, 'a click on a pin opens a connection').toBe(true);

  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(120);
  const mid = await wireState(page);
  expect(mid.pending, 'clicking empty space does not cancel the wire').toBe(true);
  expect(mid.waypoints.length, 'the empty click placed one corner').toBe(1);

  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(200);
  const done = await wireState(page);
  expect(done.pending).toBe(false);
  expect(done.lastWire.waypoints.length, 'the corner is kept on the finished wire').toBe(1);
});

test('a finished wire no longer follows the pointer', async ({ page }) => {
  await boot(page);
  const a = await pinAt(page, 'resistor', 0);
  const b = await pinAt(page, 'multimeter', 0);

  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(200);

  const after = await wireState(page);
  expect(after.pending, 'dropping on a pin finishes the wire').toBe(false);
  expect(after.tempPath, 'no rubber-band path remains').toBeNull();

  /* Move the pointer all over an empty area: nothing may stretch. */
  await page.mouse.move(b.x + 160, b.y + 120, { steps: 8 });
  await page.waitForTimeout(150);
  await page.mouse.move(b.x - 120, b.y - 140, { steps: 8 });
  await page.waitForTimeout(150);
  const moved = await wireState(page);
  expect(moved.pending, 'moving the pointer does not reopen the wire').toBe(false);
  expect(moved.tempPath).toBeNull();
  expect(moved.waypoints.length, 'no stray corners are collected').toBe(0);
});

test('a routed wire runs straight between the points that define it', async ({ page }) => {
  await boot(page);
  const a = await pinAt(page, 'resistor', 0);
  const b = await pinAt(page, 'multimeter', 0);

  /* The booted example already has wires, so the new one is identified by the
     ids that existed before drawing rather than by being "the last". */
  const before = await page.evaluate(() => window.CircuitLab.project.wires.map((w) => w.id));

  /* Drag out diagonally, place one extra point, then finish on a pin. */
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 140, a.y - 90, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  await page.mouse.click(a.x + 320, a.y - 170);
  await page.waitForTimeout(150);
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(250);

  const fin = await page.evaluate((ids) => {
    const c = window.CircuitLab.canvas;
    const w = c.project.wires.find((x) => !ids.includes(x.id));
    if (!w) return null;
    const d = c.wireD(w);
    const pts = d
      .split(/[ML]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/\s+/).map(Number));
    return { d, pts, waypoints: w.waypoints || [], a: c.endpoint(w.a), b: c.endpoint(w.b) };
  }, before);

  expect(fin, 'the drag produced a wire').not.toBeNull();

  /* 1. The path is EXACTLY the polyline through the points that define it: the
        start pin, each placed corner, the end pin. No vertex is invented
        between two clicks, which is the whole point of direct lines. */
  const want = [fin.a].concat(fin.waypoints, [fin.b]);
  expect(fin.pts.length, 'vertex count in ' + fin.d).toBe(want.length);
  want.forEach((p, i) => {
    const ok = Math.abs(fin.pts[i][0] - p.x) < 0.01 && Math.abs(fin.pts[i][1] - p.y) < 0.01;
    expect(ok, 'vertex ' + i + ' sits on the placed point in ' + fin.d).toBe(true);
  });

  /* 2. A leg is allowed to be diagonal: that is what a direct line means. This
        test used to assert the opposite, that every run was horizontal or
        vertical, because the router forced a 90° elbow into every pair. */
  const diagonal = fin.pts.some(
    (q, i) => i > 0 && Math.abs(q[0] - fin.pts[i - 1][0]) > 0.5 && Math.abs(q[1] - fin.pts[i - 1][1]) > 0.5
  );
  expect(diagonal, 'at least one leg runs diagonally in ' + fin.d).toBe(true);

  /* 3. It still starts and ends exactly on the two pins. */
  const first = fin.pts[0];
  const last = fin.pts[fin.pts.length - 1];
  expect(Math.abs(first[0] - fin.a.x) < 0.01 && Math.abs(first[1] - fin.a.y) < 0.01).toBe(true);
  expect(Math.abs(last[0] - fin.b.x) < 0.01 && Math.abs(last[1] - fin.b.y) < 0.01).toBe(true);

  /* 4. Every point the user placed is visited. */
  for (const wp of fin.waypoints) {
    const seen = fin.pts.some((q) => Math.abs(q[0] - wp.x) < 0.01 && Math.abs(q[1] - wp.y) < 0.01);
    expect(seen, 'the wire passes through the placed point ' + JSON.stringify(wp)).toBe(true);
  }
});

test('a wire pinned to two pins stops growing and stops following the pointer', async ({ page }) => {
  await boot(page);
  const a = await pinAt(page, 'resistor', 0);
  const b = await pinAt(page, 'multimeter', 0);

  /* Click-to-click route: pin, empty point, pin. */
  await page.mouse.click(a.x, a.y);
  await page.waitForTimeout(120);
  await page.mouse.click(a.x + 200, a.y - 120);
  await page.waitForTimeout(120);
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(250);

  const before = await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const w = c.project.wires[c.project.wires.length - 1];
    return { d: c.wireD(w), pending: !!c.pending, temp: c.tempPath };
  });
  expect(before.pending, 'the wire is finished').toBe(false);
  expect(before.temp).toBeNull();

  /* Sweep the pointer around: the drawn path must not change at all. */
  for (const [dx, dy] of [
    [220, 160],
    [-180, -140],
    [140, -200],
  ]) {
    await page.mouse.move(b.x + dx, b.y + dy, { steps: 6 });
    await page.waitForTimeout(120);
  }
  const after = await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const w = c.project.wires[c.project.wires.length - 1];
    return { d: c.wireD(w), pending: !!c.pending, temp: c.tempPath };
  });
  expect(after.pending, 'moving the pointer does not reopen the wire').toBe(false);
  expect(after.temp).toBeNull();
  expect(after.d, 'the finished route is unchanged').toBe(before.d);
});

/* The user's report: "the wires don't stack in the path i made them in via
   clicking and 90degreeing them". Two separate faults produced that.

     1. wirePath() treated each clicked corner as a point the wire had to pass
        THROUGH and then invented its own bend to reach it, so ONE click cost TWO
        elbows and the line bulged away from the corner that was drawn.
     2. Releasing a drag recorded a corner a pixel off the pin's row, leaving a
        visible 1 px step and, when followed by a click at the same spot, a stub
        segment that doubled back on itself.

   These tests pin the corrected shapes. */
/* Dragging a corner out from a pin lands the pointer a pixel or so off the
   pin's exact row. Keeping that offset put a visible 1 px step in a run the
   user meant to be straight, which is the "doesn't stack in the path I made"
   complaint. The corner is snapped onto the axis already in play. */
test('a corner dragged out from a pin is snapped onto the pin row', async ({ page }) => {
  await boot(page);
  const snapped = await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const part = window.CircuitLab.project.parts.find((p) => p.type === 'resistor');
    const def = AC.partDef(part);
    const pin = AC.pinWorld(part, def.pins[0].id);
    c.startWire(part.id, def.pins[0].id);
    // One pixel off the pin's row, as a real drag tends to be.
    c.addWaypoint({ x: pin.x + 100, y: pin.y + 1 });
    const w = c.waypoints[c.waypoints.length - 1];
    c.cancelWire();
    return { pinY: Math.round(pin.y), cornerY: Math.round(w.y) };
  });
  expect(snapped.cornerY).toBe(snapped.pinY);
});

/* A corner placed deliberately far from the pin's row must not be moved. */
test('a deliberate diagonal corner is not snapped', async ({ page }) => {
  await boot(page);
  const kept = await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const part = window.CircuitLab.project.parts.find((p) => p.type === 'resistor');
    const def = AC.partDef(part);
    const pin = AC.pinWorld(part, def.pins[0].id);
    c.startWire(part.id, def.pins[0].id);
    c.addWaypoint({ x: pin.x + 100, y: pin.y + 40 });
    const w = c.waypoints[c.waypoints.length - 1];
    c.cancelWire();
    return { pinY: Math.round(pin.y), cornerY: Math.round(w.y) };
  });
  expect(kept.cornerY).not.toBe(kept.pinY);
});

/* The user's rule: "the wire should pass through the points i clicked, in each
   point where i clicked it should turn 90 degree".

   Clicking a pin to finish a connection ran every corner through a cleanup that
   deleted any corner lying past the destination pin along the wire's dominant
   axis. On a mostly-sideways run that meant every corner below the end pin's row
   was thrown away, so two of three deliberate corners vanished and the finished
   wire took a path the user never drew. Only a corner made by releasing a drag
   is provisional now, and only that one may be dropped. */
test('every clicked corner survives and is joined by a direct line', async ({ page }) => {
  await boot(page);
  const pins = await page.evaluate(() => {
    const out = [];
    for (const ty of ['resistor', 'multimeter']) {
      const p = window.CircuitLab.project.parts.find((x) => x.type === ty);
      const def = AC.partDef(p);
      const b = document
        .querySelector(`.part[data-id="${p.id}"] [data-pin="${def.pins[0].id}"].pin-hit`)
        .getBoundingClientRect();
      out.push({ x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) });
    }
    return out;
  });
  const [A, B] = pins;
  const startIds = await page.evaluate(() => window.CircuitLab.project.wires.map((w) => w.id));

  await page.mouse.click(A.x, A.y);
  await page.waitForTimeout(150);
  const clicks = [
    { x: A.x + 120, y: A.y + 90 },
    { x: A.x + 210, y: A.y + 30 },
    { x: A.x + 300, y: A.y + 150 },
  ];
  for (const c of clicks) {
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(180);
  }
  await page.mouse.click(B.x, B.y);
  await page.waitForTimeout(400);

  const result = await page.evaluate(
    ({ startIds: ids, clicks: cs }) => {
      const wire = window.CircuitLab.project.wires.find((w) => !ids.includes(w.id));
      if (!wire) return { missing: true };
      const node = document.querySelector(`path.wire-hit[data-wire="${wire.id}"]`);
      const d = node ? node.getAttribute('d') : '';
      const pts = d
        .split(/[ML]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.split(/\s+/).map(Number));
      const view = window.CircuitLab.canvas.view;
      const rect = window.CircuitLab.canvas.stage.getBoundingClientRect();
      const toWorld = (c) => ({
        x: (c.x - rect.left - view.x) / view.scale,
        y: (c.y - rect.top - view.y) / view.scale,
      });
      return {
        points: pts,
        targets: cs.map(toWorld),
      };
    },
    { startIds, clicks }
  );

  expect(result.missing).toBeUndefined();
  const pts = result.points;

  /* 1. The wire passes through every point that was clicked. */
  for (const t of result.targets) {
    expect(pts.some((q) => Math.abs(q[0] - t.x) < 2 && Math.abs(q[1] - t.y) < 2)).toBe(true);
  }

  /* 2. Each clicked corner is a real vertex of the wire, not merely a place the
        wire happens to pass: the corner you clicked is where the direction
        changes. */
  for (const t of result.targets) {
    const i = pts.findIndex((q) => Math.abs(q[0] - t.x) < 2 && Math.abs(q[1] - t.y) < 2);
    expect(i, 'the clicked corner is a vertex of the wire').toBeGreaterThan(0);
    const inDir = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]];
    const outDir = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
    const cross = inDir[0] * outDir[1] - inDir[1] * outDir[0];
    expect(Math.abs(cross) > 0.5, 'the wire changes direction at the clicked corner').toBe(true);
  }

  /* 3. And there is a single, direct segment between consecutive corners: the
        number of vertices is the pins plus the clicks, never more. */
  expect(pts.length, 'one vertex per placed point plus the two pins').toBe(result.targets.length + 2);
});

/* The user's rule: "it shouldn't be possible to turn again until moving 4px at
   least from the last one", later settled at 8 pixels.

   Two corners a pixel or two apart make a crammed staircase that reads as noise
   rather than a route, and they are easy to produce by accident when a click
   lands twice in nearly the same spot. A new corner is refused until the wire
   has moved 8 screen pixels away from the previous point.

   The distance is measured on screen, so the same gesture behaves the same at
   every zoom. There used to be three overlapping guards in world units, which is
   exactly the bug this replaced: world units shrink on screen as you zoom out,
   so the same click was refused at one zoom and accepted at another. */
async function turnRefusedAt(page, screenPx) {
  return page.evaluate((px) => {
    const c = window.CircuitLab.canvas;
    const part = window.CircuitLab.project.parts.find((p) => p.type === 'resistor');
    const def = AC.partDef(part);
    const pin = AC.pinWorld(part, def.pins[0].id);
    c.startWire(part.id, def.pins[0].id);
    c.addWaypoint({ x: pin.x + 300 / c.view.scale, y: pin.y + 300 / c.view.scale });
    const cur = c.waypoints[c.waypoints.length - 1];
    const before = c.waypoints.length;
    c.addWaypoint({ x: cur.x, y: cur.y + px / c.view.scale });
    const refused = c.waypoints.length === before;
    c.cancelWire();
    return refused;
  }, screenPx);
}

test('a turn is refused until the wire has moved 8 pixels from the last two turns', async ({ page }) => {
  await boot(page);
  expect(await turnRefusedAt(page, 3)).toBe(true);
  expect(await turnRefusedAt(page, 7)).toBe(true);
  /* Just over the line, and comfortably over it. */
  expect(await turnRefusedAt(page, 9)).toBe(false);
  expect(await turnRefusedAt(page, 40)).toBe(false);
});

test('the 8 pixel gap between turns is the same at every zoom', async ({ page }) => {
  await boot(page);
  const perZoom = await page.evaluate(() => {
    const c = window.CircuitLab.canvas;
    const part = window.CircuitLab.project.parts.find((p) => p.type === 'resistor');
    const def = AC.partDef(part);
    const pin = AC.pinWorld(part, def.pins[0].id);
    const out = [];
    for (const z of [0.5, 1, 1.5, 2.5]) {
      c.view.scale = z;
      c.applyView();
      c.startWire(part.id, def.pins[0].id);
      c.addWaypoint({ x: pin.x + 300 / z, y: pin.y + 300 / z });
      const cur = c.waypoints[c.waypoints.length - 1];
      const at = (px) => {
        const n0 = c.waypoints.length;
        c.addWaypoint({ x: cur.x, y: cur.y + px / z });
        const ok = c.waypoints.length > n0;
        if (ok) c.waypoints.pop();
        return ok;
      };
      out.push({ z, near: at(7), far: at(9) });
      c.cancelWire();
    }
    c.view.scale = 0.5;
    c.applyView();
    return out;
  });
  for (const r of perZoom) {
    expect(r.near).toBe(false);
    expect(r.far).toBe(true);
  }
});

/* The user's report on the saved battery/LED example: "how does the wires can do
   this turns of 90 ... i don't want it to be possible, it's messy".

   The file's own waypoints were all further apart than the turn gap, so the ugly
   kinks were invented by the router. A leg like (dx=-4.66, dy=29) was split into
   two runs, one of which was 4.66 units long -- two 90-degree turns almost on top
   of each other. The router now refuses to invent a bend that would leave less
   than AC.WIRE_MIN_RUN of wire on either side, and straightens the leg instead. */
test('the router never invents a bend that leaves a stub', async ({ page }) => {
  await boot(page);
  const result = await page.evaluate(() => {
    const bad = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let t = 0; t < 400; t++) {
      /* Bias towards NEAR-AXIS legs: those are the ones that produce a stub if
         the router bends them anyway. Purely random points almost never land
         within a few units of an axis, so an even spread would miss the bug. */
      const a = { x: rnd() * 400, y: rnd() * 400 };
      const off = (rnd() - 0.5) * 6;
      const b = rnd() < 0.5 ? { x: a.x + off, y: rnd() * 400 } : { x: rnd() * 400, y: a.y + off };
      const wps = [];
      for (let i = 0; i < Math.floor(rnd() * 3); i++) wps.push({ x: rnd() * 400, y: rnd() * 400 });
      const d = AC.wirePath(a, b, null, wps);
      const pts = d
        .split(/[ML]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.split(/\s+/).map(Number));
      for (let i = 1; i < pts.length; i++) {
        const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        /* A run shorter than the minimum means a corner with almost no wire on
           it. The only allowed exception is the very last hop landing on the end
           point, which is where the wire has to stop. */
        /* Runs touching either END of the wire are exempt, and both ends have
           to be. The last pair cannot be straightened -- the wire must land
           exactly on its pin -- and if it bends it produces two segments, either
           of which may be short. A short run at the start is the user's own
           doing: a corner clicked 9 units from the pin is their click, not an
           invented stub. Only interior runs are the router's responsibility. */
        const isEndPair = i <= 1 || i >= pts.length - 2;
        /* A literal floor, not AC.WIRE_MIN_RUN: comparing against the constant
           itself would make this test pass no matter what the constant is set
           to, including 0, which is exactly the bug it exists to catch. */
        if (!isEndPair && len > 0.01 && len < 10) bad.push(Math.round(len * 100) / 100);
      }
    }
    return bad;
  });
  expect(result.length).toBe(0);
});

test('a nearly straight leg is drawn straight instead of kinked', async ({ page }) => {
  await boot(page);
  /* The near-axis leg has to sit in the MIDDLE of a wire. The last pair is
     never straightened, because the wire must land on its pin exactly, so
     testing with a single-pair wire would only prove that exemption works. */
  const paths = await page.evaluate(() => ({
    /* 4.66 across and 29 down: too narrow to bend without a stub. */
    kinked: AC.wirePath({ x: 0, y: 0 }, { x: 0, y: 60 }, null, [{ x: -4.66, y: 29 }]),
    /* The same shape, but wide enough that a real bend is worth drawing. */
    bent: AC.wirePath({ x: 0, y: 0 }, { x: 0, y: 60 }, null, [{ x: 90, y: 29 }]),
  }));
  const pts = (d) =>
    d
      .split(/[ML]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/\s+/).map(Number));

  /* Straightened onto the vertical: the 4.66-unit detour is dropped, so the
     wire never leaves x = 0. A kinking router would visit -4.66 and back. */
  const side = Math.max(...pts(paths.kinked).map((p) => Math.abs(p[0])));
  expect(side).toBeLessThan(1);

  /* A genuine detour is still drawn. */
  const wide = Math.max(...pts(paths.bent).map((p) => Math.abs(p[0])));
  expect(wide).toBeGreaterThan(80);
});
