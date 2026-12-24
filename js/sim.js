/* CircuitLab — circuit simulation: pins, nets, sensors, displays, serial */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const MODE_INPUT = 0,
    MODE_OUTPUT = 1,
    MODE_PULLUP = 2;

  /* ---------------- instrument models ----------------
   *
   * Reference: SimulIDE 0.4.13 (github.com/SimulIDE/SimulIDE), whose meters are
   * real elements in the nodal matrix:
   *
   *   Amperimeter::Amperimeter  -> setRes( 1e-6 )     1 micro-ohm shunt
   *   Voltimeter::Voltimeter    -> setRes( high_imp ) 1e14 ohm input
   *
   * Those are ideal-instrument values. They are the right shape (a shunt is a
   * tiny resistance, a voltmeter a huge one) but both are extreme enough to
   * make the matrix ill-conditioned at this project's scale, so the magnitudes
   * are chosen to be physically realistic for a bench multimeter instead:
   *
   *   a 1 mΩ shunt is what a real 10 A range uses, and at 30 mA it drops
   *   30 microvolts -- far too little to disturb the circuit being measured;
   *   a 10 MΩ input is the standard figure printed on every digital meter.
   *
   * The old shunt here was 0.1 ohm, which at 30 mA dropped 3 mV and distorted
   * the very current it was reporting. */
  const AMMETER_SHUNT = 1e-3; // ohm
  const VOLTMETER_INPUT = 1e7; // ohm
  /* Output resistance of an ohmmeter in resistance mode. A real instrument
     drives its 1 V test voltage through a small source resistance; modelling it
     keeps several ohmmeters from becoming ideal voltage sources in parallel and
     is subtracted again from the reading, so a lone meter stays exact. */
  const OHMETER_RINT = 1e-3; // ohm

  /* Short-circuit (compliance) current of an ohmmeter's test source, in amps.
   *
   * This is the number that keeps a resistance-mode meter from becoming an ideal
   * 1 V battery inside a circuit that is already driven. A real DMM's ohms
   * output is current-limited to roughly a milliamp, so its terminal voltage
   * collapses when it meets an opposing source instead of forcing its way
   * through. Without this clamp the test source ADDED its 1 V to a 9 V battery's
   * EMF and pushed 713 mA through an LED whose series resistor it had shorted
   * out, destroying a part that was perfectly healthy. */
  const OHMETER_ISRC = 1.2e-3; // A — ~1.2 mA current limit
  /* Maximum terminal voltage the ohmmeter test source can develop. Kept at
     1.2 V, just like the compliance-current knee at 1 kohm, and well below a
     red LED's ~1.8 V forward threshold, so an ohmmeter cannot turn an LED on.
     A much larger resistance therefore sees a bounded ~1.2 V test voltage
     instead of the previous 1.2 mA * R (1200 V at 1 Mohm). */
  const OHMETER_VCLAMP = 1.2; // V
  const OHMETER_CLAMP_RD = 0.1; // ohm, clamp diode on-resistance

  /* Dynamic (on) resistance of an LED, in ohms.
   *
   * Each LED is modelled as an ideal diode in series with this resistance, so
   * that V(I) = vf(colour) + I * LED_RD. That is the same shape SimulIDE uses
   * (e-diode.cpp: an on-resistance plus a threshold voltage), but SimulIDE fixes
   * the threshold at a single 2.4 V for every colour and its on-resistance at
   * 0.6 ohm, which makes a red LED read 1.81 V at 20 mA -- below the minimum vf
   * of essentially every real red LED.
   *
   * Real numbers, from the datasheets:
   *
   *   OSRAM LS M676 (super red)   vf 1.80 / 2.00 / 2.30 V min/typ/max at 20 mA
   *   Toyo TY-30SR2D150 (red)     vf 1.85 typ, 2.25 max at 20 mA
   *   max DC forward current      30 mA
   *
   * Fitting vf(base) = 1.8 V gives V(20 mA) = 1.8 + 0.020 * LED_RD. Choosing
   * LED_RD = 10 puts that at 2.00 V, exactly the datasheet typical value, and
   * 2.10 V at 30 mA, which is the right order for a lit red LED. */
  const LED_RD = 10; // ohm

  /* Small dense linear solver (Gaussian elimination, scaled partial pivoting).
   *
   * Pivots are judged RELATIVE to the size of their own row, not against a fixed
   * absolute floor. The matrix mixes a 1 mOhm ammeter shunt (1000 S) with
   * junction leakage conductances of 1e-12 S, so any absolute threshold is wrong
   * in one direction: set low it mistakes rounding noise in a shunt row for a
   * pivot; set high it throws away a real, tiny conductance and leaves a node
   * undetermined. A row is singular only when what is left of it is negligible
   * compared with what it started as. */
  const SINGULAR = 1e-12;
  function solveLinear(A, b) {
    const n = b.length;
    const scale = new Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let j = 0; j < n; j++) m = Math.max(m, Math.abs(A[i][j]));
      scale[i] = m || 1;
    }
    for (let col = 0; col < n; col++) {
      let pivot = col;
      let best = Math.abs(A[col][col]) / scale[col];
      for (let row = col + 1; row < n; row++) {
        const v = Math.abs(A[row][col]) / scale[row];
        if (v > best) {
          best = v;
          pivot = row;
        }
      }
      if (best < SINGULAR) continue;
      if (pivot !== col) {
        const t = A[pivot];
        A[pivot] = A[col];
        A[col] = t;
        const tv = b[pivot];
        b[pivot] = b[col];
        b[col] = tv;
        const ts = scale[pivot];
        scale[pivot] = scale[col];
        scale[col] = ts;
      }
      const pv = A[col][col];
      for (let row = col + 1; row < n; row++) {
        const f = A[row][col] / pv;
        if (!f) continue;
        for (let c = col; c < n; c++) A[row][c] -= f * A[col][c];
        b[row] -= f * b[col];
      }
    }
    const x = new Array(n).fill(0);
    for (let row = n - 1; row >= 0; row--) {
      let sum = b[row];
      for (let c = row + 1; c < n; c++) sum -= A[row][c] * x[c];
      x[row] = Math.abs(A[row][row]) / scale[row] < SINGULAR ? 0 : sum / A[row][row];
    }
    return x;
  }

  /* Small complex arithmetic helpers for the AC phasor solve. */
  const cMake = (re, im) => ({ re: Number(re) || 0, im: Number(im) || 0 });
  const cAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
  const cSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
  const cMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
  const cDiv = (a, b) => {
    const d = b.re * b.re + b.im * b.im || 1e-300;
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  };
  const cAbs = (a) => Math.hypot(a.re, a.im);
  function solveComplexLinear(A, b) {
    const n = b.length;
    for (let col = 0; col < n; col++) {
      let pivot = col;
      let best = cAbs(A[col][col]);
      for (let row = col + 1; row < n; row++) {
        const v = cAbs(A[row][col]);
        if (v > best) {
          best = v;
          pivot = row;
        }
      }
      if (best < 1e-14) continue;
      if (pivot !== col) {
        const t = A[pivot];
        A[pivot] = A[col];
        A[col] = t;
        const tv = b[pivot];
        b[pivot] = b[col];
        b[col] = tv;
      }
      const pv = A[col][col];
      for (let row = col + 1; row < n; row++) {
        if (cAbs(A[row][col]) < 1e-30) continue;
        const f = cDiv(A[row][col], pv);
        for (let c = col; c < n; c++) A[row][c] = cSub(A[row][c], cMul(f, A[col][c]));
        b[row] = cSub(b[row], cMul(f, b[col]));
      }
    }
    const x = Array.from({ length: n }, () => cMake(0, 0));
    for (let row = n - 1; row >= 0; row--) {
      let sum = b[row];
      for (let c = row + 1; c < n; c++) sum = cSub(sum, cMul(A[row][c], x[c]));
      x[row] = cAbs(A[row][row]) < 1e-14 ? cMake(0, 0) : cDiv(sum, A[row][row]);
    }
    return x;
  }

  /* Real matrix exponential by scaling-and-squaring with a Taylor series. Used
     by the coupled multi-capacitor integrator (matrices are small: one row per
     independent capacitor voltage). */
  function matMul(A, B, n) {
    const C = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const aik = A[i][k];
        if (!aik) continue;
        for (let j = 0; j < n; j++) C[i][j] += aik * B[k][j];
      }
    }
    return C;
  }
  function matExp(M, n) {
    let norm = 0;
    for (let i = 0; i < n; i++) {
      let row = 0;
      for (let j = 0; j < n; j++) row += Math.abs(M[i][j]);
      norm = Math.max(norm, row);
    }
    let s = 0;
    if (norm > 0.5) s = Math.max(0, Math.ceil(Math.log2(norm / 0.5)));
    const scale = Math.pow(2, -s);
    const B = M.map((row) => row.map((v) => v * scale));
    let result = Array.from({ length: n }, (_, i) => {
      const r = new Array(n).fill(0);
      r[i] = 1;
      return r;
    });
    let term = Array.from({ length: n }, (_, i) => {
      const r = new Array(n).fill(0);
      r[i] = 1;
      return r;
    });
    for (let k = 1; k <= 24; k++) {
      term = matMul(term, B, n);
      let max = 0;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          term[i][j] /= k;
          max = Math.max(max, Math.abs(term[i][j]));
        }
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) result[i][j] += term[i][j];
      if (max < 1e-16) break;
    }
    for (let p = 0; p < s; p++) result = matMul(result, result, n);
    return result;
  }

  class Sim {
    constructor(project) {
      this.project = project;
      this.audio = null;
      this.onSerial = null;
      this.reset();
    }

    reset() {
      this.time = 0;
      this.outputs = {};
      this.modes = {};
      this.serialOut = '';
      this.serialIn = '';
      this.lcdState = {};
      this.servoState = {};
      this.toneState = {};
      this.tonePins = {};
      this.activeTones = [];
      this.lastTrig = {};
      this.burned = {};
      /* Stored charge state for capacitors: partId -> { v } where `v` is the
         voltage across the part in volts. Capacitors are the one part whose
         behaviour is TIME-dependent, so the value cannot be derived from the
         DC solve alone the way a resistor's can. See `integrateCapacitors()`. */
      this.capState = {};
      this.warnings = [];
      this.damagedPins = {};
      this._digitalState = {};
      this.interrupts = {};
      this._pinLevels = {};
      this._levels = null;
      this._states = null;
      this._acWaveCache = new Map();
      this._capModelCache = null;
      this.running = false;
      this.rebuild();
    }

    /* Re-read the project after an edit (wiring, a property, a meter dial).
     *
     * This refreshes everything DERIVED from the project -- nets, caches -- and
     * deliberately keeps everything that is HISTORY. A burned LED is history: on a
     * bench it stays dead however you turn the multimeter dial or re-wire the
     * loop next to it. rebuild() used to wipe `burned` along with the caches, so
     * any unrelated edit (a dial click, a property change) silently repaired
     * every destroyed part and the circuit changed behaviour with no cause.
     *
     * Damage ends in exactly three ways, all of them physical:
     *   - reset()           a new run / new project: fresh components;
     *   - the part itself is replaced (its identity props change, e.g. the LED
     *     colour) or deleted;
     *   - repair(partId)    an explicit "swap in a new part". */
    rebuild() {
      this.nets = AC.buildNets(this.project);
      this.board = this.nets.board;
      /* A project may contain more than one Uno. Every board is powered and
         driven by the sketch, so the pin nets of all of them have to be
         stamped. `board` remains the first one for reads and fault reporting. */
      this.boards =
        this.nets.boards && this.nets.boards.length ? this.nets.boards : this.board ? [this.board] : [];
      this.lastTrig = {};
      this.pruneDamage();
      this._levels = null;
      this._states = null;
      this._acWaveCache = new Map();
      this._capModelCache = null;
      if (this.audio) this.audio.stop();
    }

    /* Lightweight signature of the solved circuit for derived-value caches.
       It includes part identity/properties, wires, logic modes/outputs and
       burned parts, but not capacitor charge history (which is the state the
       cached transition operates on). */
    circuitSignature(includeAcTime) {
      let s = '';
      const parts = this.project.parts || [];
      for (const p of parts) {
        s += p.id + ':' + p.type + ':' + JSON.stringify(p.props || {}) + ';';
      }
      s += '|W';
      for (const wire of this.project.wires || []) {
        s += wire.a.part + '.' + wire.a.pin + '-' + wire.b.part + '.' + wire.b.pin + ';';
      }
      s += '|M' + JSON.stringify(this.modes || {}) + '|O' + JSON.stringify(this.outputs || {});
      const burned = Object.keys(this.burned || {});
      if (burned.length) s += '|B' + burned.join(',');
      if (includeAcTime && parts.some((p) => p.type === 'ac-source')) s += '|T' + this.time;
      return s;
    }

    /* Optional idle warming hook called by the UI after edits settle: builds
       derived caches without changing circuit state so the next state/update
       frame does not pay the first-use model-extraction cost. */
    warmCaches() {
      if (!this.project || !this.nets) return;
      try {
        const parts = this.project.parts || [];
        const caps = parts.filter((p) => p.type === 'capacitor');
        const hasAc = parts.some((p) => p.type === 'ac-source');
        const hasNonlinear = parts.some(
          (p) => p.type === 'led' || p.type === 'rgb-led' || p.type === 'seven-segment'
        );
        if (hasAc && hasNonlinear && !caps.length) {
          parts.forEach((p) => {
            if (p.type !== 'multimeter') return;
            const mode = (p.props && p.props.mode) || 'voltage';
            if (mode === 'resistance') return;
            const com = this.nets.netOf(p.id, 'COM');
            const probe = this.nets.netOf(p.id, 'PROBE');
            if (!com || !probe || com === probe) return;
            if (com.terminals.length < 2 || probe.terminals.length < 2) return;
            this.acWaveformMeter(p, mode, { com, probe });
          });
        }
        if (caps.length) {
          const saved = new Map();
          caps.forEach((c) => {
            const st = this.capState[c.id];
            saved.set(c.id, st ? { obj: st, v: st.v } : null);
          });
          this.integrateCapacitors(16);
          caps.forEach((c) => {
            const old = saved.get(c.id);
            if (!old) delete this.capState[c.id];
            else {
              old.obj.v = old.v;
              this.capState[c.id] = old.obj;
            }
          });
        }
      } catch (e) {
        /* warming is best-effort and must never affect simulation state */
      }
    }

    /* What makes a part "this physical component" for the purpose of damage. */
    partSignature(part) {
      const props = (part && part.props) || {};
      return [
        part && part.type,
        props.color != null ? props.color : '',
        props.value != null ? props.value : '',
      ].join('|');
    }

    /* Record that a part has been destroyed. All burn bookkeeping goes through
     * here so every record carries the signature that lets rebuild() tell a
     * replaced part from an edited neighbour. */
    markBurned(part, info) {
      this.burned[part.id] = Object.assign({ at: this.time }, info || {}, { sig: this.partSignature(part) });
    }

    /* Swap in a fresh part: forget its damage. */
    repair(partId) {
      if (partId == null) {
        this.burned = {};
        this.damagedPins = {};
        this._digitalState = {};
      } else {
        delete this.burned[partId];
      }
      this._levels = null;
      this._states = null;
    }

    /* Drop damage records whose part no longer exists or was swapped for a
     * different one; keep the rest. */
    pruneDamage() {
      const parts = new Map((this.project.parts || []).map((p) => [p.id, p]));
      Object.keys(this.burned).forEach((id) => {
        const part = parts.get(id);
        const rec = this.burned[id];
        if (!part || (rec && rec.sig != null && rec.sig !== this.partSignature(part))) delete this.burned[id];
      });
      if (!this.board) this.damagedPins = {};
    }

    now() {
      return this.time;
    }

    /* Non-fatal notice raised by the runtime (unsupported API, ignored
       argument…). Surfaced by the inspector and the toast stack. */
    warn(message) {
      if (!message) return;
      if (!this.warnings) this.warnings = [];
      if (this.warnings.indexOf(message) < 0) this.warnings.push(message);
      if (this.onWarning) this.onWarning(message);
    }

    /* Stopping a sketch removes drive from every pin, so LEDs, buzzers and
       displays go dark even though the last frame is no longer executing. */
    powerDown() {
      this.outputs = {};
      this.modes = {};
      this.toneState = {};
      this.tonePins = {};
      this.activeTone = null;
      this.lastTrig = {};
      this._levels = null;
      this._states = null;
      if (this.audio) this.audio.stop();
    }

    /* Thevenin resistance looking into a two-terminal part.
     *
     * Apply a known test current between its terminals with every source killed
     * (voltage sources shorted, which `shortSources` already does for resistance
     * mode) and divide the voltage that appears by the current injected. That is
     * the resistance the rest of the network presents, which is what sets a
     * capacitor's time constant.
     *
     * Returns Infinity when the terminals are not connected by any path -- an
     * isolated capacitor then holds its charge rather than leaking away.
     */
    theveninResistance(part) {
      const def = AC.partDef && AC.partDef(part);
      if (!def || !def.pins || def.pins.length < 2) return Infinity;
      const a = this.nets.netOf(part.id, def.pins[0].id);
      const b = this.nets.netOf(part.id, def.pins[1].id);
      if (!a || !b || a === b) return Infinity;

      /* No connectivity pre-check here: `passiveReach` refuses to walk through
         a battery, so it would call an ordinary R+C loop "isolated". The solve
         below answers the same question correctly -- with the part removed, an
         isolated pair shows no test voltage at all. */

      /* Resistance mode stacks a 1 V / 1.2 mA compliance source across the
         probes and suppresses the supplies, which is precisely the "sources
         dead, test current applied" arrangement needed here. Reading the
         terminal voltage back and dividing by the injected current gives the
         external resistance. */
      /* The compliance CURRENT, not the nominal 1 V: the source delivers
         OHMETER_ISRC, and dividing by 1 mA instead of 1.2 mA inflated every
         time constant by 20 % (a 1 kOhm loop measured as 1202 ohm). */
      const TEST_I = OHMETER_ISRC;
      const sol = this.dcSolve({
        com: b,
        probe: a,
        mode: 'resistance',
        includeSources: false,
        shortSources: true,
        skipMeterId: part.id,
      });
      if (!sol) return Infinity;
      const v = Math.abs(sol.nodeVoltage(a) - sol.nodeVoltage(b));
      const current =
        sol.testSourceExternalCurrent != null ? Math.abs(sol.testSourceExternalCurrent) : TEST_I;
      if (!isFinite(v) || v <= 1e-9 || !isFinite(current) || current <= 1e-12) {
        /* A capacitor sitting directly on an output pin: the pin driver has a
           real ~25 ohm output resistance, so it charges; when the pin becomes
           INPUT there is no path and the capacitor keeps its charge. */
        for (const board of this.boards) {
          for (const pinId of Object.keys(this.modes)) {
            if (this.modes[pinId] !== MODE_OUTPUT) continue;
            const pn = this.nets.netOf(board.id, pinId);
            if (pn && (pn === a || pn === b)) return 25;
          }
        }
        return Infinity;
      }
      const rExt = v / current;
      return isFinite(rExt) && rExt > 0 ? rExt : Infinity;
    }

    /* Charge and discharge every capacitor over `dt`.
     *
     * A capacitor was previously absent from the solver entirely, so it behaved
     * as a permanent open circuit: no charging, no RC time constant, no stored
     * energy, and a 1 uF and a 100000 uF part were indistinguishable. It could
     * not even be described, because `states()` had no voltage to report.
     *
     * The model follows directly from the physics. A capacitor in a resistive
     * network charges exponentially toward the Thevenin voltage `Vth` that the
     * rest of the network presents at its terminals, with time constant
     * `Rth * C`. Both `Vth` and `Rth` are found with the capacitor OPEN (it
     * carries no steady current), which the existing DC solve already gives.
     *
     * The exact step for one interval is
     *
     *     v' = Vth + (v - Vth) * exp(-dt / (Rth*C))
     *
     * which is unconditionally stable -- unlike a naive `dv = i/C*dt`, which
     * explodes once `dt` exceeds the time constant. That matters here because
     * a frame is 16-80 ms while an RC of 1 kOhm and 1 uF is 1 ms.
     */
    integrateCapacitors(dt) {
      const caps = (this.project.parts || []).filter((p) => p.type === 'capacitor');
      if (!caps.length) return;
      /* One frame cannot advance more than a few hundred ms of simulated time;
       * a tab restored after being backgrounded should not teleport a
       * capacitor to its final voltage. */
      const step = Math.max(0, Math.min(Number(dt) || 0, 250)) / 1000;

      /* Group capacitors that sit directly in parallel on the same pair of
         nodes. Their capacitances add, and they share one voltage state. */
      const groups = [];
      const byKey = new Map();
      caps.forEach((cap) => {
        const st = this.capState[cap.id] || (this.capState[cap.id] = { v: 0 });
        const plus = this.nets.netOf(cap.id, '1');
        const minus = this.nets.netOf(cap.id, '2');
        if (!plus || !minus || plus === minus) return;
        const aFirst = plus.id < minus.id;
        const aId = aFirst ? plus.id : minus.id;
        const bId = aFirst ? minus.id : plus.id;
        const key = aId + '|' + bId;
        const sign = plus.id === aId ? 1 : -1;
        const farads = Math.max(1e-12, Number(cap.props && cap.props.value) * 1e-6);
        let grp = byKey.get(key);
        if (!grp) {
          grp = {
            key,
            netA: plus.id === aId ? plus : minus,
            netB: plus.id === aId ? minus : plus,
            members: [],
            farads: 0,
          };
          byKey.set(key, grp);
          groups.push(grp);
        }
        grp.members.push({ cap, sign, st });
        grp.farads += farads;
      });
      if (!groups.length) return;

      const hasNonlinear = this.project.parts.some(
        (p) => (p.type === 'led' || p.type === 'rgb-led' || p.type === 'seven-segment') && !this.burned[p.id]
      );

      /* One independent (grouped) capacitor: keep the exact exponential
         Thevenin update, with the equivalent capacitance of the parallel
         group so N parallel capacitors really do multiply C and tau. A DC
         circuit's Thevenin voltage/resistance are constant between edits, so
         cache them (including logic outputs, battery charge, etc. via the
         circuit signature). */
      if (groups.length === 1) {
        const grp = groups[0];
        const rep = grp.members[0].cap;
        let model = null;
        const sig = !hasNonlinear ? this.circuitSignature(true) : null;
        if (sig && this._capModelCache && this._capModelCache.key === sig && this._capModelCache.single) {
          model = this._capModelCache;
        }
        if (!model) {
          const sol = this.dcSolve({ openCapacitors: true });
          let vth = 0;
          if (sol) {
            vth = sol.nodeVoltage(grp.netA) - sol.nodeVoltage(grp.netB);
            if (!isFinite(vth)) vth = 0;
          }
          let rth = this.theveninResistance(rep);
          let ledVf = null;
          if (!isFinite(rth) || rth <= 0) {
            for (const p of this.project.parts) {
              if (p.type !== 'led' || this.burned[p.id]) continue;
              const pa = this.nets.netOf(p.id, 'A');
              const pc = this.nets.netOf(p.id, 'C');
              if ((pa === grp.netA && pc === grp.netB) || (pa === grp.netB && pc === grp.netA)) {
                const spec = AC.ledSpec ? AC.ledSpec((p.props && p.props.color) || 'red') : { vf: 1.8 };
                ledVf = spec.vf || 1.8;
                break;
              }
            }
            rth = ledVf != null ? 100 : Infinity;
          }
          model = { key: sig, single: true, vth, rth, ledVf };
          if (sig) this._capModelCache = model;
        }
        const { vth, rth, ledVf } = model;
        const oldCanonical = grp.members[0].sign * (grp.members[0].st.v || 0);
        let nextCanonical = oldCanonical;
        if (isFinite(rth)) {
          const tau = rth * grp.farads;
          if (!isFinite(tau) || tau <= 0) nextCanonical = vth;
          else nextCanonical = vth + (oldCanonical - vth) * (step > 0 ? Math.exp(-step / tau) : 1);
          if (ledVf != null && Math.abs(nextCanonical) < ledVf) {
            nextCanonical = Math.sign(nextCanonical || oldCanonical || 1) * ledVf;
          }
        }
        grp.members.forEach((m) => {
          m.st.v = m.sign * nextCanonical;
        });
        return;
      }

      /* Coupled multi-capacitor networks need a simultaneous state-space step.
         Non-linear diode/segment circuits use the same coupled state-space
         step with frozen diode states, re-evaluating/switching and
         subdividing around diode transitions. */
      if (hasNonlinear) {
        this._integrateCapacitorsNonlinear(caps, groups, step);
        return;
      }

      /* Build the linear capacitor state equations:
           i_k = q_k + sum_j M_kj * v_j,     dv_k/dt = i_k / C_k
         where the capacitor voltage sources are stamped with the rest of the
         network (batteries, resistors, meters) and the branch currents are
         read from the solves. The exact state transition over `step` is then
         obtained with the matrix exponential of the augmented system. */
      const g = groups.length;
      const capIdeal = !this._capNetworkHasCycle(groups);
      const canonicalOld = groups.map((grp) => {
        const m0 = grp.members[0];
        return m0.sign * (m0.st.v || 0);
      });
      const sig = this.circuitSignature(true);
      let model =
        this._capModelCache && this._capModelCache.key === sig && this._capModelCache.multi
          ? this._capModelCache
          : null;
      if (!model) {
        const solveWith = (vals) => {
          const map = {};
          groups.forEach((grp, j) => {
            const m0 = grp.members[0];
            map[m0.cap.id] = m0.sign * vals[j];
          });
          return this.dcSolve({
            capVoltages: map,
            includeSources: true,
            includeMeters: true,
            capIdeal,
          });
        };
        const currentsOf = (sol) => {
          if (!sol || !sol.sources || !sol.sourceCurrents) return null;
          const out = [];
          for (const grp of groups) {
            const m0 = grp.members[0];
            const idx = sol.sources.findIndex((s) => s.tag === 'capacitor' && s.partId === m0.cap.id);
            if (idx < 0) return null;
            const irep = Number(sol.sourceCurrents[idx]) || 0;
            out.push(m0.sign * irep);
          }
          return out;
        };
        const base = solveWith(new Array(g).fill(0));
        const q = currentsOf(base);
        if (!q) {
          this._integrateCapacitorsLegacy(caps, step);
          return;
        }
        const M = Array.from({ length: g }, () => new Array(g).fill(0));
        for (let j = 0; j < g; j++) {
          const vals = new Array(g).fill(0);
          vals[j] = 1;
          const sol = solveWith(vals);
          const cols = currentsOf(sol);
          if (!cols) {
            this._integrateCapacitorsLegacy(caps, step);
            return;
          }
          for (let k = 0; k < g; k++) M[k][j] = cols[k] - q[k];
        }
        model = {
          key: sig,
          multi: true,
          g,
          farads: groups.map((grp) => grp.farads),
          M,
          q,
          step: null,
          P: null,
        };
        this._capModelCache = model;
      }
      let P = model.P;
      if (!P || model.step !== step) {
        const n = g + 1;
        const Aug = Array.from({ length: n }, () => new Array(n).fill(0));
        for (let k = 0; k < g; k++) {
          const Ck = model.farads[k];
          for (let j = 0; j < g; j++) Aug[k][j] = model.M[k][j] / Ck;
          Aug[k][g] = model.q[k] / Ck;
        }
        try {
          P = matExp(
            Aug.map((row) => row.map((v) => v * step)),
            n
          );
          model.P = P;
          model.step = step;
        } catch (e) {
          this._integrateCapacitorsLegacy(caps, step);
          return;
        }
      }
      const nextCanonical = new Array(g).fill(0);
      for (let k = 0; k < g; k++) {
        let v = P[k][g];
        for (let j = 0; j < g; j++) v += P[k][j] * canonicalOld[j];
        if (isFinite(v)) nextCanonical[k] = v;
        else nextCanonical[k] = canonicalOld[k];
      }
      groups.forEach((grp, j) => {
        grp.members.forEach((m) => {
          m.st.v = m.sign * nextCanonical[j];
        });
      });
    }

    /* Would replacing all capacitor groups with ideal voltage sources create
       an ideal-source loop with each other or with AC/board rails? Series
       chains and simple parallel groups are acyclic; parallel series branches
       (or a cap directly across an ideal rail/AC source) need the tiny ESR
       stamp instead. */
    _capNetworkHasCycle(groups) {
      const parent = new Map();
      const find = (x) => {
        if (!parent.has(x)) parent.set(x, x);
        let r = x;
        while (parent.get(r) !== r) r = parent.get(r);
        while (parent.get(x) !== r) {
          const nx = parent.get(x);
          parent.set(x, r);
          x = nx;
        }
        return r;
      };
      let cycle = false;
      const addEdge = (a, b) => {
        if (!a || !b || a === b) return;
        const ra = find(a);
        const rb = find(b);
        if (ra === rb) {
          cycle = true;
          return;
        }
        parent.set(ra, rb);
      };
      this.project.parts.forEach((p) => {
        if (p.type !== 'ac-source') return;
        const a = this.nets.netOf(p.id, '1');
        const b = this.nets.netOf(p.id, '2');
        if (a && b) addEdge(a.id, b.id);
      });
      this.boards.forEach((board) => {
        const gnd =
          this.nets.netOf(board.id, 'GND') ||
          this.nets.netOf(board.id, 'GND1') ||
          this.nets.netOf(board.id, 'GND2');
        if (!gnd) return;
        ['5V', '3V3', 'VIN'].forEach((pinId) => {
          const net = this.nets.netOf(board.id, pinId);
          if (net && net !== gnd) addEdge(net.id, gnd.id);
        });
      });
      groups.forEach((grp) => {
        if (grp.netA && grp.netB) addEdge(grp.netA.id, grp.netB.id);
      });
      return cycle;
    }

    /* Coupled state-space step for capacitor banks containing nonlinear
       LED/RGB/seven-segment branches. Diodes are frozen at their present
       on/off pattern while M/q are extracted (so the state-space model is
       linear), then the endpoint diode state is checked. If a diode switches
       within the interval, the step is halved (up to 10 times) and retried
       with the updated switching state; each accepted piece updates the
       capacitor states. */
    _integrateCapacitorsNonlinear(caps, groups, step) {
      const g = groups.length;
      const capIdeal = !this._capNetworkHasCycle(groups);
      const canonicalOld = groups.map((grp) => {
        const m0 = grp.members[0];
        return m0.sign * (m0.st.v || 0);
      });
      let cur = canonicalOld.slice();
      const mapOf = (vals) => {
        const map = {};
        groups.forEach((grp, j) => {
          const m0 = grp.members[0];
          map[m0.cap.id] = m0.sign * vals[j];
        });
        return map;
      };
      const solveOpen = (vals) =>
        this.dcSolve({
          capVoltages: mapOf(vals),
          includeSources: true,
          includeMeters: true,
          capIdeal,
        });
      const diodeStateOf = (sol) => {
        const map = {};
        const parts = [];
        if (sol && sol.diodes) {
          sol.diodes.forEach((d) => {
            if (d.partId == null || d.pinId == null) return;
            const k = d.partId + '|' + d.pinId;
            map[k] = !!d.on;
            parts.push(k + ':' + (d.on ? 1 : 0));
          });
        }
        parts.sort();
        return { key: parts.join(','), map };
      };
      const baseSig = this.circuitSignature(true);
      const writeBack = () => {
        groups.forEach((grp, j) => {
          grp.members.forEach((m) => {
            m.st.v = m.sign * cur[j];
          });
        });
      };
      if (!(step > 0)) {
        writeBack();
        return;
      }
      let remaining = step;
      let pieces = 0;
      while (remaining > 1e-12 && pieces < 512) {
        const startSol = solveOpen(cur);
        if (!startSol) {
          this._integrateCapacitorsLegacy(caps, step);
          return;
        }
        const startD = diodeStateOf(startSol);
        const cacheKey = baseSig + '|NL|' + startD.key;
        let model =
          this._capModelCache && this._capModelCache.key === cacheKey && this._capModelCache.multi
            ? this._capModelCache
            : null;
        if (!model) {
          const solveFrozen = (vals) =>
            this.dcSolve({
              capVoltages: mapOf(vals),
              includeSources: true,
              includeMeters: true,
              freezeDiodes: true,
              diodeStates: startD.map,
              capIdeal,
            });
          const currentsOf = (sol) => {
            if (!sol || !sol.sources || !sol.sourceCurrents) return null;
            const out = [];
            for (const grp of groups) {
              const m0 = grp.members[0];
              const idx = sol.sources.findIndex((s) => s.tag === 'capacitor' && s.partId === m0.cap.id);
              if (idx < 0) return null;
              out.push(m0.sign * (Number(sol.sourceCurrents[idx]) || 0));
            }
            return out;
          };
          const base = solveFrozen(new Array(g).fill(0));
          const q = currentsOf(base);
          if (!q) {
            this._integrateCapacitorsLegacy(caps, step);
            return;
          }
          const M = Array.from({ length: g }, () => new Array(g).fill(0));
          for (let j = 0; j < g; j++) {
            const vals = new Array(g).fill(0);
            vals[j] = 1;
            const cols = currentsOf(solveFrozen(vals));
            if (!cols) {
              this._integrateCapacitorsLegacy(caps, step);
              return;
            }
            for (let k = 0; k < g; k++) M[k][j] = cols[k] - q[k];
          }
          model = {
            key: cacheKey,
            multi: true,
            g,
            farads: groups.map((grp) => grp.farads),
            M,
            q,
            step: null,
            P: null,
          };
          this._capModelCache = model;
        }
        const advance = (dt) => {
          if (!model.P || model.step !== dt) {
            const n = g + 1;
            const Aug = Array.from({ length: n }, () => new Array(n).fill(0));
            for (let k = 0; k < g; k++) {
              const Ck = model.farads[k];
              for (let j = 0; j < g; j++) Aug[k][j] = model.M[k][j] / Ck;
              Aug[k][g] = model.q[k] / Ck;
            }
            try {
              model.P = matExp(
                Aug.map((row) => row.map((v) => v * dt)),
                n
              );
              model.step = dt;
            } catch (e) {
              return null;
            }
          }
          const next = new Array(g).fill(0);
          for (let k = 0; k < g; k++) {
            let v = model.P[k][g];
            for (let j = 0; j < g; j++) v += model.P[k][j] * cur[j];
            next[k] = isFinite(v) ? v : cur[k];
          }
          return next;
        };
        let trial = remaining;
        let accepted = false;
        for (let tries = 0; tries < 10; tries++) {
          const cand = advance(trial);
          if (!cand) break;
          const endSol = solveOpen(cand);
          if (!endSol) break;
          const endD = diodeStateOf(endSol);
          if (endD.key === startD.key || tries === 9) {
            cur = cand;
            remaining -= trial;
            pieces++;
            accepted = true;
            break;
          }
          trial *= 0.5;
        }
        if (!accepted) {
          this._integrateCapacitorsLegacy(caps, remaining > 0 ? remaining : step);
          return;
        }
      }
      writeBack();
    }

    /* Original per-capacitor exponential integrator, retained as a fallback
       for capacitor circuits that defeat the coupled solver. */
    _integrateCapacitorsLegacy(caps, step) {
      const sol = this.dcSolve({ openCapacitors: true });
      caps.forEach((cap) => {
        const st = this.capState[cap.id] || (this.capState[cap.id] = { v: 0 });
        const farads = Math.max(1e-12, Number(cap.props && cap.props.value) * 1e-6);
        const plus = this.nets.netOf(cap.id, '1');
        const minus = this.nets.netOf(cap.id, '2');
        if (!plus || !minus || plus === minus) return;
        let vth = 0;
        if (sol) {
          vth = sol.nodeVoltage(plus) - sol.nodeVoltage(minus);
          if (!isFinite(vth)) vth = 0;
        }
        let rth = this.theveninResistance(cap);
        if (!isFinite(rth) || rth <= 0) rth = Infinity;
        if (!isFinite(rth)) {
          st.v = st.v || 0;
          return;
        }
        const tau = rth * farads;
        if (!isFinite(tau) || tau <= 0) {
          st.v = vth;
          return;
        }
        const k = step > 0 ? Math.exp(-step / tau) : 1;
        st.v = vth + (st.v - vth) * k;
      });
    }

    update(dt) {
      this.time += dt;
      this.integrateCapacitors(dt);
      this.pollInterrupts();
      this.trackPinPulses();
      if (this.project && this.project.parts.some((p) => p.type === 'ac-source')) {
        this._levels = null;
        this._states = null;
      }
      /* expire tones */
      let active = null;
      for (const partId in this.toneState) {
        const t = this.toneState[partId];
        if (t.until != null && this.time >= t.until) {
          delete this.toneState[partId];
          continue;
        }
        if (!active) active = t;
      }
      this.activeTone = active;
      this.releaseTonePins();
      if (this.audio) {
        if (active) this.audio.play(active.freq);
        else this.audio.stop();
      }
    }

    /* ---------------- interrupts ----------------
       Edge-detected interrupts. Each interrupt is registered on a pin by the
       runtime; the sim samples the pin's logic level once per update and
       queues a callback when a rising or falling edge is seen. Handlers run
       between loop() iterations (not preemptively, as on real hardware) —
       see the Simulator scope note in the Help modal. */
    attachInterrupt(pinId, handler, mode) {
      this.interrupts[pinId] = { handler: handler, mode: mode | 0 };
      this._pinLevels[pinId] = this.readDigital(pinId);
    }

    detachInterrupt(pinId) {
      delete this.interrupts[pinId];
    }

    /* Track recent pulse widths on externally driven pins so pulseIn() can
       report a button or other edge-driven pulse, not only sensor echoes. */
    trackPinPulses() {
      if (!this._pulseTrack) {
        this._pulseTrack = {};
        this._lastPulse = {};
      }
      if (!this.boards || !this.boards.length) return;
      const board = this.boards[0];
      const pins = [];
      for (let i = 0; i <= 13; i++) pins.push('D' + i);
      for (let i = 0; i <= 5; i++) pins.push('A' + i);
      for (const pinId of pins) {
        if (this.modes[pinId] === MODE_OUTPUT) continue;
        const net = this.nets.netOf(board.id, pinId);
        if (!net || net.terminals.length < 2) continue;
        const lvl = this.readDigital(pinId) ? 1 : 0;
        const tr = this._pulseTrack[pinId];
        if (!tr) {
          this._pulseTrack[pinId] = { lvl, since: this.time };
        } else if (tr.lvl !== lvl) {
          const width = this.time - tr.since;
          if (width > 0) {
            this._lastPulse[pinId] = this._lastPulse[pinId] || {};
            this._lastPulse[pinId][tr.lvl] = width;
          }
          tr.lvl = lvl;
          tr.since = this.time;
        }
      }
    }

    /* Sample every interrupt pin and record edges. `takeInterrupts` is
       drained by the runtime between loop() iterations. */
    pollInterrupts() {
      this._pending = this._pending || [];
      for (const pinId in this.interrupts) {
        const level = this.readDigital(pinId) ? 1 : 0;
        const prev = this._pinLevels[pinId] || 0;
        if (level !== prev) {
          const rising = level === 1;
          const want = this.interrupts[pinId].mode;
          if (want === 1 || (want === 2 && rising) || (want === 3 && !rising)) {
            this._pending.push(this.interrupts[pinId].handler);
          }
          this._pinLevels[pinId] = level;
        }
      }
    }

    takeInterrupts() {
      if (!this._pending || !this._pending.length) return null;
      const list = this._pending;
      this._pending = [];
      return list;
    }

    pinName(v) {
      if (typeof v === 'string') return v;
      const n = Math.trunc(Number(v));
      if (n >= 0 && n <= 13) return 'D' + n;
      if (n >= 14 && n <= 19) return 'A' + (n - 14);
      return 'D' + n;
    }

    pinNet(pinId, boardId) {
      const board = boardId ? this.boards.find((b) => b.id === boardId) : this.board;
      if (!board) return null;
      return this.nets.netOf(board.id, pinId);
    }

    /* Is this net a supply rail or ground?
     *
     * Used to decide whether an ammeter is genuinely in series with a branch or
     * merely bridging the branch to a rail. The net graph labels these already,
     * so this only has to read that label. */
    isRailNet(net) {
      if (!net) return false;
      return net.kind === 'power' || net.kind === 'ground';
    }

    /* ---------------- pin API ---------------- */
    setPinMode(pinId, mode) {
      this.modes[pinId] = mode;
      if (mode === MODE_OUTPUT && this.outputs[pinId] == null) this.outputs[pinId] = 0;
      this._levels = null;
      this._states = null;
    }

    /* On a real Uno only D3, D5, D6, D9, D10 and D11 have a PWM timer.
       analogWrite() on any other pin falls back to a plain high/low write
       (LOW below 128, HIGH from 128 up) exactly like the Arduino core. */
    isPwmPin(pinId) {
      const def = AC.catalog && AC.catalog['arduino-uno'];
      const pin = def && def.pins.find((p) => p.id === pinId);
      return !!(pin && pin.pwm);
    }

    /* Track rising edges on an HC-SR04 TRIG line so its echo only exists
       after a real trigger pulse. */
    noteTrigger(pinId, previous, next) {
      if (!(next > 127) || previous > 127) return;
      const net = this.pinNet(pinId);
      if (!net) return;
      for (const part of this.project.parts) {
        if (part.type !== 'ultrasonic') continue;
        if (this.nets.netOf(part.id, 'TRIG') !== net) continue;
        this.lastTrig[part.id] = this.time;
      }
    }

    writeDigital(pinId, value) {
      const previous = this.outputs[pinId] || 0;
      const next = value ? 255 : 0;
      this.modes[pinId] = MODE_OUTPUT;
      this.outputs[pinId] = next;
      this.noteTrigger(pinId, previous, next);
      this._levels = null;
      this._states = null;
    }

    writeAnalog(pinId, value) {
      const previous = this.outputs[pinId] || 0;
      const duty = AC.clamp(Math.round(value), 0, 255);
      const next = this.isPwmPin(pinId) ? duty : duty < 128 ? 0 : 255;
      this.modes[pinId] = MODE_OUTPUT;
      this.outputs[pinId] = next;
      this.noteTrigger(pinId, previous, next);
      this._levels = null;
      this._states = null;
    }

    readDigital(pinId) {
      if (this.modes[pinId] === MODE_OUTPUT) {
        const raw = this.outputs[pinId] || 0;
        if (this.isPwmPin(pinId) && raw > 0 && raw < 255) {
          const phase = (this.time * 490) % 1;
          return phase < raw / 255 ? 1 : 0;
        }
        return raw > 127 ? 1 : 0;
      }
      /* AC sources are time-varying and the DC solve only sees their average;
         use the AC-aware logic levels for them. */
      if (this.project.parts.some((p) => p.type === 'ac-source')) return this.levelOfPin(pinId) > 127 ? 1 : 0;
      const net = this.pinNet(pinId);
      if (!net) return 0;
      let v = null;
      try {
        const board = this.board;
        const gnd =
          board &&
          (this.nets.netOf(board.id, 'GND') ||
            this.nets.netOf(board.id, 'GND1') ||
            this.nets.netOf(board.id, 'GND2'));
        const sol = this.dcSolve({
          com: gnd || undefined,
          probe: net,
          includeSources: true,
          includeMeters: true,
          metersForBurn: true,
        });
        if (sol) {
          const vv = gnd ? sol.nodeVoltage(net) - sol.nodeVoltage(gnd) : sol.nodeVoltage(net);
          if (isFinite(vv)) v = vv;
        }
      } catch (e) {
        v = null;
      }
      if (v == null) return this.levelOfPin(pinId) > 127 ? 1 : 0;
      /* Uno input thresholds: below ~1.5 V is LOW, above ~3.0 V is HIGH,
         and in between the pin keeps its previous reading (hysteresis). */
      if (v < 1.5) {
        this._digitalState[pinId] = 0;
        return 0;
      }
      if (v > 3.0) {
        this._digitalState[pinId] = 1;
        return 1;
      }
      return this._digitalState[pinId] || 0;
    }

    levelOfPin(pinId) {
      const net = this.pinNet(pinId);
      if (!net) return 0;
      const levels = this.computeLevels();
      const entry = levels.get(net.id);
      return entry ? entry.level : -1;
    }

    computeLevels() {
      const hasAc = this.project.parts.some((p) => p.type === 'ac-source');
      if (this._levels && !hasAc) return this._levels;
      const levels = new Map();
      /* Each net carries both the legacy 0–255 logic level and the real
         voltage behind it. `vHigh` is the peak voltage available on the net
         and `duty` its PWM duty cycle, so an LED can work out the current
         it would really pass instead of treating every HIGH as 5 V. */
      const set = (net, level, priority, volts, vHigh, duty) => {
        if (!net) return;
        const cur = levels.get(net.id);
        if (!cur || priority > cur.priority) {
          const v = volts == null ? (level / 255) * 5 : volts;
          levels.set(net.id, {
            level,
            priority,
            viaResistor: false,
            volts: v,
            vHigh: vHigh == null ? Math.max(0, v) : vHigh,
            duty: duty == null ? 1 : AC.clamp(duty, 0, 1),
          });
        }
      };
      /* Every board drives its own rails and pins. The sketch is one program, so
         all boards run the same program independently -- which is what you get
         if the same sketch is uploaded to two Unos. Without this loop a second
         board's 5 V rail was simply dead. */
      this.boards.forEach((board) => {
        const pinNet = (pinId) => this.nets.netOf(board.id, pinId);
        set(pinNet('5V'), 255, 4, 5, 5, 1);
        /* VIN is an input on a real Uno: it follows an external supply such
           as a battery but sits near 5 V when the board is USB-powered. */
        set(pinNet('VIN'), 255, 2, 5, 5, 1);
        set(pinNet('3V3'), 178, 4, 3.3, 3.3, 1);
        ['GND', 'GND1', 'GND2'].forEach((p) => set(pinNet(p), 0, 6, 0, 0, 1));
        Object.keys(this.modes).forEach((pinId) => {
          const mode = this.modes[pinId];
          const dmgKey = board === this.board ? pinId : board.id + ':' + pinId;
          if (this.damagedPins && this.damagedPins[dmgKey] && mode === MODE_OUTPUT) {
            /* A burnt-out output driver can no longer pull the pin high or
               low, so it floats instead of driving the net. */
            return;
          }
          if (mode === MODE_OUTPUT) {
            const level = this.outputs[pinId] || 0;
            const duty = level / 255;
            set(pinNet(pinId), level, 3, 5 * duty, 5, duty);
          } else if (mode === MODE_PULLUP) set(pinNet(pinId), 255, 1, 5, 5, 1);
        });
      });
      this.project.parts.forEach((part) => {
        if (part.type === 'battery-9v') {
          const volts = AC.batteryVoltage(part);
          const level = AC.clamp(Math.round((volts / 5) * 255), 0, 255);
          set(this.nets.netOf(part.id, '+'), level, 5, volts, volts, 1);
          set(this.nets.netOf(part.id, '-'), 0, 6, 0, 0, 1);
        } else if (part.type === 'ac-source') {
          const peak = Number(part.props && part.props.voltage != null ? part.props.voltage : 5);
          const freq = Number(part.props && part.props.frequency != null ? part.props.frequency : 50);
          const wave = this.acPhase(part);
          const volts = peak * wave;
          const level = AC.clamp(Math.round((Math.abs(volts) / 5) * 255), 0, 255);
          if (volts >= 0) {
            set(this.nets.netOf(part.id, '1'), level, 5, volts, peak, Math.abs(wave));
            set(this.nets.netOf(part.id, '2'), 0, 6, 0, 0, 1);
          } else {
            set(this.nets.netOf(part.id, '1'), 0, 6, 0, 0, 1);
            set(this.nets.netOf(part.id, '2'), level, 5, Math.abs(volts), peak, Math.abs(wave));
          }
        }
      });
      /* Series elements bridge nets: a resistor passes the driving level to its
         far pin, and so does an ammeter, whose 0.1 Ω shunt is a wire for this
         purpose. Leaving meters out of the bridge severed the level chain
         whenever one sat in series -- the LED's anode net then had no level at
         all, which made `diodeDrive` report the part as unconnected, so the LED
         stayed dark and `seriesResistance` returned 0. That single break made
         an LED burn at any resistor value as soon as a meter was in the loop.

         The walk is repeated until it stops adding nets rather than a fixed
         number of hops, so long chains (supply -> R -> meter -> meter -> load)
         resolve regardless of length. */
      const bridgeLinks = this.nets.resistorLinks.slice();
      this.project.parts.forEach((part) => {
        if (part.type !== 'multimeter') return;
        const com = this.nets.netOf(part.id, 'COM');
        const probe = this.nets.netOf(part.id, 'PROBE');
        if (!com || !probe || com === probe) return;
        /* Only an ammeter is a near-short. A voltmeter's 10 MΩ input carries no
           current, so treating it as a bridge would be a lie: it is exactly
           what stops current flowing. */
        if ((part.props && part.props.mode) !== 'current') return;
        bridgeLinks.push({ a: com, b: probe, meter: true });
      });
      for (let pass = 0; pass < 32; pass++) {
        let added = false;
        bridgeLinks.forEach((link) => {
          const a = levels.get(link.a.id),
            b = levels.get(link.b.id);
          if (a && !b) {
            levels.set(link.b.id, Object.assign({}, a, { viaResistor: true }));
            added = true;
          } else if (b && !a) {
            levels.set(link.a.id, Object.assign({}, b, { viaResistor: true }));
            added = true;
          }
        });
        if (!added) break;
      }
      this._levels = levels;
      return levels;
    }

    /* Instantaneous phase of an AC source.
     *
     * Driven by the simulation clock, not by wall-clock time. Reading
     * performance.now() meant the same circuit produced a different voltage on
     * every evaluation -- a voltmeter across one 5 V AC source reported -4.76 V,
     * 1.54 V, 4.76 V and -1.55 V in succession -- so a reading could not be
     * reproduced and no test could depend on one. The simulation clock advances
     * with the frames the sketch runs, so a circuit read twice in the same tick
     * gives the same answer. */
    acPhase(part) {
      const freq = Number(part.props && part.props.frequency != null ? part.props.frequency : 50);
      return Math.sin(2 * Math.PI * freq * (this.time / 1000));
    }

    /* RMS voltage of an AC source, which is what a meter would display. */
    acRms(part) {
      const peak = Number(part.props && part.props.voltage != null ? part.props.voltage : 5);
      return Math.abs(peak) / Math.SQRT2;
    }

    /* ---------------- analog sensors ---------------- */
    readAnalog(channel) {
      const pinId = 'A' + AC.clamp(Math.trunc(channel), 0, 7);
      const net = this.pinNet(pinId);
      if (!net) return 0;
      const board = this.board;
      if (!board) return 0;
      /* A PWM output on the same net switches 0/5 V; analogRead sees one of
         those instantaneous levels, not the averaged voltage. */
      for (const p of Object.keys(this.modes)) {
        if (this.modes[p] === MODE_OUTPUT && this.isPwmPin(p)) {
          const raw = Number(this.outputs[p] || 0);
          if (raw > 0 && raw < 255 && this.nets.netOf(board.id, p) === net) {
            const phase = (this.time * 490) % 1;
            return phase < raw / 255 ? 1023 : 0;
          }
        }
      }
      const gnd =
        this.nets.netOf(board.id, 'GND') ||
        this.nets.netOf(board.id, 'GND1') ||
        this.nets.netOf(board.id, 'GND2');
      /* Use the actual solved node voltage at the analog pin (relative to the
         board's ground) and the Uno's default 5 V ADC reference. This handles
         potentiometers, fixed dividers, loaded dividers, LDRs (with or without
         a fixed resistor), LEDs in a divider and TMP36 outputs uniformly,
         instead of re-deriving each one from digital logic levels. */
      let sol = null;
      try {
        sol = this.dcSolve({
          com: gnd || undefined,
          probe: net,
          includeSources: true,
          includeMeters: true,
          metersForBurn: true,
        });
      } catch (e) {
        sol = null;
      }
      if (sol) {
        const v = gnd ? sol.nodeVoltage(net) - sol.nodeVoltage(gnd) : sol.nodeVoltage(net);
        if (isFinite(v)) return Math.round(AC.clamp((v / (this.analogRefVolts || 5)) * 1023, 0, 1023));
      }
      /* Fallback for a completely un-driven project: preserve the old logic
         level mapping rather than inventing a voltage. */
      const lvl = this.levelOfPin(pinId);
      if (lvl >= 0) return Math.round((lvl / 255) * 1023);
      return 0;
    }

    netLevel(part, pinId) {
      const net = this.nets.netOf(part.id, pinId);
      if (!net) return -1;
      const e = this.computeLevels().get(net.id);
      return e ? e.level : -1;
    }

    /* Is a resistor genuinely IN SERIES with this LED?
     *
     * "Protected" used to mean "some resistor exists somewhere in the project",
     * which is wrong both ways: a bare LED on a battery counted as protected
     * because an unrelated resistor sat elsewhere on the board, and the burn
     * message then told the user to "use a larger series resistor" when none was
     * in the loop. The real test is a cut test: remove that resistor from the
     * wiring; if the LED can then no longer be reached from the supply on one
     * side and returned to it on the other, the resistor is in the LED's loop and
     * limits its current (a resistor shared by several LEDs qualifies; one in a
     * parallel branch does not). */
    resistorInSeries(part) {
      const def = AC.catalog[part.type];
      if (!def) return false;
      const pinIds = part.type === 'led' ? ['A', 'C'] : null;
      if (!pinIds) return false;
      const aNet = this.nets.netOf(part.id, 'A');
      const cNet = this.nets.netOf(part.id, 'C');
      if (!aNet || !cNet || aNet === cNet) return false;
      /* Nets that are driven: any supply terminal or board pin. */
      const driven = new Set();
      this.project.parts.forEach((p) => {
        const d = AC.catalog[p.type];
        if (!d) return;
        if (p.type === 'battery-9v' || p.type === 'ac-source' || p.type === 'arduino-uno') {
          d.pins.forEach((pin) => {
            const n = this.nets.netOf(p.id, pin.id);
            if (n) driven.add(n.id);
          });
        }
      });
      /* Edges: every part except supplies, board, breadboard and this LED. */
      const edgesOf = (skipId) => {
        const adj = new Map();
        const add = (x, y) => {
          if (!adj.has(x)) adj.set(x, new Set());
          adj.get(x).add(y);
        };
        this.project.parts.forEach((p) => {
          if (p.id === part.id || p.id === skipId) return;
          if (['battery-9v', 'ac-source', 'arduino-uno', 'breadboard'].indexOf(p.type) >= 0) return;
          /* A voltmeter or ohmmeter passes no meaningful current, so it is not a
             route around a resistor. An ammeter (a 1 mOhm shunt) is. */
          if (p.type === 'multimeter' && !(p.props && p.props.mode === 'current')) return;
          const d = AC.catalog[p.type];
          if (!d) return;
          const nets = d.pins
            .filter((pin) => pin.kind !== 'hole')
            .map((pin) => this.nets.netOf(p.id, pin.id))
            .filter(Boolean);
          nets.forEach((x) => nets.forEach((y) => x !== y && add(x.id, y.id)));
        });
        return adj;
      };
      const reachesDriven = (start, adj) => {
        const seen = new Set([start.id]);
        const stack = [start.id];
        while (stack.length) {
          const id = stack.pop();
          if (driven.has(id)) return true;
          (adj.get(id) || []).forEach((n) => {
            if (!seen.has(n)) {
              seen.add(n);
              stack.push(n);
            }
          });
        }
        return false;
      };
      /* Any resistive current-limiting part qualifies, not just a literal
         resistor: a potentiometer track and a photoresistor both limit LED
         current in the same way. */
      const limiters = this.project.parts.filter(
        (p) => p.type === 'resistor' || p.type === 'potentiometer' || p.type === 'photoresistor'
      );
      return limiters.some((r) => {
        const adj = edgesOf(r.id);
        /* Without this limiter the LED can no longer be supplied AND returned. */
        return (
          !(reachesDriven(aNet, adj) && reachesDriven(cNet, adj)) && this.resistorTouchesLoop(r, aNet, cNet)
        );
      });
    }

    /* The limiter must actually belong to this LED's loop, not merely be a cut
       somewhere unrelated: one of its terminals must be passively connected to
       one of the LED's nets. */
    resistorTouchesLoop(resistor, aNet, cNet) {
      const near = new Set([...this.passiveReach(aNet, null), ...this.passiveReach(cNet, null)]);
      const def = AC.catalog[resistor.type];
      const pins = def && def.pins ? def.pins.map((p) => p.id) : ['1', '2'];
      return pins.some((pin) => {
        const n = this.nets.netOf(resistor.id, pin);
        return n && near.has(n.id);
      });
    }

    nominateBurn(part, ratio, info) {
      if (!this._burnCandidates) this.markBurned(part, info);
      else this._burnCandidates.push({ part, ratio: isFinite(ratio) ? ratio : 1e9, info });
    }

    /* Sum of the resistors placed directly in series with the given pins.
       Used to turn an ideal 5 V level into a realistic LED current. */
    seriesResistance(part, pinIds) {
      const seen = new Set();
      let total = 0;
      pinIds.forEach((pinId) => {
        const net = this.nets.netOf(part.id, pinId);
        if (!net) return;
        this.nets.resistorLinks.forEach((link) => {
          if (link.a !== net && link.b !== net) return;
          if (seen.has(link.partId)) return;
          seen.add(link.partId);
          total += Number(link.value) || 0;
        });
      });
      return total;
    }

    /* Forward-voltage drop of a LED/RGB channel sitting on the far side of the
       given pin of a two-terminal part such as a resistor. Returns 0 when the
       far pin feeds nothing that drops a diode voltage. */
    forwardDropBeyond(part, fromPinId) {
      const def = AC.partDef && AC.partDef(part);
      if (!def || def.pins.length !== 2) return 0;
      const other = def.pins.find((p) => p.id !== fromPinId);
      if (!other) return 0;
      const farNet = this.nets.netOf(part.id, other.id);
      if (!farNet) return 0;
      let drop = 0;
      this.project.parts.forEach((p) => {
        if (p.type !== 'led' && p.type !== 'rgb-led') return;
        const d = AC.partDef(p);
        if (!d) return;
        const touches = d.pins.some((pin) => this.nets.netOf(p.id, pin.id) === farNet);
        if (!touches) return;
        const spec = AC.ledSpec ? AC.ledSpec((p.props && p.props.color) || 'red') : { vf: 1.8 };
        drop = Math.max(drop, spec.vf || 1.8);
      });
      return drop;
    }

    /* Estimate the current an output pin has to source (HIGH) or sink (LOW),
       in amps. The ATmega328P output driver has a few dozen ohms of internal
       resistance, so a pin wired straight into a short or a bare LED would
       really see 100 mA or more — far past the 40 mA absolute maximum — and
       the pin, not just the LED, is destroyed. This walks the parts that hang
       off the pin's net and adds up what they would draw. */
    pinLoadCurrent(pinId, boardId) {
      const net = this.pinNet(pinId, boardId);
      if (!net) return 0;
      const gnd = ['GND', 'GND1', 'GND2'].map((p) => this.pinNet(p, boardId)).filter(Boolean);
      const high = (this.outputs[pinId] || 0) > 127;
      /* A pin tied straight to ground (while HIGH) or to a supply rail (while
         LOW) is a dead short through the driver. */
      if (high && gnd.indexOf(net) >= 0) return 1e3;
      const rails = ['5V', '3V3'].map((p) => this.pinNet(p, boardId)).filter(Boolean);
      if (!high && rails.indexOf(net) >= 0) return 1e3;

      let total = 0;
      this.project.parts.forEach((part) => {
        const def = AC.partDef && AC.partDef(part);
        if (!def || part.type === 'arduino-uno') return;
        def.pins.forEach((pin) => {
          const other = this.nets.netOf(part.id, pin.id);
          if (other !== net) return;
          /* Resistance through this part to ground. A resistor in series is
             the usual limiter; without one the driver's internal resistance
             dominates. */
          const series = this.seriesResistance(part, [pin.id]);
          if (part.type === 'led' || part.type === 'rgb-led') {
            const colorName =
              part.type === 'led'
                ? (part.props && part.props.color) || 'red'
                : pin.id === 'R'
                  ? 'red'
                  : pin.id === 'G'
                    ? 'green'
                    : 'blue';
            const spec = AC.ledSpec ? AC.ledSpec(colorName) : { vf: 1.8 };
            const r = series > 0 ? series : 25;
            total += Math.max(0, 5 - (spec.vf || 1.8)) / r;
          } else if (part.type === 'resistor') {
            const r = Number((part.props && part.props.value) || 220);
            /* The resistor carries whatever sits on its far pin — typically an
               LED, so subtract that LED's forward drop instead of assuming all
               5 V lands across the resistor. */
            const drop = this.forwardDropBeyond(part, pin.id);
            total += r > 0 ? Math.max(0, 5 - drop) / r : 1e3;
          } else if (part.type === 'buzzer' || part.type === 'servo') {
            /* These draw tens of mA on their own; not a pin-destroying load. */
            total += 0.02;
          }
        });
      });
      return total;
    }

    /* Current drawn from one of the board's supply rails (5V or 3V3) by every
       part powered from it. Servos and buzzers are the usual culprits — a
       single stalled servo pulls far more than the whole chip can supply. */
    railCurrent(railPin, boardId, solvedSolution) {
      const board = boardId ? this.boards.find((b) => b.id === boardId) : this.board;
      if (!board) return 0;
      /* The rail current is a real circuit quantity: ask the DC solver for the
         current delivered by this board's own 5V/3V3 source. That automatically
         includes modules behind a series ammeter, breadboard jumpers or closed
         switches, and keeps board budgets consistent with meter readings.
         _statesPass() passes its already-solved circuit so each board does not
         trigger another full DC solve on every frame. */
      try {
        const sol =
          solvedSolution && solvedSolution.sources && solvedSolution.sourceCurrents
            ? solvedSolution
            : this.dcSolve({ includeSources: true, includeMeters: true, metersForBurn: true });
        if (sol && sol.sources && sol.sourceCurrents) {
          const k = sol.sources.findIndex(
            (s) => s.tag === 'rail' && s.boardId === board.id && s.railPin === railPin
          );
          if (k >= 0) {
            const amps = Math.abs(Number(sol.sourceCurrents[k]) || 0);
            if (isFinite(amps)) return amps;
          }
        }
      } catch (e) {
        /* fall through to the topological budget estimate */
      }
      const net = this.pinNet(railPin, board.id);
      if (!net) return 0;
      /* Fallback when the rail is externally driven (so no board source was
         stamped): walk through low-ohm series parts (ammeter shunt, closed
         switch, breadboard) rather than requiring exact net identity. */
      const reach = new Set(this.reachableThroughPassives(net, 0.05).map((n) => n.id));
      reach.add(net.id);
      let total = 0;
      this.project.parts.forEach((part) => {
        const def = AC.partDef && AC.partDef(part);
        if (!def || part.type === 'arduino-uno') return;
        const feedPins = def.pins.filter((pin) => {
          const n = this.nets.netOf(part.id, pin.id);
          return n && reach.has(n.id);
        });
        if (!feedPins.length) return;
        const series = this.seriesResistance(
          part,
          feedPins.map((p) => p.id)
        );
        if (part.type === 'led' || part.type === 'rgb-led') {
          const colorName = part.type === 'led' ? (part.props && part.props.color) || 'red' : 'white';
          const spec = AC.ledSpec ? AC.ledSpec(colorName) : { vf: 1.8 };
          const r = series > 0 ? series : 25;
          total += Math.max(0, 5 - (spec.vf || 1.8)) / r;
        } else if (part.type === 'resistor') {
          const r = Number((part.props && part.props.value) || 220);
          total += r > 0 ? 5 / r : 1e3;
        } else if (part.type === 'servo') {
          total += 0.15;
        } else if (part.type === 'buzzer') {
          total += 0.03;
        } else if (part.type === 'ultrasonic') {
          total += 0.015;
        } else if (part.type === 'lcd') {
          total += 0.002;
        } else if (part.type === 'tmp36') {
          total += 0.00005;
        }
      });
      return total;
    }

    /* Nets reachable from `net` through parts that barely impede a signal.
     *
     * A 1 mOhm ammeter shunt is electrically invisible, so a buzzer or an echo
     * line behind one must behave exactly as if the meter were not there. Part
     * lookup used to compare net names exactly, which made any part in series
     * silence the buzzer and blank the echo. `maxOhms` bounds what counts as a
     * connection: a shunt or a wire for a tone, anything a high-impedance TTL
     * input can see for an echo. */
    reachableThroughPassives(net, maxOhms) {
      const out = [net];
      if (!net) return out;
      const seen = new Set([net.id]);
      for (let pass = 0; pass < 12; pass += 1) {
        let added = false;
        this.project.parts.forEach((part) => {
          const def = AC.partDef && AC.partDef(part);
          if (!def || !def.pins || def.pins.length !== 2) return;
          let ohms = null;
          if (part.type === 'multimeter') {
            if ((part.props && part.props.mode) === 'current') ohms = 1e-3;
          } else if (part.type === 'resistor') {
            ohms = Number((part.props && part.props.value) || 220);
          }
          if (ohms == null || ohms > maxOhms) return;
          const a = this.nets.netOf(part.id, def.pins[0].id);
          const b = this.nets.netOf(part.id, def.pins[1].id);
          if (!a || !b || a === b) return;
          if (seen.has(a.id) && !seen.has(b.id)) {
            seen.add(b.id);
            out.push(b);
            added = true;
          } else if (seen.has(b.id) && !seen.has(a.id)) {
            seen.add(a.id);
            out.push(a);
            added = true;
          }
        });
        if (!added) break;
      }
      return out;
    }

    /* ---------------- outputs ---------------- */
    tone(pinId, freq, duration) {
      const net = this.pinNet(pinId);
      if (!net) return;
      /* A buzzer behind a series ammeter is still on this pin: the shunt is a
         milliohm. Reach through parts that do not impede the drive. */
      const reach = this.reachableThroughPassives(net, 10);
      const onNet = new Set(reach.map((n) => n.id));
      const targets = [];
      for (const part of this.project.parts) {
        if (part.type !== 'buzzer') continue;
        const p1 = this.nets.netOf(part.id, '1');
        const p2 = this.nets.netOf(part.id, '2');
        const on1 = !!p1 && onNet.has(p1.id),
          on2 = !!p2 && onNet.has(p2.id);
        if (!on1 && !on2) continue;
        if (on1 && on2) continue; /* legs shorted: no voltage across the piezo */
        /* Both legs need a return path; one floating leg makes no sound. */
        if (this.netLevel(part, on1 ? '2' : '1') < 0) continue;
        targets.push(part);
      }
      const at = AC.clamp(freq, 20, 12000);
      const until = duration && duration > 0 ? this.time + duration : null;
      /* Every buzzer wired to the pin is driven by that pin. Stopping at the
         first match made one of thirty parallel buzzers sound. */
      targets.forEach((part) => {
        this.toneState[part.id] = { freq: at, until, pin: pinId };
      });
      /* tone() really does drive the pin: a 5 V square wave at the note's
         frequency. At DC its mean is half the rail, so a voltmeter on the pin
         reads about 2.5 V and an LED in the path sees a dim average. Leaving
         the pin undriven made the meter read 0.0 mV while the note played. */
      this.modes[pinId] = MODE_OUTPUT;
      this.outputs[pinId] = 128;
      /* The pin keeps its drive for the tone's lifetime, whether or not a
         buzzer is attached: tone() drives the pin either way. */
      this.tonePins[pinId] = { until };
      this._levels = null;
      this._states = null;
    }

    /* The pin is released when its tone expires. An open-ended tone keeps
       driving until noTone() is called, exactly like the buzzer it feeds. */
    releaseTonePins() {
      Object.keys(this.tonePins).forEach((pinId) => {
        const t = this.tonePins[pinId] || {};
        if (t.until == null) return;
        if (this.time < t.until) return;
        delete this.tonePins[pinId];
        /* A real board leaves the pin low when the tone ends. */
        this.outputs[pinId] = 0;
        this.modes[pinId] = MODE_OUTPUT;
        this._levels = null;
        this._states = null;
      });
    }

    noTone(pinId) {
      const net = this.pinNet(pinId);
      if (!net) return;
      const onNet = new Set(this.reachableThroughPassives(net, 10).map((n) => n.id));
      for (const part of this.project.parts) {
        if (part.type !== 'buzzer') continue;
        const p1 = this.nets.netOf(part.id, '1');
        const p2 = this.nets.netOf(part.id, '2');
        if ((p1 && onNet.has(p1.id)) || (p2 && onNet.has(p2.id))) delete this.toneState[part.id];
      }
      delete this.tonePins[pinId];
      this.outputs[pinId] = 0;
      this.modes[pinId] = MODE_OUTPUT;
      this._levels = null;
      this._states = null;
    }

    pulseIn(pinId, state, timeoutUs) {
      /* tone()/PWM square waves: return the high or low half-period width. */
      const tpart = this.tonePins && this.tonePins[pinId];
      if (tpart && this.toneState && this.toneState[tpart]) {
        const f = Number(this.toneState[tpart].freq) || 440;
        const half = Math.round(1e6 / (2 * f));
        return half;
      }
      if (this.modes[pinId] === MODE_OUTPUT && this.isPwmPin(pinId)) {
        const lvlOut = Number(this.outputs[pinId] || 0);
        if (lvlOut > 0 && lvlOut < 255) {
          const periodUs = 1e6 / 490;
          const highUs = Math.round((periodUs * lvlOut) / 255);
          return state ? highUs : Math.round(periodUs - highUs);
        }
      }
      if (state === 0 || state === 1) {
        const rec = this._lastPulse && this._lastPulse[pinId];
        if (rec && rec[state] > 0) return Math.round(rec[state] * 1e6);
      }
      const net = this.pinNet(pinId);
      if (!net) return 0;
      /* A wire holding this node at ground or a rail means there is no edge to
         time. The sensor's ECHO behind such a wire used to report a full echo
         because only the sensor's own net was examined. */
      const clamped = this.boards.some((b) => {
        const gnds = ['GND', 'GND1', 'GND2'].map((p) => this.nets.netOf(b.id, p));
        const rails = ['5V', '3V3', 'VIN'].map((p) => this.nets.netOf(b.id, p));
        return gnds.indexOf(net) >= 0 || rails.indexOf(net) >= 0;
      });
      if (clamped) return 0;
      /* A TTL input sees the echo through a series resistor or a meter shunt. */
      const onNet = new Set(this.reachableThroughPassives(net, Infinity).map((n) => n.id));
      for (const part of this.project.parts) {
        if (part.type !== 'ultrasonic') continue;
        const echo = this.nets.netOf(part.id, 'ECHO');
        if (!echo || !onNet.has(echo.id)) continue;
        if (this.burned[part.id]) continue;
        if (!(this.netLevel(part, 'VCC') > 127)) continue;
        const g = this.netLevel(part, 'GND');
        if (g < 0 || g > 64) continue;
        /* The sensor only sends an echo after its TRIG input has been
           pulsed. One trigger produces one echo pulse. */
        const trigAt = this.lastTrig[part.id];
        if (trigAt == null || this.time - trigAt > 50) continue;
        const dist = Number(part.props && part.props.distance != null ? part.props.distance : 40);
        const us = Math.round(dist * 58);
        const timeout = timeoutUs || 1000000;
        if (us > timeout) return 0;
        delete this.lastTrig[part.id];
        return us;
      }
      return 0;
    }

    servoAttach(pinId) {
      /* Only a servo whose signal pin is actually on this net is driven; an
         unattached Servo object must not fall back to an arbitrary part.
         The motor also needs its own supply and ground to move. */
      const net = this.pinNet(pinId);
      if (!net) return null;
      for (const part of this.project.parts) {
        if (part.type !== 'servo') continue;
        if (this.burned[part.id]) continue;
        if (this.nets.netOf(part.id, 'S') !== net) continue;
        const supply = this.netLevel(part, 'V'),
          ground = this.netLevel(part, 'G');
        if (!(supply > 127 && ground >= 0 && ground < 64)) continue;
        if (this.servoState[part.id] == null) this.servoState[part.id] = { angle: 90 };
        return part.id;
      }
      return null;
    }

    servoWrite(partId, angle) {
      if (partId == null) return;
      if (this.burned[partId]) return;
      /* If its supply or ground is pulled while the sketch runs, the motor
         can no longer hold a position. */
      const part = this.project.parts.find((p) => p.id === partId);
      if (!part) return;
      const supply = this.netLevel(part, 'V'),
        ground = this.netLevel(part, 'G');
      if (!(supply > 127 && ground >= 0 && ground < 64)) return;
      this.servoState[partId] = { angle };
    }

    servoRead(partId) {
      return this.servoState[partId] ? this.servoState[partId].angle : 90;
    }

    lcdBind(pins, cols, rows) {
      const list = this.project.parts.filter((p) => p.type === 'lcd');
      if (!list.length) return null;
      let target = null;
      if (pins && pins.length >= 6) {
        /* A LiquidCrystal object drives the LCD whose RS, E and four data
           lines all match the pins passed to its constructor. */
        const want = ['RS', 'E', 'D4', 'D5', 'D6', 'D7'].map((line, i) => this.pinNet(this.pinName(pins[i])));
        if (want.some((n) => !n)) return null;
        target =
          list.find((p) =>
            want.every((net, i) => this.nets.netOf(p.id, ['RS', 'E', 'D4', 'D5', 'D6', 'D7'][i]) === net)
          ) || null;
        if (!target) return null;
      } else {
        target = list[0];
      }
      /* The display must be powered (VDD high, VSS at ground) to accept data. */
      if (!(this.netLevel(target, 'VDD') > 127)) return null;
      const vss = this.netLevel(target, 'VSS');
      if (vss < 0 || vss > 64) return null;
      if (!this.lcdState[target.id]) this.lcdState[target.id] = { lines: ['', ''], shift: 0, on: true };
      return target.id;
    }

    lcdClear(partId) {
      if (partId && this.lcdState[partId]) {
        this.lcdState[partId].lines = ['', ''];
        /* Clear home returns the display window to its base position. */
        this.lcdState[partId].shift = 0;
      }
    }

    /* display()/noDisplay(): the RAM keeps its contents, only the panel
       output is switched on or off. */
    lcdSetDisplay(partId, on) {
      if (!partId || !this.lcdState[partId]) return;
      this.lcdState[partId].on = !!on;
    }

    /* Shift the visible window over the (40-character) display RAM.
       Positive = content moves left (scrollDisplayLeft). */
    lcdShift(partId, delta) {
      if (!partId || !this.lcdState[partId]) return;
      const st = this.lcdState[partId];
      st.shift = AC.clamp((st.shift || 0) + delta, 0, 39);
    }

    lcdSetCursor() {}

    lcdPrint(partId, buffer) {
      if (!partId) return;
      const st = this.lcdState[partId] || { lines: ['', ''], shift: 0, on: true };
      st.lines = [buffer[0] || '', buffer[1] || ''];
      this.lcdState[partId] = st;
    }

    /* ---------------- serial ---------------- */
    serialWrite(text) {
      this.serialOut += text;
      if (this.serialOut.length > 40000) this.serialOut = this.serialOut.slice(-30000);
      if (this.onSerial) this.onSerial(text);
    }

    sendSerial(text) {
      this.serialIn += text;
    }

    serialAvailable() {
      return this.serialIn.length;
    }

    serialRead() {
      if (!this.serialIn.length) return -1;
      const c = this.serialIn.charCodeAt(0);
      this.serialIn = this.serialIn.slice(1);
      return c;
    }

    serialPeek() {
      return this.serialIn.length ? this.serialIn.charCodeAt(0) : -1;
    }

    /* ---------------- multimeter ---------------- */
    /* Modified nodal analysis of the circuit's DC operating point. The meter
       is simply another element: a 10 MΩ voltmeter, a 0.1 Ω ammeter shunt or
       a 1 V test source for the ohmmeter. The COM terminal is used as the
       reference so a meter always measures its own branch correctly, even
       when the rest of the board sits on a separate supply. */
    dcSolve(opts) {
      opts = opts || {};
      const netList = this.nets.nets;
      const netIndex = new Map();
      netList.forEach((net, i) => netIndex.set(net.id, i));
      if (!netList.length) return null;

      const comNet = opts.com || null;
      const probeNet = opts.probe || null;
      const refNet = comNet || netList.find((n) => n.kind === 'ground') || netList[0];
      let refIdx = netIndex.get(refNet.id);
      if (refIdx == null) return null;

      const resistors = [];
      const sources = [];
      const diodes = [];
      const sourcePairs = new Set();
      const addResistor = (a, b, value) => {
        if (!a || !b || a === b) return;
        const r = Number(value);
        if (!isFinite(r) || r <= 0) return;
        resistors.push({ a: netIndex.get(a.id), b: netIndex.get(b.id), r });
      };
      /* Nodes beyond the net list: the internal node of a battery sits between
         its ideal EMF and its internal resistance. */
      let extraNodes = 0;
      const addSource = (a, b, value, tag, partId) => {
        if (!a || !b || a === b) return null;
        const v = Number(value);
        if (!isFinite(v)) return null;
        const pair = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        if (sourcePairs.has(pair)) return null;
        sourcePairs.add(pair);
        const src = {
          a: netIndex.get(a.id),
          b: netIndex.get(b.id),
          v,
          tag: tag || '',
          partId: partId || null,
        };
        sources.push(src);
        return src;
      };
      /* A real battery is an EMF behind a resistance, not an ideal source: that
         resistance is what makes its terminal voltage fall as the load current
         rises, lets a short circuit be a finite (if enormous) current instead of
         an infinite one, and is why a flat battery cannot light an LED.

         The internal resistance also means two batteries on one net pair are
         NOT a singular pair of ideal sources: each gets its own internal node,
         so parallel batteries combine as their Thevenin equivalents just as
         they do on a bench. The old one-source-per-net-pair rule dropped the
         second battery silently, which made the same schematic behave
         differently depending on part order and never reported a reversed
         battery. Only ideal sources (AC, board rails) need the uniqueness
         guard; batteries are stamped individually. */
      const addBattery = (part, pos, neg, emf, rint) => {
        if (!pos || !neg || pos === neg) return false;
        const ia = netIndex.get(pos.id);
        const ib = netIndex.get(neg.id);
        const mid = netList.length + extraNodes++;
        resistors.push({ a: ia, b: mid, r: Math.max(1e-6, rint) });
        sources.push({ a: mid, b: ib, v: emf, tag: 'battery', partId: part.id });
        return true;
      };
      /* A resistance-mode meter is a 1 V test source behind its output
         resistance, and that source is CURRENT-LIMITED.

         The current limit is what makes a real meter a meter. Before it was
         modelled, the test source was an unbounded ideal voltage source: clipped
         across a resistor in a live loop it ADDED its 1 V to the battery EMF and
         shorted out the very element it was measuring, so a healthy
         9 V -> 220 ohm -> LED loop was reported as an LED destroyed by "713 mA"
         -- a current that was exactly (9 V + 1 V - 1.8 V) / 10 ohm, i.e. the
         resistor had vanished from the matrix. With compliance the source can
         only inject OHMETER_ISRC before its terminals collapse, so it can never
         out-drive a supply and can never damage a part.

         The element is stamped as the Norton equivalent of
         "1 V behind OHMETER_RINT, limited to OHMETER_ISRC": a current source of
         ISRC into the probe node, a current source of ISRC out of the internal
         node, and a conductance of 1/RINT between them. With no load the internal
         node floats up until the conductance carries the full ISRC, i.e. to
         ISRC * RINT = 1.2 mV -- which is what a real meter reads on a short.
         The reading is therefore taken from the terminals, not from a nominal
         1 V, so a reverse-biased meter honestly reports ~0 instead of inventing
         a resistance. */
      const addTestSource = (partId, probe, com) => {
        if (!probe || !com || probe === com) return null;
        const ia = netIndex.get(probe.id);
        const ib = netIndex.get(com.id);
        if (ia == null || ib == null) return null;
        const mid = netList.length + extraNodes++;
        resistors.push({ a: ia, b: mid, r: OHMETER_RINT });
        const src = {
          a: mid,
          b: ib,
          v: 0, // edge incident on `a` with this value; the real drive is `compliance` below
          tag: 'test',
          partId: partId || null,
          /* A bounded current source, not an ideal voltage source. `compliance`
             is the current injected into `a` and extracted from `b`; it is
             resolved in `assemble()` from the required source current. */
          compliance: OHMETER_ISRC,
          clamps: [],
        };
        /* Current-limited + voltage-clamped quadrant: when the external path
           cannot absorb OHMETER_ISRC without exceeding OHMETER_VCLAMP, the
           surplus current is shunted internally by a clamp diode across the
           terminals. Two opposite clamps keep both polarities bounded. */
        const clampPos = {
          a: ia,
          b: ib,
          vf: OHMETER_VCLAMP,
          rd: OHMETER_CLAMP_RD,
          on: false,
          clampFor: src,
        };
        const clampNeg = {
          a: ib,
          b: ia,
          vf: OHMETER_VCLAMP,
          rd: OHMETER_CLAMP_RD,
          on: false,
          clampFor: src,
        };
        src.clamps = [clampPos, clampNeg];
        diodes.push(clampPos, clampNeg);
        sources.push(src);
        return src;
      };

      /* External supplies take priority over the board's own rails.
       *
       * An ohmmeter does not remove the supply, it DEACTIVATES it: the ideal
       * EMF is replaced by a short while the supply's internal resistance
       * stays in the loop (the standard "zero the sources" rule). Deleting the
       * supply instead -- leaving an open circuit where a battery was --
       * gave a different resistance from the same loop with the battery
       * replaced by a wire, so `shortSources` stamps 0 V sources. */
      const driven = new Set();
      const shortSources = !!opts.shortSources;
      if (opts.includeSources !== false || shortSources) {
        this.project.parts.forEach((part) => {
          if (part.type === 'battery-9v') {
            const pos = this.nets.netOf(part.id, '+');
            const neg = this.nets.netOf(part.id, '-');
            const volts = shortSources ? 0 : AC.batteryVoltage(part);
            if (addBattery(part, pos, neg, volts, AC.batteryResistance(part))) {
              driven.add(pos.id);
              driven.add(neg.id);
            }
          } else if (part.type === 'ac-source') {
            const a = this.nets.netOf(part.id, '1');
            const b = this.nets.netOf(part.id, '2');
            const peak = Number(part.props && part.props.voltage != null ? part.props.voltage : 5);
            /* `opts.peakSources` evaluates the wave at its CREST instead of at
               the current instant. An ammeter on AC must display the RMS
               current, and the only way to get that from a single linear solve
               is to solve the circuit at the peak and divide by sqrt(2) -- the
               circuit is linear and resistive, so the current scales exactly
               with the source voltage. Sampling the live phase instead made the
               reading swing from 0 to the peak value every frame. */
            const wave = opts.peakSources
              ? 1
              : opts.acSourceWaves && opts.acSourceWaves[part.id] != null
                ? Number(opts.acSourceWaves[part.id])
                : opts.acInstant != null
                  ? Number(opts.acInstant)
                  : this.acPhase(part);
            if (shortSources) {
              /* Deactivated: a short, written as a tiny resistance so the
                 ohmmeter's own 1 V test source can still sit across the same
                 two nets without two ideal sources fighting. */
              if (a && b && a !== b) addResistor(a, b, 1e-6);
            } else if (addSource(a, b, peak * wave, 'ac', part.id)) {
              driven.add(a.id);
              driven.add(b.id);
            }
          }
        });
      }

      if (opts.includeSources !== false || shortSources) {
        /* One source per board, so a second board's 5 V rail and pins are live
           too. The first board keeps priority on a net shared by both. In
           resistance shortSources mode every board rail/pin source becomes a
           0 V short to the board ground, just like a battery EMF, so an
           ohmmeter/capacitor Thevenin solve sees the output driver's real
           return path instead of an open pin. */
        this.boards.forEach((board) => {
          const gnd =
            this.nets.netOf(board.id, 'GND') ||
            this.nets.netOf(board.id, 'GND1') ||
            this.nets.netOf(board.id, 'GND2');
          if (!gnd) return;
          [
            ['5V', 5],
            ['3V3', 3.3],
            ['VIN', 5],
          ].forEach(([pinId, volts]) => {
            const net = this.nets.netOf(board.id, pinId);
            if (!net || net === gnd || driven.has(net.id)) return;
            const src = addSource(net, gnd, shortSources ? 0 : volts, 'rail');
            if (src) {
              src.boardId = board.id;
              src.railPin = pinId;
              driven.add(net.id);
            }
          });
          Object.keys(this.modes).forEach((pinId) => {
            const net = this.nets.netOf(board.id, pinId);
            if (!net || net === gnd) return;
            if (this.modes[pinId] === MODE_PULLUP) {
              const rail = this.nets.netOf(board.id, '5V');
              if (rail) addResistor(net, rail, 30000);
              return;
            }
            if (this.modes[pinId] !== MODE_OUTPUT) return;
            if (driven.has(net.id)) return;
            const level = this.outputs[pinId] || 0;
            if (addSource(net, gnd, shortSources ? 0 : (5 * level) / 255, 'pin')) driven.add(net.id);
          });
        });
      }

      /* Passives and semiconductors. */
      this.project.parts.forEach((part) => {
        if (part.type === 'resistor') {
          const a = this.nets.netOf(part.id, '1');
          const b = this.nets.netOf(part.id, '2');
          addResistor(a, b, part.props && part.props.value != null ? part.props.value : 220);
        } else if (part.type === 'potentiometer') {
          const end1 = this.nets.netOf(part.id, '1');
          const wiper = this.nets.netOf(part.id, '2');
          const end3 = this.nets.netOf(part.id, '3');
          const pos =
            AC.clamp(Number(part.props && part.props.value != null ? part.props.value : 50), 0, 100) / 100;
          /* A true endpoint is a 0 ohm connection, not 1 ohm: use a tiny
             numerical short so the wiper really reaches the end terminal
             while keeping the nodal matrix well conditioned. */
          const rTop = 10000 * pos;
          const rBot = 10000 * (1 - pos);
          addResistor(end1, wiper, rTop > 0 ? rTop : 1e-6);
          addResistor(wiper, end3, rBot > 0 ? rBot : 1e-6);
        } else if (part.type === 'photoresistor') {
          const a = this.nets.netOf(part.id, '1');
          const b = this.nets.netOf(part.id, '2');
          const light = AC.clamp(
            Number(part.props && part.props.light != null ? part.props.light : 60),
            0,
            100
          );
          addResistor(a, b, Math.pow(10, 6 - 3 * (light / 100)));
        } else if (part.type === 'ultrasonic') {
          /* The sensor is a real load on its supply: about 15 mA at 5 V, which
             is what an ammeter in its VCC lead must read. Without this the
             part drew nothing and the ammeter reported 0.0 uA beside a sensor
             that was plainly powered. A burnt-out sensor is an open circuit. */
          if (this.burned[part.id]) return;
          addResistor(this.nets.netOf(part.id, 'VCC'), this.nets.netOf(part.id, 'GND'), 333);
        } else if (part.type === 'servo') {
          /* Idle/moving supply load consistent with the 0.15 A rail budget
             used by railCurrent(): 5 V / 0.15 A = 33.33 ohm. */
          if (this.burned[part.id]) return;
          addResistor(this.nets.netOf(part.id, 'V'), this.nets.netOf(part.id, 'G'), 5 / 0.15);
        } else if (part.type === 'lcd') {
          /* LCD module supply current ~2 mA at 5 V (logic + backlight budget
             already reported by railCurrent). */
          addResistor(this.nets.netOf(part.id, 'VDD'), this.nets.netOf(part.id, 'VSS'), 2500);
        } else if (part.type === 'buzzer') {
          /* Piezo/active buzzer supply current ~30 mA at 5 V, matching the
             board rail budget; sound state is still controlled by tone(). */
          addResistor(this.nets.netOf(part.id, '1'), this.nets.netOf(part.id, '2'), 5 / 0.03);
        } else if (part.type === 'tmp36') {
          if (this.burned[part.id]) return;
          const vcc = this.nets.netOf(part.id, 'VCC');
          const gnd = this.nets.netOf(part.id, 'GND');
          const vout = this.nets.netOf(part.id, 'VOUT');
          /* ~50 uA quiescent supply current (datasheet max). */
          addResistor(vcc, gnd, 100000);
          /* VOUT is a low-impedance analog output: 0.5 V + 10 mV/C when the
             sensor is powered, 0/high-Z when it is not. */
          if (vcc && gnd && vout && vcc !== gnd && vout !== gnd) {
            const vccLevel = this.netLevel(part, 'VCC');
            const gndLevel = this.netLevel(part, 'GND');
            if (vccLevel > 0 && gndLevel >= 0 && gndLevel < 64) {
              const temp = Number(part.props && part.props.temp != null ? part.props.temp : 22);
              addSource(vout, gnd, 0.5 + temp * 0.01, 'tmp36', part.id);
            }
          }
        } else if (part.type === 'seven-segment') {
          if (this.burned[part.id]) return;
          const com =
            (this.nets.netOf(part.id, 'com') && this.nets.netOf(part.id, 'com').terminals.length > 1
              ? this.nets.netOf(part.id, 'com')
              : null) ||
            (this.nets.netOf(part.id, 'com2') && this.nets.netOf(part.id, 'com2').terminals.length > 1
              ? this.nets.netOf(part.id, 'com2')
              : null) ||
            this.nets.netOf(part.id, 'com') ||
            this.nets.netOf(part.id, 'com2');
          if (com) {
            const comLevel =
              this.netLevel(part, 'com') >= 0 ? this.netLevel(part, 'com') : this.netLevel(part, 'com2');
            const commonAnode = comLevel > 127;
            const spec = (AC.ledSpec && AC.ledSpec('red')) || { vf: 1.8 };
            ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].forEach((segPin) => {
              const segNet = this.nets.netOf(part.id, segPin);
              if (!segNet || segNet === com) return;
              const anode = commonAnode ? com : segNet;
              const cathode = commonAnode ? segNet : com;
              // Do not stamp a segment whose common/segment nets are the same.
              const ai = netIndex.get(anode.id);
              const bi = netIndex.get(cathode.id);
              if (ai == null || bi == null || ai === bi) return;
              diodes.push({
                a: ai,
                b: bi,
                vf: spec.vf || 1.8,
                rd: LED_RD,
                on: false,
                partId: part.id,
                pinId: segPin,
              });
            });
          }
        } else if (part.type === 'capacitor') {
          /* A capacitor is an OPEN circuit at DC, but not a dead one: it holds
             whatever voltage it has charged to, and that charge pushes current
             around the rest of the circuit. Modelling it as a plain gap made a
             voltmeter across a part that was visibly at 5 V still read the full
             supply, and made the part electrically inert.

             So it is stamped as a voltage source of its own stored voltage.
             The stored voltage is advanced over time by
             `integrateCapacitors()`, which is what gives the part its RC
             behaviour. An uncharged capacitor has v = 0, i.e. a short at DC,
             which is exactly what a 0 V source is.

             `shortSources` (resistance mode) must still see it as a gap rather
             than a live source, or an ohmmeter would be measuring a battery. */
          if (shortSources) return;
          /* `openCapacitors` exists for the capacitor integrator: it needs the
             voltage the rest of the network presents to a capacitor that is NOT
             there. Stamping the cap's own stored voltage into that solve would
             make the cap hold itself where it is and it could never charge. */
          if (opts.openCapacitors) return;
          let vc;
          if (opts.capVoltages) {
            /* Coupled capacitor integration stamps one representative voltage
               source per parallel group and asks for the branch current; caps
               not in the map are redundant parallel members. */
            if (!Object.prototype.hasOwnProperty.call(opts.capVoltages, part.id)) return;
            vc = Number(opts.capVoltages[part.id]) || 0;
          } else {
            const cs = this.capState && this.capState[part.id];
            vc = cs ? Number(cs.v) || 0 : 0;
          }
          const a = this.nets.netOf(part.id, '1');
          const b = this.nets.netOf(part.id, '2');
          if (a && b && a !== b) {
            /* Acyclic capacitor networks can stamp ideal voltage sources: fewer
               nodes/rows makes first-time model extraction ~3x faster. Only
               looped parallel branches need the tiny 1e-6 ohm series
               resistance to keep branch currents determinate. */
            if (opts.capIdeal) {
              if (addSource(a, b, vc, 'capacitor', part.id)) return;
            }
            const ia = netIndex.get(a.id);
            const ib = netIndex.get(b.id);
            if (ia != null && ib != null) {
              const mid = netList.length + extraNodes++;
              resistors.push({ a: ia, b: mid, r: 1e-6 });
              sources.push({ a: mid, b: ib, v: vc, tag: 'capacitor', partId: part.id });
            }
          }
        } else if (part.type === 'led') {
          /* A destroyed LED is an open circuit. It must leave the matrix, or the
             solver keeps pushing hundreds of mA through a part the UI shows as
             dead and every meter and neighbouring LED reads a circuit that no
             longer exists. */
          if (this.burned[part.id]) return;
          const spec = (AC.ledSpec && AC.ledSpec((part.props && part.props.color) || 'red')) || { vf: 1.8 };
          diodes.push({
            a: netIndex.get((this.nets.netOf(part.id, 'A') || {}).id),
            b: netIndex.get((this.nets.netOf(part.id, 'C') || {}).id),
            vf: spec.vf || 1.8,
            /* rd: the LED's dynamic (on) resistance, ohms. With the colour's
               base vf this reproduces the datasheet curve: a red LED's vf is
               1.80 V typical at 20 mA with vf(min) 1.8 and vf(max) 2.3, so
               V(20 mA) = 1.8 + 0.020*rd = 2.0 V at the typical point with
               rd = 10. The previous value of 20 put every reading at the
               datasheet maximum and made a lit LED read 2.40 V at 30 mA,
               roughly 0.5 V above any real part. */
            rd: LED_RD,
            on: false,
            /* Tagged so the per-part status pass can read this diode's solved
               current back out, instead of re-deriving it from logic levels. */
            partId: part.id,
            pinId: 'A',
          });
        } else if (part.type === 'rgb-led') {
          if (this.burned[part.id]) return;
          const cathode = this.nets.netOf(part.id, 'C');
          [
            ['R', 'red'],
            ['G', 'green'],
            ['B', 'blue'],
          ].forEach(([pinId, color]) => {
            const spec = (AC.ledSpec && AC.ledSpec(color)) || { vf: 1.8 };
            diodes.push({
              a: netIndex.get((this.nets.netOf(part.id, pinId) || {}).id),
              b: netIndex.get((cathode || {}).id),
              vf: spec.vf || 1.8,
              rd: LED_RD,
              on: false,
              partId: part.id,
              pinId: pinId,
            });
          });
        }
      });

      /* Meter element. */
      if (comNet && probeNet && comNet !== probeNet) {
        if (opts.mode === 'current') addResistor(comNet, probeNet, AMMETER_SHUNT);
        else if (opts.mode === 'voltage') addResistor(comNet, probeNet, VOLTMETER_INPUT);
      }
      /* Other meters on the board are part of the circuit, but only the ones
         that actually sit on the branch being measured. Every meter is a real
         element -- an ammeter is a 0.1 Ω shunt and an ohmmeter stamps a 1 V test
         source -- so stamping all of them regardless of position let a third
         meter change what a second meter read. A dial moved on one meter made
         the others drift, which no real instrument does.
        
         An ammeter only belongs in the network if it lies on the measured
         branch: its terminals are the probe terminals, or they are in series
         with them (one end shared with a probe net, the other end on a net that
         is not a supply rail). Anything else is a different loop and must be
         left out. Voltmeters draw ~nothing and are harmless, but they are left
         out on the same rule so the result does not depend on unrelated parts. */
      /* Other meters on the board are part of the real circuit and are stamped
         into every solve.

         An ammeter is a 0.1 Ω shunt, so in a series loop it is often the only
         thing closing the circuit: leave it out and a lit LED fed through a
         meter appears to draw nothing while the meter itself shows a healthy
         current. A voltmeter is a 10 MΩ input and a predominantly open circuit,
         which is exactly what a real one is -- if a series meter is switched to
         volts the loop really does stop conducting, and the simulator must say
         so rather than pretend the LED is still lit.

         An earlier version of this code tried to stamp only the meters that sat
         directly on the measured branch, to stop one meter's dial affecting
         another's reading. That was wrong: the series ammeter feeding the very
         branch being measured lives one node upstream of the probe, so the
         filter excluded it, opened the circuit, and made a voltmeter across a
         glowing LED read 0.0 mV. Every meter is part of the circuit; including
         them all is what keeps a branch honest. */
      if (opts.includeMeters !== false && this.project) {
        this.project.parts.forEach((p) => {
          if (p.type !== 'multimeter') return;
          if (p.id === opts.skipMeterId) return;
          const mCom = this.nets.netOf(p.id, 'COM');
          const mProbe = this.nets.netOf(p.id, 'PROBE');
          if (!mCom || !mProbe || mCom === mProbe) return;
          const mMode = (p.props && p.props.mode) || 'voltage';
          /* When solving for "can this part survive?", a resistance-mode meter
             is not part of the circuit at all.

             An ohmmeter is a measuring instrument, not a power source. Letting
             one decide a part's fate meant that clipping a meter dialled to ohms
             across a resistor destroyed a perfectly healthy LED and blamed it on
             a 713 mA current that came from the meter. The burn decision asks a
             physical question about the user's circuit, so it is answered
             without the ohmmeters. Ammeters and voltmeters stay: an ammeter can
             genuinely close a loop and a voltmeter in series genuinely opens one. */
          if (opts.metersForBurn && mMode === 'resistance') return;
          if (mMode === 'current') addResistor(mCom, mProbe, AMMETER_SHUNT);
          else if (mMode === 'voltage') addResistor(mCom, mProbe, VOLTMETER_INPUT);
          else if (mMode === 'resistance') addTestSource(p.id, mProbe, mCom);
        });
      }
      let testSource = null;
      if (opts.mode === 'resistance' && comNet && probeNet && comNet !== probeNet) {
        /* This meter's own test source. Every other resistance-mode meter was
           already stamped above, so all instruments solve the same world. */
        testSource = addTestSource(opts.skipMeterId, probeNet, comNet);
      }

      /* Compact the node set: most boards have dozens of unconnected pins,
         and including every floating net in the dense matrix made a four-Uno
         circuit ~5x slower than necessary. Any node touched by a stamped
         element, diode, source, meter reference or probe stays; unused pins
         are simply reported as 0 V by nodeVoltage(). */
      const oldNodeCount = netList.length + extraNodes;
      const oldToNew = new Array(oldNodeCount).fill(-1);
      const usedNodes = new Set([refIdx]);
      if (comNet) {
        const ci = netIndex.get(comNet.id);
        if (ci != null) usedNodes.add(ci);
      }
      if (probeNet) {
        const pi = netIndex.get(probeNet.id);
        if (pi != null) usedNodes.add(pi);
      }
      resistors.forEach((r) => {
        if (r.a != null) usedNodes.add(r.a);
        if (r.b != null) usedNodes.add(r.b);
      });
      sources.forEach((s) => {
        if (s.a != null) usedNodes.add(s.a);
        if (s.b != null) usedNodes.add(s.b);
      });
      diodes.forEach((d) => {
        if (d.a != null) usedNodes.add(d.a);
        if (d.b != null) usedNodes.add(d.b);
      });
      let compact = 0;
      Array.from(usedNodes)
        .sort((a, b) => a - b)
        .forEach((old) => {
          oldToNew[old] = compact++;
        });
      const mapIdx = (old) => (old == null ? old : oldToNew[old]);
      resistors.forEach((r) => {
        r.a = mapIdx(r.a);
        r.b = mapIdx(r.b);
      });
      sources.forEach((s) => {
        s.a = mapIdx(s.a);
        s.b = mapIdx(s.b);
      });
      diodes.forEach((d) => {
        d.a = mapIdx(d.a);
        d.b = mapIdx(d.b);
      });
      refIdx = oldToNew[refIdx];
      const nodeCount = compact;
      const varOf = new Array(nodeCount).fill(-1);
      let nodeVars = 0;
      for (let i = 0; i < nodeCount; i++) if (i !== refIdx) varOf[i] = nodeVars++;
      /* Only voltage sources need a matrix row for their branch current. A
         current-limited ohmmeter source is a plain current injection, so it gets
         no row; `rowOf[k]` is -1 for it and the index of its row otherwise. */
      const rowOf = new Array(sources.length).fill(-1);
      let rowCount = 0;
      sources.forEach((s, k) => {
        if (s.compliance == null) rowOf[k] = nodeVars + rowCount++;
      });
      const size = nodeVars + rowCount;

      const G_JUNCTION = 1e-13; // siemens, leakage across every diode junction
      const G_FLOAT_REF = 1e-13; // siemens, one per floating sub-network

      /* Group nodes that are electrically linked (a diode counts as a link even
         when off, since it can turn on), then pick one node from each group that
         does not contain the reference. */
      const group = Array.from({ length: nodeCount }, (_, i) => i);
      const root = (i) => {
        while (group[i] !== i) {
          group[i] = group[group[i]];
          i = group[i];
        }
        return i;
      };
      const link = (i, j) => {
        if (i == null || j == null) return;
        const ri = root(i),
          rj = root(j);
        if (ri !== rj) group[ri] = rj;
      };
      resistors.forEach((r) => link(r.a, r.b));
      sources.forEach((src) => link(src.a, src.b));
      diodes.forEach((d) => link(d.a, d.b));
      const refRoot = root(refIdx);
      const floatingRefs = new Map();
      for (let i = 0; i < nodeCount; i++) {
        if (i === refIdx) continue;
        const r = root(i);
        if (r !== refRoot && !floatingRefs.has(r)) floatingRefs.set(r, i);
      }

      const assemble = () => {
        const A = Array.from({ length: size }, () => new Array(size).fill(0));
        const b = new Array(size).fill(0);
        const stampG = (ia, ib, g) => {
          if (ia >= 0) A[ia][ia] += g;
          if (ib >= 0) A[ib][ib] += g;
          if (ia >= 0 && ib >= 0) {
            A[ia][ib] -= g;
            A[ib][ia] -= g;
          }
        };
        resistors.forEach((r) => {
          const ia = varOf[r.a],
            ib = varOf[r.b];
          if (ia < 0 && ib < 0) return;
          stampG(ia, ib, 1 / r.r);
        });
        diodes.forEach((d) => {
          if (!d.on || d.a == null || d.b == null) return;
          const ia = varOf[d.a],
            ib = varOf[d.b];
          if (ia < 0 && ib < 0) return;
          const g = 1 / d.rd;
          stampG(ia, ib, g);
          if (ia >= 0) b[ia] += g * d.vf;
          if (ib >= 0) b[ib] -= g * d.vf;
        });
        sources.forEach((s, k) => {
          if (s.compliance != null) {
            /* A current-limited ohmmeter test source is a genuine current
             * source, not a voltage source: it contributes its compliance
             * current into node `a` and out of node `b`, and carries no matrix
             * row and no extra unknown. That is what stops it from
             * out-drivering a battery in the same circuit. */
            const ia = varOf[s.a],
              ib = varOf[s.b];
            if (ia >= 0) b[ia] += s.compliance;
            if (ib >= 0) b[ib] -= s.compliance;
            return;
          }
          const ia = varOf[s.a],
            ib = varOf[s.b];
          const row = rowOf[k];
          if (ia >= 0) {
            A[ia][row] += 1;
            A[row][ia] += 1;
          }
          if (ib >= 0) {
            A[ib][row] -= 1;
            A[row][ib] -= 1;
          }
          b[row] = s.v;
        });
        /* Keeping every node well defined, without leaking into the readings.
         *
         * The old fix was a "gmin" of 1 nS from EVERY node to the reference.
         * It cured a real problem -- a node whose only connection is a
         * switched-off diode has an empty matrix row, solves to 0 V, and so
         * makes the diode look reverse-biased for ever -- but it paid for it by
         * putting a 1 GOhm resistor from every node to ground. That divides
         * against a 10 MOhm meter input and shows up as phantom voltage (87 mV
         * across a dangling LED on 9 V), and in parallel with a measured
         * resistor it makes 1 MOhm read 999 kOhm and a 10 MOhm voltmeter input
         * read 9.8 MOhm. A real circuit has no such resistor.
         *
         * Two narrower mechanisms replace it:
         *
         *  1. LEAKAGE ACROSS EACH DIODE JUNCTION. This is what a diode really
         *     does when it is off, and it is the standard SPICE way of
         *     conditioning a diode. A node reachable only through an off diode
         *     is tied to the other side of that diode instead of to ground, so
         *     it cannot drag a reading toward 0 V. 1e-13 S is 10 TOhm: far
         *     above anything else here, yet enough to make the row non-empty.
         *
         *  2. ONE WEAK REFERENCE PER FLOATING SUB-NETWORK. A group of nodes with
         *     no path at all to the reference (a battery loop that shares no
         *     ground with the meter) has an undetermined common-mode voltage.
         *     One node per group is tied to the reference so the matrix is
         *     solvable. Only the absolute level of an isolated group moves; the
         *     voltages and currents inside it are unaffected. */
        diodes.forEach((d) => {
          if (d.a == null || d.b == null) return;
          const ia = varOf[d.a],
            ib = varOf[d.b];
          if (ia < 0 && ib < 0) return;
          stampG(ia, ib, G_JUNCTION);
        });
        floatingRefs.forEach((node) => {
          const ia = varOf[node];
          if (ia >= 0) A[ia][ia] += G_FLOAT_REF;
        });
        return { A, b };
      };

      /* Optional frozen diode states let the coupled capacitor integrator
         build a linear state-space model around a fixed LED/segment switching
         pattern. Clamp diodes and unfrozen parts still iterate normally. */
      const frozenDiodes = new Set();
      if (opts.freezeDiodes && opts.diodeStates) {
        diodes.forEach((d) => {
          if (d.partId == null || d.pinId == null) return;
          const k = d.partId + '|' + d.pinId;
          if (Object.prototype.hasOwnProperty.call(opts.diodeStates, k)) {
            d.on = !!opts.diodeStates[k];
            frozenDiodes.add(d);
          }
        });
      }

      let x = new Array(size).fill(0);
      for (let iter = 0; iter < 40; iter++) {
        const sys = assemble();
        x = solveLinear(sys.A, sys.b);
        let changed = false;
        diodes.forEach((d) => {
          if (frozenDiodes.has(d)) return;
          if (d.a == null || d.b == null) return;
          const va = d.a === refIdx ? 0 : x[varOf[d.a]] || 0;
          const vb = d.b === refIdx ? 0 : x[varOf[d.b]] || 0;
          const v = va - vb;
          const next = d.on ? v > d.vf - 0.002 : v > d.vf + 0.0001;
          if (next !== d.on) {
            d.on = next;
            changed = true;
          }
        });
        if (!changed) break;
      }

      const nodeVoltage = (net) => {
        if (!net) return 0;
        const oldIdx = netIndex.get(net.id);
        if (oldIdx == null) return 0;
        const idx = oldToNew[oldIdx];
        if (idx == null || idx < 0) return 0;
        return idx === refIdx ? 0 : x[varOf[idx]] || 0;
      };
      /* Branch current of each source. A voltage source's is one of the solved
         unknowns; a compliance current source IS its own current by definition. */
      const sourceCurrents = sources.map((src, k) =>
        src.compliance != null ? src.compliance : x[rowOf[k]] || 0
      );
      const diodeCurrents = diodes.map((d) => {
        if (!d.on || d.a == null || d.b == null) return 0;
        const va = d.a === refIdx ? 0 : x[varOf[d.a]] || 0;
        const vb = d.b === refIdx ? 0 : x[varOf[d.b]] || 0;
        return Math.max(0, (va - vb - d.vf) / d.rd);
      });
      let testSourceExternalCurrent = null;
      if (testSource) {
        /* KCL at the probe: current through RINT into the terminal = ISRC.
           The external load carries ISRC minus whatever the positive clamp
           shunts, plus whatever the negative clamp injects. */
        const c0 = testSource.clamps && testSource.clamps[0];
        const c1 = testSource.clamps && testSource.clamps[1];
        const i0 = c0 && c0.on ? Math.max(0, diodeCurrents[diodes.indexOf(c0)] || 0) : 0;
        const i1 = c1 && c1.on ? Math.max(0, diodeCurrents[diodes.indexOf(c1)] || 0) : 0;
        testSourceExternalCurrent = OHMETER_ISRC - i0 + i1;
      }
      /* Forward current through a particular LED, as the solver found it. A
         diode that is off carries nothing. Used by the status pass so the
         drawn brightness and the ammeter reading can never disagree. */
      const diodeCurrentOf = (partId, pinId) => {
        for (let k = 0; k < diodes.length; k++) {
          const d = diodes[k];
          if (d.partId === partId && d.pinId === pinId) {
            return d.on ? Math.max(0, diodeCurrents[k] || 0) : 0;
          }
        }
        return null;
      };
      return {
        nodeVoltage,
        sourceCurrents,
        sources,
        testSource,
        testSourceExternalCurrent,
        diodeCurrents,
        diodes,
        diodeCurrentOf,
      };
    }

    /* ---------------- steady-state AC phasor solve ----------------
     *
     * Sinusoidal steady state of the linear part of the circuit (resistors,
     * potentiometers, LDRs, capacitors as j*w*C admittance, AC sources,
     * batteries/rails as AC ground with their internal resistance retained,
     * and meters). All AC sources are treated as in-phase at the first AC
     * source's frequency; source amplitudes are RMS (peak/sqrt(2)) so the
     * solved node voltages and branch currents are directly RMS magnitudes.
     * The returned values are complex phasors; callers take |difference| for
     * meter readings.
     */
    acSolve(opts) {
      opts = opts || {};
      const netList = this.nets.nets;
      const netIndex = new Map();
      netList.forEach((net, i) => netIndex.set(net.id, i));
      if (!netList.length) return null;
      const acParts = this.project.parts.filter((p) => p.type === 'ac-source');
      if (!acParts.length) return null;
      const requestedFreq = opts.frequency != null ? Number(opts.frequency) : null;
      const freq =
        requestedFreq != null
          ? requestedFreq
          : Number(
              acParts[0].props && acParts[0].props.frequency != null ? acParts[0].props.frequency : 50
            ) || 50;
      const omega = 2 * Math.PI * freq;

      const comNet = opts.com || null;
      const probeNet = opts.probe || null;
      const refNet = comNet || netList.find((n) => n.kind === 'ground') || netList[0];
      const refIdx = netIndex.get(refNet.id);
      if (refIdx == null) return null;

      let extraNodes = 0;
      const resistors = [];
      const sources = [];
      const sourcePairs = new Set();
      const addResIdx = (a, b, re, im) => {
        if (a == null || b == null || a === b) return;
        if (!isFinite(re) || !isFinite(im)) return;
        if (Math.abs(re) < 1e-30 && Math.abs(im) < 1e-30) return;
        resistors.push({ a, b, re, im });
      };
      const addRes = (aNet, bNet, re, im) => {
        if (!aNet || !bNet || aNet === bNet) return;
        addResIdx(netIndex.get(aNet.id), netIndex.get(bNet.id), re, im);
      };
      const addVSourceIdx = (ia, ib, re, im, tag, partId, meta) => {
        if (ia == null || ib == null || ia === ib) return null;
        const pair = ia < ib ? ia + '|' + ib : ib + '|' + ia;
        if (sourcePairs.has(pair)) return null;
        sourcePairs.add(pair);
        const src = Object.assign(
          { a: ia, b: ib, re: Number(re) || 0, im: Number(im) || 0, tag: tag || '', partId: partId || null },
          meta || {}
        );
        sources.push(src);
        return src;
      };
      const addVSource = (aNet, bNet, re, im, tag, partId, meta) => {
        if (!aNet || !bNet || aNet === bNet) return null;
        return addVSourceIdx(netIndex.get(aNet.id), netIndex.get(bNet.id), re, im, tag, partId, meta);
      };

      /* Sources: batteries and board rails are DC (0 V AC) but retain their
         internal resistance; AC sources are RMS phasors in phase. */
      this.project.parts.forEach((part) => {
        if (part.type === 'battery-9v') {
          const pos = this.nets.netOf(part.id, '+');
          const neg = this.nets.netOf(part.id, '-');
          if (!pos || !neg || pos === neg) return;
          const ia = netIndex.get(pos.id),
            ib = netIndex.get(neg.id);
          const mid = netList.length + extraNodes++;
          addResIdx(ia, mid, 1 / Math.max(1e-6, AC.batteryResistance(part)), 0);
          addVSourceIdx(mid, ib, 0, 0, 'battery', part.id);
        } else if (part.type === 'ac-source') {
          const a = this.nets.netOf(part.id, '1');
          const b = this.nets.netOf(part.id, '2');
          const peak = Number(part.props && part.props.voltage != null ? part.props.voltage : 5);
          const sourceFreq =
            Number(part.props && part.props.frequency != null ? part.props.frequency : 50) || 50;
          if (requestedFreq != null && Math.abs(sourceFreq - freq) > 1e-9) {
            /* At this frequency another-frequency ideal AC source has zero
               EMF, i.e. it is an AC short between its terminals. */
            addVSource(a, b, 0, 0, 'ac-off', part.id);
          } else {
            addVSource(a, b, Math.abs(peak) / Math.SQRT2, 0, 'ac', part.id);
          }
        }
      });
      this.boards.forEach((board) => {
        const gnd =
          this.nets.netOf(board.id, 'GND') ||
          this.nets.netOf(board.id, 'GND1') ||
          this.nets.netOf(board.id, 'GND2');
        if (!gnd) return;
        [
          ['5V', 0],
          ['3V3', 0],
          ['VIN', 0],
        ].forEach(([pinId]) => {
          const net = this.nets.netOf(board.id, pinId);
          if (!net || net === gnd) return;
          addVSource(net, gnd, 0, 0, 'rail', null, { boardId: board.id, railPin: pinId });
        });
      });

      /* Linear passives and module loads. Semiconductors (LED/RGB/seven-seg)
         are nonlinear and are handled by the waveform sampler for meter
         readings; in a mixed linear phasor they are left open. */
      this.project.parts.forEach((part) => {
        if (part.type === 'resistor') {
          const v = Number(part.props && part.props.value != null ? part.props.value : 220);
          if (v > 0) addRes(this.nets.netOf(part.id, '1'), this.nets.netOf(part.id, '2'), 1 / v, 0);
        } else if (part.type === 'potentiometer') {
          const end1 = this.nets.netOf(part.id, '1');
          const wiper = this.nets.netOf(part.id, '2');
          const end3 = this.nets.netOf(part.id, '3');
          const pos =
            AC.clamp(Number(part.props && part.props.value != null ? part.props.value : 50), 0, 100) / 100;
          const rTop = 10000 * pos;
          const rBot = 10000 * (1 - pos);
          addRes(end1, wiper, 1 / (rTop > 0 ? rTop : 1e-6), 0);
          addRes(wiper, end3, 1 / (rBot > 0 ? rBot : 1e-6), 0);
        } else if (part.type === 'photoresistor') {
          const light = AC.clamp(
            Number(part.props && part.props.light != null ? part.props.light : 60),
            0,
            100
          );
          addRes(
            this.nets.netOf(part.id, '1'),
            this.nets.netOf(part.id, '2'),
            1 / Math.pow(10, 6 - 3 * (light / 100)),
            0
          );
        } else if (part.type === 'ultrasonic') {
          if (!this.burned[part.id])
            addRes(this.nets.netOf(part.id, 'VCC'), this.nets.netOf(part.id, 'GND'), 1 / 333, 0);
        } else if (part.type === 'servo') {
          if (!this.burned[part.id])
            addRes(this.nets.netOf(part.id, 'V'), this.nets.netOf(part.id, 'G'), 0.15 / 5, 0);
        } else if (part.type === 'lcd') {
          addRes(this.nets.netOf(part.id, 'VDD'), this.nets.netOf(part.id, 'VSS'), 0.002 / 5, 0);
        } else if (part.type === 'buzzer') {
          addRes(this.nets.netOf(part.id, '1'), this.nets.netOf(part.id, '2'), 0.03 / 5, 0);
        } else if (part.type === 'tmp36') {
          if (!this.burned[part.id])
            addRes(this.nets.netOf(part.id, 'VCC'), this.nets.netOf(part.id, 'GND'), 0.00005 / 5, 0);
        } else if (part.type === 'capacitor') {
          const farads = Math.max(1e-12, Number(part.props && part.props.value) * 1e-6);
          /* Admittance Y = j*w*C. */
          addRes(this.nets.netOf(part.id, '1'), this.nets.netOf(part.id, '2'), 0, omega * farads);
        }
      });

      /* Meter under test and all other meters. */
      if (comNet && probeNet && comNet !== probeNet) {
        if (opts.mode === 'current') addRes(comNet, probeNet, 1 / AMMETER_SHUNT, 0);
        else if (opts.mode === 'voltage') addRes(comNet, probeNet, 1 / VOLTMETER_INPUT, 0);
      }
      if (opts.includeMeters !== false) {
        this.project.parts.forEach((p) => {
          if (p.type !== 'multimeter' || p.id === opts.skipMeterId) return;
          const mCom = this.nets.netOf(p.id, 'COM');
          const mProbe = this.nets.netOf(p.id, 'PROBE');
          if (!mCom || !mProbe || mCom === mProbe) return;
          const mMode = (p.props && p.props.mode) || 'voltage';
          if (mMode === 'current') addRes(mCom, mProbe, 1 / AMMETER_SHUNT, 0);
          else if (mMode === 'voltage') addRes(mCom, mProbe, 1 / VOLTMETER_INPUT, 0);
        });
      }

      const totalNodes = netList.length + extraNodes;
      const varOf = new Array(totalNodes).fill(-1);
      let nodeVars = 0;
      for (let i = 0; i < totalNodes; i++) if (i !== refIdx) varOf[i] = nodeVars++;
      const rowOf = sources.map((_, k) => nodeVars + k);
      const size = nodeVars + sources.length;
      const A = Array.from({ length: size }, () => Array.from({ length: size }, () => cMake(0, 0)));
      const b = Array.from({ length: size }, () => cMake(0, 0));
      const stampY = (ia, ib, y) => {
        if (ia >= 0) A[ia][ia] = cAdd(A[ia][ia], y);
        if (ib >= 0) A[ib][ib] = cAdd(A[ib][ib], y);
        if (ia >= 0 && ib >= 0) {
          A[ia][ib] = cSub(A[ia][ib], y);
          A[ib][ia] = cSub(A[ib][ia], y);
        }
      };
      resistors.forEach((r) => {
        const ia = varOf[r.a],
          ib = varOf[r.b];
        stampY(ia, ib, cMake(r.re, r.im));
      });
      sources.forEach((s, k) => {
        const ia = varOf[s.a],
          ib = varOf[s.b],
          row = rowOf[k];
        if (ia >= 0) {
          A[ia][row] = cAdd(A[ia][row], cMake(1, 0));
          A[row][ia] = cAdd(A[row][ia], cMake(1, 0));
        }
        if (ib >= 0) {
          A[ib][row] = cSub(A[ib][row], cMake(1, 0));
          A[row][ib] = cSub(A[row][ib], cMake(1, 0));
        }
        b[row] = cMake(s.re, s.im);
      });
      /* Tiny shunt keeps floating sub-networks well conditioned. */
      for (let i = 0; i < nodeVars; i++) A[i][i] = cAdd(A[i][i], cMake(1e-12, 0));
      let x;
      try {
        x = solveComplexLinear(A, b);
      } catch (e) {
        return null;
      }
      const nodeVoltage = (net) => {
        if (!net) return cMake(0, 0);
        const idx = netIndex.get(net.id);
        if (idx == null) return cMake(0, 0);
        return idx === refIdx ? cMake(0, 0) : x[varOf[idx]] || cMake(0, 0);
      };
      const voltageBetween = (a, b) => cAbs(cSub(nodeVoltage(a), nodeVoltage(b)));
      const sourceCurrents = sources.map((_, k) => x[rowOf[k]] || cMake(0, 0));
      return { nodeVoltage, voltageBetween, sourceCurrents, sources, frequency: freq, omega };
    }

    /* Waveform-integrated meter reading for nonlinear AC circuits (LEDs/RGB).
     * Samples one cycle through the DC solver with the AC source at each
     * instantaneous phase and returns the true RMS magnitude. */
    acWaveformMeter(part, mode, opts) {
      const com = opts.com,
        probe = opts.probe;
      const key =
        this.circuitSignature() +
        '|' +
        part.id +
        '|' +
        mode +
        '|' +
        (com ? com.id : '') +
        '|' +
        (probe ? probe.id : '');
      if (!this._acWaveCache) this._acWaveCache = new Map();
      if (this._acWaveCache.has(key)) return this._acWaveCache.get(key);
      const acParts = this.project.parts.filter((p) => p.type === 'ac-source');
      const freqs = Array.from(
        new Set(
          acParts.map((p) => Number(p.props && p.props.frequency != null ? p.props.frequency : 50) || 50)
        )
      );
      const multiFreq = freqs.length > 1;
      let samples = 48;
      let durationSec = 1;
      if (multiFreq) {
        /* Sample over a common period when the frequencies are integer Hz,
           with enough points per highest-frequency cycle to avoid aliasing.
           Non-integer frequencies fall back to a 1 s window capped at 1024
           samples. */
        const ints = freqs.every((f) => f > 0 && Math.abs(f - Math.round(f)) < 1e-9);
        if (ints && Math.max(...freqs) <= 5000) {
          let g = Math.round(freqs[0]);
          const gcd = (a, b) => {
            while (b) {
              const t = a % b;
              a = b;
              b = t;
            }
            return a;
          };
          for (let i = 1; i < freqs.length; i++) g = gcd(g, Math.round(freqs[i]));
          durationSec = 1 / Math.max(1, g);
          const maxCycles = Math.max(...freqs) * durationSec;
          samples = Math.min(1024, Math.max(48, Math.ceil(maxCycles * 24)));
        } else {
          durationSec = Math.max(1, 1 / Math.min(...freqs));
          samples = Math.min(1024, Math.max(120, Math.ceil(Math.max(...freqs) * durationSec * 24)));
        }
      }
      let sum = 0;
      for (let k = 0; k < samples; k++) {
        let phaseOpts;
        if (multiFreq) {
          const t = (k / samples) * durationSec;
          const waves = {};
          acParts.forEach((p) => {
            const f = Number(p.props && p.props.frequency != null ? p.props.frequency : 50) || 50;
            waves[p.id] = Math.sin(2 * Math.PI * f * t);
          });
          phaseOpts = { acSourceWaves: waves };
        } else {
          phaseOpts = { acInstant: Math.sin((2 * Math.PI * k) / samples) };
        }
        let sol;
        try {
          sol = this.dcSolve(
            Object.assign(
              {
                com,
                probe,
                mode,
                includeSources: true,
                skipMeterId: part.id,
              },
              phaseOpts
            )
          );
        } catch (e) {
          sol = null;
        }
        if (!sol) return 0;
        let v;
        if (mode === 'current') v = Math.abs((sol.nodeVoltage(probe) - sol.nodeVoltage(com)) / AMMETER_SHUNT);
        else v = Math.abs(sol.nodeVoltage(probe) - sol.nodeVoltage(com));
        sum += v * v;
      }
      const rms = Math.sqrt(sum / samples);
      this._acWaveCache.set(key, rms);
      if (this._acWaveCache.size > 64) {
        const oldest = this._acWaveCache.keys().next().value;
        this._acWaveCache.delete(oldest);
      }
      return rms;
    }

    acMeterReading(part, mode, opts) {
      const hasNonlinear = this.project.parts.some((p) => {
        if (p.type === 'led' || p.type === 'rgb-led' || p.type === 'seven-segment') return true;
        return false;
      });
      const hasCap = this.project.parts.some((p) => p.type === 'capacitor');
      if (hasNonlinear && !hasCap) return this.acWaveformMeter(part, mode, opts);
      const acParts = this.project.parts.filter((p) => p.type === 'ac-source');
      const freqs = Array.from(
        new Set(
          acParts.map((p) => Number(p.props && p.props.frequency != null ? p.props.frequency : 50) || 50)
        )
      );
      let sumSq = 0;
      for (const frequency of freqs) {
        const sol = this.acSolve({
          com: opts.com,
          probe: opts.probe,
          mode,
          skipMeterId: part.id,
          frequency,
        });
        if (!sol) continue;
        const val =
          mode === 'current'
            ? sol.voltageBetween(opts.probe, opts.com) / AMMETER_SHUNT
            : sol.voltageBetween(opts.probe, opts.com);
        sumSq += val * val;
      }
      return Math.sqrt(sumSq);
    }

    /* ---------------- is a voltmeter wired in series? ----------------
     *
     * A voltmeter must sit IN PARALLEL with what it measures. Wired in series it
     * is the only link in its loop, so it reads (nearly) the whole supply across
     * its own 10 MOhm input and the loop carries no current.
     *
     * The question is purely about wiring, so it is answered from the wiring:
     * is there a passive route between the meter's two probe nets that does not
     * go through the meter or through a supply? If there is, whatever is on that
     * route -- one part or a whole chain of them -- is what the meter measures
     * across, and the meter is in parallel.
     *
     * This replaced a counterfactual ("would the supply deliver current if the
     * meter were a wire?"). That asked about the CIRCUIT, not the meter, so it
     * blamed meters that were wired correctly: a voltmeter across R + LED when
     * the LED could not reach its forward voltage, a voltmeter across two LEDs in
     * series, and any voltmeter whose neighbour meter happened to be the real
     * obstruction. Reading from topology cannot be fooled by what other parts or
     * other meters happen to be doing. */

    /* Nets reachable from `startNet` through passive parts. Supplies, the board
       and the breadboard are not passive routes: a supply is what joins the loop
       back to itself (it would make every meter look parallel), the board is a
       source and a load at once, and the breadboard's rows are already merged
       into nets. Other meters normally count -- in any dial position -- because
       this is about how things are wired, not what state they are in.
       
       `opts.excludeMeters` is for the series-voltmeter question, where a second
       meter must not be accepted as "the part being measured": a voltmeter
       bridged by another voltmeter is still in series with the load, and both
       are measuring the gap they themselves create, not a component.

       `opts.canEnter(net)` can veto a net. The series-voltmeter check uses it to
       refuse a route that wanders through a supply terminal belonging to some
       OTHER branch: two parallel branches share the battery rails, so a walk
       from one branch's open end across the other branch would otherwise look
       like a parallel path even though the meter is the only link in its own
       branch. */
    passiveReach(startNet, excludePartId, opts) {
      const excludeMeters = !!(opts && opts.excludeMeters);
      const canEnter = (opts && opts.canEnter) || (() => true);
      const seen = new Set([startNet.id]);
      const stack = [startNet];
      const partsById = new Map(this.project.parts.map((p) => [p.id, p]));
      while (stack.length) {
        const net = stack.pop();
        for (const term of net.terminals) {
          if (term.partId === excludePartId) continue;
          const part = partsById.get(term.partId);
          if (!part || part.type === 'battery-9v' || part.type === 'ac-source') continue;
          if (part.type === 'arduino-uno' || part.type === 'breadboard') continue;
          /* An ammeter is a 1 mOhm shunt: a real passive connection. Only a
             high-impedance voltmeter/ohmmeter is excluded when asking whether
             the meter under test is the sole bridge in its loop. */
          if (excludeMeters && part.type === 'multimeter' && !(part.props && part.props.mode === 'current'))
            continue;
          const def = AC.catalog[part.type];
          if (!def || !def.pins) continue;
          for (const pin of def.pins) {
            if (pin.kind === 'hole') continue;
            const next = this.nets.netOf(part.id, pin.id);
            if (next && !seen.has(next.id) && canEnter(next)) {
              seen.add(next.id);
              stack.push(next);
            }
          }
        }
      }
      return seen;
    }

    /* Nets that carry a supply terminal. Used by the series-voltmeter walk to
       tell a genuine two-terminal path from a detour through another branch's
       supply rail. */
    sourceNetIds() {
      const ids = new Set();
      this.project.parts.forEach((p) => {
        if (p.type !== 'battery-9v' && p.type !== 'ac-source') return;
        const pins = p.type === 'battery-9v' ? ['+', '-'] : ['1', '2'];
        pins.forEach((pin) => {
          const n = this.nets.netOf(p.id, pin);
          if (n) ids.add(n.id);
        });
      });
      return ids;
    }

    /* Is the circuit already open somewhere the meter is NOT? A resistor or LED
       with one end wired and the other end hanging free means the loop was
       broken before any meter touched it, so a voltmeter on the live end is a
       node probe on an unfinished circuit, not something that "stopped the
       current". Ends that carry this meter's own probes do not count: a lead on
       a free pin is exactly where a series voltmeter has been inserted. */
    openCircuitElsewhere(part, com, probe, reach) {
      for (const p of this.project.parts) {
        if (p.id === part.id || (p.type !== 'led' && p.type !== 'resistor')) continue;
        const def = AC.catalog[p.type];
        if (!def || !def.pins || def.pins.length !== 2) continue;
        const nets = def.pins.map((pin) => this.nets.netOf(p.id, pin.id));
        if (!nets[0] || !nets[1] || nets[0] === nets[1]) continue;
        const dangling = nets.map(
          (n) =>
            n !== com &&
            n !== probe &&
            n.terminals.filter((t) => t.partId !== part.id && this.partTypeOf(t.partId) !== 'breadboard')
              .length === 1
        );
        if (dangling[0] === dangling[1]) continue; // both free = not wired at all; neither = closed
        const live = dangling[0] ? nets[1] : nets[0];
        if (reach.has(live.id)) return true;
      }
      return false;
    }

    partTypeOf(partId) {
      const p = this.project.parts.find((q) => q.id === partId);
      return p ? p.type : '';
    }

    /* Are two nets joined by a chain of supply parts alone?
     *
     * Walks cell to cell through the junctions between them: from a net, find
     * every cell with a terminal on it, step to the net at its other terminal,
     * and repeat. Used to recognise a voltmeter spanning a battery stack, which
     * `passiveReach` cannot see because it refuses to walk through sources. */
    reachableThroughCells(from, to) {
      if (!from || !to) return false;
      if (from === to) return true;
      const cells = this.project.parts.filter((p) => p.type === 'battery-9v' || p.type === 'ac-source');
      const seen = new Set([from.id]);
      const stack = [from];
      while (stack.length) {
        const net = stack.pop();
        for (const cell of cells) {
          const pins = cell.type === 'battery-9v' ? ['+', '-'] : ['1', '2'];
          const na = this.nets.netOf(cell.id, pins[0]);
          const nb = this.nets.netOf(cell.id, pins[1]);
          if (!na || !nb || na === nb) continue;
          if (na !== net && nb !== net) continue;
          const far = na === net ? nb : na;
          if (far.id === to.id) return true;
          if (!seen.has(far.id)) {
            seen.add(far.id);
            stack.push(far);
          }
        }
      }
      return false;
    }

    voltmeterInSeries(part) {
      try {
        const com = this.nets.netOf(part.id, 'COM');
        const probe = this.nets.netOf(part.id, 'PROBE');
        if (!com || !probe || com === probe) return false;
        /* A parallel path may start or end on a supply terminal (a voltmeter
           across the whole branch does), but it must not pass THROUGH an
           unrelated supply terminal on the way. Two branches in parallel share
           the battery rails, so without this rule the walk could cross to the
           other branch, over the rail and back, and call a genuinely series
           meter "parallel". */
        const sourceNets = this.sourceNetIds();
        const endpoints = new Set([com.id, probe.id]);

        /* A voltmeter across a STACK of cells in series is a parallel
           measurement, not a miswiring.

           `passiveReach` deliberately does not walk THROUGH batteries (they are
           sources, not passive elements), so in a two-cell stack the walk from
           COM stops at the cell it touches and can never reach PROBE. The meter
           was then declared "in series" and displayed `---` for an ordinary
           pack-voltage measurement -- correct as soon as any separate load was
           present, which is why it went unnoticed.

           Decide it directly instead: if the leads are connected by a chain of
           batterIES alone (following cell to cell through the junctions between
           them), the meter is spanning a supply stack and is therefore in
           parallel with it. */
        if (this.reachableThroughCells(com, probe)) return false;

        const canEnter = (net) => !sourceNets.has(net.id) || endpoints.has(net.id);
        const walkOpts = { excludeMeters: true, canEnter };
        const reachCom = this.passiveReach(com, part.id, walkOpts);
        if (reachCom.has(probe.id)) return false; // a part or a chain of parts straddles it
        const reach = new Set([...reachCom, ...this.passiveReach(probe, part.id, walkOpts)]);
        if (this.openCircuitElsewhere(part, com, probe, reach)) return false;
        return true;
      } catch (e) {
        return false;
      }
    }

    /* Does the net on this pin reach any supply terminal through parts that are
     * themselves fully wired?
     *
     * Used to answer "is this LED's cathode part of a closed loop?" without
     * trusting the level walk, which stops at diode boundaries. A net holding
     * only a dangling meter probe does not count: the probe is not a path. Only
     * a part with at least two of its pins on wired nets can carry current on,
     * so the walk follows those and ignores the rest. */
    netReachesSupply(net, excludePartId) {
      if (!net) return false;
      const sources = this.project.parts.filter((p) => p.type === 'battery-9v' || p.type === 'ac-source');
      if (!sources.length) return true; // no supply: burning is moot, let the current decide
      const wired = (n) => !!(n && n.terminals.length > 1);
      const isSourceNet = (n) => {
        for (const s of sources) {
          const pins = [];
          if (s.type === 'battery-9v') pins.push('+', '-');
          else pins.push('1', '2');
          for (const pin of pins) if (this.nets.netOf(s.id, pin) === n) return true;
        }
        return false;
      };
      if (isSourceNet(net)) return true;
      const seen = new Set([net.id]);
      const stack = [net];
      while (stack.length) {
        const cur = stack.pop();
        for (const term of cur.terminals) {
          if (excludePartId && term.partId === excludePartId) continue;
          const part = this.project.parts.find((p) => p.id === term.partId);
          if (!part) continue;
          const def = AC.catalog[part.type];
          if (!def || !def.pins) continue;
          /* Only a part with two or more wired pins can pass current along. */
          const liveNets = [];
          for (const pin of def.pins) {
            const n2 = this.nets.netOf(part.id, pin.id);
            if (wired(n2) && !liveNets.includes(n2)) liveNets.push(n2);
          }
          if (liveNets.length < 2) continue;
          for (const n2 of liveNets) {
            if (isSourceNet(n2)) return true;
            if (!seen.has(n2.id)) {
              seen.add(n2.id);
              stack.push(n2);
            }
          }
        }
      }
      return false;
    }

    /* Is a supply electrically part of the network the probes sit on?
     *
     * A battery lying on the canvas with no wires is not powering the measured
     * part, even though it exists in project.parts. Both of its terminals must
     * be wired, and at least one must be reachable from a probe through the
     * parts that make up the measurement. Supplies are not walked THROUGH: the
     * question is whether their terminals join the probed network, not whether
     * their EMF could drive some other loop. */
    sourceTouchesProbes(com, probe) {
      const reach = new Set();
      this.passiveReach(com, null).forEach((id) => reach.add(id));
      this.passiveReach(probe, null).forEach((id) => reach.add(id));
      const sources = this.project.parts.filter((p) => p.type === 'battery-9v' || p.type === 'ac-source');
      return sources.some((p) => {
        const pins = p.type === 'battery-9v' ? ['+', '-'] : ['1', '2'];
        const a = this.nets.netOf(p.id, pins[0]);
        const b = this.nets.netOf(p.id, pins[1]);
        if (!a || !b) return false;
        if (a.terminals.length < 2 || b.terminals.length < 2) return false;
        return reach.has(a.id) || reach.has(b.id);
      });
    }

    /* Display formatting. Every function ROUNDS FIRST and only then picks the
       unit, so a value that rounds up to 1000 moves to the next unit instead of
       showing "1000.0 mV" or "1000Ω" next to "10.00kΩ". */
    fmtVolts(v) {
      const mv = (v * 1000).toFixed(1);
      if (Number(mv) < 1000) return { display: mv, unit: 'mV' };
      return { display: v.toFixed(2), unit: 'V' };
    }

    fmtAmps(a) {
      if (a < 1e-3) {
        const uA = a * 1e6;
        const t = uA < 100 ? uA.toFixed(1) : uA.toFixed(0);
        if (Number(t) < 1000) return { display: t, unit: 'µA' };
      }
      const mA = a * 1000;
      const t = mA < 10 ? mA.toFixed(2) : mA.toFixed(1);
      if (Number(t) < 1000) return { display: t, unit: 'mA' };
      return { display: a.toFixed(3), unit: 'A' };
    }

    fmtOhms(r) {
      const t = r < 10 ? r.toFixed(2) : r < 100 ? r.toFixed(1) : r.toFixed(0);
      if (Number(t) < 1000) return { display: t, unit: 'Ω' };
      const k = (r / 1000).toFixed(2);
      if (Number(k) < 1000) return { display: k, unit: 'kΩ' };
      return { display: (r / 1e6).toFixed(2), unit: 'MΩ' };
    }

    meterReading(part) {
      const props = part.props || {};
      const mode = props.mode === 'current' || props.mode === 'resistance' ? props.mode : 'voltage';
      const com = this.nets.netOf(part.id, 'COM');
      const probe = this.nets.netOf(part.id, 'PROBE');
      const out = {
        mode,
        value: null,
        display: '---',
        unit: '',
        overload: false,
        warning: '',
        connected: false,
      };
      const wired = (net) => !!(net && net.terminals.length > 1);
      if (!wired(com) || !wired(probe)) {
        out.warning = 'Connect both leads — black in COM, red in VΩA.';
        return out;
      }
      out.connected = true;
      /* A resistance reading deactivates the supplies (EMF -> short, internal
         resistance kept) rather than deleting them. */
      const solveOpts = {
        com,
        probe,
        mode,
        includeSources: mode !== 'resistance',
        shortSources: mode === 'resistance',
        skipMeterId: part.id,
      };
      const sol = this.dcSolve(solveOpts);
      if (!sol) {
        out.warning = 'The meter could not read this circuit.';
        return out;
      }
      const vCom = sol.nodeVoltage(com);
      const vProbe = sol.nodeVoltage(probe);
      const supplies = this.project.parts.filter((p) => p.type === 'battery-9v' || p.type === 'ac-source');
      const acrossSupply = supplies.some((p) => {
        const a = this.nets.netOf(p.id, p.type === 'battery-9v' ? '+' : '1');
        const b = this.nets.netOf(p.id, p.type === 'battery-9v' ? '-' : '2');
        return (a === com && b === probe) || (a === probe && b === com);
      });

      if (mode === 'resistance') {
        /* Only a supply that is actually connected to this measurement can
           corrupt it; one sitting unconnected beside it cannot. */
        const powered = supplies.some((p) => {
          const pins = p.type === 'battery-9v' ? ['+', '-'] : ['1', '2'];
          const a = this.nets.netOf(p.id, pins[0]);
          const b = this.nets.netOf(p.id, pins[1]);
          return a && b && a.terminals.length > 1 && b.terminals.length > 1;
        });
        if (powered || (supplies.length && this.sourceTouchesProbes(com, probe))) {
          out.warning = 'The circuit is powered — remove power before measuring resistance.';
          out.overload = true;
          out.display = '---';
          out.unit = '';
          return out;
        }
        if (com === probe) {
          out.value = 0;
          const f = this.fmtOhms(0);
          out.display = f.display;
          out.unit = f.unit;
          return out;
        }
        /* The meter reports the resistance from the voltage its own terminals
           actually reach, not from a nominal 1 V.

           A real meter measures the voltage across its leads and divides by the
           test current it is sourcing. With the source current-limited that
           voltage COLLAPSES to ~0 when the probes sit across a live element that
           opposes it, so a reverse-biased ohmmeter honestly reports an overload
           instead of inventing a resistance. Using the nominal 1 V here was the
           other half of the "713 mA" defect: it made a test source that had
           already been short-circuited still claim to be driving 1 V. */
        const terminalVolts = Math.abs(sol.nodeVoltage(probe) - sol.nodeVoltage(com));
        const current =
          sol.testSourceExternalCurrent != null ? Math.abs(sol.testSourceExternalCurrent) : OHMETER_ISRC;
        /* In the clamped region the clamp carries the surplus test current;
           use the current that actually enters the external path. An open or
           blocked path leaves almost none, which is an honest OL. */
        const resistance =
          terminalVolts > 1e-12 && current > 1e-12 ? Math.max(0, terminalVolts / current) : Infinity;
        if (!isFinite(resistance) || resistance >= 20e6) {
          out.overload = true;
          out.display = 'OL';
          out.unit = 'Ω';
          if (!out.warning) out.warning = 'Open circuit — no path between the probes.';
          return out;
        }
        out.value = resistance;
        const f = this.fmtOhms(resistance);
        out.display = f.display;
        out.unit = f.unit;
        return out;
      }

      if (mode === 'current') {
        /* A separate wire has welded COM and PROBE onto the SAME net, so there is
           genuinely no potential difference across the shunt to measure and the
           arithmetic below is 0/0 territory. This is not a meter failure and not
           an open circuit: the ammeter sits in parallel with a wire that already
           shorts the loop, so it earns no reading of its own. Saying so is
           honest; reporting 0.0 uA made it look as if no current were flowing
           while the battery was visibly delivering several amps. */
        if (com === probe && supplies.length && this.sourceTouchesProbes(com, probe)) {
          out.connected = true;
          out.value = 0;
          out.signedValue = 0;
          out.display = '---';
          out.unit = '';
          out.warning =
            'Nothing to read — a wire shorts the two probes together, so no voltage appears across the meter. Current is flowing, but not measurably through this instrument.';
          return out;
        }

        /* `value` is the magnitude; `signedValue` keeps the direction. A real
         * ammeter shows a minus sign when current flows out of the red lead, and
         * that sign is the whole lesson of lead polarity, so the DISPLAY carries
         * it while `value` stays a plain magnitude for everything that compares
         * readings. Positive = into the red (VΩA) lead, out of COM. */
        let signed = (vProbe - vCom) / AMMETER_SHUNT;

        /* On an AC circuit the reading above is one INSTANT of the wave, so it
           swings from zero to the peak every frame and never shows what a real
           instrument shows. A real ammeter displays the RMS current.

           The network is linear and resistive, so the current at the crest is
           exactly `rms * sqrt(2)` times the RMS current -- solving once with the
           sources held at their peak and dividing by sqrt(2) gives the RMS value
           directly, and it is constant frame to frame. This mirrors what the
           voltmeter already does with `acRms()`, so the two instruments finally
           agree in character. A repeating warning would be noise here, so the
           phase-dependent sample is discarded entirely. */
        const acSources = this.project.parts.filter((p) => p.type === 'ac-source');
        if (acSources.length) {
          /* Steady-state RMS magnitude (phasor for linear networks, waveform
             RMS for nonlinear LED loads). An AC magnitude has no half-cycle
             sign flip; keep signedValue positive like the display. */
          const rmsAmps = this.acMeterReading(part, 'current', { com, probe });
          signed = Math.abs(rmsAmps);
        }

        const amps = Math.abs(signed);
        out.value = amps;
        out.signedValue = signed;
        if (acrossSupply) {
          out.warning =
            'Ammeter across the supply — an ammeter is a near-short and must be wired in series with the load, never across a battery.';
        }
        if (amps > 10) {
          out.overload = true;
          out.display = 'OL';
          out.unit = 'A';
          out.warning =
            'Overload — more than 10 A through the meter. An ammeter must be wired in series with the load, never across the supply.';
        } else {
          const f = this.fmtAmps(amps);
          out.display = (signed < 0 && Number(f.display) > 0 ? '-' : '') + f.display;
          out.unit = f.unit;
          out.reversed = signed < 0 && Number(f.display) > 0;
        }
        if (amps < 1e-7 && !out.warning) out.warning = 'No current is flowing through the meter.';
        return out;
      }

      /* In a circuit driven by an AC source the DC solve only knows one instant
         of the wave, so a meter reads the RMS value instead: positive, stable,
         and what a real instrument shows. Whether the probes span the whole
         supply is decided by the net graph, not the sampled voltage, so a sample
         on a zero crossing cannot make a good connection read 0 V. */
      const acParts = this.project.parts.filter((p) => p.type === 'ac-source');
      let volts = vProbe - vCom;
      let isAc = false;
      if (acParts.length) {
        isAc = true;
        /* Steady-state RMS across the probes: phasor magnitude for linear
           R/C networks (sums series sources correctly), waveform RMS for
           nonlinear LED circuits. Independent of the current frame phase. */
        volts = this.acMeterReading(part, 'voltage', { com, probe });
      }
      const signedVolts = isAc ? Math.abs(volts) : volts;
      volts = Math.abs(volts);
      out.value = volts;
      out.signedValue = signedVolts;

      /* Wired in series? This is a question about THIS meter's wiring, not
         about what the rest of the board is doing. A live parallel branch used
         to raise the global supply current and hide the warning, and a reading
         above 10 V used to fail the old `meterCurrent < 1e-6` proxy; neither
         changes the fact that the meter is the only link in its own loop. Not
         when straddling the supply itself, where a large reading is expected. */
      if (supplies.length && !acrossSupply && this.voltmeterInSeries(part)) {
        out.seriesMiswire = true;
        /* The display says `---`, so the data must say nothing too.

           `value` was left holding the reading from the branch above, so a
           meter that visibly shows `---` still carried e.g. 7.20 V in its state
           object. Anything comparing meters to parts then saw a confident 7.20 V
           measurement of an instrument the UI says is reading nothing. */
        out.display = '---';
        out.unit = '';
        out.value = null;
        out.signedValue = null;
        out.overload = false;
        out.reversed = false;
        out.warning =
          'Wired in series — a voltmeter must be connected in parallel with the part being measured. In series it only reads the supply and stops the current flowing.';
        return out;
      }
      if (volts > 30) {
        out.overload = true;
        out.display = 'OL';
        out.unit = 'V';
        out.warning = 'Overload — the voltage is above the meter range.';
      } else {
        const f = this.fmtVolts(volts);
        out.display = (signedVolts < 0 && Number(f.display) > 0 ? '-' : '') + f.display;
        out.unit = f.unit;
        out.reversed = signedVolts < 0 && Number(f.display) > 0;
      }
      return out;
    }

    /* ---------------- state for rendering ---------------- */

    /* Settle the circuit, then report it.
     *
     * A burn CHANGES the circuit: the destroyed LED is now an open circuit, so
     * every current, brightness and meter reading is different from the one that
     * decided it burned. One pass cannot be right about both. So a pass only
     * NOMINATES parts to burn; the parts that go are marked, and the whole
     * circuit is solved again, until nothing new fails.
     *
     * Only the part closest to failure goes per pass (ties go together). Parts
     * in one series loop share one current, and on a bench the first to fail
     * opens the loop and spares the rest: with a 30 mA green LED and a 50 mA red
     * one in series, the green dies and the red goes dark, it does not die too.
     * Re-solving after each failure is also what lets the survivor read 0 mA. */
    states() {
      const maxPasses = (this.project.parts || []).length + 2;
      let out = null;
      for (let pass = 0; pass < maxPasses; pass++) {
        this._burnCandidates = [];
        out = this._statesPass();
        const cands = this._burnCandidates;
        this._burnCandidates = null;
        if (!cands.length) break;
        const worst = Math.max(...cands.map((c) => c.ratio));
        cands.filter((c) => c.ratio >= worst * 0.999).forEach((c) => this.markBurned(c.part, c.info));
      }
      this._burnCandidates = null;
      return out;
    }

    _statesPass() {
      const levels = this.computeLevels();
      /* One solve of the bare circuit for this pass. The LED brightness used to
         be derived from logic levels alone, which ignored the rest of the
         network: with an ammeter in series the level chain broke and a lit LED
         drew nothing while the meter -- which does solve the network -- happily
         showed 24 mA. Reading the diode current from the same solve keeps the
         light and the meter honest about each other. */
      let solvedCurrents = null;
      try {
        /* `metersForBurn` keeps resistance-mode meters out of the solve that
           decides whether a part burns: an ohmmeter in ohms mode is a meter, not
           a supply, and must never be able to destroy a component. */
        solvedCurrents = this.dcSolve({
          includeSources: true,
          includeMeters: true,
          metersForBurn: true,
        });
      } catch (e) {
        solvedCurrents = null;
      }
      const solvedDiodeCurrent = (part, pinId) => {
        if (!solvedCurrents || !solvedCurrents.diodeCurrentOf) return null;
        return solvedCurrents.diodeCurrentOf(part.id, pinId);
      };
      /* Did the solve have anything to push current with? A battery or AC
         source counts, and so does any output pin whose level is above zero.
         If nothing is driving, the solved currents are all zero for reasons
         unrelated to the circuit, and the level-based estimate is safer. */
      const solvedDrivesCurrent =
        !!solvedCurrents &&
        (this.project.parts.some((p) => p.type === 'battery-9v' || p.type === 'ac-source') ||
          Object.keys(this.outputs || {}).some((pinId) => (this.outputs[pinId] || 0) > 0) ||
          Object.keys(this.modes || {}).some((pinId) => this.modes[pinId] === MODE_PULLUP));
      const lvl = (part, pinId) => {
        const net = this.nets.netOf(part.id, pinId);
        if (!net) return -1;
        const e = levels.get(net.id);
        return e ? e.level : -1;
      };
      const viaResistor = (part, pinId) => {
        const net = this.nets.netOf(part.id, pinId);
        if (!net) return false;
        const e = levels.get(net.id);
        return !!(e && e.viaResistor);
      };
      const entryOf = (part, pinId) => {
        const net = this.nets.netOf(part.id, pinId);
        if (!net) return null;
        return levels.get(net.id) || null;
      };
      /* Work out the real current through a diode branch. The supply may be
         a battery (its actual voltage), a logic pin (5 V at some PWM duty) or
         an AC source (peak voltage through a fraction of the cycle). */
      const diodeDrive = (part, anodePin, cathodePin, vf) => {
        const aE = entryOf(part, anodePin),
          cE = entryOf(part, cathodePin);
        /* A net with no level entry is not a broken connection: it is simply a
           net nothing drives, which is 0 V. Treating it as "not connected" made
           the most basic circuit there is read as dead: a battery straight onto
           an LED has no level on the cathode net, so the LED reported zero
           current and no warning instead of burning out. The anode still has to
           exist, since that is the side the drive comes from. */
        const connected = !!aE;
        const aLevel = aE ? aE.level : -1;
        const cLevel = cE ? cE.level : 0;
        const diff = aLevel - cLevel;
        const vPeak = Math.max(0, (aE ? aE.vHigh || 0 : 0) - (cE ? cE.vHigh || 0 : 0));
        const aDuty = aE && aE.duty != null ? aE.duty : 1;
        const cDuty = cE && cE.duty != null ? cE.duty : 1;
        const duty = Math.min(aDuty, cDuty);
        const resistance = this.seriesResistance(part, [anodePin, cathodePin]);
        const forward = vf || 1.8;
        /* The anode side alone carries the drive. When a meter sits in series the
           cathode net stops at the meter's terminal and the level walk gives up
           on it, so `duty` collapses to zero even though the pin is fully on.
           Judge PWM from the anode's own duty instead. */
        const anodeDuty = aE && aE.duty != null ? aE.duty : 1;
        /* 5 V with a 220 Ω resistor is the reference "fully on" current. */
        const iRef = Math.max(0.0001, (5 - forward) / 220);
        /* Prefer the solved network current. It accounts for the whole circuit
           (ammeter shunts, extra branches, a shared supply), so the drawn
           brightness agrees with what a meter in the same branch would read.
           The resistor-and-supply estimate below is the fallback for parts that
           the solver did not reach. */
        const solved = solvedDiodeCurrent(part, anodePin);
        /* The LED's own dynamic resistance belongs in the loop too.
         * The diode law is V = vf + I*rd, so the current a lone LED carries is
         * (V - vf)/(R + rd), not (V - vf)/R. Leaving rd out overstated the
         * current badly when the series resistor was small: a 3 V supply with a
         * 20 ohm resistor carries (3-1.8)/(20+10) = 40 mA, under a red LED's
         * 50 mA rating, but the estimate claimed (3-1.8)/20 = 60 mA and burned
         * a perfectly healthy part while the warning quoted a current nothing
         * in the circuit was carrying. */
        const estimate = resistance > 0 ? (duty * Math.max(0, vPeak - forward)) / (resistance + LED_RD) : 0;
        let current = estimate;
        /* Only trust the solved value when the solve saw an actual source, and
           only for a part the solver could model. A PWM pin is stamped as its
           average voltage, which is the wrong way to light a diode: 65 % of 5 V
           is 3.25 V, barely over a blue LED's 3.2 V forward drop, so the DC
           solve reads the LED as off while the eye sees it glowing. The level
           estimate handles duty properly, so PWM-driven parts keep using it. */
        const solvedTrusted = solved != null && solvedDrivesCurrent && anodeDuty > 0.999;
        if (solvedTrusted) current = Math.max(0, solved);
        /* `stress` is the current this LED would carry if it were the only thing
           on its branch, and it decides burnout. The solved current is the right
           thing to draw by, but it is shared current: with a red and a blue LED
           in parallel across one resistor the red one clamps the node at 1.8 V,
           so the blue one is genuinely reverse-biased and carries nothing. The
           blue die is still connected to a supply that would destroy it, and
           reporting that as "fine" would teach the wrong lesson.

           It must never be LESS than the current the part is actually carrying.
           `estimate` collapses to zero whenever no resistor sits on the pin
           (resistance === 0), so with two LEDs in series directly across the
           supply the upstream one saw stress = 70 mA and burned while the
           downstream one saw stress = 0 and stayed lit — same current, same
           part, opposite outcome purely from position in the loop, which no
           real pair of LEDs does. The solved current is the truth in that case,
           so it is the floor. */
        /* When the solve is trustworthy it already knows every resistor in the
           loop, so its current is the truth and the local estimate must not
           override it. The estimate only counts resistors on the LED's own
           pins: with two 100 ohm resistors in series behind one LED it saw just
           100, claimed 65 mA, and burned a part carrying 34 mA. It is kept only
           as the fallback for parts the solver did not reach. */
        const stress = solvedTrusted ? current : Math.max(estimate, current);
        /* Is the cathode side actually part of a closed path? A net holding
           nothing but this LED's own pin means the loop is broken there, so no
           current can flow no matter what the supply is. The estimate cannot
           see that — it only knows the supply voltage and the series
           resistance — so without this check an LED with its cathode left
           dangling reported "burned out — 72 mA" while carrying 7 nA. */
        const cNet = this.nets.netOf(part.id, cathodePin);
        const returnPath = this.netReachesSupply(cNet, part.id);
        return {
          connected,
          aLevel,
          cLevel,
          diff,
          vPeak,
          duty,
          resistance,
          iRef,
          current,
          stress,
          returnPath,
          trusted: solvedTrusted,
        };
      };
      const diodeBrightness = (current, iRef, color) => {
        /* Visual brightness of an LED, anchored to the physics of how it is used.

           Two facts set the shape:

           1. Luminous flux from an LED is close to LINEAR in forward current
              over the normal operating range (well before thermal droop), so
              brightness is driven by current, not voltage.

           2. Perceived brightness is NOT proportional to flux. Stevens' law
              for brightness gives a power law with an exponent around 0.33-0.5,
              and it is this compression that makes a 1 mA LED still look lit
              while 20 mA only looks a few times brighter. Scenes rendered with
              a linear flux-to-screen mapping look wrong: everything dim is
              invisible.

           The anchor points are the part's OWN ratings rather than a hard-coded
           20 mA:

             rated current  -> 0.85  (the LED as sold, running as intended:
                                        fully lit, with a little headroom left)
             maximum current -> 1.00 (before it is destroyed)
             ~0.05 mA       -> 0.00 (the threshold of visibility)

           The previous curve anchored full brightness at `maxCurrent`, so a
           perfectly normal LED driven at its rated 20 mA only reached 0.81 and
           never looked properly lit -- the most common correct circuit in the
           app was the one that looked dimmest.

           Between the anchors the mapping is a power law in log-current, which
           reproduces the compressive Stevens response while still bottoming out
           to nothing at the visibility floor. */
        const mA = current * 1000;
        if (mA <= 0.05) return 0;
        const ratedMa = color.current || 20;
        const maxMa = color.maxCurrent || 50;
        const floorMa = 0.05;
        const LOGF = Math.log10(floorMa);
        const LOGR = Math.log10(ratedMa);
        const LOGX = Math.log10(Math.max(maxMa, ratedMa));
        const RATED_LEVEL = 0.9;
        /* The per-colour `brightness` figure is a relative LUMINOUS OUTPUT scale
           (a white LED of the same part type puts out more light than a blue one
           at the same current). It belongs on the current axis, as a shift in
           effective drive, NOT multiplied onto the finished 0…1 level -- doing
           that pushed red (1.15) and white (1.25) past 1.0 and clamped them, so
           every red LED above about 10 mA rendered as fully saturated and the
           top half of the curve was thrown away. */
        const gain = color.brightness || 1;
        const l = Math.log10(Math.max(mA * gain, floorMa));
        let level;
        if (l <= LOGR) {
          /* Below the rated current: 0 at the visibility floor rising to
             RATED_LEVEL at the rated current. */
          const span = Math.max(0.001, LOGR - LOGF);
          level = RATED_LEVEL * Math.pow(Math.min(1, (l - LOGF) / span), 1.3);
        } else {
          /* Above the rated current: creep from RATED_LEVEL toward full as the
             part is overdriven. Most of the visible range sits below the rating
             -- a 5 mm LED at 20 mA is already bright, and the last stretch to
             the destruction limit is only 10 % more luminous, which is why an
             overdriven LED looks barely brighter just before it dies rather
             than dramatically so. */
          const span = Math.max(0.001, LOGX - LOGR);
          const over = Math.min(1, (l - LOGR) / span);
          level = RATED_LEVEL + (1 - RATED_LEVEL) * Math.pow(over, 1.0);
        }
        return AC.clamp(level, 0, 1);
      };
      const out = {};
      for (const part of this.project.parts) {
        const st = { warning: '' };
        switch (part.type) {
          case 'led': {
            const color = (AC.ledSpec && AC.ledSpec((part.props && part.props.color) || 'red')) || {
              vf: 1.8,
              brightness: 1,
              maxCurrent: 50,
            };
            const drive = diodeDrive(part, 'A', 'C', color.vf);
            const wasBurned = !!this.burned[part.id];
            const protectedLeg =
              viaResistor(part, 'A') ||
              viaResistor(part, 'C') ||
              drive.resistance > 0 ||
              this.resistorInSeries(part);
            const maxCurrent = (color.maxCurrent || 50) / 1000;
            /* The rating is a continuous maximum, so sitting exactly on it is
               legal. A tenth of a percent of slack absorbs the float noise in
               the solve: two identical LEDs in one series loop reported
               30.000001 mA and 29.999999 mA, and without this slack one burned
               while the other glowed — same part, same loop, same current. */
            const ratingTolerance = 1.001;
            /* A direct drive with no current limiting burns the LED almost
               instantly (the tiny junction cannot dissipate the power). A
               series resistor only protects the part while the resulting
               current stays within its continuous rating — a small resistor
               on a high supply still pushes far too much current through.

               The `vPeak` gate below decides whether the part is being driven
               at all. It comes from the level walk, which stops at the far side
               of a diode: for the DOWNSTREAM of two LEDs in series the anode
               never gets a level, so vPeak read 0 and the part was declared
               undriven while the solver said it was passing 70 mA. Two
               identical LEDs in one loop then behaved differently, one burning
               and the other glowing. A real solved current is direct evidence
               the part is driven, so it bypasses the gate. */
            const carryingCurrent = drive.stress > maxCurrent * ratingTolerance;
            /* `connected` comes from the level walk, which stops at the far side
               of a diode, so it is blind to the DOWNSTREAM of series LEDs. A
               solved current above zero is proof the part is in a live path. */
            const live = drive.connected && drive.returnPath; // closed loop required
            const driven = (live || drive.current > 1e-6) && drive.duty > 0.02;
            /* Is this part actually being driven hard enough to destroy? Two
               independent witnesses, either of which suffices:
                 - the level walk says the supply across it exceeds vf, or
                 - the solver says it is carrying current right now.
               The second is needed because the level walk cannot see the
               downstream LED of a series pair; relying on the first alone made
               one of two identical LEDs burn and the other glow. */
            const overDriven = drive.vPeak > color.vf + 0.4 || drive.current > 1e-6;
            /* In a solved circuit an LED that carries no current cannot be
               destroyed BY current, however unprotected it looks: the other LED of
               an unprotected pair is spared once the first one has opened the loop. */
            const carriesNothing = drive.trusted && drive.current < 1e-6;
            /* Destruction is current-driven, not topology-driven. Absence of a
               series resistor is a wiring fault worth warning about, but it is
               not by itself enough to destroy the part: two red LEDs on 3.7 V
               carry 5 mA and five on 9.1 V carry 2 mA, far inside the red 50 mA
               rating. Only a solved/estimated current above the continuous
               rating burns, which still destroys a bare LED on 9 V (~600 mA)
               and a string genuinely over its limit. */
            if (!wasBurned && !carriesNothing && driven && overDriven && carryingCurrent) {
              const stressA = Math.max(drive.current, drive.stress);
              this.nominateBurn(part, stressA / maxCurrent, { overcurrent: protectedLeg, stressA });
            }
            /* A destroyed LED is an open circuit: it carries nothing, whatever the
               resistor-and-supply estimate says it would have. */
            if (wasBurned) drive.current = 0;
            let brightness = diodeBrightness(drive.current, drive.iRef, color);
            if (wasBurned) brightness = 0;
            st.led = brightness;
            st.current = drive.current;
            st.maxCurrent = maxCurrent;
            st.burned = !!this.burned[part.id];
            if (st.burned) {
              /* The warning names the current that destroyed the part, which is
                 `stress`: the branch current the LED would carry on its own,
                 ignoring any other part that shares the supply. That is the
                 number that explains the damage.

                 `st.current`, though, must stay the *actual* current through
                 the part, because it is compared against ammeter readings. It
                 used to be set to max(current, stress), which made a burned LED
                 report 720 mA while the ammeter in the same series loop read
                 239 mA -- two numbers describing one branch, contradicting each
                 other. The part is destroyed and draws nothing now, so the
                 honest value is the solved current it carried. */
              const mA = ((this.burned[part.id].stressA || 0) * 1000).toFixed(0);
              /* Publish the pre-burn current as data, not only inside a warning
                 sentence. The solver re-solves the circuit with the part open, so
                 every current in the resulting state is 0 -- and a burn explained
                 only by a number in a sentence cannot be checked against anything
                 the app displays. A peak-hold field makes it attributable. */
              st.burnCurrent = this.burned[part.id].stressA || 0;
              st.burnOvercurrent = !!this.burned[part.id].overcurrent;
              st.warning = this.burned[part.id].overcurrent
                ? 'LED burned out — ' +
                  mA +
                  ' mA exceeds its ' +
                  (color.maxCurrent || 50) +
                  ' mA limit. Use a larger series resistor.'
                : 'LED burned out — add a series resistor to limit the current.';
            } else if (drive.connected && drive.cLevel > drive.aLevel + 30)
              st.warning = 'LED is backwards (anode must be on the + side).';
            else if (st.led > 0.05 && !protectedLeg) {
              st.warning = 'No series resistor — add one to protect the LED.';
            }
            break;
          }
          case 'rgb-led': {
            const map = { r: 'R', g: 'G', b: 'B' };
            const spec = { r: AC.ledSpec('red'), g: AC.ledSpec('green'), b: AC.ledSpec('blue') };
            st.rgb = { r: 0, g: 0, b: 0 };
            let over = false;
            let overCurrent = false;
            let worst = null;
            Object.keys(map).forEach((k) => {
              const pinId = map[k];
              const color = spec[k];
              const drive = diodeDrive(part, pinId, 'C', color.vf);
              const protectedLeg = viaResistor(part, pinId) || viaResistor(part, 'C') || drive.resistance > 0;
              const maxCurrent = (color.maxCurrent || 30) / 1000;
              const driven = drive.connected && drive.duty > 0.02 && drive.vPeak > color.vf + 0.4;
              if (driven) {
                if (!protectedLeg) over = true;
                else if (drive.stress > maxCurrent * 1.001) {
                  overCurrent = true;
                  if (!worst || drive.stress > worst.current)
                    worst = { key: k, current: drive.stress, max: color.maxCurrent || 30 };
                }
              }
              st.rgb[k] = diodeBrightness(drive.current, drive.iRef, color);
            });
            if (!this.burned[part.id] && (over || overCurrent)) {
              this.nominateBurn(part, worst ? worst.current / (worst.max / 1000) : 1e3, {
                overcurrent: overCurrent && !over,
                worst: worst || null,
              });
            }
            st.burned = !!this.burned[part.id];
            if (st.burned) {
              st.rgb = { r: 0, g: 0, b: 0 };
              const wr = this.burned[part.id].worst;
              st.warning =
                wr && this.burned[part.id].overcurrent
                  ? 'RGB LED burned out — the ' +
                    wr.key.toUpperCase() +
                    ' channel drew ' +
                    (wr.current * 1000).toFixed(0) +
                    ' mA (limit ' +
                    wr.max +
                    ' mA). Use larger series resistors.'
                  : 'RGB LED burned out — each colour needs a current-limiting resistor.';
            }
            break;
          }
          case 'button':
            st.pressed = !!(part.props && part.props.pressed);
            break;
          case 'capacitor': {
            const plus = lvl(part, '1'),
              minus = lvl(part, '2');
            /* Electrolytic capacitors are polarity-sensitive; reverse voltage
               can vent or burst. */
            if (!this.burned[part.id] && plus >= 0 && minus >= 0 && minus - plus > 100) {
              this.markBurned(part, {});
            }
            st.burned = !!this.burned[part.id];
            if (st.burned) st.warning = 'Capacitor damaged — the electrolytic polarity is reversed.';
            /* The stored voltage, so the charge is observable rather than
               merely implied. `volts` is what a voltmeter across the part
               should read once it has charged; `charge` is the fraction of the
               supply it has reached, useful for showing a charging curve. */
            const cs = this.capState[part.id];
            st.volts = cs ? cs.v : 0;
            if (!st.burned) {
              const vmax = Math.max(1e-9, Math.abs(st.volts));
              st.charge = vmax > 1e-9 ? 1 : 0;
            }
            break;
          }
          case 'servo': {
            const supply = lvl(part, 'V'),
              ground = lvl(part, 'G');
            if (!this.burned[part.id] && supply >= 0 && supply < 64 && ground > 127) {
              this.markBurned(part, {});
            }
            st.burned = !!this.burned[part.id];
            if (st.burned) {
              st.warning = 'Servo damaged — power and ground are reversed.';
              st.servoAngle = this.servoState[part.id] ? this.servoState[part.id].angle : 90;
            } else {
              st.servoAngle = this.servoState[part.id] ? this.servoState[part.id].angle : 90;
            }
            break;
          }
          case 'tmp36': {
            const vcc = lvl(part, 'VCC'),
              gnd = lvl(part, 'GND');
            if (!this.burned[part.id] && vcc >= 0 && vcc < 64 && gnd > 127) {
              this.markBurned(part, {});
            }
            st.burned = !!this.burned[part.id];
            if (st.burned) st.warning = 'TMP36 damaged — power and ground are reversed.';
            break;
          }
          case 'ultrasonic': {
            const vcc = lvl(part, 'VCC'),
              gnd = lvl(part, 'GND');
            if (!this.burned[part.id] && vcc >= 0 && vcc < 64 && gnd > 127) {
              this.markBurned(part, {});
            }
            st.burned = !!this.burned[part.id];
            if (st.burned) st.warning = 'HC-SR04 damaged — power and ground are reversed.';
            break;
          }
          case 'battery-9v': {
            const pos = this.nets.netOf(part.id, '+');
            const neg = this.nets.netOf(part.id, '-');
            if (pos && pos === neg) {
              const volts = AC.batteryVoltage(part);
              st.warning = 'Short circuit — the ' + volts + 'V battery terminals are connected together.';
              st.error = true;
              /* A wire between the terminals is a dead short, so the battery
                 delivers its maximum possible current: EMF over its own internal
                 resistance. The solver cannot supply this number because both
                 pins collapse onto ONE net, leaving no potential difference and
                 so no solved source current -- the battery then reported
                 `current: undefined` while visibly burning 6 A into a wire. It
                 has to be computed from the part instead. */
              const rint = AC.batteryResistance(part);
              st.current = rint > 0 ? volts / rint : 0;
              st.overload = true;
            } else if (solvedCurrents && solvedCurrents.sources) {
              /* The battery is an EMF behind a resistance, so a short is a large
                 finite current. A 9 V block can give a few hundred mA at most;
                 asking for more is a fault the circuit must report instead of the
                 battery quietly delivering it. */
              const k = solvedCurrents.sources.findIndex((src) => src.partId === part.id);
              const amps = k >= 0 ? Math.abs(solvedCurrents.sourceCurrents[k] || 0) : 0;
              st.current = amps;
              const LIMIT = 0.5;
              if (amps > LIMIT) {
                st.warning =
                  'Battery overloaded — ' +
                  (amps >= 1 ? amps.toFixed(1) + ' A' : Math.round(amps * 1000) + ' mA') +
                  ' is far more than a 9 V battery can deliver (about ' +
                  LIMIT * 1000 +
                  ' mA). Look for a short circuit or an ammeter wired across the supply.';
                st.error = true;
              }
            }
            break;
          }
          case 'resistor': {
            const ra = this.nets.netOf(part.id, '1');
            const rb = this.nets.netOf(part.id, '2');
            if (ra && rb && solvedCurrents && solvedCurrents.nodeVoltage) {
              const rv = Math.abs(Number(part.props && part.props.value != null ? part.props.value : 220));
              const v = Math.abs(solvedCurrents.nodeVoltage(ra) - solvedCurrents.nodeVoltage(rb));
              if (isFinite(v) && rv > 0) {
                const p = (v * v) / rv;
                st.power = p;
                if (p > 0.25) {
                  st.warning =
                    'Resistor is dissipating ' +
                    (p >= 1 ? p.toFixed(1) + ' W' : Math.round(p * 1000) + ' mW') +
                    ' — well beyond a typical 1/4 W resistor. Use a higher wattage part.';
                }
              }
            }
            break;
          }
          case 'multimeter':
            st.meter = this.meterReading(part);
            break;
          case 'ac-source': {
            const a = this.nets.netOf(part.id, '1');
            const b = this.nets.netOf(part.id, '2');
            if (a && a === b) {
              st.warning = 'Short circuit — the AC source terminals are connected together.';
              st.error = true;
            }
            break;
          }
          case 'buzzer':
            st.buzzer = !!this.toneState[part.id];
            break;
          case 'seven-segment': {
            const com = lvl(part, 'com');
            const powered = com >= 0;
            const commonAnode = com >= 100;
            st.segments = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].map((seg) => {
              if (!powered) return false;
              const v = lvl(part, seg);
              if (commonAnode) return v >= 0 && v < 80;
              return v > 100;
            });
            break;
          }
          case 'lcd': {
            /* A display that lost VDD or ground goes blank. */
            const vdd = this.netLevel(part, 'VDD');
            const vss = this.netLevel(part, 'VSS');
            const powered = vdd > 127 && vss >= 0 && vss < 64;
            let lines = ['', ''];
            if (powered && this.lcdState[part.id]) {
              const state = this.lcdState[part.id];
              const shift = state.shift || 0;
              if (state.on !== false) {
                lines = (state.lines || ['', '']).map((line) => {
                  let out = '';
                  for (let i = 0; i < 16; i++) {
                    const idx = i + shift;
                    out += idx >= 0 && idx < line.length ? line[idx] : ' ';
                  }
                  return out;
                });
              }
            }
            st.lcd = lines;
            break;
          }
        }
        out[part.id] = st;
      }

      /* Board-level faults that aren't owned by a single part. Every Uno in
         this.boards gets its own state entry and its own diagnostics. */
      this.boards.forEach((board) => {
        const boardSt = out[board.id] || (out[board.id] = {});
        const pwr = ['5V', '3V3', 'VIN'].map((p) => this.nets.netOf(board.id, p)).filter(Boolean);
        const gnd = ['GND', 'GND1', 'GND2'].map((p) => this.nets.netOf(board.id, p)).filter(Boolean);
        const shorted = pwr.some((n) => gnd.indexOf(n) >= 0);
        if (shorted) {
          boardSt.warning = 'Short circuit — power is connected directly to ground.';
          boardSt.error = true;
        }

        /* Dangerous voltages on board pins and rails: 9 V into an I/O or
           analog pin, a negative input, an external supply on 5V/3V3, etc. */
        if (!boardSt.warning && gnd.length) {
          const gndNet = gnd[0];
          const checkPins = [
            'A0',
            'A1',
            'A2',
            'A3',
            'A4',
            'A5',
            ...Array.from({ length: 14 }, (_, i) => 'D' + i),
            '5V',
            '3V3',
            'VIN',
          ];
          for (const pid of checkPins) {
            const net = this.nets.netOf(board.id, pid);
            if (!net || net.terminals.length < 2) continue;
            let v = null;
            try {
              const sol = this.dcSolve({
                com: gndNet,
                probe: net,
                includeSources: true,
                includeMeters: true,
              });
              if (sol) v = sol.nodeVoltage(net) - sol.nodeVoltage(gndNet);
            } catch (e) {
              v = null;
            }
            if (v == null || !isFinite(v)) continue;
            const maxV = pid === '3V3' ? 3.6 : 5.6;
            if (v > maxV) {
              boardSt.warning =
                pid +
                ' is seeing ' +
                v.toFixed(1) +
                ' V — above the board’s ' +
                (pid === '3V3' ? '3.3 V' : '5 V') +
                ' limit. This can damage the Arduino.';
              boardSt.error = true;
              break;
            }
            if (v < -0.3 && pid !== 'GND') {
              boardSt.warning =
                pid +
                ' is seeing a negative voltage (' +
                v.toFixed(1) +
                ' V) — the Arduino pin cannot go below ground.';
              boardSt.error = true;
              break;
            }
          }
        }

        /* Real Uno I/O pins have a hard 40 mA absolute maximum; overdriving a
           pin (a bare LED with no resistor, or a pin shorted to ground or a
           rail) destroys that pin permanently on real hardware. */
        const MAX_PIN_A = 0.04;
        let worst = null;
        const damageKey = (pinId) => (board === this.board ? pinId : board.id + ':' + pinId);
        Object.keys(this.modes).forEach((pinId) => {
          if (this.modes[pinId] !== MODE_OUTPUT) return;
          const key = damageKey(pinId);
          if (this.damagedPins[key]) return;
          const amps = this.pinLoadCurrent(pinId, board.id);
          if (amps > MAX_PIN_A) {
            this.damagedPins[key] = { at: this.time, amps, boardId: board.id, pinId };
            this._levels = null;
            this._states = null;
            if (!worst || amps > worst.amps) worst = { pinId, amps };
          }
        });
        const damaged = Object.keys(this.damagedPins)
          .filter((k) => (board === this.board ? !k.includes(':') : k.startsWith(board.id + ':')))
          .map((k) => (board === this.board ? k : k.slice(board.id.length + 1)));
        if (damaged.length) {
          boardSt.damagedPins = damaged;
          if (!boardSt.warning) {
            const mA = worst ? Math.round(worst.amps * 1000) : 100;
            const where = 'Pin ' + (worst ? this.pinName(worst.pinId) : damaged[0]);
            boardSt.warning =
              mA >= 1000
                ? where +
                  ' damaged — a direct short drew far more than the 40 mA absolute maximum of an ATmega328P I/O pin. Remove the short.'
                : where +
                  ' damaged — ' +
                  mA +
                  ' mA exceeds the 40 mA absolute maximum of an ATmega328P I/O pin. Add a series resistor.';
            boardSt.error = true;
          }
        }

        /* Even when no single pin is over 40 mA, the sum across every I/O pin
           must stay under the chip's 200 mA VCC/GND limit. */
        const MAX_TOTAL_A = 0.2;
        const pinTotal = Object.keys(this.modes)
          .filter((p) => this.modes[p] === MODE_OUTPUT && !this.damagedPins[damageKey(p)])
          .reduce((sum, p) => sum + this.pinLoadCurrent(p, board.id), 0);
        boardSt.pinTotal = pinTotal;
        if (!boardSt.warning && pinTotal > MAX_TOTAL_A) {
          boardSt.warning =
            'Too much current for the chip — the I/O pins together draw ' +
            Math.round(pinTotal * 1000) +
            ' mA, above the ATmega328P’s 200 mA total. Spread the load or add larger series resistors.';
          boardSt.error = true;
        }

        /* Two output pins fighting each other on the same net (e.g. D8 HIGH
           wired to D9 LOW) short the drivers together. */
        if (!boardSt.warning) {
          const byNet = new Map();
          Object.keys(this.modes).forEach((pinId) => {
            if (this.modes[pinId] !== MODE_OUTPUT) return;
            const net = this.nets.netOf(board.id, pinId);
            if (!net) return;
            const high = (this.outputs[pinId] || 0) > 127;
            if (!byNet.has(net.id)) byNet.set(net.id, { pins: [], high });
            byNet.get(net.id).pins.push({ pinId, high });
          });
          for (const [, info] of byNet) {
            if (info.pins.length > 1 && info.pins.some((p) => p.high !== info.pins[0].high)) {
              boardSt.warning =
                'Output pins ' +
                info.pins.map((p) => this.pinName(p.pinId)).join(' and ') +
                ' are driving against each other — one HIGH and one LOW on the same wire is a short.';
              boardSt.error = true;
              break;
            }
          }
        }

        /* The board's 5 V regulator and USB supply also have a budget; powering
           a servo or many loads from 5V can brown the board out. */
        const MAX_RAIL_A = 0.5;
        const rail5 = this.railCurrent('5V', board.id, solvedCurrents);
        boardSt.rail5 = rail5;
        if (!boardSt.warning && rail5 > MAX_RAIL_A) {
          boardSt.warning =
            'The 5 V rail is overloaded — ' +
            Math.round(rail5 * 1000) +
            ' mA drawn, above the ~500 mA the board can supply. Power heavy loads (servos, motors) separately.';
          boardSt.error = true;
        }
        if (!boardSt.warning) {
          const rail33 = this.railCurrent('3V3', board.id, solvedCurrents);
          boardSt.rail3v3 = rail33;
          if (rail33 > 0.15) {
            boardSt.warning =
              'The 3.3 V pin is overloaded — ' +
              Math.round(rail33 * 1000) +
              ' mA drawn, above what the onboard regulator can supply.';
            boardSt.error = true;
          }
        }
      });
      return out;
    }
  }

  AC.Sim = Sim;
  AC.MODE_INPUT = MODE_INPUT;
  AC.MODE_OUTPUT = MODE_OUTPUT;
  AC.MODE_PULLUP = MODE_PULLUP;
})(typeof window !== 'undefined' ? window : globalThis);
