/* Driver for the deep audit.
 *
 * Builds the matrix of circuits the user asked for -- up to twenty of every part,
 * series and parallel, open and closed, and every meter dial in both physical
 * positions -- then compares the simulator with the independent oracle.
 *
 * Usage: node tools/mega-audit/run.js [--verbose]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const G = require('./gens.js');
const Checks = require('./checks.js');

const AC = G.AC;
const verbose = process.argv.includes('--verbose');

const findings = [];
const seen = new Set();
function report(kind, circuit, detail) {
  const sig = kind + '|' + circuit + '|' + detail;
  if (seen.has(sig)) return;
  seen.add(sig);
  findings.push({ kind, circuit, detail });
}

let circuitCount = 0;
function run(c) {
  circuitCount += 1;
  Checks.checkCircuit(AC, c, report);
  return c;
}

/* ====================================================================== */
/* 1. Series loops, 1..20 elements, with and without LEDs                   */
/* ====================================================================== */
for (let n = 1; n <= 20; n += 1) {
  const chain = [];
  for (let i = 0; i < n; i += 1) chain.push(G.part('resistor', { value: 100 * (i + 1) }));
  const c = G.seriesLoop(chain);
  run({ name: `series-${n}R`, parts: c.parts, wires: c.wires, kind: 'closed' });

  if (n <= 20) {
    const withLed = chain.slice(0, Math.max(0, n - 1)).concat([G.part('led', { color: 'red' })]);
    const c2 = G.seriesLoop(withLed);
    run({ name: `series-${n}with-1led`, parts: c2.parts, wires: c2.wires, kind: 'closed' });
  }
}

/* An LED straight across the battery with no resistor: the burnout path. */
{
  const bat = G.battery();
  const led = G.part('led', { color: 'red' });
  run({
    name: 'led-direct-across-battery',
    parts: [bat, led],
    wires: [G.wire(bat, '+', led, 'A'), G.wire(led, 'C', bat, '-')],
    kind: 'closed',
  });
}

/* N LEDs in series, all with one resistor. */
for (let n = 1; n <= 20; n += 1) {
  const chain = [G.part('resistor', { value: 100 })];
  for (let i = 0; i < n; i += 1) chain.push(G.part('led', { color: 'red' }));
  const c = G.seriesLoop(chain);
  run({ name: `series-${n}leds`, parts: c.parts, wires: c.wires, kind: 'closed' });
}

/* ====================================================================== */
/* 2. Parallel banks, 1..20                                                */
/* ====================================================================== */
[10, 100, 220, 1000, 10000, 1000000].forEach((value) => {
  for (let n = 1; n <= 20; n += 1) {
    const c = G.parallelBank(n, value);
    run({ name: `parallel-${n}x${value}`, parts: c.parts, wires: c.wires, kind: 'closed' });
  }
});

/* Parallel bank of DIFFERENT values: equal resistors hide factor errors. */
[2, 3, 5, 10, 20].forEach((n) => {
  const bat = G.battery();
  const rs = [];
  for (let i = 0; i < n; i += 1) rs.push(G.part('resistor', { value: 100 * (i + 1) }));
  const parts = [bat].concat(rs);
  const wires = [];
  rs.forEach((r) => wires.push(G.wire(bat, '+', r, '1'), G.wire(r, '2', bat, '-')));
  run({ name: 'parallel-mixed-' + n, parts, wires, kind: 'closed' });
});

/* ====================================================================== */
/* 3. Series-parallel, up to 20 branches of up to 10                  */
/* ====================================================================== */
[1, 2, 3, 4, 5, 10, 20].forEach((branches) => {
  [1, 2, 3, 5, 10].forEach((depth) => {
    if (branches * depth > 40) return;
    const c = G.seriesParallel(branches, depth, 220);
    run({ name: `grid-${branches}x${depth}`, parts: c.parts, wires: c.wires, kind: 'closed' });
  });
});

