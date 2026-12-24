/* Physics checkers for the new deep audit.
 *
 * Two kinds of finding:
 *
 *  ORACLE checks compare a meter's reported reading against a value computed
 *  independently from the circuit (tools/new-audit/oracle.js). This is the only
 *  kind that can catch a reading that is WRONG but internally consistent.
 *
 *  CONSISTENCY checks compare the simulator against itself -- two meters that
 *  should agree, a display that contradicts its own state, a part that cannot
 *  be lit in a loop that carries no current.
 */
'use strict';

const { finite } = require('./harness.js');
const { referenceVoltages, voltsAcross } = require('./oracle.js');

/* Bands. Readings are rounded for display and the solve is float, so every
 * comparison is forgiving enough that a finding is a real defect and not
 * rounding. */
const TOL = {
  current: 5e-5, // A -- the brightness visibility floor (0.05 mA)
  volts: 0.03, // V
  rel: 0.06, // 6 % relative
  bright: 0.05,
};

const findings = [];
const seen = new Set();
function report(kind, circuit, detail) {
  const key = kind + '|' + circuit.name + '|' + detail;
  if (seen.has(key)) return;
  seen.add(key);
  findings.push({ kind, circuit: circuit.name, detail, meta: circuit.meta || {} });
}

function relErr(got, want) {
  const s = Math.max(Math.abs(got), Math.abs(want), 1e-12);
  return Math.abs(got - want) / s;
}

/* ------------------------------------------------------------------ */
/* ORACLE: voltmeter in parallel with a resistor must read V = I*R.    */
/* ------------------------------------------------------------------ */

/**
 * The meter sits across `resistor`. The true voltage across that resistor is
 * taken from the linear solve; the meter's own reading is compared to it.
 */
function checkParallelVoltmeterOracle(circuit, st, meterPart, resistorPart) {
  const m = (st[meterPart.id] || {}).meter;
  if (!m || !m.connected || m.overload) return;
  if (!finite(m.value)) return;

  const ref = referenceVoltages(require('./harness.js').AC, circuit.parts, circuit.wires);
  if (!ref) return;
  const trueV = voltsAcross(ref, resistorPart.id, '1', '2');
  if (!finite(trueV)) return;

  const want = Math.abs(trueV);
  if (want < TOL.volts && m.value < TOL.volts) return;
  if (relErr(m.value, want) > TOL.rel) {
    report(
      'VOLTMETER-WRONG',
      circuit,
      'meter reads ' +
        m.value.toFixed(3) +
        ' V across R=' +
        resistorPart.props.value +
        ' Ω but the circuit has ' +
        want.toFixed(3) +
        ' V there (off by ' +
        (relErr(m.value, want) * 100).toFixed(1) +
        '%)'
    );
  }
}

/* ------------------------------------------------------------------ */
/* ORACLE: ammeter in series must read the true loop current.          */
/* ------------------------------------------------------------------ */

/**
 * With the meter in series the instrument itself is (nearly) a short, so the
 * loop current is the same as it would be without it. That current is computed
 * from the supply and the total series resistance, independently of the meter.
 */
function checkSeriesAmmeterOracle(circuit, st, meterPart, opts) {
  const m = (st[meterPart.id] || {}).meter;
  if (!m || m.mode !== 'current') return;
  if (!m.connected) return;
  if (!finite(m.value)) return;
  const expect = opts && finite(opts.expectAmps) ? opts.expectAmps : null;
  if (expect == null) return;
  if (expect < TOL.current && m.value < TOL.current) return;
  if (relErr(m.value, expect) > TOL.rel) {
    report(
      'AMMETER-WRONG',
      circuit,
      'meter reads ' +
        (m.value * 1e3).toFixed(3) +
        ' mA but the loop carries ' +
        (expect * 1e3).toFixed(3) +
        ' mA (off by ' +
        (relErr(m.value, expect) * 100).toFixed(1) +
        '%)'
    );
  }
}

/* ------------------------------------------------------------------ */
/* ORACLE: ohmmeter must read the true resistance of what it spans.    */
/* ------------------------------------------------------------------ */

