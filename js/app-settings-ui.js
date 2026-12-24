/* CircuitLab — settings panel controls (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const {
    sanitizeSettings,
    asBool,
    asNum,
    asEnum,
    MAT_VALUES,
    SPEED_MIN,
    SPEED_MAX,
    SPEED_MAX: _SM,
    resolveTheme,
    clampPanelWidth,
    PANEL_LIMITS,
    SETTINGS_VERSION,
    validateSettingsExport,
    getLocalStorage,
    buildStorePayload,
    writeSettingsStore,
    LAYOUT_PRESETS,
  } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppSettingsUI = {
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
