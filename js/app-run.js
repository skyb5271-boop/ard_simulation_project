/* CircuitLab — run controls and serial console (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppRun = {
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
