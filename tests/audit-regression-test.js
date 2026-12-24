/* Regression tests for circuitlab-electronics-audit.md.
 *
 * One group per audit finding. Each asserts the PROPERTY that was violated, on
 * several variations of the original scenario, not one remembered number, so
 * a different bug with the same root cause is caught as well:
 *
 *   #1 / N1  a burned LED is an open circuit for the solver, the meters and
 *            its series neighbours
 *   #2       burn damage survives rebuild(), dial changes and property edits
 *   #3 / N4  a voltmeter is "wired in series" from its wiring alone, never
 *            because of what another part or meter is doing
 *   #4 / N5  no phantom voltage / resistance error from numerical leakage
 *   #5       an ohmmeter deactivates a supply instead of deleting it
 *   N2       a battery has internal resistance and a charge that matters
 *   #6       "protected" means a resistor in the LED's own loop
 *   #7 / #8  signed readings, a µA range, rounding-before-unit display
 *   E2       "no series resistor" is a warning, not a death sentence: only a
 *            current above the rating destroys an LED
 *   E3       a series voltmeter is flagged from its own wiring, whatever other
 *            branches or meters are doing
 *   E4       a resistance-mode meter is a source in every other meter's solve
 *   E6       the ohmmeter "circuit is powered" warning needs a connected supply
 *   E10      parallel batteries combine physically and order-independently
 */
'use strict';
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
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const mk = (type, props) => ({
  id: type + '_' + ++n,
  type,
  x: n * 160,
  y: (n % 5) * 90,
  rot: 0,
  props: Object.assign({}, (AC.catalog[type] || {}).defaults, props || {}),
});
const w = (a, ap, b, bp) => ({ id: 'w' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
const proj = (parts, wires) => ({ parts, wires, code: '' });
const states = (parts, wires) => new AC.Sim(proj(parts, wires)).states();

console.log('\n#1 / N1. A burned LED is an open circuit');
for (const R of [1, 10, 22]) {
  const bat = mk('battery-9v'),
    am = mk('multimeter', { mode: 'current' }),
    r = mk('resistor', { value: R }),
    led = mk('led', { color: 'red' }),
    vm = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [bat, am, r, led, vm],
    [
      w(bat, '+', am, 'PROBE'),
      w(am, 'COM', r, '1'),
      w(r, '2', led, 'A'),
      w(led, 'C', bat, '-'),
      w(vm, 'PROBE', led, 'A'),
      w(vm, 'COM', led, 'C'),
    ]
  );
  ok(`${R} ohm: the LED burns`, st[led.id].burned === true, st[led.id]);
  ok(`${R} ohm: a burned LED carries 0 A`, st[led.id].current === 0, st[led.id].current);
  ok(`${R} ohm: the ammeter in its loop reads ~0`, st[am.id].meter.value < 5e-6, st[am.id].meter);
  ok(
    `${R} ohm: a voltmeter across it reads the supply`,
    near(st[vm.id].meter.value, 9, 0.01),
    st[vm.id].meter
  );
  ok(
    `${R} ohm: the warning names the destroying current`,
    /\d+ mA exceeds/.test(st[led.id].warning),
    st[led.id].warning
  );
}
{
  const bat = mk('battery-9v'),
    r = mk('resistor', { value: 100 }),
    red = mk('led', { color: 'red' }),
    grn = mk('led', { color: 'green' }),
    am = mk('multimeter', { mode: 'current' });
  const st = states(
    [bat, r, red, grn, am],
    [
      w(bat, '+', r, '1'),
      w(r, '2', red, 'A'),
      w(red, 'C', grn, 'A'),
      w(grn, 'C', am, 'COM'),
      w(am, 'PROBE', bat, '-'),
    ]
  );
  ok('N1: the weaker (30 mA) green LED burns', st[grn.id].burned === true, st[grn.id]);
  ok('N1: the red LED survives, first-to-fail opens the loop', st[red.id].burned !== true, st[red.id]);
  ok('N1: the red LED is dark and carries 0 A', st[red.id].led === 0 && st[red.id].current === 0, st[red.id]);
  ok('N1: the series ammeter reads ~0', st[am.id].meter.value < 5e-6, st[am.id].meter);
}

console.log('\n#2. Burn damage is history, not derived state');
{
  const bat = mk('battery-9v'),
    r = mk('resistor', { value: 220 }),
    led = mk('led', { color: 'red' }),
    m = mk('multimeter', { mode: 'current' });
  const p = proj(
    [bat, r, led, m],
    [
      w(bat, '+', r, '1'),
      w(r, '2', led, 'A'),
      w(led, 'C', bat, '-'),
      w(m, 'PROBE', r, '1'),
      w(m, 'COM', r, '2'),
    ]
  );
  const sim = new AC.Sim(p);
  let burnedEverywhere = true,
    zeroEverywhere = true;
  for (const mode of ['current', 'voltage', 'resistance', 'current', 'resistance', 'voltage']) {
    m.props.mode = mode;
    sim.rebuild();
    const st = sim.states()[led.id];
    burnedEverywhere = burnedEverywhere && st.burned === true;
    zeroEverywhere = zeroEverywhere && st.current === 0 && st.led === 0;
  }
  ok('the LED stays burned through every dial position', burnedEverywhere);
  ok('...and stays dark and at 0 A', zeroEverywhere);
  /* the no-rebuild path must agree with the rebuild path */
  m.props.mode = 'voltage';
  const noRebuild = sim.states()[led.id];
  ok(
    'without rebuild() it is the same (one code path)',
    noRebuild.burned === true && noRebuild.current === 0,
    noRebuild
  );
  r.props.value = 4700;
  sim.rebuild();
  ok('editing another part does not repair it', sim.states()[led.id].burned === true);
  led.props.color = 'green';
  sim.rebuild();
  ok('replacing the LED itself (colour change) does', !sim.burned[led.id]);
  led.props.color = 'red';
  sim.burned[led.id] = { at: 0, sig: sim.partSignature(led) };
  p.parts = p.parts.filter((x) => x !== led);
  sim.rebuild();
  ok('deleting the part drops its record', !sim.burned[led.id]);
  const sim2 = new AC.Sim(p);
  sim2.burned.x = { at: 0 };
  sim2.reset();
  ok('reset() (a new run) clears all damage', Object.keys(sim2.burned).length === 0);
}

console.log('\n#3 / N4. "Wired in series" is decided by the wiring');
const V = (st, m) => st[m.id].meter;
for (const [v, rv, col] of [
  [3, 1e6, 'red'],
  [3, 220, 'blue'],
  [3, 100, 'red'],
  [5, 220, 'white'],
]) {
  const bat = mk('battery-9v', { voltage: v }),
    r = mk('resistor', { value: rv }),
    l = mk('led', { color: col }),
    vm = mk('multimeter', { mode: 'voltage' });
  const m = V(
    states(
      [bat, r, l, vm],
      [
        w(bat, '+', r, '1'),
        w(r, '2', l, 'A'),
        w(l, 'C', bat, '-'),
        w(vm, 'PROBE', r, '1'),
        w(vm, 'COM', l, 'C'),
      ]
    ),
    vm
  );
  ok(
    `${v} V ${rv} ohm ${col}: voltmeter across R+LED is not flagged`,
    !m.seriesMiswire && near(m.value, v, 0.15),
    m
  );
}
{
  const bat = mk('battery-9v', { voltage: 3 }),
    r = mk('resistor', { value: 100 }),
    a = mk('led', { color: 'red' }),
    b = mk('led', { color: 'green' }),
    vm = mk('multimeter', { mode: 'voltage' });
  const m = V(
    states(
      [bat, r, a, b, vm],
      [
        w(bat, '+', r, '1'),
        w(r, '2', a, 'A'),
        w(a, 'C', b, 'A'),
        w(b, 'C', bat, '-'),
        w(vm, 'PROBE', a, 'A'),
        w(vm, 'COM', b, 'C'),
      ]
    ),
    vm
  );
  ok('across two series LEDs that cannot light: reads 3 V', !m.seriesMiswire && near(m.value, 3, 0.05), m);
}
{
  /* open circuit, LED cathode left dangling */
  const mkOpen = (pin, ref) => {
    const bat = mk('battery-9v'),
      r = mk('resistor', { value: 220 }),
      l = mk('led', { color: 'red' }),
      vm = mk('multimeter', { mode: 'voltage' });
    const ws = [w(bat, '+', r, '1'), w(r, '2', l, 'A'), w(bat, ref, vm, 'COM'), w(l, pin, vm, 'PROBE')];
    return V(states([bat, r, l, vm], ws), vm);
  };
  const a = mkOpen('A', '-');
  ok('open loop: anode to battery- reads 9 V, not "series"', !a.seriesMiswire && near(a.value, 9, 0.05), a);
  const c = mkOpen('C', '+');
  ok('open loop: cathode to battery+ reads ~0 V', !c.seriesMiswire && c.value < 0.01, c);
}
for (const m1mode of ['current', 'resistance', 'voltage']) {
  const bat = mk('battery-9v'),
    m1 = mk('multimeter', { mode: m1mode }),
    r = mk('resistor', { value: 220 }),
    l = mk('led', { color: 'red' }),
    m2 = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [bat, m1, r, l, m2],
    [
      w(bat, '+', m1, 'PROBE'),
      w(m1, 'COM', r, '1'),
      w(r, '2', l, 'A'),
      w(l, 'C', bat, '-'),
      w(m2, 'PROBE', r, '1'),
      w(m2, 'COM', bat, '-'),
    ]
  );
  ok(
    `N4: M2 across R+LED is never blamed (M1 on ${m1mode})`,
    !st[m2.id].meter.seriesMiswire,
    st[m2.id].meter
  );
}
{
  /* ...while a genuinely inserted series voltmeter is still caught */
  const bat = mk('battery-9v'),
    r = mk('resistor', { value: 470 }),
    vm = mk('multimeter', { mode: 'voltage' });
  const m = V(
    states([bat, r, vm], [w(bat, '+', vm, 'PROBE'), w(vm, 'COM', r, '1'), w(r, '2', bat, '-')]),
    vm
  );
  ok(
    'a voltmeter genuinely in series is still flagged and blanked',
    m.seriesMiswire === true && m.display === '---',
    m
  );
}

