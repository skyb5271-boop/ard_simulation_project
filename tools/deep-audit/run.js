/* Deep audit driver: up to thirty of every part, open and closed, series and
 * parallel, every meter dial moved without moving the meter -- and the two parts
 * the earlier audits never touched (HC-SR04 distance sensor, piezo buzzer) plus
 * several boards running a sketch.
 *
 * Usage:
 *   node tools/deep-audit/run.js [--verbose]
 *
 * Physics for resistors, LEDs, batteries, capacitors and meters is judged by the
 * independent solver in tools/mega-audit/oracle.js. Parts that solver does not
 * model are judged by the laws stated in tools/deep-audit/checks.js.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const G = require(path.join(__dirname, '..', 'mega-audit', 'gens.js'));
const Checks = require(path.join(__dirname, '..', 'mega-audit', 'checks.js'));
const D = require('./gens.js');
const Deep = require('./checks.js');

const AC = G.AC;
const verbose = process.argv.includes('--verbose');
const MAX = 30;

const findings = [];
const seen = new Set();
function report(kind, circuit, detail) {
  const sig = kind + '|' + circuit + '|' + detail;
  if (seen.has(sig)) return;
  seen.add(sig);
  findings.push({ kind, circuit, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
}

let circuitCount = 0;
const run = (c) => {
  circuitCount += 1;
  Checks.checkCircuit(AC, c, report);
  return c;
};
const runDeep = (c) => {
  circuitCount += 1;
  const st = c.kind === 'buzzer' ? Deep.checkBuzzer(AC, c, report) : null;
  if (c.kind === 'ultrasonic') Deep.checkUltrasonic(AC, c, report);
  if (c.kind === 'boards') Deep.checkBoards(AC, c, report);
  return st;
};

/* ====================================================================== */
/* 1. Resistors: 1..30 in series, 1..30 in parallel, mixed values          */
/* ====================================================================== */
for (let n = 1; n <= MAX; n += 1) {
  const chain = [];
  for (let i = 0; i < n; i += 1) chain.push(G.part('resistor', { value: 100 * (i + 1) }));
  const c = G.seriesLoop(chain);
  run({ name: 'series-' + n + 'R', parts: c.parts, wires: c.wires, kind: 'closed' });
}
[10, 100, 220, 1000, 1000000].forEach((value) => {
  for (let n = 1; n <= MAX; n += 1) {
    const c = G.parallelBank(n, value);
    run({ name: 'parallel-' + n + 'x' + value, parts: c.parts, wires: c.wires, kind: 'closed' });
  }
});
[2, 3, 5, 10, 20, 30].forEach((n) => {
  const bat = G.battery();
  const rs = [];
  for (let i = 0; i < n; i += 1) rs.push(G.part('resistor', { value: 100 * (i + 1) }));
  const parts = [bat].concat(rs);
  const wires = [];
  rs.forEach((r) => wires.push(G.wire(bat, '+', r, '1'), G.wire(r, '2', bat, '-')));
  run({ name: 'parallel-mixed-' + n, parts, wires, kind: 'closed' });
});

/* ====================================================================== */
/* 2. LEDs: 1..30 in series with a resistor, and in parallel              */
/* ====================================================================== */
for (let n = 1; n <= MAX; n += 1) {
  const chain = [G.part('resistor', { value: 100 })];
  for (let i = 0; i < n; i += 1) chain.push(G.part('led', { color: i % 4 === 0 ? 'blue' : 'red' }));
  const c = G.seriesLoop(chain);
  run({ name: 'series-' + n + 'leds', parts: c.parts, wires: c.wires, kind: 'closed' });
}
for (let n = 1; n <= MAX; n += 1) {
  const bat = G.battery({ cellType: 'aa', voltage: 1.5 });
  const r = G.part('resistor', { value: 100 });
  const leds = [];
  for (let i = 0; i < n; i += 1) leds.push(G.part('led', { color: 'red' }));
  const parts = [bat, r].concat(leds);
  const wires = [G.wire(bat, '+', r, '1')];
  leds.forEach((l) => wires.push(G.wire(r, '2', l, 'A'), G.wire(l, 'C', bat, '-')));
  run({ name: 'parallel-' + n + 'leds', parts, wires, kind: 'closed' });
}