/* ====================================================================== */
/* 4. Meters: both physical positions x all three dials x many loads        */
/* ====================================================================== */
const LOADS = [0.5, 10, 220, 1000, 10000, 1000000, 10000000];
const DIALS = ['voltage', 'current', 'resistance'];
const POSITIONS = ['parallel', 'series'];
POSITIONS.forEach((pos) => {
  DIALS.forEach((dial) => {
    LOADS.forEach((load) => {
      const c = G.meterCircuit(pos, dial, { load });
      run({ name: `meter-${pos}-${dial}-${load}`, parts: c.parts, wires: c.wires, kind: 'closed' });
    });
  });
});

/* Meter in series with a resistor AND an LED, each dial. */
DIALS.forEach((dial) => {
  [50, 220, 1000].forEach((value) => {
    const c = G.meterSeriesWithLed(dial, value);
    run({ name: `meter-series-led-${dial}-${value}`, parts: c.parts, wires: c.wires, kind: 'closed' });
  });
});

/* A meter whose probes are on the same net (both leads on one terminal). */
DIALS.forEach((dial) => {
  const bat = G.battery();
  const r = G.part('resistor', { value: 220 });
  const mm = G.part('multimeter', { mode: dial });
  run({
    name: `meter-both-leads-one-node-${dial}`,
    parts: [bat, r, mm],
    wires: [
      G.wire(bat, '+', r, '1'),
      G.wire(r, '2', bat, '-'),
      G.wire(mm, 'PROBE', bat, '+'),
      G.wire(mm, 'COM', bat, '+'),
    ],
    kind: 'closed',
  });
});

/* One lead dangling. */
DIALS.forEach((dial) => {
  const bat = G.battery();
  const r = G.part('resistor', { value: 220 });
  const mm = G.part('multimeter', { mode: dial });
  run({
    name: `meter-one-lead-open-${dial}`,
    parts: [bat, r, mm],
    wires: [G.wire(bat, '+', r, '1'), G.wire(r, '2', bat, '-'), G.wire(mm, 'PROBE', bat, '+')],
    /* The battery loop is closed through the resistor; only the meter lead is
       dangling, so this is not an open-circuit case. */
    kind: 'closed',
  });
});

/* ====================================================================== */
/* 5. Meter farms: up to 20 meters measuring the same thing                */
/* ====================================================================== */
POSITIONS.forEach((pos) => {
  [2, 5, 10, 20].forEach((n) => {
    DIALS.forEach((dial) => {
      if (pos === 'series' && dial === 'resistance') return; // degenerate
      const c = G.meterFarm(n, dial, pos);
      run({ name: `meterfarm-${n}-${pos}-${dial}`, parts: c.parts, wires: c.wires, kind: 'closed' });
    });
  });
});

/* ====================================================================== */
/* 6. Battery stacks and mismatched batteries                              */
/* ====================================================================== */
['pp3', 'aa', 'aaa', 'aa2', 'c', 'd', 'li-ion', 'cr2032', 'custom'].forEach((cell) => {
  for (let n = 1; n <= 20; n += 1) {
    const c = G.batteryStack(n, cell, 100);
    run({ name: `stack-${n}x${cell}`, parts: c.parts, wires: c.wires, kind: 'closed' });
  }
});
[
  ['pp3', 'aa'],
  ['pp3', 'li-ion'],
  ['cr2032', 'aa'],
  ['aaa', 'd'],
].forEach((types) => {
  const c = G.parallelBatteries(types);
  run({ name: `parallel-batteries-${types.join('+')}`, parts: c.parts, wires: c.wires, kind: 'closed' });
});
/* A battery stack driving an LED (real series-string behaviour). */
for (let n = 1; n <= 12; n += 1) {
  const bats = [];
  for (let i = 0; i < n; i += 1) bats.push(G.battery({ cellType: 'aa', voltage: 1.5 }));
  const r = G.part('resistor', { value: 220 });
  const led = G.part('led', { color: 'red' });
  const parts = bats.concat([r, led]);
  const wires = [];
  for (let i = 0; i < n - 1; i += 1) wires.push(G.wire(bats[i], '+', bats[i + 1], '-'));
  wires.push(G.wire(bats[n - 1], '+', r, '1'), G.wire(r, '2', led, 'A'), G.wire(led, 'C', bats[0], '-'));
  run({ name: `stack-${n}xaa-led`, parts, wires, kind: 'closed' });
}