console.log('\n#4 / N5. No phantom voltage or resistance from numerical leakage');
for (const volt of [3, 5, 9]) {
  const bat = mk('battery-9v', { voltage: volt }),
    r = mk('resistor', { value: 220 }),
    l = mk('led'),
    vm = mk('multimeter', { mode: 'voltage' });
  const m = V(
    states(
      [bat, r, l, vm],
      [w(bat, '+', r, '1'), w(r, '2', l, 'A'), w(vm, 'PROBE', l, 'A'), w(vm, 'COM', l, 'C')]
    ),
    vm
  );
  ok(`${volt} V: a floating LED reads < 0.5 mV (was ${volt * 9.7} mV)`, m.value < 5e-4, m);
}
for (const R of [100, 1e3, 4.7e4, 1e5, 4.7e5, 1e6, 4.7e6, 1e7]) {
  const r = mk('resistor', { value: R }),
    om = mk('multimeter', { mode: 'resistance' });
  const m = V(states([r, om], [w(om, 'PROBE', r, '1'), w(om, 'COM', r, '2')]), om);
  ok(`ohmmeter on ${R} ohm is within 0.01%`, near(m.value, R, R * 1e-4), m);
}
{
  const v = mk('multimeter', { mode: 'voltage' }),
    om = mk('multimeter', { mode: 'resistance' });
  const m = V(states([v, om], [w(om, 'PROBE', v, 'PROBE'), w(om, 'COM', v, 'COM')]), om);
  ok('ohmmeter across a voltmeter input reads 10.00 MΩ', near(m.value, 1e7, 1e3), m);
}

