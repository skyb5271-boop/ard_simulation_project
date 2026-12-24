/* CircuitLab — application shell: project state, history, run loop, panels */
(function (global) {
  'use strict';
  const AC = global.AC;
  /* Translation helper: AC.t returns the English text itself when a phrase
     has no translation yet, so T('any English string') is always safe. */
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  const STORE_KEY_V1 = 'circuitlab:v1';
  const STORE_KEY = 'circuitlab:v2';
  const TOUR_KEY = 'circuitlab:tourDone';
  const SETTINGS_VERSION = 2;
  const MAX_HISTORY = 80;
  /* Import guards: generous for real classroom projects, small enough that a
     hostile or corrupted file cannot freeze the tab. */
  const MAX_PARTS = 400;
  const MAX_WIRES = 2000;

  const DEFAULT_SETTINGS = {
    version: SETTINGS_VERSION,
    theme: 'system',
    density: 'comfortable',
    reduceMotion: false,
    paletteWidth: 238,
    sideWidth: 432,
    editorFont: 12.5,
    editorTheme: 'auto',
    tabSize: 2,
    wordWrap: false,
    lineNumbers: true,
    speed: 1,
    muted: false,
    volume: 60,
    pauseOnError: false,
    showClock: true,
    showPinStates: true,
    grid: true,
    mat: 'light',
    snap: true,
    autoColorWires: true,
    showPinLabels: false,
    autosave: true,
    autosaveDelay: 700,
    performanceMode: false,
    language: 'en',
    tab: 'code',
    paletteHidden: false,
    sideHidden: false,
    layout: 'build',
    schematic: false,
  };

  const THEME_VALUES = { system: 1, light: 1, dark: 1, contrast: 1 };
  const THEME_LABELS = { system: 'System', light: 'Light', dark: 'Dark', contrast: 'Contrast' };
  const DENSITY_VALUES = { comfortable: 1, compact: 1 };
  const EDITOR_THEME_VALUES = { auto: 1, light: 1, dark: 1 };
  const MAT_VALUES = { light: 1, dim: 1 };
  const TAB_VALUES = { code: 1, serial: 1, props: 1 };
  const LAYOUT_VALUES = { build: 1, code: 1, debug: 1, focus: 1, custom: 1 };

  /* Workspace layout presets (T4.3). `tab` is optional: presets that do not
     name one keep the current tab. */
  const LAYOUT_PRESETS = {
    build: { paletteHidden: false, sideHidden: false },
    code: { paletteHidden: true, sideHidden: false, tab: 'code' },
    debug: { paletteHidden: true, sideHidden: false, tab: 'serial' },
    focus: { paletteHidden: true, sideHidden: true },
  };

  /* Settings dialog sections, in display order (T5.1). */
  const SETTINGS_SECTIONS = [
    'appearance',
    'project',
    'editor',
    'simulation',
    'canvas',
    'panels',
    'storage',
    'about',
  ];

  /* Resizable panel limits (T4.2). The stage keeps at least STAGE_MIN px. */
  const PANEL_LIMITS = {
    palette: { min: 180, max: 360, def: DEFAULT_SETTINGS.paletteWidth },
    side: { min: 300, max: 640, def: DEFAULT_SETTINGS.sideWidth },
  };
  const STAGE_MIN = 320;
  const PANEL_RESIZE_MIN_VIEWPORT = 1040;
  /* Drawers: the side panel overlays ≤860px, the palette ≤620px (T4.5). */
  const DRAWER_SIDE_MAX = 860;
  const DRAWER_PALETTE_MAX = 620;

  /* Quote a CSV cell when needed (T6.4). */
  function csvCell(value) {
    const s = String(value == null ? '' : value);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function asBool(value, fallback) {
    if (value === true || value === false) return value;
    return fallback;
  }

  /* Range of the simulation-speed multiplier, shared by the project loader, the
   * settings default and `applySpeed`, so a value can never pass one clamp and
   * be silently rewritten by another. The slow end is deliberately very slow:
   * 0.001x lets a single clock edge or the first millisecond of a capacitor
   * charging be watched, which is impossible at 1x. */
  const SPEED_MIN = 0.001;
  const SPEED_MAX = 8;

  function asNum(value, fallback, min, max) {
    const n = Number(value);
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  /* Clamp a panel width to its own limits and, when a viewport and the other
     panel's width are given, keep the centre stage at least STAGE_MIN px wide. */
  function clampPanelWidth(which, width, viewportWidth, otherWidth) {
    const lim = PANEL_LIMITS[which];
    if (!lim) return Number(width) || 0;
    let w = asNum(width, lim.def, lim.min, lim.max);
    const vw = Number(viewportWidth);
    const other = Number(otherWidth);
    if (isFinite(vw) && isFinite(other)) {
      const room = vw - STAGE_MIN - other;
      if (room < w) w = Math.max(lim.min, room);
    }
    return w;
  }

  /* Roving-tabindex navigation for the side-panel tablist (T4.4). Returns the
     index that should receive focus, or -1 when the key is not a tab move. */
  function nextTabIndex(current, count, key) {
    if (!(count > 0)) return -1;
    const c = Number(current);
    if (!isFinite(c) || c < 0) return -1;
    if (key === 'ArrowRight' || key === 'ArrowDown') return (c + 1) % count;
    if (key === 'ArrowLeft' || key === 'ArrowUp') return (c - 1 + count) % count;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return -1;
  }

  /* Which drawer is actually overlaid at a given width (T4.5). The side panel
     overlays ≤860px, the palette ≤620px; anything else is a no-op. */
  function activeDrawerName(sideOpen, paletteOpen, viewportWidth) {
    const w = Number(viewportWidth) || 0;
    if (sideOpen && w <= DRAWER_SIDE_MAX) return 'side';
    if (paletteOpen && w <= DRAWER_PALETTE_MAX) return 'palette';
    return null;
  }

  /* Resolve a settings section id, falling back to the first section (T5.1). */
  function normalizeSettingsSection(name) {
    return SETTINGS_SECTIONS.indexOf(name) >= 0 ? name : SETTINGS_SECTIONS[0];
  }

  function asEnum(value, allowed, fallback) {
    return allowed[value] ? value : fallback;
  }

  /* Fuzzy subsequence score for the command palette (T6.1). Returns -1 when the
     query characters do not appear in order; higher is a better match.
     Matches at word starts or the beginning score higher. */
  function fuzzyScore(needle, haystack) {
    const q = String(needle == null ? '' : needle)
      .toLowerCase()
      .trim();
    const h = String(haystack == null ? '' : haystack).toLowerCase();
    if (!q) return 0;
    if (!h) return -1;
    const direct = h.indexOf(q);
    if (direct === 0) return 1000;
    if (direct > 0) return 500 - direct;
    let score = 0;
    let hi = 0;
    let streak = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      let found = -1;
      for (let j = hi; j < h.length; j++) {
        if (h[j] === c) {
          found = j;
          break;
        }
      }
      if (found < 0) return -1;
      const prev = found === 0 ? ' ' : h[found - 1];
      if (prev === ' ' || prev === '-' || prev === '_') score += 6;
      if (found === hi) streak++;
      else streak = 0;
      score += 1 + streak;
      hi = found + 1;
    }
    return score;
  }

  function resolveTheme(theme, prefersDark) {
    const mode = asEnum(theme, THEME_VALUES, 'system');
    if (mode === 'dark' || mode === 'contrast') return mode;
    if (mode === 'light') return 'light';
    return prefersDark ? 'dark' : 'light';
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const d = DEFAULT_SETTINGS;
    return {
      version: SETTINGS_VERSION,
      theme: asEnum(src.theme, THEME_VALUES, d.theme),
      density: asEnum(src.density, DENSITY_VALUES, d.density),
      reduceMotion: asBool(src.reduceMotion, d.reduceMotion),
      paletteWidth: asNum(src.paletteWidth, d.paletteWidth, 160, 480),
      sideWidth: asNum(src.sideWidth, d.sideWidth, 280, 720),
      editorFont: asNum(src.editorFont, d.editorFont, 10, 22),
      editorTheme: asEnum(src.editorTheme, EDITOR_THEME_VALUES, d.editorTheme),
      tabSize: asNum(src.tabSize, d.tabSize, 1, 8),
      wordWrap: asBool(src.wordWrap, d.wordWrap),
      lineNumbers: asBool(src.lineNumbers, d.lineNumbers),
      speed: asNum(src.speed, d.speed, SPEED_MIN, SPEED_MAX),
      muted: asBool(src.muted, d.muted),
      volume: asNum(src.volume, d.volume, 0, 100),
      pauseOnError: asBool(src.pauseOnError, d.pauseOnError),
      showClock: asBool(src.showClock, d.showClock),
      showPinStates: asBool(src.showPinStates, d.showPinStates),
      grid: asBool(src.grid, d.grid),
      mat: asEnum(src.mat, MAT_VALUES, d.mat),
      snap: asBool(src.snap, d.snap),
      autoColorWires: asBool(src.autoColorWires, d.autoColorWires),
      showPinLabels: asBool(src.showPinLabels, d.showPinLabels),
      autosave: asBool(src.autosave, d.autosave),
      autosaveDelay: asNum(src.autosaveDelay, d.autosaveDelay, 200, 5000),
      performanceMode: asBool(src.performanceMode, d.performanceMode),
      language: src.language == null ? d.language : String(src.language).slice(0, 8) || d.language,
      tab: asEnum(src.tab, TAB_VALUES, d.tab),
      paletteHidden: asBool(src.paletteHidden, d.paletteHidden),
      sideHidden: asBool(src.sideHidden, d.sideHidden),
      layout: asEnum(src.layout, LAYOUT_VALUES, d.layout),
      schematic: asBool(src.schematic, d.schematic),
    };
  }

  function parseStoreJson(raw) {
    if (!raw) return { missing: true };
    try {
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { corrupt: true };
      return { data: data };
    } catch (e) {
      return { corrupt: true };
    }
  }

  function getLocalStorage() {
    try {
      return global.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  function storeGet(store, key) {
    if (!store || typeof store.getItem !== 'function') return null;
    try {
      return store.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function isQuotaError(err) {
    if (!err) return false;
    const name = err.name || '';
    const code = err.code;
    return (
      name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014
    );
  }

  function readSettingsStore(store) {
    const empty = { settings: sanitizeSettings({}), source: null, data: null };
    if (!store) return empty;
    const parsed = parseStoreJson(storeGet(store, STORE_KEY));
    let source = 'v2';
    let dataParsed = parsed;
    if (parsed.missing || parsed.corrupt) {
      const v1 = parseStoreJson(storeGet(store, STORE_KEY_V1));
      if (v1.data) {
        dataParsed = v1;
        source = 'v1';
      } else if (parsed.corrupt || v1.corrupt) {
        return { settings: sanitizeSettings({}), source: null, data: null, corrupt: true };
      } else {
        return empty;
      }
    }
    return {
      data: dataParsed.data,
      settings: sanitizeSettings(dataParsed.data.settings || {}),
      source: source,
    };
  }

  function buildStorePayload(project, settings) {
    return {
      version: SETTINGS_VERSION,
      project: project || null,
      settings: sanitizeSettings(settings),
    };
  }

  /* Validate an imported settings file (T5.5). Accepts either the documented
     wrapper `{ type:'circuitlab-settings', version, settings }` or a bare
     settings object. Returns { ok, settings, error }. */
  function validateSettingsExport(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'not-object' };
    }
    let settings = raw;
    if (raw.type === 'circuitlab-settings' || raw.settings) {
      if (raw.type && raw.type !== 'circuitlab-settings') return { ok: false, error: 'wrong-type' };
      settings = raw.settings;
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return { ok: false, error: 'no-settings' };
    }
    const known = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'version');
    const hasKnown = known.some((k) => Object.prototype.hasOwnProperty.call(settings, k));
    if (!hasKnown) return { ok: false, error: 'unknown-keys' };
    return { ok: true, settings: sanitizeSettings(settings) };
  }

  function writeSettingsStore(store, payload) {
    if (!store || typeof store.setItem !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }
    try {
      store.setItem(STORE_KEY, JSON.stringify(payload));
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: isQuotaError(e) ? 'quota' : 'unavailable', error: e };
    }
  }

  AC.STORE_KEY = STORE_KEY;
  AC.STORE_KEY_V1 = STORE_KEY_V1;
  AC.SETTINGS_VERSION = SETTINGS_VERSION;
  AC.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  AC.sanitizeSettings = sanitizeSettings;
  AC.PANEL_LIMITS = PANEL_LIMITS;
  AC.STAGE_MIN = STAGE_MIN;
  AC.clampPanelWidth = clampPanelWidth;
  AC.nextTabIndex = nextTabIndex;
  AC.activeDrawerName = activeDrawerName;
  AC.DRAWER_SIDE_MAX = DRAWER_SIDE_MAX;
  AC.DRAWER_PALETTE_MAX = DRAWER_PALETTE_MAX;
  AC.SETTINGS_SECTIONS = SETTINGS_SECTIONS;
  AC.normalizeSettingsSection = normalizeSettingsSection;
  AC.validateSettingsExport = validateSettingsExport;
  AC.fuzzyScore = fuzzyScore;
  AC.LAYOUT_PRESETS = LAYOUT_PRESETS;
  AC.readSettingsStore = readSettingsStore;
  AC.buildStorePayload = buildStorePayload;
  AC.writeSettingsStore = writeSettingsStore;
  AC.isQuotaError = isQuotaError;
  AC.resolveTheme = resolveTheme;

  const STARTER_CODE = `// Welcome to CircuitLab.
// Wire parts on the canvas, then press Run (or Ctrl+Enter).

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
`;

  const EXAMPLE_ICONS = {
    blink: 'led',
    traffic: 'led',
    button: 'button',
    fade: 'led',
    pot: 'potentiometer',
    melody: 'buzzer',
    servo: 'servo',
    lcd: 'lcd',
    nightlight: 'ldr',
    seven: 'seven',
    rgb: 'rgb',
    ultrasonic: 'ultrasonic',
    temp: 'temp',
    knight: 'led',
  };

  const HELP_HTML = `
    <div class="overview-block">
      <h4>${AC.icon('bolt')} Build the circuit</h4>
      <p>Drag parts from the library onto the canvas, or click a part to drop it in the middle.
      Components snap into the breadboard holes. Drag from one pin to another to draw a wire, or
      click one pin and then another.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('wire')} Jumper wires</h4>
      <p>Wires stay above the components and always use straight 90° runs. Select a wire to pick a
      preset or custom colour, or press <kbd>R</kbd> to flip the bend between horizontal-first
      and vertical-first.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('board')} Breadboard rules</h4>
      <p>Each column of five holes (a–e and f–j) is connected internally. The long + and − rails
      running along the top and bottom are continuous power buses, so one jumper powers a whole rail.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('code')} Write the sketch</h4>
      <p>The Code tab holds a real Arduino C++ subset: <code>setup()</code>, <code>loop()</code>,
      <code>delay()</code>, <code>digitalWrite()</code>, <code>analogRead()</code>, Serial, Servo,
      LiquidCrystal and the usual maths. Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to compile and run.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('terminal')} Serial monitor</h4>
      <p>Open the Serial tab to watch <code>Serial.print()</code> output and send text back to the
      board with <code>Serial.read()</code>. The sketch keeps running while you change panels.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('sliders')} Interactive parts</h4>
      <p>Click a pushbutton cap to press it. Click the yellow dial on the multimeter to cycle
      voltage, current and resistance. Select a potentiometer, photoresistor, TMP36 or
      HC-SR04 in the Properties tab and move its slider to change the world.</p>
    </div>
    <div class="overview-block">
      <h4>${AC.icon('help')} Shortcuts</h4>
      <div class="shortcut-grid">
        <div><kbd>Ctrl</kbd><kbd>Enter</kbd> Run / stop</div>
        <div><kbd>Ctrl</kbd><kbd>Z</kbd> Undo</div>
        <div><kbd>Ctrl</kbd><kbd>Y</kbd> Redo</div>
        <div><kbd>Ctrl</kbd><kbd>S</kbd> Save</div>
        <div><kbd>Del</kbd> Delete selection</div>
        <div><kbd>R</kbd> Rotate part / wire bend</div>
        <div><kbd>H</kbd> Flip part horizontally</div>
        <div><kbd>Shift</kbd><kbd>H</kbd> Flip part vertically</div>
        <div><kbd>Ctrl</kbd><kbd>D</kbd> Duplicate</div>
        <div><kbd>Ctrl</kbd><kbd>C</kbd> / <kbd>Ctrl</kbd><kbd>V</kbd> Copy / paste</div>
        <div><kbd>Esc</kbd> Cancel wire</div>
        <div><kbd>Ctrl</kbd><kbd>B</kbd> Toggle parts panel</div>
        <div><kbd>Ctrl</kbd><kbd>J</kbd> Toggle side panel</div>
        <div><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>F</kbd> Focus canvas</div>
        <div><kbd>Ctrl</kbd><kbd>K</kbd> Command palette</div>
        <div><kbd>Ctrl</kbd><kbd>,</kbd> Settings</div>
        <div><kbd>?</kbd> Help</div>
      </div>
      <div class="help-tour"><button class="btn ghost" id="replayTourBtn" type="button">Take a guided tour</button></div>
    </div>
    <div class="overview-block" id="helpScope">
      <h4>${AC.icon('book')} Simulator scope — what is and isn't modelled</h4>
      <p>CircuitLab runs a <strong>subset</strong> of Arduino C++. Knowing the edges beats being
      surprised by them:</p>
      <div class="scope-grid">
        <div class="scope-yes">
          <strong>Works</strong>
          <ul>
            <li>setup/loop, user functions with parameters and return values</li>
            <li>int/float/char/String/arrays, <code>for</code>/<code>while</code>/<code>switch</code>, bit ops</li>
            <li><code>pinMode</code>, <code>digitalWrite/Read</code>, <code>analogWrite</code> (PWM duty modelled)</li>
            <li><code>analogRead</code> (10-bit, 5 V reference, resistor dividers)</li>
            <li><code>millis</code>, <code>micros</code>, <code>delay</code>, <code>delayMicroseconds</code></li>
            <li><code>attachInterrupt</code> / <code>detachInterrupt</code></li>
            <li><code>tone</code>, <code>noTone</code>, <code>pulseIn</code>, <code>shiftOut</code>, <code>shiftIn</code></li>
            <li><code>map</code>, <code>constrain</code>, <code>min/max</code>, <code>random</code></li>
            <li><code>sprintf</code> (printf subset), <code>dtostrf</code></li>
            <li>Serial (print/println/read/available/parseInt), Servo, LiquidCrystal</li>
            <li>Pointers to variables and array elements: <code>int *p = &amp;a;</code>, <code>*p = 5;</code></li>
          </ul>
        </div>
        <div class="scope-no">
          <strong>Not modelled — plan around it</strong>
          <ul>
            <li>Interrupts fire <em>between</em> <code>loop()</code> iterations, not preemptively</li>
            <li>Timing is cooperative: no real-time deadlines, no clock-speed accuracy</li>
            <li>References, classes, typedefs, templates, multi-dimensional arrays</li>
            <li>Non-blocking/advanced libraries (Wire/I²C, SPI, EEPROM, SD, WiFi)</li>
            <li>Analog input noise, ADC settling and input impedance</li>
            <li>Timer hardware, <code>analogReference()</code> values other than 5 V</li>
            <li>PWM frequency changes; <code>tone()</code> is one voice at a time</li>
          </ul>
        </div>
      </div>
    </div>`;

  const App = {
    /* -------------------------------------------------------------- init */

    init() {
      const $ = (id) => document.getElementById(id);
      this.$ = $;
      this.els = {
        projectName: $('projectName'),
        saveState: $('saveState'),
        undoBtn: $('undoBtn'),
        redoBtn: $('redoBtn'),
        clearBoardBtn: $('clearBoardBtn'),
        examplesBtn: $('examplesBtn'),
        saveBtn: $('saveBtn'),
        menuBtn: $('menuBtn'),
        menu: $('menu'),
        menuExamples: $('menuExamples'),
        menuUndo: $('menuUndo'),
        menuRedo: $('menuRedo'),
        menuSave: $('menuSave'),
        themeBtn: $('themeBtn'),
        themeMenu: $('themeMenu'),
        newBtn: $('newBtn'),
        clearBoardMenuBtn: $('clearBoardMenuBtn'),
        renameBtn: $('renameBtn'),
        downloadBtn: $('downloadBtn'),
        uploadBtn: $('uploadBtn'),
        shareBtn: $('shareBtn'),
        exportSvgBtn: $('exportSvgBtn'),
        tidyBtn: $('tidyBtn'),
        exportPngBtn: $('exportPngBtn'),
        muteBtn: $('muteBtn'),
        muteLabel: $('muteLabel'),
        muteWave: $('muteWave'),
        clearSerialMenu: $('clearSerialMenu'),
        shortcutsBtn: $('shortcutsBtn'),
        speedSelect: $('speedSelect'),
        runBtn: $('runBtn'),
        runLabel: $('runLabel'),
        fileInput: $('fileInput'),
        partsSearch: $('partsSearch'),
        paletteList: $('paletteList'),
        palettePanel: $('palettePanel'),
        paletteToggle: $('paletteToggle'),
        paletteHide: $('paletteHide'),
        stage: $('stage'),
        sidePanel: $('sidePanel'),
        sideToggle: $('sideToggle'),
        sideClose: $('sideClose'),
        sideHide: $('sideHide'),
        schematicBtn: $('schematicBtn'),
        schematicLabel: $('schematicLabel'),
        board3dBtn: $('board3dBtn'),
        board3d: $('board3d'),
        board3dCanvas: $('board3dCanvas'),
        board3dHint: $('board3dHint'),
        board3dMeta: $('board3dMeta'),
        board3dFatal: $('board3dFatal'),
        board3dFatalMsg: $('board3dFatalMsg'),
        board3dTip: $('board3dTip'),
        b3dMarkers: $('b3dMarkers'),
        b3dSpin: $('b3dSpin'),
        b3dTop: $('b3dTop'),
        b3dPorts: $('b3dPorts'),
        b3dReset: $('b3dReset'),
        showPaletteBtn: $('showPaletteBtn'),
        showSideBtn: $('showSideBtn'),
        restartBtn: $('restartBtn'),
        codeCopyBtn: $('codeCopyBtn'),
        codeResetBtn: $('codeResetBtn'),
        codeStatus: $('codeStatus'),
        fileName: $('fileName'),
        fileNameText: $('fileNameText'),
        codeLang: $('codeLang'),
        scratchEditor: $('scratchEditor'),
        scratchTabs: $('scratchTabs'),
        scratchPalette: $('scratchPalette'),
        scratchScripts: $('scratchScripts'),
        editorEl: $('editor'),
        codeInput: $('codeInput'),
        editorWrap: document.querySelector('.editor-wrap'),
        serialBadge: $('serialBadge'),
        serialDot: $('serialDot'),
        autoScroll: $('autoScroll'),
        clearSerialBtn: $('clearSerialBtn'),
        serialOut: $('serialOut'),
        serialMonitorView: $('serialMonitorView'),
        serialPlotterView: $('serialPlotterView'),
        serialViewToggle: $('serialViewToggle'),
        plotterCanvas: $('plotterCanvas'),
        plotterLegend: $('plotterLegend'),
        plotPauseBtn: $('plotPauseBtn'),
        plotClearBtn: $('plotClearBtn'),
        plotExportBtn: $('plotExportBtn'),
        serialLive: $('serialLive'),
        serialForm: $('serialForm'),
        serialInput: $('serialInput'),
        lineEnding: $('lineEnding'),
        propsBody: $('propsBody'),
        quickEdit: $('quickEdit'),
        statusDot: $('statusDot'),
        statusText: $('statusText'),
        boardLabel: $('boardLabel'),
        baudLabel: $('baudLabel'),
        partsCount: $('partsCount'),
        clockText: $('clockText'),
        examplesModal: $('examplesModal'),
        examplesClose: $('examplesClose'),
        exampleGrid: $('exampleGrid'),
        helpModal: $('helpModal'),
        helpClose: $('helpClose'),
        helpBody: $('helpBody'),
        projectsBtn: $('projectsBtn'),
        projectsModal: $('projectsModal'),
        projectsClose: $('projectsClose'),
        projectsCloseBtn: $('projectsCloseBtn'),
        projectsNewBtn: $('projectsNewBtn'),
        projectsGrid: $('projectsGrid'),
        projectsEmpty: $('projectsEmpty'),
        projectsCount: $('projectsCount'),
        inspectModal: $('inspectModal'),
        inspectClose: $('inspectClose'),
        inspectCloseBtn: $('inspectCloseBtn'),
        inspectWarnings: $('inspectWarnings'),
        inspectPower: $('inspectPower'),
        inspectBom: $('inspectBom'),
        inspectNets: $('inspectNets'),
        inspectExportBom: $('inspectExportBom'),
        inspectExportNetlist: $('inspectExportNetlist'),
        contextMenu: $('contextMenu'),
        tourOverlay: $('tourOverlay'),
        tourSpot: $('tourSpot'),
        tourCard: $('tourCard'),
        tourTitle: $('tourTitle'),
        tourBody: $('tourBody'),
        tourStep: $('tourStep'),
        tourSkip: $('tourSkip'),
        tourNext: $('tourNext'),
        helpLink: $('helpLink'),
        settingsBtn: $('settingsBtn'),
        settingsModal: $('settingsModal'),
        commandModal: $('commandModal'),
        commandInput: $('commandInput'),
        commandList: $('commandList'),
        settingsNav: document.querySelector('.settings-nav'),
        settingsClose: $('settingsClose'),
        settingsResetBtn: $('settingsResetBtn'),
        settingsDoneBtn: $('settingsDoneBtn'),
        settingsTabs: Array.prototype.slice.call(document.querySelectorAll('.settings-tab[data-section]')),
        settingsSections: Array.prototype.slice.call(
          document.querySelectorAll('.settings-section[data-section]')
        ),
        setTheme: $('setTheme'),
        setProjectName: $('setProjectName'),
        setProjectDescription: $('setProjectDescription'),
        setProjectBoard: $('setProjectBoard'),
        setProjectBaud: $('setProjectBaud'),
        setProjectTags: $('setProjectTags'),
        setDensity: $('setDensity'),
        setReduceMotion: $('setReduceMotion'),
        setGrid: $('setGrid'),
        setMat: $('setMat'),
        setLanguage: $('setLanguage'),
        setEditorFont: $('setEditorFont'),
        setEditorFontOut: $('setEditorFontOut'),
        setTabSize: $('setTabSize'),
        setWordWrap: $('setWordWrap'),
        setEditorTheme: $('setEditorTheme'),
        setLineNumbers: $('setLineNumbers'),
        setSpeed: $('setSpeed'),
        setVolume: $('setVolume'),
        setVolumeOut: $('setVolumeOut'),
        setPauseOnError: $('setPauseOnError'),
        setShowClock: $('setShowClock'),
        setShowPinStates: $('setShowPinStates'),
        setPerformanceMode: $('setPerformanceMode'),
        setSnap: $('setSnap'),
        setWireStyle: $('setWireStyle'),
        setAutoColorWires: $('setAutoColorWires'),
        setShowPinLabels: $('setShowPinLabels'),
        setPaletteWidth: $('setPaletteWidth'),
        setPaletteWidthOut: $('setPaletteWidthOut'),
        setSideWidth: $('setSideWidth'),
        setSideWidthOut: $('setSideWidthOut'),
        setResetLayout: $('setResetLayout'),
        setAutosave: $('setAutosave'),
        setAutosaveDelay: $('setAutosaveDelay'),
        setAutosaveDelayOut: $('setAutosaveDelayOut'),
        setClearProject: $('setClearProject'),
        setExportSettings: $('setExportSettings'),
        setImportSettings: $('setImportSettings'),
        setImportFile: $('setImportFile'),
        toasts: $('toasts'),
        workspace: document.querySelector('.workspace'),
        splitters: Array.prototype.slice.call(document.querySelectorAll('.splitter')),
        drawerBackdrop: $('drawerBackdrop'),
      };

      this.audio = new AC.AudioOut();
      this.running = false;
      this.speed = 1;
      this.muted = false;
      this.activeTab = 'code';
      this.dirty = false;
      this.history = [];
      this.hIndex = -1;
      this.unread = 0;
      this.serialError = '';
      this._lastOut = '';
      this._serialLen = 0;
      this._serialAnnounceAt = 0;
      this._serialAnnounceTimer = null;
      this._clockTick = 0;
      this._raf = null;
      this._lastTs = null;
      this._capPart = null;

      this.starter = this.createStarter();

      const stored = this.loadStored();
      const settings = stored.settings || sanitizeSettings({});
      this.settings = settings;
      this.speed = settings.speed;
      this.muted = settings.muted;
      this.activeTab = settings.tab;
      this.paletteHidden = settings.paletteHidden;
      this.sideHidden = settings.sideHidden;
      this.paletteWidth = clampPanelWidth('palette', settings.paletteWidth);
      this.sideWidth = clampPanelWidth('side', settings.sideWidth);
      this.layout = settings.layout;
      this.schematicMode = settings.schematic;
      if (stored.corrupt) {
        this._pendingStorageToast = {
          msg: 'Saved circuit data was unreadable. Starting with defaults.',
          kind: 'warn',
        };
      }
      this.audio.setMuted(this.muted);
      this.applyDensity(settings.density);
      this.applyTheme(settings.theme);
      this.els.speedSelect.value = String(this.speed);
      this.els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
      if (this.muted && this.els.muteWave) this.els.muteWave.style.display = 'none';
      /* Settings-section preferences that do not need the editor/canvas yet. */
      this.applyReduceMotion(settings.reduceMotion);
      this.applyGrid(settings.grid);
      this.applyMat(settings.mat);
      this.applyEditorFont(settings.editorFont);
      this.applyWordWrap(settings.wordWrap);
      this.applyLineNumbers(settings.lineNumbers);
      this.applyVolume(settings.volume);
      this.applyPauseOnError(settings.pauseOnError);
      this.applyShowClock(settings.showClock);
      this.applyAutosave(settings.autosave);
      this.applyAutosaveDelay(settings.autosaveDelay);

      this.editor = new AC.Editor(
        {
          textarea: $('codeInput'),
          highlight: $('highlight'),
          gutter: $('gutter'),
          main: document.querySelector('.editor-main'),
        },
        {
          onChange: (value, kind) => {
            this.project.code = value;
            this.updateFileState();
            this.markDirty();
            if (kind === 'blur') this.commit();
            if (this.activeTab === 'code') this.updateCodeStatus();
          },
          onRun: () => this.toggleRun(),
        }
      );
      this.applyTabSize(settings.tabSize);

      if (AC.ScratchEditor && $('scratchEditor')) {
        this.scratchUI = new AC.ScratchEditor(
          {
            root: $('scratchEditor'),
            tabs: $('scratchTabs'),
            palette: $('scratchPalette'),
            scripts: $('scratchScripts'),
          },
          {
            onChange: (model, meta) => this.onScratchChange(model, meta),
            onRun: () => this.toggleRun(),
          }
        );
      }

      /* Embed mode must be known before the canvas is built so the viewer is
         read-only from its first frame. */
      this.detectEmbedMode();

      this.canvas = new AC.Canvas({
        onChange: (reason) => {
          if (this.embed) return;
          this.onCircuitChange(reason);
        },
        onSelect: () => {
          if (this.embed) return;
          if (this.canvas && this.canvas.selection) this.selectTab('props');
          else this.renderProps();
        },
        onView: () => {},
        onQuickEdit: (part, at) => {
          if (this.embed) return;
          this.openQuickEdit(part, at);
        },
        onQuickEditWire: (wire, at) => {
          if (this.embed) return;
          this.openWireQuickEdit(wire, at);
        },
        /* Tinkercad-style: clicking a part (without dragging it) opens its
           compact settings. Dragging never triggers this, so re-arranging a
           circuit stays free of popovers. */
        onSelectPartClick: (part, at) => {
          if (this.embed) return;
          this.openQuickEdit(part, at);
        },
        toast: (msg, kind) => this.toast(msg, kind),
      });
      /* Read-only viewer: the canvas still pans and zooms, but parts cannot be
         added, moved or wired and the sketch cannot be edited. */
      if (this.embed) {
        this.canvas.readOnly = true;
      }
      this.applySnap(settings.snap);
      this.applyAutoColorWires(settings.autoColorWires);
      this.applyShowPinStates(settings.showPinStates);
      this.applyShowPinLabels(settings.showPinLabels);
      this.applyLanguage(settings.language);
      this.applyPerformanceMode(settings.performanceMode);

      this.buildPalette('');
      this.buildExamples();
      this.setupPlotter();
      this.bindUI();
      this.bindContextMenu();
      this.bindTour();
      this.registerServiceWorker();
      this.syncSerialLive();
      this.applyPanelVisibility();
      this.applyPanelWidths();
      this.syncLayoutMenu();
      this.syncDrawers();
      if (typeof global.addEventListener === 'function') {
        this._onPanelResize = AC.debounce(() => {
          this.applyPanelWidths();
          this.syncDrawers();
        }, 120);
        global.addEventListener('resize', this._onPanelResize);
        global.addEventListener('orientationchange', this._onPanelResize);
      }
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();

      this.lastTs = null;
      this._lastTickAt = 0;
      /* A #/p/… share link wins over the autosaved project, so a pasted link
         always shows the sender's circuit. */
      this.loadFromShareLink().then((shared) => {
        if (shared) return;
        this.loadProject(stored.project || this.starter, {
          fit: true,
          tab: this.activeTab,
        });
      });
      const loop = (ts) => {
        this._raf = requestAnimationFrame(loop);
        this.tick(ts);
      };
      this._raf = requestAnimationFrame(loop);
      /* Fallback: some environments suspend animation frames when the page is
         occluded or minimised. Keep the simulation clock moving at a low rate. */
      this._fallback = setInterval(() => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - this._lastTickAt > 150) this.tick(now);
      }, 100);

      if (this._pendingStorageToast) {
        this.toast(this._pendingStorageToast.msg, this._pendingStorageToast.kind);
        this._pendingStorageToast = null;
      }
      if (stored.migrated) this.saveNow(false);
      this.initEmbedMode();
    },

    /* ------------------------------------------------------- embed (Phase 2)
       ?embed=1 turns the page into a read-only viewer for iframes: the canvas
       fills the frame, the chrome is hidden, and editing is refused. Useful
       for lesson pages and docs without shipping a second build. */
    detectEmbedMode() {
      let params;
      try {
        params = new URLSearchParams(global.location.search || '');
      } catch (e) {
        this.embedParams = null;
        this.embed = false;
        return;
      }
      this.embedParams = params;
      this.embed = params.get('embed') === '1';
    },

    /* Applied after the layout exists: the class hides chrome and autostarts. */
    initEmbedMode() {
      if (!this.embed) return;
      document.body.classList.add('embed-mode');
      /* Run the sketch on arrival unless ?run=0 says otherwise. */
      if (this.embedParams.get('run') !== '0' && !this.running) {
        setTimeout(() => {
          if (!this.running) this.startRun();
        }, 400);
      }
    },

    /* ---------------------------------------------------------- project */

    loadStored() {
      const read = readSettingsStore(getLocalStorage());
      const project = this.sanitizeProject(read.data && read.data.project);
      return {
        project: project,
        settings: read.settings,
        source: read.source,
        migrated: read.source === 'v1',
        corrupt: !!read.corrupt,
      };
    },

    sanitizeProject(raw) {
      const p = raw && raw.project ? raw.project : raw;
      if (!p || !Array.isArray(p.parts)) return null;
      /* Import guard: a file or share link is untrusted text, so cap how much
         of it we will honour instead of stalling the browser. */
      if (p.parts.length > MAX_PARTS) {
        throw new Error('That project has ' + p.parts.length + ' parts; the limit is ' + MAX_PARTS + '.');
      }
      if (Array.isArray(p.wires) && p.wires.length > MAX_WIRES) {
        throw new Error('That project has ' + p.wires.length + ' wires; the limit is ' + MAX_WIRES + '.');
      }
      const seen = new Set();
      const parts = [];
      p.parts.forEach((pt) => {
        if (!pt || !AC.catalog[pt.type]) return;
        let id = pt.id == null ? AC.uid('p') : String(pt.id).slice(0, 64);
        if (seen.has(id)) id = AC.uid('p');
        seen.add(id);
        const def = AC.catalog[pt.type];
        const next = {
          id: id,
          type: pt.type,
          x: Number(pt.x) || 0,
          y: Number(pt.y) || 0,
          rot: (((Number(pt.rot) || 0) % 360) + 360) % 360,
          props: Object.assign(
            {},
            def.defaults || {},
            pt.props && typeof pt.props === 'object' ? pt.props : {}
          ),
        };
        if (pt.flipX) next.flipX = true;
        if (pt.flipY) next.flipY = true;
        parts.push(next);
      });
      /* An empty board is a legitimate project, not a broken one.

         This used to return null when there were no parts, which meant undo could
         never get back to an empty schematic: applySnapshot saw a falsy project
         and silently did nothing, so undoing the very first part you placed left
         it on the board while the history pointer still moved back. Only a
         non-object is rejected here. */
      const byId = new Map(parts.map((pt) => [pt.id, pt]));
      const wires = [];
      (Array.isArray(p.wires) ? p.wires : []).forEach((w) => {
        if (!w || !w.a || !w.b) return;
        const pa = byId.get(String(w.a.part)),
          pb = byId.get(String(w.b.part));
        if (!pa || !pb) return;
        if (!AC.pinDef(pa, String(w.a.pin)) || !AC.pinDef(pb, String(w.b.pin))) return;
        const wire = {
          id: w.id == null ? AC.uid('w') : String(w.id),
          a: { part: pa.id, pin: String(w.a.pin) },
          b: { part: pb.id, pin: String(w.b.pin) },
        };
        if (typeof w.color === 'string' && /^#[0-9a-f]{6}$/i.test(w.color)) wire.color = w.color;
        /* Routing style. Wires saved before this existed have no field and load
            as direct lines, which is the shape a new wire is drawn with. */
        if (w.style === 'elbow') wire.style = 'elbow';
        if (w.route != null) wire.route = Number(w.route) ? 1 : 0;
        if (Array.isArray(w.waypoints)) {
          const pts = w.waypoints
            .filter((pt) => pt && isFinite(pt.x) && isFinite(pt.y))
            .map((pt) => ({ x: Number(pt.x), y: Number(pt.y) }));
          if (pts.length) wire.waypoints = pts;
        }
        wires.push(wire);
      });
      /* Project-level metadata (T5.4). All optional so older files open. */
      const tags = (Array.isArray(p.tags) ? p.tags : [])
        .map((t) =>
          String(t == null ? '' : t)
            .trim()
            .slice(0, 24)
        )
        .filter(Boolean)
        .slice(0, 12);
      return {
        id: p.id == null ? AC.uid('p') : String(p.id).slice(0, 40),
        name: String(p.name == null ? 'Untitled circuit' : p.name).slice(0, 60) || 'Untitled circuit',
        description: typeof p.description === 'string' ? p.description.slice(0, 500) : '',
        board: typeof p.board === 'string' && p.board === 'arduino-uno' ? p.board : 'arduino-uno',
        baud: asNum(p.baud, 9600, 300, 115200),
        tags: tags,
        createdAt: asNum(p.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        updatedAt: asNum(p.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        code: typeof p.code === 'string' ? p.code : STARTER_CODE,
        lang: p.lang === 'scratch' && AC.Scratch && AC.Scratch.isValid(p.scratch) ? 'scratch' : 'cpp',
        scratch:
          p.lang === 'scratch' && AC.Scratch && AC.Scratch.isValid(p.scratch)
            ? AC.Scratch.sanitize(p.scratch)
            : null,
        parts: parts,
        wires: wires,
      };
    },

    createStarter() {
      const uno = {
        id: AC.uid('p'),
        type: 'arduino-uno',
        x: 40,
        y: 40,
        rot: 0,
        props: {},
      };
      const bb = {
        id: AC.uid('p'),
        type: 'breadboard',
        x: 228,
        y: 520,
        rot: 0,
        props: {},
      };
      const wires = [];
      const addWire = (ap, bp) =>
        wires.push({ id: AC.uid('w'), a: { part: uno.id, pin: ap }, b: { part: bb.id, pin: bp } });
      /* One jumper per power rail: W/Z are +5 V, X/Y are ground. */
      addWire('5V', 'W1');
      addWire('GND', 'X1');
      addWire('GND', 'Y1');
      addWire('5V', 'Z1');
      let scratch = null;
      if (this.codeLang === 'scratch' && AC.Scratch) {
        const conv = AC.Scratch.fromCode(STARTER_CODE);
        if (conv.ok) scratch = conv.scratch;
      }
      return {
        id: AC.uid('p'),
        name: T('Untitled circuit'),
        description: '',
        board: 'arduino-uno',
        baud: 9600,
        tags: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        code: scratch ? AC.Scratch.toCode(scratch) : STARTER_CODE,
        lang: scratch ? 'scratch' : 'cpp',
        scratch: scratch,
        parts: [uno, bb],
        wires: wires,
      };
    },

    loadProject(project, opts) {
      opts = opts || {};
      if (this.running) this.stopRun();
      this.project = project;
      this.normalizeProjectLang(project);
      this.baseCode = project.code;
      this.serialError = '';
      this._lastOut = '';
      this._serialLen = 0;
      this.unread = 0;

      this.sim = new AC.Sim(project);
      this.sim.audio = this.audio;
      this.sim.onSerial = (text) => this.onSerialChunk(text);

      this.canvas.setProject(project, { fit: opts.fit !== false });
      this.canvas.setSim(this.sim);
      this.editor.setValue(project.code, true);
      this.editor.setErrorLine(0);
      this.applyCodeModeUI();
      this.updateCodeStatus();
      this.els.projectName.value = project.name || T('Untitled circuit');
      this.updateFileState();
      this.renderProps();
      this.updatePartsCount();
      this.updateProjectMeta();
      this.updateRunUI(false);
      this.updateStatus('Ready');
      this.updateClock();
      this.clearSerialDisplay();
      this.renderSerial();
      this.selectTab(opts.tab || this.activeTab);
      this.history = [];
      this.hIndex = -1;
      this.dirty = false;
      this.setSaveState('Saved', false);
      this.commit(true);
      this.scheduleSimWarm();
    },

    /* Debounced idle warm of derived simulation caches after edits settle.
       Keeps the first frame after a change from paying the cold AC-waveform /
       capacitor-model extraction cost. */
    scheduleSimWarm() {
      if (typeof setTimeout !== 'function') return;
      if (this._simWarmTimer) clearTimeout(this._simWarmTimer);
      this._simWarmTimer = setTimeout(() => {
        this._simWarmTimer = null;
        if (this.sim && typeof this.sim.warmCaches === 'function') this.sim.warmCaches();
      }, 80);
    },

    /* Any edit is a fresh start for the simulation: reload it with the new
       parameters instead of carrying burn damage, a destroyed Arduino pin,
       trapped capacitor charge, a latched timer or old serial output from the
       previous circuit. If the sketch was running, restart it so its outputs
       reflect the edited circuit immediately. Moving a part does not change
       the netlist, so a drag only re-solves. */
    reloadSimOnEdit() {
      if (!this.sim) return;
      this.sim.reset();
      this.sim.audio = this.audio;
      this.sim.onSerial = (text) => this.onSerialChunk(text);
      this.canvas.setSim(this.sim);
      if (this.running) {
        this._lastOut = '';
        this._serialLen = 0;
        this.serialError = '';
        this.runner = new AC.Runner(this.sim);
        this.runner.onError = (err) => this.handleError(err, false);
        this.runner.onDone = () => this.handleDone();
        this.runner.start(this.project.code);
        this.runner.tick(0, 12);
        this.renderSerial();
        this.lastTs = null;
      }
    },

    onCircuitChange(reason) {
      if (!this.sim) return;
      if (this._simWarmTimer) {
        clearTimeout(this._simWarmTimer);
        this._simWarmTimer = null;
      }
      if (reason === 'move') this.sim.rebuild();
      else this.reloadSimOnEdit();
      this.sim.audio = this.audio;
      this.canvas.setSim(this.sim);
      this.updatePartsCount();
      this.renderProps();
      this.markDirty();
      /* A drag reports 'move' many times a second; history is committed once when
         the drag ends instead of on every frame, otherwise a single drag buries
         the rest of the undo stack. The condition used to read
         `reason !== 'move' || true`, which is always true, so every intermediate
         move committed as well. */
      if (reason !== 'move') {
        this.commit();
        this.scheduleSimWarm();
      }
    },

    /* ---------------------------------------------------------- history */

    snapshot() {
      try {
        /* `updatedAt` changes on every commit, so including it made two snapshots
           of an identical circuit compare as different. That pushed a duplicate
           history entry for every change, and one Undo then appeared to do
           nothing because it stepped onto a snapshot of the same board. The
           timestamp is bookkeeping, not circuit state, so it is dropped here. */
        const clone = Object.assign({}, this.project);
        delete clone.updatedAt;
        return JSON.stringify(clone);
      } catch (e) {
        return '';
      }
    },

    commit(silent) {
      const snap = this.snapshot();
      if (!snap) return;
      if (this.hIndex >= 0 && this.history[this.hIndex] === snap) {
        if (!silent) this.markDirty();
        return;
      }
      this.history = this.history.slice(0, this.hIndex + 1);
      this.history.push(snap);
      if (this.history.length > MAX_HISTORY) this.history.shift();
      this.hIndex = this.history.length - 1;
      this.updateHistoryButtons();
      if (!silent) this.markDirty();
    },

    updateHistoryButtons() {
      this.els.undoBtn.disabled = this.hIndex <= 0;
      this.els.redoBtn.disabled = this.hIndex >= this.history.length - 1;
    },

    undo() {
      if (this.hIndex <= 0) return;
      this.hIndex--;
      this.applySnapshot(this.history[this.hIndex]);
      this.toast('Undo');
    },

    redo() {
      if (this.hIndex >= this.history.length - 1) return;
      this.hIndex++;
      this.applySnapshot(this.history[this.hIndex]);
      this.toast('Redo');
    },

    applySnapshot(snap) {
      if (!snap) return;
      if (this.running) this.stopRun();
      let restored;
      try {
        restored = this.sanitizeProject(JSON.parse(snap));
      } catch (e) {
        return;
      }
      if (!restored) return;
      this.project = restored;
      this.sim = new AC.Sim(restored);
      this.sim.audio = this.audio;
      this.sim.onSerial = (text) => this.onSerialChunk(text);
      this.canvas.setProject(restored, { fit: false });
      this.canvas.setSim(this.sim);
      this.editor.setValue(restored.code, true);
      this.editor.setErrorLine(0);
      this.applyCodeModeUI();
      this.updateCodeStatus();
      this.els.projectName.value = restored.name;
      this.serialError = '';
      this._lastOut = '';
      this._serialLen = 0;
      this.renderSerial();
      this.renderProps();
      this.updatePartsCount();
      this.updateHistoryButtons();
      this.updateFileState();
      this.updateStatus('Ready');
      this.markDirty();
    },

    /* ------------------------------------------- programming language */

    /* Decide how a loaded project is shown. Projects that do not name a
       language (examples, older saves) inherit the mode the user is in; a
       Scratch project without blocks is converted from its C++ first. */
    normalizeProjectLang(project) {
      if (!project) return;
      if (project.lang !== 'scratch' && project.lang !== 'cpp') {
        project.lang = this.codeLang === 'scratch' ? 'scratch' : 'cpp';
      }
      if (project.lang === 'scratch') {
        if (!AC.Scratch || !project.scratch || !AC.Scratch.isValid(project.scratch)) {
          const conv = AC.Scratch ? AC.Scratch.fromCode(project.code) : { ok: false };
          if (conv.ok) {
            project.scratch = conv.scratch;
            project.code = AC.Scratch.toCode(project.scratch);
          } else {
            project.lang = 'cpp';
            project.scratch = null;
          }
        } else {
          project.scratch = AC.Scratch.sanitize(project.scratch);
          project.code = AC.Scratch.toCode(project.scratch);
        }
      } else {
        project.lang = 'cpp';
        project.scratch = null;
      }
      this.codeLang = project.lang;
    },

    /* Reflect the active language in the Code panel (C++ text editor or the
       Scratch block editor) without converting anything. */
    applyCodeModeUI(renderScratch) {
      const lang = this.project && this.project.lang === 'scratch' ? 'scratch' : 'cpp';
      this.codeLang = lang;
      const els = this.els || {};

      /* The Scratch editor has a Blocks sidebar beside the workspace, so it
         needs a little more room than the plain C++ editor. Widen the code
         panel on first entering Scratch and restore it when leaving. */
      const SCRATCH_SIDE_MIN = 640;
      if (lang === 'scratch') {
        if (
          !this._scratchWidened &&
          this.sideWidth < SCRATCH_SIDE_MIN &&
          (global.innerWidth || 0) > 1000 &&
          typeof this.applyPanelWidths === 'function' &&
          this.els &&
          this.els.workspace
        ) {
          this._scratchPrevSide = this.sideWidth;
          this._scratchWidened = true;
          this.sideWidth = SCRATCH_SIDE_MIN;
          this.applyPanelWidths();
        }
      } else if (this._scratchWidened) {
        if (this._scratchPrevSide != null && this.sideWidth === SCRATCH_SIDE_MIN) {
          this.sideWidth = this._scratchPrevSide;
          this.applyPanelWidths();
        }
        this._scratchWidened = false;
        this._scratchPrevSide = null;
      }

      if (els.editorWrap) els.editorWrap.classList.toggle('scratch-mode', lang === 'scratch');
      if (els.scratchEditor) els.scratchEditor.hidden = lang !== 'scratch';
      if (els.editorEl) els.editorEl.hidden = lang === 'scratch';
      if (els.codeLang) els.codeLang.value = lang;
      if (els.fileNameText)
        els.fileNameText.textContent = lang === 'scratch' ? 'sketch.blocks' : 'sketch.ino';
      if (lang === 'scratch' && this.scratchUI && renderScratch !== false) {
        this.scratchUI.load((this.project && this.project.scratch) || AC.Scratch.empty());
      }
    },

    updateCodeStatus() {
      const el = this.els && this.els.codeStatus;
      if (!el || !this.project) return;
      if (this.project.lang === 'scratch' && AC.Scratch) {
        const n = AC.Scratch.countBlocks(this.project.scratch || {});
        el.textContent = n === 1 ? T('{n} block', { n: n }) : T('{n} blocks', { n: n });
      } else {
        el.textContent = this.codeStats(this.editor.getValue());
      }
    },

    /* Keep project.code in step with the blocks so share links, downloads and
       the simulator always see the current program. */
    syncScratchCode() {
      if (!this.project || this.project.lang !== 'scratch' || !AC.Scratch) return;
      const code = AC.Scratch.toCode(this.project.scratch);
      this.project.code = code;
      if (this.editor) this.editor.setValue(code, true);
    },

    onScratchChange(model, meta) {
      if (!this.project || this.project.lang !== 'scratch') return;
      this.project.scratch = model;
      this.syncScratchCode();
      this.updateCodeStatus();
      this.updateFileState();
      this.markDirty();
      if (meta && meta.commit) this.commit();
    },

    /* Switch between C++ and Scratch. Switching converts the program:
       C++ -> blocks when entering Scratch (unsupported C++ is kept as "C++
       code" blocks / top-level text), and blocks -> C++ when leaving it. */
    setCodeLang(lang) {
      if (!this.project) return false;
      const target = lang === 'scratch' ? 'scratch' : 'cpp';
      const current = this.project.lang === 'scratch' ? 'scratch' : 'cpp';
      if (target === current) {
        this.applyCodeModeUI(false);
        return true;
      }
      if (target === 'scratch') {
        if (!AC.Scratch) return false;
        const conv = AC.Scratch.fromCode(this.project.code);
        if (!conv.ok) {
          this.toast(T('Could not convert this C++ to Scratch: {msg}', { msg: conv.error }), 'err');
          if (this.els.codeLang) this.els.codeLang.value = 'cpp';
          return false;
        }
        this.project.lang = 'scratch';
        this.project.scratch = conv.scratch;
        this.syncScratchCode();
        this.codeLang = 'scratch';
        this.applyCodeModeUI();
        const kept = (conv.raw || 0) + (conv.extraTop || 0);
        if (kept > 0) {
          this.toast(T('Converted to Scratch blocks. {n} parts are kept as C++ text.', { n: kept }));
        } else {
          this.toast(T('Converted to Scratch blocks.'));
        }
      } else {
        if (this.project.lang === 'scratch') this.syncScratchCode();
        this.project.lang = 'cpp';
        this.project.scratch = null;
        this.codeLang = 'cpp';
        this.applyCodeModeUI();
        this.editor.setValue(this.project.code, true);
        this.toast(T('Converted to C++ code.'));
      }
      this.updateCodeStatus();
      this.updateFileState();
      this.markDirty();
      this.commit();
      return true;
    },

    /* ------------------------------------------------------------- save */

    markDirty() {
      this.dirty = true;
      if (this.project) this.project.updatedAt = Date.now();
      this.setSaveState('Unsaved', true);
      this.scheduleSave();
    },

    /* Write a project-level field (T5.4). Keeps the topbar name and status bar
       in sync, clamps tags/values, and marks the project dirty. */
    setProjectField(field, value) {
      if (!this.project) return;
      if (field === 'name') {
        const name = String(value == null ? '' : value).slice(0, 60) || 'Untitled circuit';
        this.project.name = name;
        if (this.els.projectName && this.els.projectName.value !== name) this.els.projectName.value = name;
      } else if (field === 'description') {
        this.project.description = String(value == null ? '' : value).slice(0, 500);
      } else if (field === 'board') {
        this.project.board = value === 'arduino-uno' ? value : 'arduino-uno';
      } else if (field === 'baud') {
        this.project.baud = asNum(value, 9600, 300, 115200);
      } else if (field === 'tags') {
        const tags = String(value == null ? '' : value)
          .split(',')
          .map((t) => t.trim().slice(0, 24))
          .filter(Boolean)
          .slice(0, 12);
        this.project.tags = tags;
        if (this.els.setProjectTags) this.els.setProjectTags.value = tags.join(', ');
      }
      this.updateProjectMeta();
      this.markDirty();
    },

    /* Keep the status bar board/baud chips in sync with the project (T5.4). */
    updateProjectMeta() {
      const p = this.project || {};
      if (this.els.boardLabel) {
        this.els.boardLabel.textContent =
          p.board === 'arduino-uno' || !p.board ? 'Arduino Uno R3' : T(String(p.board));
      }
      if (this.els.baudLabel) this.els.baudLabel.textContent = T('{n} baud', { n: p.baud || 9600 });
    },

    setSaveState(text, dirty) {
      this.els.saveState.textContent =
        text === 'Saved' ? T('Saved') : text === 'Unsaved' ? T('Unsaved') : text;
      this.els.saveState.classList.toggle('dirty', !!dirty);
    },

    /* Debounced autosave that honours the autosave toggle and delay (T5.2f). */
    scheduleSave() {
      const s = this.settings || DEFAULT_SETTINGS;
      if (s.autosave === false) return;
      const delay = s.autosaveDelay || 700;
      if (!this._saveDebounced || this._saveDelay !== delay) {
        this._saveDelay = delay;
        this._saveDebounced = AC.debounce(function () {
          this.saveNow(false);
        }, delay);
      }
      this._saveDebounced();
    },

    currentSettings() {
      const base = this.settings || DEFAULT_SETTINGS;
      return sanitizeSettings(
        Object.assign({}, base, {
          speed: this.speed,
          muted: this.muted,
          tab: this.activeTab,
          paletteWidth: this.paletteWidth,
          sideWidth: this.sideWidth,
          paletteHidden: !!this.paletteHidden,
          sideHidden: !!this.sideHidden,
          layout: this.layout,
          schematic: !!this.schematicMode,
        })
      );
    },

    saveNow(manual) {
      const payload = buildStorePayload(this.project, this.currentSettings());
      const result = writeSettingsStore(getLocalStorage(), payload);
      if (result.ok) {
        this.settings = payload.settings;
        this.dirty = false;
        this.setSaveState('Saved', false);
        if (manual) this.toast('Project saved to this browser.', 'ok');
        /* Mirror into the IndexedDB project library (T6.2). Throttled so rapid
           autosaves don't thrash storage. */
        if (AC.Projects && this.project) {
          const now = Date.now();
          if (manual || !this._lastLibSave || now - this._lastLibSave > 4000) {
            this._lastLibSave = now;
            this.saveCurrentToLibrary();
          }
        }
        return true;
      }
      const quota = result.reason === 'quota';
      const msg = quota
        ? 'Could not save — browser storage is full.'
        : 'Could not save — browser storage is unavailable.';
      if (manual || quota) this.toast(msg, 'err');
      return false;
    },

    /* ------------------------------------------------------------ run UI */

    toggleRun() {
      if (this.running) this.stopRun();
      else this.startRun();
    },

    startRun() {
      if (!this.project) return;
      if (this.project.lang === 'scratch' && AC.Scratch) this.syncScratchCode();
      this.commit();
      this.editor.setErrorLine(0);
      this.serialError = '';
      try {
        AC.compile(this.project.code);
      } catch (err) {
        this.handleError(err, true);
        return;
      }
      if (!this.sim || this.sim.project !== this.project) {
        this.sim = new AC.Sim(this.project);
        this.sim.audio = this.audio;
      }
      this.sim.onSerial = (text) => this.onSerialChunk(text);
      this.sim.audio = this.audio;
      this.runner = new AC.Runner(this.sim);
      this.runner.onError = (err) => this.handleError(err, false);
      this.runner.onDone = () => this.handleDone();
      this._lastOut = '';
      this._serialLen = 0;
      this.unread = 0;
      this.updateSerialBadge();
      this.runner.start(this.project.code);
      this.running = true;
      this.updateRunUI(true);
      this.updateStatus('Running');
      this.canvas.setSim(this.sim);
      this.runner.tick(0, 12);
      this.renderSerial();
      this.lastTs = null;
    },

    stopRun(silent) {
      if (this.runner) this.runner.stop();
      this.runner = null;
      this.running = false;
      if (this.audio) this.audio.stop();
      this.updateRunUI(false);
      if (!silent) this.updateStatus('Stopped');
      if (this.canvas && this.sim) {
        this.sim.powerDown();
        /* Nets/topology did not change; keep burn damage visible but clear
           drive so outputs go dark until the next run or wiring fix. */
        this.sim._levels = null;
        this.sim._states = null;
        this.canvas.update();
      }
    },

    updateRunUI(running) {
      this.els.runBtn.classList.toggle('running', running);
      this.els.runBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
      this.els.runLabel.textContent = T(running ? 'Stop' : 'Run');
      this.els.stage.setAttribute('aria-busy', running ? 'true' : 'false');
      this.els.statusDot.classList.toggle('running', running);
      this.els.statusDot.classList.toggle('error', false);
      if (this.els.serialDot) this.els.serialDot.style.background = running ? '#34d399' : '#64748b';
      if (!running) this.els.clockText.textContent = AC.formatClock(this.sim ? this.sim.time : 0);
    },

    handleError(err, compileTime) {
      this.running = false;
      this.runner = null;
      if (this.audio) this.audio.stop();
      this.updateRunUI(false);
      this.els.statusDot.classList.add('error');
      const line = err && err.line ? err.line : 0;
      const msg = (err && err.message ? err.message : String(err)) || T('Unknown error');
      this.editor.setErrorLine(line);
      const kind = compileTime ? 'Compile error' : 'Runtime error';
      const kindLabel = T(kind) + (line ? ' · ' + T('line {n}', { n: line }) : '');
      this.els.codeStatus.textContent = kindLabel;
      this.serialError = T(kind) + ': ' + msg;
      this.updateStatus(kind, line);
      this.toast(this.serialError, 'err');
      /* Pause on error (T5.2c): keep the last powered state on the canvas so the
         user can inspect what the failing sketch left behind. */
      if (!(this.settings && this.settings.pauseOnError) && this.canvas && this.sim) {
        this.sim.powerDown();
        this.canvas.update();
      }
      this.renderSerial();
    },

    handleDone() {
      if (!this.running) return;
      this.running = false;
      this.runner = null;
      if (this.audio) this.audio.stop();
      this.updateRunUI(false);
      this.updateStatus('Sketch finished');
      this.toast('Sketch finished.');
      if (this.sim) {
        this.sim.powerDown();
        this.sim._levels = null;
        this.sim._states = null;
      }
      this.canvas.update();
    },

    tick(ts) {
      if (this.lastTs == null) this.lastTs = ts;
      this._lastTickAt = ts;
      let dt = ts - this.lastTs;
      this.lastTs = ts;
      if (!(dt > 0)) dt = 16;
      dt = Math.min(dt, 80);

      if (this.running && this.runner) {
        const scale = this.speed;
        this.runner.tick(dt * scale, 6);
      }

      if (this.running) {
        this._clockTick = ts;
        this.canvas.update();
        this.updateMeterProps();
        this.refreshQuickEdit();
        this.refreshLiveReading();
        this.updateClock();
        this.syncSerial();
      } else if (ts - this._clockTick > 1000) {
        /* Idle: no redraw, just the clock text once a second. */
        this._clockTick = ts;
        this.updateClock();
      }

      /* Feed the 3D board its LEDs and pin levels (~20 fps). */
      if (this.board3dActive && this.board3d && !this.board3d.failed) {
        this._b3dTick = ((this._b3dTick || 0) + 1) % 3;
        if (this._b3dTick === 0) this.board3d.updateLive(this.board3DLiveState());
      }
    },

    /* ------------------------------------------------------------ panels */

    selectTab(name) {
      this.activeTab = name;
      document.querySelectorAll('.tab[data-tab]').forEach((tab) => {
        const active = tab.getAttribute('data-tab') === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      });
      ['code', 'serial', 'props'].forEach((id) => {
        const panel = document.getElementById('panel-' + id);
        if (panel) panel.classList.toggle('active', id === name);
      });
      if (name === 'props') this.renderProps();
      if (name === 'serial') {
        this.unread = 0;
        this.updateSerialBadge();
        this.serialScroll();
      }
      this.scheduleSave();
    },

    /* Arrow/Home/End navigation across the side-panel tabs (T4.4). The tablist
       follows the ARIA roving-tabindex pattern: moving focus also selects. */
    onTabKeyDown(e) {
      const tabs = Array.prototype.slice.call(document.querySelectorAll('.tab[data-tab]'));
      const current = tabs.indexOf(document.activeElement);
      const next = nextTabIndex(current, tabs.length, e.key);
      if (next < 0) return;
      e.preventDefault();
      const target = tabs[next];
      if (!target) return;
      this.selectTab(target.getAttribute('data-tab'));
      target.focus();
    },

    updateStatus(text, line) {
      this._statusKey = text;
      this._statusLine = line || 0;
      const label = T(text) + (line ? ' · ' + T('line {n}', { n: line }) : '');
      const name = this.project ? this.project.name || T('Untitled circuit') : '';
      this.els.statusText.textContent = text === 'Running' && this.project ? label + ' · ' + name : label;
    },

    updateClock() {
      if (!this.sim) return;
      this.els.clockText.textContent = AC.formatClock(this.sim.time);
    },

    updatePartsCount() {
      const n = this.project ? this.project.parts.length : 0;
      this.els.partsCount.textContent = n === 1 ? T('{n} part', { n: n }) : T('{n} parts', { n: n });
    },

    updateFileState() {
      const modified =
        this.project && this.baseCode != null && this.editor && this.editor.getValue() !== this.baseCode;
      this.els.fileName.classList.toggle('modified', !!modified);
    },

    codeStats(code) {
      const lines = code.split('\n').length;
      const chars = code.length;
      const lineText = lines === 1 ? T('{n} line', { n: lines }) : T('{n} lines', { n: lines });
      return lineText + ' · ' + T('{n} chars', { n: chars });
    },

    /* ------------------------------------------------------------ serial */

    onSerialChunk(text) {
      this.updateSerialBadge();
      if (this.board3dActive && this.board3d && !this.board3d.failed) this.board3d.pulse('tx');
    },

    syncSerial() {
      if (!this.sim) return;
      const out = this.sim.serialOut || '';
      if (out === this._lastOut && !this.serialError) return;
      if (out.length < this._lastOut.length) this._serialLen = 0;
      const grew = out.length > this._lastOut.length;
      const delta = grew ? out.slice(this._lastOut.length) : '';
      this._lastOut = out;
      if (grew && delta && this.activeTab !== 'serial') {
        this.unread += Math.max(1, (delta.match(/\n/g) || []).length);
        this.updateSerialBadge();
      }
      if (grew && delta) this.announceSerial(delta);
      if (grew && delta && this.plotter) this.ingestSerialToPlotter(delta);
      this.renderSerial();
    },

    /* Feed newly arrived serial text (line by line) into the plotter (T6.3). */
    ingestSerialToPlotter(delta) {
      if (!this.plotter || !this._serialView || this._serialView !== 'plotter') {
        /* Still parse while hidden so switching tabs shows recent history. */
        if (!this.plotter) return;
      }
      const lines = String(delta).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim()) this.plotter.ingest(lines[i]);
      }
    },

    renderSerial() {
      const pre = this.els.serialOut;
      const out = (this.sim && this.sim.serialOut) || '';
      const err = this.serialError ? '\n' + this.serialError : '';
      if (!out && !err) {
        if (!pre.querySelector('.serial-placeholder')) {
          pre.innerHTML =
            '<span class="serial-placeholder">' +
            AC.escapeHtml(
              T(
                'Serial monitor ready. Call Serial.begin(9600) and Serial.println() in your sketch, then press Run.'
              )
            ) +
            '</span>';
        }
        return;
      }
      pre.textContent = out + err;
      this.serialScroll();
    },

    serialScroll() {
      const pre = this.els.serialOut;
      if (!pre) return;
      if (!this.els.autoScroll || this.els.autoScroll.checked) pre.scrollTop = pre.scrollHeight;
    },

    syncSerialLive() {
      const live = this.els.serialLive;
      if (!live) return;
      const on = this.els.autoScroll && this.els.autoScroll.checked;
      live.setAttribute('aria-live', on ? 'polite' : 'off');
      if (!on) {
        live.textContent = '';
        this._pendingSerialAnnounce = '';
        if (this._serialAnnounceTimer) {
          clearTimeout(this._serialAnnounceTimer);
          this._serialAnnounceTimer = null;
        }
      }
    },

    announceSerial(delta) {
      if (!delta || !this.els.autoScroll || !this.els.autoScroll.checked) return;
      const live = this.els.serialLive;
      if (!live) return;
      const snippet = delta.replace(/\s+/g, ' ').trim();
      if (!snippet) return;
      this._pendingSerialAnnounce = ((this._pendingSerialAnnounce || '') + ' ' + snippet)
        .replace(/\s+/g, ' ')
        .trim();
      if (this._pendingSerialAnnounce.length > 240) {
        this._pendingSerialAnnounce = this._pendingSerialAnnounce.slice(-240);
      }
      const now = Date.now();
      const wait = Math.max(0, 1200 - (now - (this._serialAnnounceAt || 0)));
      if (this._serialAnnounceTimer) return;
      this._serialAnnounceTimer = setTimeout(() => {
        this._serialAnnounceTimer = null;
        this._serialAnnounceAt = Date.now();
        live.textContent = this._pendingSerialAnnounce;
        this._pendingSerialAnnounce = '';
      }, wait);
    },

    clearSerialDisplay() {
      this.serialError = '';
      this._lastOut = '';
      this._pendingSerialAnnounce = '';
      if (this._serialAnnounceTimer) {
        clearTimeout(this._serialAnnounceTimer);
        this._serialAnnounceTimer = null;
      }
      if (this.sim) this.sim.serialOut = '';
      if (this.els.serialOut) this.els.serialOut.innerHTML = '';
      if (this.els.serialLive) this.els.serialLive.textContent = '';
      this.renderSerial();
    },

    updateSerialBadge() {
      const badge = this.els.serialBadge;
      if (!badge) return;
      if (this.unread > 0) {
        badge.style.display = '';
        badge.textContent = this.unread > 99 ? '99+' : String(this.unread);
      } else {
        badge.style.display = 'none';
      }
    },

    /* ------------------------------------------------------------- props */

    /* The single write path for a part property, shared by the Properties tab
       and the quick-edit popover.

       It clamps to the property's own limits, applies the battery-type side
       effect (a cell type fixes the voltage too), redraws the part, re-solves the
       circuit and repaints. Because every edit funnels through here, both ways of
       editing always produce the same result and always refresh immediately. */
    setPartProp(part, key, value) {
      if (!part || !part.props) return false;
      const prop = (AC.partDef(part).props || []).find((p) => p.key === key);
      if (!prop) return false;

      let next = value;
      if (prop.type === 'number' || prop.type === 'range') {
        next = Number(value);
        if (!isFinite(next)) next = prop.min != null ? Number(prop.min) : 0;
        const lo = prop.min != null ? Number(prop.min) : -Infinity;
        const hi = prop.max != null ? Number(prop.max) : Infinity;
        next = AC.clamp(next, lo, hi);
      }
      const prev = part.props[key];
      part.props[key] = next;
      const changed = JSON.stringify(prev) !== JSON.stringify(next);

      /* Picking a cell type also sets the nominal voltage: a CR2032 and two AA
         cells are both "3 V" but differ thirtyfold in internal resistance, so
         one click should give a source that behaves like the cell in your hand. */
      if (key === 'cellType' && part.type === 'battery-9v') {
        const type = AC.BATTERY_TYPES.find((t) => t.key === next);
        if (type && type.emf != null) part.props.voltage = type.emf;
      }

      this.canvas.refreshPart(part);
      if (changed) this.reloadSimOnEdit();
      this.canvas.update();
      this.markDirty();
      return true;
    },

    /* Quick edit: a small popover over the part that was double-clicked.

       The Properties tab is complete but demands three steps for a one-number
       change -- select the part, find the tab, find the field. The three
       settings that actually get adjusted while experimenting are a resistor's
       value, an LED's colour and a battery's type, so those are offered as
       preset chips here. Every change is applied immediately and the circuit
       re-solves, so the effect is visible without any confirm step. */
    openQuickEdit(part, at) {
      const el = this.els.quickEdit;
      if (!el || !part) return;
      const def = AC.partDef(part);
      if (!def || !def.props || !def.props.length) return;

      const groups = [];

      /* Numeric properties (resistance, capacitance, voltage) get the usual
         round values plus a free-entry field, because a breadboard resistor is
         nearly always one of a handful of E-series values. */
      const NUMERIC_PRESETS = {
        value: [100, 220, 470, 1000, 4700, 10000],
        voltage: [1.5, 3, 5, 9, 12],
      };
      def.props.forEach((prop) => {
        if (prop.type !== 'number' && prop.type !== 'range') return;
        const current = part.props[prop.key];
        /* A capacitor's `value` is microfarads, where 100-220-470 is still the
           natural series; a battery's `voltage` is volts. Reuse one table per
           kind of quantity. */
        const presets = NUMERIC_PRESETS[prop.key] || [];
        const chips = presets.map(
          (v) =>
            '<button type="button" class="quickedit-chip' +
            (Number(current) === v ? ' is-active' : '') +
            '" data-qe-set="' +
            prop.key +
            '" data-qe-value="' +
            v +
            '">' +
            AC.escapeHtml(AC.fmtNum(v)) +
            (prop.unit ? ' ' + AC.escapeHtml(prop.unit) : '') +
            '</button>'
        );
        const lo = prop.min != null ? ' min="' + prop.min + '"' : '';
        const hi = prop.max != null ? ' max="' + prop.max + '"' : '';
        /* A standard value list (resistance, capacitance) adds a dropdown of
           the usual parts-catalogue values, the way Tinkercad's inspector does.
           "Custom..." keeps whatever the user typed in the number field below,
           so an unusual value is never silently rounded to a stock one. */
        let selectHtml = '';
        const standard = prop.standard && AC.STANDARD_VALUES ? AC.STANDARD_VALUES[prop.standard] : null;
        if (standard && standard.length) {
          const known = standard.some((v) => Number(v) === Number(current));
          const opts = standard.map(
            (v) =>
              '<option value="' +
              v +
              '"' +
              (Number(v) === Number(current) ? ' selected' : '') +
              '>' +
              AC.escapeHtml(AC.fmtValue(v, prop.unit)) +
              '</option>'
          );
          opts.push('<option value="custom"' + (known ? '' : ' selected') + '>Custom…</option>');
          selectHtml =
            '<div class="quickedit-row"><span class="quickedit-field">' +
            '<select data-qe-select="' +
            prop.key +
            '">' +
            opts.join('') +
            '</select></span></div>';
        }
        groups.push(
          '<div class="quickedit-row">' +
            '<span class="quickedit-label">' +
            AC.escapeHtml(prop.label || prop.key) +
            '</span>' +
            (selectHtml ? '' : chips.join('')) +
            '</div>' +
            selectHtml +
            '<div class="quickedit-row"><span class="quickedit-field">' +
            '<input type="number"' +
            lo +
            hi +
            ' step="any" value="' +
            AC.escapeHtml(String(current == null ? '' : current)) +
            '" data-qe-input="' +
            prop.key +
            '">' +
            '<span class="quickedit-unit">' +
            AC.escapeHtml(prop.unit || '') +
            '</span></span></div>'
        );
      });

      /* LED colour swatches. */
      const colorProp = def.props.find((p) => p.type === 'led-color');
      if (colorProp) {
        const cur = String(part.props.color || 'red');
        const swatches = (AC.LED_COLOR_ORDER || []).map((key) => {
          const spec = AC.ledSpec(key);
          return (
            '<button type="button" class="quickedit-swatch' +
            (cur === key ? ' is-active' : '') +
            '" data-qe-color="' +
            key +
            '" title="' +
            AC.escapeHtml(spec.label) +
            '" style="background:' +
            AC.escapeHtml(spec.hex || spec.fill || '#f00') +
            '"></button>'
          );
        });
        groups.push(
          '<div class="quickedit-row"><span class="quickedit-label">Colour</span>' +
            swatches.join('') +
            '</div>'
        );
      }

      /* Battery cell type: picking one sets both voltage and internal
         resistance, which is the whole point of choosing a cell. */
      const typeProp = def.props.find((p) => p.key === 'cellType');
      if (typeProp && Array.isArray(AC.BATTERY_TYPES)) {
        const cur = String(part.props.cellType || 'custom');
        const chips = AC.BATTERY_TYPES.map(
          (t) =>
            '<button type="button" class="quickedit-chip' +
            (cur === t.key ? ' is-active' : '') +
            '" data-qe-cell="' +
            AC.escapeHtml(t.key) +
            '" title="' +
            AC.escapeHtml(t.label || t.key) +
            '">' +
            AC.escapeHtml(t.short || t.label || t.key) +
            '</button>'
        );
        groups.push(
          '<div class="quickedit-row"><span class="quickedit-label">Battery type</span>' +
            chips.join('') +
            '</div>'
        );
      }

      /* A part with nothing quick to offer (the board, the breadboard) still gets
         a useful response: send the user to the full Properties tab rather than
         leaving a double-click doing apparently nothing. */
      if (!groups.length) {
        if (!this.sideHidden) this.setSideHidden(false);
        this.selectTab('props');
        this.renderProps();
        return;
      }

      el.innerHTML =
        '<div class="quickedit-head">' +
        '<span class="quickedit-title">' +
        AC.escapeHtml(def.name || part.type) +
        '</span>' +
        '<button type="button" class="quickedit-close" data-qe-close="1" aria-label="Close">&times;</button>' +
        '</div>' +
        groups.join('') +
        '<div class="quickedit-foot">' +
        '<button type="button" class="quickedit-more" data-qe-more="1">All properties…</button>' +
        '<span class="quickedit-live" data-qe-live="1"></span>' +
        '</div>';
      applyI18n(el);
      el.hidden = false;
      /* Role and label are attached only while it is on screen: a dialog role on
         a permanently-hidden empty element makes it visible to the accessibility
         tree (and to screenshot tests) for no benefit. */
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', def.name || part.type);
      el.dataset.part = part.id;

      /* Place it beside the click, kept fully on screen. */
      this.placeQuickEdit(el, at);

      this.refreshQuickEditLive(part);
      el.focus();
    },

    /* Place the popover beside the click, kept fully on screen. Shared by the
       part and wire panels so they always behave the same way. */
    placeQuickEdit(el, at) {
      const pad = 8;
      const rect = el.getBoundingClientRect();
      let x = (at && at.clientX ? at.clientX : window.innerWidth / 2) + 12;
      let y = (at && at.clientY ? at.clientY : window.innerHeight / 2) + 12;
      if (x + rect.width > window.innerWidth - pad) x = window.innerWidth - rect.width - pad;
      if (y + rect.height > window.innerHeight - pad) y = window.innerHeight - rect.height - pad;
      el.style.left = Math.max(pad, x) + 'px';
      el.style.top = Math.max(pad, y) + 'px';
    },

    /* Compact settings for a WIRE: colour and thickness, the two things that get
       adjusted to keep a busy board readable. Every control applies immediately,
       the same as the part panel, so the wire can be judged in place.

       The colour chips mirror the Properties panel's named swatches. That panel
       grew labelled chips because unlabelled dots made choosing a colour trial
       and error, and repeating that mistake here would just reintroduce it. */
    openWireQuickEdit(wire, at) {
      const el = this.els.quickEdit;
      if (!el || !wire) return;

      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const net = nets.netOf(wire.a.part, wire.a.pin);
      const autoColor = AC.wireColorFor(net);
      const current = wire.color || '';
      const presets = AC.WIRE_COLOR_PRESETS || [];

      const chip = (value, label, swatch, isActive) =>
        '<button type="button" class="quickedit-chip' +
        (isActive ? ' is-active' : '') +
        '" data-qe-wire-color="' +
        AC.escapeAttr(value) +
        '" title="' +
        AC.escapeAttr(label) +
        '">' +
        (swatch
          ? '<span class="quickedit-wire-dot" style="background:' + AC.escapeAttr(swatch) + '"></span>'
          : '') +
        AC.escapeHtml(label) +
        '</button>';

      const colorChips = [chip('', 'Auto', autoColor || null, !current)]
        .concat(
          presets.map((p) =>
            chip(
              p.color || p.value,
              p.name || p.label || 'Colour',
              p.color || p.value,
              current && (p.color || p.value) === current
            )
          )
        )
        .join('');

      const width = AC.wireWidth(wire);
      const widthPct = Math.round(
        ((width - AC.WIRE_THICKNESS_MIN) / (AC.WIRE_THICKNESS_MAX - AC.WIRE_THICKNESS_MIN)) * 100
      );

      el.innerHTML =
        '<div class="quickedit-head">' +
        '<span class="quickedit-title">Wire</span>' +
        '<button type="button" class="quickedit-close" data-qe-close="1" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="quickedit-row"><span class="quickedit-label">Colour</span></div>' +
        '<div class="quickedit-row quickedit-wire-colors">' +
        colorChips +
        '</div>' +
        '<div class="quickedit-row"><span class="quickedit-label">Thickness</span></div>' +
        '<div class="quickedit-field">' +
        '<input type="range" data-qe-wire-width min="' +
        AC.WIRE_THICKNESS_MIN +
        '" max="' +
        AC.WIRE_THICKNESS_MAX +
        '" step="0.1" value="' +
        width +
        '" aria-label="Wire thickness">' +
        '<span class="quickedit-unit" data-qe-wire-width-label>' +
        AC.escapeHtml(this.wireThicknessLabel(wire)) +
        '</span>' +
        '</div>' +
        '<div class="quickedit-foot">' +
        '<button type="button" class="quickedit-more" data-qe-more="1">All properties…</button>' +
        '<button type="button" class="quickedit-more" data-qe-wire-delete="1">Delete wire</button>' +
        '</div>';

      applyI18n(el);
      el.hidden = false;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Wire');
      el.dataset.part = '';
      el.dataset.wire = wire.id;
      this.placeQuickEdit(el, at);
      el.focus();
    },

    /* Keep the popover's live readout current while the simulation runs, and
       close it if the part it belongs to has been deleted. */
    refreshQuickEdit() {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      /* A wire popover has no live readout to update, so it is left alone. It
         still has to be closed if its wire was deleted. */
      if (el.dataset.wire) {
        if (!this.project.wires.some((w) => w.id === el.dataset.wire)) this.closeQuickEdit();
        return;
      }
      const part = this.project.parts.find((p) => p.id === el.dataset.part);
      if (!part) {
        this.closeQuickEdit();
        return;
      }
      this.refreshQuickEditLive(part);
    },

    /* Show the part's own reading inside the popover, so the effect of a change
       can be judged without looking anywhere else. */
    /* Keep the standard-value dropdown honest while the user types: a value
       from the list selects its own entry, anything else selects "Custom…" so
       the field and the dropdown never contradict each other. */
    syncQuickEditSelect(part, key, value) {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      const sel = el.querySelector('[data-qe-select="' + key + '"]');
      if (!sel) return;
      const match = Array.from(sel.options).find(
        (o) => o.value !== 'custom' && Number(o.value) === Number(value)
      );
      sel.value = match ? match.value : 'custom';
    },

    refreshQuickEditLive(part) {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      const slot = el.querySelector('[data-qe-live]');
      if (!slot || !this.sim || !part) return;
      let text = '';
      try {
        const st = this.sim.states()[part.id] || {};
        if (st.meter) {
          text = st.meter.display + (st.meter.unit ? ' ' + st.meter.unit : '');
        } else if (typeof st.current === 'number' && part.type !== 'battery-9v') {
          const a = Math.abs(st.current);
          text =
            a >= 1
              ? a.toFixed(2) + ' A'
              : a >= 1e-3
                ? (a * 1000).toFixed(1) + ' mA'
                : (a * 1e6).toFixed(0) + ' µA';
        } else if (typeof st.volts === 'number' && part.type === 'capacitor') {
          text = st.volts.toFixed(2) + ' V';
        } else if (typeof st.current === 'number') {
          text = Math.abs(st.current).toFixed(2) + ' A';
        }
      } catch (e) {
        text = '';
      }
      slot.textContent = text;
    },

    closeQuickEdit() {
      const el = this.els.quickEdit;
      if (el) {
        el.hidden = true;
        el.innerHTML = '';
        el.dataset.part = '';
        el.dataset.wire = '';
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
      }
    },

    /* One click on a chip writes the property and re-solves. This deliberately
       reuses `setPropValue` so the quick popover and the Properties tab can
       never drift apart in behaviour. */
    onQuickEditClick(e) {
      const el = this.els.quickEdit;
      if (!el) return;
      const t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      if (t.getAttribute('data-qe-close') === '1') {
        this.closeQuickEdit();
        return;
      }
      if (t.getAttribute('data-qe-more') === '1') {
        this.closeQuickEdit();
        this.selectTab('props');
        if (!this.sideHidden) this.setSideHidden(false);
        this.renderProps();
        return;
      }

      /* Wire controls live on their own path: the panel is addressed by
         `dataset.wire`, not by a part id. */
      if (el.dataset.wire) {
        const wire = this.project.wires.find((w) => w.id === el.dataset.wire);
        if (!wire) {
          this.closeQuickEdit();
          return;
        }
        if (t.getAttribute('data-qe-wire-delete') === '1') {
          this.project.wires = this.project.wires.filter((w) => w.id !== wire.id);
          this.closeQuickEdit();
          this.canvas.select(null);
          this.canvas.renderWires();
          this.markDirty();
          this.commit();
          this.toast('Wire deleted.');
          return;
        }
        const setColor = t.getAttribute('data-qe-wire-color');
        if (setColor !== null) {
          /* An empty value means Auto: clear the override and let the colour
             follow the net again. */
          wire.color = setColor ? setColor.toLowerCase() : '';
          this.canvas.renderWires();
          this.markDirty();
          this.commit();
          this.openWireQuickEdit(wire, {
            clientX: t.getBoundingClientRect().left,
            clientY: t.getBoundingClientRect().top,
          });
        }
        return;
      }

      const part = this.project.parts.find((p) => p.id === el.dataset.part);
      if (!part) return;

      const color = t.getAttribute('data-qe-color');
      if (color) {
        this.setPartProp(part, 'color', color);
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
        return;
      }
      const cell = t.getAttribute('data-qe-cell');
      if (cell) {
        this.setPartProp(part, 'cellType', cell);
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
        return;
      }
      const key = t.getAttribute('data-qe-set');
      if (key) {
        this.setPartProp(part, key, Number(t.getAttribute('data-qe-value')));
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
      }
    },

    renderProps() {
      const body = this.els.propsBody;
      if (!body) return;
      const info = this.canvas ? this.canvas.selectionInfo() : null;
      if (!info) {
        body.innerHTML = `
          <div class="overview-block">
            <h4>${AC.icon('bolt')} Quick start</h4>
            <p>Drag parts from the library onto the canvas. Drag from one pin to another to draw a wire,
            or click one pin and then another, then press <b>Run</b> to execute the sketch.</p>
          </div>
          <div class="overview-block">
            <h4>${AC.icon('board')} Breadboard</h4>
            <p>Columns connect five holes vertically. The + and − rails run horizontally and are
            continuous power buses, so one jumper powers a whole rail.</p>
          </div>
          <div class="overview-block">
            <h4>${AC.icon('sliders')} Make it interactive</h4>
            <p>Select a pushbutton and press its cap, or select a sensor and move its slider to change
            the readings while the sketch runs.</p>
          </div>
          <div class="props-empty">
            ${AC.icon('sliders')}
            <h4>Nothing selected</h4>
            <p>Select a part or a wire to see its properties, pins and actions here. Tip: press <b>R</b> to rotate, <b>H</b> to flip horizontal, <b>Shift+H</b> to flip vertical.</p>
          </div>`;
        applyI18n(body);
        return;
      }
      if (info.kind === 'wire') {
        this.renderWireProps(body, info.wire);
        return;
      }
      this.renderPartProps(body, info.part);
    },

    /* Wire colour chooser.

       This used to be a row of twelve 23 px dots with no labels. Choosing a
       colour meant hovering dot after dot, reading tooltips, clicking, looking
       at the wire, and repeating until you happened to land on the one you
       wanted -- exactly the trial-and-error that made the panel tiring. The
       swatches are now larger and named, so the colour you are picking is
       readable before you commit, and the custom-colour entry is a real visible
       control with a hex field rather than an invisible overlay on a dot. */
    wireThicknessLabel(wire) {
      const w = AC.wireWidth(wire);
      /* A plain multiplier means nothing on its own, so it is described the way
         a person would: how thick the line looks next to the default. */
      if (Math.abs(w - 1) < 0.05) return 'Normal';
      if (w < 0.75) return 'Thin';
      if (w < 1) return 'Slightly thin';
      if (w < 1.6) return 'Slightly thick';
      return 'Thick';
    },

    wireColorPickerHtml(wire, current) {
      const presets = AC.WIRE_COLOR_PRESETS || [];
      const used = wire.color || '';
      const swatches = presets
        .map((preset) => {
          const on = used === preset.color;
          return (
            '<button type="button" class="wc-swatch' +
            (on ? ' active' : '') +
            '" data-action="wire-color" data-color="' +
            preset.color +
            '" style="--dot:' +
            preset.color +
            '" title="' +
            preset.label +
            '" aria-pressed="' +
            (on ? 'true' : 'false') +
            '">' +
            '<span class="wc-chip"></span>' +
            '<span class="wc-name">' +
            preset.label +
            '</span>' +
            '</button>'
          );
        })
        .join('');
      return (
        '<div class="wc-colors">' +
        '<button type="button" class="wc-swatch auto' +
        (used ? '' : ' active') +
        '" data-action="wire-color" data-color="" aria-pressed="' +
        (used ? 'false' : 'true') +
        '">' +
        '<span class="wc-chip auto-chip"></span>' +
        '<span class="wc-name">Auto</span>' +
        '</button>' +
        swatches +
        '</div>' +
        /* Always-visible custom picker. The old one hid the native input behind
           the dot, so the only way to reach it was to guess that the last dot
           was different. Here the colour well shows the current colour and the
           hex box can be typed into directly. */
        '<div class="wire-custom">' +
        '<label class="wire-custom-well" style="--dot:' +
        current +
        '">' +
        '<input type="color" data-wire-key="color" value="' +
        current +
        '" aria-label="Pick any wire colour">' +
        '</label>' +
        '<input class="wire-hex" type="text" spellcheck="false" data-wire-key="color-hex" value="' +
        current +
        '" aria-label="Wire colour hex value" maxlength="7">' +
        '<span class="wire-custom-label">Custom</span>' +
        '</div>'
      );
    },

    renderWireProps(body, wire) {
      if (!wire) {
        this.renderProps();
        return;
      }
      const partA = this.project.parts.find((p) => p.id === wire.a.part);
      const partB = this.project.parts.find((p) => p.id === wire.b.part);
      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const net = nets.netOf(wire.a.part, wire.a.pin);
      const autoColor = AC.wireColorFor(net);
      const color = wire.color || autoColor;
      const nameOf = (part, pinId) => {
        if (!part) return pinId;
        const def = AC.partDef(part);
        const pin = AC.pinDef(part, pinId);
        return def.name + (pin && pin.label ? ' · ' + pin.label : '');
      };
      body.innerHTML = `
        <div class="prop-head">
          <div class="part-ico">${AC.icon('wire')}</div>
          <div class="prop-title">
            <h3>Wire</h3>
            <p>${AC.escapeHtml(net && net.label ? net.label : 'Signal connection')}</p>
          </div>
          <button class="prop-close" data-action="deselect" aria-label="Deselect">${AC.icon('close')}</button>
        </div>
        <div class="prop-group">
          <div class="prop-label">Connection</div>
          <div class="pin-list">
            <div class="pin-row"><span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(nameOf(partA, wire.a.pin))}</b></div>
            <div class="pin-row"><span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(nameOf(partB, wire.b.pin))}</b></div>
          </div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Colour</div>
          ${this.wireColorPickerHtml(wire, color)}
          <div class="prop-note">Automatic picks red for 5 V, black for GND and a distinct colour for signals.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Thickness
            <span class="value" data-value-for="thickness"
              >${this.wireThicknessLabel(wire)}</span></div>
          <input type="range" data-wire-key="thickness"
            min="${AC.WIRE_THICKNESS_MIN}" max="${AC.WIRE_THICKNESS_MAX}" step="0.1"
            value="${AC.wireWidth(wire)}">
          <div class="prop-note">Thicker wires show up against a busy board; thinner ones
          keep a dense layout readable.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Shape</div>
          <div class="prop-actions">
            <button class="btn ${AC.wireStyle(wire) === 'straight' ? '' : 'soft'}" data-action="wire-style" data-style="straight">Direct lines</button>
            <button class="btn ${AC.wireStyle(wire) === 'elbow' ? '' : 'soft'}" data-action="wire-style" data-style="elbow">Right angles</button>
          </div>
          <div class="prop-note">${
            AC.wireStyle(wire) === 'straight'
              ? 'Direct lines: the wire runs straight between the pins and the points you clicked, so a leg can be diagonal.'
              : 'Right angles: one 90° bend per pair of points, with a minimum gap between turns.'
          }</div>
          ${
            AC.wireStyle(wire) === 'elbow'
              ? `<div class="prop-actions"><button class="btn wide soft" data-action="rotate">${AC.icon('rotate')} Rotate bend 90°</button></div>`
              : ''
          }
        </div>
        <div class="prop-actions">
          <button class="btn wide danger" data-action="delete-wire">${AC.icon('trash')} Delete wire</button>
        </div>`;
      applyI18n(body);
    },

    renderPartProps(body, part) {
      if (!part) {
        this.renderProps();
        return;
      }
      const def = AC.partDef(part);
      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const connectedPins = def.pins.filter((pin) => {
        const net = nets.netOf(part.id, pin.id);
        return net && net.terminals.length > 1;
      });
      const pins = def.pins.length > 24 ? connectedPins : def.pins;

      let propHtml = '';
      (def.props || []).forEach((prop) => {
        const value =
          part.props && part.props[prop.key] != null ? part.props[prop.key] : def.defaults[prop.key];
        if (prop.type === 'range') {
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}
                <span class="value" data-value-for="${prop.key}">${AC.escapeHtml(String(value))}${prop.unit ? ' ' + prop.unit : ''}</span>
              </div>
              <input type="range" data-key="${prop.key}" min="${prop.min == null ? 0 : prop.min}"
                max="${prop.max == null ? 100 : prop.max}" step="${prop.step || 1}" value="${value}">
            </div>`;
        } else if (prop.type === 'select') {
          const options = (prop.options || [])
            .map(
              (o) =>
                `<option value="${AC.escapeAttr(o[0])}"${String(o[0]) === String(value) ? ' selected' : ''}>` +
                AC.escapeHtml(o[1]) +
                '</option>'
            )
            .join('');
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}</div>
              <div class="prop-row"><select data-key="${prop.key}">${options}</select></div>
            </div>`;
        } else if (prop.type === 'led-color') {
          propHtml += this.ledColorPropsHtml(part, prop, value);
        } else {
          const presets =
            prop.presets && prop.presets.length
              ? '<div class="prop-presets">' +
                prop.presets
                  .map(
                    (v) =>
                      '<button type="button" class="prop-preset' +
                      (String(v) === String(value) ? ' active' : '') +
                      '" data-action="prop-preset" data-key="' +
                      prop.key +
                      '" data-value="' +
                      AC.escapeAttr(v) +
                      '">' +
                      AC.escapeHtml(String(v)) +
                      AC.escapeHtml(prop.unit || '') +
                      '</button>'
                  )
                  .join('') +
                '</div>'
              : '';
          /* A standard value list adds the same parts-catalogue dropdown the
             compact inspector shows, so the two editors offer identical
             choices rather than drifting apart. */
          let standardSelect = '';
          const stdList = prop.standard && AC.STANDARD_VALUES ? AC.STANDARD_VALUES[prop.standard] : null;
          if (stdList && stdList.length) {
            const known = stdList.some((v) => Number(v) === Number(value));
            const opts = stdList.map(
              (v) =>
                '<option value="' +
                v +
                '"' +
                (Number(v) === Number(value) ? ' selected' : '') +
                '>' +
                AC.escapeHtml(AC.fmtValue(v, prop.unit)) +
                '</option>'
            );
            opts.push('<option value="custom"' + (known ? '' : ' selected') + '>Custom…</option>');
            standardSelect =
              '<div class="prop-row"><select data-standard="' +
              prop.key +
              '">' +
              opts.join('') +
              '</select></div>';
          }
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}</div>
              ${standardSelect}
              <div class="prop-row">
                <input type="number" data-key="${prop.key}" value="${value}"
                  min="${prop.min == null ? '' : prop.min}" max="${prop.max == null ? '' : prop.max}"
                  step="${prop.step || 1}">
                <span class="prop-unit">${AC.escapeHtml(prop.unit || '')}</span>
              </div>
              ${presets}
            </div>`;
        }
      });

      /* Live read-only readouts a part computes from its own settings.

         The battery uses this to show its INTERNAL RESISTANCE, because that is
         the number that decides whether a source can burn an LED or collapse
         into a short, and it is otherwise invisible: it lives only inside
         AC.batteryResistance(). Four different 3 V sources differ by more than
         an order of magnitude here, so the value has to be on screen. */
      if (typeof def.readout === 'function') {
        let rows = [];
        try {
          rows = def.readout(part) || [];
        } catch (e) {
          rows = [];
        }
        if (rows.length) {
          propHtml += `
            <div class="prop-group">
              ${rows
                .map(
                  (r) =>
                    `<div class="prop-note"><b>${AC.escapeHtml(r.label)}:</b> ${AC.escapeHtml(
                      String(r.value)
                    )}</div>`
                )
                .join('')}
            </div>`;
        }
      }

      let pinsHtml = '';
      if (pins.length) {
        pinsHtml = pins
          .map((pin) => {
            const net = nets.netOf(part.id, pin.id);
            const color = net && net.terminals.length > 1 ? AC.wireColorFor(net) : '#cbd5e1';
            let label = 'not connected';
            if (net && net.terminals.length > 1) {
              if (net.kind === 'power') label = '5V rail';
              else if (net.kind === 'ground') label = 'GND rail';
              else label = net.terminals.length + ' pins';
            }
            return `<div class="pin-row${net && net.terminals.length > 1 ? ' connected' : ''}">
              <span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(pin.label || pin.id)}</b>
              <span>${AC.escapeHtml(label)}</span>
            </div>`;
          })
          .join('');
        if (def.pins.length > 24) {
          pinsHtml += `<div class="prop-note" style="margin-top:6px">Showing ${pins.length} connected pin${
            pins.length === 1 ? '' : 's'
          }.</div>`;
        }
      } else {
        pinsHtml =
          '<div class="prop-note">No pins connected yet. Drag from a pin, or click it, to start a wire.</div>';
      }

      const isBoard = part.type === 'breadboard' || part.type === 'arduino-uno';
      const orient = !isBoard
        ? `
          <div class="prop-group">
            <div class="prop-label">Orientation</div>
            <div class="prop-actions">
              <button class="btn" data-action="rotate">${AC.icon('rotate')} Rotate 90°</button>
              <button class="btn" data-action="flip-x">${AC.icon('flip')} Flip H</button>
              <button class="btn" data-action="flip-y">${AC.icon('flip')} Flip V</button>
              <button class="btn" data-action="reset-orientation">Reset</button>
            </div>
            <div class="prop-note">Rotation: ${part.rot || 0}° · Flip: ${part.flipX ? 'X' : '-'}${part.flipY ? ' Y' : ''} · Keys: R, H, Shift+H.</div>
          </div>`
        : '';
      const actions = `
        <div class="prop-actions">
          ${isBoard ? '' : `<button class="btn" data-action="duplicate">${AC.icon('copy')} Duplicate</button>`}
          <button class="btn ${isBoard ? 'wide ' : ''}danger" data-action="delete">${AC.icon('trash')} Delete part</button>
        </div>`;

      let extra = '';
      if (part.type === 'button') {
        extra = `
          <div class="prop-group">
            <div class="prop-label">Momentary press</div>
            <div class="prop-actions">
              <button class="btn wide soft" data-action="press-hold">Hold to press</button>
              <button class="btn wide" data-action="toggle-press">${
                part.props && part.props.pressed ? 'Release (toggle)' : 'Hold (toggle)'
              }</button>
            </div>
          </div>`;
      } else if (part.type === 'multimeter') {
        extra = this.meterPropsHtml(part);
      }

      const category = (AC.CATEGORIES.find((c) => c.id === def.category) || {}).label || def.category;
      const categoryLabel = T(category);
      const pinCount =
        def.pins.length === 1 ? T('{n} pin', { n: def.pins.length }) : T('{n} pins', { n: def.pins.length });
      body.innerHTML = `
        <div class="prop-head">
          <div class="part-ico">${AC.icon(def.icon || 'chip')}</div>
          <div class="prop-title">
            <h3>${AC.escapeHtml(T(def.name))}</h3>
            <p>${AC.escapeHtml(categoryLabel)} - ${AC.escapeHtml(pinCount)}
              ${part.rot || part.flipX || part.flipY ? ` · R ${part.rot || 0}°${part.flipX ? ' · flip X' : ''}${part.flipY ? ' · flip Y' : ''}` : ''}</p>
          </div>
          <button class="prop-close" data-action="deselect" aria-label="Deselect">${AC.icon('close')}</button>
        </div>
        ${propHtml}
        ${this.liveReadingHtml(part)}
        ${extra}
        <div class="prop-group">
          <div class="prop-label">Pins</div>
          <div class="pin-list">${pinsHtml}</div>
        </div>
        ${actions}
        <div class="prop-note"><b>Tip:</b> drag from a pin to another, or click a pin then a second pin,
        to connect them. Click a wire to select it.</div>`;
      applyI18n(body);
    },

    meterPropsHtml(part) {
      const mode = (part.props && part.props.mode) || 'voltage';
      const label = mode === 'current' ? 'DC AMPS' : mode === 'resistance' ? 'OHMS' : 'DC VOLTS';
      return `
        <div class="prop-group meter-readout">
          <div class="prop-label">Display
            <span class="value" data-role="prop-meter-mode">${label}</span>
          </div>
          <div class="meter-lcd">
            <b data-role="prop-meter-value">---</b>
            <span data-role="prop-meter-unit"></span>
          </div>
          <div class="prop-note" data-role="prop-meter-note">Connect the black lead to COM and the red lead to VΩA.</div>
        </div>`;
    },

    /* A small "live" block in the properties panel that shows what the selected
       part is actually doing right now (current, brightness, voltage, board
       budgets). Reads the simulator's latest state so it updates as the sketch
       runs. Hidden for parts that have nothing to report. */
    liveReadingHtml(part) {
      if (!part) return '';
      const states = this.canvas && this.canvas.lastStates;
      const st = states && states[part.id];
      if (!st) return '';
      const rows = [];
      const add = (label, value, cls) => {
        rows.push(
          '<div class="live-row' +
            (cls ? ' ' + cls : '') +
            '"><span>' +
            label +
            '</span><b>' +
            value +
            '</b></div>'
        );
      };

      if (st.current != null && !st.burned) {
        const mA = st.current * 1000;
        const txt = mA >= 1000 ? (mA / 1000).toFixed(2) + ' A' : mA.toFixed(mA < 10 ? 1 : 0) + ' mA';
        add('Current', txt);
      }
      if (st.led != null && !st.burned) {
        add('Brightness', Math.round(st.led * 100) + '%');
      }
      if (st.burned) {
        rows.push('<div class="live-row live-bad"><span>State</span><b>Burned out</b></div>');
      }
      if (st.voltage != null) add('Voltage', st.voltage.toFixed(2) + ' V');
      if (st.meter && st.meter.display != null) {
        add('Reading', AC.escapeHtml(String(st.meter.display)) + ' ' + AC.escapeHtml(st.meter.unit || ''));
      }
      /* Board: show the two current budgets so the panel is useful when the Uno
         itself is selected. */
      if (part.type === 'arduino-uno' && st.warning) {
        rows.push(
          '<div class="live-row live-bad"><span>Board</span><b>' + AC.escapeHtml(st.warning) + '</b></div>'
        );
      }
      if (!rows.length) return '';
      return (
        '<div class="prop-group live-group"><div class="prop-label">Live</div>' + rows.join('') + '</div>'
      );
    },

    /* Update only the "Live" block so the running sketch's readings stay fresh
       without re-rendering the whole panel (which would steal input focus). */
    refreshLiveReading() {
      const body = this.els.propsBody;
      if (!body) return;
      const part = this.canvas && this.canvas.selectedPart();
      if (!part) return;
      const group = body.querySelector('.live-group');
      const html = this.liveReadingHtml(part);
      if (!html) {
        if (group) group.remove();
        return;
      }
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const fresh = tmp.firstElementChild;
      if (!fresh) return;
      if (group) {
        group.innerHTML = fresh.innerHTML;
        applyI18n(group);
      } else {
        /* The part was selected before its first state existed; insert the block
           right after the header so the panel fills in once the sketch runs. */
        const head = body.querySelector('.prop-head');
        if (head && head.nextSibling) body.insertBefore(fresh, head.nextSibling);
        else body.appendChild(fresh);
      }
    },

    updateMeterProps() {
      const body = this.els.propsBody;
      if (!body) return;
      const valueEl = body.querySelector('[data-role="prop-meter-value"]');
      if (!valueEl) return;
      const part = this.canvas && this.canvas.selectedPart();
      const states = this.canvas && this.canvas.lastStates;
      const meter = part && states && states[part.id] && states[part.id].meter;
      if (!meter) return;
      valueEl.textContent = meter.display;
      valueEl.classList.toggle('overload', !!meter.overload);
      const unitEl = body.querySelector('[data-role="prop-meter-unit"]');
      if (unitEl) unitEl.textContent = meter.unit || '';
      const modeEl = body.querySelector('[data-role="prop-meter-mode"]');
      if (modeEl) {
        modeEl.textContent =
          meter.mode === 'current' ? 'DC AMPS' : meter.mode === 'resistance' ? 'OHMS' : 'DC VOLTS';
      }
      const noteEl = body.querySelector('[data-role="prop-meter-note"]');
      if (noteEl) {
        noteEl.textContent =
          meter.warning ||
          (meter.mode === 'current'
            ? 'The meter must be wired in series with the load.'
            : meter.mode === 'resistance'
              ? 'Remove power, then measure across the component.'
              : 'The meter is wired in parallel with the points being measured.');
        noteEl.classList.toggle('warn', !!meter.warning);
      }
    },

    ledColorPropsHtml(part, prop, value) {
      const spec = AC.ledSpec(value);
      const labels = AC.ledSpecLabels(spec);
      const hex = spec.hex || '#ff2d2d';
      const currentKey = String(value || 'red').toLowerCase();
      const swatches = (AC.LED_COLOR_ORDER || Object.keys(AC.LED_COLORS || {}))
        .map((key) => {
          const c = AC.LED_COLORS[key];
          if (!c) return '';
          const active = currentKey === key ? ' active' : '';
          return (
            '<button type="button" class="color-dot led-swatch' +
            active +
            '" style="--dot:' +
            (c.hex || c.tint) +
            '" data-action="led-color" data-color="' +
            key +
            '" title="' +
            AC.escapeHtml(c.label) +
            '" aria-label="' +
            AC.escapeHtml(c.label) +
            '"></button>'
          );
        })
        .join('');
      return `
        <div class="prop-group">
          <div class="prop-label">${AC.escapeHtml(prop.label)}
            <span class="value">${AC.escapeHtml(spec.label)}</span>
          </div>
          <div class="wire-colors led-colors">
            ${swatches}
            <label class="color-dot custom${spec.custom ? ' active' : ''}" title="Custom colour" style="--dot:${hex}">
              <input type="color" data-key="${prop.key}" data-led-custom="1" value="${hex}" aria-label="Custom LED colour">
            </label>
          </div>
          <div class="led-custom-controls">
            <input type="range" class="led-hue" min="0" max="360" step="1"
              data-led-hue="1" style="--led-hue:${hex}" value="${Math.round(AC.hueOf(spec.hex || '#ff2d2d'))}" aria-label="LED hue">
            <input type="text" class="led-hex" inputmode="text" spellcheck="false"
              data-led-hex="1" maxlength="7" value="${hex}" aria-label="LED colour hex code">
          </div>
          <div class="prop-note">Pick a standard colour or dial in a custom hue. Electrical values follow the colour, the same way Tinkercad maps LED colour to Vf and wavelength.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Electrical</div>
          <div class="led-elec">
            <div class="led-elec-row"><span>Forward voltage</span><b data-led-row="vf">${AC.escapeHtml(labels.vf)}</b></div>
            <div class="led-elec-row"><span>Wavelength</span><b data-led-row="wavelength">${AC.escapeHtml(labels.wavelength)}</b></div>
            <div class="led-elec-row"><span>Max current</span><b data-led-row="maxCurrent">${AC.escapeHtml(labels.maxCurrent)}</b></div>
          </div>
        </div>`;
    },

    updateLedElecLabels(part) {
      const body = this.els.propsBody;
      if (!body || !part) return;
      const spec = AC.ledSpec(part.props && part.props.color);
      const labels = AC.ledSpecLabels(spec);
      const setRow = (key, text) => {
        const el = body.querySelector('[data-led-row="' + key + '"]');
        if (el) el.textContent = text;
      };
      setRow('vf', labels.vf);
      setRow('wavelength', labels.wavelength);
      setRow('maxCurrent', labels.maxCurrent);
      const custom = body.querySelector('.led-colors .color-dot.custom');
      if (custom && spec.hex) {
        custom.style.setProperty('--dot', spec.hex);
        custom.classList.toggle('active', !!spec.custom);
      }
      const picker = body.querySelector('.led-colors input[type="color"]');
      if (picker && spec.hex && picker.value.toLowerCase() !== spec.hex.toLowerCase())
        picker.value = spec.hex;
      const hexField = body.querySelector('[data-led-hex]');
      if (hexField && document.activeElement !== hexField) hexField.value = spec.hex;
      const hue = body.querySelector('[data-led-hue]');
      if (hue && document.activeElement !== hue) {
        hue.value = String(Math.round(AC.hueOf(spec.hex || '#ff2d2d')));
        hue.style.setProperty('--led-hue', spec.hex || '#ff2d2d');
      }
      body.querySelectorAll('.led-colors .led-swatch').forEach((dot) => {
        dot.classList.toggle(
          'active',
          !spec.custom && dot.getAttribute('data-color') === (part.props && part.props.color)
        );
      });
    },

    onPropInput(e) {
      const target = e.target;
      if (!target || !target.getAttribute) return;
      const wireKey = target.getAttribute('data-wire-key');
      if (wireKey) {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        if (wireKey === 'color') {
          info.wire.color = target.value;
          this.canvas.renderWires();
          this.markDirty();
        } else if (wireKey === 'color-hex') {
          /* Typed hex. Only apply once it is a complete 6-digit value, so the
             wire does not jump to black on every keystroke while the user is
             still typing. */
          const hex = String(target.value || '').trim();
          if (/^#?[0-9a-fA-F]{6}$/.test(hex)) {
            const norm = hex.charAt(0) === '#' ? hex : '#' + hex;
            info.wire.color = norm.toLowerCase();
            this.canvas.renderWires();
            this.markDirty();
            const well = this.els.propsBody && this.els.propsBody.querySelector('.wire-custom-well');
            if (well) {
              well.style.setProperty('--dot', norm);
              const native = well.querySelector('input[type="color"]');
              if (native) native.value = norm;
            }
          }
        } else if (wireKey === 'thickness') {
          /* Live while dragging the slider: the wire is redrawn on every step so
             the weight is judged against the board rather than guessed. */
          info.wire.thickness = AC.clamp(Number(target.value), AC.WIRE_THICKNESS_MIN, AC.WIRE_THICKNESS_MAX);
          this.canvas.renderWires();
          this.markDirty();
          const thickLabel =
            this.els.propsBody && this.els.propsBody.querySelector('[data-value-for="thickness"]');
          if (thickLabel) thickLabel.textContent = T(this.wireThicknessLabel(info.wire));
        }
        return;
      }
      const key = target.getAttribute('data-key');
      /* LED custom hue slider and hex field share the colour property. */
      if (target.getAttribute('data-led-hue') === '1') {
        const part0 = this.canvas.selectedPart();
        if (!part0 || part0.type !== 'led') return;
        const hue = AC.clamp(Number(target.value) || 0, 0, 360);
        const hex = AC.hslToHex(hue, 1, 0.5);
        part0.props.color = hex;
        this.updateLedElecLabels(part0);
        const title0 = this.els.propsBody.querySelector('.prop-label .value');
        if (title0) title0.textContent = T(AC.ledSpec(hex).label);
        this.canvas.refreshPart(part0);
        this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        return;
      }
      if (target.getAttribute('data-led-hex') === '1') {
        const part1 = this.canvas.selectedPart();
        if (!part1 || part1.type !== 'led') return;
        const raw = String(target.value || '')
          .trim()
          .toLowerCase();
        if (!/^#?[0-9a-f]{6}$/.test(raw) && !/^#?[0-9a-f]{3}$/.test(raw)) return;
        const hex = raw.charAt(0) === '#' ? raw : '#' + raw;
        const specHex = AC.ledSpec(hex);
        part1.props.color = specHex.custom ? hex : String(part1.props.color || 'red');
        this.updateLedElecLabels(part1);
        const title1 = this.els.propsBody.querySelector('.prop-label .value');
        if (title1) title1.textContent = T(specHex.label);
        this.canvas.refreshPart(part1);
        this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        return;
      }
      if (!key) return;
      const part = this.canvas.selectedPart();
      if (!part) return;
      const prop = (AC.partDef(part).props || []).find((p) => p.key === key);
      if (!prop) return;
      let value = target.value;
      if (prop.type === 'number' || prop.type === 'range') {
        if (target.value === '') return;
        value = Number(value);
        if (!isFinite(value)) value = prop.min != null ? Number(prop.min) : 0;
        const lo = prop.min != null ? Number(prop.min) : -Infinity;
        const hi = prop.max != null ? Number(prop.max) : Infinity;
        value = AC.clamp(value, lo, hi);
        /* A number input happily accepts text beyond its max attribute;
           pull the field back so the circuit can never be given an
           impossible value such as a 24 V "9 V" battery. */
        if (String(target.value) !== String(value)) target.value = String(value);
      }
      if (target.getAttribute('data-led-custom') === '1') value = String(value).toLowerCase();
      const prevValue = part.props[key];
      part.props[key] = value;
      const valueChanged = JSON.stringify(prevValue) !== JSON.stringify(value);
      /* Choosing a battery type sets its nominal voltage too.

         A CR2032 and a pair of AA cells are both "3 V", but they differ by a
         factor of thirty in internal resistance, and that difference is the whole
         point of picking a cell type. Setting the voltage alongside the type
         keeps the two describing the same physical object, so one click gives a
         source that behaves like the battery in your hand. Picking "Custom"
         leaves whatever voltage is already set. */
      if (key === 'cellType' && part.type === 'battery-9v') {
        const type = AC.BATTERY_TYPES.find((t) => t.key === value);
        if (type && type.emf != null) {
          part.props.voltage = type.emf;
          const voltInput = this.els.propsBody.querySelector('[data-key="voltage"]');
          if (voltInput) voltInput.value = String(type.emf);
        }
        this.canvas.refreshPart(part);
        if (valueChanged) this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        this.renderProps();
        return;
      }
      const badge = this.els.propsBody.querySelector('[data-value-for="' + key + '"]');
      if (badge) badge.textContent = String(value) + (prop.unit ? ' ' + prop.unit : '');
      if (prop.type === 'led-color') {
        this.updateLedElecLabels(part);
        const title = this.els.propsBody.querySelector('.prop-label .value');
        if (title) title.textContent = T(AC.ledSpec(value).label);
      }
      this.canvas.refreshPart(part);
      if (valueChanged) this.reloadSimOnEdit();
      this.canvas.update();
      this.markDirty();
    },

    onPropChange(e) {
      const target = e.target;
      if (!target || !target.getAttribute) return;
      if (target.getAttribute('data-wire-key')) {
        this.commit();
        this.renderProps();
        return;
      }
      /* The standard-value dropdown applies at once; "Custom..." only clears
         the selection so the number field below takes over. */
      const standard = target.getAttribute('data-standard');
      if (standard) {
        const info = this.canvas ? this.canvas.selectionInfo() : null;
        const part = info && info.part;
        const raw = String(target.value || '');
        if (part && raw !== 'custom') {
          this.setPartProp(part, standard, Number(raw));
          this.renderProps();
        }
        return;
      }
      const key = target.getAttribute('data-key');
      if (!key) return;
      this.commit();
      this.renderProps();
    },

    onPropsClick(e) {
      const btn = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'deselect') {
        this.canvas.clearSelection();
        return;
      }
      if (action === 'wire-color') {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        const value = btn.getAttribute('data-color');
        if (value) info.wire.color = value;
        else delete info.wire.color;
        this.canvas.renderWires();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'wire-style') {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        const style = btn.getAttribute('data-style');
        if (style === 'elbow') info.wire.style = 'elbow';
        else delete info.wire.style;
        this.canvas.renderWires();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'prop-preset') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        const key = btn.getAttribute('data-key');
        const value = btn.getAttribute('data-value');
        if (!key || value == null) return;
        const def = AC.partDef(part);
        const prop = (def.props || []).find((p) => p.key === key);
        if (!prop) return;
        let num = Number(value);
        if (prop.min != null) num = Math.max(num, Number(prop.min));
        if (prop.max != null) num = Math.min(num, Number(prop.max));
        part.props[key] = prop.type === 'number' || prop.type === 'range' ? num : value;
        this.canvas.refreshPart(part);
        if (this.sim) this.sim.rebuild();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'led-color') {
        const part = this.canvas.selectedPart();
        if (!part || part.type !== 'led') return;
        const value = btn.getAttribute('data-color');
        if (!value) return;
        part.props.color = value;
        this.canvas.refreshPart(part);
        if (this.sim) this.sim.rebuild();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'delete' || action === 'delete-wire') {
        this.canvas.deleteSelection();
        return;
      }
      if (action === 'rotate') {
        this.canvas.rotateSelection();
        return;
      }
      if (action === 'flip-x') {
        this.canvas.flipSelection('x');
        return;
      }
      if (action === 'flip-y') {
        this.canvas.flipSelection('y');
        return;
      }
      if (action === 'reset-orientation') {
        this.canvas.resetOrientation();
        return;
      }
      if (action === 'duplicate') {
        this.canvas.duplicateSelection();
        return;
      }
      if (action === 'toggle-press') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        this.canvas.setPressed(part, !(part.props && part.props.pressed));
        this.renderProps();
        return;
      }
      if (action === 'press-hold') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        this.canvas.setPressed(part, true);
        this.renderProps();
      }
    },

    onPropsPointerUp() {
      if (!this.canvas) return;
      const part = this.canvas.selectedPart();
      if (!part || part.type !== 'button') return;
      if (part.props && part.props.pressed) {
        /* only release if the user is not using the toggle action */
        const active = document.activeElement;
        if (active && active.getAttribute && active.getAttribute('data-action') === 'press-hold') {
          this.canvas.setPressed(part, false);
          this.renderProps();
        }
      }
    },

    /* ----------------------------------------------------------- palette */

    paletteThumb(type, def) {
      /* Cache the thumbnail markup per part type (T7.1) so rebuilds skip
         draw() + markup work. */
      this._thumbCache = this._thumbCache || new Map();
      const cached = this._thumbCache.get(type);
      if (cached) return cached;
      const fake = {
        id: 'thumb-' + type,
        type: type,
        x: 0,
        y: 0,
        rot: 0,
        props: AC.deepClone(def.defaults || {}),
      };
      let markup = '';
      try {
        markup = def.draw(fake) || '';
      } catch (e) {
        markup = '';
      }
      let html;
      if (!markup) {
        html = '<span class="part-ico">' + AC.icon(def.icon || 'chip') + '</span>';
      } else {
        const pad = Math.max(3, Math.round(Math.max(def.w, def.h) * 0.015));
        const vb = -pad + ' ' + -pad + ' ' + (def.w + pad * 2) + ' ' + (def.h + pad * 2);
        html =
          '<span class="part-ico part-thumb" aria-hidden="true"><svg viewBox="' +
          vb +
          '" preserveAspectRatio="xMidYMid meet">' +
          markup +
          '</svg></span>';
      }
      this._thumbCache.set(type, html);
      return html;
    },

    buildPalette(query) {
      const list = this.els.paletteList;
      const q = String(query || '')
        .trim()
        .toLowerCase();
      list.innerHTML = '';
      AC.CATEGORIES.forEach((cat) => {
        const types = AC.catalogOrder.filter((type) => {
          const def = AC.catalog[type];
          if (!def || def.category !== cat.id) return false;
          if (!q) return true;
          return (def.name + ' ' + (def.keywords || '')).toLowerCase().indexOf(q) >= 0;
        });
        if (!types.length) return;
        const group = document.createElement('div');
        group.className = 'palette-group';
        group.innerHTML = '<h4>' + AC.escapeHtml(T(cat.label)) + '</h4>';
        types.forEach((type) => {
          const def = AC.catalog[type];
          const item = document.createElement('button');
          item.className = 'part-item';
          item.type = 'button';
          item.setAttribute('data-type', type);
          item.setAttribute('aria-label', T('Add {name} to the canvas', { name: T(def.name) }));
          item.title = T('{name} — drag onto the canvas', { name: T(def.name) });
          item.innerHTML =
            this.paletteThumb(type, def) +
            '<span class="part-label"><b>' +
            AC.escapeHtml(T(def.name)) +
            '</b><span>' +
            AC.escapeHtml(T((def.keywords || '').split(' ').slice(0, 3).join(' · '))) +
            '</span></span>';
          item.addEventListener('pointerdown', (e) => this.onPaletteDown(e, type, item));
          item.addEventListener('click', (e) => {
            if (e.detail !== 0) return;
            if (item._palettePointer) return;
            this.canvas.addPart(type);
            this.closeDrawers();
            this.toast(T('Added {name}.', { name: T(def.name) }));
          });
          group.appendChild(item);
        });
        list.appendChild(group);
        /* Fit each thumbnail precisely to its artwork bounding box. */
        group.querySelectorAll('.part-thumb svg').forEach((svg) => {
          try {
            const bb = svg.getBBox();
            if (!bb || !bb.width || !bb.height) return;
            const pad = Math.max(2, Math.max(bb.width, bb.height) * 0.045);
            svg.setAttribute(
              'viewBox',
              bb.x - pad + ' ' + (bb.y - pad) + ' ' + (bb.width + pad * 2) + ' ' + (bb.height + pad * 2)
            );
          } catch (e) {
            /* keep the geometric viewBox */
          }
        });
      });
      if (!list.children.length) {
        list.innerHTML =
          '<div class="prop-note" style="margin:12px 6px">' +
          AC.escapeHtml(T('No parts match “{query}”.', { query: query })) +
          '</div>';
      }
      applyI18n(list);
    },

    onPaletteDown(e, type, item) {
      if (e.button !== 0) return;
      if (!e.pointerType) return;
      e.preventDefault();
      item._palettePointer = true;
      const startX = e.clientX,
        startY = e.clientY;
      let ghost = null;
      let moved = false;
      item.classList.add('dragging');
      const def = AC.catalog[type];

      const makeGhost = () => {
        const fake = {
          id: 'ghost',
          type: type,
          x: 0,
          y: 0,
          rot: 0,
          props: AC.deepClone(def.defaults || {}),
        };
        const pad = 8;
        const scale = Math.min(1.4, 150 / Math.max(def.w, def.h));
        const w = Math.round((def.w + pad * 2) * scale);
        const h = Math.round((def.h + pad * 2) * scale);
        const div = document.createElement('div');
        div.className = 'drag-ghost';
        div.innerHTML =
          '<svg width="' +
          w +
          '" height="' +
          h +
          '" viewBox="' +
          -pad +
          ' ' +
          -pad +
          ' ' +
          (def.w + pad * 2) +
          ' ' +
          (def.h + pad * 2) +
          '">' +
          '<g>' +
          def.draw(fake) +
          '</g></svg>';
        document.body.appendChild(div);
        return div;
      };

      const move = (ev) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        moved = true;
        if (!ghost) ghost = makeGhost();
        ghost.style.left = ev.clientX + 'px';
        ghost.style.top = ev.clientY + 'px';
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        item.classList.remove('dragging');
        if (ghost) ghost.remove();
        const rect = this.els.stage.getBoundingClientRect();
        const overStage =
          ev.clientX >= rect.left &&
          ev.clientX <= rect.right &&
          ev.clientY >= rect.top &&
          ev.clientY <= rect.bottom;
        if (!moved) {
          this.canvas.addPart(type);
          this.closeDrawers();
        } else if (overStage) {
          const pt = this.canvas.screenToWorld(ev.clientX, ev.clientY);
          this.canvas.addPart(type, pt);
          this.closeDrawers();
        }
        window.setTimeout(() => {
          item._palettePointer = false;
        }, 0);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },

    /* ---------------------------------------------------------- examples */

    buildExamples() {
      const grid = this.els.exampleGrid;
      grid.innerHTML = '';
      this._exampleThumbs = this._exampleThumbs || {};
      AC.examples.forEach((ex) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'example-card';
        card.setAttribute('data-example', ex.id);
        card.innerHTML =
          '<div class="top"><span class="part-ico">' +
          AC.icon(EXAMPLE_ICONS[ex.id] || 'chip') +
          '</span><span class="badge ' +
          String(ex.badge || '').toLowerCase() +
          '">' +
          AC.escapeHtml(ex.badge || 'Example') +
          '</span></div><h3>' +
          AC.escapeHtml(ex.title) +
          '</h3><p>' +
          AC.escapeHtml(ex.blurb || '') +
          '</p>';
        /* Thumbnail preview of the example's circuit (T6.8), cached. */
        try {
          if (!this._exampleThumbs[ex.id]) {
            const built = ex.build ? ex.build() : null;
            this._exampleThumbs[ex.id] = built ? AC.makeCircuitThumbnail(built) : '';
          }
          const svg = this._exampleThumbs[ex.id];
          if (svg) {
            const thumb = document.createElement('div');
            thumb.className = 'example-thumb';
            thumb.innerHTML = svg;
            card.insertBefore(thumb, card.firstChild);
          }
        } catch (e) {
          /* fall back to the icon-only card */
        }
        card.addEventListener('click', () => this.loadExample(ex.id));
        grid.appendChild(card);
      });
      applyI18n(grid);
    },

    loadExample(id) {
      const result = AC.createExample(id);
      if (!result || !result.project) return;
      if (this.dirty) {
        const ok = global.confirm(
          T('Open this example? The current circuit is saved in the browser but will be replaced.')
        );
        if (!ok) return;
      }
      this.closeModal(this.els.examplesModal);
      this.loadProject(result.project, { fit: true });
      this.toast(T('Loaded “{name}”. Press Run.', { name: T(result.example.title) }));
    },

    /* ---------------------------------------------------------------- ui */

    bindUI() {
      const els = this.els;
      els.projectName.addEventListener('input', () => {
        this.project.name = els.projectName.value.slice(0, 60) || T('Untitled circuit');
        this.markDirty();
        this.updateStatus(this.running ? 'Running' : this.serialError ? 'Error' : 'Ready');
      });
      els.projectName.addEventListener('change', () => this.commit());

      els.undoBtn.addEventListener('click', () => this.undo());
      els.redoBtn.addEventListener('click', () => this.redo());
      if (els.clearBoardBtn) els.clearBoardBtn.addEventListener('click', () => this.clearBoard());
      els.saveBtn.addEventListener('click', () => this.saveNow(true));
      els.examplesBtn.addEventListener('click', () => this.openModal(els.examplesModal));
      els.examplesClose.addEventListener('click', () => this.closeModal(els.examplesModal));
      if (els.projectsBtn) els.projectsBtn.addEventListener('click', () => this.openProjects());
      if (els.projectsClose)
        els.projectsClose.addEventListener('click', () => this.closeModal(els.projectsModal));
      if (els.projectsCloseBtn)
        els.projectsCloseBtn.addEventListener('click', () => this.closeModal(els.projectsModal));
      if (els.projectsNewBtn) els.projectsNewBtn.addEventListener('click', () => this.newProject());
      if (els.inspectClose)
        els.inspectClose.addEventListener('click', () => this.closeModal(els.inspectModal));
      if (els.inspectCloseBtn)
        els.inspectCloseBtn.addEventListener('click', () => this.closeModal(els.inspectModal));
      if (els.inspectExportBom) els.inspectExportBom.addEventListener('click', () => this.exportBOM());
      if (els.inspectExportNetlist)
        els.inspectExportNetlist.addEventListener('click', () => this.exportNetlistJSON());
      els.helpClose.addEventListener('click', () => this.closeModal(els.helpModal));
      els.helpLink.addEventListener('click', () => this.openHelp());
      els.shortcutsBtn.addEventListener('click', () => {
        this.closeMenu();
        this.openHelp();
      });
      els.settingsBtn.addEventListener('click', () => this.openSettings());
      els.settingsClose.addEventListener('click', () => this.closeSettings());
      els.settingsDoneBtn.addEventListener('click', () => this.closeSettings());
      els.settingsResetBtn.addEventListener('click', () => this.resetSettings());
      this.bindSettingsControls();
      /* Topbar overflow (T2.3): Examples/Save move into the More menu on narrow
         topbars. Focus returns to the More button since the menu closes. */
      if (els.menuExamples) {
        els.menuExamples.addEventListener('click', () => {
          this.closeMenu();
          this.openModal(els.examplesModal);
          if (els.menuBtn) els.examplesModal._returnFocus = els.menuBtn;
        });
      }
      if (els.menuSave) {
        els.menuSave.addEventListener('click', () => {
          this.closeMenu();
          this.saveNow(true);
          if (els.menuBtn) els.menuBtn.focus();
        });
      }
      (els.settingsTabs || []).forEach((tab) => {
        tab.addEventListener('click', () => {
          this.selectSettingsSection(tab.getAttribute('data-section'));
          tab.focus();
        });
        tab.addEventListener('keydown', (e) => this.onSettingsNavKeyDown(e));
      });

      if (els.paletteHide) els.paletteHide.addEventListener('click', () => this.setPaletteHidden(true));
      if (els.sideHide) els.sideHide.addEventListener('click', () => this.setSideHidden(true));
      if (els.showPaletteBtn)
        els.showPaletteBtn.addEventListener('click', () => this.setPaletteHidden(false));
      if (els.showSideBtn) els.showSideBtn.addEventListener('click', () => this.setSideHidden(false));
      if (els.schematicBtn) {
        els.schematicBtn.addEventListener('click', () => this.toggleSchematic());
      }
      if (els.board3dBtn) {
        els.board3dBtn.addEventListener('click', () => this.setBoard3D(!this.board3dActive));
      }
      if (els.b3dMarkers) els.b3dMarkers.addEventListener('click', () => this.toggleBoard3DMarkers());
      if (els.b3dSpin) els.b3dSpin.addEventListener('click', () => this.toggleBoard3DSpin());
      if (els.b3dTop) {
        els.b3dTop.addEventListener('click', () => {
          if (this.board3d && !this.board3d.failed) {
            this.board3d.topView();
            this._b3dSpin = false;
            this.board3d.setAutoRotate(false);
            this.syncBoard3DButtons();
          }
        });
      }
      if (els.b3dPorts) {
        els.b3dPorts.addEventListener('click', () => {
          if (this.board3d && !this.board3d.failed) {
            this.board3d.portsView();
            this._b3dSpin = false;
            this.board3d.setAutoRotate(false);
            this.syncBoard3DButtons();
          }
        });
      }
      if (els.b3dReset) {
        els.b3dReset.addEventListener('click', () => {
          if (this.board3d && !this.board3d.failed) {
            this.board3d.resetView();
            this._b3dSpin = false;
            this.board3d.setAutoRotate(false);
            this.syncBoard3DButtons();
          }
        });
      }

      /* Narrow screens: parts palette and code panel become drawers. */
      els.sideToggle.addEventListener('click', () => {
        if (this.sideHidden) this.setSideHidden(false);
        const open = !els.sidePanel.classList.contains('open');
        els.sidePanel.classList.toggle('open', open);
        els.sideToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          els.palettePanel.classList.remove('open');
          els.paletteToggle.setAttribute('aria-expanded', 'false');
        }
        this.syncDrawers();
        if (open) this.focusDrawer(els.sidePanel);
      });
      els.sideClose.addEventListener('click', () => this.closeDrawers());
      els.paletteToggle.addEventListener('click', () => {
        if (this.paletteHidden) this.setPaletteHidden(false);
        const open = !els.palettePanel.classList.contains('open');
        els.palettePanel.classList.toggle('open', open);
        els.paletteToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          els.sidePanel.classList.remove('open');
          els.sideToggle.setAttribute('aria-expanded', 'false');
        }
        this.syncDrawers();
        if (open) this.focusDrawer(els.palettePanel);
      });
      els.stage.addEventListener('pointerdown', () => {
        if (global.matchMedia && global.matchMedia('(max-width: 860px)').matches) this.closeDrawers();
      });
      if (els.drawerBackdrop) {
        els.drawerBackdrop.addEventListener('click', () => this.closeDrawers());
      }

      /* Resizable panel handles (T4.2). */
      const splitters = els.splitters || [];
      for (let i = 0; i < splitters.length; i++) {
        const sp = splitters[i];
        sp.addEventListener('pointerdown', (e) => this.onSplitterDown(e, sp));
        sp.addEventListener('keydown', (e) => this.onSplitterKey(e, sp));
        sp.addEventListener('dblclick', () => this.resetSplitter(sp));
      }

      els.menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeThemeMenu();
        els.menu.classList.toggle('open');
      });

      /* Theme toggle: sun/moon/monitor button opens a small mode menu (T3.3). */
      if (els.themeBtn && els.themeMenu) {
        els.themeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openThemeMenu();
        });
        els.themeBtn.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            this.openThemeMenu(true);
          }
        });
        const themeOptions = els.themeMenu.querySelectorAll('[data-theme-value]');
        for (let i = 0; i < themeOptions.length; i++) {
          themeOptions[i].addEventListener('click', () => {
            this.setTheme(themeOptions[i].getAttribute('data-theme-value'), true);
            this.closeThemeMenu();
            els.themeBtn.focus();
          });
        }
        els.themeMenu.addEventListener('keydown', (e) => {
          const options = els.themeMenu.querySelectorAll('[data-theme-value]');
          const list = Array.prototype.slice.call(options);
          const idx = list.indexOf(document.activeElement);
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            const next = list[(idx + dir + list.length) % list.length] || list[0];
            if (next) next.focus();
          } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            const target = e.key === 'Home' ? list[0] : list[list.length - 1];
            if (target) target.focus();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.closeThemeMenu();
            els.themeBtn.focus();
          } else if (e.key === 'Tab') {
            this.closeThemeMenu();
          }
        });
      }

      document.addEventListener('click', (e) => {
        const inTheme = e.target.closest && e.target.closest('.theme-wrap');
        if (els.themeMenu && els.themeMenu.classList.contains('open') && !inTheme) this.closeThemeMenu();
        if (!els.menu.classList.contains('open')) return;
        if (e.target.closest && e.target.closest('.menu-wrap')) return;
        this.closeMenu();
      });

      els.newBtn.addEventListener('click', () => {
        this.closeMenu();
        if (
          this.dirty &&
          !global.confirm(T('Start a new circuit? The current one is autosaved in this browser.'))
        )
          return;
        this.loadProject(this.createStarter(), { fit: true });
        this.toast('New circuit ready.');
      });
      if (els.clearBoardMenuBtn) {
        els.clearBoardMenuBtn.addEventListener('click', () => {
          this.closeMenu();
          this.clearBoard();
        });
      }
      els.renameBtn.addEventListener('click', () => {
        this.closeMenu();
        const apply = (next) => {
          if (next == null) return;
          this.project.name = String(next).slice(0, 60).trim() || T('Untitled circuit');
          els.projectName.value = this.project.name;
          this.markDirty();
          this.commit();
          this.toast('Circuit renamed.');
        };
        const current = this.project.name || T('Untitled circuit');
        /* The desktop shell (Electron) has no window.prompt(); it exposes a
           native dialog through window.circuitlabDesktop instead. */
        if (global.circuitlabDesktop && typeof global.circuitlabDesktop.prompt === 'function') {
          global.circuitlabDesktop.prompt(T('Circuit name'), current).then(apply, () => {});
          return;
        }
        apply(global.prompt(T('Circuit name'), current));
      });
      els.downloadBtn.addEventListener('click', () => {
        this.closeMenu();
        this.downloadProject();
      });
      els.uploadBtn.addEventListener('click', () => {
        this.closeMenu();
        els.fileInput.click();
      });
      if (els.shareBtn) {
        els.shareBtn.addEventListener('click', () => {
          this.closeMenu();
          this.copyShareLink();
        });
      }
      if (els.exportSvgBtn) {
        els.exportSvgBtn.addEventListener('click', () => {
          this.closeMenu();
          this.exportSVG();
        });
      }
      if (els.tidyBtn) {
        els.tidyBtn.addEventListener('click', () => {
          this.closeMenu();
          this.tidyParts();
        });
      }
      if (els.exportPngBtn) {
        els.exportPngBtn.addEventListener('click', () => {
          this.closeMenu();
          this.exportPNG();
        });
      }
      /* Undo/redo also live in the top bar, but that pair is hidden on the
         narrowest phones; keep them reachable without a keyboard. */
      if (els.menuUndo) {
        els.menuUndo.addEventListener('click', () => {
          this.closeMenu();
          this.undo();
        });
      }
      if (els.menuRedo) {
        els.menuRedo.addEventListener('click', () => {
          this.closeMenu();
          this.redo();
        });
      }
      els.fileInput.addEventListener('change', () => {
        const file = els.fileInput.files && els.fileInput.files[0];
        els.fileInput.value = '';
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(String(reader.result));
            const project = this.sanitizeProject(data);
            if (!project) throw new Error('No valid project in file.');
            this.loadProject(project, { fit: true });
            this.toast('Project opened.');
          } catch (err) {
            this.toast(T('Could not open that file: {msg}', { msg: err.message }), 'err');
          }
        };
        reader.readAsText(file);
      });
      els.muteBtn.addEventListener('click', () => {
        this.closeMenu();
        this.muted = !this.muted;
        this.audio.setMuted(this.muted);
        els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
        if (els.muteWave) els.muteWave.style.display = this.muted ? 'none' : '';
        this.toast(T(this.muted ? 'Buzzer muted.' : 'Buzzer unmuted.'));
        this.scheduleSave();
      });
      els.clearSerialMenu.addEventListener('click', () => {
        this.closeMenu();
        this.clearSerial();
      });

      /* Layout presets (T4.3). */
      const layoutOpts = document.querySelectorAll('[data-layout]');
      for (let i = 0; i < layoutOpts.length; i++) {
        const opt = layoutOpts[i];
        opt.addEventListener('click', () => {
          this.closeMenu();
          this.applyLayout(opt.getAttribute('data-layout'));
        });
      }

      els.speedSelect.addEventListener('change', () => {
        this.speed = Number(els.speedSelect.value) || 1;
        this.scheduleSave();
      });

      els.runBtn.addEventListener('click', () => this.toggleRun());
      els.restartBtn.addEventListener('click', () => {
        this.startRun();
        this.toast('Sketch restarted.');
      });

      els.codeCopyBtn.addEventListener('click', () => {
        const code = this.editor.getValue();
        if (global.navigator && global.navigator.clipboard) {
          global.navigator.clipboard.writeText(code).then(
            () => this.toast('Code copied to clipboard.'),
            () => this.fallbackCopy(code)
          );
        } else {
          this.fallbackCopy(code);
        }
      });
      els.codeResetBtn.addEventListener('click', () => {
        if (!global.confirm(T('Restore the starter code for this project?'))) return;
        if (this.project && this.project.lang === 'scratch' && AC.Scratch) {
          const conv = AC.Scratch.fromCode(STARTER_CODE);
          if (conv.ok) {
            this.project.scratch = conv.scratch;
            this.syncScratchCode();
            this.applyCodeModeUI();
          } else {
            this.project.lang = 'cpp';
            this.project.scratch = null;
            this.project.code = STARTER_CODE;
            this.editor.setValue(STARTER_CODE, true);
            this.applyCodeModeUI();
          }
        } else {
          this.editor.setValue(this.baseCode || STARTER_CODE);
        }
        this.updateCodeStatus();
        this.markDirty();
        this.commit();
        this.toast('Starter code restored.');
      });
      if (els.codeLang) {
        els.codeLang.addEventListener('change', () => this.setCodeLang(els.codeLang.value));
      }

      document.querySelectorAll('.tab[data-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
          this.selectTab(tab.getAttribute('data-tab'));
          tab.focus();
        });
        tab.addEventListener('keydown', (e) => this.onTabKeyDown(e));
      });

      els.autoScroll.addEventListener('change', () => {
        this.serialScroll();
        this.syncSerialLive();
      });
      els.clearSerialBtn.addEventListener('click', () => this.clearSerial());
      els.serialForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.sendSerial();
      });

      const paletteSearchDebounced = AC.debounce(() => this.buildPalette(els.partsSearch.value), 120);
      els.partsSearch.addEventListener('input', () => paletteSearchDebounced());

      els.propsBody.addEventListener('input', (e) => this.onPropInput(e));
      els.propsBody.addEventListener('change', (e) => this.onPropChange(e));
      els.propsBody.addEventListener('click', (e) => this.onPropsClick(e));

      /* Quick-edit popover: chips apply at once, and a typed number applies as
         it is entered so the circuit reacts live. */
      if (els.quickEdit) {
        els.quickEdit.addEventListener('click', (e) => this.onQuickEditClick(e));
        /* The standard-value dropdown: "Custom..." leaves the typed number
           alone, any real value applies straight away. */
        els.quickEdit.addEventListener('change', (e) => {
          /* Releasing the thickness slider records one undo step for the whole
             drag, instead of one per intermediate value. */
          const widthInput = e.target && e.target.closest ? e.target.closest('[data-qe-wire-width]') : null;
          if (widthInput) {
            const wire = this.project.wires.find((w) => w.id === els.quickEdit.dataset.wire);
            if (!wire) return;
            wire.thickness = Number(widthInput.value);
            this.canvas.renderWires();
            this.markDirty();
            this.commit();
            return;
          }
          const sel = e.target && e.target.closest ? e.target.closest('[data-qe-select]') : null;
          if (!sel) return;
          const part = this.project.parts.find((p) => p.id === els.quickEdit.dataset.part);
          if (!part) return;
          const raw = String(sel.value || '');
          if (raw === 'custom') return;
          const num = Number(raw);
          if (!isFinite(num)) return;
          const rect = els.quickEdit.getBoundingClientRect();
          this.setPartProp(part, sel.getAttribute('data-qe-select'), num);
          this.openQuickEdit(part, { clientX: rect.left, clientY: rect.top });
        });
        els.quickEdit.addEventListener('input', (e) => {
          /* Wire thickness redraws live so the slider feels connected to the
             line it is changing; the commit happens on `change`. */
          const widthInput = e.target.closest ? e.target.closest('[data-qe-wire-width]') : null;
          if (widthInput) {
            const wire = this.project.wires.find((w) => w.id === els.quickEdit.dataset.wire);
            if (!wire) return;
            wire.thickness = Number(widthInput.value);
            this.canvas.renderWires();
            const label = els.quickEdit.querySelector('[data-qe-wire-width-label]');
            if (label) label.textContent = T(this.wireThicknessLabel(wire));
            return;
          }
          const input = e.target.closest ? e.target.closest('[data-qe-input]') : null;
          if (!input) return;
          const part = this.project.parts.find((p) => p.id === els.quickEdit.dataset.part);
          if (!part) return;
          const raw = String(input.value || '').trim();
          if (raw === '') return;
          this.setPartProp(part, input.getAttribute('data-qe-input'), Number(raw));
          this.syncQuickEditSelect(part, input.getAttribute('data-qe-input'), Number(raw));
          this.refreshQuickEditLive(part);
        });
        /* Any press outside the popover dismisses it, so it never lingers over
           the schematic while wiring. */
        document.addEventListener('pointerdown', (e) => {
          if (!els.quickEdit || els.quickEdit.hidden) return;
          if (e.target === els.quickEdit || els.quickEdit.contains(e.target)) return;
          this.closeQuickEdit();
        });
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && !els.quickEdit.hidden) {
            this.closeQuickEdit();
            if (e.stopPropagation) e.stopPropagation();
          }
        });
      }
      els.propsBody.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest ? e.target.closest('[data-action="press-hold"]') : null;
        if (!btn) return;
        e.preventDefault();
        const part = this.canvas.selectedPart();
        if (!part) return;
        this.canvas.setPressed(part, true);
        const release = () => {
          window.removeEventListener('pointerup', release);
          window.removeEventListener('pointercancel', release);
          this.canvas.setPressed(part, false);
          this.renderProps();
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
      });

      [
        els.examplesModal,
        els.helpModal,
        els.settingsModal,
        els.commandModal,
        els.projectsModal,
        els.inspectModal,
      ].forEach((modal) => {
        if (!modal) return;
        modal.addEventListener('click', (e) => {
          if (e.target === modal) this.closeModal(modal);
        });
        modal.addEventListener('close', () => {
          this.restoreModalFocus(modal);
        });
      });

      /* Command palette wiring (T6.1). */
      if (els.commandInput) {
        els.commandInput.addEventListener('input', () => this.renderCommands(els.commandInput.value));
        els.commandInput.addEventListener('keydown', (e) => this.onCommandKeyDown(e));
      }
      if (els.commandList) {
        els.commandList.addEventListener('mousemove', (e) => {
          const item = e.target.closest ? e.target.closest('.command-item') : null;
          if (item) {
            const idx = Number(item.getAttribute('data-index'));
            if (isFinite(idx) && idx !== this._commandIndex) this.highlightCommand(idx);
          }
        });
        els.commandList.addEventListener('click', (e) => {
          const item = e.target.closest ? e.target.closest('.command-item') : null;
          if (!item) return;
          const idx = Number(item.getAttribute('data-index'));
          if (isFinite(idx)) this.runCommandAt(idx);
        });
      }

      els.helpBody.innerHTML = HELP_HTML;
      applyI18n(els.helpBody);
      applyI18n(els.helpBody);

      window.addEventListener('keydown', (e) => this.onKeyDown(e));
      window.addEventListener('beforeunload', () => {
        if (this.dirty) this.saveNow(false);
      });
    },

    fallbackCopy(text, message) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        this.toast(message || 'Code copied to clipboard.');
      } catch (e) {
        this.toast('Copy failed — select the text and press Ctrl+C.', 'warn');
      }
      ta.remove();
    },

    isModalOpen(modal) {
      return !!(modal && (modal.open || modal.classList.contains('fallback-open')));
    },

    openModal(modal) {
      if (!modal) return;
      modal._returnFocus = document.activeElement;
      if (typeof modal.showModal === 'function') {
        if (!modal.open) modal.showModal();
        return;
      }
      modal.setAttribute('open', '');
      modal.classList.add('fallback-open');
    },

    closeModal(modal) {
      if (!modal || !this.isModalOpen(modal)) return;
      if (typeof modal.close === 'function' && 'open' in modal) {
        modal.close();
        return;
      }
      modal.removeAttribute('open');
      modal.classList.remove('fallback-open');
      this.restoreModalFocus(modal);
    },

    restoreModalFocus(modal) {
      const el = modal && modal._returnFocus;
      if (modal) modal._returnFocus = null;
      if (el && typeof el.focus === 'function') el.focus();
    },

    openHelp() {
      this.els.helpBody.innerHTML = HELP_HTML;
      applyI18n(this.els.helpBody);
      const replay = this.els.helpBody.querySelector('#replayTourBtn');
      if (replay) {
        replay.addEventListener('click', () => {
          this.closeModal(this.els.helpModal);
          this.startTour();
        });
      }
      this.openModal(this.els.helpModal);
    },

    /* -------------------------------------------------- settings dialog (T5.1) */

    openSettings(section) {
      this.closeMenu();
      this.selectSettingsSection(section || 'appearance');
      this.syncSettingsUi();
      if (this.els.settingsNav) {
        this.els.settingsNav.setAttribute(
          'aria-orientation',
          (global.innerWidth || 0) <= 620 ? 'horizontal' : 'vertical'
        );
      }
      this.openModal(this.els.settingsModal);
      /* The trigger lives in the transient menu, which is now hidden; send focus
         back to the menu button when the dialog closes. */
      const opener = this.els.settingsModal._returnFocus;
      if (
        this.els.menuBtn &&
        (!opener || opener === document.body || (this.els.menu && this.els.menu.contains(opener)))
      ) {
        this.els.settingsModal._returnFocus = this.els.menuBtn;
      }
      const active = (this.els.settingsTabs || []).filter((tab) => tab.classList.contains('active'))[0];
      if (active && typeof active.focus === 'function') active.focus();
    },

    closeSettings() {
      this.closeModal(this.els.settingsModal);
    },

    /* Toggle breadboard/schematic view (shared by the topbar button and the
       command palette). */
    toggleSchematic() {
      if (this.board3dActive) this.setBoard3D(false);
      this.schematicMode = !this.schematicMode;
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();
      this.scheduleSave();
    },

    openExamples() {
      this.openModal(this.els.examplesModal);
    },

    /* --------------------------------------------- project library (T6.2) */

    openProjects() {
      const store = AC.Projects;
      if (!store) return;
      this.renderProjects();
      this.openModal(this.els.projectsModal);
      store
        .init()
        .then((ok) => {
          if (!ok && this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Project storage is unavailable in this browser context.');
            this.els.projectsEmpty.hidden = false;
          }
          this.migrateProjectsOnce();
        })
        .catch(() => {
          if (this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Project storage is unavailable in this browser context.');
            this.els.projectsEmpty.hidden = false;
          }
        });
    },

    /* Capture a lightweight SVG thumbnail of the current canvas. Keeps only the
       artwork group, drops overlays/handles, and downsizes to keep storage small. */
    captureThumbnail() {
      const scene = document.getElementById('scene');
      if (!scene || typeof XMLSerializer === 'undefined') return '';
      try {
        const clone = scene.cloneNode(true);
        clone.removeAttribute('class');
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const vb = scene.getAttribute('viewBox') || '0 0 1000 800';
        clone.setAttribute('viewBox', vb);
        clone.setAttribute('width', '190');
        clone.setAttribute('height', '88');
        clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        /* Drop transient overlays by class name. */
        ['wire-halo', 'wire-preview', 'pin-tip', 'selection-box', 'ghost'].forEach((cls) => {
          const nodes = clone.querySelectorAll('.' + cls);
          for (let i = 0; i < nodes.length; i++) nodes[i].remove();
        });
        const svg = new XMLSerializer().serializeToString(clone);
        return svg.length > 38000 ? '' : svg;
      } catch (e) {
        return '';
      }
    },

    /* Persist the current project into the IndexedDB library (T6.2). */
    saveCurrentToLibrary() {
      const store = AC.Projects;
      if (!store || !this.project) return Promise.resolve(null);
      const record = Object.assign({}, this.project, {
        thumbnail: this.captureThumbnail(),
        updatedAt: Date.now(),
      });
      if (!record.id) record.id = this.project.id = AC.uid('p');
      return store.put(record).then(
        (saved) => {
          if (this.els.projectsCount) this.renderProjects();
          return saved;
        },
        () => {
          this.toast('Could not save to the project library.', 'warn');
          return null;
        }
      );
    },

    /* One-time migration: if the library is empty but an autosaved project
       exists in localStorage, seed the library with it (T6.2c). */
    migrateProjectsOnce() {
      const store = AC.Projects;
      if (!store || this._migrationDone) return;
      this._migrationDone = true;
      store
        .count()
        .then((n) => {
          if (n > 0) return;
          if (this.project && this.project.parts && this.project.parts.length) {
            this.saveCurrentToLibrary().then((saved) => {
              if (saved) this.renderProjects();
            });
          }
        })
        .catch(() => {
          /* Storage is optional; a failed count must never stall the UI. */
        });
    },

    renderProjects() {
      const store = AC.Projects;
      const grid = this.els.projectsGrid;
      if (!store || !grid) return;
      store.list().then(
        (records) => {
          grid.innerHTML = '';
          const list = records || [];
          if (this.els.projectsEmpty) this.els.projectsEmpty.hidden = list.length > 0;
          if (this.els.projectsCount) {
            this.els.projectsCount.textContent =
              list.length === 1
                ? T('{n} project', { n: list.length })
                : T('{n} projects', { n: list.length });
          }
          list.forEach((rec) => grid.appendChild(this.buildProjectCard(rec)));
        },
        () => {
          if (this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Could not load projects from this browser.');
            this.els.projectsEmpty.hidden = false;
          }
          if (this.els.projectsCount) this.els.projectsCount.textContent = T('0 projects');
        }
      );
    },

    buildProjectCard(rec) {
      const card = document.createElement('div');
      card.className = 'project-card' + (rec.id === (this.project && this.project.id) ? ' active' : '');
      card.setAttribute('data-project', rec.id);

      const thumb = document.createElement('div');
      thumb.className = 'project-thumb' + (rec.thumbnail ? '' : ' empty');
      if (rec.thumbnail) thumb.innerHTML = rec.thumbnail;
      else thumb.innerHTML = AC.icon('board');

      const info = document.createElement('div');
      info.className = 'project-info';
      const h = document.createElement('h3');
      h.textContent = rec.name || T('Untitled circuit');
      const meta = document.createElement('div');
      meta.className = 'project-meta';
      const parts = Array.isArray(rec.parts) ? rec.parts.length : 0;
      const when = rec.updatedAt ? new Date(rec.updatedAt).toLocaleDateString() : '';
      const partsText = parts === 1 ? T('{n} part', { n: parts }) : T('{n} parts', { n: parts });
      meta.textContent = partsText + (when ? ' · ' + when : '');
      info.appendChild(h);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'project-actions';
      const openBtn = document.createElement('button');
      openBtn.className = 'btn primary';
      openBtn.type = 'button';
      openBtn.textContent = T('Open');
      openBtn.addEventListener('click', () => this.openStoredProject(rec.id));
      const dupBtn = document.createElement('button');
      dupBtn.className = 'btn ghost';
      dupBtn.type = 'button';
      dupBtn.textContent = T('Duplicate');
      dupBtn.addEventListener('click', () => this.duplicateStoredProject(rec.id));
      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger';
      delBtn.type = 'button';
      delBtn.textContent = T('Delete');
      delBtn.addEventListener('click', () => this.deleteStoredProject(rec.id));
      actions.appendChild(openBtn);
      actions.appendChild(dupBtn);
      actions.appendChild(delBtn);

      card.appendChild(thumb);
      card.appendChild(info);
      card.appendChild(actions);
      return card;
    },

    openStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      store.get(id).then(
        (rec) => {
          if (!rec) {
            this.toast('That project could not be found.', 'err');
            return;
          }
          if (this.dirty) {
            const ok = global.confirm(
              T('Open this project? The current circuit changes are saved in the browser.')
            );
            if (!ok) return;
          }
          const project = this.sanitizeProject(rec);
          if (!project) {
            this.toast('That project is empty or invalid.', 'err');
            return;
          }
          this.closeModal(this.els.projectsModal);
          this.loadProject(project, { fit: true });
          this.toast(T('Opened “{name}”.', { name: project.name }));
        },
        () => this.toast('Could not open that project.', 'err')
      );
    },

    duplicateStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      store.duplicate(id).then(
        () => {
          this.renderProjects();
          this.toast('Project duplicated.');
        },
        () => this.toast('Could not duplicate that project.', 'err')
      );
    },

    deleteStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      const ok = global.confirm(T('Delete this project? This cannot be undone.'));
      if (!ok) return;
      store.remove(id).then(
        () => {
          this.renderProjects();
          this.toast('Project deleted.');
        },
        () => this.toast('Could not delete that project.', 'err')
      );
    },

    newProject() {
      if (this.dirty) {
        const ok = global.confirm(T('Start a new project? The current circuit is saved in the browser.'));
        if (!ok) return;
      }
      const fresh = this.createStarter();
      fresh.id = AC.uid('p');
      this.closeModal(this.els.projectsModal);
      this.loadProject(fresh, { fit: true });
      this.saveCurrentToLibrary();
      this.toast('New project created.');
    },

    /* ------------------------------------------- circuit inspector (T6.4) */

    openInspect() {
      this.renderInspect();
      this.openModal(this.els.inspectModal);
    },

    renderInspect() {
      if (!this.project || !AC.inspectCircuit) return;
      const data = AC.inspectCircuit(this.project);
      this._inspect = data;

      /* Warnings / checks. */
      const warnBox = this.els.inspectWarnings;
      if (warnBox) {
        warnBox.innerHTML = '';
        if (!data.warnings.length) {
          const li = document.createElement('li');
          li.className = 'ok';
          li.innerHTML = AC.icon('check') + '<span>No problems found.</span>';
          warnBox.appendChild(li);
        } else {
          data.warnings.forEach((w) => {
            const li = document.createElement('li');
            li.innerHTML = AC.icon('warning');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'inspect-warn-btn';
            btn.textContent = w.message;
            btn.addEventListener('click', () => {
              this.closeModal(this.els.inspectModal);
              if (this.canvas) this.canvas.select({ kind: 'part', id: w.partId });
              this.selectTab('props');
            });
            li.appendChild(btn);
            warnBox.appendChild(li);
          });
        }
      }

      /* Live current budget, read from the running simulator so it reflects
         the sketch's pin modes and PWM duty cycles. */
      const powerBox = this.els.inspectPower;
      if (powerBox) {
        powerBox.innerHTML = this.renderPowerBudget();
      }

      /* BOM table. */
      const bom = this.els.inspectBom;
      if (bom) {
        let html = '<thead><tr><th>Part</th><th>Qty</th><th>Values</th></tr></thead><tbody>';
        data.bom.forEach((g) => {
          const parts = Object.keys(g.values).map((k) => {
            const vals = Object.keys(g.values[k]).map((v) => v + '×' + g.values[k][v]);
            return AC.escapeHtml(k) + ': ' + AC.escapeHtml(vals.join(', '));
          });
          html +=
            '<tr><td>' +
            AC.escapeHtml(g.name) +
            '</td><td class="num">' +
            g.quantity +
            '</td><td>' +
            (parts.join('; ') || '—') +
            '</td></tr>';
        });
        html += '</tbody>';
        bom.innerHTML = html;
      }

      /* Nets. */
      const nets = this.els.inspectNets;
      if (nets) {
        let html = '';
        data.nets.forEach((n) => {
          if (!n.endpoints.length) return;
          const pins = n.endpoints.map((e) => AC.escapeHtml(e.ref + '.' + e.pinId)).join(', ');
          html +=
            '<div class="inspect-net"><span class="net-label">' +
            AC.escapeHtml(n.label) +
            '</span><span class="net-kind">' +
            AC.escapeHtml(n.kind) +
            '</span><span class="net-pins" title="' +
            pins +
            '">' +
            pins +
            '</span></div>';
        });
        nets.innerHTML = html || '<p class="projects-empty">No nets yet.</p>';
      }
      applyI18n(this.els.inspectModal);
    },

    /* A compact set of "used / limit" meters for the two real current budgets
       an Uno imposes: the ATmega328P's 200 mA chip total and the ~500 mA the
       5 V regulator/USB can supply. Values come from the live simulator. */
    renderPowerBudget() {
      const sim = this.sim;
      const misc = 'This circuit has no Arduino Uno, so it has no board-level current budget.';
      if (!sim || !sim.pinLoadCurrent) return '<p class="projects-empty">' + AC.escapeHtml(misc) + '</p>';
      const board = sim.board;
      if (!board) return '<p class="projects-empty">' + AC.escapeHtml(misc) + '</p>';
      const mode = AC.MODE_OUTPUT;
      let pinTotal = 0;
      Object.keys(sim.modes || {}).forEach((pinId) => {
        if (sim.modes[pinId] !== mode) return;
        if (sim.damagedPins && sim.damagedPins[pinId]) return;
        pinTotal += sim.pinLoadCurrent(pinId);
      });
      const rail5 = sim.railCurrent ? sim.railCurrent('5V') : 0;
      const rows = [
        {
          label: 'I/O pins total',
          used: pinTotal,
          limit: 0.2,
          unit: 'mA',
          scale: 1000,
          hint: 'ATmega328P VCC/GND limit',
        },
        {
          label: '5 V rail',
          used: rail5,
          limit: 0.5,
          unit: 'mA',
          scale: 1000,
          hint: 'regulator / USB supply',
        },
      ];
      return rows
        .map((r) => {
          const used = r.used * r.scale;
          const limit = r.limit * r.scale;
          const pct = Math.max(0, Math.min(100, (used / limit) * 100));
          const state = pct >= 100 ? 'over' : pct >= 75 ? 'warn' : 'ok';
          const fmt = used >= 1000 ? (used / 1000).toFixed(2) + ' A' : Math.round(used) + ' ' + r.unit;
          const limitFmt = limit >= 1000 ? (limit / 1000).toFixed(1) + ' A' : limit + ' ' + r.unit;
          return (
            '<div class="pb-row pb-' +
            state +
            '">' +
            '<div class="pb-head"><span class="pb-label">' +
            AC.escapeHtml(r.label) +
            '</span><span class="pb-value"><b>' +
            AC.escapeHtml(fmt) +
            '</b> / ' +
            AC.escapeHtml(limitFmt) +
            '</span></div>' +
            '<div class="pb-bar"><span style="width:' +
            pct.toFixed(1) +
            '%"></span></div>' +
            '<div class="pb-hint">' +
            AC.escapeHtml(r.hint) +
            '</div></div>'
          );
        })
        .join('');
    },

    exportBOM() {
      const data = this._inspect || (AC.inspectCircuit && AC.inspectCircuit(this.project));
      if (!data) return;
      const rows = [['part', 'quantity', 'values']];
      data.bom.forEach((g) => {
        const vals = Object.keys(g.values)
          .map((k) => k + '=' + Object.keys(g.values[k]).join('|'))
          .join('; ');
        rows.push([g.name, String(g.quantity), vals]);
      });
      const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
      this.downloadText(csv, 'bom.csv', 'text/csv');
      this.toast('BOM exported.', 'ok');
    },

    exportNetlistJSON() {
      const data = this._inspect || (AC.inspectCircuit && AC.inspectCircuit(this.project));
      if (!data) return;
      const payload = {
        type: 'circuitlab-netlist',
        version: 1,
        nets: data.nets.map((n) => ({
          label: n.label,
          kind: n.kind,
          pins: n.endpoints.map((e) => ({ ref: e.ref, part: e.partId, pin: e.pinId })),
        })),
      };
      this.downloadText(JSON.stringify(payload, null, 2), 'netlist.json', 'application/json');
      this.toast('Netlist exported.', 'ok');
    },

    /* ---------------------------------------------------- image export (P3)
       Serialise what is on screen to a standalone SVG and, from that, a PNG.
       In schematic mode the sheet is exported; otherwise the breadboard view.
       Everything is inlined (no external fonts or images) so the file opens
       in Figma, Illustrator, Inkscape or a document. */
    currentViewSvg() {
      const src = this.schematicMode ? this.canvas.layerSch : this.canvas.scene;
      if (!src) return null;
      let clone;
      if (src.tagName.toLowerCase() === 'svg') {
        clone = src.cloneNode(true);
      } else {
        /* The schematic lives in a <g>; wrap it in a fresh <svg> so the
           exported file is a complete document. */
        clone = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        clone.appendChild(src.cloneNode(true));
      }
      clone.querySelectorAll('.selection, .tooltip, .marquee, .ghost, .temp-wire').forEach((n) => n.remove());
      /* Drop the live-view transform so the exported file is unscaled. */
      clone.removeAttribute('style');
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

      /* Fit to the content rather than the viewport. Measure the *live* node:
         a cloned, detached SVG has no layout, so getBBox() returns zeros. */
      let box;
      try {
        box = src.getBBox();
      } catch (e) {
        box = null;
      }
      if (!box || !box.width || !box.height) box = null;
      const pad = 24;
      const width = box ? box.width + pad * 2 : 1200;
      const height = box ? box.height + pad * 2 : 800;
      const vb = box
        ? { x: box.x - pad, y: box.y - pad, w: width, h: height }
        : { x: 0, y: 0, w: width, h: height };
      clone.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].join(' '));
      clone.setAttribute('width', String(Math.round(vb.w)));
      clone.setAttribute('height', String(Math.round(vb.h)));

      /* Paper background so a PNG is not transparent-on-transparent. */
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', String(vb.x));
      bg.setAttribute('y', String(vb.y));
      bg.setAttribute('width', String(vb.w));
      bg.setAttribute('height', String(vb.h));
      bg.setAttribute('fill', this.schematicMode ? '#ffffff' : '#0f172a');
      clone.insertBefore(bg, clone.firstChild);

      /* Inline the sans/mono stacks: SVG has no cascade, so viewers would use
         their own serif default without this. The form-light overlay needs its
         blend mode too: outside the page there is no stylesheet, so without this
         rule the gradient would paint as a visible veil over every part rather
         than as gentle shading. */
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent =
        'text{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
        '.mono,code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}' +
        '.part-form{mix-blend-mode:soft-light}';
      clone.insertBefore(style, bg.nextSibling);

      return { svg: new XMLSerializer().serializeToString(clone), width: vb.w, height: vb.h };
    },

    exportSVG() {
      const out = this.currentViewSvg();
      if (!out) {
        this.toast('Nothing to export yet.', 'warn');
        return;
      }
      const base = (this.project.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit';
      const suffix = this.schematicMode ? 'schematic' : 'breadboard';
      this.downloadText(
        out.svg,
        (base + '-' + suffix + '.svg').replace(/\s+/g, '-').toLowerCase(),
        'image/svg+xml'
      );
      this.toast('Exported as SVG.', 'ok');
    },

    exportPNG() {
      const out = this.currentViewSvg();
      if (!out) {
        this.toast('Nothing to export yet.', 'warn');
        return;
      }
      /* Rasterise at 2x for documents without shipping a blurry image. */
      const scale = 2;
      const img = new Image();
      const blob = new Blob([out.svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(out.width * scale));
        canvas.height = Math.max(1, Math.round(out.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        try {
          const png = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          const base = (this.project.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit';
          const suffix = this.schematicMode ? 'schematic' : 'breadboard';
          a.href = png;
          a.download = (base + '-' + suffix + '.png').replace(/\s+/g, '-').toLowerCase();
          document.body.appendChild(a);
          a.click();
          a.remove();
          this.toast('Exported as PNG.', 'ok');
        } catch (e) {
          /* Tainted canvas (should not happen: no external images) or quota. */
          this.toast('Could not rasterise the image; the SVG export still works.', 'warn');
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        this.toast('Could not read the drawing; try the SVG export.', 'err');
      };
      img.src = url;
    },

    downloadText(text, filename, mime) {
      try {
        const blob = new Blob([text], { type: mime || 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch (e) {
        this.toast('Could not export that file.', 'err');
      }
    },

    /* ---------------------------------------------- context menu (T6.5a) */

    bindContextMenu() {
      const menu = this.els.contextMenu;
      const scene = document.getElementById('scene');
      if (!menu || !scene || !this.canvas) return;
      scene.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const partEl = e.target.closest ? e.target.closest('.part') : null;
        const wireEl = e.target.closest ? e.target.closest('[data-wire]') : null;
        if (partEl) this.canvas.select({ kind: 'part', id: partEl.getAttribute('data-id') });
        else if (wireEl) this.canvas.select({ kind: 'wire', id: wireEl.getAttribute('data-wire') });
        else this.canvas.select(null);
        this.showContextMenu(e.clientX, e.clientY);
      });
      document.addEventListener('pointerdown', (e) => {
        if (menu.hidden) return;
        if (!menu.contains(e.target)) this.closeContextMenu();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !menu.hidden) this.closeContextMenu();
      });
    },

    showContextMenu(x, y) {
      const menu = this.els.contextMenu;
      if (!menu) return;
      const sel = this.canvas ? this.canvas.selection : null;
      const items = [];
      if (sel && sel.kind === 'part') {
        items.push({ label: 'Rotate 90°', icon: 'rotate', run: () => this.canvas.rotateSelection() });
        items.push({ label: 'Flip horizontal', icon: 'flip', run: () => this.canvas.flipSelection('x') });
        items.push({ label: 'Flip vertical', icon: 'flip', run: () => this.canvas.flipSelection('y') });
        items.push({ label: 'Reset orientation', icon: 'rotate', run: () => this.canvas.resetOrientation() });
        items.push({ sep: true });
        items.push({ label: 'Duplicate', icon: 'copy', run: () => this.canvas.duplicateSelection() });
        items.push({ label: 'Copy', icon: 'copy', run: () => this.copySelectionToClip() });
        items.push({ sep: true });
        items.push({
          label: 'Delete',
          icon: 'trash',
          danger: true,
          run: () => this.canvas.deleteSelection(),
        });
      } else if (sel && sel.kind === 'wire') {
        items.push({ label: 'Flip elbow', icon: 'rotate', run: () => this.canvas.rotateSelection() });
        items.push({ label: 'Next colour', icon: 'palette', run: () => this.canvas.cycleWireColor() });
        items.push({
          label: 'Delete wire',
          icon: 'trash',
          danger: true,
          run: () => this.canvas.deleteSelection(),
        });
      } else {
        items.push({
          label: 'Paste',
          icon: 'copy',
          disabled: !(this.canvas && this.canvas.clipboard),
          run: () => this.pasteClipboardSelection(),
        });
      }

      menu.innerHTML = '';
      items.forEach((it) => {
        if (it.sep) {
          const sep = document.createElement('div');
          sep.className = 'ctx-sep';
          menu.appendChild(sep);
          return;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        if (it.danger) b.className = 'danger';
        if (it.disabled) b.disabled = true;
        b.innerHTML = AC.icon(it.icon || 'check') + '<span>' + AC.escapeHtml(it.label) + '</span>';
        b.addEventListener('click', () => {
          this.closeContextMenu();
          it.run();
        });
        menu.appendChild(b);
      });
      applyI18n(menu);

      menu.hidden = false;
      /* Keep the menu on screen. */
      const rect = menu.getBoundingClientRect();
      const vw = global.innerWidth || 1024;
      const vh = global.innerHeight || 768;
      const left = Math.min(x, vw - rect.width - 8);
      const top = Math.min(y, vh - rect.height - 8);
      menu.style.left = Math.max(8, left) + 'px';
      menu.style.top = Math.max(8, top) + 'px';
      const first = menu.querySelector('button');
      if (first) first.focus();
    },

    closeContextMenu() {
      if (this.els.contextMenu) this.els.contextMenu.hidden = true;
    },

    /* Register the offline service worker (T8.1) on HTTP(S) only; file:// and
       test environments are skipped. */
    registerServiceWorker() {
      try {
        if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
        if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return;
        if (navigator.webdriver) return;
        navigator.serviceWorker.register('sw.js').catch(() => null);
      } catch (e) {
        /* ignore */
      }
    },

    bindTour() {
      if (this.els.tourNext) this.els.tourNext.addEventListener('click', () => this.nextTourStep());
      if (this.els.tourSkip) this.els.tourSkip.addEventListener('click', () => this.endTour(true));
      document.addEventListener('keydown', (e) => {
        if (this.els.tourOverlay && !this.els.tourOverlay.hidden) {
          if (e.key === 'Escape') {
            e.preventDefault();
            this.endTour(true);
          }
        }
      });
      this.maybeStartTour();
    },

    copySelectionToClip() {
      if (this.canvas && this.canvas.copySelection()) this.toast('Copied.');
    },

    pasteClipboardSelection() {
      if (this.canvas && this.canvas.pasteSelection()) this.toast('Pasted.');
    },

    /* ------------------------------------------------ onboarding tour (T6.6) */

    tourSteps: [
      {
        sel: '#palettePanel',
        title: 'Add parts',
        body: 'Drag a part from the palette onto the breadboard, or press Enter on a part to add it.',
      },
      {
        sel: '#scene',
        title: 'The workbench',
        body: 'Drag parts to move them, press R to rotate, H (or Shift+H) to flip, and drag from one pin to another to wire them.',
      },
      {
        sel: '#runBtn',
        title: 'Run your sketch',
        body: 'Press Run (or Ctrl+Enter) to compile and simulate your Arduino code.',
      },
      {
        sel: '#panel-code',
        title: 'Edit the code',
        body: 'Change the sketch here. Errors are marked right on the line that failed.',
      },
      {
        sel: '.tabs',
        title: 'Panels',
        body: 'Switch between Code, Serial, and Properties. Open Settings any time with Ctrl+comma.',
      },
    ],

    startTour() {
      if (!this.els.tourOverlay) return;
      this._tourIndex = 0;
      this.els.tourOverlay.hidden = false;
      this.showTourStep(0);
      if (this.els.tourNext) this.els.tourNext.focus();
    },

    showTourStep(i) {
      const steps = this.tourSteps;
      if (i < 0 || i >= steps.length) {
        this.endTour(true);
        return;
      }
      this._tourIndex = i;
      const step = steps[i];
      const target = document.querySelector(step.sel);
      if (this.els.tourTitle) this.els.tourTitle.textContent = T(step.title);
      if (this.els.tourBody) this.els.tourBody.textContent = T(step.body);
      if (this.els.tourStep) this.els.tourStep.textContent = i + 1 + ' / ' + steps.length;
      if (this.els.tourNext) this.els.tourNext.textContent = i === steps.length - 1 ? T('Done') : T('Next');

      const spot = this.els.tourSpot;
      const card = this.els.tourCard;
      if (!target || !spot || !card) return;
      const r = target.getBoundingClientRect();
      const pad = 6;
      spot.style.top = r.top - pad + 'px';
      spot.style.left = r.left - pad + 'px';
      spot.style.width = r.width + pad * 2 + 'px';
      spot.style.height = r.height + pad * 2 + 'px';

      /* Place the card below the spotlight if there's room, else above. */
      const vw = global.innerWidth || 1024;
      const vh = global.innerHeight || 768;
      const cardW = 320;
      let left = Math.min(Math.max(12, r.left), vw - cardW - 12);
      let top = r.bottom + 14;
      if (top + 150 > vh) top = Math.max(12, r.top - 150 - 14);
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    },

    nextTourStep() {
      this.showTourStep((this._tourIndex || 0) + 1);
    },

    endTour(complete) {
      if (this.els.tourOverlay) this.els.tourOverlay.hidden = true;
      if (complete) {
        try {
          const store = getLocalStorage();
          if (store) store.setItem(TOUR_KEY, '1');
        } catch (e) {
          /* ignore */
        }
      }
    },

    maybeStartTour() {
      /* Skip during automated browser tests (navigator.webdriver) so the
         overlay never intercepts clicks in Playwright specs. */
      try {
        if (global.navigator && global.navigator.webdriver) return;
      } catch (e) {
        /* ignore */
      }
      let done = false;
      try {
        const store = getLocalStorage();
        done = !!(store && store.getItem(TOUR_KEY));
      } catch (e) {
        /* ignore */
      }
      if (!done) {
        /* Wait a beat so layout settles before measuring targets. */
        setTimeout(() => this.startTour(), 400);
      }
    },

    /* ------------------------------------------------ command palette (T6.1) */

    /* Build the flat command list for the palette. Rebuilt on open so stateful
       entries (run/stop, theme, panels) reflect the current app. */
    buildCommands() {
      const cmds = [];
      const add = (group, label, hint, icon, run) =>
        cmds.push({ group: T(group), label: T(label), hint: hint ? T(hint) : hint, icon, run });

      add('Run', this.running ? 'Stop' : 'Run sketch', 'Ctrl+Enter', this.running ? 'stop' : 'play', () =>
        this.toggleRun()
      );
      add('Run', 'Open settings', 'Ctrl+,', 'settings', () => this.openSettings());
      add('View', 'Fit canvas to view', '', 'zoom', () => this.canvas && this.canvas.fit());
      add('View', this.paletteHidden ? 'Show parts palette' : 'Hide parts palette', 'Ctrl+B', 'layout', () =>
        this.setPaletteHidden(!this.paletteHidden)
      );
      add('View', this.sideHidden ? 'Show side panel' : 'Hide side panel', 'Ctrl+J', 'layout', () =>
        this.setSideHidden(!this.sideHidden)
      );
      add('Edit', 'Rotate selection 90°', 'R', 'rotate', () => this.canvas && this.canvas.rotateSelection());
      add(
        'Edit',
        'Flip selection horizontally',
        'H',
        'flip',
        () => this.canvas && this.canvas.flipSelection('x')
      );
      add(
        'Edit',
        'Flip selection vertically',
        'Shift+H',
        'flip',
        () => this.canvas && this.canvas.flipSelection('y')
      );
      add(
        'Edit',
        'Reset part orientation',
        '',
        'rotate',
        () => this.canvas && this.canvas.resetOrientation()
      );
      add('View', 'Focus canvas layout', 'Ctrl+Shift+F', 'layout', () => this.applyLayout('focus'));
      add('View', 'Build layout', '', 'layout', () => this.applyLayout('build'));
      add('View', 'Code layout', '', 'layout', () => this.applyLayout('code'));
      add('View', 'Debug layout', '', 'layout', () => this.applyLayout('debug'));

      const themes = ['system', 'light', 'dark', 'contrast'];
      themes.forEach((t) => add('Theme', 'Theme: ' + THEME_LABELS[t], '', 'sun', () => this.setTheme(t)));
      add('Theme', 'Toggle schematic view', '', 'wire', () => this.toggleSchematic());
      add('View', 'Toggle 3D board view', '', 'chip', () => this.setBoard3D(!this.board3dActive));

      add('Project', 'Save now', 'Ctrl+S', 'save', () => this.saveNow(true));
      add('Project', 'Open project library', '', 'folder', () => this.openProjects());
      add('Project', 'New project', '', 'plus', () => this.newProject());
      add('Project', 'Clear board (remove every part and wire)', '', 'trash', () => {
        this.closeMenu();
        this.clearBoard();
      });
      add('Project', 'Inspect circuit (BOM & nets)', '', 'gauge', () => this.openInspect());
      add('Help', 'Start the guided tour', '', 'help', () => this.startTour());
      add('Project', 'Download project', '', 'download', () => this.downloadProject());
      add('Project', 'Copy share link', '', 'copy', () => this.copyShareLink());
      add('Edit', 'Tidy parts onto the board', '', 'grid', () => this.tidyParts());
      add('Project', 'Export image (SVG)', '', 'download', () => this.exportSVG());
      add('Project', 'Export image (PNG)', '', 'download', () => this.exportPNG());
      add('Project', 'Browse examples', '', 'folder', () => this.openExamples());
      add('Project', 'Open help', '?', 'help', () => this.openHelp());

      if (AC.examples && AC.examples.length) {
        AC.examples.forEach((ex) =>
          add('Examples', ex.title || ex.id, ex.badge || '', 'folder', () => this.loadExample(ex.id))
        );
      }

      const order = AC.catalogOrder || Object.keys(AC.catalog || {});
      order.forEach((type) => {
        const def = AC.catalog && AC.catalog[type];
        if (!def) return;
        add('Add part', def.name || type, '', 'plus', () => {
          this.canvas.addPart(type);
          this.closeDrawers();
          this.toast(T('Added {name}.', { name: T(def.name || type) }));
        });
      });
      return cmds;
    },

    openCommands() {
      this.closeMenu();
      this.closeThemeMenu();
      this._commands = this.buildCommands();
      if (this.els.commandInput) this.els.commandInput.value = '';
      this.renderCommands('');
      this.openModal(this.els.commandModal);
      if (this.els.commandInput && typeof this.els.commandInput.focus === 'function') {
        this.els.commandInput.focus();
      }
    },

    closeCommands() {
      this.closeModal(this.els.commandModal);
    },

    /* Filter + rank commands for a query and paint the listbox (T6.1). */
    renderCommands(query) {
      const list = this.els.commandList;
      if (!list) return;
      const all = this._commands || [];
      const q = String(query || '').trim();
      let items;
      if (!q) {
        items = all.slice(0, 40);
      } else {
        const scored = [];
        all.forEach((cmd) => {
          const s = Math.max(fuzzyScore(q, cmd.label), cmd.group ? fuzzyScore(q, cmd.group) - 50 : -1);
          if (s >= 0) scored.push({ cmd, s });
        });
        scored.sort((a, b) => b.s - a.s);
        items = scored.slice(0, 40).map((x) => x.cmd);
      }
      this._commandResults = items;
      if (!items.length) {
        list.innerHTML = '<div class="command-empty">No matching commands.</div>';
        applyI18n(list);
        return;
      }
      let html = '';
      let lastGroup = null;
      items.forEach((cmd, i) => {
        if (cmd.group !== lastGroup) {
          html += '<div class="command-group-label">' + AC.escapeHtml(cmd.group) + '</div>';
          lastGroup = cmd.group;
        }
        html +=
          '<div class="command-item" role="option" id="command-opt-' +
          i +
          '" data-index="' +
          i +
          '" aria-selected="true">' +
          AC.icon(cmd.icon || 'check') +
          '<span class="command-item-label">' +
          AC.escapeHtml(cmd.label) +
          '</span>' +
          (cmd.hint ? '<span class="command-item-hint">' + AC.escapeHtml(cmd.hint) + '</span>' : '') +
          '</div>';
      });
      list.innerHTML = html;
      applyI18n(list);
      this._commandIndex = 0;
      this.highlightCommand(0);
    },

    highlightCommand(index) {
      const items = this.els.commandList ? this.els.commandList.querySelectorAll('.command-item') : [];
      if (!items.length) return;
      const n = items.length;
      const i = ((index % n) + n) % n;
      this._commandIndex = i;
      items.forEach((el, idx) => el.setAttribute('aria-selected', idx === i ? 'true' : 'false'));
      const active = items[i];
      if (active && typeof active.scrollIntoView === 'function') {
        active.scrollIntoView({ block: 'nearest' });
      }
    },

    moveCommand(delta) {
      const results = this._commandResults || [];
      if (!results.length) return;
      this.highlightCommand((this._commandIndex || 0) + delta);
    },

    runCommandAt(index) {
      const results = this._commandResults || [];
      const cmd = results[index != null ? index : this._commandIndex];
      if (!cmd) return;
      this.closeCommands();
      try {
        cmd.run();
      } catch (e) {
        this.toast('That command failed.', 'err');
      }
    },

    onCommandKeyDown(e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveCommand(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.moveCommand(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.runCommandAt();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeCommands();
      }
    },

    /* Show one settings section and keep the nav tablist in sync. Returns the
       resolved section id so callers can deep-link safely. */
    selectSettingsSection(name) {
      const id = normalizeSettingsSection(name);
      (this.els.settingsTabs || []).forEach((tab) => {
        const active = tab.getAttribute('data-section') === id;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      });
      (this.els.settingsSections || []).forEach((section) => {
        section.classList.toggle('active', section.getAttribute('data-section') === id);
      });
      return id;
    },

    /* Arrow/Home/End navigation across the settings nav (T5.1), matching the
       side-panel tablist: moving focus also selects the section. */
    onSettingsNavKeyDown(e) {
      const tabs = this.els.settingsTabs || [];
      const current = tabs.indexOf(document.activeElement);
      const next = nextTabIndex(current, tabs.length, e.key);
      if (next < 0) return;
      e.preventDefault();
      const target = tabs[next];
      if (!target) return;
      this.selectSettingsSection(target.getAttribute('data-section'));
      target.focus();
    },

    /* Restore every setting to its default and re-apply the ones already wired
       to the UI. T5.2/T5.5 extend this as sections gain controls. */
    resetSettings() {
      const defaults = sanitizeSettings({});
      this.settings = defaults;
      this.speed = defaults.speed;
      this.muted = defaults.muted;
      this.paletteWidth = clampPanelWidth('palette', defaults.paletteWidth);
      this.sideWidth = clampPanelWidth('side', defaults.sideWidth);
      this.paletteHidden = defaults.paletteHidden;
      this.sideHidden = defaults.sideHidden;
      this.layout = defaults.layout;
      this.schematicMode = defaults.schematic;
      this.audio.setMuted(this.muted);
      if (this.els.speedSelect) this.els.speedSelect.value = String(this.speed);
      if (this.els.muteLabel)
        this.els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
      if (this.els.muteWave) this.els.muteWave.style.display = this.muted ? 'none' : '';
      this.applyDensity(defaults.density);
      this.applyTheme(defaults.theme);
      this.applyEditorTheme(defaults.editorTheme);
      /* T5.2: re-apply every section that now has controls. */
      this.applyReduceMotion(defaults.reduceMotion);
      this.applyGrid(defaults.grid);
      this.applyMat(defaults.mat);
      this.applyEditorFont(defaults.editorFont);
      this.applyWordWrap(defaults.wordWrap);
      this.applyLineNumbers(defaults.lineNumbers);
      this.applyTabSize(defaults.tabSize);
      this.applyVolume(defaults.volume);
      this.applyPauseOnError(defaults.pauseOnError);
      this.applyShowClock(defaults.showClock);
      this.applyShowPinStates(defaults.showPinStates);
      this.applySnap(defaults.snap);
      this.applyAutoColorWires(defaults.autoColorWires);
      this.applyShowPinLabels(defaults.showPinLabels);
      this.applyPerformanceMode(defaults.performanceMode);
      this.applyAutosave(defaults.autosave);
      this.applyAutosaveDelay(defaults.autosaveDelay);
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();
      this.selectTab(defaults.tab);
      this.applyPanelVisibility();
      this.applyPanelWidths();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.syncSettingsUi();
      this.saveNow(false);
      this.toast('Settings reset to defaults.', 'ok');
    },

    closeMenu() {
      this.els.menu.classList.remove('open');
    },

    openThemeMenu(open) {
      const els = this.els;
      if (!els || !els.themeMenu) return;
      const isOpen = open != null ? !!open : !els.themeMenu.classList.contains('open');
      if (isOpen) this.closeMenu();
      els.themeMenu.classList.toggle('open', isOpen);
      if (els.themeBtn) els.themeBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (isOpen) {
        const checked = els.themeMenu.querySelector('[data-theme-value][aria-checked="true"]');
        if (checked && typeof checked.focus === 'function') checked.focus();
      }
    },

    closeThemeMenu() {
      const els = this.els;
      if (!els || !els.themeMenu) return;
      els.themeMenu.classList.remove('open');
      if (els.themeBtn) els.themeBtn.setAttribute('aria-expanded', 'false');
    },

    applyDensity(density) {
      const value = asEnum(
        density != null ? density : this.settings && this.settings.density,
        DENSITY_VALUES,
        'comfortable'
      );
      if (this.settings) this.settings.density = value;
      if (typeof document === 'undefined' || !document.documentElement) return;
      document.documentElement.setAttribute('data-density', value);
    },

    systemPrefersDark() {
      try {
        const mqFn = typeof matchMedia === 'function' ? matchMedia : global.matchMedia;
        if (typeof mqFn !== 'function') return false;
        const mq = mqFn('(prefers-color-scheme: dark)');
        return !!(mq && mq.matches);
      } catch (e) {
        return false;
      }
    },

    /* ------------------------------------------------------ 3D board view */

    isDarkTheme() {
      const attr = document.documentElement && document.documentElement.getAttribute('data-theme');
      return attr === 'dark' || attr === 'contrast';
    },

    /* Create the Three.js viewer on first use (keeps startup light and means
       WebGL is only requested when someone opens the 3D view). */
    ensureBoard3D() {
      if (this.board3d || this.board3dFailed) return this.board3d || null;
      const els = this.els || {};
      const AC3 = AC.Arduino3D;
      if (!AC3 || !els.board3dCanvas) {
        this.board3dFailed = true;
        this.showBoard3DFatal('3D module did not load');
        return null;
      }
      try {
        this.board3d = new AC3.Viewer(els.board3dCanvas, {
          tip: els.board3dTip,
          dark: this.isDarkTheme(),
          formatPin: (pin) => this.format3DPin(pin),
          onFatal: (msg) => this.showBoard3DFatal(msg),
        });
        if (this.board3d.failed) {
          this.board3dFailed = true;
          return null;
        }
        this._b3dMarkers = false;
        this._b3dSpin = false;
        this.board3d.setMarkers(false);
        this.board3d.setAutoRotate(false);
        this.board3d.setTheme(this.isDarkTheme() ? 'dark' : 'light');
        if (els.board3dFatal) els.board3dFatal.hidden = true;
        this.syncBoard3DButtons();
        this.updateBoard3DMeta();
      } catch (err) {
        this.board3dFailed = true;
        this.showBoard3DFatal(err && err.message ? err.message : String(err));
        return null;
      }
      return this.board3d;
    },

    showBoard3DFatal(msg) {
      const els = this.els || {};
      if (els.board3dFatal) els.board3dFatal.hidden = false;
      if (els.board3dFatalMsg) {
        els.board3dFatalMsg.textContent = T('WebGL is not available in this window: {msg}', {
          msg: msg || '',
        });
      }
    },

    format3DPin(pin) {
      const labels = {
        digital: 'Digital',
        pwm: 'PWM',
        analog: 'Analog',
        power: 'Power',
        ground: 'Ground',
        other: 'Reference',
      };
      return pin.name + ' · ' + T(labels[pin.kind] || 'Digital');
    },

    updateBoard3DMeta() {
      const els = this.els || {};
      if (!els.board3dMeta) return;
      const b = (AC.Arduino3D && AC.Arduino3D.BOARD) || { W: 68.6, D: 53.4, T: 1.6 };
      const pins = (AC.Arduino3D && AC.Arduino3D.PINS && AC.Arduino3D.PINS.length) || 28;
      els.board3dMeta.textContent = T('{w} × {d} × {t} mm · {n} pins', {
        w: b.W,
        d: b.D,
        t: b.T,
        n: pins,
      });
    },

    syncBoard3DButtons() {
      const els = this.els || {};
      if (els.board3dBtn) {
        els.board3dBtn.setAttribute('aria-pressed', this.board3dActive ? 'true' : 'false');
        els.board3dBtn.classList.toggle('active', !!this.board3dActive);
      }
      if (els.b3dMarkers) {
        els.b3dMarkers.setAttribute('aria-pressed', this._b3dMarkers !== false ? 'true' : 'false');
      }
      if (els.b3dSpin) els.b3dSpin.setAttribute('aria-pressed', this._b3dSpin ? 'true' : 'false');
    },

    toggleBoard3DMarkers() {
      this._b3dMarkers = !(this._b3dMarkers !== false);
      if (this.board3d && !this.board3d.failed) this.board3d.setMarkers(this._b3dMarkers);
      this.syncBoard3DButtons();
    },

    toggleBoard3DSpin() {
      this._b3dSpin = !this._b3dSpin;
      if (this.board3d && !this.board3d.failed) this.board3d.setAutoRotate(this._b3dSpin);
      this.syncBoard3DButtons();
    },

    /* Show/hide the interactive 3D Arduino Uno in the stage. */
    setBoard3D(on) {
      const next = !!on;
      if (next) {
        const viewer = this.ensureBoard3D();
        if (!viewer) {
          this.board3dActive = true;
          if (this.els.stage) this.els.stage.classList.add('board3d-mode');
          if (this.els.board3d) this.els.board3d.hidden = false;
          this.syncBoard3DButtons();
          return false;
        }
      }
      this.board3dActive = next;
      if (this.els.stage) this.els.stage.classList.toggle('board3d-mode', next);
      if (this.els.board3d) this.els.board3d.hidden = !next;
      if (this.board3d && !this.board3d.failed) {
        this.board3d.setVisible(next);
        if (next) {
          this.board3d.setTheme(this.isDarkTheme() ? 'dark' : 'light');
          this.board3d.resize();
          this.board3d.updateLive(this.board3DLiveState());
        } else {
          this._b3dSpin = false;
          this.board3d.setAutoRotate(false);
        }
      }
      this.syncBoard3DButtons();
      return true;
    },

    syncBoard3DTheme() {
      if (this.board3d && !this.board3d.failed) {
        this.board3d.setTheme(this.isDarkTheme() ? 'dark' : 'light');
      }
    },

    /* Pin levels for the 3D model, read from the live simulator. */
    board3DLiveState() {
      const part = this.project && this.project.parts.find((p) => p.type === 'arduino-uno');
      const pins = {};
      if (!part || !this.sim) return { power: false, pins };
      const list = (AC.Arduino3D && AC.Arduino3D.PINS) || [];
      const sim = this.sim;
      const running = !!this.running;
      const MODE_OUTPUT = 1;
      for (let i = 0; i < list.length; i++) {
        const pin = list[i];
        const id = pin.runtimeId;
        let level = 0;
        if (id === '5V' || id === 'IOREF' || id === 'VIN' || id === 'RESET') level = 255;
        else if (id === '3V3') level = 178;
        else if (pin.kind === 'ground') level = 0;
        else if (running && (pin.kind === 'digital' || pin.kind === 'pwm' || pin.kind === 'analog')) {
          if (sim.modes && sim.modes[id] === MODE_OUTPUT) {
            level = sim.outputs && sim.outputs[id] != null ? sim.outputs[id] : 0;
          } else {
            let lv = -1;
            try {
              lv = sim.netLevel(part, id);
            } catch (e) {
              lv = -1;
            }
            level = lv > 0 ? lv : 0;
          }
        }
        pins[id] = Math.max(0, Math.min(255, Math.round(level)));
      }
      return { power: true, pins };
    },

    applyTheme(theme) {
      const mode = asEnum(
        theme != null ? theme : this.settings && this.settings.theme,
        THEME_VALUES,
        'system'
      );
      if (this.settings) this.settings.theme = mode;
      const resolved = resolveTheme(mode, this.systemPrefersDark());
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-theme', resolved);
      }
      this.bindThemeMedia(mode);
      this.syncThemeControls();
      this.applyEditorTheme();
      this.syncBoard3DTheme();
    },

    themeMode() {
      return asEnum(this.settings && this.settings.theme, THEME_VALUES, 'system');
    },

    /* Reflect the current mode in the topbar button and the theme menu (T3.3). */
    syncThemeControls() {
      const els = this.els;
      if (!els || !els.themeBtn) return;
      const mode = this.themeMode();
      const label = THEME_LABELS[mode] || THEME_LABELS.system;
      els.themeBtn.dataset.mode = mode;
      els.themeBtn.setAttribute('title', T('Theme: {name}', { name: T(label) }));
      els.themeBtn.setAttribute('aria-label', T('Theme: {name} — choose a theme', { name: T(label) }));
      if (els.themeMenu) {
        const options = els.themeMenu.querySelectorAll('[data-theme-value]');
        for (let i = 0; i < options.length; i++) {
          const value = options[i].getAttribute('data-theme-value');
          options[i].setAttribute('aria-checked', value === mode ? 'true' : 'false');
        }
      }
    },

    /* Public entry point, reused by the settings dialog (T5.2) and command palette (T6.1). */
    setTheme(theme, announce) {
      const mode = asEnum(theme, THEME_VALUES, 'system');
      this.applyTheme(mode);
      this.scheduleSave();
      if (announce) this.toast(T('Theme: {name}', { name: T(THEME_LABELS[mode] || mode) }));
    },

    /* Independent editor theme (T3.5): `auto` follows the resolved app theme. */
    resolveEditorTheme(editorTheme) {
      const mode = asEnum(
        editorTheme != null ? editorTheme : this.settings && this.settings.editorTheme,
        EDITOR_THEME_VALUES,
        'auto'
      );
      if (mode === 'dark' || mode === 'light') return mode;
      const app = resolveTheme(this.themeMode(), this.systemPrefersDark());
      return app === 'dark' || app === 'contrast' ? 'dark' : 'light';
    },

    applyEditorTheme(editorTheme) {
      const mode = asEnum(
        editorTheme != null ? editorTheme : this.settings && this.settings.editorTheme,
        EDITOR_THEME_VALUES,
        'auto'
      );
      if (this.settings) this.settings.editorTheme = mode;
      const resolved = this.resolveEditorTheme(mode);
      if (this.els && this.els.editorWrap && this.els.editorWrap.classList) {
        this.els.editorWrap.classList.toggle('editor-dark', resolved === 'dark');
      }
      return resolved;
    },

    /* Public entry point, reused by the settings dialog (T5.2b). */
    setEditorTheme(editorTheme) {
      this.applyEditorTheme(editorTheme);
      this.scheduleSave();
    },

    /* ------------------------------------------------ settings sections (T5.2)
       Every control applies immediately: the apply* method updates the live
       UI, the set* entry point also persists. Keeping them separate lets the
       constructor/reset apply values without writing storage on every boot. */

    setSetting(key, value) {
      if (!this.settings) this.settings = sanitizeSettings({});
      this.settings[key] = value;
      this.scheduleSave();
      return value;
    },

    applyReduceMotion(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.reduceMotion, false);
      if (this.settings) this.settings.reduceMotion = value;
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-reduce-motion', value ? 'true' : 'false');
      }
    },

    setReduceMotion(on) {
      this.applyReduceMotion(on);
      this.scheduleSave();
    },

    applyGrid(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.grid, true);
      if (this.settings) this.settings.grid = value;
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-grid', value ? 'on' : 'off');
      }
    },

    setGrid(on) {
      this.applyGrid(on);
      this.scheduleSave();
    },

    applyMat(mat) {
      const value = asEnum(mat != null ? mat : this.settings && this.settings.mat, MAT_VALUES, 'light');
      if (this.settings) this.settings.mat = value;
      if (this.els && this.els.stage && this.els.stage.classList) {
        this.els.stage.classList.toggle('mat-dim', value === 'dim');
      }
    },

    setMat(mat) {
      this.applyMat(mat);
      this.scheduleSave();
    },

    /* Language selection (T6.7): English, French and Arabic. Arabic also
       switches the document to right-to-left. */
    applyLanguage(lang) {
      const value = lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr' : 'en';
      if (this.settings) this.settings.language = value;
      if (AC.i18n) {
        AC.i18n.setLanguage(value);
        AC.i18n.apply(document);
      }
      if (document.documentElement) {
        document.documentElement.setAttribute('lang', value);
        document.documentElement.setAttribute('dir', value === 'ar' ? 'rtl' : 'ltr');
      }
      this.refreshLocalisedUi();
    },

    /* Re-render the labels the DOM pass cannot reach on its own (text written
       by JS, rendered lists, the theme button title). */
    refreshLocalisedUi() {
      const els = this.els || {};
      if (els.muteLabel) els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
      if (els.runLabel) els.runLabel.textContent = T(this.running ? 'Stop' : 'Run');
      if (els.saveState && !this.dirty) els.saveState.textContent = T('Saved');
      if (els.schematicLabel)
        els.schematicLabel.textContent = T(this.schematicMode ? 'Breadboard' : 'Schematic');
      this.syncThemeControls();
      if (els.paletteList) this.buildPalette(els.partsSearch ? els.partsSearch.value : '');
      if (els.exampleGrid) this.buildExamples();
      this.updateProjectMeta();
      this.updatePartsCount();
      if (this.project) this.applyCodeModeUI(false);
      if (this.scratchUI && this.project && this.project.lang === 'scratch') this.scratchUI.renderAll();
      this.updateCodeStatus();
      this.updateBoard3DMeta();
      if (this._statusKey) this.updateStatus(this._statusKey, this._statusLine || 0);
      if (els.serialOut && els.serialOut.querySelector('.serial-placeholder')) {
        els.serialOut.innerHTML = '';
        this.renderSerial();
      }
      if (this.activeTab === 'props') this.renderProps();
      if (els.tourOverlay && !els.tourOverlay.hidden) this.showTourStep(this._tourIndex || 0);
    },

    setLanguage(lang) {
      this.applyLanguage(lang);
      this.scheduleSave();
    },

    /* Performance mode (T7.4): trims smoke/embers, glow and shadows. */
    applyPerformanceMode(on) {
      const value = on === true;
      if (this.settings) this.settings.performanceMode = value;
      if (document.documentElement) {
        document.documentElement.setAttribute('data-perf', value ? 'true' : 'false');
      }
    },

    setPerformanceMode(on) {
      this.applyPerformanceMode(on);
      this.scheduleSave();
    },

    /* Editor font size in px, applied through the --editor-font-size token. */
    applyEditorFont(px) {
      const value = asNum(px != null ? px : this.settings && this.settings.editorFont, 12.5, 11, 18);
      if (this.settings) this.settings.editorFont = value;
      if (this.els && this.els.editorEl && this.els.editorEl.style) {
        this.els.editorEl.style.setProperty('--editor-font-size', value + 'px');
      }
    },

    setEditorFont(px) {
      this.applyEditorFont(px);
      this.scheduleSave();
    },

    applyWordWrap(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.wordWrap, false);
      if (this.settings) this.settings.wordWrap = value;
      if (this.els && this.els.editorEl && this.els.editorEl.classList) {
        this.els.editorEl.classList.toggle('wrap', value);
      }
      if (this.els && this.els.codeInput) this.els.codeInput.setAttribute('wrap', value ? 'soft' : 'off');
    },

    setWordWrap(on) {
      this.applyWordWrap(on);
      this.scheduleSave();
    },

    applyLineNumbers(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.lineNumbers, true);
      if (this.settings) this.settings.lineNumbers = value;
      if (this.els && this.els.editorEl && this.els.editorEl.classList) {
        this.els.editorEl.classList.toggle('no-gutter', !value);
      }
    },

    setLineNumbers(on) {
      this.applyLineNumbers(on);
      this.scheduleSave();
    },

    applyTabSize(size) {
      const value = Math.round(asNum(size != null ? size : this.settings && this.settings.tabSize, 2, 2, 4));
      if (this.settings) this.settings.tabSize = value;
      if (this.editor) this.editor.setTabSize(value);
    },

    setTabSize(size) {
      this.applyTabSize(size);
      this.scheduleSave();
    },

    applyVolume(volume) {
      const value = asNum(volume != null ? volume : this.settings && this.settings.volume, 60, 0, 100);
      if (this.settings) this.settings.volume = value;
      if (this.audio) this.audio.setVolume(value);
    },

    setVolume(volume) {
      this.applyVolume(volume);
      this.scheduleSave();
    },

    /* Default speed for the next run; the topbar selector stays the live
       control while the simulation is running. */
    applySpeed(speed) {
      const value = asNum(
        speed != null ? speed : this.settings && this.settings.speed,
        1,
        SPEED_MIN,
        SPEED_MAX
      );
      if (this.settings) this.settings.speed = value;
      this.speed = value;
      if (this.els && this.els.speedSelect) this.els.speedSelect.value = String(value);
    },

    setSpeed(speed) {
      this.applySpeed(speed);
      this.scheduleSave();
    },

    applyPauseOnError(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.pauseOnError, false);
      if (this.settings) this.settings.pauseOnError = value;
    },

    setPauseOnError(on) {
      this.applyPauseOnError(on);
      this.scheduleSave();
    },

    applyShowClock(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.showClock, true);
      if (this.settings) this.settings.showClock = value;
      if (this.els && this.els.clockText) this.els.clockText.hidden = !value;
    },

    setShowClock(on) {
      this.applyShowClock(on);
      this.scheduleSave();
    },

    applyShowPinStates(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.showPinStates, true);
      if (this.settings) this.settings.showPinStates = value;
      if (this.canvas) this.canvas.setShowPinStates(value);
    },

    setShowPinStates(on) {
      this.applyShowPinStates(on);
      this.scheduleSave();
    },

    applySnap(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.snap, true);
      if (this.settings) this.settings.snap = value;
      if (this.canvas) this.canvas.setSnap(value);
    },

    setSnap(on) {
      this.applySnap(on);
      this.scheduleSave();
    },

    applyAutoColorWires(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.autoColorWires, true);
      if (this.settings) this.settings.autoColorWires = value;
      if (this.canvas) this.canvas.setAutoColorWires(value);
    },

    setAutoColorWires(on) {
      this.applyAutoColorWires(on);
      this.scheduleSave();
    },

    applyShowPinLabels(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.showPinLabels, false);
      if (this.settings) this.settings.showPinLabels = value;
      if (this.canvas) this.canvas.setShowPinLabels(value);
    },

    setShowPinLabels(on) {
      this.applyShowPinLabels(on);
      this.scheduleSave();
    },

    /* Wire style is the same flag as the topbar Schematic toggle (T5.2d). */
    setWireStyle(style) {
      this.schematicMode = style === 'schematic';
      if (this.settings) this.settings.schematic = this.schematicMode;
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();
      this.syncSettingsUi();
      this.scheduleSave();
    },

    applyAutosave(on) {
      const value = asBool(on != null ? on : this.settings && this.settings.autosave, true);
      if (this.settings) this.settings.autosave = value;
      /* Turning autosave back on after editing catches up with the current state. */
      if (value && this.dirty) this.scheduleSave();
    },

    setAutosave(on) {
      this.applyAutosave(on);
      this.scheduleSave();
    },

    applyAutosaveDelay(ms) {
      const value =
        Math.round(
          asNum(ms != null ? ms : this.settings && this.settings.autosaveDelay, 700, 300, 3000) / 100
        ) * 100;
      if (this.settings) this.settings.autosaveDelay = value;
      this._saveDebounced = null;
      return value;
    },

    setAutosaveDelay(ms) {
      const value = this.applyAutosaveDelay(ms);
      if (this.els && this.els.setAutosaveDelayOut) this.els.setAutosaveDelayOut.textContent = value + ' ms';
      this.scheduleSave();
    },

    /* Mirror the live state into the dialog inputs. Called when the dialog
       opens and after programmatic changes so the two never disagree. */
    syncSettingsUi() {
      const els = this.els;
      const s = this.currentSettings();
      if (!els || !s) return;
      const setChecked = (el, value) => {
        if (el) el.checked = !!value;
      };
      const setValue = (el, value) => {
        if (el) el.value = String(value);
      };
      /* Project section (T5.4) reflects the current project object. */
      const p = this.project;
      if (els.setProjectName) els.setProjectName.value = p ? p.name || '' : '';
      if (els.setProjectDescription) els.setProjectDescription.value = p ? p.description || '' : '';
      if (els.setProjectBoard) els.setProjectBoard.value = (p && p.board) || 'arduino-uno';
      if (els.setProjectBaud) els.setProjectBaud.value = String((p && p.baud) || 9600);
      if (els.setProjectTags) els.setProjectTags.value = p && Array.isArray(p.tags) ? p.tags.join(', ') : '';
      setValue(els.setTheme, s.theme);
      setValue(els.setDensity, s.density);
      setChecked(els.setReduceMotion, s.reduceMotion);
      setChecked(els.setGrid, s.grid);
      setValue(els.setMat, s.mat);
      if (els.setLanguage) setValue(els.setLanguage, s.language);
      setValue(els.setEditorFont, s.editorFont);
      if (els.setEditorFontOut) els.setEditorFontOut.textContent = s.editorFont + ' px';
      setValue(els.setTabSize, s.tabSize);
      setChecked(els.setWordWrap, s.wordWrap);
      setValue(els.setEditorTheme, s.editorTheme);
      setChecked(els.setLineNumbers, s.lineNumbers);
      setValue(els.setSpeed, s.speed);
      setValue(els.setVolume, s.volume);
      if (els.setVolumeOut) els.setVolumeOut.textContent = s.volume + '%';
      setChecked(els.setPauseOnError, s.pauseOnError);
      setChecked(els.setShowClock, s.showClock);
      setChecked(els.setShowPinStates, s.showPinStates);
      setChecked(els.setPerformanceMode, s.performanceMode);
      setChecked(els.setSnap, s.snap);
      setValue(els.setWireStyle, s.schematic ? 'schematic' : 'jumper');
      setChecked(els.setAutoColorWires, s.autoColorWires);
      setChecked(els.setShowPinLabels, s.showPinLabels);
      setValue(els.setPaletteWidth, Math.round(this.paletteWidth));
      if (els.setPaletteWidthOut) els.setPaletteWidthOut.textContent = Math.round(this.paletteWidth) + ' px';
      setValue(els.setSideWidth, Math.round(this.sideWidth));
      if (els.setSideWidthOut) els.setSideWidthOut.textContent = Math.round(this.sideWidth) + ' px';
      setChecked(els.setAutosave, s.autosave);
      setValue(els.setAutosaveDelay, s.autosaveDelay);
      if (els.setAutosaveDelayOut) els.setAutosaveDelayOut.textContent = s.autosaveDelay + ' ms';
    },

    /* Wire every settings control to its setter (T5.2). Kept in one place so
       the dialog stays declarative in index.html. */
    bindSettingsControls() {
      const els = this.els;
      const on = (el, type, handler) => {
        if (el) el.addEventListener(type, handler);
      };
      const toggle = (el, fn) => {
        on(el, 'change', () => fn(el.checked));
      };

      on(els.setTheme, 'change', () => this.setTheme(els.setTheme.value));
      /* Project metadata (T5.4): edits write straight to the project. */
      on(els.setProjectName, 'input', () => this.setProjectField('name', els.setProjectName.value));
      on(els.setProjectDescription, 'input', () =>
        this.setProjectField('description', els.setProjectDescription.value)
      );
      on(els.setProjectBoard, 'change', () => this.setProjectField('board', els.setProjectBoard.value));
      on(els.setProjectBaud, 'change', () => this.setProjectField('baud', Number(els.setProjectBaud.value)));
      on(els.setProjectTags, 'change', () => this.setProjectField('tags', els.setProjectTags.value));
      on(els.setDensity, 'change', () => {
        this.applyDensity(els.setDensity.value);
        this.scheduleSave();
      });
      toggle(els.setReduceMotion, (v) => this.setReduceMotion(v));
      toggle(els.setGrid, (v) => this.setGrid(v));
      on(els.setMat, 'change', () => this.setMat(els.setMat.value));
      on(els.setLanguage, 'change', () => this.setLanguage(els.setLanguage.value));

      on(els.setEditorFont, 'input', () => {
        const v = Number(els.setEditorFont.value);
        this.applyEditorFont(v);
        if (els.setEditorFontOut) els.setEditorFontOut.textContent = v + ' px';
      });
      on(els.setEditorFont, 'change', () => this.setEditorFont(Number(els.setEditorFont.value)));
      on(els.setTabSize, 'change', () => this.setTabSize(Number(els.setTabSize.value)));
      toggle(els.setWordWrap, (v) => this.setWordWrap(v));
      on(els.setEditorTheme, 'change', () => this.setEditorTheme(els.setEditorTheme.value));
      toggle(els.setLineNumbers, (v) => this.setLineNumbers(v));

      on(els.setSpeed, 'change', () => this.setSpeed(Number(els.setSpeed.value)));
      on(els.setVolume, 'input', () => {
        const v = Number(els.setVolume.value);
        this.applyVolume(v);
        if (els.setVolumeOut) els.setVolumeOut.textContent = v + '%';
      });
      on(els.setVolume, 'change', () => this.setVolume(Number(els.setVolume.value)));
      toggle(els.setPauseOnError, (v) => this.setPauseOnError(v));
      toggle(els.setShowClock, (v) => this.setShowClock(v));
      toggle(els.setShowPinStates, (v) => this.setShowPinStates(v));
      toggle(els.setPerformanceMode, (v) => this.setPerformanceMode(v));

      toggle(els.setSnap, (v) => this.setSnap(v));
      on(els.setWireStyle, 'change', () => this.setWireStyle(els.setWireStyle.value));
      toggle(els.setAutoColorWires, (v) => this.setAutoColorWires(v));
      toggle(els.setShowPinLabels, (v) => this.setShowPinLabels(v));

      on(els.setPaletteWidth, 'input', () => {
        const w = Number(els.setPaletteWidth.value);
        this.paletteWidth = clampPanelWidth('palette', w);
        if (els.setPaletteWidthOut)
          els.setPaletteWidthOut.textContent = Math.round(this.paletteWidth) + ' px';
        this.applyPanelWidths();
      });
      on(els.setPaletteWidth, 'change', () => {
        this.paletteWidth = clampPanelWidth('palette', Number(els.setPaletteWidth.value));
        this.applyPanelWidths();
        this.scheduleSave();
      });
      on(els.setSideWidth, 'input', () => {
        const w = Number(els.setSideWidth.value);
        this.sideWidth = clampPanelWidth('side', w);
        if (els.setSideWidthOut) els.setSideWidthOut.textContent = Math.round(this.sideWidth) + ' px';
        this.applyPanelWidths();
      });
      on(els.setSideWidth, 'change', () => {
        this.sideWidth = clampPanelWidth('side', Number(els.setSideWidth.value));
        this.applyPanelWidths();
        this.scheduleSave();
      });
      on(els.setResetLayout, 'click', () => this.resetLayout());

      toggle(els.setAutosave, (v) => this.setAutosave(v));
      on(els.setAutosaveDelay, 'input', () => {
        if (els.setAutosaveDelayOut) els.setAutosaveDelayOut.textContent = els.setAutosaveDelay.value + ' ms';
      });
      on(els.setAutosaveDelay, 'change', () => this.setAutosaveDelay(Number(els.setAutosaveDelay.value)));
      on(els.setClearProject, 'click', () => this.clearAutosavedProject());
      on(els.setExportSettings, 'click', () => this.exportSettings());
      on(els.setImportSettings, 'click', () => this.importSettings());
      on(els.setImportFile, 'change', () => this.handleSettingsFile(els.setImportFile));
    },

    /* Panels section: restore default widths, visibility, and layout (T5.2e). */ resetLayout() {
      this.paletteWidth = PANEL_LIMITS.palette.def;
      this.sideWidth = PANEL_LIMITS.side.def;
      this.paletteHidden = false;
      this.sideHidden = false;
      this.layout = 'build';
      this.applyPanelVisibility();
      this.applyPanelWidths();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.syncSettingsUi();
      this.scheduleSave();
      this.toast('Layout reset.', 'ok');
    },

    /* Storage section: remove the autosaved project but keep preferences. */
    /* Storage section: remove the autosaved project but keep preferences. */
    /* Export the current settings as a JSON file (T5.5). */
    exportSettings() {
      const payload = {
        type: 'circuitlab-settings',
        version: SETTINGS_VERSION,
        settings: this.currentSettings(),
      };
      try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'circuitlab-settings.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        this.toast('Settings exported.', 'ok');
      } catch (e) {
        this.toast('Could not export settings.', 'err');
      }
    },

    /* Open the hidden file input so the user can pick a settings file (T5.5). */
    importSettings() {
      if (this.els.setImportFile) {
        this.els.setImportFile.value = '';
        this.els.setImportFile.click();
      }
    },

    handleSettingsFile(input) {
      if (!input || !input.files || !input.files[0]) return;
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        let data;
        try {
          data = JSON.parse(String(reader.result));
        } catch (e) {
          this.toast('That file is not valid JSON.', 'err');
          return;
        }
        this.applyImportedSettings(data);
      };
      reader.onerror = () => this.toast('Could not read that file.', 'err');
      reader.readAsText(file);
    },

    /* Validate and apply imported settings, then persist them (T5.5). */
    applyImportedSettings(raw) {
      const result = validateSettingsExport(raw);
      if (!result.ok) {
        this.toast('That file is not a CircuitLab settings file.', 'err');
        return;
      }
      this.applySettingsObject(result.settings);
      this.saveNow(false);
      this.toast('Settings imported.', 'ok');
    },

    /* Apply a whole settings object to the live app (used by import + reset). */
    applySettingsObject(s) {
      this.settings = sanitizeSettings(s);
      const d = this.settings;
      this.speed = d.speed;
      this.muted = d.muted;
      this.paletteWidth = clampPanelWidth('palette', d.paletteWidth);
      this.sideWidth = clampPanelWidth('side', d.sideWidth);
      this.paletteHidden = d.paletteHidden;
      this.sideHidden = d.sideHidden;
      this.layout = d.layout;
      this.schematicMode = d.schematic;
      this.audio.setMuted(this.muted);
      if (this.els.speedSelect) this.els.speedSelect.value = String(this.speed);
      if (this.els.muteLabel)
        this.els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
      if (this.els.muteWave) this.els.muteWave.style.display = this.muted ? 'none' : '';
      this.applyDensity(d.density);
      this.applyTheme(d.theme);
      this.applyEditorTheme(d.editorTheme);
      this.applyReduceMotion(d.reduceMotion);
      this.applyGrid(d.grid);
      this.applyMat(d.mat);
      this.applyEditorFont(d.editorFont);
      this.applyWordWrap(d.wordWrap);
      this.applyLineNumbers(d.lineNumbers);
      this.applyTabSize(d.tabSize);
      this.applyVolume(d.volume);
      this.applyPauseOnError(d.pauseOnError);
      this.applyShowClock(d.showClock);
      this.applyShowPinStates(d.showPinStates);
      this.applySnap(d.snap);
      this.applyAutoColorWires(d.autoColorWires);
      this.applyShowPinLabels(d.showPinLabels);
      this.applyAutosave(d.autosave);
      this.applyPerformanceMode(d.performanceMode);
      this.applyAutosaveDelay(d.autosaveDelay);
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();
      this.selectTab(d.tab);
      this.applyPanelVisibility();
      this.applyPanelWidths();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.syncSettingsUi();
    },

    /* Storage section: remove the autosaved project but keep preferences. */
    clearAutosavedProject() {
      const store = getLocalStorage();
      if (!store) {
        this.toast('Browser storage is unavailable.', 'warn');
        return;
      }
      const payload = buildStorePayload(null, this.currentSettings());
      const result = writeSettingsStore(store, payload);
      if (result.ok) {
        this.settings = payload.settings;
        this.toast('Autosaved project cleared.', 'ok');
      } else {
        this.toast('Could not clear the autosaved project.', 'err');
      }
    },

    bindThemeMedia(mode) {
      const mqFn = typeof matchMedia === 'function' ? matchMedia : global.matchMedia;
      if (typeof mqFn !== 'function') return;
      let mq;
      try {
        mq = mqFn('(prefers-color-scheme: dark)');
      } catch (e) {
        return;
      }
      if (!mq) return;
      if (!this._onSystemTheme) {
        this._onSystemTheme = () => {
          if ((this.settings && this.settings.theme) === 'system') this.applyTheme('system');
        };
      }
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', this._onSystemTheme);
      else if (typeof mq.removeListener === 'function') mq.removeListener(this._onSystemTheme);
      if (mode === 'system') {
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', this._onSystemTheme);
        else if (typeof mq.addListener === 'function') mq.addListener(this._onSystemTheme);
      }
    },

    applyPanelVisibility() {
      const workspace = this.els.workspace || document.querySelector('.workspace');
      if (workspace) {
        workspace.classList.toggle('palette-hidden', !!this.paletteHidden);
        workspace.classList.toggle('side-hidden', !!this.sideHidden);
      }
      if (this.els.showPaletteBtn) this.els.showPaletteBtn.style.display = this.paletteHidden ? '' : 'none';
      if (this.els.showSideBtn) this.els.showSideBtn.style.display = this.sideHidden ? '' : 'none';
      if (this.els.paletteToggle)
        this.els.paletteToggle.setAttribute('aria-expanded', this.paletteHidden ? 'false' : 'true');
      if (this.els.sideToggle)
        this.els.sideToggle.setAttribute('aria-expanded', this.sideHidden ? 'false' : 'true');
    },

    /* ------------------------------------------------------- layout presets (T4.3) */

    applyLayout(name) {
      const preset = LAYOUT_PRESETS[name];
      if (!preset) return;
      this.paletteHidden = !!preset.paletteHidden;
      this.sideHidden = !!preset.sideHidden;
      if (this.els.palettePanel) this.els.palettePanel.classList.remove('open');
      if (this.els.sidePanel) this.els.sidePanel.classList.remove('open');
      this.syncDrawers();
      this.applyPanelVisibility();
      if (preset.tab) this.selectTab(preset.tab);
      this.layout = name;
      this.syncLayoutMenu();
      this.scheduleSave();
    },

    syncLayoutMenu() {
      const opts = document.querySelectorAll('[data-layout]');
      for (let i = 0; i < opts.length; i++) {
        const on = opts[i].getAttribute('data-layout') === this.layout;
        opts[i].setAttribute('aria-checked', on ? 'true' : 'false');
      }
    },

    /* ------------------------------------------------- resizable panels (T4.2) */

    /* Width currently used by a panel, reading the resolved CSS custom property
       so responsive defaults and inline overrides are both honoured. */
    currentPanelWidth(which) {
      const lim = PANEL_LIMITS[which];
      const ws = this.els.workspace;
      if (!lim) return 0;
      if (!ws) return lim.def;
      const raw = getComputedStyle(ws).getPropertyValue(which === 'palette' ? '--palette-w' : '--side-w');
      const v = parseFloat(raw);
      return isFinite(v) ? v : lim.def;
    },

    /* Apply the stored panel widths. Below the resizable range the panels fall
       back to their responsive sizes; above it only customised panels get an
       inline override so the breakpoints still drive the defaults. */
    applyPanelWidths() {
      const ws = this.els.workspace;
      if (!ws) return;
      const vw = global.innerWidth || 0;
      if (vw <= PANEL_RESIZE_MIN_VIEWPORT) {
        ws.style.removeProperty('--palette-w');
        ws.style.removeProperty('--side-w');
        return;
      }
      /* Clear first so the responsive defaults can be measured from CSS. */
      ws.style.removeProperty('--palette-w');
      ws.style.removeProperty('--side-w');
      const cs = getComputedStyle(ws);
      const defPalette = parseFloat(cs.getPropertyValue('--palette-w')) || PANEL_LIMITS.palette.def;
      const defSide = parseFloat(cs.getPropertyValue('--side-w')) || PANEL_LIMITS.side.def;
      const paletteCustom = this.paletteWidth !== PANEL_LIMITS.palette.def;
      const sideCustom = this.sideWidth !== PANEL_LIMITS.side.def;
      let palette = paletteCustom ? clampPanelWidth('palette', this.paletteWidth) : defPalette;
      let side = sideCustom ? clampPanelWidth('side', this.sideWidth) : defSide;
      const budget = vw - STAGE_MIN;
      if (palette + side > budget) {
        if (sideCustom) side -= Math.min(side - PANEL_LIMITS.side.min, palette + side - budget);
        if (palette + side > budget && paletteCustom) {
          palette -= Math.min(palette - PANEL_LIMITS.palette.min, palette + side - budget);
        }
      }
      if (paletteCustom) ws.style.setProperty('--palette-w', Math.round(palette) + 'px');
      if (sideCustom) ws.style.setProperty('--side-w', Math.round(side) + 'px');
      this.paletteWidth = Math.round(palette);
      this.sideWidth = Math.round(side);
      this.syncSplitterAria();
    },

    setPanelWidth(which, width) {
      const ws = this.els.workspace;
      const lim = PANEL_LIMITS[which];
      if (!ws || !lim) return;
      const w = Math.round(width);
      if (which === 'palette') this.paletteWidth = w;
      else this.sideWidth = w;
      ws.style.setProperty(which === 'palette' ? '--palette-w' : '--side-w', w + 'px');
      this.syncSplitterAria();
    },

    /* Keep the separator role's value in sync with the panel width (T9.3). */
    syncSplitterAria() {
      const splitters = (this.els && this.els.splitters) || [];
      for (let i = 0; i < splitters.length; i++) {
        const sp = splitters[i];
        const which = sp.getAttribute('data-splitter');
        if (which === 'palette') {
          sp.setAttribute('aria-valuenow', String(Math.round(this.paletteWidth)));
        } else if (which === 'side') {
          sp.setAttribute('aria-valuenow', String(Math.round(this.sideWidth)));
        }
      }
    },

    onSplitterDown(e, splitter) {
      if ((global.innerWidth || 0) <= PANEL_RESIZE_MIN_VIEWPORT) return;
      const which = splitter.getAttribute('data-splitter');
      if (which !== 'palette' && which !== 'side') return;
      if (which === 'palette' && this.paletteHidden) return;
      if (which === 'side' && this.sideHidden) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this._drag = {
        which: which,
        splitter: splitter,
        startX: e.clientX,
        startWidth: this.currentPanelWidth(which),
      };
      splitter.classList.add('dragging');
      if (document.body) document.body.classList.add('resizing');
      if (splitter.setPointerCapture) {
        try {
          splitter.setPointerCapture(e.pointerId);
        } catch (err) {
          /* ignore: capture is a nicety */
        }
      }
      this._onSplitterMove = (ev) => this.onSplitterMove(ev);
      this._onSplitterUp = (ev) => this.onSplitterUp(ev);
      splitter.addEventListener('pointermove', this._onSplitterMove);
      splitter.addEventListener('pointerup', this._onSplitterUp);
      splitter.addEventListener('pointercancel', this._onSplitterUp);
      if (splitter.focus) splitter.focus({ preventScroll: true });
      e.preventDefault();
    },

    onSplitterMove(e) {
      const d = this._drag;
      if (!d) return;
      const vw = global.innerWidth || 0;
      if (d.which === 'palette') {
        const raw = d.startWidth + (e.clientX - d.startX);
        this.setPanelWidth('palette', clampPanelWidth('palette', raw, vw, this.currentPanelWidth('side')));
      } else {
        const raw = d.startWidth - (e.clientX - d.startX);
        this.setPanelWidth('side', clampPanelWidth('side', raw, vw, this.currentPanelWidth('palette')));
      }
    },

    onSplitterUp(e) {
      const d = this._drag;
      if (!d) return;
      const splitter = d.splitter;
      if (splitter.releasePointerCapture) {
        try {
          splitter.releasePointerCapture(e.pointerId);
        } catch (err) {
          /* ignore */
        }
      }
      splitter.removeEventListener('pointermove', this._onSplitterMove);
      splitter.removeEventListener('pointerup', this._onSplitterUp);
      splitter.removeEventListener('pointercancel', this._onSplitterUp);
      splitter.classList.remove('dragging');
      if (document.body) document.body.classList.remove('resizing');
      this._drag = null;
      this.applyPanelWidths();
      this.markDirty();
    },

    onSplitterKey(e, splitter) {
      if ((global.innerWidth || 0) <= PANEL_RESIZE_MIN_VIEWPORT) return;
      const which = splitter.getAttribute('data-splitter');
      const lim = PANEL_LIMITS[which];
      if (!lim) return;
      const step = e.shiftKey ? 24 : 8;
      const current = this.currentPanelWidth(which);
      let next;
      if (e.key === 'ArrowLeft') next = which === 'palette' ? current - step : current + step;
      else if (e.key === 'ArrowRight') next = which === 'palette' ? current + step : current - step;
      else if (e.key === 'Home') next = lim.min;
      else if (e.key === 'End') next = lim.max;
      else return;
      e.preventDefault();
      const other = this.currentPanelWidth(which === 'palette' ? 'side' : 'palette');
      next = clampPanelWidth(which, next, global.innerWidth || 0, other);
      this.setPanelWidth(which, next);
      this.scheduleSave();
    },

    resetSplitter(splitter) {
      if ((global.innerWidth || 0) <= PANEL_RESIZE_MIN_VIEWPORT) return;
      const which = splitter.getAttribute('data-splitter');
      const lim = PANEL_LIMITS[which];
      if (!lim) return;
      if (which === 'palette') this.paletteWidth = lim.def;
      else this.sideWidth = lim.def;
      this.applyPanelWidths();
      this.scheduleSave();
    },

    setPaletteHidden(hidden) {
      this.paletteHidden = !!hidden;
      this.layout = 'custom';
      if (this.els.palettePanel) this.els.palettePanel.classList.remove('open');
      this.applyPanelVisibility();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.scheduleSave();
    },

    setSideHidden(hidden) {
      this.sideHidden = !!hidden;
      this.layout = 'custom';
      if (this.els.sidePanel) this.els.sidePanel.classList.remove('open');
      this.applyPanelVisibility();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.scheduleSave();
    },

    syncSchematicBtn() {
      const btn = this.els.schematicBtn;
      if (!btn) return;
      btn.classList.toggle('active', !!this.schematicMode);
      btn.setAttribute('aria-pressed', this.schematicMode ? 'true' : 'false');
      if (this.els.schematicLabel)
        this.els.schematicLabel.textContent = T(this.schematicMode ? 'Breadboard' : 'Schematic');
    },

    closeDrawers() {
      const sideWasOpen = !!(this.els.sidePanel && this.els.sidePanel.classList.contains('open'));
      const paletteWasOpen = !!(this.els.palettePanel && this.els.palettePanel.classList.contains('open'));
      if (this.els.sidePanel) {
        this.els.sidePanel.classList.remove('open');
        if (this.els.sideToggle) this.els.sideToggle.setAttribute('aria-expanded', 'false');
      }
      if (this.els.palettePanel) {
        this.els.palettePanel.classList.remove('open');
        if (this.els.paletteToggle) this.els.paletteToggle.setAttribute('aria-expanded', 'false');
      }
      this.syncDrawers();
      /* If focus was inside a drawer that just closed, return it to the toggle. */
      const active = document.activeElement;
      const focusWasInside =
        !active ||
        active === document.body ||
        (this.els.sidePanel && this.els.sidePanel.contains(active)) ||
        (this.els.palettePanel && this.els.palettePanel.contains(active));
      if (focusWasInside) {
        if (paletteWasOpen && this.els.paletteToggle) this.els.paletteToggle.focus();
        else if (sideWasOpen && this.els.sideToggle) this.els.sideToggle.focus();
      }
    },

    /* ---------------------------------------------------- mobile drawers (T4.5) */

    /* The drawer that is currently open and actually overlaid at this width. */
    activeDrawer() {
      const name = activeDrawerName(
        !!(this.els.sidePanel && this.els.sidePanel.classList.contains('open')),
        !!(this.els.palettePanel && this.els.palettePanel.classList.contains('open')),
        global.innerWidth || 0
      );
      if (name === 'side') return this.els.sidePanel;
      if (name === 'palette') return this.els.palettePanel;
      return null;
    },

    drawerFocusables(drawer) {
      if (!drawer) return [];
      const sel =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.prototype.slice.call(drawer.querySelectorAll(sel)).filter((el) => {
        return el.offsetParent !== null || el === document.activeElement;
      });
    },

    focusDrawer(drawer) {
      if (!drawer) return;
      const f = this.drawerFocusables(drawer);
      if (f.length) f[0].focus();
      else if (drawer.focus) drawer.focus();
    },

    /* Keep Tab / Shift+Tab cycling inside the open drawer. */
    trapDrawerFocus(e) {
      const drawer = this.activeDrawer();
      if (!drawer) return false;
      const f = this.drawerFocusables(drawer);
      if (!f.length) return false;
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement;
      const inside = drawer.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
          return true;
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
        return true;
      }
      return false;
    },

    /* Reflect the open drawer on <body> and take the rest of the app out of the
       tab order so focus cannot escape behind it. */
    syncDrawers() {
      const drawer = this.activeDrawer();
      const open = !!drawer;
      if (document.body) document.body.classList.toggle('drawer-open', open);
      const targets = [
        this.els.stage,
        document.querySelector('.topbar'),
        document.querySelector('.statusbar'),
      ];
      for (let i = 0; i < targets.length; i++) {
        const el = targets[i];
        if (!el) continue;
        if (open) {
          el.setAttribute('inert', '');
          el.setAttribute('aria-hidden', 'true');
        } else {
          el.removeAttribute('inert');
          el.removeAttribute('aria-hidden');
        }
      }
      return open;
    },

    tidyParts() {
      if (!this.canvas) return;
      const moved = this.canvas.tidy();
      if (moved) {
        const msg = moved === 1 ? T('Tidied {n} part.', { n: moved }) : T('Tidied {n} parts.', { n: moved });
        this.toast(msg, 'ok');
      } else {
        this.toast('Everything is already neat.');
      }
    },

    /* ------------------------------------------------------------- clear board */

    /* Remove every part and every wire, leaving a truly empty board.

       This is deliberately not the same as "New project", which rebuilds the
       starter (an Uno, a breadboard and the four power jumpers). Clearing is
       for "I want to build this from nothing", so it empties the canvas
       completely and keeps the code and project name.

       Undo is what makes an empty-canvas button safe to offer: the snapshot is
       committed BEFORE the parts go, so Ctrl+Z brings the whole circuit back.
       The confirmation is only shown when there is actually something to lose,
       which keeps the button instant on an already-empty board. */
    clearBoard(opts) {
      opts = opts || {};
      if (!this.canvas || !this.project) return false;
      const parts = (this.project.parts || []).length;
      const wires = (this.project.wires || []).length;
      if (!parts && !wires) {
        if (!opts.silent) this.toast('The board is already empty.');
        return false;
      }
      const partText = parts === 1 ? T('{n} part', { n: parts }) : T('{n} parts', { n: parts });
      const wireText = wires === 1 ? T('{n} wire', { n: wires }) : T('{n} wires', { n: wires });
      const what = T('{a} and {b}', { a: partText, b: wireText });
      if (opts.confirm !== false && !opts.skipConfirm) {
        const ok = global.confirm(
          T('Remove all {what} from the board?\n\nYou can undo this with Ctrl+Z.', { what: what })
        );
        if (!ok) return false;
      }
      /* Commit first so the pre-clear circuit is the undo target. */
      this.commit(true);
      if (this.running) this.stopRun();
      this.project.parts = [];
      this.project.wires = [];
      this.canvas.setProject(this.project, { fit: false });
      const hadSel = this.canvas.selectedId || this.canvas.selectedWireId;
      this.canvas.selectedId = null;
      this.canvas.selectedWireId = null;
      if (hadSel) this.renderPartProps(null);
      this.closeQuickEdit && this.closeQuickEdit();
      this.commit();
      this.markDirty();
      this.renderInspect && this.renderInspect();
      if (!opts.silent) {
        this.toast(T('Cleared {what}.', { what: what }), 'ok');
      }
      return true;
    },

    /* ------------------------------------------------- share links (Phase 2) */

    /* Encode the open project into the URL hash and copy it. Nothing is
       uploaded: the whole circuit lives after the '#', so static hosting and
       file:// both work. */
    copyShareLink() {
      if (!AC.Share) {
        this.toast('Sharing is not available in this build.', 'warn');
        return;
      }
      const base = String(global.location.href).split('#')[0];
      AC.Share.encode(this.project, { base: base }).then(
        (res) => {
          try {
            global.history.replaceState(null, '', res.hash);
          } catch (e) {
            /* file:// in some browsers refuses replaceState; the copy still works. */
          }
          const note = res.tooLong
            ? 'Link copied, but it is long — some chat apps may truncate it.'
            : 'Share link copied to clipboard.';
          if (global.navigator && global.navigator.clipboard) {
            global.navigator.clipboard.writeText(res.url).then(
              () => this.toast(note, res.tooLong ? 'warn' : undefined),
              () => this.fallbackCopy(res.url, note)
            );
          } else {
            this.fallbackCopy(res.url, note);
          }
        },
        () => this.toast('Could not build a share link.', 'err')
      );
    },

    /* If the page was opened with a #/p/… payload, load it instead of the
       last autosaved project. Returns true when a circuit was loaded. */
    loadFromShareLink() {
      if (!AC.Share || !AC.hasSharePayload()) return Promise.resolve(false);
      return AC.Share.fromLocation().then((project) => {
        if (!project) {
          this.toast('That share link is damaged — opening your last project instead.', 'warn');
          return false;
        }
        let safe;
        try {
          safe = this.sanitizeProject(project);
        } catch (err) {
          this.toast(T('That share link is too large to open: {msg}', { msg: err.message }), 'err');
          return false;
        }
        if (!safe) {
          this.toast('That share link has no usable circuit.', 'warn');
          return false;
        }
        /* A shared circuit is a copy: give it a new id so saving it never
           overwrites the sender's project in this browser. */
        safe.id = AC.uid('p');
        safe.name = safe.name || 'Shared circuit';
        this.loadProject(safe, { fit: true });
        this.markDirty();
        this.toast('Opened a shared circuit — saved as a separate copy.');
        return true;
      });
    },

    downloadProject() {
      const name = (this.project.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit';
      const payload = JSON.stringify({ type: 'circuitlab', version: 1, project: this.project }, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name.replace(/\s+/g, '-').toLowerCase() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.toast('Project downloaded.');
    },

    sendSerial() {
      const text = this.els.serialInput.value;
      const ending = this.els.lineEnding.value;
      if (!this.running) {
        this.toast('Press Run before sending serial data.', 'warn');
        return;
      }
      this.sim.sendSerial(text + ending);
      this.els.serialInput.value = '';
      if (this.board3dActive && this.board3d && !this.board3d.failed) this.board3d.pulse('rx');
    },

    clearSerial() {
      this.clearSerialDisplay();
      this.unread = 0;
      this.updateSerialBadge();
      this.toast('Serial monitor cleared.');
    },

    /* -------------------------------------------------- serial plotter (T6.3) */

    setupPlotter() {
      if (!AC.Plotter || !this.els.plotterCanvas) return;
      this.plotter = new AC.Plotter(this.els.plotterCanvas, this.els.plotterLegend);
      this._serialView = 'monitor';
      const toggles = this.els.serialViewToggle
        ? this.els.serialViewToggle.querySelectorAll('[data-serial-view]')
        : [];
      for (let i = 0; i < toggles.length; i++) {
        toggles[i].addEventListener('click', () =>
          this.setSerialView(toggles[i].getAttribute('data-serial-view'))
        );
      }
      if (this.els.plotPauseBtn) {
        this.els.plotPauseBtn.addEventListener('click', () => {
          const paused = !(this.plotter && this.plotter.paused);
          if (this.plotter) this.plotter.setPaused(paused);
          this.els.plotPauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
          this.els.plotPauseBtn.textContent = T(paused ? 'Resume' : 'Pause');
          if (!paused && this.plotter) this.plotter.requestDraw();
        });
      }
      if (this.els.plotClearBtn) {
        this.els.plotClearBtn.addEventListener('click', () => {
          if (this.plotter) this.plotter.clear();
        });
      }
      if (this.els.plotExportBtn) {
        this.els.plotExportBtn.addEventListener('click', () => this.exportPlotCSV());
      }
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('resize', () => {
          if (this.plotter && this._serialView === 'plotter') this.plotter.requestDraw();
        });
      }
    },

    setSerialView(view) {
      const v = view === 'plotter' ? 'plotter' : 'monitor';
      this._serialView = v;
      if (this.els.serialMonitorView) this.els.serialMonitorView.hidden = v !== 'monitor';
      if (this.els.serialPlotterView) this.els.serialPlotterView.hidden = v !== 'plotter';
      if (this.els.serialViewToggle) {
        const btns = this.els.serialViewToggle.querySelectorAll('[data-serial-view]');
        for (let i = 0; i < btns.length; i++) {
          const on = btns[i].getAttribute('data-serial-view') === v;
          btns[i].classList.toggle('active', on);
          btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
        }
      }
      if (v === 'plotter' && this.plotter) this.plotter.requestDraw();
    },

    exportPlotCSV() {
      if (!this.plotter) return;
      const csv = this.plotter.toCSV();
      try {
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'serial-plot.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        this.toast('Plot exported as CSV.', 'ok');
      } catch (e) {
        this.toast('Could not export the plot.', 'err');
      }
    },

    onKeyDown(e) {
      const modEarly = e.ctrlKey || e.metaKey;
      const keyLower = String(e.key || '').toLowerCase();
      /* Command palette opens from anywhere, including the editor (T6.1). */
      if (modEarly && keyLower === 'k') {
        e.preventDefault();
        if (this.isModalOpen(this.els.commandModal)) this.closeCommands();
        else this.openCommands();
        return;
      }
      if (modEarly && e.key === ',') {
        e.preventDefault();
        this.openSettings();
        return;
      }
      if (e.key === 'Escape') {
        if (this.isModalOpen(this.els.commandModal)) {
          e.preventDefault();
          this.closeCommands();
          return;
        }
        const themeWasOpen = !!(this.els.themeMenu && this.els.themeMenu.classList.contains('open'));
        this.closeMenu();
        this.closeThemeMenu();
        if (themeWasOpen) {
          if (this.els.themeBtn) this.els.themeBtn.focus();
          return;
        }
        if (
          this.isModalOpen(this.els.examplesModal) ||
          this.isModalOpen(this.els.helpModal) ||
          this.isModalOpen(this.els.settingsModal)
        ) {
          this.closeModal(this.els.examplesModal);
          this.closeModal(this.els.helpModal);
          this.closeModal(this.els.settingsModal);
          return;
        }
        if (this.canvas) this.canvas.cancelWire();
        this.closeDrawers();
        return;
      }
      /* Keep Tab inside an open mobile drawer (T4.5). */
      if (e.key === 'Tab' && this.trapDrawerFocus(e)) return;
      const el = document.activeElement;
      const typing =
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable);
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || '').toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        this.redo();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        this.saveNow(true);
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        this.canvas.duplicateSelection();
        return;
      }
      if (mod && key === 'c') {
        if (this.canvas.selection && this.canvas.selection.kind === 'part') {
          e.preventDefault();
          this.copySelectionToClip();
        }
        return;
      }
      if (mod && key === 'v') {
        if (this.canvas.clipboard) {
          e.preventDefault();
          this.pasteClipboardSelection();
        }
        return;
      }
      if (mod && e.shiftKey && key === 'f') {
        e.preventDefault();
        this.applyLayout('focus');
        return;
      }
      if (mod && !e.shiftKey && key === 'b') {
        e.preventDefault();
        this.setPaletteHidden(!this.paletteHidden);
        return;
      }
      if (mod && !e.shiftKey && key === 'j') {
        e.preventDefault();
        this.setSideHidden(!this.sideHidden);
        return;
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        this.toggleRun();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.canvas.selection) {
          e.preventDefault();
          this.canvas.deleteSelection();
        }
        return;
      }
      if (key === 'r' && !mod) {
        if (this.canvas.selection) {
          e.preventDefault();
          this.canvas.rotateSelection();
        }
        return;
      }
      if (key === 'h' && !mod) {
        if (this.canvas && this.canvas.selection && this.canvas.selection.kind === 'part') {
          e.preventDefault();
          if (e.shiftKey) this.canvas.flipSelection('y');
          else this.canvas.flipSelection('x');
        }
        return;
      }
      if (e.key === '?' || (e.shiftKey && key === '/')) {
        e.preventDefault();
        this.openHelp();
      }
    },

    /* ------------------------------------------------------------- toast */

    toast(message, kind) {
      const stack = this.els.toasts;
      if (!stack) return;
      const div = document.createElement('div');
      div.className = 'toast' + (kind === 'err' ? ' err' : kind === 'warn' ? ' warn' : '');
      if (kind === 'err') div.setAttribute('role', 'alert');
      const icon = kind === 'err' ? 'warning' : kind === 'warn' ? 'warning' : 'check';
      div.innerHTML = AC.icon(icon);
      const span = document.createElement('span');
      span.textContent = T(message);
      div.appendChild(span);
      stack.appendChild(div);
      setTimeout(() => {
        div.classList.add('leaving');
        setTimeout(() => div.remove(), 260);
      }, 3200);
      while (stack.children.length > 4) stack.removeChild(stack.firstChild);
    },
  };

  global.CircuitLab = App;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => App.init());
    } else {
      App.init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