/* ====================================================================== */
/* 3. Batteries: stacks of 1..30 in every chemistry, mismatched in parallel */
/* ====================================================================== */
['pp3', 'aa', 'aaa', 'aa2', 'c', 'd', 'li-ion', 'cr2032', 'custom'].forEach((cell) => {
  for (let n = 1; n <= MAX; n += 1) {
    const c = G.batteryStack(n, cell, 100);
    run({ name: 'stack-' + n + 'x' + cell, parts: c.parts, wires: c.wires, kind: 'closed' });
  }
});
[
  ['pp3', 'aa'],
  ['pp3', 'li-ion'],
  ['cr2032', 'aa'],
  ['aaa', 'd'],
  ['aa2', 'c'],
].forEach((types) => {
  const c = G.parallelBatteries(types);
  run({ name: 'parallel-batteries-' + types.join('+'), parts: c.parts, wires: c.wires, kind: 'closed' });
});

/* ====================================================================== */
/* 4. Capacitors: 1..30 series and parallel, plus the charging curve      */
/* ====================================================================== */
[1, 2, 3, 5, 10, 20, 30].forEach((n) => {
  ['parallel', 'series'].forEach((mode) => {
    const c = G.capacitorBank(n, mode, 100);
    run({ name: 'caps-' + n + '-' + mode, parts: c.parts, wires: c.wires, kind: 'cap' });
    Checks.checkCapacitors(AC, c, (k, d, det) => report(k, d, det));
  });
});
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

/* ====================================================================== */
/* 5. Meters: 30 in a farm, and the same meter with every dial            */
/* ====================================================================== */
const LOADS = [0.5, 10, 220, 1000, 10000, 1000000, 10000000];
const DIALS = ['voltage', 'current', 'resistance'];
const POSITIONS = ['parallel', 'series'];
POSITIONS.forEach((pos) => {
  DIALS.forEach((dial) => {
    LOADS.forEach((load) => {
      const c = G.meterCircuit(pos, dial, { load });
      run({ name: 'meter-' + pos + '-' + dial + '-' + load, parts: c.parts, wires: c.wires, kind: 'closed' });
    });
    [2, 5, 10, 20, 30].forEach((n) => {
      if (pos === 'series' && dial === 'resistance') return;
      const c = G.meterFarm(n, dial, pos);
      run({
        name: 'meterfarm-' + n + '-' + pos + '-' + dial,
        parts: c.parts,
        wires: c.wires,
        kind: 'closed',
      });
    });
  });
});

/* ====================================================================== */
/* 6. Multi-board sketches                                                */
/* ====================================================================== */
[1, 2, 3, 5, 10, 20, 30].forEach((n) => {
  const c = D.boardWithLoad(n, 'led');
  runDeep({ name: c.name, parts: c.parts, wires: c.wires, code: c.code, kind: 'boards', meta: c.meta });
  const m = D.boardWithLoad(n, 'meter');
  runDeep({ name: m.name, parts: m.parts, wires: m.wires, code: m.code, kind: 'boards', meta: m.meta });
});

/* ====================================================================== */
/* 7. Buzzers                                                            */
/* ====================================================================== */
[1, 2, 10, 30].forEach((n) => {
  runDeep({ ...D.buzzerCircuit(n, { meterAcross: true }), kind: 'buzzer' });
  runDeep({ ...D.buzzerCircuit(n, { series: 'meter' }), kind: 'buzzer' });
  runDeep({ ...D.buzzerCircuit(n, { series: 'resistor', resistor: 1000 }), kind: 'buzzer' });
  runDeep({ ...D.buzzerCircuit(n, { feeding: 'battery' }), kind: 'buzzer' });
});
[1, 30].forEach((n) => {
  runDeep({ ...D.buzzerCircuit(n, { mode: 'shorted' }), kind: 'buzzer' });
  runDeep({ ...D.buzzerCircuit(n, { mode: 'floating' }), kind: 'buzzer' });
  runDeep({ ...D.buzzerCircuit(n, { pins: 'many' }), kind: 'buzzer' });
});

/* ====================================================================== */
/* 8. Distance sensors                                                   */
/* ====================================================================== */
[2, 10, 40, 100, 200].forEach((distance) => {
  runDeep({ ...D.sensorCircuit({ distance }), kind: 'ultrasonic' });
});
[1, 4, 8].forEach((perBoard) => {
  runDeep({ ...D.sensorCircuit({ perBoard }), kind: 'ultrasonic' });
});
[2, 4].forEach((boards) => {
  runDeep({ ...D.sensorCircuit({ perBoard: 8, boards }), kind: 'ultrasonic' });
});
['shorted', 'meter', 'resistor'].forEach((echo) => {
  [1, 8].forEach((perBoard) => {
    runDeep({ ...D.sensorCircuit({ perBoard, echo }), kind: 'ultrasonic' });
  });
});
runDeep({ ...D.sensorCircuit({ powered: false }), kind: 'ultrasonic' });

