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
  const {
    STORE_KEY_V1,
    STORE_KEY,
    TOUR_KEY,
    SETTINGS_VERSION,
    MAX_HISTORY,
    MAX_PARTS,
    MAX_WIRES,
    DEFAULT_SETTINGS,
    THEME_VALUES,
    THEME_LABELS,
    DENSITY_VALUES,
    EDITOR_THEME_VALUES,
    MAT_VALUES,
    TAB_VALUES,
    LAYOUT_VALUES,
    LAYOUT_PRESETS,
    SETTINGS_SECTIONS,
    PANEL_LIMITS,
    STAGE_MIN,
    PANEL_RESIZE_MIN_VIEWPORT,
    DRAWER_SIDE_MAX,
    DRAWER_PALETTE_MAX,
    csvCell,
    asBool,
    SPEED_MIN,
    SPEED_MAX,
    asNum,
    clampPanelWidth,
    nextTabIndex,
    activeDrawerName,
    normalizeSettingsSection,
    asEnum,
    fuzzyScore,
    resolveTheme,
    sanitizeSettings,
    parseStoreJson,
    getLocalStorage,
    storeGet,
    isQuotaError,
    readSettingsStore,
    buildStorePayload,
    validateSettingsExport,
    writeSettingsStore,
  } = AC.AppCore;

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
  AC.STARTER_CODE = STARTER_CODE;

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
  AC.EXAMPLE_ICONS = EXAMPLE_ICONS;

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
  AC.HELP_HTML = HELP_HTML;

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
    /* ------------------------------------------------------------ panels */
    /* ------------------------------------------------------------ serial */
    /* ------------------------------------------------------------- props */
    /* ----------------------------------------------------------- palette */
    /* ---------------------------------------------------------- examples */
    /* ---------------------------------------------------------------- ui */
    /* -------------------------------------------------- settings dialog (T5.1) */
    /* --------------------------------------------- project library (T6.2) */
    /* ------------------------------------------------------ 3D board view */
    /* ------------------------------------------------ settings sections (T5.2)
       Every control applies immediately: the apply* method updates the live
       UI, the set* entry point also persists. Keeping them separate lets the
       constructor/reset apply values without writing storage on every boot. */

    /* ------------------------------------------------------- layout presets (T4.3) */
    /* ------------------------------------------------------------- clear board */
  };

  if (AC.AppProjects) Object.assign(App, AC.AppProjects);
  if (AC.AppRun) Object.assign(App, AC.AppRun);
  if (AC.AppPanels) Object.assign(App, AC.AppPanels);
  if (AC.AppTools) Object.assign(App, AC.AppTools);
  if (AC.AppDialogs) Object.assign(App, AC.AppDialogs);
  if (AC.AppBoard3D) Object.assign(App, AC.AppBoard3D);
  if (AC.AppPalette) Object.assign(App, AC.AppPalette);
  if (AC.AppUI) Object.assign(App, AC.AppUI);
  if (AC.AppExamples) Object.assign(App, AC.AppExamples);
  if (AC.AppSettingsUI) Object.assign(App, AC.AppSettingsUI);
  if (AC.AppProps) Object.assign(App, AC.AppProps);

  global.CircuitLab = App;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => App.init());
    } else {
      App.init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
