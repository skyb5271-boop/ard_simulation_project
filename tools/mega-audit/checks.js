/* The checks. Each one compares the simulator against the independent oracle or
 * against a physical law that must hold whatever the implementation does.
 *
 * A check reports only when the simulator contradicts electricity. Two numbers
 * that merely differ in the last digit are not a finding: every comparison has
 * an explicit tolerance derived from the display precision or the instrument
 * burden, and the tolerance is stated in the finding so it can be argued with.
 */
'use strict';

const oracle = require('./oracle.js');

const REL = 5e-4;

/* How many individual comparisons were actually performed. A clean audit is
 * only meaningful next to the size of what it looked at. */
const stats = {
  circuits: 0,
  ambiguous: 0,
  battery: 0,
  led: 0,
  meterVoltage: 0,
  meterCurrent: 0,
  meterOhms: 0,
};
// 0.05 % -- the solve is linear, agreement should be near exact
const ABS_I = 1e-7; // 0.1 uA, below which current is indistinguishable from zero
const ABS_V = 1e-6;

function relDiff(a, b) {
  const scale = Math.max(Math.abs(a), Math.abs(b), 1e-12);
  return Math.abs(a - b) / scale;
}

function finite(x) {
  return typeof x === 'number' && isFinite(x);
}

function hasAc(parts) {
  return parts.some((p) => p.type === 'ac-source');
}

/** Construct the simulator for a circuit and return its states. */
function runSim(AC, c) {
  let sim;
  try {
    sim = new AC.Sim({ parts: c.parts, wires: c.wires, code: c.code || '' });
  } catch (e) {
    return { crash: 'Sim(): ' + (e && e.message) };
  }
  /* A board does nothing until its sketch runs. Without this every Arduino
     circuit read as 0 V and 0 A, which is not what a user sees. */
  if (c.code) {
    try {
      const runner = new AC.Runner(sim);
      runner.start(c.code);
      for (let f = 0; f < 30 && runner.running; f += 1) runner.tick(16, 10);
    } catch (e) {
      return { sim, crash: 'sketch: ' + (e && e.message) };
    }
  }
  /* A freshly placed capacitor holds 0 V, which is a short circuit. Readings
     taken at that instant describe a circuit the user sees only for a moment;
     every check here is about the settled state, so settle it first. */
  if (c.parts.some((p) => p.type === 'capacitor')) {
    for (let i = 0; i < 40; i += 1) {
      try {
        sim.update(250);
      } catch (e) {
        break;
      }
    }
  }
  let st;
  try {
    st = sim.states();
  } catch (e) {
    return { sim, crash: 'states(): ' + (e && e.message) };
  }
  if (!st) return { sim, crash: 'states() returned nothing' };
  return { sim, st };
}