/* A sensor with no trigger pulse at all: pulseIn must time out with 0. */
{
  const u = D.part('arduino-uno');
  const s = D.part('ultrasonic', { distance: 40 });
  const wires = [
    D.wire(u, '5V', s, 'VCC'),
    D.wire(u, 'GND', s, 'GND'),
    D.wire(u, 'D10', s, 'ECHO'),
    D.wire(u, 'D9', s, 'TRIG'),
  ];
  const sim = new AC.Sim({ parts: [u, s], wires, code: '' });
  circuitCount += 1;
  const us = sim.pulseIn('D10', 1, 100000);
  if (us !== 0) report('echo-without-trigger', 'untriggered HC-SR04', { pulseIn: us + ' us', expected: 0 });
}

/* Supply current and the 5 V rail budget. */
Deep.checkSensorSupply(AC, D).forEach((f) => report(f.kind, f.name, f.detail));

/* ====================================================================== */
/* 9. Random mixed circuits (resistors, LEDs, batteries, caps, meters)     */
/* ====================================================================== */
const RANDOM_COUNT = Number(process.env.RANDOM_COUNT || 1200);
for (let seed = 1; seed <= RANDOM_COUNT; seed += 1) {
  const c = G.randomCircuit(seed);
  if (c.parts.length > 26) continue;
  run({ name: 'random-' + seed, parts: c.parts, wires: c.wires, kind: 'closed' });
}
for (let seed = 1; seed <= Math.floor(RANDOM_COUNT / 3); seed += 1) {
  const c = G.randomCircuit(seed + 900000, { caps: true });
  if (!c.parts.some((p) => p.type === 'capacitor') || c.parts.length > 26) continue;
  circuitCount += 1;
  Checks.checkCapacitors(
    AC,
    {
      name: 'random-caps-' + seed,
      parts: c.parts,
      wires: c.wires,
      kind: 'cap',
      caps: c.parts.filter((p) => p.type === 'capacitor'),
    },
    report
  );
}

/* ====================================================================== */
/* 10. Mixed circuits: every requested element in one circuit              */
/* ====================================================================== */
const MIXED = Number(process.env.MIXED_COUNT || 400);
for (let seed = 1; seed <= MIXED; seed += 1) {
  const c = D.mixedCircuit(seed);
  circuitCount += 1;
  Deep.checkMixed(AC, c, report);
}

/* ====================================================================== */
/* Summary                                                               */
/* ====================================================================== */
const byKind = new Map();
findings.forEach((f) => {
  if (!byKind.has(f.kind)) byKind.set(f.kind, []);
  byKind.get(f.kind).push(f);
});

console.log('circuits audited: ' + circuitCount);
console.log(
  'comparisons: ' +
    Checks.stats.battery +
    ' battery currents, ' +
    Checks.stats.led +
    ' LED currents, ' +
    Checks.stats.meterVoltage +
    ' voltmeter readings, ' +
    Checks.stats.meterCurrent +
    ' ammeter readings, ' +
    Checks.stats.meterOhms +
    ' ohmmeter readings, ' +
    Deep.stats.buzzerSound +
    ' buzzer sound states, ' +
    Deep.stats.buzzerPinVolts +
    ' pin voltages at a tone, ' +
    Deep.stats.echoPulse +
    ' echo pulses, ' +
    Deep.stats.echoBlocked +
    ' blocked-echo cases, ' +
    Deep.stats.echoThroughMeter +
    ' echo-through-a-part cases, ' +
    Deep.stats.boardLeds +
    ' board loads'
);
console.log('findings: ' + findings.length + '\n');
[...byKind.entries()]
  .sort((a, b) => b[1].length - a[1].length)
  .forEach(([kind, list]) => {
    console.log('[' + kind + '] ' + list.length);
    (verbose ? list : list.slice(0, 3)).forEach((f) => console.log('   ' + f.circuit + '  --  ' + f.detail));
    if (!verbose && list.length > 3) console.log('   ... ' + (list.length - 3) + ' more');
  });

const outDir = path.join(__dirname, '..', '..', '.tmp');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'deep-audit-findings.json'), JSON.stringify(findings, null, 2));
console.log('\nwrote .tmp/deep-audit-findings.json');
