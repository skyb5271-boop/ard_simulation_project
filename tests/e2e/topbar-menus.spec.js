/* Topbar dropdown menus must be real click targets, not just "open".
   Run with: npx playwright test tests/e2e/topbar-menus.spec.js

   The More and Theme menus hang below the 58px topbar. When an ancestor clips
   overflow vertically they still report `display: block` with a non-empty
   bounding box, so Playwright's `toBeVisible()`/`toHaveText()` pass while the
   user sees nothing but a few stray pixels. These tests open each menu and
   check what is actually under the cursor at the menu's centre — the same test
   the eye does. This is the bug that made the three-dot More button look dead
   (`.topbar { overflow: hidden }` clipped everything below the bar). */
const { test, expect } = require('@playwright/test');

async function boot(page) {
  await page.waitForFunction(() => window.CircuitLab && window.CircuitLab.project);
  await page.waitForTimeout(500);
}

test.beforeEach(async ({ page }) => {
  /* Skip the first-run tour: its overlay covers the whole topbar and would
     intercept the clicks this spec makes. */
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
});

/* True when the topmost element at the target's centre is the target itself or
   one of its descendants. A clipped or overlaid element fails: the point falls
   through to whatever is behind it. */
async function hitIsInside(page, id) {
  return page.evaluate((targetId) => {
    const el = document.getElementById(targetId);
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
    return !!hit && (hit === el || el.contains(hit));
  }, id);
}

test('the More menu opens and is clickable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await boot(page);
  await page.locator('#menuBtn').click();

  await expect(page.locator('#menu')).toBeVisible();
  /* The menu body and an item near its top must both be under the cursor. */
  expect(await hitIsInside(page, 'menu')).toBe(true);
  expect(await hitIsInside(page, 'menuUndo')).toBe(true);
  expect(errors, 'no page errors').toEqual([]);
});

test('the Theme menu opens and is clickable', async ({ page }) => {
  await page.goto('/');
  await boot(page);
  await page.locator('#themeBtn').click();

  await expect(page.locator('#themeMenu')).toBeVisible();
  expect(await hitIsInside(page, 'themeMenu')).toBe(true);
  expect(await hitIsInside(page, 'themeOptionDark')).toBe(true);
});
