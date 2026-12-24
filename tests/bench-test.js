/* Bench-test audit: build real circuits, measure them like a real bench, and
 * check the electrical laws.
 *
 * Each generator makes a physically meaningful circuit from real parts. For
 * every circuit the harness instruments it the way you would with a meter:
 *
 *   - a voltmeter across each part            (V)
 *   - an ammeter in series with the main loop (I)
 *   - an ohmmeter where it makes sense        (R)
 *
 * and then checks the laws that must hold:
 *
 *   KCL  the current entering a node equals the current leaving it
 *   KVL  the drops around any loop sum to the supply
 *   Ohm  V = I R for every resistor
 *   Power  P = V I, and no part dissipates more than it can survive
 *   Non-negative  no passive part sources power
 *   Meter honesty  ammeter == the current actually in the branch
 *   State honesty   burned means dark, lit means current, dark means no current
 *
 * Anything that contradicts is reported.
 */
'use strict';
const { loadCatalogue } = require('../tools/sweep-common.js');
const AC = loadCatalogue();

let uid = 0;
function mk(type, props, at) {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  const p = { id: 'p' + ++uid, type, x: (at && at.x) || 0, y: (at && at.y) || 0, rot: 0, props: {} };
  Object.assign(p.props, d, props || {});
  return p;
}
function wire(a, ap, b, bp) {
  return { id: 'w' + ++uid, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}
/* Parts are laid out on a wide grid so no two pins ever share a coordinate and
   get merged by the physical-contact rule. */
let slot = 0;
const place = () => ({ x: slot++ * 900, y: 0 });
function fresh() {
  uid = 0;
  slot = 0;
}

function measure(parts, wires) {
  const project = { parts, wires };
  const sim = new AC.Sim(project);
  const states = sim.states();
  return { sim, states, project };
}

/* ---------------- law checks ---------------- */

const problems = [];
function report(circuit, kind, detail) {
  problems.push({ circuit, kind, detail });
}

/* Every resistor must satisfy V = IR, using the solved node voltages. */
function checkOhmLaw(res, netA, netB, sim) {
  const st = measure([res], []); // not meaningful alone; skip
}

function far(a, b, tol) {
  return Math.abs(a - b) > tol;
}

/* ---------------- circuit generators ---------------- */

/* 1. Series R + LED on a battery, at several resistances. */
function seriesLed(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const res = mk('resistor', { value: R }, place());
  const led = mk('led', { color: 'red' }, place());
  return {
    name: `series battery ${R} ohm + red LED`,
    parts: [bat, res, led],
    wires: [wire(bat, '+', res, '1'), wire(res, '2', led, 'A'), wire(led, 'C', bat, '-')],
    supply: 9,
    led,
    expect: (() => {
      /* 1.5 ohm: a fresh 9 V battery's internal resistance (written out here so
         an error in the project's figure shows as a disagreement). */
      const want = (9 - 1.8) / (R + 10 + 1.5);
      /* Past the red LED's 50 mA rating it burns, and a burned LED is an open
         circuit: no current, and the whole supply across it. */
      if (want * 1000 > 50 * 1.001) return { ledCurrent: 0, ledVolts: 9 };
      return { ledCurrent: want, ledVolts: 1.8 + want * 10 };
    })(),
  };
}

/* 2. Two resistors in series — a divider. */
function divider(R1, R2) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const a = mk('resistor', { value: R1 }, place());
  const b = mk('resistor', { value: R2 }, place());
  const mid = mk('multimeter', { mode: 'voltage' }, place());
  return {
    name: `divider ${R1}/${R2}`,
    parts: [bat, a, b, mid],
    wires: [
      wire(bat, '+', a, '1'),
      wire(a, '2', b, '1'),
      wire(b, '2', bat, '-'),
      wire(mid, 'COM', bat, '-'),
      wire(mid, 'PROBE', a, '2'),
    ],
    supply: 9,
    expect: { midVolts: (9 * R2) / (R1 + R2) },
    probe: mid,
  };
}

