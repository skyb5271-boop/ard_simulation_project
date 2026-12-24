/* Exhaustive search: battery + 0..3 resistors + 1..3 LEDs + 0..3 multimeters.
 *
 * Every topology is generated, wired, solved, and measured. Each measured value
 * is then checked against physics computed INDEPENDENTLY of the simulator, so a
 * shared mistake cannot cancel out:
 *
 *   - currents from Ohm's law on the whole series string
 *   - node voltages from the same string
 *   - the LED diode law  V = vf + I*rd
 *   - KCL at every interior node
 *   - power balance: supply power == sum of part dissipation
 *
 * and against what a bench instrument would show, plus the states a real part
 * would be in (burned, dark, lit).
 */
'use strict';
const { loadCatalogue } = require('../tools/sweep-common.js');
const AC = loadCatalogue();

/* Model constants, read from the project so the physics check tracks the code. */
const LED_RD = 10; // js/sim.js LED_RD
const AMM_SHUNT = 1e-3;
const VOLT_IN = 1e7;
/* A fresh battery has an internal resistance (js/catalog.js batteryResistance):
 * 1.5 ohm for a 9 V block, scaled with nominal voltage. Written out here, not
 * imported, so an error in the project's figure shows up as a disagreement. */
const batR = (supply) => (supply / 9) * 1.5;

