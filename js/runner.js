/* CircuitLab — real-time sketch runner: drives the interpreter against the sim clock */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const clock = function () {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  };

  class Runner {
    constructor(sim) {
      this.sim = sim;
      this.gen = null;
      this.rt = null;
      this.running = false;
      this.wakeAt = 0;
      this.error = null;
      this.done = false;
      this.onError = null;
      this.onDone = null;
      this.slow = 0;
      this.pending = false;
    }

    start(code) {
      this.stop();
      this.sim.reset();
      this.rt = new AC.Runtime(this.sim);
      this.gen = this.rt.start(code);
      this.wakeAt = this.sim.now();
      this.running = true;
      this.error = null;
      this.done = false;
      this.slow = 0;
      return this;
    }

    stop() {
      this.gen = null;
      this.running = false;
      this.done = false;
      this.slow = 0;
    }

    fail(e) {
      this.error = e;
      this.running = false;
      if (this.onError) this.onError(e);
    }

    /* Pull the interpreter until it blocks on delay() or the budget runs out. */
    pump(budgetMs, maxSteps) {
      if (!this.running || !this.gen) return;
      if (this.sim.now() < this.wakeAt) return;
      const deadline = clock() + (budgetMs == null ? 6 : budgetMs);
      const limit = maxSteps == null ? 200000 : maxSteps;
      let steps = 0;
      let started = clock();
      for (;;) {
        let res;
        try {
          res = this.gen.next();
        } catch (e) {
          if (e && e.name === 'ParseError') e.message = 'Compile error: ' + e.message;
          this.fail(e);
          return;
        }
        if (res.done) {
          this.running = false;
          this.done = true;
          if (this.onDone) this.onDone();
          return;
        }
        const v = res.value;
        if (v && v.type === 'delay') {
          if (v.ms > 0) {
            this.wakeAt = this.sim.now() + v.ms;
            return;
          }
          this.wakeAt = this.sim.now();
        }
        if (++steps >= limit) return;
        if ((steps & 127) === 0 && clock() - deadline > 0) {
          this.slow += 16;
          return;
        }
      }
    }

    /* Advance the clock and let the sketch make progress. */
    tick(dt, intensity) {
      let remaining = dt;
      let guard = 0;
      while (remaining > 1e-9 && guard++ < 100000) {
        const now = this.sim.now();
        if (this.wakeAt > now) {
          /* Advance in <=1 ms slices so pin edges are sampled at Arduino-like
             resolution and interrupt handlers can fire during a delay. */
          const adv = Math.min(remaining, this.wakeAt - now, 0.25);
          this.sim.update(adv);
          remaining -= adv;
          if (remaining <= 1e-9) break;
        } else {
          const before = this.sim.now();
          this.pump(intensity == null ? 5 : intensity);
          if (!this.running) break;
          if (this.wakeAt > before) continue;
          if (remaining > 0) {
            this.sim.update(remaining);
            remaining = 0;
          }
        }
      }
      if (this.done && this.onDone) {
        const cb = this.onDone;
        this.onDone = null;
        cb();
      }
    }
  }

  AC.Runner = Runner;
})(typeof window !== 'undefined' ? window : globalThis);