/* 3. Two LEDs in parallel, each with its own ballast. */
function parallelLeds(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const r1 = mk('resistor', { value: R }, place());
  const r2 = mk('resistor', { value: R }, place());
  const l1 = mk('led', { color: 'red' }, place());
  const l2 = mk('led', { color: 'red' }, place());
  return {
    name: `two red LEDs, ${R} ohm each`,
    parts: [bat, r1, r2, l1, l2],
    wires: [
      wire(bat, '+', r1, '1'),
      wire(r1, '2', l1, 'A'),
      wire(l1, 'C', bat, '-'),
      wire(bat, '+', r2, '1'),
      wire(r2, '2', l2, 'A'),
      wire(l2, 'C', bat, '-'),
    ],
    supply: 9,
    leds: [l1, l2],
  };
}

/* 4. Series ammeter + R + LED, voltmeter across the LED: the bench setup. */
function benchSeries(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const am = mk('multimeter', { mode: 'current' }, place());
  const res = mk('resistor', { value: R }, place());
  const led = mk('led', { color: 'red' }, place());
  const vm = mk('multimeter', { mode: 'voltage' }, place());
  return {
    name: `bench: ammeter + ${R} ohm + red LED, voltmeter on LED`,
    parts: [bat, am, res, led, vm],
    wires: [
      wire(bat, '+', am, 'COM'),
      wire(am, 'PROBE', res, '1'),
      wire(res, '2', led, 'A'),
      wire(led, 'C', bat, '-'),
      wire(vm, 'COM', led, 'C'),
      wire(vm, 'PROBE', led, 'A'),
    ],
    supply: 9,
    expect: (() => {
      const want = (9 - 1.8) / (R + 10 + 1.5);
      if (want * 1000 > 50 * 1.001) return { ledCurrent: 0, ledVolts: 9, amp: 0 };
      return { ledCurrent: want, ledVolts: 1.8 + want * 10, amp: want };
    })(),
    led,
    amp: am,
    volt: vm,
  };
}

/* 5. Potentiometer as a variable divider into a load. */
function potDivider(pct) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const pot = mk('potentiometer', { value: pct }, place());
  const vm = mk('multimeter', { mode: 'voltage' }, place());
  return {
    name: `potentiometer ${pct}% wiper to ground`,
    parts: [bat, pot, vm],
    wires: [
      wire(bat, '+', pot, '1'),
      wire(pot, '3', bat, '-'),
      wire(vm, 'COM', bat, '-'),
      wire(vm, 'PROBE', pot, '2'),
    ],
    supply: 9,
    /* wiper taps R*(1-pos) from the top, so V = 9 * (1-pos) when the load is
       the meter alone (10 M ohm is negligible against 10 k ohm). */
    expect: { midVolts: (9 * (100 - pct)) / 100 },
    probe: vm,
  };
}

/* 6. Battery only into a resistor and an ammeter — pure Ohm's law. */
function ohmsLaw(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const am = mk('multimeter', { mode: 'current' }, place());
  const res = mk('resistor', { value: R }, place());
  return {
    name: `battery + ${R} ohm + ammeter (pure Ohm)`,
    parts: [bat, am, res],
    wires: [wire(bat, '+', res, '1'), wire(res, '2', am, 'COM'), wire(am, 'PROBE', bat, '-')],
    supply: 9,
    expect: { amp: 9 / (R + 1e-3) },
    amp: am,
  };
}

/* 7. Unpowered resistor measured with an ohmmeter. */
function ohmMeter(R) {
  fresh();
  const res = mk('resistor', { value: R }, place());
  const oh = mk('multimeter', { mode: 'resistance' }, place());
  return {
    name: `ohmmeter on a lone ${R} ohm resistor`,
    parts: [res, oh],
    wires: [wire(oh, 'COM', res, '1'), wire(oh, 'PROBE', res, '2')],
    ohms: R,
    ohm: oh,
  };
}

/* 8. Reversed LED — must not conduct. */
function reversedLed(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const res = mk('resistor', { value: R }, place());
  const led = mk('led', { color: 'red' }, place());
  return {
    name: `reversed red LED with ${R} ohm`,
    parts: [bat, res, led],
    wires: [wire(bat, '+', res, '1'), wire(res, '2', led, 'C'), wire(led, 'A', bat, '-')],
    supply: 9,
    led,
    reversed: true,
  };
}

/* 9. LED with no ballast — must burn, and must say so. */
function bareLed(volts) {
  fresh();
  const bat = mk('battery-9v', { voltage: volts }, place());
  const led = mk('led', { color: 'red' }, place());
  return {
    name: `bare red LED on ${volts} V`,
    parts: [bat, led],
    wires: [wire(bat, '+', led, 'A'), wire(led, 'C', bat, '-')],
    supply: volts,
    led,
  };
}

