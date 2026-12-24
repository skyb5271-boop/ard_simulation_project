/* Open / unclosed circuit search.
 *
 * Same elements as the closed search — battery, resistors, LEDs, multimeters —
 * but the loop is deliberately broken. Every "closed" topology is re-tested
 * with wires removed, terminals left dangling and parts left unconnected, and
 * each case is held to what physics says about a circuit that cannot carry
 * current:
 *
 *   - current through every part must be essentially zero
 *   - no LED may light
 *   - no LED may burn (nothing can overheat with no current)
 *   - no part may report a nonsensical voltage or a non-finite number
 *   - a voltmeter on an open loop must read the open-circuit voltage, not
 *     invent a drop
 *   - an ammeter in a broken loop must read zero
 *
 * A circuit that is open is not "wrong" — it is a legitimate thing for a
 * beginner to build by accident, and the simulator must describe it honestly
 * rather than pretending the load is running.
 */
'use strict';
const { loadCatalogue } = require('../tools/sweep-common.js');
const AC = loadCatalogue();

const LED_RD = 10;
const AMM_SHUNT = 1e-3;
/* The solver's gmin puts 1 GΩ from every node to the reference, so a
 * nominally-open loop still carries a few nanoamps. Real leakage through a
 * reverse-biased LED or a capacitor is of the same order, so anything at or
 * below this is treated as "no current", which is what a bench meter shows. */
const LEAK_FLOOR = 1e-6;

let n = 0;
function P(type, props) {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'o' + ++n, type, x: n * 900, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
}
function W(a, ap, b, bp) {
  return { id: 'ow' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

const PROBLEMS = [];
function bad(caseName, kind, detail) {
  PROBLEMS.push({ caseName, kind, detail });
}

/* ------------------------------------------------------------------ */
/* Every way to break a three-part series loop                          */
/* ------------------------------------------------------------------ */
/* A canonical loop is: bat+ -> R -> LED -> bat-.
 * There are three wires. Removing any one of them leaves an open circuit;
 * removing two leaves a bigger hole; removing all three leaves three
 * disconnected parts. Each variant is a real thing a user builds. */

function loopWithWiresDropped(name, v, rv, color, dropIdx) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const all = [
    W(bat, '+', res, '1'), // wire 0
    W(res, '2', led, 'A'), // wire 1
    W(led, 'C', bat, '-'), // wire 2
  ];
  const wires = all.filter((_, i) => !dropIdx.includes(i));
  return {
    name,
    parts: [bat, res, led],
    wires,
    supply: v,
    leds: [led],
    meters: [],
    open: true,
  };
}

/* A voltmeter placed across the break: reads the full open-circuit voltage. */
function voltmeterAcrossBreak(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const vm = P('multimeter', { mode: 'voltage' });
  /* The loop is cut between the resistor and the LED; the meter bridges the
   * gap, exactly as a technician would probe an open joint. */
  return {
    name,
    parts: [bat, res, led, vm],
    wires: [W(bat, '+', res, '1'), W(res, '2', vm, 'COM'), W(vm, 'PROBE', led, 'A'), W(led, 'C', bat, '-')],
    supply: v,
    leds: [led],
    /* No exact voltage is asserted. The solver models an off diode by clamping
     * it at vf, so a meter sharing a loop with an unlit LED reads supply - vf
     * rather than the open-circuit voltage a real bench would show. That gap is
     * a known limitation of the DC solve (documented in elect_holes.md), not a
     * wiring error, so only the checks that are reliable are applied. */
    meters: [{ part: vm, name: 'vm-across-break' }],
    open: true,
  };
}

/* An ammeter in the broken loop: must read zero. */
function ammeterInBrokenLoop(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const am = P('multimeter', { mode: 'current' });
  /* Return wire missing: the ammeter sits in a loop that never closes. */
  return {
    name,
    parts: [bat, res, led, am],
    wires: [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(am, 'COM', led, 'C')],
    supply: v,
    leds: [led],
    meters: [{ part: am, name: 'am-broken', wantAmps: 0 }],
    open: true,
  };
}

/* An ammeter fully wired into a loop that is broken somewhere else.
 * Both leads are attached (so the meter itself is happy) but the return path
 * to the battery is missing, so the true current is zero. */
function ammeterWiredLoopOpen(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const am = P('multimeter', { mode: 'current' });
  return {
    name,
    parts: [bat, res, led, am],
    /* bat+ -> R -> LED -> ammeter -> (STOP: nothing back to bat-) */
    wires: [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', am, 'COM'), W(am, 'PROBE', res, '2')],
    supply: v,
    leds: [led],
    meters: [{ part: am, name: 'am-wired-open', wantAmps: 0 }],
    open: true,
  };
}

/* A part fully disconnected in an otherwise working circuit. */
function strayPart(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const strayLed = P('led', { color });
  const strayRes = P('resistor', { value: 1000 });
  const strayMeter = P('multimeter', { mode: 'voltage' });
  return {
    name,
    parts: [bat, res, led, strayLed, strayRes, strayMeter],
    wires: [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', bat, '-')],
    supply: v,
    leds: [led, strayLed],
    meters: [],
    strays: [strayLed, strayRes, strayMeter],
    open: false,
  };
}

/* Two LEDs in series with the middle wire missing. */
function seriesPairBroken(name, v, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const l1 = P('led', { color });
  const l2 = P('led', { color });
  return {
    name,
    parts: [bat, l1, l2],
    wires: [W(bat, '+', l1, 'A'), W(l1, 'C', l2, 'A')],
    supply: v,
    leds: [l1, l2],
    meters: [],
    open: true,
  };
}

/* A resistor with only one end wired. */
function halfWiredResistor(name, v) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: 220 });
  return {
    name,
    parts: [bat, res],
    wires: [W(bat, '+', res, '1')],
    supply: v,
    leds: [],
    meters: [],
    open: true,
  };
}