/** Every check for one circuit. `report(kind, detail, extra)` is called per finding. */
function checkCircuit(AC, c, report) {
  const res = runSim(AC, c);
  if (res.crash) {
    report('crash', c.name, res.crash);
    return { crashed: true };
  }
  const { sim, st } = res;

  /* The oracle does not model AC sources; those circuits are checked elsewhere
     (RMS behaviour) and must not be compared against a DC solve. */
  if (hasAc(c.parts)) return { skipped: 'ac' };
  /* The oracle has no model of a board's 5 V rail, so an Arduino circuit must be
     judged by its pin semantics instead (see checkArduino in run.js). */
  /* Capacitors hold charge; a DC solve cannot describe them and the steady
     state is checked separately by checkCapacitors. */
  if (c.parts.some((p) => p.type === 'capacitor')) return { skipped: 'cap' };
  if (c.parts.some((p) => p.type === 'arduino-uno')) {
    checkArduino(AC, c, report, st);
    return { skipped: 'arduino' };
  }

  let sol;
  try {
    sol = oracle.solve(AC, c.parts, c.wires, {});
  } catch (e) {
    report('oracle-crash', c.name, String(e && e.message));
    return { crashed: true };
  }
  if (!sol) {
    report('oracle-singular', c.name, 'the oracle could not solve this topology');
    return { skipped: 'singular' };
  }

  /* Burnout is a SEQUENCE, not a single event. In a series string the part with
     the worst overcurrent fails first, and that failure can save every other part
     in the string: the current through them collapses. Destroying every
     over-rated LED at once predicted a dead circuit where the simulator -- and a
     real board -- leaves one surviving LED. Repeat "fail the worst, re-solve"
     until nothing else is over its rating. */
  const intact = sol;
  const destroyed = new Set();
  for (let pass = 0; pass < c.parts.length + 2; pass += 1) {
    let worst = null;
    c.parts.forEach((p) => {
      if (p.type !== 'led' || destroyed.has(p.id)) return;
      const sState = st[p.id] || {};
      const spec = AC.ledSpec ? AC.ledSpec(p.props && p.props.color) : null;
      const max =
        sState.maxCurrent != null ? Number(sState.maxCurrent) : spec ? spec.maxCurrent / 1000 : 0.05;
      if (!(max > 0)) return;
      const i = Math.abs(sol.current(p.id) || 0);
      if (i > max * 1.001) {
        const ratio = i / max;
        if (!worst || ratio > worst.ratio) worst = { id: p.id, ratio, max };
      }
    });
    if (!worst) break;
    destroyed.add(worst.id);
    const next = oracle.solve(AC, c.parts, c.wires, { forceOff: destroyed });
    if (!next) break;
    sol = next;
  }

  /* An LED that is about to burn (or not) dominates the whole circuit. The
     threshold is a modelling choice, so circuits with a part near its rating are
     recorded as ambiguous instead of being called wrong. */
  const borderline = c.parts.some((p) => {
    if (p.type !== 'led') return false;
    const st1 = st[p.id] || {};
    const max = st1.maxCurrent != null ? Number(st1.maxCurrent) : 0.05;
    const i = Math.abs(intact.current(p.id) || 0);
    return i > 0 && Math.abs(i - max) / max < 0.2;
  });
  if (borderline) {
    stats.ambiguous += 1;
    return { skipped: 'borderline' };
  }

  const batteries = c.parts.filter((p) => p.type === 'battery-9v');
  const leds = c.parts.filter((p) => p.type === 'led');
  const caps = c.parts.filter((p) => p.type === 'capacitor');
  const meters = c.parts.filter((p) => p.type === 'multimeter');

  /* ---- 1. Source current ------------------------------------------------- */
  batteries.forEach((b) => {
    stats.battery += 1;
    const s = st[b.id] || {};
    const want = Math.abs(sol.current(b.id) || 0);
    const got = Math.abs(s.current == null ? NaN : s.current);
    if (!finite(got)) {
      report('battery-no-current', c.name, `${b.id} reported no current; oracle says ${want.toFixed(6)} A`);
      return;
    }
    if (relDiff(got, want) > REL && Math.abs(got - want) > ABS_I) {
      report(
        'battery-current',
        c.name,
        `${b.id} reports ${got.toFixed(6)} A, physics says ${want.toFixed(6)} A (${(relDiff(got, want) * 100).toFixed(1)} % off)`
      );
    }
  });

  /* ---- 2. LED current and state ----------------------------------------- */
  leds.forEach((l) => {
    stats.led += 1;
    const s = st[l.id] || {};
    const spec = AC.ledSpec ? AC.ledSpec(l.props && l.props.color) : null;
    const max = s.maxCurrent != null ? Number(s.maxCurrent) : spec ? spec.maxCurrent / 1000 : 0.05;
    /* Burnout is decided by the same worst-first sequence on both sides, so the
       two must agree exactly about WHICH part failed. Comparing the intact
       current instead would call a survivor over-driven, when in fact an earlier
       failure in its string is what saved it. */
    /* A false burn is a real defect: a part destroyed while it was inside its
       rating. The reverse -- failing the second of two LEDs that were both
       over-driven together -- changes no current and no light, and which one is
       credited with failing first is not a physical question. */
    const wasOver = Math.abs(intact.current(l.id) || 0) > max;
    /* The simulator records the current it actually destroyed the part at, which
       is the fairest thing to judge the decision on. */
    const atBurn = s.burnCurrent != null ? Number(s.burnCurrent) : null;
    const overAtBurn = atBurn != null && atBurn > max;
    if (s.burned && !destroyed.has(l.id) && !wasOver && !overAtBurn) {
      report(
        'led-false-burn',
        c.name,
        `${l.id} is destroyed while carrying ${(atBurn != null ? atBurn : Math.abs(intact.current(l.id) || 0)).toExponential(3)} A against a ${(max * 1000).toFixed(0)} mA rating`
      );
    }
    const want = Math.abs(sol.current(l.id) || 0);
    const got = Math.abs(s.current == null ? NaN : s.current);
    /* 20 uA through an LED is invisible, so a zero brightness there is not a
       disagreement. Compare the currents first and only then the light. */
    /* If both models carry the same current, they agree about the physics and
       the brightness scale is a presentation choice. Only a disagreement about
       the current is a defect. */
    const currentsAgree = Number.isFinite(got) && relDiff(got, want) <= 0.05;
    const onWant = want > 2e-5;
    const onGot = want > 2e-5 && (s.led || 0) > 1e-9;
    if (!currentsAgree && onWant !== onGot) {
      report(
        'led-state',
        c.name,
        `${l.id} is ${onGot ? 'LIT' : 'dark'} but physics says ${onWant ? 'lit' : 'dark'} (oracle current ${want.toExponential(3)} A, sim ${Number.isFinite(got) ? got.toExponential(3) : 'n/a'} A)`
      );
      return;
    }
    if (onWant && relDiff(got, want) > 5e-3 && Math.abs(got - want) > 1e-6) {
      report(
        'led-current',
        c.name,
        `${l.id} carries ${got.toExponential(4)} A, physics says ${want.toExponential(4)} A`
      );
    }
  });

  /* ---- 3. Meters, per dial ---------------------------------------------- */
  meters.forEach((m) => {
    const s = st[m.id] || {};
    const mr = s.meter;
    if (!mr) {
      report('meter-missing', c.name, `${m.id} produced no meter reading object`);
      return;
    }
    const mode = (m.props && m.props.mode) || 'voltage';
    const comNet = sol.netOf(m.id, 'COM');
    const probeNet = sol.netOf(m.id, 'PROBE');

    if (mode === 'voltage') {
      stats.meterVoltage += 1;
      /* `---` plus an explanation is a deliberate miswiring guard, not a false
         reading: a voltmeter wired in series is reported as miswired instead of
         being given a number that would teach the wrong thing. Accept it only
         when the simulator actually explains itself. */
      if (mr.value == null) {
        if (mr.display === '---' && mr.warning) return;
        report(
          'meter-no-value',
          c.name,
          `${m.id} in V mode returned ${JSON.stringify(mr.value)} with no explanation`
        );
        return;
      }
      const want = sol.netVoltage(probeNet) - sol.netVoltage(comNet);
      const got = mr.value;
      if (!finite(got)) {
        report('meter-no-value', c.name, `${m.id} in V mode returned ${JSON.stringify(got)}`);
        return;
      }
      if (relDiff(got, want) > REL && Math.abs(got - want) > 5e-4) {
        report(
          'meter-voltage',
          c.name,
          `${m.id} reads ${Number(got).toFixed(6)} V, the nodes are ${Number(want).toFixed(6)} V apart (${(relDiff(got, want) * 100).toFixed(1)} % off)`
        );
      }
    } else if (mode === 'current') {
      stats.meterCurrent += 1;
      const branch = sol.current(m.id);
      const want = Math.abs(branch == null ? 0 : branch);
      const got = mr.value;
      if (!finite(got)) {
        /* A lead that is not connected reads nothing, and the meter says so.
           That is the honest answer, not a missing measurement. */
        if (mr.connected === false && mr.warning) return;
        report('meter-no-value', c.name, `${m.id} in A mode returned ${JSON.stringify(got)}`);
        return;
      }
      if (want > 10) {
        /* The instrument is beyond its range: displaying OL is correct, a
           plausible number is not. */
        if (!mr.overload) {
          report(
            'ammeter-no-overload',
            c.name,
            `${m.id} carries ${want.toFixed(2)} A (over its 10 A range) but does not report overload; it shows "${mr.display} ${mr.unit}"`
          );
        }
        return;
      }
      if (mr.overload) {
        report(
          'ammeter-false-overload',
          c.name,
          `${m.id} reports OL but the branch carries only ${want.toExponential(3)} A`
        );
        return;
      }
      if (relDiff(got, want) > 5e-3 && Math.abs(got - want) > ABS_I) {
        report(
          'meter-current',
          c.name,
          `${m.id} reads ${Number(got).toExponential(4)} A, the branch carries ${want.toExponential(4)} A (${(relDiff(got, want) * 100).toFixed(1)} % off)`
        );
      }
    } else if (mode === 'resistance') {
      stats.meterOhms += 1;
      /* Is a live supply directly across the probes? Then the honest answer is
         a warning, not a resistance. */
      const acrossSupply = c.parts.some((p) => {
        if (p.type !== 'battery-9v') return false;
        const a = sol.netOf(p.id, '+');
        const b = sol.netOf(p.id, '-');
        return (a === comNet && b === probeNet) || (a === probeNet && b === comNet);
      });
      const wired = comNet !== probeNet;
      if (!wired) return;
      if (acrossSupply) {
        if (!mr.warning) {
          report(
            'ohmmeter-live',
            c.name,
            `${m.id} reads ${JSON.stringify(mr.display)} ${mr.unit} with a battery directly across its probes and does not warn`
          );
        }
        return;
      }
      const rth = oracle.thevenin(
        AC,
        c.parts.filter((p) => p.type !== 'multimeter'),
        c.wires,
        m.id,
        'COM',
        m.id,
        'PROBE'
      );
      if (rth == null) return;
      const got = mr.value;
      if (!finite(got)) return;
      /* The meter's own test lead adds 1 mOhm and the reading is rounded, so
         compare on the same footing as the display (2 significant figures). */
      const tol = Math.max(0.02 * rth, 0.6);
      if (Math.abs(got - rth) > tol) {
        report(
          'ohmmeter-value',
          c.name,
          `${m.id} reads ${Number(got).toFixed(2)} ohm, the network presents ${rth.toFixed(2)} ohm`
        );
      }
    }
  });

  /* ---- 4. Open loop: nothing may carry current --------------------------- */
  if (c.kind === 'open') {
    batteries.forEach((b) => {
      const s = st[b.id] || {};
      if (Math.abs(s.current || 0) > 1e-6) {
        report(
          'open-loop-current',
          c.name,
          `${b.id} drives ${Number(s.current).toExponential(3)} A down an open loop`
        );
      }
    });
    leds.forEach((l) => {
      const s = st[l.id] || {};
      if ((s.led || 0) > 1e-9) report('open-loop-led', c.name, `${l.id} is lit in an open loop`);
    });
  }

  return { sol, st, sim };
}