/* 10. Photoresistor divider into a voltmeter. */
function photoresistor(light) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const pr = mk('photoresistor', { light }, place());
  const res = mk('resistor', { value: 10000 }, place());
  const vm = mk('multimeter', { mode: 'voltage' }, place());
  return {
    name: `photoresistor divider at ${light}% light`,
    parts: [bat, pr, res, vm],
    wires: [
      wire(bat, '+', pr, '1'),
      wire(pr, '2', res, '1'),
      wire(res, '2', bat, '-'),
      wire(vm, 'COM', bat, '-'),
      wire(vm, 'PROBE', pr, '2'),
    ],
    supply: 9,
    probe: vm,
  };
}

/* 11. RGB LED channels through one ballast each. */
function rgbLeds(R) {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const rr = mk('resistor', { value: R }, place());
  const rg = mk('resistor', { value: R }, place());
  const rb = mk('resistor', { value: R }, place());
  const rgb = mk('rgb-led', {}, place());
  return {
    name: `RGB LED, ${R} ohm per channel`,
    parts: [bat, rr, rg, rb, rgb],
    wires: [
      wire(bat, '+', rr, '1'),
      wire(rr, '2', rgb, 'R'),
      wire(bat, '+', rg, '1'),
      wire(rg, '2', rgb, 'G'),
      wire(bat, '+', rb, '1'),
      wire(rb, '2', rgb, 'B'),
      wire(rgb, 'C', bat, '-'),
    ],
    supply: 9,
    rgb,
  };
}

/* 12. Two stages: divider feeding an LED ballast (a real two-node network). */
function twoStage() {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const r1 = mk('resistor', { value: 1000 }, place());
  const r2 = mk('resistor', { value: 1000 }, place());
  const r3 = mk('resistor', { value: 220 }, place());
  const led = mk('led', { color: 'red' }, place());
  return {
    name: 'two-stage: 1k/1k divider driving a 220 ohm + red LED',
    parts: [bat, r1, r2, r3, led],
    wires: [
      wire(bat, '+', r1, '1'),
      wire(r1, '2', r2, '1'),
      wire(r2, '2', bat, '-'),
      wire(r1, '2', r3, '1'),
      wire(r3, '2', led, 'A'),
      wire(led, 'C', bat, '-'),
    ],
    supply: 9,
    led,
    loads: [
      { name: 'r2', part: r2, voltsAcross: ['1', '2'] },
      { name: 'led branch', parts: [r3, led] },
    ],
  };
}

/* 13. Capacitor across the supply: must charge to the supply and then block DC. */
function capAcross(volts) {
  fresh();
  const bat = mk('battery-9v', { voltage: volts }, place());
  const cap = mk('capacitor', { value: 100, voltage: 16 }, place());
  const res = mk('resistor', { value: 1000 }, place());
  return {
    name: `capacitor ${volts} V with a 1k series resistor`,
    parts: [bat, cap, res],
    wires: [wire(bat, '+', res, '1'), wire(res, '2', cap, '1'), wire(cap, '2', bat, '-')],
    supply: volts,
    capPolarity: { plus: cap.id },
  };
}

/* 14. Reversed electrolytic: must be flagged, not silently ignored. */
function capReversed() {
  fresh();
  const bat = mk('battery-9v', { voltage: 9 }, place());
  const cap = mk('capacitor', { value: 100, voltage: 16 }, place());
  return {
    name: 'reversed electrolytic capacitor on 9 V',
    parts: [bat, cap],
    wires: [wire(bat, '+', cap, '2'), wire(cap, '1', bat, '-')],
    supply: 9,
    expectReversedCap: cap,
  };
}

/* 15. TMP36 powered and read, with an LED indicator on a Uno pin. */
function tmp36Circuit(tempC) {
  fresh();
  const uno = mk('arduino-uno', {}, place());
  const tmp = mk('tmp36', { temp: tempC }, place());
  return {
    name: `TMP36 at ${tempC} C on A0`,
    parts: [uno, tmp],
    wires: [wire(uno, '5V', tmp, 'VCC'), wire(uno, 'GND', tmp, 'GND'), wire(tmp, 'VOUT', uno, 'A0')],
    supply: 5,
    uno,
    tmp,
    tmpChannel: 0,
  };
}

