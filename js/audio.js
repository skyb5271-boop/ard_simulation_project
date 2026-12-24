/* CircuitLab — piezo buzzer output (Web Audio) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  class AudioOut {
    constructor() {
      this.ctx = null;
      this.osc = null;
      this.gain = null;
      this.freq = 0;
      this.muted = false;
      this.volume = 60;
      this.available = true;
    }

    ensure() {
      if (!this.available) return null;
      if (!this.ctx) {
        const Ctor = global.AudioContext || global.webkitAudioContext;
        if (!Ctor) {
          this.available = false;
          return null;
        }
        try {
          this.ctx = new Ctor();
        } catch (e) {
          this.available = false;
          return null;
        }
      }
      if (this.ctx.state === 'suspended') {
        try {
          this.ctx.resume();
        } catch (e) {
          /* ignore */
        }
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.muted) this.stop();
    }

    /* Buzzer volume as a 0–100 percentage (T5.2c). */
    setVolume(volume) {
      const v = Number(volume);
      this.volume = isFinite(v) ? Math.max(0, Math.min(100, v)) : this.volume;
      if (this.volume <= 0) this.stop();
    }

    play(freq) {
      if (this.muted || this.volume <= 0 || !(freq > 0)) return;
      const ctx = this.ensure();
      if (!ctx) return;
      if (!this.osc) {
        try {
          this.osc = ctx.createOscillator();
          this.gain = ctx.createGain();
          this.osc.type = 'square';
          this.gain.gain.value = 0;
          this.osc.connect(this.gain);
          this.gain.connect(ctx.destination);
          this.osc.start();
        } catch (e) {
          this.osc = null;
          return;
        }
      }
      const now = ctx.currentTime;
      if (Math.abs(freq - this.freq) > 0.5) {
        this.freq = freq;
        try {
          this.osc.frequency.setTargetAtTime(freq, now, 0.008);
        } catch (e) {
          /* ignore */
        }
      }
      try {
        this.gain.gain.setTargetAtTime((this.volume / 100) * 0.058, now, 0.01);
      } catch (e) {
        /* ignore */
      }
    }

    stop() {
      if (!this.osc || !this.ctx) return;
      const osc = this.osc;
      const gain = this.gain;
      const now = this.ctx.currentTime;
      this.osc = null;
      this.gain = null;
      this.freq = 0;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0, now, 0.012);
        osc.stop(now + 0.08);
      } catch (e) {
        /* ignore */
      }
    }

    preview(freq, ms) {
      this.play(freq);
      setTimeout(() => this.stop(), ms || 180);
    }
  }

  AC.AudioOut = AudioOut;
})(typeof window !== 'undefined' ? window : globalThis);
