/* CircuitLab — history, programming-language and save/load helpers (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const {
    MAX_HISTORY,
    asNum,
    DEFAULT_SETTINGS,
    sanitizeSettings,
    buildStorePayload,
    writeSettingsStore,
    getLocalStorage,
  } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppEditing = {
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