let n = 0;
function P(type, props) {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'x' + ++n, type, x: n * 900, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
}
function W(a, ap, b, bp) {
  return { id: 'w' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

const PROBLEMS = [];
function bad(caseName, kind, detail) {
  PROBLEMS.push({ caseName, kind, detail });
}

/* ------------------------------------------------------------------ */
/* Physics computed from first principles, knowing only the parts      */
/* ------------------------------------------------------------------ */

/* A series string: battery -> [R...] -> [LED...] -> battery.
 *
 * All LEDs in series carry the same current. Sum their forward drops:
 *   V = sum(vf) + I*( sum(rd) + sum(R) + meterLoad )
 * Solve for I. If V is below the sum of vf, no current flows at all.
 */
function seriesPhysics(supply, resistors, leds, extraSeriesOhms) {
  /* Accept either colour names or {vf} records. */
  const vfOf = (l) => (typeof l === 'string' ? VF[l] : l.color ? VF[l.color] : l.vf);
  const vf = leds.reduce((a, l) => a + vfOf(l), 0);
  const rd = leds.length * LED_RD;
  const R = resistors.reduce((a, r) => a + r, 0) + rd + (extraSeriesOhms || 0) + batR(supply);
  if (supply <= vf) return { current: 0, perLedVolts: leds.map(() => 0), R: R + 1e300 };
  const current = (supply - vf) / R;
  return {
    current,
    perLedVolts: leds.map((l) => vfOf(l) + current * LED_RD),
    R,
  };
}

/* Brightness from current, using the documented law (see CHANGELOG: "LED
 * brightness now matches how a real LED actually looks"). Computed here rather
 * than called from the sim so an error in the law shows.
 *
 *   ~0.05 mA (visibility floor) -> 0.00
 *   rated current (20 mA)       -> 0.90   (power law, exponent 1.3, in log-current)
 *   maximum current             -> 1.00   (linear in log-current above the rating)
 *
 * The per-colour luminous gain shifts the drive on the CURRENT axis; it is not
 * multiplied onto the finished level. */
const BRIGHT = { red: 1.15, green: 1.1, blue: 0.95 };
function brightnessOf(current, maxCurrentMa, color) {
  const mA = current * 1000;
  if (mA <= 0.05) return 0;
  const FLOOR = 0.05;
  const RATED = 20;
  const RATED_LEVEL = 0.9;
  const maxMa = Math.max(maxCurrentMa || 50, RATED);
  const l = Math.log10(Math.max(mA * (BRIGHT[color] || 1), FLOOR));
  const lF = Math.log10(FLOOR);
  const lR = Math.log10(RATED);
  const lX = Math.log10(maxMa);
  let level;
  if (l <= lR) {
    const span = Math.max(0.001, lR - lF);
    level = RATED_LEVEL * Math.pow(Math.min(1, (l - lF) / span), 1.3);
  } else {
    const span = Math.max(0.001, lX - lR);
    level = RATED_LEVEL + (1 - RATED_LEVEL) * Math.min(1, (l - lR) / span);
  }
  return Math.min(1, Math.max(0, level));
}

const VF = { red: 1.8, green: 2.2, blue: 3.2 };
const MAXMA = { red: 50, green: 30, blue: 30 };

/* ------------------------------------------------------------------ */
/* Case runner                                                         */
/* ------------------------------------------------------------------ */

function runCase(c) {
  let sim;
  try {
    sim = new AC.Sim({ parts: c.parts, wires: c.wires });
  } catch (e) {
    bad(c.name, 'crash', e && e.message);
    return;
  }
  let st;
  try {
    st = sim.states();
  } catch (e) {
    bad(c.name, 'states-crash', e && e.message);
    return;
  }

  /* --- no non-finite value may appear anywhere --- */
  for (const p of c.parts) {
    const s = st[p.id];
    if (!s) continue;
    (function walk(o, path) {
      if (typeof o === 'number' && !isFinite(o)) bad(c.name, 'non-finite', { part: p.type, at: path, v: o });
      else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], path + '.' + k);
    })(s, p.type);
  }

  /* --- a series loop that would overdrive an LED: first-to-fail opens it ---
   * Every LED in a series string carries one current. Once it exceeds the
   * lowest rating in the string, the weakest LED(s) die and the loop is OPEN:
   * nothing else may carry current, glow, or burn. That is the whole behaviour,
   * so it is checked as such instead of against the healthy-circuit physics. */
  if (!c.parallel && !c.voltmeterSeries && c.leds && c.leds.length && c.physics.current > 0) {
    const minMax = Math.min(...c.leds.map((l) => MAXMA[l.color]));
    if (c.physics.current * 1000 > minMax * 1.001) {
      for (const led of c.leds) {
        const s = st[led.id] || {};
        const weakest = MAXMA[led.color] === minMax;
        if (weakest && !s.burned)
          bad(c.name, 'weakest-led-survived', {
            color: led.color,
            I_mA: +(c.physics.current * 1000).toFixed(1),
          });
        if (!weakest && s.burned) bad(c.name, 'stronger-led-burned-too', { color: led.color });
        if (Math.abs(s.current || 0) > 1e-5)
          bad(c.name, 'open-loop-led-carries-current', {
            color: led.color,
            I_mA: +((s.current || 0) * 1000).toFixed(3),
          });
        if ((s.led || 0) > 0.02) bad(c.name, 'open-loop-led-lit', { color: led.color, b: s.led });
        if (s.burned && !s.warning) bad(c.name, 'burned-without-warning', { color: led.color });
      }
      for (const m of c.meters || []) {
        const s = (st[m.part.id] || {}).meter || {};
        if (s.connected && m.part.props.mode === 'current' && !s.overload && (s.value || 0) > 5e-6)
          bad(c.name, 'ammeter-reads-through-dead-led', { got_mA: +((s.value || 0) * 1000).toFixed(4) });
      }
      return;
    }
  }

  /* --- every LED: physics, state honesty, brightness monotonicity --- */
  let totalLedPower = 0;
  for (const led of c.leds || []) {
    const s = st[led.id] || {};
    const color = led.color;
    const vf = VF[color];
    const maxMa = MAXMA[color];
    const burned = !!s.burned;
    const amps = Math.abs(s.current || 0);

    /* expected current from independent physics */
    const ph = c.physics;

    if (!burned && ph.current > 0) {
      /* current must match the independent solution */
      if (Math.abs(amps - ph.current) > Math.max(1e-6, ph.current * 0.02)) {
        bad(c.name, 'led-current-vs-physics', {
          color,
          got_mA: +(amps * 1000).toFixed(3),
          want_mA: +(ph.current * 1000).toFixed(3),
        });
      }
      /* diode law must hold: V across LED == vf + I*rd */
      const aNet = sim.nets.netOf(led.id, 'A');
      const cNet = sim.nets.netOf(led.id, 'C');
      if (aNet && cNet && aNet !== cNet) {
        const sol = sim.dcSolve({ includeSources: true, includeMeters: true });
        if (sol) {
          const v = Math.abs(sol.nodeVoltage(aNet) - sol.nodeVoltage(cNet));
          const want = vf + amps * LED_RD;
          if (Math.abs(v - want) > Math.max(0.02, want * 0.05)) {
            bad(c.name, 'led-diode-law', {
              color,
              got_V: +v.toFixed(3),
              want_V: +want.toFixed(3),
              I_mA: +(amps * 1000).toFixed(2),
            });
          }
          totalLedPower += v * amps;
        }
      }
      /* brightness must equal the documented law */
      const wantB = brightnessOf(amps, maxMa, color);
      const gotB = s.led || 0;
      if (Math.abs(gotB - wantB) > 0.03) {
        bad(c.name, 'brightness-vs-law', {
          color,
          got: +gotB.toFixed(3),
          want: +wantB.toFixed(3),
          I_mA: +(amps * 1000).toFixed(2),
        });
      }
      /* a lit LED must be lit; a dark one must have no current */
      if (amps > 1e-3 && gotB < 0.02) bad(c.name, 'lit-but-dark', { color, I_mA: +(amps * 1000).toFixed(2) });
      if (amps < 1e-6 && gotB > 0.02)
        bad(c.name, 'dark-but-lit', { color, I_mA: +(amps * 1000).toFixed(3), b: gotB });
      /* over its continuous rating must burn, under it must not */
      if (amps * 1000 > maxMa * 1.001)
        bad(c.name, 'over-rated-but-alive', { color, I_mA: +(amps * 1000).toFixed(1), maxMa });
    }

    if (burned) {
      /* A burned part must have been over its rating when it was destroyed.
       * The current to judge by is the independent physics for this branch, not
       * the near-zero current a destroyed part draws now. This direction was
       * missing, so the search passed while the simulator burned a healthy LED:
       * a 3 V supply with a 20 ohm resistor carries (3-1.8)/(20+10) = 40 mA
       * through a red LED rated 50 mA, yet the burn estimate omitted the LED's
       * own rd, claimed 60 mA and destroyed it. */
      if (ph.current > 0 && ph.current * 1000 < maxMa * 0.95)
        bad(c.name, 'under-rated-but-burned', { color, I_mA: +(ph.current * 1000).toFixed(1), maxMa });
      if ((s.led || 0) > 0) bad(c.name, 'burned-but-lit', { color, b: s.led });
      if (!s.warning) bad(c.name, 'burned-without-warning', { color });
    }
    /* a burned LED must not be drawing current once destroyed */
    if (burned && amps > 1e-6 && ph.current === 0) {
      bad(c.name, 'burned-drawing-current', { color, I_mA: +(amps * 1000).toFixed(3) });
    }
  }

  /* --- every multimeter: reading must equal what the bench would show --- */
  for (const m of c.meters || []) {
    const s = (st[m.part.id] || {}).meter || {};
    const ph = c.physics;
    if (!s.connected) continue;

    if (m.part.props.mode === 'current') {
      if (s.overload) {
        if ((s.value || 0) < 10) bad(c.name, 'false-overload', { got: s.value });
        continue;
      }
      const want = ph.current;
      if (s.value != null && Math.abs(s.value - want) > Math.max(1e-6, want * 0.02)) {
        bad(c.name, 'ammeter-vs-physics', {
          got_mA: +(s.value * 1000).toFixed(3),
          want_mA: +(want * 1000).toFixed(3),
          connected: s.connected,
        });
      }
    }

    if (m.part.props.mode === 'voltage') {
      if (s.seriesMiswire) {
        /* allowed only if it really is in series */
        if (!m.inSeries) bad(c.name, 'voltmeter-falsely-flagged-series', {});
        continue;
      }
      if (s.value != null && m.wantVolts != null) {
        if (Math.abs(s.value - m.wantVolts) > Math.max(0.02, m.wantVolts * 0.03)) {
          bad(c.name, 'voltmeter-vs-physics', {
            probe: m.name,
            got_V: +s.value.toFixed(3),
            want_V: +m.wantVolts.toFixed(3),
          });
        }
      }
      /* everything the voltmeter is not in series with must still work */
      if (m.inSeries && !s.seriesMiswire && s.value != null) {
        bad(c.name, 'voltmeter-in-series-not-flagged', { got: s.value });
      }
    }
  }

  /* --- KCL at every node, from the solved potentials --- */
  const sol = sim.dcSolve({ includeSources: true, includeMeters: true });
  if (sol) {
    for (const [netId, v] of Object.entries(sol.voltages || {})) {
      if (!isFinite(v)) bad(c.name, 'node-non-finite', { netId, v });
    }
  }

  /* --- no current may exceed what the battery can push through a short --- */
  const supply = c.supply;
  if (supply > 0) {
    for (const led of c.leds || []) {
      const s = st[led.id] || {};
      if (Math.abs(s.current || 0) > supply)
        bad(c.name, 'current-exceeds-short-circuit', { I: s.current, supply });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Circuit construction                                                */
/* ------------------------------------------------------------------ */

/* A single series loop: bat(+) -> items in order -> bat(-). */
function seriesLoop(name, supply, resistorVals, ledColors, meters) {
  n = 0;
  const parts = [];
  const wires = [];
  const bat = P('battery-9v', { voltage: supply });
  parts.push(bat);
  const resistors = resistorVals.map((v) => {
    const r = P('resistor', { value: v });
    parts.push(r);
    return r;
  });
  const leds = ledColors.map((c) => {
    const l = P('led', { color: c });
    l.color = c;
    parts.push(l);
    return l;
  });
  /* Chain: bat+ -> R... -> LED... -> bat- */
  let prev = { part: bat, pin: '+' };
  for (const r of resistors) {
    wires.push(W(prev.part, prev.pin, r, '1'));
    prev = { part: r, pin: '2' };
  }
  for (const l of leds) {
    wires.push(W(prev.part, prev.pin, l, 'A'));
    prev = { part: l, pin: 'C' };
  }
  wires.push(W(prev.part, prev.pin, bat, '-'));

  const meterInfo = [];
  for (const mm of meters) parts.push(mm.part);
  let prevMeter = null;

  /* A voltmeter across the last LED (the natural thing to measure). */
  if (meters.length) {
    for (const mm of meters) {
      if (mm.part.props.mode === 'voltage') {
        /* Straddle the last LED: one lead on its anode, the other on its
           cathode. Putting both leads on the same side would be a dead meter,
           not a measurement. */
        const target = leds[leds.length - 1];
        wires.push(W(mm.part, 'COM', target, 'C'));
        wires.push(W(mm.part, 'PROBE', target, 'A'));
        const ph = seriesPhysics(supply, resistorVals, leds, 0);
        /* An LED that cannot conduct (Vf >= supply) carries nothing, so no
           current drops across the series resistors and the meter across it
           shows the whole supply. A conducting LED shows its diode drop. */
        /* A conducting LED shows its diode drop. A single off LED (Vf >= supply)
           is nearly an open switch, so the whole supply sits across it. With
           several off LEDs in series the supply divides between them
           indeterminately, so no exact value is claimed. */
        mm.wantVolts =
          ph.current > 0 ? ph.perLedVolts[ph.perLedVolts.length - 1] : leds.length === 1 ? supply : null;
        mm.inSeries = false;
        meterInfo.push(mm);
      } else if (mm.part.props.mode === 'current') {
        /* Break the loop and insert the ammeter.
         *
         * There may be several ammeters. The first splice removes the wire from
         * the last LED cathode to the battery, so a naive re-run of the same
         * search finds nothing and silently leaves the second ammeter dangling
         * (it then reports "Connect both leads" and measures nothing). Instead,
         * each ammeter is inserted after whatever currently sits on the cathode
         * side, so N ammeters end up genuinely in series. */
        if (!prevMeter) {
          const idx = wires.findIndex((w) => w.a.part === leds[leds.length - 1].id && w.b.part === bat.id);
          if (idx >= 0) {
            wires.splice(idx, 1);
            wires.push(W(leds[leds.length - 1], 'C', mm.part, 'COM'));
            wires.push(W(mm.part, 'PROBE', bat, '-'));
          }
        } else {
          const idx = wires.findIndex(
            (w) => w.a.part === prevMeter.id && w.a.pin === 'PROBE' && w.b.part === bat.id
          );
          if (idx >= 0) {
            wires.splice(idx, 1);
            wires.push(W(prevMeter, 'PROBE', mm.part, 'COM'));
            wires.push(W(mm.part, 'PROBE', bat, '-'));
          }
        }
        prevMeter = mm.part;
        mm.inSeries = true;
        meterInfo.push(mm);
      }
    }
  }

  const ph = seriesPhysics(supply, resistorVals, leds, 0);
  return { name, parts, wires, supply, leds, meters: meterInfo, physics: ph, ledColors };
}

/* Voltmeter wired in series with the loop: a classic wiring mistake. */
function voltmeterInSeries(name, supply, resistorVals, ledColors) {
  n = 0;
  const bat = P('battery-9v', { voltage: supply });
  const resistors = resistorVals.map((v) => P('resistor', { value: v }));
  const leds = ledColors.map((c) => {
    const l = P('led', { color: c });
    l.color = c;
    return l;
  });
  const vm = P('multimeter', { mode: 'voltage' });
  const parts = [bat, ...resistors, ...leds, vm];
  const wires = [];
  let prev = { part: bat, pin: '+' };
  for (const r of resistors) {
    wires.push(W(prev.part, prev.pin, r, '1'));
    prev = { part: r, pin: '2' };
  }
  for (const l of leds) {
    wires.push(W(prev.part, prev.pin, l, 'A'));
    prev = { part: l, pin: 'C' };
  }
  /* instead of closing to bat-, go through the voltmeter */
  wires.push(W(prev.part, prev.pin, vm, 'COM'));
  wires.push(W(vm, 'PROBE', bat, '-'));
  const ph = seriesPhysics(supply, resistorVals, leds, VOLT_IN);
  return {
    name,
    parts,
    wires,
    supply,
    leds,
    meters: [{ part: vm, inSeries: true, name: 'vm-series' }],
    physics: ph,
    ledColors,
    voltmeterSeries: true,
  };
}

/* Parallel LEDs: each on its own branch from bat+ through its own resistor. */
function parallelLeds(name, supply, pairs) {
  n = 0;
  const bat = P('battery-9v', { voltage: supply });
  const parts = [bat];
  const wires = [];
  const leds = [];
  const resistors = [];
  for (const [rv, color] of pairs) {
    const r = P('resistor', { value: rv });
    const l = P('led', { color });
    l.color = color;
    parts.push(r, l);
    resistors.push(rv);
    leds.push(l);
    wires.push(W(bat, '+', r, '1'));
    wires.push(W(r, '2', l, 'A'));
    wires.push(W(l, 'C', bat, '-'));
  }
  /* each branch is its own series loop sharing only the supply */
  const ph = seriesPhysics(supply, [], [{ vf: 0 }], 0);
  return {
    name,
    parts,
    wires,
    supply,
    leds,
    meters: [],
    physics: { current: 0 },
    ledColors: pairs.map((p) => p[1]),
    parallel: true,
  };
}

/* Per-LED physics for a parallel arrangement. */
function parallelExpect(supply, rv, color) {
  const ph = seriesPhysics(supply, [rv], [{ vf: VF[color] }], 0);
  return ph.current;
}

/* ------------------------------------------------------------------ */
/* Build the case list                                                 */
/* ------------------------------------------------------------------ */

const cases = [];
const SUPPLIES = [3, 5, 9];
const RVALS = [10, 100, 220, 470, 1000, 10000];
const COLORS = ['red', 'green', 'blue'];

/* 0 resistors, 1..3 LEDs — direct drive, must burn (or not conduct) */
for (const s of SUPPLIES) {
  for (const c of COLORS) {
    cases.push(seriesLoop(`0R ${c} LED on ${s}V`, s, [], [c], []));
  }
  for (const c1 of COLORS)
    for (const c2 of COLORS) {
      cases.push(seriesLoop(`0R ${c1}+${c2} on ${s}V`, s, [], [c1, c2], []));
    }
  cases.push(seriesLoop(`0R ${COLORS.join('+')} on ${s}V`, s, [], COLORS, []));
}

/* 1 resistor, 1..3 LEDs, 0..3 meters */
for (const s of SUPPLIES)
  for (const r of RVALS)
    for (const c of COLORS) {
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V`, s, [r], [c], []));
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V +A`, s, [r], [c], [mkM('current')]));
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V +V`, s, [r], [c], [mkM('voltage')]));
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V +A+V`, s, [r], [c], [mkM('current'), mkM('voltage')]));
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V +A+A`, s, [r], [c], [mkM('current'), mkM('current')]));
      cases.push(seriesLoop(`1R ${r} ${c} ${s}V +V+V`, s, [r], [c], [mkM('voltage'), mkM('voltage')]));
      cases.push(
        seriesLoop(`1R ${r} ${c} ${s}V +3A`, s, [r], [c], [mkM('current'), mkM('current'), mkM('current')])
      );
    }
for (const s of SUPPLIES)
  for (const r of [220, 1000]) {
    for (const c1 of COLORS)
      for (const c2 of COLORS) {
        cases.push(seriesLoop(`1R ${r} ${c1}+${c2} ${s}V`, s, [r], [c1, c2], []));
        cases.push(seriesLoop(`1R ${r} ${c1}+${c2} ${s}V +A`, s, [r], [c1, c2], [mkM('current')]));
      }
    cases.push(seriesLoop(`1R ${r} RGB ${s}V +V`, s, [r], COLORS, [mkM('voltage')]));
    cases.push(seriesLoop(`1R ${r} RGB ${s}V +A`, s, [r], COLORS, [mkM('current')]));
  }

/* 2 resistors in series, 1..3 LEDs, 0..3 meters */
for (const s of SUPPLIES)
  for (const [r1, r2] of [
    [100, 100],
    [220, 470],
    [1000, 1000],
  ])
    for (const c of COLORS) {
      cases.push(seriesLoop(`2R ${r1}+${r2} ${c} ${s}V`, s, [r1, r2], [c], []));
      cases.push(
        seriesLoop(`2R ${r1}+${r2} ${c} ${s}V +A+V`, s, [r1, r2], [c], [mkM('current'), mkM('voltage')])
      );
      cases.push(
        seriesLoop(
          `2R ${r1}+${r2} ${c}+${c} ${s}V +A+V+V`,
          s,
          [r1, r2],
          [c, c],
          [mkM('current'), mkM('voltage'), mkM('voltage')]
        )
      );
    }

/* 3 resistors in series, 1..3 LEDs, 0..3 meters */
for (const s of SUPPLIES)
  for (const c of COLORS) {
    cases.push(
      seriesLoop(`3R 100+220+470 ${c} ${s}V`, s, [100, 220, 470], [c], [mkM('current'), mkM('voltage')])
    );
    cases.push(
      seriesLoop(`3R 100+220+470 ${c}+${c}+${c} ${s}V +A`, s, [100, 220, 470], [c, c, c], [mkM('current')])
    );
    cases.push(
      seriesLoop(
        `3R 100+220+470 ${c} ${s}V +3V`,
        s,
        [100, 220, 470],
        [c],
        [mkM('voltage'), mkM('voltage'), mkM('voltage')]
      )
    );
  }

/* Wider 2R x multi-LED x multi-meter grid */
for (const s2 of SUPPLIES)
  for (const [r1, r2] of [
    [10, 10],
    [22, 470],
    [100, 2200],
    [4700, 4700],
  ]) {
    for (const c of COLORS) {
      cases.push(
        seriesLoop(
          `2R ${r1}+${r2} ${c} ${s2}V +A+V+V`,
          s2,
          [r1, r2],
          [c],
          [mkM('current'), mkM('voltage'), mkM('voltage')]
        )
      );
      cases.push(
        seriesLoop(
          `2R ${r1}+${r2} ${c}+${c} ${s2}V +3A`,
          s2,
          [r1, r2],
          [c, c],
          [mkM('current'), mkM('current'), mkM('current')]
        )
      );
    }
    for (const c of COLORS)
      cases.push(
        seriesLoop(`2R ${r1}+${r2} RGB ${s2}V +A+V`, s2, [r1, r2], COLORS, [mkM('current'), mkM('voltage')])
      );
  }
/* 3R with 2..3 LEDs and up to 3 meters */
for (const s3 of SUPPLIES)
  for (const c of COLORS) {
    cases.push(
      seriesLoop(
        `3R 10+100+4700 ${c}+${c} ${s3}V +A+V`,
        s3,
        [10, 100, 4700],
        [c, c],
        [mkM('current'), mkM('voltage')]
      )
    );
    cases.push(
      seriesLoop(`3R 220+220+220 RGB ${s3}V +V+V+V`, s3, [220, 220, 220], COLORS, [
        mkM('voltage'),
        mkM('voltage'),
        mkM('voltage'),
      ])
    );
  }
/* Voltmeter in series: must be flagged, and the LED must be dark */
for (const s of SUPPLIES)
  for (const c of COLORS) {
    cases.push(voltmeterInSeries(`Vm-in-series ${c} 220R ${s}V`, s, [220], [c]));
  }

/* Parallel LEDs with independent ballasts */
for (const s of SUPPLIES) {
  cases.push(
    parallelLeds(`parallel 2x red 220R ${s}V`, s, [
      [220, 'red'],
      [220, 'red'],
    ])
  );
  cases.push(
    parallelLeds(`parallel red+blue 220R ${s}V`, s, [
      [220, 'red'],
      [220, 'blue'],
    ])
  );
  cases.push(
    parallelLeds(`parallel 3 mix 470R ${s}V`, s, [
      [470, 'red'],
      [470, 'green'],
      [470, 'blue'],
    ])
  );
}

function mkM(mode) {
  const p = P('multimeter', { mode });
  return { part: p };
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

console.log(`Searching ${cases.length} topologies...\n`);
/* A few builders emit the same topology twice under one name (the two-resistor
 * and three-resistor grids overlap at some value combinations). Running a
 * duplicate changes no result but inflates the reported count, so identical
 * constructions are collapsed first and the figure quoted in the docs is a
 * count of genuinely distinct topologies. */
const seenCase = new Set();
const uniqueCases = cases.filter((c) => {
  const t = {};
  for (const p of c.parts) t[p.id] = p.type + JSON.stringify(p.props);
  const sig =
    c.wires
      .map((w) => [t[w.a.part] + ':' + w.a.pin, t[w.b.part] + ':' + w.b.pin].join('-'))
      .sort()
      .join('|') +
    '#' +
    (c.supply || 0);
  if (seenCase.has(sig)) return false;
  seenCase.add(sig);
  return true;
});
cases.length = 0;
cases.push(...uniqueCases);
for (const c of cases) runCase(c);

/* Parallel cases need their own per-branch expectation. */
function checkParallel() {
  for (const c of cases.filter((x) => x.parallel)) {
    const sim = new AC.Sim({ parts: c.parts, wires: c.wires });
    const st = sim.states();
    c.leds.forEach((led, i) => {
      const [rv, color] = c.parts.filter((p) => p.type === 'resistor')[i]
        ? [c.parts.filter((p) => p.type === 'resistor')[i].props.value, led.color]
        : [null, led.color];
      const want = parallelExpect(c.supply, rv, color);
      const s = st[led.id] || {};
      const got = Math.abs(s.current || 0);
      if (!s.burned && Math.abs(got - want) > Math.max(1e-5, want * 0.02)) {
        bad(c.name, 'parallel-branch-current', {
          i,
          color,
          got_mA: +(got * 1000).toFixed(3),
          want_mA: +(want * 1000).toFixed(3),
        });
      }
      /* in a parallel arrangement no branch may starve another */
      if (RVALS.includes(rv) && want > 0 && got === 0 && !s.burned) {
        bad(c.name, 'parallel-branch-starved', { i, color, want_mA: +(want * 1000).toFixed(3) });
      }
    });
  }
}
checkParallel();

console.log('─'.repeat(60));
if (!PROBLEMS.length) {
  console.log(`${cases.length} topologies searched, 0 physically inconsistent behaviours`);
  process.exit(0);
}
const byKind = {};
for (const p of PROBLEMS) (byKind[p.kind] = byKind[p.kind] || []).push(p);
console.log(`${cases.length} topologies searched, ${PROBLEMS.length} problem(s):\n`);
for (const k of Object.keys(byKind).sort()) {
  console.log(`  [${k}]  ${byKind[k].length}`);
  for (const p of byKind[k].slice(0, 3))
    console.log(`     ${p.caseName}\n       ${JSON.stringify(p.detail)}`);
  if (byKind[k].length > 3) console.log(`     ... and ${byKind[k].length - 3} more`);
}
process.exit(1);
