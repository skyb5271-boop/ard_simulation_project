const { test, expect } = require('@playwright/test');

async function fresh(page) {
  await page.addInitScript(() => {
    try {
      globalThis.localStorage.clear();
      globalThis.localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
}

test('scratch: convert C++ to blocks, add a block, convert back and run', async ({ page }) => {
  await fresh(page);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await expect(page.locator('#codeLang')).toHaveValue('cpp');
  await expect(page.locator('#convertCodeBtn')).toHaveCount(0);

  // C++ -> Scratch through the language dropdown (no separate switch button).
  await page.selectOption('#codeLang', 'scratch');
  await expect(page.locator('.editor-wrap')).toHaveClass(/scratch-mode/);
  await expect(page.locator('#codeLang')).toHaveValue('scratch');
  await expect(page.locator('#fileNameText')).toHaveText('sketch.blocks');
  await expect(page.locator('#codeStatus')).toHaveText('5 blocks');
  await expect(page.locator('#scratchScripts .scratch-hat').first()).toContainText('when Arduino starts');
  await expect(page.locator('#codeCopyBtn')).toBeHidden();
  await expect(page.locator('#codeInput')).toBeHidden();

  // Categories and blocks live in a sidebar beside the script workspace.
  await expect(page.locator('.scratch-side .scratch-tab')).toHaveCount(6);
  const sideBox = await page.locator('.scratch-side').boundingBox();
  const workBox = await page.locator('.scratch-workspace').boundingBox();
  expect(sideBox.x + sideBox.width).toBeLessThanOrEqual(workBox.x + 1);
  await expect(page.locator('.scratch-side .scratch-palette')).toBeVisible();

  // Add a digitalWrite block from the Pins palette (goes into the active "forever" stack).
  await page.locator('.scratch-tab', { hasText: 'Pins' }).click();
  await page.locator('.scratch-palette-block', { hasText: 'set digital pin' }).click();
  await expect(page.locator('#codeStatus')).toHaveText('6 blocks');

  // Scratch -> C++: generated code includes the new block and the automatic pinMode.
  await page.selectOption('#codeLang', 'cpp');
  await expect(page.locator('.editor-wrap')).not.toHaveClass(/scratch-mode/);
  await expect(page.locator('#fileNameText')).toHaveText('sketch.ino');
  const code = await page.locator('#codeInput').inputValue();
  expect(code).toContain('digitalWrite(13, HIGH);');
  expect(code).toContain('pinMode(13, OUTPUT);');
  await expect(page.locator('#codeStatus')).toContainText('lines');

  // The generated sketch still runs.
  await page.locator('#runBtn').click();
  await expect(page.locator('#runLabel')).toHaveText('Stop');
  await expect(page.locator('#statusText')).toContainText('Running');
  await page.locator('#runBtn').click();

  expect(errors, 'no page errors').toEqual([]);
});

test('scratch: blocks and Scratch mode persist across reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    try {
      localStorage.clear();
      localStorage.setItem('circuitlab:tourDone', '1');
    } catch (e) {
      /* ignore */
    }
  });
  await page.reload();
  await page.selectOption('#codeLang', 'scratch');
  await expect(page.locator('.editor-wrap')).toHaveClass(/scratch-mode/);

  await page.locator('.scratch-tab', { hasText: 'Control' }).click();
  await page.getByRole('button', { name: 'repeat 10 times' }).click();
  await expect(page.locator('#codeStatus')).toHaveText('6 blocks');
  await expect(page.locator('.scratch-slot.active')).toHaveCount(1);

  // Wait for the autosave debounce, then reload.
  await expect(page.locator('#saveState')).toHaveText('Saved');
  await page.waitForTimeout(900);
  await page.reload();

  await expect(page.locator('.editor-wrap')).toHaveClass(/scratch-mode/);
  await expect(page.locator('#codeLang')).toHaveValue('scratch');
  await expect(page.locator('#codeStatus')).toHaveText('6 blocks');
  await expect(page.locator('#scratchScripts .scratch-block')).not.toHaveCount(0);
});

test('scratch: broken C++ is not converted and reports why', async ({ page }) => {
  await fresh(page);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto('/');

  await page.locator('#codeInput').fill('void setup( {');
  await page.selectOption('#codeLang', 'scratch');

  await expect(page.locator('.editor-wrap')).not.toHaveClass(/scratch-mode/);
  await expect(page.locator('#codeLang')).toHaveValue('cpp');
  await expect(page.locator('.toast')).toContainText('Could not convert this C++ to Scratch');
  expect(errors, 'no page errors').toEqual([]);
});

test('scratch: variables and French/Arabic labels', async ({ page }) => {
  await fresh(page);
  await page.goto('/');
  await page.selectOption('#codeLang', 'scratch');

  await page.locator('.scratch-tab', { hasText: 'Variables' }).click();
  await page.locator('.scratch-var-add input').fill('reading');
  await page.locator('.scratch-var-add-btn').click();
  await page.locator('.scratch-palette-block', { hasText: 'set' }).first().click();
  const exprs = page.locator('#scratchScripts .scratch-expr');
  const count = await exprs.count();
  await exprs.nth(count - 1).fill('analogRead(A0)');
  await exprs.nth(count - 1).blur();

  const code = await page.evaluate(() => window.CircuitLab.project.code);
  expect(code).toContain('int reading = 0;');
  expect(code).toContain('reading = analogRead(A0);');

  // Localised block labels follow the app language.
  await page.evaluate(() => window.CircuitLab.setLanguage('fr'));
  await expect(page.locator('.scratch-tab').first()).toHaveText('Contrôle');
  await expect(page.locator('#scratchHint')).toContainText('Cliquez sur un bloc');
  await page.evaluate(() => window.CircuitLab.setLanguage('ar'));
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.scratch-tab').first()).toHaveText('التحكم');
  await expect(page.locator('#scratchHint')).toContainText('انقر على لبنة');
});