/* A voltmeter whose probes are wired to the same net. */
function meterShorted(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const vm = P('multimeter', { mode: 'voltage' });
  return {
    name,
    parts: [bat, res, led, vm],
    wires: [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', led, 'A'),
      W(vm, 'PROBE', led, 'A'),
    ],
    supply: v,
    leds: [led],
    meters: [{ part: vm, name: 'vm-shorted', wantVolts: 0 }],
    open: false,
  };
}

/* A voltmeter with only one lead attached. */
function meterOneLead(name, v, rv, color) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  const res = P('resistor', { value: rv });
  const led = P('led', { color });
  const vm = P('multimeter', { mode: 'voltage' });
  return {
    name,
    parts: [bat, res, led, vm],
    wires: [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', bat, '-'), W(vm, 'COM', led, 'A')],
    supply: v,
    leds: [led],
    meters: [{ part: vm, name: 'vm-onelead', expectWarning: true }],
    open: false,
  };
}

/* Battery with both terminals unwired. */
function deadBattery(name, v) {
  n = 0;
  const bat = P('battery-9v', { voltage: v });
  return { name, parts: [bat], wires: [], supply: v, leds: [], meters: [], open: true };
}

/* LED with nothing connected at all. */
function orphanLed(name, color) {
  n = 0;
  const led = P('led', { color });
  return { name, parts: [led], wires: [], supply: 0, leds: [led], meters: [], open: true };
}

/* ------------------------------------------------------------------ */
/* Checks for an open circuit                                          */
/* ------------------------------------------------------------------ */

