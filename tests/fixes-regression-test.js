'use strict';
/* Regression tests for the 14 defects fixed after the all-combinations audit.
 * Covers AC RMS/phasor behaviour, capacitor AC impedance and coupled DC
 * capacitor banks, ohmmeter compliance, solved-voltage analogRead, TMP36 and
 * module current modeling, AC nonlinear RMS, series-voltmeter detection around
 * ammeters, pot/LDR LED limiters, potentiometer endpoints, rail-current through
 * ammeters, and multi-Arduino diagnostics. */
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

console.log('\nA. AC RMS phasor, capacitor impedance, series sources and nonlinear RMS');
{
  n = 0;
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r1 = mk('resistor', { value: 1000 });
  const r2 = mk('resistor', { value: 1000 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const sim = simOf(
    [ac, r1, r2, vm],
    [
      w(ac, '1', r1, '1'),
      w(r1, '2', r2, '1'),
      w(r2, '2', ac, '2'),
      w(vm, 'PROBE', r1, '2'),
      w(vm, 'COM', ac, '2'),
    ]
  );
  const readings = [];
  for (let i = 0; i < 5; i++) {
    readings.push(sim.states()[vm.id].meter.value);
    sim.update(1);
  }
  ok(
    'AC divider voltmeter is a stable RMS value at every phase',
    readings.every((v) => near(v, 1.7678, 0.002)),
    readings
  );
  ac.props.frequency = 1000;
  sim.rebuild();
  ok(
    'AC divider RMS is unchanged at 1 kHz with 1 ms steps',
    near(sim.states()[vm.id].meter.value, 1.7678, 0.002),
    sim.states()[vm.id].meter
  );
}
for (const [Cuf, expected] of [
  [1, 0.00106],
  [10, 0.003369],
  [100, 0.003534],
]) {
  n = 0;
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r = mk('resistor', { value: 1000 });
  const c = mk('capacitor', { value: Cuf, voltage: 25 });
  const am = mk('multimeter', { mode: 'current' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [ac, r, c, am, vm],
    [
      w(ac, '1', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', c, '1'),
      w(c, '2', ac, '2'),
      w(vm, 'PROBE', c, '1'),
      w(vm, 'COM', c, '2'),
    ]
  );
  ok(
    `series RC at 50 Hz, C=${Cuf} uF carries the expected AC current`,
    near(st[am.id].meter.value, expected, Math.max(3e-5, expected * 0.02)),
    st[am.id].meter.value
  );
  const Xc = 1 / (2 * Math.PI * 50 * Cuf * 1e-6);
  const Vc = (5 / Math.SQRT2) * (Xc / Math.hypot(1000, Xc));
  ok(
    `series RC at 50 Hz, C=${Cuf} uF has the expected RMS capacitor voltage`,
    near(st[vm.id].meter.value, Vc, Math.max(0.01, Vc * 0.02)),
    st[vm.id].meter.value
  );
}
{
  n = 0;
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const c = mk('capacitor', { value: 100, voltage: 25 });
  const am = mk('multimeter', { mode: 'current' });
  const { st } = statesOf([ac, c, am], [w(ac, '1', am, 'PROBE'), w(am, 'COM', c, '1'), w(c, '2', ac, '2')]);
  ok(
    'pure capacitor on AC is a finite capacitive current, not a short/OL',
    near(st[am.id].meter.value, 0.111, 0.005),
    st[am.id].meter
  );
}
{
  n = 0;
  const a1 = mk('ac-source', { voltage: 5, frequency: 50 });
  const a2 = mk('ac-source', { voltage: 5, frequency: 50 });
  const r = mk('resistor', { value: 1000 });
  const am = mk('multimeter', { mode: 'current' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [a1, a2, r, am, vm],
    [
      w(a1, '2', a2, '1'),
      w(a1, '1', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', a2, '2'),
      w(vm, 'PROBE', a1, '1'),
      w(vm, 'COM', a2, '2'),
    ]
  );
  ok(
    'two series AC sources sum to 7.071 V RMS',
    near(st[vm.id].meter.value, 7.071, 0.01),
    st[vm.id].meter.value
  );
  ok(
    'two series AC sources drive 7.071 mA RMS',
    near(st[am.id].meter.value, 0.007071, 2e-5),
    st[am.id].meter.value
  );
}
{
  n = 0;
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r = mk('resistor', { value: 1000 });
  const am = mk('multimeter', { mode: 'current' });
  const sim = simOf([ac, r, am], [w(ac, '1', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', ac, '2')]);
  let stable = true;
  for (let i = 0; i < 6; i++) {
    const m = sim.states()[am.id].meter;
    if (!(near(m.value, 0.003536, 3e-5) && !m.reversed && !String(m.display).startsWith('-'))) stable = false;
    sim.update(1);
  }
  ok('AC ammeter stays positive and stable (no half-cycle sign flip)', stable);
}
{
  n = 0;
  const ac = mk('ac-source', { voltage: 5, frequency: 50 });
  const r = mk('resistor', { value: 220 });
  const led = mk('led', { color: 'red' });
  const am = mk('multimeter', { mode: 'current' });
  const { st } = statesOf(
    [ac, r, led, am],
    [w(ac, '1', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', led, 'A'), w(led, 'C', ac, '2')]
  );
  ok(
    'AC ammeter through a red LED reports true half-wave RMS (~6.17 mA)',
    near(st[am.id].meter.value, 0.006173, 0.0001),
    st[am.id].meter.value
  );
}

console.log('\nB. Coupled multi-capacitor DC banks');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9, charge: 100 });
  const r = mk('resistor', { value: 1000 });
  const c1 = mk('capacitor', { value: 100, voltage: 25 });
  const c2 = mk('capacitor', { value: 100, voltage: 25 });
  const sim = simOf(
    [bat, r, c1, c2],
    [w(bat, '+', r, '1'), w(r, '2', c1, '1'), w(c1, '2', c2, '1'), w(c2, '2', bat, '-')]
  );
  for (let i = 0; i < 5; i++) sim.update(100);
  const st = sim.states();
  ok(
    'two series 100 uF capacitors divide 9 V as 4.5 V / 4.5 V',
    near(st[c1.id].volts, 4.5, 0.05) && near(st[c2.id].volts, 4.5, 0.05),
    [st[c1.id].volts, st[c2.id].volts]
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9, charge: 100 });
  const r = mk('resistor', { value: 1000 });
  const c1 = mk('capacitor', { value: 100, voltage: 25 });
  const c2 = mk('capacitor', { value: 200, voltage: 25 });
  const sim = simOf(
    [bat, r, c1, c2],
    [w(bat, '+', r, '1'), w(r, '2', c1, '1'), w(c1, '2', c2, '1'), w(c2, '2', bat, '-')]
  );
  for (let i = 0; i < 5; i++) sim.update(100);
  const st = sim.states();
  ok(
    'unequal series capacitors divide voltage by inverse capacitance (6 V / 3 V)',
    near(st[c1.id].volts, 6, 0.06) && near(st[c2.id].volts, 3, 0.06),
    [st[c1.id].volts, st[c2.id].volts]
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9, charge: 100 });
  const r = mk('resistor', { value: 1000 });
  const caps = [0, 1, 2, 3].map(() => mk('capacitor', { value: 100, voltage: 25 }));
  const sim = simOf(
    [bat, r, ...caps],
    [
      w(bat, '+', r, '1'),
      w(r, '2', caps[0], '1'),
      w(caps[0], '2', caps[1], '1'),
      w(caps[1], '2', bat, '-'),
      w(r, '2', caps[2], '1'),
      w(caps[2], '2', caps[3], '1'),
      w(caps[3], '2', bat, '-'),
    ]
  );
  for (let i = 0; i < 10; i++) sim.update(100);
  const st = sim.states();
  ok(
    '2x2 series-parallel capacitor bank charges every capacitor to 4.5 V',
    caps.every((c) => near(st[c.id].volts, 4.5, 0.06)),
    caps.map((c) => st[c.id].volts)
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9, charge: 100 });
  const r = mk('resistor', { value: 1000 });
  const p1 = mk('capacitor', { value: 100, voltage: 25 });
  const p2 = mk('capacitor', { value: 100, voltage: 25 });
  const sim = simOf(
    [bat, r, p1, p2],
    [w(bat, '+', r, '1'), w(r, '2', p1, '1'), w(p1, '2', bat, '-'), w(r, '2', p2, '1'), w(p2, '2', bat, '-')]
  );
  sim.update(100);
  sim.update(100);
  const st = sim.states();
  ok(
    'two parallel 100 uF capacitors add capacitance (V ~= 5.69 V at t=0.2 s)',
    near(st[p1.id].volts, 5.689, 0.03) && near(st[p2.id].volts, 5.689, 0.03),
    [st[p1.id].volts, st[p2.id].volts]
  );
}

console.log('\nC. Ohmmeter compliance, LED order and high resistance');
{
  n = 0;
  const rA = mk('resistor', { value: 2000 });
  const lA = mk('led', { color: 'red' });
  rA._p1 = '1';
  rA._p2 = '2';
  lA._p1 = 'A';
  lA._p2 = 'C';
  const omA = mk('multimeter', { mode: 'resistance' });
  const stA = statesOf(
    [rA, lA, omA],
    [w(omA, 'PROBE', rA, '1'), w(rA, '2', lA, 'A'), w(lA, 'C', omA, 'COM')]
  ).st;
  ok(
    '2k + red LED in series reads OL with the 1.2 V clamp',
    stA[omA.id].meter.overload && stA[omA.id].meter.display === 'OL',
    stA[omA.id].meter
  );

  n = 0;
  const rB = mk('resistor', { value: 2000 });
  const lB = mk('led', { color: 'red' });
  const omB = mk('multimeter', { mode: 'resistance' });
  const stB = statesOf(
    [rB, lB, omB],
    [w(omB, 'PROBE', rB, '1'), w(rB, '2', omB, 'COM'), w(omB, 'PROBE', lB, 'A'), w(lB, 'C', omB, 'COM')]
  ).st;
  ok(
    'LED in parallel with 2k reads 2.00 kohm (LED stays off)',
    near(stB[omB.id].meter.value, 2000, 2),
    stB[omB.id].meter
  );

  n = 0;
  const rC = mk('resistor', { value: 10000 });
  const lC = mk('led', { color: 'red' });
  const omC = mk('multimeter', { mode: 'resistance' });
  const stC = statesOf(
    [rC, lC, omC],
    [w(omC, 'PROBE', rC, '1'), w(rC, '2', omC, 'COM'), w(omC, 'PROBE', lC, 'A'), w(lC, 'C', omC, 'COM')]
  ).st;
  ok('LED in parallel with 10k reads 10.00 kohm', near(stC[omC.id].meter.value, 10000, 5), stC[omC.id].meter);

  n = 0;
  const rD = mk('resistor', { value: 1e6 });
  const omD = mk('multimeter', { mode: 'resistance' });
  const stD = statesOf([rD, omD], [w(omD, 'PROBE', rD, '1'), w(rD, '2', omD, 'COM')]).st;
  ok(
    '1 Mohm resistor reads 1.00 Mohm under the voltage clamp',
    near(stD[omD.id].meter.value, 1e6, 500),
    stD[omD.id].meter
  );
}

console.log('\nD. analogRead and TMP36');
{
  n = 0;
  const u = mk('arduino-uno');
  const pot = mk('potentiometer', { value: 0 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const sim = simOf(
    [u, pot, vm],
    [
      w(u, '5V', pot, '1'),
      w(pot, '3', u, 'GND'),
      w(u, 'A0', pot, '2'),
      w(vm, 'PROBE', pot, '2'),
      w(vm, 'COM', u, 'GND'),
    ]
  );
  ok(
    'pot at 0% puts the wiper at 5 V and ADC at 1023',
    sim.readAnalog(0) === 1023 && near(sim.states()[vm.id].meter.value, 5, 0.01),
    sim.readAnalog(0)
  );
  pot.props.value = 100;
  const sim2 = simOf(
    [u, pot, vm],
    [
      w(u, '5V', pot, '1'),
      w(pot, '3', u, 'GND'),
      w(u, 'A0', pot, '2'),
      w(vm, 'PROBE', pot, '2'),
      w(vm, 'COM', u, 'GND'),
    ]
  );
  ok('pot at 100% puts the wiper at 0 V and ADC at 0', sim2.readAnalog(0) === 0, sim2.readAnalog(0));
}
{
  n = 0;
  const u = mk('arduino-uno');
  const r1 = mk('resistor', { value: 10000 });
  const r2 = mk('resistor', { value: 10000 });
  const sim = simOf(
    [u, r1, r2],
    [w(u, '5V', r1, '1'), w(r1, '2', r2, '1'), w(r2, '2', u, 'GND'), w(u, 'A0', r1, '2')]
  );
  ok(
    'fixed 10k/10k divider reads the solved midpoint (~511)',
    near(sim.readAnalog(0), 511, 3),
    sim.readAnalog(0)
  );
}
{
  n = 0;
  const u = mk('arduino-uno');
  const t = mk('tmp36', { temp: 25 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { sim, st } = statesOf(
    [u, t, vm],
    [
      w(u, '5V', t, 'VCC'),
      w(t, 'GND', u, 'GND'),
      w(t, 'VOUT', u, 'A0'),
      w(vm, 'PROBE', t, 'VOUT'),
      w(vm, 'COM', u, 'GND'),
    ]
  );
  ok(
    'TMP36 VOUT reads 0.750 V on a DC voltmeter',
    near(st[vm.id].meter.value, 0.75, 0.005),
    st[vm.id].meter.value
  );
  ok('TMP36 analogRead is 153 at 25 C', near(sim.readAnalog(0), 153, 2), sim.readAnalog(0));
  ok('TMP36 draws ~50 uA quiescent from the 5 V rail', near(st[u.id].rail5, 0.00005, 1e-5), st[u.id].rail5);
}
{
  n = 0;
  const u = mk('arduino-uno');
  const t = mk('tmp36', { temp: 22 });
  const r = mk('resistor', { value: 1000 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [u, t, r, vm],
    [
      w(u, '5V', t, 'VCC'),
      w(t, 'GND', u, 'GND'),
      w(t, 'VOUT', u, 'A0'),
      w(u, 'A0', r, '1'),
      w(r, '2', u, 'GND'),
      w(vm, 'PROBE', u, 'A0'),
      w(vm, 'COM', u, 'GND'),
    ]
  );
  ok(
    'TMP36 output is loaded and read consistently by meter',
    st[vm.id].meter.value > 0.7 && st[vm.id].meter.value < 0.75,
    st[vm.id].meter.value
  );
}

console.log('\nE. Module currents, rail budget and multiple Arduino boards');
for (const [type, pins, expected] of [
  ['servo', ['V', 'G'], 0.15],
  ['lcd', ['VDD', 'VSS'], 0.002],
  ['buzzer', ['1', '2'], 0.03],
  ['tmp36', ['VCC', 'GND'], 0.00005],
  ['ultrasonic', ['VCC', 'GND'], 0.015],
]) {
  n = 0;
  const u = mk('arduino-uno');
  const mod = mk(type, type === 'tmp36' ? { temp: 22 } : {});
  const am = mk('multimeter', { mode: 'current' });
  const { st } = statesOf(
    [u, mod, am],
    [w(u, '5V', am, 'PROBE'), w(am, 'COM', mod, pins[0]), w(mod, pins[1], u, 'GND')]
  );
  ok(
    `${type} ammeter and rail5 agree at ~${expected} A`,
    near(st[am.id].meter.value, expected, Math.max(1e-7, expected * 0.02)) &&
      near(st[u.id].rail5, expected, Math.max(1e-7, expected * 0.02)),
    { am: st[am.id].meter.value, rail: st[u.id].rail5 }
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const am = mk('multimeter', { mode: 'current' });
  const r = mk('resistor', { value: 220 });
  const seg = mk('seven-segment');
  const { st } = statesOf(
    [bat, am, r, seg],
    [w(bat, '+', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', seg, 'a'), w(seg, 'com', bat, '-')]
  );
  ok(
    'seven-segment lit through 220 ohm carries ~13.9 mA',
    near(st[am.id].meter.value, 0.0139, 0.002),
    st[am.id].meter.value
  );
}
{
  n = 0;
  const u = mk('arduino-uno');
  const am = mk('multimeter', { mode: 'current' });
  const servos = Array.from({ length: 5 }, () => mk('servo'));
  const wires = [w(u, '5V', am, 'PROBE')];
  for (const s of servos) wires.push(w(am, 'COM', s, 'V'), w(s, 'G', u, 'GND'));
  const { st } = statesOf([u, am, ...servos], wires);
  ok(
    'five servos behind a series ammeter still show 0.75 A and rail overload',
    near(st[u.id].rail5, 0.75, 0.03) &&
      /rail is overloaded/i.test(st[u.id].warning || '') &&
      near(st[am.id].meter.value, 0.75, 0.03),
    { rail: st[u.id].rail5, warn: st[u.id].warning, am: st[am.id].meter.value }
  );
}
{
  n = 0;
  const u0 = mk('arduino-uno');
  const u1 = mk('arduino-uno');
  const r = mk('resistor', { value: 220 });
  const l = mk('led', { color: 'red' });
  const servos = Array.from({ length: 5 }, () => mk('servo'));
  const wires = [w(u0, '5V', r, '1'), w(r, '2', l, 'A'), w(l, 'C', u0, 'GND')];
  for (const s of servos) wires.push(w(u1, '5V', s, 'V'), w(s, 'G', u1, 'GND'));
  const { st } = statesOf([u0, u1, r, l, ...servos], wires);
  ok(
    'second Uno receives its own rail5 and overload warning',
    near(st[u1.id].rail5, 0.75, 0.03) && /rail is overloaded/i.test(st[u1.id].warning || ''),
    st[u1.id]
  );
  ok(
    'first Uno still reports its own 13.9 mA LED rail state',
    near(st[u0.id].rail5, 0.0139, 0.001),
    st[u0.id]
  );
}

console.log('\nF. Series-voltmeter false positives, LED limiters and pot endpoints');
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 9, charge: 100 });
  const r = mk('resistor', { value: 220 });
  const l = mk('led', { color: 'red' });
  const am = mk('multimeter', { mode: 'current' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [bat, r, l, am, vm],
    [
      w(bat, '+', r, '1'),
      w(r, '2', l, 'A'),
      w(l, 'C', am, 'PROBE'),
      w(am, 'COM', bat, '-'),
      w(vm, 'PROBE', am, 'PROBE'),
      w(vm, 'COM', am, 'COM'),
    ]
  );
  ok(
    'voltmeter across an ammeter is not flagged as series miswired',
    !st[vm.id].meter.seriesMiswire && near(st[vm.id].meter.value, 31e-6, 2e-6),
    st[vm.id].meter
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const r10 = mk('resistor', { value: 10 });
  const am = mk('multimeter', { mode: 'current' });
  const r220 = mk('resistor', { value: 220 });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [bat, r10, am, r220, vm],
    [
      w(bat, '+', r10, '1'),
      w(r10, '2', am, 'PROBE'),
      w(am, 'COM', r220, '1'),
      w(r220, '2', bat, '-'),
      w(vm, 'PROBE', am, 'PROBE'),
      w(vm, 'COM', r220, '2'),
    ]
  );
  ok(
    'voltmeter across ammeter + 220 ohm branch reads ~4.765 V',
    !st[vm.id].meter.seriesMiswire && near(st[vm.id].meter.value, 4.765, 0.05),
    st[vm.id].meter
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const pot = mk('potentiometer', { value: 50 });
  const l = mk('led', { color: 'red' });
  const { st } = statesOf([bat, pot, l], [w(bat, '+', pot, '1'), w(pot, '2', l, 'A'), w(l, 'C', bat, '-')]);
  ok('potentiometer LED limiter does not raise the false no-resistor warning', !st[l.id].warning, st[l.id]);
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const ldr = mk('photoresistor', { light: 50 });
  const l = mk('led', { color: 'red' });
  const { st } = statesOf([bat, ldr, l], [w(bat, '+', ldr, '1'), w(ldr, '2', l, 'A'), w(l, 'C', bat, '-')]);
  ok('photoresistor LED limiter does not raise the false no-resistor warning', !st[l.id].warning, st[l.id]);
}
{
  for (const N of [1, 2, 5, 10]) {
    n = 0;
    const pots = Array.from({ length: N }, () => mk('potentiometer', { value: 0 }));
    const om = mk('multimeter', { mode: 'resistance' });
    const wires = [];
    for (let i = 0; i < N - 1; i++) wires.push(w(pots[i], '2', pots[i + 1], '1'));
    wires.push(w(om, 'PROBE', pots[0], '1'), w(pots[N - 1], '2', om, 'COM'));
    const { st } = statesOf([...pots, om], wires);
    ok(
      `N=${N} potentiometers at 0% in series read 0.00 ohm, not N ohm`,
      !st[om.id].meter.overload && near(st[om.id].meter.value, 0, 0.01),
      st[om.id].meter
    );
  }
}

console.log('\nG. Boundary coverage (multi-frequency AC and nonlinear + capacitors)');
{
  n = 0;
  const s1 = mk('ac-source', { voltage: 5, frequency: 50 });
  const s2 = mk('ac-source', { voltage: 3, frequency: 100 });
  const r = mk('resistor', { value: 1000 });
  const am = mk('multimeter', { mode: 'current' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [s1, s2, r, am, vm],
    [
      w(s1, '2', s2, '1'),
      w(s1, '1', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', s2, '2'),
      w(vm, 'PROBE', s1, '1'),
      w(vm, 'COM', s2, '2'),
    ]
  );
  const expectedRms = Math.hypot(5 / Math.SQRT2, 3 / Math.SQRT2);
  ok(
    'different-frequency AC sources combine in RMS quadrature (4.123 V)',
    near(st[vm.id].meter.value, expectedRms, 0.02),
    st[vm.id].meter.value
  );
  ok(
    'different-frequency AC source current combines in RMS quadrature (4.123 mA)',
    near(st[am.id].meter.value, expectedRms / 1000, 3e-5),
    st[am.id].meter.value
  );
}
{
  n = 0;
  const s1 = mk('ac-source', { voltage: 5, frequency: 50 });
  const s2 = mk('ac-source', { voltage: 5, frequency: 50 });
  const r = mk('resistor', { value: 1000 });
  const am = mk('multimeter', { mode: 'current' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const { st } = statesOf(
    [s1, s2, r, am, vm],
    [
      w(s1, '1', s2, '1'),
      w(s2, '2', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', s1, '2'),
      w(vm, 'PROBE', s2, '2'),
      w(vm, 'COM', s1, '2'),
    ]
  );
  ok(
    'same-frequency AC sources wired in opposing phase cancel to ~0 V',
    near(st[vm.id].meter.value, 0, 0.002),
    st[vm.id].meter.value
  );
  ok('opposing-phase cancellation drives ~0 A', near(st[am.id].meter.value, 0, 2e-5), st[am.id].meter.value);
}
for (const [f1, f2, expected] of [
  [50, 100, 0.007403],
  [50, 60, 0.007247],
]) {
  n = 0;
  const s1 = mk('ac-source', { voltage: 5, frequency: f1 });
  const s2 = mk('ac-source', { voltage: 2, frequency: f2 });
  const r = mk('resistor', { value: 220 });
  const led = mk('led', { color: 'red' });
  const am = mk('multimeter', { mode: 'current' });
  const { sim, st } = statesOf(
    [s1, s2, r, led, am],
    [
      w(s1, '2', s2, '1'),
      w(s1, '1', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', led, 'A'),
      w(led, 'C', s2, '2'),
    ]
  );
  const first = st[am.id].meter.value;
  const second = sim.states()[am.id].meter.value;
  ok(
    `nonlinear LED with ${f1}/${f2} Hz AC sources matches the dense RMS oracle (~${(expected * 1000).toFixed(3)} mA)`,
    isFinite(first) && near(first, expected, 0.00008) && first === second,
    { first, second }
  );
}
{
  n = 0;
  const bat = mk('battery-9v', { voltage: 5, charge: 100 });
  const r = mk('resistor', { value: 1000 });
  const led = mk('led', { color: 'red' });
  const c1 = mk('capacitor', { value: 100, voltage: 25 });
  const c2 = mk('capacitor', { value: 100, voltage: 25 });
  const sim = simOf(
    [bat, r, led, c1, c2],
    [
      w(bat, '+', r, '1'),
      w(r, '2', led, 'A'),
      w(led, 'C', bat, '-'),
      w(r, '2', c1, '1'),
      w(c1, '2', c2, '1'),
      w(c2, '2', bat, '-'),
    ]
  );
  for (let i = 0; i < 100; i++) sim.update(10);
  const st = sim.states();
  ok(
    'nonlinear LED + series capacitor bank divides voltage equally (~0.916 V each)',
    near(st[c1.id].volts, st[c2.id].volts, 0.01) &&
      st[c1.id].volts > 0.85 &&
      st[c1.id].volts < 1.0 &&
      st[led.id].current > 0.002 &&
      st[led.id].burned === false,
    { led: st[led.id].current, c1: st[c1.id].volts, c2: st[c2.id].volts }
  );
  ok(
    'nonlinear LED + series capacitor bank conserves total voltage across the bank',
    near(st[c1.id].volts + st[c2.id].volts, 1.8 + st[led.id].current * 10, 0.05),
    { sum: st[c1.id].volts + st[c2.id].volts, ledV: 1.8 + st[led.id].current * 10 }
  );
  n = 0;
  const bat2 = mk('battery-9v', { voltage: 5, charge: 100 });
  const r2 = mk('resistor', { value: 1000 });
  const led2 = mk('led', { color: 'red' });
  const p1 = mk('capacitor', { value: 100, voltage: 25 });
  const p2 = mk('capacitor', { value: 100, voltage: 25 });
  const sim2 = simOf(
    [bat2, r2, led2, p1, p2],
    [
      w(bat2, '+', r2, '1'),
      w(r2, '2', led2, 'A'),
      w(led2, 'C', bat2, '-'),
      w(r2, '2', p1, '1'),
      w(p1, '2', bat2, '-'),
      w(r2, '2', p2, '1'),
      w(p2, '2', bat2, '-'),
    ]
  );
  for (let i = 0; i < 100; i++) sim2.update(10);
  const st2 = sim2.states();
  ok(
    'nonlinear LED + parallel capacitor group charges both caps equally',
    near(st2[p1.id].volts, st2[p2.id].volts, 0.01) && st2[p1.id].volts > 1.5 && st2[led2.id].current > 0,
    { p1: st2[p1.id].volts, p2: st2[p2.id].volts, led: st2[led2.id].current }
  );
}

console.log('\nH. Cache warming preserves state and results');
{
  const buildCap = () => {
    n = 0;
    const bat = mk('battery-9v', { voltage: 9, charge: 100 });
    const r = mk('resistor', { value: 1000 });
    const c1 = mk('capacitor', { value: 100, voltage: 25 });
    const c2 = mk('capacitor', { value: 100, voltage: 25 });
    const s = simOf(
      [bat, r, c1, c2],
      [w(bat, '+', r, '1'), w(r, '2', c1, '1'), w(c1, '2', c2, '1'), w(c2, '2', bat, '-')]
    );
    return { s, c1, c2 };
  };
  const a = buildCap();
  const b = buildCap();
  a.s.update(100);
  b.s.update(100);
  const beforeA = a.s.capState[a.c1.id].v;
  a.s.warmCaches();
  ok('warmCaches() leaves capacitor charge state untouched', near(a.s.capState[a.c1.id].v, beforeA, 1e-12), {
    before: beforeA,
    after: a.s.capState[a.c1.id].v,
  });
  a.s.update(100);
  b.s.update(100);
  ok(
    'warmed and unwarmed capacitor circuits evolve identically',
    near(a.s.states()[a.c1.id].volts, b.s.states()[b.c1.id].volts, 1e-9),
    [a.s.states()[a.c1.id].volts, b.s.states()[b.c1.id].volts]
  );
}
{
  const buildAc = () => {
    n = 0;
    const ac = mk('ac-source', { voltage: 5, frequency: 50 });
    const r = mk('resistor', { value: 220 });
    const led = mk('led', { color: 'red' });
    const am = mk('multimeter', { mode: 'current' });
    return {
      s: simOf(
        [ac, r, led, am],
        [w(ac, '1', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', led, 'A'), w(led, 'C', ac, '2')]
      ),
      am,
    };
  };
  const a = buildAc();
  const b = buildAc();
  a.s.warmCaches();
  a.s.update(20);
  b.s.update(20);
  ok(
    'warmed and unwarmed AC LED meter readings agree after time advances',
    near(a.s.states()[a.am.id].meter.value, b.s.states()[b.am.id].meter.value, 1e-9),
    [a.s.states()[a.am.id].meter.value, b.s.states()[b.am.id].meter.value]
  );
}

console.log(`\n${passed} passed, ${failed} failed`);

console.log('\nZ. digitalRead uses the real solved pin voltage (A2)');
{
  n = 0;
  const uno = mk('arduino-uno');
  const r1 = mk('resistor', { value: 100000 });
  const r2 = mk('resistor', { value: 1000 });
  const sim = simOf(
    [uno, r1, r2],
    [w(uno, '5V', r1, '1'), w(r1, '2', uno, 'D2'), w(r1, '2', r2, '1'), w(r2, '2', uno, 'GND')]
  );
  ok('5V-100k-pin-1k-GND reads LOW, not HIGH', sim.readDigital('D2') === 0, sim.readDigital('D2'));
  const uno2 = mk('arduino-uno');
  const ra = mk('resistor', { value: 1000 });
  const rb = mk('resistor', { value: 9000 });
  const sim2 = simOf(
    [uno2, ra, rb],
    [w(uno2, '5V', ra, '1'), w(ra, '2', uno2, 'D3'), w(ra, '2', rb, '1'), w(rb, '2', uno2, 'GND')]
  );
  ok('divider at 4.5 V reads HIGH', sim2.readDigital('D3') === 1, sim2.readDigital('D3'));
}
console.log('\nfixed-regression: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
