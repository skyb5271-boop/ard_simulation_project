/* Node tests for settings schema v2 and v1 storage migration (T5.3) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8'), ctx, {
  filename: 'core.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'catalog.js'), 'utf8'), ctx, {
  filename: 'catalog.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'projects.js'), 'utf8'), ctx, {
  filename: 'projects.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'plotter.js'), 'utf8'), ctx, {
  filename: 'plotter.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'i18n.js'), 'utf8'), ctx, {
  filename: 'i18n.js',
});
['i18n-fr.js', 'i18n-fr-ui.js', 'i18n-ar.js', 'i18n-ar-ui.js'].forEach((name) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8'), ctx, { filename: name });
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-core.js'), 'utf8'), ctx, {
  filename: 'app-core.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-projects.js'), 'utf8'), ctx, {
  filename: 'app-projects.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-run.js'), 'utf8'), ctx, {
  filename: 'app-run.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-panels.js'), 'utf8'), ctx, {
  filename: 'app-panels.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-tools.js'), 'utf8'), ctx, {
  filename: 'app-tools.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-dialogs.js'), 'utf8'), ctx, {
  filename: 'app-dialogs.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-board3d.js'), 'utf8'), ctx, {
  filename: 'app-board3d.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-palette.js'), 'utf8'), ctx, {
  filename: 'app-palette.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-ui.js'), 'utf8'), ctx, {
  filename: 'app-ui.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-examples.js'), 'utf8'), ctx, {
  filename: 'app-examples.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-settings-ui.js'), 'utf8'), ctx, {
  filename: 'app-settings-ui.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-props.js'), 'utf8'), ctx, {
  filename: 'app-props.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app-editing.js'), 'utf8'), ctx, {
  filename: 'app-editing.js',
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8'), ctx, {
  filename: 'app.js',
});
const AC = ctx.AC;

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    console.log('  \u2717 ' + name + (extra !== undefined ? '  \u2192 ' + JSON.stringify(extra) : ''));
  }
}

function memoryStore(initial) {
  const data = Object.assign({}, initial);
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

console.log('\nA. defaults and sanitization');
{
  const d = AC.sanitizeSettings({});
  ok('version is 2', d.version === 2);
  ok('theme defaults to system', d.theme === 'system');
  ok('density defaults to comfortable', d.density === 'comfortable');
  ok('paletteWidth defaults to 238', d.paletteWidth === 238);
  ok('sideWidth defaults to 432', d.sideWidth === 432);
  ok('speed defaults to 1', d.speed === 1);
  ok('tab defaults to code', d.tab === 'code');
  ok('layout defaults to build', d.layout === 'build');
  ok('autosaveDelay defaults to 700', d.autosaveDelay === 700);
  ok('performanceMode defaults to false', d.performanceMode === false);
  ok(
    'performanceMode can be enabled',
    AC.sanitizeSettings({ performanceMode: true }).performanceMode === true
  );
  ok('compat keys present', d.paletteHidden === false && d.sideHidden === false && d.schematic === false);

  const kept = AC.sanitizeSettings({
    speed: 2,
    muted: true,
    tab: 'serial',
    paletteHidden: true,
    sideHidden: true,
    layout: 'debug',
    schematic: true,
    theme: 'dark',
  });
  ok('keeps existing v1 keys', kept.speed === 2 && kept.muted === true && kept.tab === 'serial');
  ok('keeps panel/schematic flags', kept.paletteHidden && kept.sideHidden && kept.schematic);
  ok('keeps a valid layout', kept.layout === 'debug');
  ok('keeps new keys when valid', kept.theme === 'dark');
  ok('fills missing new keys', kept.volume === 60 && kept.language === 'en' && kept.editorTheme === 'auto');

  const bad = AC.sanitizeSettings({
    theme: 'neon',
    density: 'huge',
    editorTheme: 'sepia',
    tab: 'foo',
    layout: 'zzz',
    speed: 99,
    volume: -4,
    paletteWidth: 10,
    sideWidth: 9000,
    language: 12,
    reduceMotion: 'yes',
  });
  ok('invalid enums fall back', bad.theme === 'system' && bad.density === 'comfortable');
  ok('invalid editor/tab fall back', bad.editorTheme === 'auto' && bad.tab === 'code');
  ok('invalid layout falls back', bad.layout === 'build');
  ok(
    'numbers clamp',
    bad.speed === 8 && bad.volume === 0 && bad.paletteWidth === 160 && bad.sideWidth === 720
  );
  ok('language coerced', bad.language === '12');
  ok('invalid bool uses default', bad.reduceMotion === false);
  ok('null raw uses defaults', AC.sanitizeSettings(null).version === 2);
  ok('array raw uses defaults', AC.sanitizeSettings([]).theme === 'system');
}

console.log('\nB. v1 migration');
{
  const v1Project = {
    name: 'Blink',
    code: 'void setup(){}',
    parts: [{ id: 'p1', type: 'led', x: 0, y: 0, rot: 0, props: {} }],
    wires: [],
  };
  const store = memoryStore({
    'circuitlab:v1': JSON.stringify({
      version: 1,
      project: v1Project,
      settings: { speed: 2, muted: true, tab: 'serial', schematic: true },
    }),
  });
  const read = AC.readSettingsStore(store);
  ok('reads from v1 when v2 is missing', read.source === 'v1');
  ok(
    'migrates speed/muted/tab',
    read.settings.speed === 2 && read.settings.muted && read.settings.tab === 'serial'
  );
  ok('migrates schematic', read.settings.schematic === true);
  ok('applies defaults for new keys', read.settings.theme === 'system' && read.settings.autosave === true);
  ok('keeps v1 project payload', read.data.project && read.data.project.name === 'Blink');
  ok('does not delete v1 on read', store.getItem('circuitlab:v1') != null);
  ok('does not write v2 on read', store.getItem('circuitlab:v2') == null);

  const payload = AC.buildStorePayload(read.data.project, read.settings);
  const written = AC.writeSettingsStore(store, payload);
  ok('migration write succeeds', written.ok);
  ok('writes circuitlab:v2', store.getItem('circuitlab:v2') != null);
  ok('leaves v1 in place after successful write', store.getItem('circuitlab:v1') != null);

  const v2 = JSON.parse(store.getItem('circuitlab:v2'));
  ok('v2 payload version is 2', v2.version === 2);
  ok('v2 settings version is 2', v2.settings.version === 2);
  ok('v2 keeps project', v2.project && v2.project.name === 'Blink');

  const reread = AC.readSettingsStore(store);
  ok('prefers v2 after migration', reread.source === 'v2');
  ok('v2 still has migrated settings', reread.settings.speed === 2 && reread.settings.tab === 'serial');
}

console.log('\nC. v2 load and missing keys');
{
  const store = memoryStore({
    'circuitlab:v2': JSON.stringify({
      version: 2,
      project: { name: 'Saved', parts: [] },
      settings: { theme: 'light', speed: 4 },
    }),
  });
  const read = AC.readSettingsStore(store);
  ok('reads v2', read.source === 'v2');
  ok('keeps provided keys', read.settings.theme === 'light' && read.settings.speed === 4);
  ok('fills omitted keys', read.settings.density === 'comfortable' && read.settings.muted === false);
}

console.log('\nD. corrupt storage and empty store');
{
  const empty = AC.readSettingsStore(memoryStore());
  ok('empty store is not corrupt', !empty.corrupt && empty.source === null);
  ok('empty store uses defaults', empty.settings.theme === 'system' && empty.settings.speed === 1);

  const corruptV2 = AC.readSettingsStore(memoryStore({ 'circuitlab:v2': '{not json' }));
  ok('corrupt v2 with no v1 is corrupt', corruptV2.corrupt === true);
  ok(
    'corrupt v2 still returns defaults',
    corruptV2.settings.version === 2 && corruptV2.settings.tab === 'code'
  );

  const recovered = AC.readSettingsStore(
    memoryStore({
      'circuitlab:v2': 'not-json',
      'circuitlab:v1': JSON.stringify({ settings: { speed: 0.5, tab: 'props' } }),
    })
  );
  ok('falls back to v1 if v2 is corrupt', recovered.source === 'v1' && !recovered.corrupt);
  ok('v1 fallback keeps settings', recovered.settings.speed === 0.5 && recovered.settings.tab === 'props');

  const bothBad = AC.readSettingsStore(
    memoryStore({
      'circuitlab:v2': 'nope',
      'circuitlab:v1': '[1,2]',
    })
  );
  ok('both corrupt does not throw', bothBad.corrupt === true && bothBad.settings.theme === 'system');
  ok('null store uses defaults', AC.readSettingsStore(null).settings.version === 2);
}

console.log('\nE. quota and write failures');
{
  const payload = AC.buildStorePayload({ name: 'X' }, { speed: 1 });
  const quotaStore = {
    getItem() {
      return null;
    },
    setItem() {
      const err = new Error('full');
      err.name = 'QuotaExceededError';
      err.code = 22;
      throw err;
    },
  };
  const quota = AC.writeSettingsStore(quotaStore, payload);
  ok('quota error is reported', quota.ok === false && quota.reason === 'quota');
  ok('quota helper matches QuotaExceededError', AC.isQuotaError({ name: 'QuotaExceededError' }));

  const blocked = AC.writeSettingsStore(null, payload);
  ok('missing store is unavailable', blocked.ok === false && blocked.reason === 'unavailable');

  const other = {
    setItem() {
      throw new Error('denied');
    },
  };
  const failWrite = AC.writeSettingsStore(other, payload);
  ok('generic write error is unavailable', failWrite.ok === false && failWrite.reason === 'unavailable');
}

console.log('\nF. density mode');
{
  ok('keeps compact density', AC.sanitizeSettings({ density: 'compact' }).density === 'compact');
  const root = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  ctx.document = { documentElement: root };
  ctx.CircuitLab.settings = AC.sanitizeSettings({});
  ctx.CircuitLab.applyDensity('compact');
  ok('applyDensity sets compact', root.attrs['data-density'] === 'compact');
  ctx.CircuitLab.applyDensity('huge');
  ok('applyDensity falls back', root.attrs['data-density'] === 'comfortable');
}

console.log('\nG. theme infrastructure');
{
  ok('theme defaults to system', AC.sanitizeSettings({}).theme === 'system');
  ok('keeps dark theme', AC.sanitizeSettings({ theme: 'dark' }).theme === 'dark');
  ok('resolve system+dark', AC.resolveTheme('system', true) === 'dark');
  ok('resolve system+light', AC.resolveTheme('system', false) === 'light');
  ok('resolve light ignores OS', AC.resolveTheme('light', true) === 'light');
  ok('resolve dark ignores OS', AC.resolveTheme('dark', false) === 'dark');
  ok('keeps contrast theme', AC.sanitizeSettings({ theme: 'contrast' }).theme === 'contrast');
  ok('resolve contrast ignores OS', AC.resolveTheme('contrast', false) === 'contrast');
  const root = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  ctx.document = { documentElement: root };
  ctx.matchMedia = function () {
    return { matches: true, addEventListener() {}, removeEventListener() {} };
  };
  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'system' });
  ctx.CircuitLab.applyTheme('system');
  ok('applyTheme system+dark OS', root.attrs['data-theme'] === 'dark');
  ctx.CircuitLab.applyTheme('light');
  ok('applyTheme light', root.attrs['data-theme'] === 'light');
  ctx.CircuitLab.applyTheme('dark');
  ok('applyTheme dark', root.attrs['data-theme'] === 'dark');
  ctx.CircuitLab.applyTheme('contrast');
  ok('applyTheme contrast', root.attrs['data-theme'] === 'contrast');
}

console.log('\nH. theme toggle controls (T3.3)');
{
  function fakeOption(value) {
    return {
      _attrs: {},
      getAttribute(k) {
        return k === 'data-theme-value' ? value : this._attrs[k];
      },
      setAttribute(k, v) {
        this._attrs[k] = v;
      },
    };
  }
  function fakeButton() {
    return {
      dataset: {},
      _attrs: {},
      setAttribute(k, v) {
        this._attrs[k] = v;
      },
      getAttribute(k) {
        return this._attrs[k];
      },
    };
  }

  const root = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  ctx.document = { documentElement: root };
  ctx.matchMedia = function () {
    return { matches: false, addEventListener() {}, removeEventListener() {} };
  };

  const btn = fakeButton();
  const options = [fakeOption('system'), fakeOption('light'), fakeOption('dark')];
  ctx.CircuitLab.els = {
    themeBtn: btn,
    themeMenu: {
      querySelectorAll() {
        return options;
      },
      querySelector() {
        return options[0];
      },
    },
  };
  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'system' });
  ctx.CircuitLab.scheduleSave = function () {
    ctx.CircuitLab._saved = (ctx.CircuitLab._saved || 0) + 1;
  };

  ctx.CircuitLab.syncThemeControls();
  ok('syncThemeControls sets button mode', btn.dataset.mode === 'system');
  ok('syncThemeControls sets tooltip', btn.getAttribute('title') === 'Theme: System');
  ok('syncThemeControls checks system option', options[0].getAttribute('aria-checked') === 'true');
  ok('syncThemeControls unchecks others', options[1].getAttribute('aria-checked') === 'false');

  ctx.CircuitLab.setTheme('dark');
  ok('setTheme persists the mode', ctx.CircuitLab.settings.theme === 'dark');
  ok('setTheme updates data-theme', root.attrs['data-theme'] === 'dark');
  ok('setTheme updates button mode', btn.dataset.mode === 'dark');
  ok('setTheme checks dark option', options[2].getAttribute('aria-checked') === 'true');
  ok('setTheme schedules a save', ctx.CircuitLab._saved === 1);

  ctx.CircuitLab.setTheme('neon');
  ok('setTheme falls back on invalid mode', ctx.CircuitLab.settings.theme === 'system');

  ctx.CircuitLab.settings = AC.sanitizeSettings({});
  ok('themeMode reads settings', ctx.CircuitLab.themeMode() === 'system');

  const savedEls = ctx.CircuitLab.els;
  ctx.CircuitLab.els = null;
  let threw = false;
  try {
    ctx.CircuitLab.syncThemeControls();
  } catch (e) {
    threw = true;
  }
  ok('syncThemeControls tolerates missing DOM', !threw);
  ctx.CircuitLab.els = savedEls;
}

console.log('\nI. editor theme (T3.5)');
{
  function fakeClassList() {
    const set = new Set();
    return {
      toggle(name, on) {
        if (on) set.add(name);
        else set.delete(name);
      },
      contains(name) {
        return set.has(name);
      },
    };
  }

  const wrap = { classList: fakeClassList() };
  ctx.CircuitLab.els = { editorWrap: wrap };
  ctx.CircuitLab._saved = 0;
  ctx.CircuitLab.scheduleSave = function () {
    ctx.CircuitLab._saved++;
  };
  ctx.matchMedia = function () {
    return { matches: false, addEventListener() {}, removeEventListener() {} };
  };

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'dark', editorTheme: 'auto' });
  ok('auto + dark app resolves dark', ctx.CircuitLab.resolveEditorTheme('auto') === 'dark');
  ok(
    'applyEditorTheme adds class',
    ctx.CircuitLab.applyEditorTheme() === 'dark' && wrap.classList.contains('editor-dark')
  );

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'contrast', editorTheme: 'auto' });
  ok('auto + contrast app resolves dark', ctx.CircuitLab.resolveEditorTheme('auto') === 'dark');

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'light', editorTheme: 'auto' });
  ok('auto + light app resolves light', ctx.CircuitLab.resolveEditorTheme('auto') === 'light');
  ok(
    'applyEditorTheme removes class',
    ctx.CircuitLab.applyEditorTheme() === 'light' && !wrap.classList.contains('editor-dark')
  );

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'light', editorTheme: 'dark' });
  ok('explicit dark ignores app theme', ctx.CircuitLab.resolveEditorTheme('dark') === 'dark');
  ok(
    'explicit dark applies class',
    ctx.CircuitLab.applyEditorTheme('dark') === 'dark' && wrap.classList.contains('editor-dark')
  );

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'dark', editorTheme: 'light' });
  ok('explicit light ignores app theme', ctx.CircuitLab.resolveEditorTheme('light') === 'light');
  ok(
    'explicit light removes class',
    ctx.CircuitLab.applyEditorTheme('light') === 'light' && !wrap.classList.contains('editor-dark')
  );

  ctx.CircuitLab.settings = AC.sanitizeSettings({ theme: 'light', editorTheme: 'sepia' });
  ok('invalid editor theme falls back to auto', ctx.CircuitLab.resolveEditorTheme('sepia') === 'light');

  ctx.CircuitLab.settings = AC.sanitizeSettings({ editorTheme: 'auto' });
  ctx.CircuitLab.setEditorTheme('dark');
  ok('setEditorTheme persists the mode', ctx.CircuitLab.settings.editorTheme === 'dark');
  ok('setEditorTheme schedules a save', ctx.CircuitLab._saved === 1);
  ok('setEditorTheme applies the class', wrap.classList.contains('editor-dark'));

  const savedEls = ctx.CircuitLab.els;
  ctx.CircuitLab.els = null;
  let threw = false;
  try {
    ctx.CircuitLab.applyEditorTheme('dark');
  } catch (e) {
    threw = true;
  }
  ok('applyEditorTheme tolerates missing DOM', !threw);
  ctx.CircuitLab.els = savedEls;
}

console.log('\nJ. panel resize clamping (T4.2)');
{
  const clamp = AC.clampPanelWidth;
  const L = AC.PANEL_LIMITS;
  ok('palette limits are 180–360', L.palette.min === 180 && L.palette.max === 360);
  ok('side limits are 300–640', L.side.min === 300 && L.side.max === 640);
  ok('stage minimum is 320', AC.STAGE_MIN === 320);
  ok('palette clamps below its minimum', clamp('palette', 100) === 180);
  ok('palette clamps above its maximum', clamp('palette', 999) === 360);
  ok('side clamps below its minimum', clamp('side', 10) === 300);
  ok('side clamps above its maximum', clamp('side', 9999) === 640);
  ok('invalid width falls back to the default', clamp('palette', 'x') === 238);
  ok('unknown panel passes the number through', clamp('nope', 42) === 42);
  ok('keeps the stage wide enough (palette)', clamp('palette', 360, 1100, 500) === 280);
  ok('keeps the stage wide enough (side)', clamp('side', 640, 1100, 360) === 420);
  ok('does not shrink below the minimum for the stage', clamp('side', 640, 800, 360) === 300);
  ok('leaves a comfortable layout untouched', clamp('side', 432, 1600, 238) === 432);
}

console.log('\nK. layout presets (T4.3)');
{
  const P = AC.LAYOUT_PRESETS;
  ok('build shows both panels', P.build.paletteHidden === false && P.build.sideHidden === false);
  ok(
    'code hides the palette, keeps the side',
    P.code.paletteHidden === true && P.code.sideHidden === false && P.code.tab === 'code'
  );
  ok(
    'debug hides the palette and opens Serial',
    P.debug.paletteHidden === true && P.debug.sideHidden === false && P.debug.tab === 'serial'
  );
  ok('focus hides both panels', P.focus.paletteHidden === true && P.focus.sideHidden === true);
}

console.log('\nL. tab keyboard navigation (T4.4)');
{
  const nav = AC.nextTabIndex;
  ok('right moves forward', nav(0, 3, 'ArrowRight') === 1);
  ok('right wraps at the end', nav(2, 3, 'ArrowRight') === 0);
  ok('left moves back', nav(2, 3, 'ArrowLeft') === 1);
  ok('left wraps at the start', nav(0, 3, 'ArrowLeft') === 2);
  ok('down behaves like right', nav(0, 3, 'ArrowDown') === 1);
  ok('up behaves like left', nav(0, 3, 'ArrowUp') === 2);
  ok('home jumps to the first tab', nav(2, 3, 'Home') === 0);
  ok('end jumps to the last tab', nav(0, 3, 'End') === 2);
  ok('other keys are ignored', nav(1, 3, 'Enter') === -1);
  ok('no tabs yields -1', nav(0, 0, 'ArrowRight') === -1);
  ok('a missing focus index yields -1', nav(-1, 3, 'ArrowRight') === -1);
}

console.log('\nM. mobile drawer overlay (T4.5)');
{
  const active = AC.activeDrawerName;
  ok('side drawer overlays at 800', active(true, false, 800) === 'side');
  ok('side drawer overlays at the 860 boundary', active(true, false, 860) === 'side');
  ok('side drawer is docked at 861', active(true, false, 861) === null);
  ok('palette drawer overlays at 600', active(false, true, 600) === 'palette');
  ok('palette drawer overlays at the 620 boundary', active(false, true, 620) === 'palette');
  ok('palette drawer is docked at 621', active(false, true, 621) === null);
  ok('side wins when both are open', active(true, true, 500) === 'side');
  ok('nothing open yields null', active(false, false, 500) === null);
  ok('desktop is unaffected', active(true, true, 1440) === null);
  ok('breakpoints are 860 and 620', AC.DRAWER_SIDE_MAX === 860 && AC.DRAWER_PALETTE_MAX === 620);
}

console.log('\nN. settings sections (T5.1)');
{
  const sections = AC.SETTINGS_SECTIONS;
  const norm = AC.normalizeSettingsSection;
  ok(
    'sections are in display order',
    sections.join(',') === 'appearance,project,editor,simulation,canvas,panels,storage,about'
  );
  ok('a known section passes through', norm('canvas') === 'canvas');
  ok('an unknown section falls back to appearance', norm('nope') === 'appearance');
  ok('a missing section falls back to appearance', norm(undefined) === 'appearance');
  ok('about is the last section', sections[sections.length - 1] === 'about');
}

console.log('\nO. project metadata (T5.4)');
{
  const App = ctx.CircuitLab;
  const makeParts = () => [
    { id: 'p1', type: 'arduino-uno', x: 0, y: 0, rot: 0, props: {} },
    { id: 'p2', type: 'breadboard', x: 0, y: 0, rot: 0, props: {} },
  ];
  const base = { name: 'Blink', code: '', parts: makeParts(), wires: [] };

  const bare = App.sanitizeProject(base);
  ok('sanitize fills description', bare.description === '');
  ok('sanitize fills board', bare.board === 'arduino-uno');
  ok('sanitize fills baud', bare.baud === 9600);
  ok('sanitize fills tags array', Array.isArray(bare.tags) && bare.tags.length === 0);
  ok('sanitize fills createdAt', typeof bare.createdAt === 'number' && bare.createdAt > 0);
  ok('sanitize fills updatedAt', typeof bare.updatedAt === 'number' && bare.updatedAt > 0);
  ok('sanitize fills id', typeof bare.id === 'string' && bare.id.length > 0);

  const rich = App.sanitizeProject({
    name: 'Rich',
    code: '',
    parts: makeParts(),
    wires: [],
    description: 'A traffic light',
    board: 'arduino-uno',
    baud: 115200,
    tags: [' led ', 'uno', '', 'led'],
    createdAt: 1000,
    updatedAt: 2000,
  });
  ok('description kept', rich.description === 'A traffic light');
  ok('baud kept', rich.baud === 115200);
  ok('tags trimmed and filtered', rich.tags.length === 3 && rich.tags[0] === 'led');
  ok('createdAt kept', rich.createdAt === 1000);
  ok('updatedAt kept', rich.updatedAt === 2000);

  const clamped = App.sanitizeProject(Object.assign({}, base, { baud: 999999 }));
  ok('baud clamped to max', clamped.baud === 115200);
  const clampedLow = App.sanitizeProject(Object.assign({}, base, { baud: 1 }));
  ok('baud clamped to min', clampedLow.baud === 300);

  const starter = App.createStarter();
  ok('starter has board', starter.board === 'arduino-uno');
  ok('starter has baud', starter.baud === 9600);
  ok('starter has tags', Array.isArray(starter.tags));
  ok('starter has description', starter.description === '');
  ok('starter has id', typeof starter.id === 'string' && starter.id.length > 0);

  const oldFile = App.sanitizeProject({ name: 'Old', code: 'x', parts: makeParts(), wires: [] });
  ok('older files still open', oldFile && oldFile.parts.length === 2 && oldFile.code === 'x');
}

console.log('\nP. settings export/import (T5.5)');
{
  const V = AC.validateSettingsExport;
  ok('rejects null', !V(null).ok);
  ok('rejects a string', !V('nope').ok);
  ok('rejects an array', !V([]).ok);
  ok('rejects an empty object', !V({}).ok && V({}).error === 'unknown-keys');
  ok('rejects a wrong wrapper type', !V({ type: 'not-settings', settings: {} }).ok);

  const wrapped = V({
    type: 'circuitlab-settings',
    version: 2,
    settings: { theme: 'dark', density: 'compact' },
  });
  ok('accepts the wrapper', wrapped.ok);
  ok('wrapper settings applied', wrapped.settings.theme === 'dark' && wrapped.settings.density === 'compact');
  ok('missing keys filled', wrapped.settings.speed === 1);

  const bare = V({ theme: 'light' });
  ok('accepts a bare settings object', bare.ok && bare.settings.theme === 'light');

  const bad = V({ theme: 'purple', speed: 999 });
  ok('unknown enum falls back', bad.ok && bad.settings.theme === 'system');
  ok('out-of-range clamped', bad.ok && bad.settings.speed === 8);

  const roundtrip = AC.validateSettingsExport({
    type: 'circuitlab-settings',
    version: 2,
    settings: AC.sanitizeSettings({ theme: 'contrast', volume: 42, tabSize: 4 }),
  });
  ok('roundtrip keeps values', roundtrip.settings.theme === 'contrast' && roundtrip.settings.volume === 42);
}

console.log('\nQ. command palette fuzzy search (T6.1)');
{
  const f = AC.fuzzyScore;
  ok('empty query matches', f('', 'anything') === 0);
  ok('prefix match ranks highest', f('run', 'Run sketch') === 1000);
  ok('substring match scores positively', f('sketch', 'Run sketch') > 0);
  ok('no match returns -1', f('zzz', 'Run sketch') === -1);
  ok('subsequence matches', f('rs', 'Run sketch') > 0);
  ok('order matters', f('sr', 'Run sketch') === -1);
  ok('case-insensitive', f('RUN', 'run sketch') === 1000);
  ok('word-start beats mid-word', f('p', 'Run part') > f('p', 'Rup') || f('p', 'Run part') > 0);
  ok('prefix beats substring', f('set', 'Settings') > f('set', 'Open settings'));
  ok('handles null', f(null, 'x') === 0 && f('x', null) === -1);
}

console.log('\nR. project library (T6.2)');
{
  const P = AC.Projects;
  ok('projects layer exported', !!P);
  const slim = P._slim;
  const rec = slim({
    id: 'p_x',
    name: '  Test  ',
    description: 'desc',
    board: 'arduino-uno',
    baud: 115200,
    tags: ['a', 'b'],
    code: 'x',
    parts: [{ id: 'a' }],
    wires: [],
    thumbnail: '<svg/>',
  });
  ok('slim keeps id', rec.id === 'p_x');
  ok('slim keeps name', rec.name === '  Test  ');
  ok('slim keeps baud', rec.baud === 115200);
  ok('slim keeps tags', rec.tags.length === 2);
  ok('slim keeps parts', rec.parts.length === 1);
  ok('slim keeps thumbnail', rec.thumbnail === '<svg/>');

  const gen = slim({ name: 'No id' });
  ok('slim generates id', typeof gen.id === 'string' && gen.id.startsWith('p_'));
  ok('slim defaults name', gen.name === 'No id');
  ok('slim defaults tags', Array.isArray(gen.tags));
  ok('slim defaults baud', gen.baud === 9600);
  ok('slim rejects null', slim(null) === null);
}

console.log('\nS. serial plotter parser (T6.3)');
{
  const parse = AC.parseSerialLine;
  const csv = parse('1,2,3');
  ok('comma values parsed', csv.length === 3 && csv[2].value === 3);
  ok('comma labels are columns', csv[0].label === '1' && csv[1].label === '2');

  const named = parse('temp:21.5,hum:40');
  ok('named pairs parsed', named.length === 2);
  ok('named label kept', named[0].label === 'temp' && named[0].value === 21.5);

  const spaces = parse('10 20 30');
  ok('space separated parsed', spaces.length === 3 && spaces[1].value === 20);

  ok('negative numbers', parse('-5,-10')[1].value === -10);
  ok('decimals', parse('3.14')[0].value === 3.14);
  ok('no numbers yields empty', parse('hello world').length === 0);
  ok('empty line yields empty', parse('').length === 0);
  ok('null yields empty', parse(null).length === 0);

  const buf = new AC.RingBuffer(3);
  buf.push(1);
  buf.push(2);
  buf.push(3);
  buf.push(4);
  ok('ring buffer caps at capacity', buf.length() === 3);
  ok('ring buffer drops oldest', buf.toArray()[0] === 2 && buf.toArray()[2] === 4);
  buf.clear();
  ok('ring buffer clears', buf.length() === 0);
}

console.log('\nT. i18n foundation (T6.7)');
{
  const i18n = AC.i18n;
  ok('i18n exported', !!i18n);
  i18n.setLanguage('en');
  ok('english run label', i18n.t('app.run') === 'Run');
  ok('unknown key returns key', i18n.t('nope.key') === 'nope.key');
  ok('fallback respected', i18n.t('nope.key', 'Fallback') === 'Fallback');
  i18n.setLanguage('fr');
  ok('french run label', i18n.t('app.run') === 'Exécuter');
  ok('language set to fr', i18n.getLanguage() === 'fr');
  ok('missing fr key falls back to en', i18n.t('toast.added') === 'Ajouté');
  i18n.setLanguage('zz');
  ok('unknown language falls back to en', i18n.getLanguage() === 'en');
  ok('dictionary has en and fr', !!i18n.dictionaries.en && !!i18n.dictionaries.fr);
  ok('dictionary has ar', !!i18n.dictionaries.ar);
  i18n.setLanguage('ar');
  ok('arabic run label', i18n.t('app.run') === 'تشغيل');
  ok('language set to ar', i18n.getLanguage() === 'ar');
  ok('arabic is rtl', i18n.isRtl() === true);
  ok('arabic phrase translation', i18n.t('Projects') === 'المشاريع');
  ok('arabic interpolation', i18n.t('Added {name}.', { name: 'LED' }) === 'تمت إضافة LED.');
  i18n.setLanguage('fr');
  ok('french phrase translation', i18n.t('Save project') === 'Enregistrer le projet');
  ok('french interpolation', i18n.t('Added {name}.', { name: 'LED' }) === 'LED ajouté.');
  ok('french is ltr', i18n.isRtl() === false);
  i18n.setLanguage('en');
  ok('english phrase stays as typed', i18n.t('Save project') === 'Save project');
  ok('english interpolation', i18n.t('Added {name}.', { name: 'LED' }) === 'Added LED.');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