console.log('\n#5. An ohmmeter deactivates a supply, it does not delete it');
{
  const mkLoop = (withBattery) => {
    const bat = mk('battery-9v'),
      a = mk('resistor', { value: 1000 }),
      b = mk('resistor', { value: 1000 }),
      om = mk('multimeter', { mode: 'resistance' });
    const parts = withBattery ? [bat, a, b, om] : [a, b, om];
    const ws = withBattery
      ? [w(bat, '+', a, '1'), w(a, '2', b, '1'), w(b, '2', bat, '-')]
      : [w(a, '2', b, '1'), w(b, '2', a, '1')];
    ws.push(w(om, 'PROBE', a, '1'), w(om, 'COM', a, '2'));
    return V(states(parts, ws), om);
  };
  const powered = mkLoop(true),
    bare = mkLoop(false);
  ok(
    'powered loop refuses resistance reading; unpowered reads 500 ohm (C10)',
    powered.value === null && powered.overload && near(bare.value, 500, 2),
    { powered, bare }
  );
  ok('...and the powered one still warns', /powered/i.test(powered.warning || ''), powered);
}

console.log('\nN2. A battery has internal resistance and a charge that matters');
{
  const loaded = (charge, R) => {
    const bat = mk('battery-9v', { charge }),
      r = mk('resistor', { value: R }),
      vm = mk('multimeter', { mode: 'voltage' });
    const st = states(
      [bat, r, vm],
      [w(bat, '+', r, '1'), w(r, '2', bat, '-'), w(vm, 'PROBE', bat, '+'), w(vm, 'COM', bat, '-')]
    );
    return { v: st[vm.id].meter.value, bat: st[bat.id] };
  };
  const light = loaded(100, 1e5).v,
    heavy = loaded(100, 22).v;
  ok('terminal voltage falls as the load current rises', heavy < light - 0.1, { light, heavy });
  ok('...by I * r_int, not by a fixed offset', near(light, 9, 0.01) && near(heavy, (9 * 22) / 23.5, 0.02), {
    light,
    heavy,
  });
  const full = loaded(100, 220).v,
    flat = loaded(0, 220).v;
  ok('a flat battery cannot hold its voltage under load', flat < full * 0.5, { full, flat });
  const short = loaded(100, 0.1);
  ok('a short circuit is large but finite', short.v > 0 && short.v < 1, short);
  ok(
    '...and the battery reports the overload',
    /overloaded/i.test(short.bat.warning || '') && short.bat.error === true,
    short.bat
  );
  ok('nominal EMF at 100 % is unchanged', AC.batteryVoltage({ props: { voltage: 9, charge: 100 } }) === 9);
}

console.log('\n#6. "Protected" means a resistor in the LED\'s own loop');
{
  const bat = mk('battery-9v'),
    l = mk('led'),
    far = mk('resistor', { value: 220 });
  const st = states([bat, l, far], [w(bat, '+', l, 'A'), w(l, 'C', bat, '-')]);
  ok('a bare LED burns', st[l.id].burned === true, st[l.id]);
  ok(
    'an unrelated resistor elsewhere does not change the message',
    /add a series resistor/i.test(st[l.id].warning) && !/larger series resistor/i.test(st[l.id].warning),
    st[l.id].warning
  );
  const bat2 = mk('battery-9v'),
    r2 = mk('resistor', { value: 10 }),
    l2 = mk('led');
  const st2 = states([bat2, r2, l2], [w(bat2, '+', r2, '1'), w(r2, '2', l2, 'A'), w(l2, 'C', bat2, '-')]);
  ok(
    'a real series resistor that is too small says so',
    /larger series resistor/i.test(st2[l2.id].warning),
    st2[l2.id].warning
  );
}