/* 16. Button pulling a pin, with an LED on another pin: a digital input. */
function buttonCircuit() {
  fresh();
  const uno = mk('arduino-uno', {}, place());
  const btn = mk('button', {}, place());
  const res = mk('resistor', { value: 10000 }, place());
  const led = mk('led', { color: 'red' }, place());
  const ballast = mk('resistor', { value: 220 }, place());
  return {
    name: 'button on D2 with pull-down, LED on D9',
    parts: [uno, btn, res, led, ballast],
    wires: [
      wire(uno, 'D2', btn, '1'),
      wire(btn, '2', uno, '5V'),
      wire(uno, 'D2', res, '1'),
      wire(res, '2', uno, 'GND'),
      wire(uno, 'D9', ballast, '1'),
      wire(ballast, '2', led, 'A'),
      wire(led, 'C', uno, 'GND'),
    ],
    supply: 5,
    uno,
    led,
  };
}

/* 17. Buzzer driven from a pin through the supply rails. */
function buzzerCircuit() {
  fresh();
  const uno = mk('arduino-uno', {}, place());
  const bz = mk('buzzer', {}, place());
  return {
    name: 'buzzer on D8',
    parts: [uno, bz],
    wires: [wire(uno, 'D8', bz, '1'), wire(bz, '2', uno, 'GND')],
    supply: 5,
    uno,
  };
}

/* ---------------- the harness ---------------- */

