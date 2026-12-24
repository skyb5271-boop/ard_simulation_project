/* CircuitLab — panels, settings dialog, layout and drawers (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const {
    clampPanelWidth,
    PANEL_LIMITS,
    STAGE_MIN,
    PANEL_RESIZE_MIN_VIEWPORT,
    DRAWER_SIDE_MAX,
    DRAWER_PALETTE_MAX,
    LAYOUT_PRESETS,
    SETTINGS_SECTIONS,
    normalizeSettingsSection,
    nextTabIndex,
    activeDrawerName,
  } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppPanels = {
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