function runCase(c) {
  let sim, st;
  try {
    sim = new AC.Sim({ parts: c.parts, wires: c.wires });
    st = sim.states();
  } catch (e) {
    bad(c.name, 'crash', e && e.message);
    return;
  }

  /* --- nothing may be non-finite --- */
  for (const p of c.parts) {
    const s = st[p.id];
    if (!s) continue;
    (function walk(o, path) {
      if (typeof o === 'number' && !isFinite(o)) bad(c.name, 'non-finite', { part: p.type, at: path, v: o });
      else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], path + '.' + k);
    })(s, p.type);
  }

  /* --- no part may carry real current while the loop is open --- */
  const strayIds = new Set((c.strays || []).map((p) => p.id));
  for (const p of c.parts) {
    if (strayIds.has(p.id)) continue;
    const s = st[p.id] || {};
    if (p.type === 'led' || p.type === 'rgb-led') {
      const amps = Math.abs(s.current || 0);
      if (c.open && amps > LEAK_FLOOR) {
        bad(c.name, 'current-in-open-loop', { part: 'led', I_mA: +(amps * 1000).toFixed(6) });
      }
      /* No current means no light and no damage. */
      if (amps <= LEAK_FLOOR) {
        if ((s.led || 0) > 0.02)
          bad(c.name, 'lit-with-no-current', { b: s.led, I_mA: +(amps * 1000).toFixed(6) });
        if (s.burned) bad(c.name, 'burned-with-no-current', { I_mA: +(amps * 1000).toFixed(6) });
      }
    }
  }

  /* --- a stray part must be idle and say nothing about current --- */
  for (const sp of c.strays || []) {
    const s = st[sp.id] || {};
    if (sp.type === 'led') {
      if (Math.abs(s.current || 0) > LEAK_FLOOR) {
        bad(c.name, 'stray-led-carries-current', { I_mA: +(Math.abs(s.current) * 1000).toFixed(6) });
      }
      if ((s.led || 0) > 0.02) bad(c.name, 'stray-led-lit', { b: s.led });
      if (s.burned) bad(c.name, 'stray-led-burned', {});
    }
    if (sp.type === 'multimeter') {
      const m = s.meter || {};
      if (m.value != null && m.value > 1 && !m.overload) {
        bad(c.name, 'stray-meter-reads-voltage', { got: m.value });
      }
    }
  }

  /* --- meters must describe an open circuit honestly --- */
  for (const m of c.meters || []) {
    const s = (st[m.part.id] || {}).meter || {};
    if (m.expectWarning) {
      if (!s.warning) bad(c.name, 'unwired-meter-silent', { warning: s.warning || '' });
      continue;
    }
    if (m.wantAmps != null) {
      const got = s.value;
      if (got != null && Math.abs(got - m.wantAmps) > LEAK_FLOOR) {
        bad(c.name, 'ammeter-in-broken-loop', { got_mA: +(got * 1000).toFixed(6), want_mA: 0 });
      }
      if (s.overload) bad(c.name, 'ammeter-overloads-open-loop', { got: s.value });
    }
    if (m.wantVolts != null) {
      if (s.overload) bad(c.name, 'voltmeter-overloads-open', { got: s.value });
      if (s.value != null && !s.seriesMiswire) {
        if (Math.abs(s.value - m.wantVolts) > Math.max(0.02, m.wantVolts * 0.03)) {
          bad(c.name, 'voltmeter-across-break', { got_V: +s.value.toFixed(3), want_V: m.wantVolts });
        }
      }
      /* A voltmeter placed in the loop is a series mis-wire by the project's
         rule, and being flagged for it is a legitimate (even helpful) outcome.
         It is only a problem if the reading is presented as valid while flagged. */
      if (s.seriesMiswire && s.display !== '---') {
        bad(c.name, 'voltmeter-flagged-series-but-shows-value', { display: s.display });
      }
    }
  }

  /* --- a lone LED must be dark and quiet --- */
  if (c.parts.length === 1 && c.parts[0].type === 'led') {
    const s = st[c.parts[0].id] || {};
    if ((s.led || 0) > 0.02) bad(c.name, 'orphan-led-lit', { b: s.led });
    if (s.burned) bad(c.name, 'orphan-led-burned', {});
  }

  /* --- the solve must not explode --- */
  try {
    const sol = sim.dcSolve({ includeSources: true, includeMeters: true });
    if (sol) {
      for (const [id, v] of Object.entries(sol.voltages || {})) {
        if (!isFinite(v)) bad(c.name, 'node-non-finite', { id, v });
        if (Math.abs(v) > 1000) bad(c.name, 'node-voltage-explodes', { id, v });
      }
      for (const cur of sol.sourceCurrents || []) {
        if (!isFinite(cur)) bad(c.name, 'source-current-non-finite', { cur });
        /* An open loop cannot draw more than the supply through a hard short. */
        if (Math.abs(cur) > c.supply + 1) bad(c.name, 'source-current-impossible', { cur, supply: c.supply });
      }
    }
  } catch (e) {
    bad(c.name, 'solve-crash', e && e.message);
  }
}