/* ====================================================================== */
/* 7. Capacitors: up to 20, series and parallel                           */
/* ====================================================================== */
[2, 3, 5, 10, 20].forEach((n) => {
  ['parallel', 'series'].forEach((mode) => {
    const c = G.capacitorBank(n, mode, 100);
    c.exactCapTarget = n === 1;
    run({ name: `caps-${n}-${mode}`, parts: c.parts, wires: c.wires, kind: 'cap' });
    Checks.checkCapacitors(AC, c, (k, d, det) => report(k, d, det));
  });
});

/* Pure resistor networks with NO supply: the only case where an ohmmeter gives a
   real number, and therefore the case that tests its arithmetic. */
[1, 2, 3, 5, 10, 20].forEach((n) => {
  [10, 220, 1000, 100000].forEach((value) => {
    ['series', 'parallel'].forEach((mode) => {
      const c = G.ohmmeterNetwork(n, mode, value);
      run({ name: `ohms-${n}-${mode}-${value}`, parts: c.parts, wires: c.wires, kind: 'closed' });
    });
  });
});

/* The charging curve, against the closed-form RC exponential. */
[
  [1000, 100],
  [220, 470],
  [10000, 10],
  [100, 1000],
].forEach(([R, uf]) => {
  const c = G.capacitorBank(1, 'parallel', uf);
  c.r.props.value = R;
  c.caps[0].props.value = uf;
  circuitCount += 1;
  Checks.checkCapacitorDynamics(AC, c, report);
});

/* A capacitor measured by an ohmmeter (must not "read" a resistance). */
{
  const cap = G.part('capacitor', { value: 100 });
  const mm = G.part('multimeter', { mode: 'resistance' });
  run({
    name: 'ohmmeter-across-capacitor',
    parts: [cap, mm],
    wires: [G.wire(mm, 'PROBE', cap, '1'), G.wire(mm, 'COM', cap, '2')],
    kind: 'closed',
  });
}

/* ====================================================================== */
/* 8. Open circuits                                                       */
/* ====================================================================== */
{
  const c = G.openLedLoop();
  run({ name: 'open-led-loop', parts: c.parts, wires: c.wires, kind: 'open' });
}
for (let n = 1; n <= 5; n += 1) {
  const chain = [];
  for (let i = 0; i < n; i += 1) chain.push(G.part('resistor', { value: 100 }));
  const c = G.seriesLoop(chain, { openLoop: true });
  run({ name: `open-${n}R`, parts: c.parts, wires: c.wires, kind: 'open' });
}
/* A voltmeter across a battery in an otherwise open circuit: it should read the
   EMF minus its own 10 MOhm loading, i.e. the full battery voltage. */
{
  const bat = G.battery({ charge: 100 });
  const mm = G.part('multimeter', { mode: 'voltage' });
  run({
    name: 'voltmeter-across-open-battery',
    parts: [bat, mm],
    wires: [G.wire(mm, 'PROBE', bat, '+'), G.wire(mm, 'COM', bat, '-')],
    kind: 'open',
  });
}

/* ====================================================================== */
/* 9. Arduino boards                                                      */
/* ====================================================================== */
[1, 2, 5, 10, 20].forEach((n) => {
  const c = G.arduinoFarm(n);
  run({ name: `arduino-${n}boards`, parts: c.parts, wires: c.wires, kind: 'arduino', code: c.code });
});
/* A board driving a resistor + LED, with a voltmeter on the pin and an ammeter
   in the LED branch: the two must agree with Ohm's law. */
[100, 220, 1000, 10000].forEach((value) => {
  const board = G.part('arduino-uno', {});
  const r = G.part('resistor', { value });
  const led = G.part('led', { color: 'red' });
  const vm = G.part('multimeter', { mode: 'voltage' });
  const am = G.part('multimeter', { mode: 'current' });
  const code = 'void setup(){ pinMode(8, OUTPUT); }\nvoid loop(){ digitalWrite(8, HIGH); }';
  run({
    name: `arduino-led-${value}`,
    parts: [board, r, led, vm, am],
    wires: [
      G.wire(board, 'D8', am, 'PROBE'),
      G.wire(am, 'COM', r, '1'),
      G.wire(r, '2', led, 'A'),
      G.wire(led, 'C', board, 'GND'),
      G.wire(vm, 'PROBE', board, 'D8'),
      G.wire(vm, 'COM', board, 'GND'),
    ],
    kind: 'arduino',
    code,
  });
});