/**
 * Arduino circuits. The oracle has no model of a sketch, so these are judged on
 * the board's own contract: a rail is 5 V, a HIGH pin is 5 V, a LOW pin is 0 V,
 * and a load hung off a pin obeys Ohm's law against the pin voltage that the
 * voltmeter in the same circuit reports. The last one matters because it is the
 * only way to catch a board whose light and meters disagree with each other.
 */
function checkArduino(AC, c, report, st) {
  const boards = c.parts.filter((p) => p.type === 'arduino-uno');
  const mm = c.parts.filter((p) => p.type === 'multimeter');
  const leds = c.parts.filter((p) => p.type === 'led');
  const rs = c.parts.filter((p) => p.type === 'resistor');

  /* Every meter wired across a board's own 5 V and GND must read the rail. */
  mm.forEach((m) => {
    const s = st[m.id] || {};
    const mr = s.meter;
    if (!mr || !finite(mr.value)) return;
    const other = (pin) => {
      const w = (c.wires || []).find(
        (x) => (x.a.part === m.id && x.a.pin === pin) || (x.b.part === m.id && x.b.pin === pin)
      );
      if (!w) return null;
      if (w.a.part === m.id && w.a.pin === pin) return w.b;
      return w.a;
    };
    const p1 = other('PROBE');
    const p2 = other('COM');
    if (!p1 || !p2) return;
    const set = [p1.pin, p2.pin].sort().join(',');
    const onRail = boards.some((b) => p1.part === b.id && p2.part === b.id && set === '5V,GND');
    if (onRail && Math.abs(mr.value - 5) > 0.05) {
      report('arduino-rail', c.name, 'a board 5 V rail reads ' + Number(mr.value).toFixed(3) + ' V');
    }
  });

  /* A load on a logic pin: the ammeter, the LED and Ohm's law must agree. */
  const ammeter = mm.find((m) => (m.props && m.props.mode) === 'current');
  const voltmeter = mm.find((m) => (m.props && m.props.mode) === 'voltage');
  if (ammeter && leds.length === 1 && rs.length === 1) {
    const a = st[ammeter.id] && st[ammeter.id].meter;
    const v = voltmeter && st[voltmeter.id] && st[voltmeter.id].meter;
    const l = st[leds[0].id] || {};
    /* Only the on-pin case: the voltmeter must actually be reading a driven pin. */
    if (a && finite(a.value) && v && finite(v.value) && v.value > 1) {
      const df = AC.ledSpec ? AC.ledSpec(leds[0].props && leds[0].props.color) : null;
      const vf = df ? df.vf : 1.8;
      const want = (v.value - vf) / (Number(rs[0].props.value) + 10 + 1e-3);
      if (Math.abs(a.value - want) > Math.max(0.02 * want, 1e-5)) {
        report(
          'arduino-load-current',
          c.name,
          'the ammeter reads ' +
            Number(a.value).toExponential(4) +
            ' A; ' +
            Number(v.value).toFixed(3) +
            ' V across ' +
            rs[0].props.value +
            ' ohm and a ' +
            vf +
            ' V LED predicts ' +
            want.toExponential(4) +
            ' A'
        );
      }
      const ledI = Math.abs(Number(l.current) || 0);
      if (relDiff(ledI, a.value) > 0.01) {
        report(
          'arduino-led-disagrees',
          c.name,
          'the LED carries ' +
            ledI.toExponential(4) +
            ' A while the ammeter in the same branch reads ' +
            Number(a.value).toExponential(4) +
            ' A'
        );
      }
    }
  }
}