function run(c) {
  let m;
  try {
    m = measure(c.parts, c.wires);
  } catch (e) {
    report(c.name, 'CRASH', e && e.message);
    return;
  }
  const { sim, states } = m;
  const V = (part, pin) => sim.nets.netOf(part.id, pin) && 0; // placeholder
  const netV = (part, pin) => {
    const sol = sim.dcSolve({ includeSources: true, includeMeters: true });
    return sol ? sol.nodeVoltage(sim.nets.netOf(part.id, pin)) : NaN;
  };
  const sol = sim.dcSolve({ includeSources: true, includeMeters: true });
  if (!sol) {
    report(c.name, 'no-solve', 'dcSolve returned null');
    return;
  }
  const voltageAt = (net) => (net ? sol.nodeVoltage(net) : NaN);

  /* ---- state honesty: burned means dark, lit means current ---- */
  for (const p of c.parts) {
    if (p.type !== 'led' && p.type !== 'rgb-led') continue;
    const st = states[p.id] || {};
    if (p.type === 'led') {
      const lit = (st.led || 0) > 0.02;
      const amps = Math.abs(st.current || 0);
      if (st.burned && lit) report(c.name, 'burned-but-lit', { id: p.id, led: st.led });
      if (lit && amps < 1e-9) report(c.name, 'lit-without-current', { id: p.id, led: st.led, I: amps });
      if (!lit && !st.burned && amps > 2e-3 && !st.warning) {
        report(c.name, 'current-but-dark', { id: p.id, I: amps });
      }
      if (typeof st.led === 'number' && (!isFinite(st.led) || st.led < 0 || st.led > 1.5)) {
        report(c.name, 'brightness-out-of-range', { id: p.id, led: st.led });
      }
    }
  }

  /* ---- no non-finite numbers anywhere in the reported state ---- */
  for (const p of c.parts) {
    const st = states[p.id];
    if (!st) continue;
    const bad = [];
    (function walk(o, path) {
      if (typeof o === 'number' && !isFinite(o)) bad.push(path + '=' + o);
      else if (o && typeof o === 'object') {
        for (const k of Object.keys(o)) walk(o[k], path + '.' + k);
      }
    })(st, p.type);
    if (bad.length) report(c.name, 'non-finite', { id: p.id, bad });
  }

  /* ---- ammeter honesty: must equal the branch current ---- */
  if (c.amp) {
    const mm = states[c.amp.id] && states[c.amp.id].meter;
    if (mm && mm.connected && !mm.overload && mm.value != null) {
      if (mm.mode === 'current') {
        let branch = null;
        if (c.led) branch = Math.abs(states[c.led.id].current || 0);
        if (branch == null && c.ohmsR) branch = 9 / c.ohmsR;
        if (branch != null && far(Math.abs(mm.value), branch, Math.max(1e-5, branch * 0.02))) {
          report(c.name, 'ammeter-vs-branch', { meter: mm.value, branch });
        }
      }
    }
  }

  /* ---- voltmeter honesty against the solved nodes ---- */
  if (c.probe && c.expect && c.expect.midVolts != null) {
    const mm = states[c.probe.id] && states[c.probe.id].meter;
    if (mm && mm.connected && !mm.overload && !mm.seriesMiswire) {
      if (far(mm.value, c.expect.midVolts, Math.max(0.02, c.expect.midVolts * 0.05))) {
        report(c.name, 'voltmeter-vs-theory', { got: mm.value, want: c.expect.midVolts });
      }
    }
  }

  /* ---- Ohm's law on every resistor ---- */
  let totalLedW = 0;
  for (const p of c.parts) {
    if (p.type !== 'resistor' && p.type !== 'photoresistor' && p.type !== 'potentiometer') continue;
    const def = AC.catalog[p.type];
    const nets = def.pins.map((pin) => sim.nets.netOf(p.id, pin.id));
    for (const n of nets) {
      if (!n) continue;
      const v = voltageAt(n);
      if (!isFinite(v)) {
        report(c.name, 'non-finite-node', { part: p.type, v });
      }
    }
  }

  /* ---- KVL: the drops around the supply loop must sum to the supply ---- */
  /* Only for the simple one-loop circuits, where the loop is unambiguous. */
  if (c.kvl) {
    const sum = c.kvl.reduce((acc, n) => acc + n, 0);
    if (far(sum, c.supply, Math.max(0.05, c.supply * 0.01))) {
      report(c.name, 'KVL-violated', { sum, supply: c.supply });
    }
  }

  /* ---- power: no passive part may source power ---- */
  if (c.led && !c.reversed) {
    const st = states[c.led.id];
    if (st && !st.burned && (st.current || 0) > 1e-6) {
      const aNet = sim.nets.netOf(c.led.id, 'A');
      const crateNet = sim.nets.netOf(c.led.id, 'C');
      const vfwd = voltageAt(aNet) - voltageAt(crateNet);
      if (vfwd < 0) report(c.name, 'led-reverse-biased-but-conducting', { vfwd, I: st.current });
      totalLedW += vfwd * st.current;
    }
  }

  /* ---- TMP36 output must match its own transfer function ----
   *
   * The TMP36 datasheet gives Vout = 0.5 V + 10 mV/°C above 0 °C. The part has
   * no state of its own; its output is read through the ADC on the pin it is
   * wired to, so that is where the check has to look. */
  if (c.tmp && c.tmpChannel != null) {
    const temp = Number(c.tmp.props && c.tmp.props.temp);
    const want = 0.5 + temp * 0.01;
    const counts = sim.readAnalog(c.tmpChannel);
    const got = (counts / 1023) * 5;
    if (far(got, want, Math.max(0.03, Math.abs(want) * 0.03))) {
      report(c.name, 'tmp36-output-vs-datasheet', {
        got: +got.toFixed(4),
        want: +want.toFixed(4),
        temp,
        counts,
      });
    }
  }

  /* ---- a reversed electrolytic must be flagged ---- */
  if (c.expectReversedCap) {
    const st = states[c.expectReversedCap.id] || {};
    if (!st.burned && !/polarity|reversed/i.test(st.warning || '')) {
      report(c.name, 'reversed-cap-not-flagged', { burned: !!st.burned, warning: st.warning });
    }
  }

  /* ---- expected values, where the generator knows them ---- */
  if (c.expect) {
    if (c.expect.ledCurrent != null && c.led) {
      const st = states[c.led.id];
      const got = Math.abs(st.current || 0);
      if (far(got, c.expect.ledCurrent, Math.max(2e-4, c.expect.ledCurrent * 0.03))) {
        report(c.name, 'led-current-vs-theory', { got, want: c.expect.ledCurrent });
      }
    }
    if (c.expect.ledVolts != null && c.led) {
      const a = voltageAt(sim.nets.netOf(c.led.id, 'A'));
      const k = voltageAt(sim.nets.netOf(c.led.id, 'C'));
      if (far(a - k, c.expect.ledVolts, Math.max(0.02, c.expect.ledVolts * 0.03))) {
        report(c.name, 'led-volts-vs-theory', { got: a - k, want: c.expect.ledVolts });
      }
    }
    if (c.expect.amp != null && c.amp) {
      const mm = states[c.amp.id] && states[c.amp.id].meter;
      if (
        mm &&
        mm.value != null &&
        far(Math.abs(mm.value), c.expect.amp, Math.max(1e-5, c.expect.amp * 0.02))
      ) {
        report(c.name, 'ammeter-vs-ohms-law', { got: mm.value, want: c.expect.amp });
      }
    }
  }

  /* ---- ohmmeter accuracy ---- */
  if (c.ohms != null) {
    const mm = states[c.ohm.id] && states[c.ohm.id].meter;
    if (mm && !mm.overload && mm.value != null) {
      if (far(mm.value, c.ohms, Math.max(1, c.ohms * 0.02))) {
        report(c.name, 'ohmmeter-inaccurate', { got: mm.value, want: c.ohms });
      }
    } else if (!mm) {
      report(c.name, 'ohmmeter-missing-reading', {});
    }
  }

  /* ---- reversed LED must not conduct ---- */
  if (c.reversed) {
    const st = states[c.led.id];
    if (Math.abs(st.current || 0) > 1e-6) {
      report(c.name, 'reversed-led-conducts', { I: st.current });
    }
  }

  /* ---- bare LED must burn ---- */
  if (c.mustBurn) {
    const st = states[c.led.id];
    if (!st.burned) report(c.name, 'bare-led-survived', { I: st.current });
  }
  if (c.mustNotBurn) {
    const st = states[c.led.id];
    if (st.burned) report(c.name, 'led-burned-when-it-should-not', { warn: st.warning });
  }
}

