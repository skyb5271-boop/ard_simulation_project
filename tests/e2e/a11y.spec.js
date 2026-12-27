const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

/* Accessibility audit (T9.3): no critical/serious violations on the main view
   and the key modals. The SVG canvas is inherently visual; see docs/accessibility.md. */
async function audit(page, context) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .disableRules(['color-contrast']) // theme contrast is tuned separately (see docs/accessibility.md)
    .analyze();
  const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  if (serious.length) {
    console.log(
      context,
      JSON.stringify(
        serious.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
        null,
        2
      )
    );
  }
  return serious;
}

test('a11y: main view has no serious/critical violations', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  await page.goto('/');
  await expect(page.locator('.part-item').first()).toBeVisible();
  const serious = await audit(page, 'main');
  expect(serious, 'serious violations on main view').toEqual([]);
});

test('a11y: settings modal has no serious/critical violations', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settingsModal')).toBeVisible();
  const serious = await audit(page, 'settings');
  expect(serious, 'serious violations in settings').toEqual([]);
});
