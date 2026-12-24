/* CircuitLab — clear board, share links, serial plotter, toast (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppTools = {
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
})(typeof window !== 'undefined' ? window : globalThis);