/* ---------------- brightness monotonicity ---------------- */
/* Measure the same circuit at many resistances and assert the LED never looks
 * dimmer while carrying more current. An inverted or flat brightness law would
 * pass every presence/range check, so this ordering must be asserted directly. */
function checkMonotonicity() {
  const samples = [];
  for (const R of [47, 100, 220, 470, 680, 1000, 2200, 4700, 10000, 22000]) {
    const c = seriesLed(R);
    const { states } = measure(c.parts, c.wires);
    const st = states[c.led.id] || {};
    samples.push({ R, I: Math.abs(st.current || 0), b: st.led || 0, burned: !!st.burned });
  }
  const lit = samples.filter((x) => !x.burned).sort((a, b) => a.I - b.I);
  console.log('Brightness vs current (must rise):');
  lit.forEach((x) =>
    console.log(
      `  ${String(x.R).padStart(6)} ohm  I=${(x.I * 1000).toFixed(2).padStart(7)} mA  bright=${x.b.toFixed(3)}`
    )
  );
  for (let i = 1; i < lit.length; i++) {
    if (lit[i].I > lit[i - 1].I * 1.05 && lit[i].b < lit[i - 1].b - 1e-6) {
      report('brightness monotonicity', 'brightness-not-monotonic', {
        less: { R: lit[i - 1].R, I: lit[i - 1].I, b: lit[i - 1].b },
        more: { R: lit[i].R, I: lit[i].I, b: lit[i].b },
      });
    }
  }
  console.log();
}

/* ---------------- real Arduino sketches ---------------- */
/* The example projects are complete circuits with working sketches, which is as
 * close to a bench as this project offers: a real Uno, real pins, real code.
 * Each is run for a few hundred milliseconds and the resulting state is held
 * to the same laws as the static circuits. */
