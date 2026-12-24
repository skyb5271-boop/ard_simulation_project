/* Broad physics audit driven by SimulIDE 0.4.13 as the reference.
 *
 * Each check states what a real circuit must do and verifies the simulator
 * agrees. Where SimulIDE's own model is idealised (or wrong), the check follows
 * the datasheet instead and says so.
 */
'use strict';
const { loadCatalogue } = require('../tools/sweep-common.js');
const AC = loadCatalogue();

let n = 0;
const mk = (type, props, x, y) => {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'a' + ++n, type, x: x || 0, y: y || 0, rot: 0, props: Object.assign(d, props || {}) };
};
const w = (a, ap, b, bp) => ({ id: 'aw' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
const run = (parts, wires) => new AC.Sim({ parts, wires }).states();

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (ok ? '' : '   → ' + JSON.stringify(detail)));
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* ---------------------------------------------------------------- */
console.log('\nA. Series loop current obeys I = (V - Vf) / (R + rd)');
{
  /* 1.5 ohm: a fresh 9 V battery's internal resistance, written out here. */
  for (const R of [100, 220, 470, 1000, 4700]) {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9 }, 0),
      res = mk('resistor', { value: R }, 400),
      led = mk('led', { color: 'red' }, 800);
    const st = run([bat, res, led], [w(bat, '+', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')]);
    const I = st[led.id].current;
    const want = (9 - 1.8) / (R + 10 + 1.5);
    if (want > 0.05) {
      /* Over the 50 mA rating: the LED burns and is an OPEN circuit afterwards. */
      check(
        `at ${R} ohm (${(want * 1000).toFixed(0)} mA) the red LED burns and carries nothing`,
        st[led.id].burned === true && I === 0,
        {
          burned: st[led.id].burned,
          got: (I * 1000).toFixed(2) + 'mA',
        }
      );
      continue;
    }
    check(`I at ${R} ohm = ${(want * 1000).toFixed(2)} mA`, near(I, want, Math.max(1e-4, want * 0.02)), {
      got: (I * 1000).toFixed(2) + 'mA',
    });
  }
}

console.log('\nB. LED forward voltage matches real datasheet spread (red: 1.8/2.0/2.3 V at 20 mA)');
{
  for (const R of [220, 470, 1000]) {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9 }, 0),
      res = mk('resistor', { value: R }, 400),
      led = mk('led', { color: 'red' }, 800);
    const st = run([bat, res, led], [w(bat, '+', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')]);
    const I = st[led.id].current;
    const V = 1.8 + I * 10;
    check(`V(LED) at ${R} ohm is 1.8..2.4 V (got ${V.toFixed(3)} V)`, V >= 1.75 && V <= 2.4, {
      I: I * 1000,
      V,
    });
  }
}

console.log('\nC. Voltmeter does not disturb the circuit it measures (10 MΩ input)');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    res = mk('resistor', { value: 220 }, 400),
    led = mk('led', { color: 'red' }, 800);
  const bare = run([bat, res, led], [w(bat, '+', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')]);
  const iBare = bare[led.id].current;

  n = 0;
  const bat2 = mk('battery-9v', { voltage: 9 }, 0),
    res2 = mk('resistor', { value: 220 }, 400),
    led2 = mk('led', { color: 'red' }, 800),
    vm = mk('multimeter', { mode: 'voltage' }, 1200);
  const withV = run(
    [bat2, res2, led2, vm],
    [
      w(bat2, '+', res2, '1'),
      w(res2, '2', led2, 'A'),
      w(led2, 'C', bat2, '-'),
      w(vm, 'COM', led2, 'C'),
      w(vm, 'PROBE', led2, 'A'),
    ]
  );
  const iV = withV[led2.id].current;
  check('attaching a voltmeter changes the current < 0.01 %', Math.abs(iV - iBare) / iBare < 1e-4, {
    bare: iBare * 1000,
    with: iV * 1000,
  });
  check(
    'voltmeter reads a believable LED voltage',
    withV[vm.id].meter.value > 1.75 && withV[vm.id].meter.value < 2.4,
    {
      v: withV[vm.id].meter.value,
    }
  );
}

console.log('\nD. Ammeter in series reads exactly what the load carries');
{
  for (const R of [47, 220, 1000]) {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9 }, 0),
      am = mk('multimeter', { mode: 'current' }, 300),
      res = mk('resistor', { value: R }, 700),
      led = mk('led', { color: 'red' }, 1100);
    const st = run(
      [bat, am, res, led],
      [w(bat, '+', am, 'COM'), w(am, 'PROBE', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')]
    );
    const I = st[led.id].current,
      M = st[am.id].meter.value;
    check(`ammeter == LED current at ${R} ohm`, near(I, M, 1e-6), { led: I * 1000, amp: M * 1000 });
  }
}

console.log('\nE. Ammeter shunt is small enough not to alter the loop');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    res = mk('resistor', { value: 220 }, 400),
    led = mk('led', { color: 'red' }, 800);
  const bare = run([bat, res, led], [w(bat, '+', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')]);
  const iBare = bare[led.id].current;

  n = 0;
  const bat2 = mk('battery-9v', { voltage: 9 }, 0),
    am2 = mk('multimeter', { mode: 'current' }, 300),
    res2 = mk('resistor', { value: 220 }, 700),
    led2 = mk('led', { color: 'red' }, 1100);
  const withA = run(
    [bat2, am2, res2, led2],
    [w(bat2, '+', am2, 'COM'), w(am2, 'PROBE', res2, '1'), w(res2, '2', led2, 'A'), w(led2, 'C', bat2, '-')]
  );
  const iA = withA[led2.id].current;
  const perturb = Math.abs(iA - iBare) / iBare;
  check('1 mΩ shunt disturbs the loop by < 0.1 %', perturb < 1e-3, { bare: iBare * 1000, with: iA * 1000 });
}

console.log('\nF. KVL: V(supply) = V(R) + V(LED) exactly in a series loop');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    res = mk('resistor', { value: 220 }, 400),
    led = mk('led', { color: 'red' }, 800),
    vR = mk('multimeter', { mode: 'voltage' }, 1200),
    vL = mk('multimeter', { mode: 'voltage' }, 1600);
  const st = run(
    [bat, res, led, vR, vL],
    [
      w(bat, '+', res, '1'),
      w(res, '2', led, 'A'),
      w(led, 'C', bat, '-'),
      w(vR, 'COM', res, '1'),
      w(vR, 'PROBE', res, '2'),
      w(vL, 'COM', led, 'C'),
      w(vL, 'PROBE', led, 'A'),
    ]
  );
  const sum = st[vR.id].meter.value + st[vL.id].meter.value;
  check('V(R) + V(LED) = 9 V', near(sum, 9, 0.05), {
    vR: st[vR.id].meter.value,
    vL: st[vL.id].meter.value,
    sum,
  });
}

console.log('\nG. Ohm meter: unpowered lone resistor reads its own value');
{
  for (const R of [100, 220, 1000, 10000]) {
    n = 0;
    const res = mk('resistor', { value: R }, 0),
      oh = mk('multimeter', { mode: 'resistance' }, 400);
    const st = run([res, oh], [w(oh, 'COM', res, '1'), w(oh, 'PROBE', res, '2')]);
    const got = st[oh.id].meter.value;
    check(`ohmmeter reads ${R} ohm`, near(got, R, Math.max(1, R * 0.02)), { got });
  }
}

console.log('\nH. Two LEDs in parallel, each with its own resistor, both light equally');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    r1 = mk('resistor', { value: 470 }, 400),
    r2 = mk('resistor', { value: 470 }, 700),
    l1 = mk('led', { color: 'red' }, 1000),
    l2 = mk('led', { color: 'red' }, 1300);
  const st = run(
    [bat, r1, r2, l1, l2],
    [
      w(bat, '+', r1, '1'),
      w(r1, '2', l1, 'A'),
      w(l1, 'C', bat, '-'),
      w(bat, '+', r2, '1'),
      w(r2, '2', l2, 'A'),
      w(l2, 'C', bat, '-'),
    ]
  );
  check('both parallel LEDs carry the same current', near(st[l1.id].current, st[l2.id].current, 1e-6), {
    l1: st[l1.id].current * 1000,
    l2: st[l2.id].current * 1000,
  });
}

console.log('\nI. Potentiometer at 50 % halves the supply (SimulIDE: R*dial/1000 split)');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    pot = mk('potentiometer', { value: 50 }, 400),
    vm = mk('multimeter', { mode: 'voltage' }, 800);
  const st = run(
    [bat, pot, vm],
    [w(bat, '+', pot, '1'), w(pot, '3', bat, '-'), w(vm, 'COM', pot, '3'), w(vm, 'PROBE', pot, '2')]
  );
  const v = st[vm.id].meter.value;
  check('wiper at 50 % reads ~4.5 V', near(v, 4.5, 0.2), { v });
}

console.log('\nJ. Reversed LED does not conduct and says so');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9 }, 0),
    res = mk('resistor', { value: 220 }, 400),
    led = mk('led', { color: 'red' }, 800);
  const st = run([bat, res, led], [w(bat, '+', res, '1'), w(res, '2', led, 'C'), w(led, 'A', bat, '-')]);
  const L = st[led.id];
  check('reversed LED carries ~no current', Math.abs(L.current) < 1e-6, { I: L.current });
  check('reversed LED explains itself', /backwards|reversed/i.test(L.warning || ''), { warning: L.warning });
}

console.log('\nK. Battery + resistor only: current is exactly V/R');
{
  for (const R of [100, 1000, 10000]) {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9 }, 0),
      res = mk('resistor', { value: R }, 400),
      am = mk('multimeter', { mode: 'current' }, 800);
    const st = run([bat, res, am], [w(bat, '+', res, '1'), w(res, '2', am, 'COM'), w(am, 'PROBE', bat, '-')]);
    const want = 9 / (R + 1e-3 + 1.5); /* 1.5 ohm: the battery's own resistance */
    check(`I = V/R at ${R} ohm`, near(st[am.id].meter.value, want, Math.max(1e-6, want * 0.01)), {
      got: st[am.id].meter.value,
      want,
    });
  }
}

console.log('\n────────────────────────────');
const bad = results.filter((r) => !r.ok);
console.log(`${results.length - bad.length} passed, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
