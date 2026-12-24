/* Driver for the new deep audit.
 *
 * Builds every requested combination, solves each circuit once, and runs the
 * checkers over it. Findings are grouped at the end.
 *
 * Usage: node tools/new-audit/run.js [--only=section]
 */
'use strict';

const H = require('./harness.js');
const C = require('./checkers.js');
const report = C.report;
const G = require('./generators.js');

const AC = H.AC;
const { P, W, solve, meterOf, finite } = H;

let circuitCount = 0;
function runOne(circuit) {
  circuitCount += 1;
  const r = solve(circuit.parts, circuit.wires);
  if (r.crash) {
    C.report('CRASH', circuit, r.crash);
    return null;
  }
  return r;
}

/* ------------------------------------------------------------------ */
/* 1. Battery + resistor + LED, series / parallel / open.              */
/* ------------------------------------------------------------------ */

function sectionBattResLed() {
  const label = 'battery+resistor+LED';

  /* A representative, wide cross-section: every battery type x a spread of
   * resistors x a spread of LED colours, plus the extremes. */
  G.BATTERIES.forEach((batt, bi) => {
    G.RESISTORS.forEach((res, ri) => {
      /* keep the grid tractable: step so every battery sees many resistors */
      /* full grid: every battery against every resistor */
      const led = G.LEDS[(bi + ri) % G.LEDS.length];

      /* series closed */
      const s = G.battResLedSeries(batt, res, led);
      const rs = runOne(s);
      if (rs) {
        C.checkSeriesCurrentUniform(rs.st, [s.parts[0], s.parts[2]], s);
        C.checkLedBrightness(rs.st, s.parts[2], (rs.st[s.parts[2].id] || {}).current, s);
        /* The LED current equals the battery current in a series loop. */
        const ib = Math.abs((rs.st[s.parts[0].id] || {}).current || 0);
        const il = Math.abs((rs.st[s.parts[2].id] || {}).current || 0);
        if (ib > 1e-6 && Math.abs(ib - il) / ib > 0.05) {
          C.report(
            'SERIES-CURRENT-MISMATCH',
            s,
            'battery reports ' +
              (ib * 1000).toFixed(3) +
              ' mA, LED reports ' +
              (il * 1000).toFixed(3) +
              ' mA in one series loop'
          );
        }
        /* No current => no light, and the simulation must not light it. */
        if (il < 1e-5) C.checkOpenCircuitSilent(rs.st, s.parts, s);
      }

      /* series open */
      const so = G.battResLedSeriesOpen(batt, res, led);
      const ro = runOne(so);
      if (ro) C.checkOpenCircuitSilent(ro.st, so.parts, so);

      /* parallel */
      const sp = G.battResLedParallel(batt, res, led);
      const rp = runOne(sp);
      if (rp) {
        const il = Math.abs((rp.st[sp.parts[2].id] || {}).current || 0);
        C.checkLedBrightness(rp.st, sp.parts[2], il, sp);
      }
    });
  });

  /* Many-element series and parallel banks. */
  G.BATTERIES.slice(0, 6).forEach((batt) => {
    const chain = G.resistorChain(batt, G.RESISTORS.slice(0, 6));
    const rc = runOne(chain);
    if (rc) C.checkSeriesCurrentUniform(rc.st, chain.parts, chain);

    const par = G.resistorParallel(batt, G.RESISTORS.slice(0, 6));
    runOne(par);

    const string = G.ledString(batt, 4, { color: 'red' }, 220);
    const rl = runOne(string);
    if (rl) {
      const leds = string.parts.filter((p) => p.type === 'led');
      const currents = leds.map((l) => Math.abs((rl.st[l.id] || {}).current || 0)).filter((x) => x > 1e-9);
      if (currents.length > 1) {
        const mx = Math.max(...currents);
        const mn = Math.min(...currents);
        if (mx - mn > 1e-4) {
          C.report(
            'SERIES-CURRENT-MISMATCH',
            string,
            'LEDs in one series string report currents ' +
              mn.toExponential(2) +
              '..' +
              mx.toExponential(2) +
              ' A'
          );
        }
      }
    }
  });

  /* Battery banks. */
  G.BATTERIES.slice(0, 4).forEach((batt) => {
    runOne(G.batteriesSeries([batt, batt]));
    runOne(G.batteriesParallel([batt, batt]));
  });
}

