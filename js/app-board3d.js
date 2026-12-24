/* CircuitLab — 3D board view controller (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const { asEnum, THEME_VALUES, THEME_LABELS, resolveTheme, EDITOR_THEME_VALUES } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppBoard3D = {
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
