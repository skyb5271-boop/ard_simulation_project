'use strict';
/* Extended fuzz / interaction coverage for the coupled nonlinear capacitor
 * solver, multi-frequency AC measurements, cache warming/invalidation,
 * PWM + capacitor circuits, AC sources on Arduino pins, and multi-board
 * shared-ground circuits. */
const { loadCatalogue } = require('../tools/sweep-common');
const AC = loadCatalogue();

let n = 0,
  passed = 0,
  failed = 0;
const ok = (name, cond, detail) => {
  if (cond) passed++;
  else failed++;
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond ? '' : '   → ' + JSON.stringify(detail)));
};
const near = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= tol;

function mk(type, props) {
  const def = AC.catalog[type];
  const defaults = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return {
    id: type + '_' + ++n,
    type,
    x: n * 700,
    y: 0,
    rot: 0,
    props: Object.assign({}, defaults, props || {}),
  };
}
const w = (a, ap, b, bp) => ({ id: 'w' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
const simOf = (parts, wires) => new AC.Sim({ parts, wires, code: '' });
const statesOf = (parts, wires) => {
  const sim = simOf(parts, wires);
  return { sim, st: sim.states() };
};

console.log('\nA. Nonlinear capacitor-bank property sweep (series/parallel/mixed + LED)');
function buildLedCap(R, Cv, branches, M, unequal) {
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const r = mk('resistor', { value: R });
  const led = mk('led', { color: 'red' });
  const parts = [bat, r, led];
  const wires = [w(bat, '+', r, '1'), w(r, '2', led, 'A'), w(led, 'C', bat, '-')];
  const caps = [];
  for (let i = 0; i < branches; i++) {
    let prev = r;
    let pp = '2';
    for (let j = 0; j < M; j++) {
      const cv = unequal && j === 1 ? Cv * 2 : Cv;
      const c = mk('capacitor', { value: cv, voltage: 25 });
      caps.push({ c, branch: i, cv });
      parts.push(c);
      wires.push(w(prev, pp, c, '1'));
      prev = c;
      pp = '2';
    }
    wires.push(w(prev, pp, bat, '-'));
  }
  return { sim: simOf(parts, wires), caps, led };
}
for (const R of [220, 1000]) {
  for (const Cv of [10, 100]) {
    for (const [branches, M, unequal] of [
      [1, 2, false],
      [1, 5, false],
      [2, 2, false],
      [2, 3, false],
      [1, 2, true],
    ]) {
      const b = buildLedCap(R, Cv, branches, M, unequal);
      for (let i = 0; i < 100; i++) b.sim.update(10);
      const st = b.sim.states();
      const ledI = st[b.led.id].current;
      const map = {};
      for (const item of b.caps) {
        (map[item.branch] = map[item.branch] || []).push({ v: st[item.c.id].volts, cv: item.cv });
      }
      const totals = Object.values(map).map((arr) => arr.reduce((a, x) => a + x.v, 0));
      const branchEqual = Math.max(...totals) - Math.min(...totals) < 0.02;
      let divOk = true;
      for (const arr of Object.values(map)) {
        for (let j = 0; j < arr.length - 1; j++) {
          const ratio = arr[j].v / arr[j + 1].v;
          const exp = arr[j + 1].cv / arr[j].cv;
          if (!isFinite(ratio) || Math.abs(ratio - exp) > 0.06 + 0.06 * exp) divOk = false;
        }
      }
      const vLed = ledI > 1e-6 ? 1.8 + ledI * 10 : totals[0];
      const tag = `R=${R} C=${Cv}uF branches=${branches} M=${M}${unequal ? ' unequal' : ''}`;
      ok(
        `${tag}: branch totals equal, inverse-C division, KVL with LED`,
        isFinite(ledI) && !st[b.led.id].burned && branchEqual && divOk && Math.abs(totals[0] - vLed) < 0.04,
        { ledI, totals, vLed }
      );
    }
  }
}
{
  const cases = [
    [220, 10, 2, false],
    [220, 10, 3, true],
    [1000, 100, 5, false],
  ];
  for (const [R, Cv, M, unequal] of cases) {
    const a = buildLedCap(R, Cv, 1, M, unequal);
    for (let i = 0; i < 100; i++) a.sim.update(10);
    const b = buildLedCap(R, Cv, 1, M, unequal);
    for (let i = 0; i < 10; i++) b.sim.update(100);
    const sa = a.sim.states();
    const sb = b.sim.states();
    const maxDiff = Math.max(...a.caps.map((x, i) => Math.abs(sa[x.c.id].volts - sb[b.caps[i].c.id].volts)));
    ok(
      `step-size equivalence R=${R} C=${Cv}uF M=${M}${unequal ? ' unequal' : ''} (10 ms vs 100 ms steps)`,
      maxDiff < 0.03,
      { maxDiff }
    );
  }
}

console.log('\nB. Multi-frequency AC property checks (linear R/C + nonlinear LED)');
function acTwoFreq(f1, f2, v1, v2) {
  n = 0;
  const s1 = mk('ac-source', { voltage: v1, frequency: f1 });
  const s2 = mk('ac-source', { voltage: v2, frequency: f2 });
  return { s1, s2 };
}
for (const [f1, f2, v1, v2, R, Cuf] of [
  [50, 100, 5, 3, 1000, 1],
  [50, 60, 5, 2, 220, 0],
  [100, 150, 4, 2, 470, 10],
]) {
  n = 0;
  const { s1, s2 } = acTwoFreq(f1, f2, v1, v2);
  const am = mk('multimeter', { mode: 'current' });
  const vr = mk('multimeter', { mode: 'voltage' });
  const vc = mk('multimeter', { mode: 'voltage' });
  const r = mk('resistor', { value: R });
  const c = mk('capacitor', { value: Cuf, voltage: 25 });
  const parts = [s1, s2, am, r, c, vr, vc];
  const wires = [
    w(s1, '2', s2, '1'),
    w(s1, '1', am, 'PROBE'),
    w(am, 'COM', r, '1'),
    w(r, '2', vr, 'PROBE'),
    w(vr, 'COM', r, '1'),
  ];
  if (Cuf > 0) {
    wires.push(w(r, '2', c, '1'), w(c, '2', s2, '2'), w(vc, 'PROBE', c, '1'), w(vc, 'COM', c, '2'));
  } else {
    wires.push(w(r, '2', s2, '2'), w(vc, 'PROBE', s2, '2'), w(vc, 'COM', s2, '2'));
  }
  const { st } = statesOf(parts, wires);
  let expectedI2 = 0,
    expectedVR2 = 0,
    expectedVC2 = 0;
  for (const [f, v] of [
    [f1, v1],
    [f2, v2],
  ]) {
    const Vrms = v / Math.SQRT2;
    const Xc = Cuf > 0 ? 1 / (2 * Math.PI * f * Cuf * 1e-6) : 0;
    const Z = Math.hypot(R, Xc);
    const I = Vrms / Z;
    expectedI2 += I * I;
    expectedVR2 += I * R * (I * R);
    expectedVC2 += I * Xc * (I * Xc);
  }
  const expectedI = Math.sqrt(expectedI2),
    expectedVR = Math.sqrt(expectedVR2),
    expectedVC = Math.sqrt(expectedVC2);
  ok(
    `${f1}/${f2} Hz R=${R} C=${Cuf}uF: ammeter RMS matches quadrature analysis`,
    near(st[am.id].meter.value, expectedI, Math.max(2e-5, expectedI * 0.02)),
    { got: st[am.id].meter.value, expectedI }
  );
  ok(
    `${f1}/${f2} Hz R=${R} C=${Cuf}uF: resistor RMS voltage matches analysis`,
    near(st[vr.id].meter.value, expectedVR, Math.max(0.01, expectedVR * 0.02)),
    { got: st[vr.id].meter.value, expectedVR }
  );
  if (Cuf > 0) {
    ok(
      `${f1}/${f2} Hz R=${R} C=${Cuf}uF: capacitor RMS voltage matches analysis`,
      near(st[vc.id].meter.value, expectedVC, Math.max(0.01, expectedVC * 0.02)),
      { got: st[vc.id].meter.value, expectedVC }
    );
  }
}

console.log('\nC. Cold vs warmed cache equivalence, edits and invalidation');
{
  const buildAc = (freq, voltage) => {
    n = 0;
    const ac = mk('ac-source', { voltage, frequency: freq });
    const r = mk('resistor', { value: 220 });
    const led = mk('led', { color: 'red' });
    const am = mk('multimeter', { mode: 'current' });
    return {
      sim: simOf(
        [ac, r, led, am],
        [w(ac, '1', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', led, 'A'), w(led, 'C', ac, '2')]
      ),
      ac,
      am,
    };
  };
  for (const [freq, voltage] of [
    [50, 5],
    [60, 4],
    [100, 5],
  ]) {
    const warm = buildAc(freq, voltage);
    const cold = buildAc(freq, voltage);
    warm.sim.warmCaches();
    warm.sim.update(5);
    cold.sim.update(5);
    ok(
      `AC LED meter warmed/cold agree at ${freq} Hz, ${voltage} V`,
      near(warm.sim.states()[warm.am.id].meter.value, cold.sim.states()[cold.am.id].meter.value, 1e-9),
      [warm.sim.states()[warm.am.id].meter.value, cold.sim.states()[cold.am.id].meter.value]
    );
  }
  const edited = buildAc(50, 5);
  edited.sim.states();
  edited.ac.props.frequency = 60;
  edited.ac.props.voltage = 4;
  const fresh = buildAc(60, 4);
  ok(
    'AC waveform cache invalidates on frequency/voltage property edits',
    near(edited.sim.states()[edited.am.id].meter.value, fresh.sim.states()[fresh.am.id].meter.value, 1e-9),
    [edited.sim.states()[edited.am.id].meter.value, fresh.sim.states()[fresh.am.id].meter.value]
  );
  const buildCap = (R) => {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9, charge: 100 });
    const r = mk('resistor', { value: R });
    const c1 = mk('capacitor', { value: 100, voltage: 25 });
    const c2 = mk('capacitor', { value: 100, voltage: 25 });
    return {
      sim: simOf(
        [bat, r, c1, c2],
        [w(bat, '+', r, '1'), w(r, '2', c1, '1'), w(c1, '2', c2, '1'), w(c2, '2', bat, '-')]
      ),
      r,
      c1,
      c2,
    };
  };
  const w1 = buildCap(1000);
  const w2 = buildCap(1000);
  for (let i = 0; i < 10; i++) {
    w1.sim.update(100);
    w2.sim.update(100);
  }
  w1.sim.warmCaches();
  w1.r.props.value = 470;
  w2.r.props.value = 470;
  for (let i = 0; i < 5; i++) {
    w1.sim.update(100);
    w2.sim.update(100);
  }
  ok(
    'capacitor model cache invalidates on resistor value edit',
    near(w1.sim.states()[w1.c1.id].volts, w2.sim.states()[w2.c1.id].volts, 1e-9),
    [w1.sim.states()[w1.c1.id].volts, w2.sim.states()[w2.c1.id].volts]
  );
}

console.log('\nD. PWM + capacitor interactions');
{
  n = 0;
  const u = mk('arduino-uno');
  const r = mk('resistor', { value: 1000 });
  const c = mk('capacitor', { value: 100, voltage: 25 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const sim = simOf(
    [u, r, c, vm],
    [
      w(u, 'D9', r, '1'),
      w(r, '2', c, '1'),
      w(c, '2', u, 'GND'),
      w(vm, 'PROBE', c, '1'),
      w(vm, 'COM', u, 'GND'),
    ]
  );
  sim.writeAnalog('D9', 128);
  for (let i = 0; i < 200; i++) sim.update(10);
  const st = sim.states();
  ok(
    'PWM 50% through R1k charges 100 uF capacitor to the average 2.51 V',
    near(st[c.id].volts, 2.50955, 0.02) && near(st[vm.id].meter.value, 2.50955, 0.02),
    { cap: st[c.id].volts, meter: st[vm.id].meter.value }
  );
  n = 0;
  const u2 = mk('arduino-uno');
  const r2 = mk('resistor', { value: 220 });
  const l2 = mk('led', { color: 'red' });
  const c2 = mk('capacitor', { value: 100, voltage: 25 });
  const vm2 = mk('multimeter', { mode: 'voltage' });
  const sim2 = simOf(
    [u2, r2, l2, c2, vm2],
    [
      w(u2, 'D9', r2, '1'),
      w(r2, '2', l2, 'A'),
      w(l2, 'C', u2, 'GND'),
      w(r2, '2', c2, '1'),
      w(c2, '2', u2, 'GND'),
      w(vm2, 'PROBE', c2, '1'),
      w(vm2, 'COM', u2, 'GND'),
    ]
  );
  sim2.writeAnalog('D9', 128);
  for (let i = 0; i < 200; i++) sim2.update(10);
  const st2 = sim2.states();
  ok(
    'PWM LED + parallel capacitor settles to one clamped voltage, LED safe',
    near(st2[c2.id].volts, st2[vm2.id].meter.value, 0.001) &&
      st2[c2.id].volts > 1.7 &&
      st2[c2.id].volts < 1.95 &&
      !st2[l2.id].burned,
    { cap: st2[c2.id].volts, meter: st2[vm2.id].meter.value, burn: st2[l2.id].burned }
  );
}

console.log('\nE. AC source connected to Arduino analog/digital pins');
{
  n = 0;
  const u = mk('arduino-uno');
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r1 = mk('resistor', { value: 1000 });
  const r2 = mk('resistor', { value: 1000 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const am = mk('multimeter', { mode: 'current' });
  const sim = simOf(
    [u, ac, r1, r2, vm, am],
    [
      w(ac, '1', am, 'PROBE'),
      w(am, 'COM', r1, '1'),
      w(r1, '2', u, 'A0'),
      w(u, 'A0', r2, '1'),
      w(r2, '2', ac, '2'),
      w(vm, 'PROBE', u, 'A0'),
      w(vm, 'COM', ac, '2'),
      w(u, 'GND', ac, '2'),
    ]
  );
  sim.update(5);
  const st = sim.states();
  ok(
    'AC divider on A0: meter RMS and ammeter match 50 Hz analysis',
    near(st[vm.id].meter.value, 1.7677, 0.01) && near(st[am.id].meter.value, 0.001768, 2e-5),
    { vm: st[vm.id].meter.value, am: st[am.id].meter.value }
  );
  ok('AC peak at t=5 ms reads about mid-scale on A0', near(sim.readAnalog(0), 511, 2), sim.readAnalog(0));
  sim.update(5);
  ok('AC zero crossing at t=10 ms reads 0 on A0', sim.readAnalog(0) === 0, sim.readAnalog(0));
}
{
  n = 0;
  const u = mk('arduino-uno');
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r1 = mk('resistor', { value: 1000 });
  const r2 = mk('resistor', { value: 1000 });
  const sim = simOf(
    [u, ac, r1, r2],
    [w(ac, '1', r1, '1'), w(r1, '2', u, 'D2'), w(u, 'D2', r2, '1'), w(r2, '2', ac, '2'), w(u, 'GND', ac, '2')]
  );
  sim.update(5);
  const high = sim.readDigital('D2');
  sim.update(5);
  const low = sim.readDigital('D2');
  ok('AC divider on D2 reads HIGH at the positive peak and LOW at zero', high === 1 && low === 0, {
    high,
    low,
  });
}

console.log('\nF. Multi-board shared-ground circuits');
{
  n = 0;
  const u0 = mk('arduino-uno');
  const u1 = mk('arduino-uno');
  const r0 = mk('resistor', { value: 220 });
  const l0 = mk('led', { color: 'red' });
  const r1 = mk('resistor', { value: 220 });
  const l1 = mk('led', { color: 'blue' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [u0, u1, r0, l0, r1, l1, vm],
    [
      w(u0, '5V', r0, '1'),
      w(r0, '2', l0, 'A'),
      w(l0, 'C', u0, 'GND'),
      w(u1, '5V', r1, '1'),
      w(r1, '2', l1, 'A'),
      w(l1, 'C', u1, 'GND'),
      w(u0, 'GND', u1, 'GND'),
      w(vm, 'PROBE', u0, '5V'),
      w(vm, 'COM', u1, 'GND'),
    ]
  );
  ok(
    'shared-ground boards keep independent rail currents (red 13.9 mA, blue 7.8 mA)',
    near(st[u0.id].rail5, 0.0139, 0.001) && near(st[u1.id].rail5, 0.00783, 0.001),
    { b0: st[u0.id].rail5, b1: st[u1.id].rail5 }
  );
  ok(
    'voltmeter between board0 5V and shared board1 GND reads 5 V',
    near(st[vm.id].meter.value, 5, 0.01),
    st[vm.id].meter.value
  );
  ok('neither shared-ground board reports a fault', !st[u0.id].warning && !st[u1.id].warning, {
    b0: st[u0.id],
    b1: st[u1.id],
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