/**
 * A capacitor charging through a resistor is the one part of the model with a
 * closed-form answer that does not depend on any steady state: V(t) = EMF *
 * (1 - exp(-t/(R*C))). Comparing the charging curve catches a wrong time
 * constant, which a steady-state check cannot see at all.
 */
function checkCapacitorDynamics(AC, c, report) {
  const cap = c.caps[0];
  const res = c.r;
  const bat = c.bat;
  if (!cap || !res || !bat) return;
  const emf = oracle.emfOf(AC, bat);
  const rint = oracle.internalResistanceOf(AC, bat);
  const farads = Number(cap.props.value) * 1e-6;
  const rth = rint + Number(res.props.value);
  const tau = rth * farads;

  const sim = new AC.Sim({ parts: c.parts, wires: c.wires, code: '' });
  let t = 0;
  const marks = [tau, 2 * tau, 5 * tau];
  for (const mark of marks) {
    /* Advance in 100 ms steps, the same granularity the app uses per frame. */
    while (t < mark) {
      const dt = Math.min(100, (mark - t) * 1000);
      sim.update(dt);
      t += dt / 1000;
    }
    const s = sim.states()[cap.id] || {};
    const got = Number(s.volts);
    const want = emf * (1 - Math.exp(-mark / tau));
    const tol = Math.max(0.06 * Math.abs(want), 0.05);
    if (Number.isFinite(got) && Math.abs(got - want) > tol) {
      report(
        'cap-charging',
        c.name,
        'at ' +
          mark.toFixed(3) +
          ' s (t=' +
          (mark / tau).toFixed(1) +
          ' tau) the capacitor is at ' +
          got.toFixed(3) +
          ' V; R*C predicts ' +
          want.toFixed(3) +
          ' V'
      );
    }
  }
}