/* ====================================================================== */
/* 9b. Several meters around one LED, in different positions at once      */
/* ====================================================================== */
[100, 220, 1000, 10000].forEach((value) => {
  const bat = G.battery();
  const r = G.part('resistor', { value });
  const led = G.part('led', { color: 'red' });
  const vR = G.part('multimeter', { mode: 'voltage' });
  const vL = G.part('multimeter', { mode: 'voltage' });
  const aM = G.part('multimeter', { mode: 'current' });
  run({
    name: 'led-three-meters-' + value,
    parts: [bat, aM, r, led, vR, vL],
    wires: [
      G.wire(bat, '+', aM, 'PROBE'),
      G.wire(aM, 'COM', r, '1'),
      G.wire(r, '2', led, 'A'),
      G.wire(led, 'C', bat, '-'),
      G.wire(vR, 'PROBE', r, '1'),
      G.wire(vR, 'COM', r, '2'),
      G.wire(vL, 'PROBE', led, 'A'),
      G.wire(vL, 'COM', led, 'C'),
    ],
    kind: 'closed',
  });
});

/* ====================================================================== */
/* 10. Random mixed circuits up to 20 parts                              */
/* ====================================================================== */
const RANDOM_COUNT = Number(process.env.RANDOM_COUNT || 1500);
for (let seed = 1; seed <= RANDOM_COUNT; seed += 1) {
  const c = G.randomCircuit(seed);
  if (c.parts.length > 22) continue;
  run({ name: 'random-' + seed, parts: c.parts, wires: c.wires, kind: 'closed' });
}

/* Random circuits that DO contain capacitors: judged only on their settled
   voltages and the zero current a charged capacitor draws. */
for (let seed = 1; seed <= Math.floor(RANDOM_COUNT / 3); seed += 1) {
  const c = G.randomCircuit(seed + 100000, { caps: true });
  if (!c.parts.some((p) => p.type === 'capacitor')) continue;
  if (c.parts.length > 22) continue;
  circuitCount += 1;
  const wrapped = {
    name: 'random-caps-' + seed,
    parts: c.parts,
    wires: c.wires,
    kind: 'cap',
    caps: c.parts.filter((p) => p.type === 'capacitor'),
  };
  Checks.checkCapacitors(AC, wrapped, report);
}

/* ====================================================================== */
/* Summary                                                                */
/* ====================================================================== */
const byKind = new Map();
findings.forEach((f) => {
  if (!byKind.has(f.kind)) byKind.set(f.kind, []);
  byKind.get(f.kind).push(f);
});

console.log(`circuits audited: ${circuitCount}`);
console.log(
  `comparisons: ${Checks.stats.battery} battery currents, ${Checks.stats.led} LED currents, ` +
    `${Checks.stats.meterVoltage} voltmeter readings, ${Checks.stats.meterCurrent} ammeter readings, ` +
    `${Checks.stats.meterOhms} ohmmeter readings`
);
console.log(`circuits skipped as ambiguous (a part at its rating): ${Checks.stats.ambiguous}`);
console.log(`findings: ${findings.length}\n`);
[...byKind.entries()]
  .sort((a, b) => b[1].length - a[1].length)
  .forEach(([kind, list]) => {
    console.log(`[${kind}] ${list.length}`);
    const shown = verbose ? list : list.slice(0, 4);
    shown.forEach((f) => console.log(`   ${f.circuit}  --  ${f.detail}`));
    if (!verbose && list.length > shown.length) {
      console.log(`   ... ${list.length - shown.length} more`);
    }
  });

const outDir = path.join(__dirname, '..', '..', '.tmp');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'mega-audit-findings.json'), JSON.stringify(findings, null, 2));
console.log(`\nwrote ${path.join('.tmp', 'mega-audit-findings.json')}`);
