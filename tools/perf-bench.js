'use strict';
/* Lightweight performance guard for the simulation hot paths fixed by the
 * all-combinations audit. Measures warm steady-state timings on six
 * representative circuits and fails if they regress past generous ceilings
 * (roughly 4-6x the optimized timings, well below the old pre-optimization
 * timings they guard against).
 */
const { performance } = require('perf_hooks');
const { loadCatalogue } = require('./sweep-common');

const AC = loadCatalogue();
let seq = 0;
function P(type, props) {
  const def = AC.catalog[type];
  const defaults = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return {
    id: 'p' + ++seq,
    type,
    x: seq * 700,
    y: 0,
    rot: 0,
    props: Object.assign({}, defaults, props || {}),
  };
}
const W = (a, ap, b, bp) => ({ id: 'w' + ++seq, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function bench(name, limitMs, iterations, doUpdate, build) {
  seq = 0;
  const { parts, wires } = build();
  const sim = new AC.Sim({ parts, wires, code: '' });
  /* warm up JIT + derived caches */
  const warmups = doUpdate ? 3 : 2;
  for (let i = 0; i < warmups; i++) {
    if (doUpdate) sim.update(16);
    else {
      sim.update(1);
      sim.states();
    }
  }
  const samples = [];
  for (let run = 0; run < 5; run++) {
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      if (doUpdate) sim.update(16);
      else {
        sim.update(1);
        sim.states();
      }
    }
    samples.push((performance.now() - t0) / iterations);
  }
  const ms = median(samples);
  return { name, ms, limitMs, ok: ms <= limitMs };
}

function circuits() {
  const out = [];
  out.push(
    bench('simple LED blink states()', 1.0, 100, false, () => {
      const u = P('arduino-uno');
      const r = P('resistor', { value: 220 });
      const l = P('led', { color: 'red' });
      return {
        parts: [u, r, l],
        wires: [W(u, 'D9', r, '1'), W(r, '2', l, 'A'), W(l, 'C', u, 'GND')],
      };
    })
  );
  out.push(
    bench('AC R+LED ammeter+voltmeter states()', 2.0, 30, false, () => {
      const ac = P('ac-source', { voltage: 5, frequency: 50 });
      const r = P('resistor', { value: 220 });
      const l = P('led', { color: 'red' });
      const am = P('multimeter', { mode: 'current' });
      const vm = P('multimeter', { mode: 'voltage' });
      return {
        parts: [ac, r, l, am, vm],
        wires: [
          W(ac, '1', am, 'PROBE'),
          W(am, 'COM', r, '1'),
          W(r, '2', l, 'A'),
          W(l, 'C', ac, '2'),
          W(vm, 'PROBE', l, 'A'),
          W(vm, 'COM', l, 'C'),
        ],
      };
    })
  );
  out.push(
    bench('10 servos + ammeter on Uno states()', 1.5, 50, false, () => {
      const u = P('arduino-uno');
      const am = P('multimeter', { mode: 'current' });
      const parts = [u, am];
      const wires = [W(u, '5V', am, 'PROBE')];
      for (let i = 0; i < 10; i++) {
        const sv = P('servo');
        parts.push(sv);
        wires.push(W(am, 'COM', sv, 'V'), W(sv, 'G', u, 'GND'));
      }
      return { parts, wires };
    })
  );
  out.push(
    bench('10x series capacitor bank update()', 1.0, 50, true, () => {
      const b = P('battery-9v', { voltage: 9, charge: 100 });
      const r = P('resistor', { value: 1000 });
      const caps = Array.from({ length: 10 }, () => P('capacitor', { value: 100, voltage: 25 }));
      const parts = [b, r, ...caps];
      const wires = [W(b, '+', r, '1')];
      let prev = r;
      for (const c of caps) {
        wires.push(W(prev, '2', c, '1'));
        prev = c;
      }
      wires.push(W(prev, '2', b, '-'));
      return { parts, wires };
    })
  );
  out.push(
    bench('2x2 capacitor bank update()', 0.6, 50, true, () => {
      const b = P('battery-9v', { voltage: 9, charge: 100 });
      const r = P('resistor', { value: 1000 });
      const caps = Array.from({ length: 4 }, () => P('capacitor', { value: 100, voltage: 25 }));
      const parts = [b, r, ...caps];
      const wires = [W(b, '+', r, '1')];
      for (let i = 0; i < 2; i++) {
        const c1 = caps[2 * i];
        const c2 = caps[2 * i + 1];
        wires.push(W(r, '2', c1, '1'), W(c1, '2', c2, '1'), W(c2, '2', b, '-'));
      }
      return { parts, wires };
    })
  );
  out.push(
    bench('4 Uno boards with LEDs states()', 10.0, 20, false, () => {
      const parts = [];
      const wires = [];
      for (let i = 0; i < 4; i++) {
        const u = P('arduino-uno');
        const r = P('resistor', { value: 220 });
        const l = P('led', { color: 'red' });
        parts.push(u, r, l);
        wires.push(W(u, '5V', r, '1'), W(r, '2', l, 'A'), W(l, 'C', u, 'GND'));
      }
      return { parts, wires };
    })
  );
  return out;
}

const results = circuits();
console.log('Simulation performance guard (warm median):\n');
let failed = 0;
for (const r of results) {
  console.log(
    `${r.ok ? '  ok  ' : '  FAIL'} ${r.name.padEnd(40)} ${r.ms.toFixed(3)} ms  (limit ${r.limitMs.toFixed(1)} ms)`
  );
  if (!r.ok) failed++;
}
if (failed) {
  console.error(`\n${failed} performance benchmark(s) exceeded their limit.`);
  process.exit(1);
}
console.log('\nAll performance benchmarks within limits.');