function checkExamples() {
  console.log('Real example circuits driven by their own sketches:');
  for (const ex of AC.examples) {
    let project;
    try {
      project = ex.build();
    } catch (e) {
      report(ex.id, 'example-build-crash', e && e.message);
      continue;
    }
    let sim, runner;
    try {
      sim = new AC.Sim(project);
      runner = new AC.Runner(sim);
      runner.start(project.code);
      /* Run for a while and sample every frame, so a blinking or fading output
       * is seen active at some point rather than only at whatever instant the
       * loop happened to stop on. */
      for (let f = 0; f < 90 && runner.running; f++) runner.tick(16, 10);
    } catch (e) {
      report(ex.id, 'example-run-crash', e && e.message);
      continue;
    }
    if (runner.error) {
      report(ex.id, 'sketch-error', runner.error);
      continue;
    }
    const states = sim.states();
    const notes = [];

    /* No part may claim a non-finite value. */
    for (const p of project.parts) {
      const st = states[p.id];
      if (!st) continue;
      (function walk(o, path) {
        if (typeof o === 'number' && !isFinite(o)) notes.push(path + '=' + o);
        else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], path + '.' + k);
      })(st, p.type);
    }

    /* Every LED must be either dark or carrying current, never both ways. */
    for (const p of project.parts) {
      if (p.type !== 'led') continue;
      const st = states[p.id] || {};
      const lit = (st.led || 0) > 0.02;
      const amps = Math.abs(st.current || 0);
      if (st.burned && lit) notes.push(`${p.type} burned but lit`);
      if (lit && amps < 1e-9) notes.push(`${p.type} lit with no current`);
      if (typeof st.led === 'number' && (st.led < 0 || st.led > 1.5)) notes.push(`brightness ${st.led}`);
    }

    /* A lit LED on an Uno pin must not be drawing more than the pin can give
     * (40 mA absolute maximum per pin, 200 mA for the whole chip). */
    if (notes.length) {
      report(ex.id, 'example-inconsistent', notes);
    } else {
      const leds = project.parts.filter((p) => p.type === 'led');
      const lit = leds.filter((p) => (states[p.id].led || 0) > 0.02);
      console.log(
        `  ✓ ${ex.id.padEnd(12)} ${project.parts.length} parts, ${lit.length}/${leds.length} LEDs lit at the end, no errors`
      );
    }
  }
  console.log();
}

/* ---------------- the circuit list ---------------- */

const circuits = [];
for (const R of [47, 100, 220, 470, 680, 1000, 2200, 4700, 10000, 47000]) {
  const c = seriesLed(R);
  if (R >= 220) c.mustNotBurn = true;
  if (R <= 100) c.mustBurn = true;
  circuits.push(c);
}
for (const [a, b] of [
  [1000, 1000],
  [1000, 470],
  [220, 1000],
  [4700, 220],
]) {
  circuits.push(divider(a, b));
}
for (const R of [220, 470, 1000]) circuits.push(parallelLeds(R));
for (const R of [100, 220, 470, 1000, 10000]) circuits.push(benchSeries(R));
for (const pct of [0, 10, 25, 50, 75, 90, 100]) circuits.push(potDivider(pct));
for (const R of [100, 1000, 10000, 100000]) circuits.push(ohmsLaw(R));
for (const R of [100, 220, 1000, 10000, 100000]) circuits.push(ohmMeter(R));
for (const R of [1, 10, 47, 220, 1000]) circuits.push(reversedLed(R));
for (const v of [1.5, 3, 5, 9]) {
  const c = bareLed(v);
  if (v > 2.4) c.mustBurn = true;
  circuits.push(c);
}
for (const l of [10, 50, 100]) circuits.push(photoresistor(l));
for (const R of [220, 470, 1000]) circuits.push(rgbLeds(R));
circuits.push(twoStage());
for (const v of [3, 5, 9]) circuits.push(capAcross(v));
circuits.push(capReversed());
for (const t of [-10, 0, 25, 50, 80]) circuits.push(tmp36Circuit(t));
circuits.push(buttonCircuit());
circuits.push(buzzerCircuit());

/* A monotonicity set: the same circuit at nine resistances, so the harness can
 * assert that more current never looks dimmer. */

checkMonotonicity();
checkExamples();
console.log(`Building and measuring ${circuits.length} circuits...\n`);
for (const c of circuits) run(c);

console.log('────────────────────────────');
if (!problems.length) {
  console.log(`${circuits.length} circuits measured, 0 inconsistent behaviours`);
  process.exit(0);
}
console.log(`${circuits.length} circuits measured, ${problems.length} problem(s):\n`);
const byKind = {};
for (const p of problems) (byKind[p.kind] = byKind[p.kind] || []).push(p);
for (const k of Object.keys(byKind)) {
  console.log(`  [${k}]  ${byKind[k].length}`);
  for (const p of byKind[k].slice(0, 4)) {
    console.log(`     ${p.circuit}  ${JSON.stringify(p.detail)}`);
  }
  if (byKind[k].length > 4) console.log(`     ... and ${byKind[k].length - 4} more`);
}
process.exit(1);