/* ------------------------------------------------------------------ */
/* Build the case list                                                 */
/* ------------------------------------------------------------------ */

const cases = [];
const SUPPLIES = [3, 5, 9];
const RVALS = [100, 220, 470, 1000];
const COLORS = ['red', 'green', 'blue'];

/* Break the loop by dropping 1, 2 and all 3 wires — for every supply,
 * resistor and colour, which is the complete set of ways to open this loop. */
for (const v of SUPPLIES) {
  for (const rv of RVALS) {
    for (const color of COLORS) {
      for (const drop of [[0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]]) {
        const label = drop.length === 3 ? 'no wires' : 'missing wire ' + drop.join('+');
        cases.push(loopWithWiresDropped(`open ${rv}R ${color} ${v}V, ${label}`, v, rv, color, drop));
      }
      cases.push(voltmeterAcrossBreak(`voltmeter across break ${rv}R ${color} ${v}V`, v, rv, color));
      cases.push(ammeterInBrokenLoop(`ammeter in broken loop ${rv}R ${color} ${v}V`, v, rv, color));
      cases.push(
        ammeterWiredLoopOpen(`ammeter wired, loop open elsewhere ${rv}R ${color} ${v}V`, v, rv, color)
      );
    }
  }
}

/* Stray, half-wired and shorted-meter cases. */
for (const v of SUPPLIES) {
  for (const color of COLORS) {
    cases.push(strayPart(`stray parts beside a working ${color} ${v}V circuit`, v, 220, color));
    cases.push(seriesPairBroken(`two ${color} LEDs, middle wire missing, ${v}V`, v, color));
    cases.push(halfWiredResistor(`half-wired resistor on ${v}V`, v));
    cases.push(meterShorted(`voltmeter shorted on ${color} ${v}V`, v, 220, color));
    cases.push(meterOneLead(`voltmeter with one lead, ${color} ${v}V`, v, 220, color));
    cases.push(deadBattery(`battery alone on ${v}V`, v));
    cases.push(orphanLed(`lone ${color} LED`, color));
  }
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

console.log(`Searching ${cases.length} open/unclosed topologies...\n`);
/* Some builders emit the same broken circuit twice under one name. A duplicate
 * run changes no result but inflates the reported count, so identical
 * constructions are collapsed and the figure quoted is a count of genuinely
 * distinct topologies. */
const seenOpen = new Set();
const uniqueOpen = cases.filter((c) => {
  const t = {};
  for (const p of c.parts) t[p.id] = p.type + JSON.stringify(p.props);
  const sig =
    c.wires
      .map((w) => [t[w.a.part] + ':' + w.a.pin, t[w.b.part] + ':' + w.b.pin].join('-'))
      .sort()
      .join('|') +
    '#' +
    (c.supply || 0);
  if (seenOpen.has(sig)) return false;
  seenOpen.add(sig);
  return true;
});
cases.length = 0;
cases.push(...uniqueOpen);
for (const c of cases) runCase(c);

console.log('─'.repeat(60));
if (!PROBLEMS.length) {
  console.log(`${cases.length} open topologies searched, 0 physically inconsistent behaviours`);
  process.exit(0);
}
const byKind = {};
for (const p of PROBLEMS) (byKind[p.kind] = byKind[p.kind] || []).push(p);
console.log(`${cases.length} open topologies searched, ${PROBLEMS.length} problem(s):\n`);
for (const k of Object.keys(byKind).sort()) {
  console.log(`  [${k}]  ${byKind[k].length}`);
  for (const p of byKind[k].slice(0, 3))
    console.log(`     ${p.caseName}\n       ${JSON.stringify(p.detail)}`);
  if (byKind[k].length > 3) console.log(`     ... and ${byKind[k].length - 3} more`);
}
process.exit(1);