console.log('\n#7 / #8. Signed readings, a µA range, rounding before units');
{
  const mkA = (swap) => {
    const bat = mk('battery-9v'),
      r = mk('resistor', { value: 220 }),
      l = mk('led'),
      am = mk('multimeter', { mode: 'current' });
    const ws = swap
      ? [w(bat, '+', am, 'COM'), w(am, 'PROBE', r, '1')]
      : [w(bat, '+', am, 'PROBE'), w(am, 'COM', r, '1')];
    ws.push(w(r, '2', l, 'A'), w(l, 'C', bat, '-'));
    return V(states([bat, r, l, am], ws), am);
  };
  const a = mkA(false),
    b = mkA(true);
  ok('an ammeter wired the right way round shows no sign', !a.display.startsWith('-'), a);
  ok('swapped leads show a minus sign', b.display.startsWith('-') && b.reversed === true, b);
  ok('...with the same magnitude (value stays a magnitude)', near(a.value, b.value, 1e-9) && b.value > 0, {
    a,
    b,
  });
  const bat = mk('battery-9v'),
    r = mk('resistor', { value: 100 }),
    l = mk('led'),
    am = mk('multimeter', { mode: 'current' });
  const micro = V(
    states(
      [bat, r, l, am],
      [w(bat, '+', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', l, 'A'), w(l, 'C', bat, '-')]
    ),
    am
  );
  void micro;
  const bat3 = mk('battery-9v'),
    r3 = mk('resistor', { value: 1e5 }),
    l3 = mk('led'),
    am3 = mk('multimeter', { mode: 'current' });
  const mu = V(
    states(
      [bat3, r3, l3, am3],
      [w(bat3, '+', am3, 'PROBE'), w(am3, 'COM', r3, '1'), w(r3, '2', l3, 'A'), w(l3, 'C', bat3, '-')]
    ),
    am3
  );
  ok('72 µA is shown in µA, not as 0.00 mA', mu.unit === 'µA' && near(Number(mu.display), 72, 1), mu);
}
{
  const ohm = (R) => {
    const r = mk('resistor', { value: R }),
      om = mk('multimeter', { mode: 'resistance' });
    return V(states([r, om], [w(om, 'PROBE', r, '1'), w(om, 'COM', r, '2')]), om);
  };
  ok('4.7 ohm keeps its decimals', ohm(4.7).display === '4.70' && ohm(4.7).unit === 'Ω', ohm(4.7));
  ok(
    '999.7 ohm rolls to kΩ, never "1000Ω"',
    ohm(999.7).unit === 'kΩ' && ohm(999.7).display === '1.00',
    ohm(999.7)
  );
  const sh = mk('multimeter', { mode: 'resistance' }),
    rr = mk('resistor');
  const m = V(states([sh, rr], [w(sh, 'PROBE', rr, '1'), w(sh, 'COM', rr, '1')]), sh);
  ok('shorted probes use the same format as a 4.7 ohm reading', m.display === '0.00' && m.unit === 'Ω', m);
  const fm = new AC.Sim(proj([], []));
  ok('999.96 mV rolls to volts', fm.fmtVolts(0.99996).unit === 'V', fm.fmtVolts(0.99996));
  ok('999.96 mA rolls to amps', fm.fmtAmps(0.99996).unit === 'A', fm.fmtAmps(0.99996));
}

console.log('\nE2. "No series resistor" warns, it does not destroy');
/* The rule used to be topological: with no resistor anywhere in the project,
   merely driving an LED destroyed it, whatever current it carried. These are
   the audit's own cases -- every one well inside its rating, so every one must
   survive with only the wiring warning. */
for (const [tag, v, colors] of [
  ['2 red @ 3.7 V', 3.7, ['red', 'red']],
  ['blue @ 3.4 V', 3.4, ['blue']],
  ['5 red @ 9.1 V', 9.1, ['red', 'red', 'red', 'red', 'red']],
  ['4 red + green @ 9.5 V', 9.5, ['red', 'red', 'red', 'red', 'green']],
]) {
  const bat = mk('battery-9v', { voltage: v });
  const ls = colors.map((c) => mk('led', { color: c }));
  const ws = [w(bat, '+', ls[0], 'A')];
  for (let i = 0; i < ls.length - 1; i++) ws.push(w(ls[i], 'C', ls[i + 1], 'A'));
  ws.push(w(ls[ls.length - 1], 'C', bat, '-'));
  const sim = new AC.Sim(proj([bat, ...ls], ws));
  let st;
  for (let i = 0; i < 3; i++) st = sim.states();
  ok(
    `${tag}: every LED survives`,
    ls.every((l) => st[l.id].burned !== true),
    ls.map((l) => st[l.id])
  );
  ok(
    `${tag}: every LED lights`,
    ls.every((l) => st[l.id].current > 1e-4),
    ls.map((l) => st[l.id].current)
  );
  ok(
    `${tag}: the no-resistor warning is still shown`,
    ls.every((l) => /no series resistor/i.test(st[l.id].warning)),
    ls.map((l) => st[l.id].warning)
  );
}
{
  const bat = mk('battery-9v', { voltage: 9 }),
    l = mk('led', { color: 'red' });
  const st = states([bat, l], [w(bat, '+', l, 'A'), w(l, 'C', bat, '-')]);
  ok('control: a bare red LED on 9 V still burns', st[l.id].burned === true, st[l.id]);
}
{
  const bat = mk('battery-9v', { voltage: 9 }),
    a = mk('led', { color: 'red' }),
    b = mk('led', { color: 'red' });
  const st = states([bat, a, b], [w(bat, '+', a, 'A'), w(a, 'C', b, 'A'), w(b, 'C', bat, '-')]);
  ok(
    'control: 2 red @ 9 V carry ~250 mA and still burn',
    st[a.id].burned === true || st[b.id].burned === true,
    { a: st[a.id], b: st[b.id] }
  );
}

console.log('\nE3. A series voltmeter is flagged whatever else is on the board');
{
  /* Branch 1 is a normal live branch; branch 2 has the voltmeter in series.
     The live branch used to raise the global supply current and hide the
     warning, so the same miswiring read as a valid 7.20 V measurement. */
  const bat = mk('battery-9v', { voltage: 9 });
  const r1 = mk('resistor', { value: 220 }),
    l1 = mk('led', { color: 'red' });
  const r2 = mk('resistor', { value: 220 }),
    l2 = mk('led', { color: 'red' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [bat, r1, l1, r2, l2, vm],
    [
      w(bat, '+', r1, '1'),
      w(r1, '2', l1, 'A'),
      w(l1, 'C', bat, '-'),
      w(bat, '+', r2, '1'),
      w(r2, '2', l2, 'A'),
      w(l2, 'C', vm, 'COM'),
      w(vm, 'PROBE', bat, '-'),
    ]
  );
  const m = st[vm.id].meter;
  ok(
    'a series voltmeter next to a live branch is flagged',
    m.seriesMiswire === true && m.display === '---',
    m
  );
  ok('...and the warning says so', /wired in series/i.test(m.warning || ''), m);
}
{
  /* Two voltmeters, both in the return path of the same dead branch: neither
     may accept the other as "the part being measured". */
  const bat = mk('battery-9v', { voltage: 9 });
  const r = mk('resistor', { value: 220 }),
    l = mk('led', { color: 'red' });
  const vm1 = mk('multimeter', { mode: 'voltage' }),
    vm2 = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [bat, r, l, vm1, vm2],
    [
      w(bat, '+', r, '1'),
      w(r, '2', l, 'A'),
      w(l, 'C', vm1, 'COM'),
      w(vm1, 'PROBE', bat, '-'),
      w(vm2, 'COM', l, 'C'),
      w(vm2, 'PROBE', bat, '-'),
    ]
  );
  ok(
    'two series voltmeters are both flagged',
    st[vm1.id].meter.seriesMiswire === true && st[vm2.id].meter.seriesMiswire === true,
    { vm1: st[vm1.id].meter, vm2: st[vm2.id].meter }
  );
}
{
  /* Control: a voltmeter correctly across the load is never blamed. */
  const bat = mk('battery-9v', { voltage: 9 });
  const r = mk('resistor', { value: 220 }),
    l = mk('led', { color: 'red' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [bat, r, l, vm],
    [
      w(bat, '+', r, '1'),
      w(r, '2', l, 'A'),
      w(l, 'C', bat, '-'),
      w(vm, 'PROBE', l, 'A'),
      w(vm, 'COM', l, 'C'),
    ]
  );
  ok(
    'control: a parallel voltmeter across the LED reads its drop',
    !st[vm.id].meter.seriesMiswire && near(st[vm.id].meter.value, 2.11, 0.3),
    st[vm.id].meter
  );
}

console.log("\nE4. A resistance-mode meter is a bounded source in every other meter's solve");
{
  /* Ohmmeter across the whole 1000 ohm + ammeter chain: its test source is
     current-limited to ~1.2 mA, so the series ammeter must read that current,
     not 0.00 mA -- and the terminals must sit at current * resistance, not at
     an unloaded nominal 1 V. */
  const r = mk('resistor', { value: 1000 });
  const am = mk('multimeter', { mode: 'current' });
  const om = mk('multimeter', { mode: 'resistance' });
  const st = states([r, am, om], [w(r, '2', am, 'COM'), w(om, 'COM', r, '1'), w(om, 'PROBE', am, 'PROBE')]);
  ok('the ohmmeter reads the chain (~1000 ohm)', near(st[om.id].meter.value, 1000, 2), st[om.id].meter);
  ok(
    '...and the series ammeter agrees at the compliance current (~1.2 mA)',
    near(st[am.id].meter.value, 1.2e-3, 0.1e-3),
    st[am.id].meter
  );
}
{
  /* Ohmmeter and voltmeter across the same 1 kohm resistor must describe the
     same circuit: the voltmeter reads what the ohmmeter's terminals reach,
     which is the compliance current times the 1 kohm -- not an unloaded 1 V. */
  const r = mk('resistor', { value: 1000 });
  const om = mk('multimeter', { mode: 'resistance' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [r, om, vm],
    [w(om, 'PROBE', r, '1'), w(om, 'COM', r, '2'), w(vm, 'PROBE', r, '1'), w(vm, 'COM', r, '2')]
  );
  ok('the ohmmeter still reads ~1000 ohm', near(st[om.id].meter.value, 1000, 2), st[om.id].meter);
  ok(
    "the parallel voltmeter agrees with the ohmmeter's terminals (~1.2 V)",
    near(st[vm.id].meter.value, 1.2, 0.15),
    st[vm.id].meter
  );
}

console.log('\nE6. An ohmmeter only warns "powered" for a connected supply');
{
  const bat = mk('battery-9v', { voltage: 9 });
  const r = mk('resistor', { value: 220 });
  const om = mk('multimeter', { mode: 'resistance' });
  const st = states([bat, r, om], [w(om, 'COM', r, '1'), w(om, 'PROBE', r, '2')]);
  ok(
    'a battery sitting unconnected does not trigger the powered warning',
    !/powered/i.test(st[om.id].meter.warning || ''),
    st[om.id].meter
  );
  ok('...and the resistor still reads 220 ohm', near(st[om.id].meter.value, 220, 0.5), st[om.id].meter);
}
{
  /* Control: a battery wired into the measured loop still warns. */
  const bat = mk('battery-9v', { voltage: 9 });
  const a = mk('resistor', { value: 1000 }),
    b = mk('resistor', { value: 1000 });
  const om = mk('multimeter', { mode: 'resistance' });
  const st = states(
    [bat, a, b, om],
    [
      w(bat, '+', a, '1'),
      w(a, '2', b, '1'),
      w(b, '2', bat, '-'),
      w(om, 'PROBE', a, '1'),
      w(om, 'COM', a, '2'),
    ]
  );
  ok(
    'control: a connected battery still warns',
    /powered/i.test(st[om.id].meter.warning || ''),
    st[om.id].meter
  );
}

console.log('\nE10. Parallel batteries combine physically, order-independently');
{
  const pair = (vA, cA, vB, cB, reverse, aFirst) => {
    const bA = mk('battery-9v', { voltage: vA, charge: cA });
    const bB = mk('battery-9v', { voltage: vB, charge: cB });
    const r = mk('resistor', { value: 220 }),
      l = mk('led', { color: 'red' });
    const am = mk('multimeter', { mode: 'current' });
    const parts = aFirst ? [bA, bB, r, l, am] : [bB, bA, r, l, am];
    const ws = [w(bA, '+', r, '1'), w(bA, '-', am, 'PROBE'), w(r, '2', l, 'A'), w(l, 'C', am, 'COM')];
    if (reverse) ws.push(w(bB, '-', r, '1'), w(bB, '+', am, 'PROBE'));
    else ws.push(w(bB, '+', r, '1'), w(bB, '-', am, 'PROBE'));
    const st = states(parts, ws);
    return { mA: st[am.id].meter.value * 1000, A: st[bA.id], B: st[bB.id] };
  };
  const ffA = pair(9, 100, 9, 0, false, true),
    ffB = pair(9, 100, 9, 0, false, false);
  ok('9 V fresh + 9 V flat: same current whichever battery is listed first', near(ffA.mA, ffB.mA, 0.05), {
    ffA: ffA.mA,
    ffB: ffB.mA,
  });
  ok('...and the pair still runs the load', near(ffA.mA, 31.05, 0.5), ffA);
  const n3A = pair(9, 100, 3, 100, false, true),
    n3B = pair(9, 100, 3, 100, false, false);
  ok('9 V + 3 V: same current in both orders', near(n3A.mA, n3B.mA, 0.05), { n3A: n3A.mA, n3B: n3B.mA });
  ok(
    '9 V + 3 V: the overload is reported on both batteries, not hidden',
    /overloaded/i.test(n3A.A.warning || '') && /overloaded/i.test(n3A.B.warning || ''),
    { A: n3A.A.warning, B: n3A.B.warning }
  );
  const revA = pair(9, 100, 9, 100, true, true),
    revB = pair(9, 100, 9, 100, true, false);
  ok('9 V + reversed 9 V: no load current in either order', revA.mA < 1e-3 && revB.mA < 1e-3, {
    revA: revA.mA,
    revB: revB.mA,
  });
  ok(
    '9 V + reversed 9 V: a battery fault is reported in both orders',
    /overloaded/i.test(revA.A.warning || '') && /overloaded/i.test(revB.A.warning || ''),
    { revA: revA.A.warning, revB: revB.A.warning }
  );
}

console.log('\nE11. A resistance-mode meter cannot power, short or destroy a circuit');
{
  /* The "713 mA" defect. An ohmmeter clipped across the 220 ohm in a live
     loop stamped an unbounded 1 V source that ADDED to the battery EMF and
     shorted out the resistor it was measuring, so a healthy LED was reported
     as destroyed by a current no ammeter could see. */
  const mkLed = (rv) => {
    const b = mk('battery-9v', { voltage: 9 });
    const r = mk('resistor', { value: rv });
    const l = mk('led', { color: 'red' });
    const om = mk('multimeter', { mode: 'resistance' });
    const st = states(
      [b, r, l, om],
      [w(b, '+', r, '1'), w(r, '2', l, 'A'), w(l, 'C', b, '-'), w(om, 'COM', r, '1'), w(om, 'PROBE', r, '2')]
    );
    return { st, l, om, b };
  };
  for (const rv of [220, 1000, 10000]) {
    const alone = (() => {
      const b = mk('battery-9v', { voltage: 9 });
      const r = mk('resistor', { value: rv });
      const l = mk('led', { color: 'red' });
      return states([b, r, l], [w(b, '+', r, '1'), w(r, '2', l, 'A'), w(l, 'C', b, '-')])[l.id];
    })();
    const { st, l } = mkLed(rv);
    ok(
      'R=' + rv + ': the LED does not burn when an ohmmeter is clipped across the resistor',
      !st[l.id].burned,
      st[l.id]
    );
    ok(
      'R=' + rv + ': the LED current is unchanged by the ohmmeter',
      near(st[l.id].current, alone.current, Math.max(1e-6, Math.abs(alone.current) * 0.02)),
      { withMeter: st[l.id].current, alone: alone.current }
    );
  }
  {
    /* The quoted burn current must match a current that really flowed. */
    const b = mk('battery-9v', { voltage: 9 });
    const r = mk('resistor', { value: 0.5 });
    const l = mk('led', { color: 'red' });
    const st = states([b, r, l], [w(b, '+', r, '1'), w(r, '2', l, 'A'), w(l, 'C', b, '-')]);
    ok(
      'a burned LED publishes the current that destroyed it',
      near(st[l.id].burnCurrent, 0.6, 0.05),
      st[l.id]
    );
  }
  {
    /* An ohmmeter across an idle battery is not a short circuit. */
    const b = mk('battery-9v', { voltage: 9 });
    const om = mk('multimeter', { mode: 'resistance' });
    const st = states([b, om], [w(om, 'COM', b, '+'), w(om, 'PROBE', b, '-')]);
    ok(
      'a meter on an idle battery draws no destructive current',
      Math.abs(st[b.id].current) < 0.01,
      st[b.id]
    );
    ok('...and does not raise a battery overload', !/overload/i.test(st[b.id].warning || ''), st[b.id]);
  }
  {
    /* Two ohmmeters in one live loop must not invent a 6 A overload. */
    const b = mk('battery-9v', { voltage: 9 });
    const r = mk('resistor', { value: 220 });
    const l = mk('led', { color: 'red' });
    const om1 = mk('multimeter', { mode: 'resistance' });
    const om2 = mk('multimeter', { mode: 'resistance' });
    const st = states(
      [b, r, l, om1, om2],
      [
        w(b, '+', r, '1'),
        w(r, '2', l, 'A'),
        w(l, 'C', b, '-'),
        w(om1, 'COM', r, '1'),
        w(om1, 'PROBE', r, '2'),
        w(om2, 'COM', l, 'C'),
        w(om2, 'PROBE', l, 'A'),
      ]
    );
    ok(
      'two ohmmeters in one loop leave the LED running',
      !st[l.id].burned && near(st[l.id].current, 0.0311, 5e-4),
      st[l.id]
    );
    ok('...and raise no battery overload', !/overload/i.test(st[b.id].warning || ''), st[b.id]);
  }
}

console.log("\nE12. A dial moved on one meter does not move another meter's reading");
{
  /* Wiring fixed; only the second meter's dial changes. The LED current and the
     series ammeter must be identical in all three dial positions. */
  const build = (dial) => {
    const b = mk('battery-9v', { voltage: 9 });
    const r = mk('resistor', { value: 220 });
    const l = mk('led', { color: 'red' });
    const am = mk('multimeter', { mode: 'current' });
    const m2 = mk('multimeter', { mode: dial });
    return states(
      [b, r, l, am, m2],
      [
        w(b, '+', r, '1'),
        w(r, '2', l, 'A'),
        w(l, 'C', am, 'COM'),
        w(am, 'PROBE', b, '-'),
        w(m2, 'COM', l, 'C'),
        w(m2, 'PROBE', l, 'A'),
      ]
    );
  };
  const v = build('voltage');
  const a = build('current');
  const o = build('resistance');
  const ledV = (s) => Object.values(s).find((x) => x && x.maxCurrent != null);
  const ref = ledV(v).current;
  ok('the reference reading is a lit LED', near(ref, 0.0311, 5e-4), { ref });
  ok('switching the second meter to resistance leaves the LED alone', near(ledV(o).current, ref, 1e-5), {
    got: ledV(o).current,
    ref,
  });
  /* An ammeter clamped ACROSS the LED is a 1 mOhm shunt: it really does bypass
     the LED and the loop carries ~41 mA instead. That is not a dial changing a
     measurement, it is a second instrument being wired as a short -- so the
     valid invariant is that the LED is not destroyed and every ammeter agrees. */
  ok('an ammeter across the LED does not destroy it', !ledV(a).burned, ledV(a));
  {
    const amReadings = Object.values(a)
      .filter((x) => x && x.meter && x.meter.mode === 'current' && !x.meter.overload)
      .map((x) => x.meter.value);
    ok(
      '...and both ammeters agree on the new loop current',
      amReadings.length === 2 && near(amReadings[0], amReadings[1], 1e-6),
      { amReadings }
    );
  }
}

console.log('\nE13. A series voltmeter reports nothing, in the display AND in the data');
{
  const b = mk('battery-9v', { voltage: 9 });
  const r = mk('resistor', { value: 220 });
  const l = mk('led', { color: 'red' });
  const vm = mk('multimeter', { mode: 'voltage' });
  const st = states(
    [b, r, l, vm],
    [w(b, '+', r, '1'), w(r, '2', l, 'A'), w(l, 'C', vm, 'COM'), w(vm, 'PROBE', b, '-')]
  );
  const m = st[vm.id].meter;
  ok('the series voltmeter is flagged', m.seriesMiswire === true, m);
  ok('...its display is "---"', m.display === '---', m);
  ok('...and it carries no hidden value', m.value === null && m.signedValue === null, m);
}

console.log('\nE14. A wire shorting the battery still reports the current it drives');
{
  /* Both pins collapse onto ONE net, so the solver has no potential difference
     to work from and used to leave `current` undefined. The battery was
     visibly burning amps into a wire while reporting nothing. */
  const b = mk('battery-9v', { voltage: 9 });
  const st = states([b], [w(b, '+', b, '-')]);
  const volt = AC.batteryVoltage(b);
  const rint = AC.batteryResistance(b);
  const want = volt / rint;
  ok('the short is reported', /Short circuit/.test(st[b.id].warning || ''), st[b.id]);
  ok('the short current is not undefined', typeof st[b.id].current === 'number', st[b.id]);
  ok(
    'the short current is EMF/internal-resistance (' + want.toFixed(2) + ' A)',
    Math.abs((st[b.id].current || 0) - want) < 0.05,
    st[b.id].current
  );
  ok('the battery is flagged overloaded', st[b.id].overload === true, st[b.id]);
}

console.log('\nE15. An ammeter earns no reading when a wire fuses its own probes');
{
  /* COM and PROBE share one net, so no voltage can appear across the shunt.
     Reporting 0.0 uA implied nothing was flowing while 6 A was. */
  const b = mk('battery-9v', { voltage: 9 });
  const am = mk('multimeter', { mode: 'current' });
  const st = states([b, am], [w(b, '+', b, '-'), w(b, '+', am, 'PROBE'), w(am, 'COM', b, '-')]);
  const m = st[am.id].meter;
  ok('the ammeter admits it cannot read', m.display === '---', m);
  ok('...and says why rather than claiming zero', /shorts the two probes/.test(m.warning || ''), m);
  ok('...while the battery still reports the true current', (st[b.id].current || 0) > 1, st[b.id].current);
}

console.log('\nE16. A series ammeter in a shorted loop still reads the real current');
{
  /* Here the meter IS the short, so the probes are on different nets and the
     shunt reading is genuine. The guard above must not swallow this case. */
  const b = mk('battery-9v', { voltage: 9 });
  const am = mk('multimeter', { mode: 'current' });
  const st = states([b, am], [w(b, '+', am, 'COM'), w(am, 'PROBE', b, '-')]);
  const m = st[am.id].meter;
  ok('the ammeter displays a number, not "---"', m.display !== '---', m);
  ok(
    'its magnitude matches the battery current',
    Math.abs(Math.abs(m.value) - Math.abs(st[b.id].current)) < 0.05,
    {
      meter: m.value,
      battery: st[b.id].current,
    }
  );
}

console.log('\n────────────────────────────');

console.log('\nE17. Every Arduino board in a project is electrically live');
{
  /* One sketch, several boards. Each board must power its own rails and drive
   * its own pins. Before this was fixed the netlist kept only the FIRST board,
   * so a second board's 5 V rail sat at 0 V and a voltmeter on it read a
   * confident 0.00 V with no warning -- a false measurement. */
  const runWithCode = (parts, wires, code) => {
    const sim = new AC.Sim({ parts, wires, code });
    const runner = new AC.Runner(sim);
    runner.start(code);
    for (let f = 0; f < 30 && runner.running; f += 1) runner.tick(16, 10);
    return sim.states();
  };
  const HIGH = 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); }';

  /* Rails on every board. */
  for (const nBoards of [1, 2, 3]) {
    const parts = [];
    const wires = [];
    const meters = [];
    for (let i = 0; i < nBoards; i += 1) {
      const b = mk('arduino-uno', {});
      const m = mk('multimeter', { mode: 'voltage' });
      parts.push(b, m);
      meters.push(m);
      wires.push(w(b, '5V', m, 'PROBE'), w(b, 'GND', m, 'COM'));
    }
    const st = runWithCode(parts, wires, HIGH);
    const rails = meters.map((m) => st[m.id].meter.value);
    ok(
      nBoards + ' board(s): every 5 V rail reads 5 V',
      rails.every((v) => near(v, 5, 0.05)),
      rails
    );
  }

  /* Pins on every board follow the sketch, not just the first one. */
  {
    const b1 = mk('arduino-uno', {});
    const b2 = mk('arduino-uno', {});
    const m1 = mk('multimeter', { mode: 'voltage' });
    const m2 = mk('multimeter', { mode: 'voltage' });
    const st = runWithCode(
      [b1, b2, m1, m2],
      [
        w(m1, 'PROBE', b1, 'D13'),
        w(m1, 'COM', b1, 'GND'),
        w(m2, 'PROBE', b2, 'D13'),
        w(m2, 'COM', b2, 'GND'),
      ],
      HIGH
    );
    ok('board 1 D13 is HIGH', near(st[m1.id].meter.value, 5, 0.05), st[m1.id].meter);
    ok(
      'board 2 D13 is HIGH too (was 0 V before the fix)',
      near(st[m2.id].meter.value, 5, 0.05),
      st[m2.id].meter
    );
  }

  /* A load on the second board behaves like a load on the first. */
  {
    const b1 = mk('arduino-uno', {});
    const b2 = mk('arduino-uno', {});
    const am = mk('multimeter', { mode: 'current' });
    const r = mk('resistor', { value: 220 });
    const led = mk('led', { color: 'red' });
    const st = runWithCode(
      [b1, b2, am, r, led],
      [w(b2, 'D13', am, 'PROBE'), w(am, 'COM', r, '1'), w(r, '2', led, 'A'), w(led, 'C', b2, 'GND')],
      HIGH
    );
    const want = (5 - 1.8) / (220 + 10);
    ok('an LED on board 2 lights', st[led.id].current > 0.005, st[led.id]);
    ok('its current matches (5 - 1.8)/(220 + 10)', near(st[led.id].current, want, want * 0.05), {
      got: st[led.id].current,
      want,
    });
    ok(
      'the ammeter on board 2 agrees with the LED',
      near(st[am.id].meter.value, want, want * 0.05),
      st[am.id].meter
    );
  }
}

console.log('\nE18. A tone drives its pin, and an echo obeys its own node');
{
  /* tone() used to only record a frequency: the pin stayed undriven, so a
     voltmeter on it read 0.0 mV, a buzzer behind a series meter never sounded,
     and one of thirty parallel buzzers was the only one that did. */
  const runWithCode = (parts, wires, code) => {
    const sim = new AC.Sim({ parts, wires, code });
    if (code) {
      const runner = new AC.Runner(sim);
      runner.start(code);
      for (let f = 0; f < 40 && runner.running; f += 1) runner.tick(16, 10);
    }
    return { sim, st: sim.states() };
  };
  const TONE = 'void setup(){ pinMode(8, OUTPUT); }\nvoid loop(){ tone(8, 440); delay(400); }';

  /* The pin carries a 5 V square wave, so a DC meter reads about half of it. */
  {
    const u = mk('arduino-uno');
    const b = mk('buzzer');
    const vm = mk('multimeter', { mode: 'voltage' });
    const { st } = runWithCode(
      [u, b, vm],
      [w(u, 'D8', b, '1'), w(b, '2', u, 'GND'), w(vm, 'PROBE', u, 'D8'), w(vm, 'COM', u, 'GND')],
      TONE
    );
    ok(
      'a voltmeter on a tone pin reads about half the rail',
      near(st[vm.id].meter.value, 2.5, 0.2),
      st[vm.id].meter
    );
  }

  /* A 1 mOhm ammeter in the buzzer's lead changes nothing. */
  {
    const u = mk('arduino-uno');
    const b = mk('buzzer');
    const am = mk('multimeter', { mode: 'current' });
    const { st } = runWithCode(
      [u, b, am],
      [w(u, 'D8', am, 'PROBE'), w(am, 'COM', b, '1'), w(b, '2', u, 'GND')],
      TONE
    );
    ok('a buzzer behind a series ammeter still sounds', st[b.id].buzzer === true, st[b.id]);
  }

  /* Every buzzer on the pin is driven by it. */
  {
    const u = mk('arduino-uno');
    const parts = [u];
    const wires = [];
    const bz = [];
    for (let i = 0; i < 4; i += 1) {
      const b = mk('buzzer');
      bz.push(b);
      parts.push(b);
      wires.push(w(u, 'D8', b, '1'), w(b, '2', u, 'GND'));
    }
    const { st } = runWithCode(parts, wires, TONE);
    ok(
      'all four parallel buzzers sound',
      bz.every((b) => st[b.id].buzzer === true),
      bz.map((b) => st[b.id])
    );
  }

  /* Stopping the tone releases the pin. */
  {
    const u = mk('arduino-uno');
    const b = mk('buzzer');
    const vm = mk('multimeter', { mode: 'voltage' });
    const sim = new AC.Sim({
      parts: [u, b, vm],
      wires: [w(u, 'D8', b, '1'), w(b, '2', u, 'GND'), w(vm, 'PROBE', u, 'D8'), w(vm, 'COM', u, 'GND')],
      code: '',
    });
    sim.tone('D8', 440);
    ok(
      'the pin is driven while the tone plays',
      near(sim.states()[vm.id].meter.value, 2.5, 0.2),
      sim.states()[vm.id].meter
    );
    sim.noTone('D8');
    ok(
      'noTone() drops the pin back to 0 V',
      near(sim.states()[vm.id].meter.value, 0, 0.05),
      sim.states()[vm.id].meter
    );
  }

  /* ECHO: a wire to ground means no edge, a series part means nothing. */
  const echoCircuit = (kind) => {
    const u = mk('arduino-uno');
    const s = mk('ultrasonic', { distance: 40 });
    const parts = [u, s];
    const wires = [w(u, '5V', s, 'VCC'), w(u, 'GND', s, 'GND'), w(u, 'D9', s, 'TRIG')];
    if (kind === 'shorted') wires.push(w(u, 'D10', s, 'ECHO'), w(s, 'ECHO', u, 'GND'));
    else if (kind === 'meter') {
      const am = mk('multimeter', { mode: 'current' });
      parts.push(am);
      wires.push(w(s, 'ECHO', am, 'PROBE'), w(am, 'COM', u, 'D10'));
    } else if (kind === 'resistor') {
      const r = mk('resistor', { value: 1000 });
      parts.push(r);
      wires.push(w(s, 'ECHO', r, '1'), w(r, '2', u, 'D10'));
    } else wires.push(w(u, 'D10', s, 'ECHO'));
    const sim = new AC.Sim({ parts, wires, code: '' });
    sim.writeDigital('D9', 0);
    sim.writeDigital('D9', 1);
    return sim.pulseIn('D10', 1, 100000);
  };
  ok('a direct echo is 2320 us for 40 cm', echoCircuit('direct') === 2320, echoCircuit('direct'));
  ok('an ECHO wired to ground returns no pulse', echoCircuit('shorted') === 0, echoCircuit('shorted'));
  ok(
    'an echo through a 1 mOhm ammeter still reads 2320 us',
    echoCircuit('meter') === 2320,
    echoCircuit('meter')
  );
  ok('an echo through 1 kOhm still reads 2320 us', echoCircuit('resistor') === 2320, echoCircuit('resistor'));

  /* The sensor is a load on its supply. */
  {
    const u = mk('arduino-uno');
    const s = mk('ultrasonic', { distance: 40 });
    const am = mk('multimeter', { mode: 'current' });
    const sim = new AC.Sim({
      parts: [u, s, am],
      wires: [
        w(u, '5V', am, 'PROBE'),
        w(am, 'COM', s, 'VCC'),
        w(u, 'GND', s, 'GND'),
        w(u, 'D9', s, 'TRIG'),
        w(u, 'D10', s, 'ECHO'),
      ],
      code: '',
    });
    for (let i = 0; i < 10; i += 1) sim.update(50);
    const amps = Math.abs(sim.states()[am.id].meter.value);
    ok('an ammeter in the VCC lead reads about 15 mA', amps > 0.01 && amps < 0.02, amps);
  }
  {
    const u = mk('arduino-uno');
    const parts = [u];
    const wires = [];
    for (let i = 0; i < 8; i += 1) {
      const s = mk('ultrasonic', { distance: 40 });
      parts.push(s);
      wires.push(w(u, '5V', s, 'VCC'), w(u, 'GND', s, 'GND'));
    }
    const rail = new AC.Sim({ parts, wires, code: '' }).railCurrent('5V');
    ok('eight sensors show up in the 5 V rail budget', rail > 0.08 && rail < 0.16, rail);
  }
}

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
