/* CircuitLab — shared UI helpers and dialogs (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  AC.AppUI = {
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
          const conv = AC.Scratch.fromCode(AC.STARTER_CODE);
          if (conv.ok) {
            this.project.scratch = conv.scratch;
            this.syncScratchCode();
            this.applyCodeModeUI();
          } else {
            this.project.lang = 'cpp';
            this.project.scratch = null;
            this.project.code = AC.STARTER_CODE;
            this.editor.setValue(AC.STARTER_CODE, true);
            this.applyCodeModeUI();
          }
        } else {
          this.editor.setValue(this.baseCode || AC.STARTER_CODE);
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

      els.helpBody.innerHTML = AC.HELP_HTML;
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
      this.els.helpBody.innerHTML = AC.HELP_HTML;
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
