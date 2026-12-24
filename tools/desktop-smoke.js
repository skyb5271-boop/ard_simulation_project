#!/usr/bin/env node
/* Desktop smoke test: launches the Electron shell with a throwaway profile,
   checks the page loaded from disk, runs the Temperature example and waits
   for serial output, exercises the rename prompt dialog, and verifies the
   renamed project survives a restart.
   Run with: npm run test:desktop (needs Electron installed). */
'use strict';

const path = require('path');
const fs = require('fs');
const { _electron: electron } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const PROFILE = path.join(ROOT, '.tmp', 'desktop-smoke-profile');
const RENAMED = 'My renamed circuit';

function assert(cond, message) {
  if (!cond) throw new Error('desktop smoke: ' + message);
}

async function launch() {
  return electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: Object.assign({}, process.env, { CIRCUITLAB_USER_DATA: PROFILE }),
    timeout: 120000,
  });
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const errors = [];
  let app = await launch();
  try {
    const win = await app.firstWindow({ timeout: 60000 });
    win.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    win.on('pageerror', (err) => errors.push(String(err)));

    await win.waitForLoadState('domcontentloaded');
    await win.waitForFunction(() => window.AC && document.getElementById('projectName'), null, {
      timeout: 30000,
    });

    const title = await win.title();
    assert(/CircuitLab/.test(title), 'unexpected window title: ' + title);

    const bridge = await win.evaluate(async () => ({
      desktop: !!(window.circuitlabDesktop && window.circuitlabDesktop.isDesktop),
      platform: window.circuitlabDesktop && window.circuitlabDesktop.platform,
      version: window.circuitlabDesktop ? await window.circuitlabDesktop.version() : null,
    }));
    assert(bridge.desktop, 'circuitlabDesktop bridge missing');
    assert(/^\d+\.\d+\.\d+/.test(bridge.version), 'bad app version: ' + bridge.version);

    /* The workspace UI is present. */
    const ui = await win.evaluate(() => ({
      canvas: !!document.querySelector('#scene'),
      run: !!document.getElementById('runBtn'),
      name: document.getElementById('projectName').value,
    }));
    assert(ui.canvas && ui.run, 'workspace UI did not render');

    /* Load Temperature Log. On narrow screens Examples lives in the overflow
       menu (responsive topbar), so pick whichever trigger is visible. */
    if (await win.locator('#examplesBtn').isVisible()) {
      await win.locator('#examplesBtn').click();
    } else {
      await win.locator('#menuBtn').click();
      await win.locator('#menuExamples').click();
    }
    await win.waitForSelector('#examplesModal', { state: 'visible' });
    await win.locator('.example-card[data-example="temp"]').click();
    await win.waitForFunction(
      () => document.getElementById('projectName').value === 'Temperature Log',
      null,
      { timeout: 10000 }
    );

    /* Run it and confirm real serial output appears. */
    await win.locator('#runBtn').click();
    await win.waitForFunction(() => document.getElementById('runLabel').textContent.trim() === 'Stop', null, {
      timeout: 15000,
    });
    await win.locator('.tab[data-tab="serial"]').click();
    await win.waitForFunction(
      () => /Temperature/.test(document.getElementById('serialOut').textContent),
      null,
      { timeout: 20000 }
    );
    const serial = await win.locator('#serialOut').textContent();

    /* Rename uses the desktop modal prompt (window.prompt is not supported). */
    await win.locator('#runBtn').click();
    await win.locator('#menuBtn').click();
    await win.locator('#renameBtn').click();
    const prompt = await app.waitForEvent('window', { timeout: 15000 });
    await prompt.waitForLoadState('domcontentloaded');
    await prompt.waitForSelector('#input');
    await prompt.fill('#input', RENAMED);
    await prompt.click('#ok');
    await win.waitForFunction((name) => document.getElementById('projectName').value === name, RENAMED, {
      timeout: 10000,
    });

    /* Convert the example to Scratch blocks and back to C++ with the language dropdown. */
    await win.locator('.tab[data-tab="code"]').click();
    await win.selectOption('#codeLang', 'scratch');
    await win.waitForFunction(
      () =>
        document.querySelector('.editor-wrap').classList.contains('scratch-mode') &&
        /blocks?$/.test(document.getElementById('codeStatus').textContent.trim()),
      null,
      { timeout: 10000 }
    );
    const blockStatus = await win.locator('#codeStatus').textContent();
    await win.selectOption('#codeLang', 'cpp');
    await win.waitForFunction(
      () =>
        !document.querySelector('.editor-wrap').classList.contains('scratch-mode') &&
        document.getElementById('codeInput').value.indexOf('void loop()') >= 0,
      null,
      { timeout: 10000 }
    );
    console.log('scratch round-trip: %s -> C++', blockStatus.trim());

    /* 3D board view: WebGL viewer appears with the model and closes again. */
    await win.locator('#board3dBtn').click();
    await win.waitForFunction(
      () =>
        window.CircuitLab.board3d &&
        window.CircuitLab.board3d.failed === false &&
        document.getElementById('board3d').hidden === false,
      null,
      { timeout: 20000 }
    );
    const board3d = await win.evaluate(() => {
      const c = document.querySelector('#board3dCanvas canvas');
      return {
        markers: window.CircuitLab.board3d.markers.length,
        canvas: c ? [c.clientWidth, c.clientHeight] : [0, 0],
        meta: document.getElementById('board3dMeta').textContent,
      };
    });
    assert(board3d.markers === 28, '3D pin table missing');
    assert(board3d.canvas[0] > 50 && board3d.canvas[1] > 50, '3D canvas did not size');
    await win.locator('#board3dBtn').click();
    await win.waitForFunction(() => document.getElementById('board3d').hidden === true, null, {
      timeout: 5000,
    });
    console.log(
      '3d board view: ok (%d pins, %dx%d canvas)',
      board3d.markers,
      board3d.canvas[0],
      board3d.canvas[1]
    );

    /* Switch the interface to Arabic through Settings and check RTL. */
    await win.keyboard.press('Control+,');
    await win.waitForSelector('#settingsModal[open]');
    await win.selectOption('#setLanguage', 'ar');
    await win.locator('#settingsDoneBtn').click();
    await win.waitForFunction(
      () =>
        document.documentElement.getAttribute('dir') === 'rtl' &&
        document.querySelector('#projectsBtn .btn-label').textContent === 'المشاريع',
      null,
      { timeout: 10000 }
    );

    /* The rename marks the project dirty; wait for the autosave debounce. */
    await win.waitForFunction(
      () => document.getElementById('saveState').textContent.trim() === 'تم الحفظ',
      null,
      { timeout: 10000 }
    );
    await win.waitForTimeout(400);

    const shotDir = path.join(ROOT, '.tmp');
    await win.screenshot({ path: path.join(shotDir, 'desktop-smoke.png') });
    console.log('first launch: ran example, serial="%s"', serial.split('\n')[0].slice(0, 60));
  } finally {
    await app.close();
  }

  /* Second launch with the same profile: project was saved on this PC. */
  app = await launch();
  try {
    const win = await app.firstWindow({ timeout: 60000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForFunction(() => window.AC && document.getElementById('projectName'), null, {
      timeout: 30000,
    });
    const saved = await win.evaluate(() => ({
      name: document.getElementById('projectName').value,
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir'),
      projects: document.querySelector('#projectsBtn .btn-label').textContent,
    }));
    assert(saved.name === RENAMED, 'project did not persist across restart (got "' + saved.name + '")');
    assert(saved.lang === 'ar' && saved.dir === 'rtl', 'Arabic language/direction did not persist');
    assert(saved.projects === 'المشاريع', 'Arabic labels did not apply after restart');

    /* French is one dropdown away and restores left-to-right. */
    const win2 = await app.firstWindow({ timeout: 60000 });
    await win2.keyboard.press('Control+,');
    await win2.waitForSelector('#settingsModal[open]');
    await win2.selectOption('#setLanguage', 'fr');
    await win2.locator('#settingsDoneBtn').click();
    await win2.waitForFunction(
      () =>
        document.documentElement.getAttribute('dir') === 'ltr' &&
        document.documentElement.getAttribute('lang') === 'fr' &&
        document.querySelector('#projectsBtn .btn-label').textContent === 'Projets',
      null,
      { timeout: 10000 }
    );
  } finally {
    await app.close();
  }

  assert(errors.length === 0, 'console errors: ' + errors.join(' | '));
  console.log('desktop smoke: ok (persisted project "%s", %s)', RENAMED, process.platform);
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