function checkOhmmeterOracle(circuit, st, meterPart, expectOhms, what) {
  const m = (st[meterPart.id] || {}).meter;
  if (!m || m.mode !== 'resistance') return;
  if (!m.connected) return;

  /* A resistance measurement is only meaningful on a DEAD circuit. On a live
   * one the meter's own 1.2 mA test current fights the supply, so the number is
   * garbage -- on a real bench too. The simulator is not wrong to print
   * something then; it is wrong only if it fails to say the circuit is live.
   * So on a powered circuit the only requirement is the warning. */
  if (m.warning && /powered/i.test(m.warning)) return;

  if (m.overload) {
    /* An overload is legitimate only when the true answer really is open. */
    if (finite(expectOhms) && expectOhms < 18e6) {
      report(
        'OHMMETER-FALSE-OVERLOAD',
        circuit,
        'meter reports OL across ' + (what || 'the element') + ' but it is ' + expectOhms + ' Ω'
      );
    }
    return;
  }
  if (!finite(m.value) || !finite(expectOhms)) return;
  if (relErr(m.value, expectOhms) > TOL.rel) {
    report(
      'OHMMETER-WRONG',
      circuit,
      'meter reads ' +
        m.value.toFixed(1) +
        ' Ω across ' +
        (what || 'the element') +
        ' but it is ' +
        expectOhms.toFixed(1) +
        ' Ω (off by ' +
        (relErr(m.value, expectOhms) * 100).toFixed(1) +
        '%) and gives no powered-circuit warning'
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: a live-circuit resistance reading must be flagged.     */
/* ------------------------------------------------------------------ */

function checkLiveOhmmeterWarns(circuit, st, meterPart) {
  const m = (st[meterPart.id] || {}).meter;
  if (!m || m.mode !== 'resistance' || !m.connected) return;
  /* The meter is across an element that is part of a circuit with a supply.
   * If it prints a finite resistance without telling the user the circuit is
   * live, that is a false measurement. */
  const hasSupply = circuit.parts.some((p) => p.type === 'battery-9v' || p.type === 'ac-source');
  if (!hasSupply) return;
  if (m.overload) return;
  if (!finite(m.value)) return;
  if (!m.warning) {
    report(
      'OHMMETER-SILENT-ON-LIVE-CIRCUIT',
      circuit,
      'meter reads ' +
        m.value.toFixed(2) +
        ' Ω on a powered circuit with no warning that ' +
        'the reading is meaningless'
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: elements in one series loop share one current.          */
/* ------------------------------------------------------------------ */

function checkSeriesCurrentUniform(st, parts, circuit) {
  const vals = [];
  parts.forEach((p) => {
    const s = st[p.id] || {};
    if (finite(s.current)) vals.push({ p, i: Math.abs(s.current) });
  });
  if (vals.length < 2) return;
  const max = Math.max(...vals.map((v) => v.i));
  const min = Math.min(...vals.map((v) => v.i));
  if (max - min > TOL.current && max > TOL.current) {
    report(
      'SERIES-CURRENT-MISMATCH',
      circuit,
      'elements in one series loop report different currents: ' +
        vals.map((v) => v.p.type + '=' + (v.i * 1e3).toFixed(3) + ' mA').join(', ')
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: two meters in the same position must agree.            */
/* ------------------------------------------------------------------ */

function checkMetersAgree(ma, mb, circuit) {
  if (!ma || !mb) return;
  if (!ma.connected || !mb.connected) return;
  if (ma.overload || mb.overload) return;
  if (!finite(ma.value) || !finite(mb.value)) return;
  if (relErr(ma.value, mb.value) > TOL.rel) {
    report(
      'METER-DISAGREE',
      circuit,
      'two meters on the same node pair report ' + ma.value + ' vs ' + mb.value
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: a meter across the supply cannot exceed its EMF.       */
/* ------------------------------------------------------------------ */

function checkVoltmeterAcrossSupply(m, batt, circuit) {
  if (!m || !m.connected || m.overload) return;
  if (!finite(m.value)) return;
  const emf = Number(batt.voltage);
  if (m.value > emf + TOL.volts) {
    report(
      'VOLTMETER-EXCEEDS-EMF',
      circuit,
      'voltmeter across a ' + emf + ' V supply reports ' + m.value.toFixed(3) + ' V'
    );
  }
  /* A voltmeter has ~10 MΩ input, so on a low-resistance supply it reads very
   * close to the EMF. A big shortfall means the reading is wrong. */
  if (emf >= 1 && relErr(m.value, emf) > 0.08) {
    report(
      'VOLTMETER-ACROSS-SUPPLY-WRONG',
      circuit,
      'voltmeter across a ' + emf + ' V supply reads ' + m.value.toFixed(3) + ' V'
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: display `---` must not carry a value.                  */
/* ------------------------------------------------------------------ */

function checkSeriesVoltmeterHonest(m, circuit) {
  if (!m || m.mode !== 'voltage') return;
  if (m.display === '---' && m.value != null) {
    report(
      'SERIES-VOLTMETER-CARRIES-VALUE',
      circuit,
      'voltmeter shows "---" but its state still holds value=' + m.value
    );
  }
}

/**
 * A voltmeter wired in SERIES is a misuse the simulator must detect. It must
 * not quietly print a voltage: the 10 MΩ input stops the current, so whatever
 * it shows describes the wrong quantity.
 *
 * The two accepted behaviours are (a) display `---` with the misuse flagged, or
 * (b) an explicit warning naming the series wiring. Anything else -- in
 * particular a confident voltage with no complaint -- is a false reading.
 */
function checkSeriesVoltmeterFlagged(m, circuit) {
  if (!m || m.mode !== 'voltage') return;
  if (!m.connected) return;
  /* Only when the circuit builder told us the meter really IS in series. A meter
   * in parallel may legitimately read 0 V (two points at the same potential),
   * so inferring "series" from a low reading misfired badly. */
  if (!circuit.meta || circuit.meta.placement !== 'series') return;
  const flagged = m.seriesMiswire === true || (typeof m.warning === 'string' && /series/i.test(m.warning));
  if (!flagged) {
    report(
      'SERIES-VOLTMETER-NOT-FLAGGED',
      circuit,
      'voltmeter wired in series reports ' +
        (m.display === '---' ? 'no complaint' : 'a voltage of ' + m.display + ' ' + m.unit) +
        ' without warning that it is in series (a voltmeter must be in parallel)'
    );
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: an open loop carries no current and lights nothing.    */
/* ------------------------------------------------------------------ */

function checkOpenCircuitSilent(st, parts, circuit) {
  parts.forEach((p) => {
    const s = st[p.id] || {};
    if (finite(s.current) && Math.abs(s.current) > TOL.current) {
      report(
        'OPEN-CIRCUIT-CURRENT',
        circuit,
        p.type + ' reports ' + s.current.toExponential(3) + ' A in an open loop'
      );
    }
    if (p.type === 'led' && finite(s.led) && s.led > TOL.bright) {
      report('OPEN-CIRCUIT-LIT', circuit, 'LED is lit (' + s.led.toFixed(3) + ') in an open loop');
    }
  });
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: LED brightness <-> current.                           */
/* ------------------------------------------------------------------ */

function checkLedBrightness(st, led, amps, circuit) {
  if (!finite(amps)) return;
  const s = st[led.id] || {};
  if (!finite(s.led)) return;
  const lit = s.led > TOL.bright;
  const hasCurrent = Math.abs(amps) > TOL.current;
  if (lit && !hasCurrent) {
    report('LED-LIT-NO-CURRENT', circuit, 'LED lit (' + s.led.toFixed(3) + ') with ' + amps + ' A');
  }
  if (!lit && Math.abs(amps) > 0.01) {
    report('LED-DARK-WITH-CURRENT', circuit, 'LED dark with ' + (amps * 1e3).toFixed(2) + ' mA through it');
  }
}

/* ------------------------------------------------------------------ */
/* CONSISTENCY: disconnected meter must not carry a value.            */
/* ------------------------------------------------------------------ */

function checkMeterConnectedHonesty(m, circuit) {
  if (!m) return;
  if (!m.connected && finite(m.value)) {
    report('DISCONNECTED-METER-VALUE', circuit, 'meter reports not connected yet carries value=' + m.value);
  }
}

module.exports = {
  TOL,
  report,
  findings,
  clearFindings() {
    findings.length = 0;
    seen.clear();
  },
  relErr,
  checkSeriesCurrentUniform,
  checkParallelVoltmeterOracle,
  checkSeriesAmmeterOracle,
  checkOhmmeterOracle,
  checkLiveOhmmeterWarns,
  checkMetersAgree,
  checkVoltmeterAcrossSupply,
  checkSeriesVoltmeterHonest,
  checkSeriesVoltmeterFlagged,
  checkOpenCircuitSilent,
  checkLedBrightness,
  checkMeterConnectedHonesty,
};