/* ------------------------------------------------------------------ */
/* 1b. Series battery stacks measured by a voltmeter.                  */
/* ------------------------------------------------------------------ */

/**
 * A voltmeter across a stack of cells in series reads the SUM of their EMFs.
 * That is a plain parallel measurement of the stack, so it must never be
 * mistaken for a series miswiring. Checked with and without a separate load,
 * because the miswire heuristic only has the stack to look at in the first case.
 */
function sectionBatteryStack() {
  [2, 3, 4].forEach((n) => {
    [false, true].forEach((withLoad) => {
      const bs = [];
      for (let i = 0; i < n; i += 1) bs.push(P('battery-9v', { voltage: 9, cellType: 'pp3' }));
      const m = P('multimeter', { mode: 'voltage' });
      const wires = [];
      for (let i = 0; i + 1 < n; i += 1) wires.push(W(bs[i], '-', bs[i + 1], '+'));
      wires.push(W(m, 'PROBE', bs[0], '+'));
      wires.push(W(m, 'COM', bs[n - 1], '-'));
      const parts = bs.concat([m]);
      if (withLoad) {
        const r = P('resistor', { value: 2200 });
        wires.push(W(bs[n - 1], '-', r, '1'));
        wires.push(W(r, '2', bs[0], '+'));
        parts.push(r);
      }
      const circuit = {
        name: 'stack ' + n + 'x9V, voltmeter' + (withLoad ? ' + load' : ' only'),
        parts,
        wires,
        meta: { kind: 'batteryStack', n, withLoad },
      };
      const rr = runOne(circuit);
      if (!rr) return;
      const mm = meterOf(rr.st, m);
      const want = n * 9;
      if (mm.seriesMiswire) {
        C.report(
          'SERIES-STACK-FALSELY-SERIES',
          circuit,
          'voltmeter across ' +
            n +
            ' cells in series is flagged as a series miswire and ' +
            'shows ---, but it is a correct parallel measurement of ' +
            want +
            ' V'
        );
        return;
      }
      if (mm.overload || !finite(mm.value)) return;
      if (C.relErr(mm.value, want) > 0.08) {
        C.report(
          'SERIES-STACK-WRONG',
          circuit,
          'voltmeter across ' +
            n +
            ' cells in series reads ' +
            mm.value.toFixed(2) +
            ' V, expected ' +
            want +
            ' V'
        );
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* 2. Meter placement x dial, the core of the request.                 */
/* ------------------------------------------------------------------ */

function sectionMeterPlacement() {
  G.BATTERIES.forEach((batt, bi) => {
    const res = G.RESISTORS[(bi * 3) % G.RESISTORS.length];
    G.METER_MODES.forEach((mode) => {
      /* ---- in series with the load ---- */
      const s = G.meterSeriesLoad(batt, res, mode);
      const rs = runOne(s);
      if (rs) {
        const m = meterOf(rs.st, s.parts[1]);
        C.checkMeterConnectedHonesty(m, s);
        C.checkSeriesVoltmeterHonest(m, s);
        C.checkSeriesVoltmeterFlagged(m, s);

        /* ORACLE: an ammeter in series is a near-short, so the loop current is
         * the same as with a plain wire there. Compute it from the supply, its
         * INTERNAL resistance and the known series resistance, then compare.
         *
         * The internal resistance must be included: at R=10 Ω on an AAA cell
         * (0.35 Ω) it is 3 % of the total, and at 1 Ω it dominates. Leaving it
         * out made the oracle disagree with a correct reading. */
        if (mode === 'current') {
          /* The battery's EMF is not `props.voltage`: `AC.batteryVoltage()`
           * applies the charge factor, and `AC.batteryResistance()` takes the
           * PART, not loose scalars. Getting either wrong makes the oracle
           * disagree with a meter that is actually correct. */
          const emf = Number(AC.batteryVoltage(s.parts[0]));
          const rint = Number(AC.batteryResistance(s.parts[0])) || 0;
          const iExpect = emf / (res + rint);
          C.checkSeriesAmmeterOracle(s, rs.st, s.parts[1], { expectAmps: iExpect });
        }

        /* A voltmeter in series opens the loop: no current, nothing lit. */
        if (mode === 'voltage') {
          const others = s.parts.filter((p) => p.type !== 'multimeter');
          C.checkOpenCircuitSilent(rs.st, others, s);
        }

        /* ORACLE: an ohmmeter in series sees the whole loop, but the loop also
         * contains the supply, so a real meter warns rather than claiming a
         * clean reading. Only check it is not reporting a bogus finite number
         * when the supply is in the way. */
      }

      /* ---- in parallel with the load ---- */
      const p = G.meterParallelLoad(batt, res, mode);
      const rp = runOne(p);
      if (rp) {
        const m = meterOf(rp.st, p.parts[1]);
        C.checkMeterConnectedHonesty(m, p);
        if (mode === 'voltage') {
          /* ORACLE: the meter spans the resistor, which is directly across the
           * supply, so it must read the supply voltage. */
          C.checkVoltmeterAcrossSupply(m, batt, p);
          C.checkParallelVoltmeterOracle(p, rp.st, p.parts[1], p.parts[2]);
        }
        if (mode === 'current') {
          /* An ammeter in parallel with the load is a short across the supply.
           * It must overload/flag, never report a small tidy current. */
          if (m && m.connected && !m.overload && finite(m.value)) {
            const rint = AC.batteryResistance ? AC.batteryResistance(batt.cellType, batt.voltage, 100) : 0;
            const shortI = batt.voltage / Math.max(rint, 1e-3);
            if (shortI > 10 && m.value < 9) {
              C.report(
                'AMMETER-PARALLEL-UNDERSTATES-SHORT',
                p,
                'ammeter across the supply is a near-short (' +
                  shortI.toFixed(1) +
                  ' A available) but reports only ' +
                  (m.value * 1e3).toFixed(1) +
                  ' mA'
              );
            }
          }
        }
        if (mode === 'resistance') {
          /* ORACLE: an ohmmeter connected across a resistor reads that
           * resistor. The supply is in the way of the loop, but a real meter
           * senses this; the key check is it must not read near-zero for a
           * 1 kΩ part. */
          C.checkOhmmeterOracle(p, rp.st, p.parts[1], res, 'R=' + res + ' Ω');
          C.checkLiveOhmmeterWarns(p, rp.st, p.parts[1]);
        }
      }

      /* ---- across the supply ---- */
      const a = G.meterAcrossSupply(batt, res, mode);
      const ra = runOne(a);
      if (ra) {
        const m = meterOf(ra.st, a.parts[1]);
        C.checkMeterConnectedHonesty(m, a);
        if (mode === 'voltage') C.checkVoltmeterAcrossSupply(m, batt, a);
        if (mode === 'current' && m && m.connected) {
          /* An ammeter straight across a supply is a short: it must flag. */
          if (!m.overload && finite(m.value)) {
            const rint = AC.batteryResistance ? AC.batteryResistance(batt.cellType, batt.voltage, 100) : 0;
            const shortI = batt.voltage / Math.max(rint, 1e-3);
            if (shortI > 10 && m.value < shortI / 10) {
              C.report(
                'AMMETER-ACROSS-SUPPLY-UNDERSTATES-SHORT',
                a,
                'ammeter directly across a ' +
                  batt.voltage +
                  ' V supply (' +
                  shortI.toFixed(1) +
                  ' A available) reports only ' +
                  (m.value * 1e3).toFixed(1) +
                  ' mA'
              );
            }
          }
        }
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* 2b. DEAD-circuit ohmmeter: the only way a resistance reading is     */
/*     meaningful. No supply anywhere, so nothing can corrupt the test  */
/*     current and the meter must report the true resistance.           */
/* ------------------------------------------------------------------ */

function sectionOhmmeterDead() {
  G.RESISTORS.forEach((res) => {
    const r = P('resistor', { value: res });
    const m = P('multimeter', { mode: 'resistance' });
    const circuit = {
      name: 'DEAD ohmmeter across R=' + res + ' Ω',
      parts: [r, m],
      wires: [W(m, 'PROBE', r, '1'), W(m, 'COM', r, '2')],
      meta: { kind: 'ohmmeterDead', res },
    };
    const rr = runOne(circuit);
    if (!rr) return;
    C.checkOhmmeterOracle(circuit, rr.st, m, res, 'R=' + res + ' Ω');
  });

  /* Two resistors in series: the meter must read their sum. */
  [
    [100, 220],
    [1000, 1000],
    [47, 47000],
    [10, 10],
  ].forEach(([a, b2]) => {
    const r1 = P('resistor', { value: a });
    const r2 = P('resistor', { value: b2 });
    const m = P('multimeter', { mode: 'resistance' });
    const circuit = {
      name: 'DEAD ohmmeter across series R=' + a + '+' + b2,
      parts: [r1, r2, m],
      wires: [W(r1, '2', r2, '1'), W(m, 'PROBE', r1, '1'), W(m, 'COM', r2, '2')],
      meta: { kind: 'ohmmeterDeadSeries', a, b: b2 },
    };
    const rr = runOne(circuit);
    if (!rr) return;
    C.checkOhmmeterOracle(circuit, rr.st, m, a + b2, 'series ' + a + '+' + b2 + ' Ω');
  });

  /* Two resistors in parallel: the meter must read the equivalent. */
  [
    [100, 100],
    [220, 220],
    [1000, 1000],
    [100, 4700],
  ].forEach(([a, b2]) => {
    const r1 = P('resistor', { value: a });
    const r2 = P('resistor', { value: b2 });
    const m = P('multimeter', { mode: 'resistance' });
    const equiv = 1 / (1 / a + 1 / b2);
    const circuit = {
      name: 'DEAD ohmmeter across parallel R=' + a + '||' + b2,
      parts: [r1, r2, m],
      wires: [W(r1, '1', r2, '1'), W(r1, '2', r2, '2'), W(m, 'PROBE', r1, '1'), W(m, 'COM', r1, '2')],
      meta: { kind: 'ohmmeterDeadParallel', a, b: b2, equiv },
    };
    const rr = runOne(circuit);
    if (!rr) return;
    C.checkOhmmeterOracle(circuit, rr.st, m, equiv, 'parallel ' + a + '||' + b2 + ' Ω');
  });

  /* An LED on a dead circuit: forward the meter sees vf + rd, reverse it sees
   * an open circuit. Either is defensible; what must NOT happen is a tidy
   * finite number in BOTH directions, which would mean polarity is ignored. */
  G.LEDS.slice(0, 5).forEach((spec) => {
    const l = P('led', spec);
    const m = P('multimeter', { mode: 'resistance' });
    const fwd = {
      name: 'DEAD ohmmeter across LED ' + spec.color + ' (A->C)',
      parts: [l, m],
      wires: [W(m, 'PROBE', l, 'A'), W(m, 'COM', l, 'C')],
      meta: { kind: 'ohmmeterLedFwd', color: spec.color },
    };
    const r1 = runOne(fwd);
    const rev = {
      name: 'DEAD ohmmeter across LED ' + spec.color + ' (C->A)',
      parts: [l, m],
      wires: [W(m, 'PROBE', l, 'C'), W(m, 'COM', l, 'A')],
      meta: { kind: 'ohmmeterLedRev', color: spec.color },
    };
    const r2 = runOne(rev);
    if (!r1 || !r2) return;
    const mf = meterOf(r1.st, m);
    const mr = meterOf(r2.st, m);
    const fv = mf.overload ? Infinity : mf.value;
    const rv = mr.overload ? Infinity : mr.value;
    /* A diode conducts one way. If both directions read the same finite
     * resistance, the part is being treated as a resistor. */
    if (finite(fv) && finite(rv) && fv > 0 && rv > 0) {
      if (C.relErr(fv, rv) < 0.1) {
        report(
          'OHMMETER-LED-NO-DIRECTIONALITY',
          fwd,
          'ohmmeter reads the same resistance both ways across a ' +
            spec.color +
            ' LED (' +
            fv.toFixed(1) +
            ' Ω vs ' +
            rv.toFixed(1) +
            ' Ω)'
        );
      }
    }
  });

  /* An open circuit: the meter must overload, not invent a number. */
  const open = P('multimeter', { mode: 'resistance' });
  const lone = P('resistor', { value: 1000 });
  const openCircuit = {
    name: 'DEAD ohmmeter with one lead unconnected',
    parts: [lone, open],
    wires: [W(open, 'PROBE', lone, '1')],
    meta: { kind: 'ohmmeterOpen' },
  };
  const ro = runOne(openCircuit);
  if (ro) {
    const m2 = meterOf(ro.st, open);
    if (!m2.connected && finite(m2.value)) {
      report('DISCONNECTED-METER-VALUE', openCircuit, 'unconnected meter carries a value');
    }
  }
}

/* ------------------------------------------------------------------ */
/* 3. Two meters side by side must agree (self-consistency).           */
/* ------------------------------------------------------------------ */

function sectionTwoMeters() {
  G.BATTERIES.slice(0, 6).forEach((batt, bi) => {
    const res = G.RESISTORS[bi % G.RESISTORS.length];
    G.METER_MODES.forEach((mode) => {
      const b = P('battery-9v', batt);
      const r = P('resistor', { value: res });
      const m1 = P('multimeter', { mode });
      const m2 = P('multimeter', { mode });
      const wires = [
        W(b, '+', r, '1'),
        W(r, '2', b, '-'),
        W(m1, 'PROBE', r, '1'),
        W(m1, 'COM', r, '2'),
        W(m2, 'PROBE', r, '1'),
        W(m2, 'COM', r, '2'),
      ];
      const circuit = {
        name: 'two meters(' + mode + ') parallel R=' + res + ' V=' + batt.voltage,
        parts: [b, r, m1, m2],
        wires,
        meta: { kind: 'twoMeters', batt, res, mode },
      };
      const rr = runOne(circuit);
      if (rr) C.checkMetersAgree(m1, meterOf(rr.st, m1), m2, meterOf(rr.st, m2), circuit);
    });
  });
}

/* ------------------------------------------------------------------ */
/* 4. AC sources.                                                      */
/* ------------------------------------------------------------------ */

function sectionAc() {
  G.AC_SOURCES.forEach((src, i) => {
    const res = G.RESISTORS[i % G.RESISTORS.length];

    const a = G.acResistor(src, res);
    const ra = runOne(a);
    if (ra) {
      const m = meterOf(ra.st, a.parts[2]);
      if (m && m.connected && finite(m.value)) {
        /* The meter across an AC source should read its RMS value. */
        const rms = src.voltage; // the sim treats `voltage` as the RMS figure
        if (m.value > rms * 1.5 + 0.05) {
          C.report(
            'AC-READING-EXCEEDS-RMS',
            a,
            'meter reads ' + m.value.toFixed(3) + ' V across a ' + rms + ' V AC source'
          );
        }
      }
    }

    const al = G.acResistorLed(src, res, G.LEDS[i % G.LEDS.length]);
    const ral = runOne(al);
    if (ral) {
      const led = al.parts[2];
      const s = ral.st[led.id] || {};
      if (s.burned && !(src.voltage > 3)) {
        C.report(
          'AC-BURNS-LOW-VOLTAGE-LED',
          al,
          'LED burned on a ' + src.voltage + ' V AC source with ' + res + ' Ω in series'
        );
      }
    }

    G.METER_MODES.forEach((mode) => {
      const s = G.acMeterSeries(src, res, mode);
      const rs = runOne(s);
      if (rs) {
        const m = meterOf(rs.st, s.parts[1]);
        C.checkMeterConnectedHonesty(m, s);
        C.checkSeriesVoltmeterHonest(m, s);
        C.checkSeriesVoltmeterFlagged(m, s);
      }
      const p = G.acMeterParallel(src, res, mode);
      const rp = runOne(p);
      if (rp) {
        const m = meterOf(rp.st, p.parts[1]);
        C.checkMeterConnectedHonesty(m, p);
        if (mode === 'voltage' && m && m.connected && finite(m.value)) {
          if (m.value > src.voltage * 1.6 + 0.1) {
            C.report(
              'AC-PARALLEL-VOLTMETER-EXCEEDS',
              p,
              'AC voltmeter across the source reads ' +
                m.value.toFixed(3) +
                ' V, source is ' +
                src.voltage +
                ' V RMS'
            );
          }
        }
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* 4b. AC measurement stability across phase.                          */
/* ------------------------------------------------------------------ */

/**
 * A real AC ammeter displays the RMS current, which does not change with the
 * instant the display happens to be refreshed. Sweep the same circuit across a
 * full period and require the reading to be stable. A reading that collapses to
 * zero at a zero crossing is showing the instantaneous value, not a measurement.
 */
function sectionAcPhaseStability() {
  [1, 5, 12, 24].forEach((v) => {
    const readings = [];
    [0, 1.25, 2.5, 3.75, 5, 6.25, 7.5, 8.75].forEach((t) => {
      const s = P('ac-source', { voltage: v, frequency: 50 });
      const r = P('resistor', { value: 1000 });
      const m = P('multimeter', { mode: 'current' });
      const wires = [W(s, '1', m, 'PROBE'), W(m, 'COM', r, '1'), W(r, '2', s, '2')];
      const sim = new AC.Sim({ parts: [s, r, m], wires, code: '' });
      sim.time = t;
      const st = sim.states();
      const mm = (st[m.id] || {}).meter;
      readings.push({ t, v: mm && mm.connected ? mm.value : null });
    });
    const vals = readings.map((x) => x.v).filter((x) => x !== null);
    if (vals.length >= 2) {
      const mx = Math.max(...vals);
      const mn = Math.min(...vals);
      /* Expected RMS current. */
      const want = v / Math.SQRT2 / 1000;
      if (mx > 0 && (mx - mn) / mx > 0.15) {
        C.report(
          'AC-AMMETER-PHASE-DEPENDENT',
          {
            name: 'AC ' + v + 'V ammeter over a full period',
            meta: { kind: 'acPhase' },
          },
          'the same AC circuit reports currents from ' +
            (mn * 1e3).toFixed(3) +
            ' to ' +
            (mx * 1e3).toFixed(3) +
            ' mA depending only on when the display refreshed ' +
            '(RMS should be a steady ' +
            (want * 1e3).toFixed(3) +
            ' mA)'
        );
      }
    }
  });
}

/* ------------------------------------------------------------------ */
/* 5. Capacitors.                                                      */
/* ------------------------------------------------------------------ */

function sectionCaps() {
  G.BATTERIES.slice(0, 5).forEach((batt, bi) => {
    G.CAPS.forEach((cap, ci) => {
      if ((bi + ci) % 4 !== 0) return;
      const res = G.RESISTORS[(bi + ci) % G.RESISTORS.length];

      const c = G.capResistorCharge(batt, cap, res);
      const rc = runOne(c);
      if (rc) {
        const m = meterOf(rc.st, c.parts[3]);
        /* In DC steady state a charged capacitor has the full supply across it
         * and no current; the meter is a near-infinite load so it reads it. */
        if (m && m.connected && finite(m.value)) {
          if (m.value > batt.voltage + 1e-2) {
            C.report(
              'CAP-VOLTAGE-EXCEEDS-SUPPLY',
              c,
              'capacitor measures ' + m.value.toFixed(3) + ' V on a ' + batt.voltage + ' V supply'
            );
          }
        }
      }

      runOne(G.capParallelResistor(batt, cap, res));
    });
  });

  /* The specific worry: is a capacitor's stored charge visible at all? */
  const b = P('battery-9v', { voltage: 9, cellType: 'pp3' });
  const cap = P('capacitor', { value: 1000, voltage: 25 });
  const r = P('resistor', { value: 100000 });
  const m = P('multimeter', { mode: 'voltage' });
  const circuit = {
    name: 'cap charge slow tau=100s',
    parts: [b, cap, r, m],
    wires: [
      W(b, '+', r, '1'),
      W(r, '2', cap, '1'),
      W(cap, '2', b, '-'),
      W(m, 'PROBE', cap, '1'),
      W(m, 'COM', cap, '2'),
    ],
    meta: { kind: 'capCharge' },
  };
  const rr = runOne(circuit);
  if (rr) {
    const cs = rr.st[cap.id] || {};
    /* A capacitor that is part of the physics should expose its stored charge
     * (or at least a voltage). If it exposes NOTHING, it is not being modelled
     * as an energy store -- it is being treated as a fixed open circuit. */
    const hasState = Object.keys(cs).some((k) => k !== 'warning' && k !== 'burned');
    if (!hasState) {
      C.report(
        'CAPACITOR-NOT-MODELLED',
        circuit,
        'a capacitor publishes no state beyond {warning,burned}: no voltage, no charge, ' +
          'no time constant. It is treated as a permanent open circuit.'
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* 6. Mixed: everything at once.                                       */
/* ------------------------------------------------------------------ */

function sectionMixed() {
  G.BATTERIES.slice(0, 6).forEach((batt, bi) => {
    G.METER_MODES.forEach((mode) => {
      const res = G.RESISTORS[(bi * 2 + 1) % G.RESISTORS.length];
      const cap = G.CAPS[bi % G.CAPS.length];
      const c = G.mixedAll(batt, res, G.LEDS[bi % G.LEDS.length], cap, mode);
      const rr = runOne(c);
      if (!rr) return;
      const m = meterOf(rr.st, c.parts[4]);
      C.checkMeterConnectedHonesty(m, c);
      C.checkSeriesVoltmeterHonest(m, c);
      C.checkSeriesVoltmeterFlagged(m, c);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Run everything.                                                     */
/* ------------------------------------------------------------------ */

function main() {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];
  const sections = [
    ['battResLed', sectionBattResLed],
    ['batteryStack', sectionBatteryStack],
    ['meterPlacement', sectionMeterPlacement],
    ['ohmmeterDead', sectionOhmmeterDead],
    ['twoMeters', sectionTwoMeters],
    ['ac', sectionAc],
    ['acPhase', sectionAcPhaseStability],
    ['caps', sectionCaps],
    ['mixed', sectionMixed],
  ];
  sections.forEach(([name, fn]) => {
    if (only && only !== name) return;
    const before = C.findings.length;
    fn();
    const added = C.findings.length - before;
    console.log('  ' + name.padEnd(16) + ' +' + added + ' finding(s)');
  });

  console.log('\n' + '='.repeat(70));
  console.log('CIRCUITS SOLVED: ' + circuitCount);
  console.log('FINDINGS: ' + C.findings.length);
  console.log('='.repeat(70));

  const byKind = {};
  C.findings.forEach((f) => {
    byKind[f.kind] = byKind[f.kind] || [];
    byKind[f.kind].push(f);
  });
  Object.keys(byKind)
    .sort()
    .forEach((k) => {
      console.log('\n--- ' + k + ' (' + byKind[k].length + ') ---');
      byKind[k].slice(0, 6).forEach((f) => {
        console.log('  [' + f.circuit + ']');
        console.log('    ' + f.detail);
      });
      if (byKind[k].length > 6) console.log('  ... and ' + (byKind[k].length - 6) + ' more');
    });

  return C.findings;
}

if (require.main === module) main();

module.exports = { main };