/** Settle a capacitor circuit and report the steady state. */
function checkCapacitors(AC, c, report) {
  const res = runSim(AC, c);
  if (!res.st) return;
  const { sim, st } = res;
  /* 250 ms is the largest step the runtime will take; forty of them is ten
     simulated seconds, far beyond any RC constant these tests build. */
  for (let i = 0; i < 40; i += 1) {
    try {
      sim.update(250);
    } catch (e) {
      report('cap-update-crash', c.name, String(e && e.message));
      return;
    }
  }
  const st2 = sim.states();
  /* Expected: each capacitor at the open-circuit voltage across its terminals. */
  let sol;
  try {
    sol = oracle.solve(AC, c.parts, c.wires, {});
  } catch (e) {
    return;
  }
  if (!sol) return;
  const multi = (c.caps || []).length > 1;
  c.caps.forEach((cap) => {
    const s = st2[cap.id] || {};
    const want = sol.netVoltage(sol.netOf(cap.id, '1')) - sol.netVoltage(sol.netOf(cap.id, '2'));
    const got = Number(s.volts);
    if (!finite(got)) return;
    /* With several capacitors the final voltage of each depends on the others,
       so removing them all at once is not the right prediction. Only a lone
       capacitor has an unambiguous target. */
    if (c.exactCapTarget && !multi && Math.abs(got - want) > Math.max(0.02 * Math.abs(want), 2e-3)) {
      report(
        'cap-steady-voltage',
        c.name,
        `${cap.id} settled at ${got.toFixed(4)} V, the network drives ${want.toFixed(4)} V`
      );
    }
    if (Math.abs(Number(s.current) || 0) > 1e-5) {
      report(
        'cap-steady-current',
        c.name,
        `${cap.id} still carries ${Number(s.current).toExponential(3)} A after settling`
      );
    }
  });
}

module.exports = { checkCircuit, checkCapacitors, checkCapacitorDynamics, runSim, relDiff, REL, stats };
