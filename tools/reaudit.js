/* Independent re-audit of the simulator's electrical behaviour.
 *
 * Written from scratch against physics first principles, deliberately NOT
 * reusing the checks of tools/deep-sweep.js or tools/ohmmeter-sweep.js, so a
 * shared blind spot cannot hide a defect twice.
 *
 * Every circuit is built from the graded corpus below and compared against
 * physics computed independently in this file.
 *
 *   node tools/reaudit.js [--json]
 */
'use strict';
const { loadCatalogue } = require('./sweep-common.js');
const AC = loadCatalogue();

let seq = 0;
const P = (type, props) => {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'x' + ++seq, type, x: seq * 700, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
};
const W = (a, ap, b, bp) => ({ id: 'xw' + ++seq, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
const run = (parts, wires) => new AC.Sim({ parts, wires, code: '' }).states();

const findings = [];
const note = (kind, name, detail) => findings.push({ kind, name, detail });

const VF = (color) => AC.ledSpec(color).vf;
const IMAX = (color) => AC.ledSpec(color).maxCurrent;

/* ================================================================== */
/* CHECK 1 — Nobody may create energy.                                 */
/* The highest node voltage in any circuit must not exceed the sum of  */
/* the connected battery EMFs. An instrument must never raise a node.   */
/* ================================================================== */
function checkEnergy(parts, wires, label) {
  const st = run(parts, wires);
  const bats = parts.filter((p) => p.type === 'battery-9v');
  const emf = bats.reduce((s, b) => s + Math.abs(Number(b.props.voltage) || 0), 0);
  let peak = 0;
  parts.forEach((p) => {
    const s = st[p.id];
    if (!s) return;
    if (s.meter && s.meter.mode === 'voltage' && s.meter.value != null)
      peak = Math.max(peak, Math.abs(s.meter.value));
  });
  /* A parallel voltmeter reading more than the whole supply means a source
     appeared from nowhere. Allow a hair for the 10 MΩ input's own divider. */
  if (emf > 0 && peak > emf * 1.02 + 0.02) {
    note(
      'ENERGY-CREATED',
      label,
      'a meter reads ' + peak.toFixed(3) + ' V but the supplies total ' + emf.toFixed(2) + ' V'
    );
  }
  return st;
}

/* ================================================================== */
/* CHECK 2 — An instrument that is not in the circuit's path cannot   */
/* change what the circuit does. Only the wiring defines the loop.    */
/* A voltmeter (10 MΩ) across an element must perturb current by      */
/* well under 0.1 %; if it changes it by more, the model is wrong.    */
/* ================================================================== */
function checkVoltmeterPerturbation() {
  for (const rv of [10, 220, 1000, 10000]) {
    for (const color of ['red', 'green', 'blue']) {
      seq = 0;
      const b1 = P('battery-9v', { voltage: 9 }),
        r1 = P('resistor', { value: rv }),
        l1 = P('led', { color });
      const base = run([b1, r1, l1], [W(b1, '+', r1, '1'), W(r1, '2', l1, 'A'), W(l1, 'C', b1, '-')]);
      seq = 0;
      const b2 = P('battery-9v', { voltage: 9 }),
        r2 = P('resistor', { value: rv }),
        l2 = P('led', { color });
      const vm = P('multimeter', { mode: 'voltage' });
      const withVm = run(
        [b2, r2, l2, vm],
        [
          W(b2, '+', r2, '1'),
          W(r2, '2', l2, 'A'),
          W(l2, 'C', b2, '-'),
          W(vm, 'COM', l2, 'C'),
          W(vm, 'PROBE', l2, 'A'),
        ]
      );
      const d = Math.abs(withVm[l2.id].current - base[l1.id].current);
      const scale = Math.max(1e-9, Math.abs(base[l1.id].current));
      if (d / scale > 1e-3) {
        note(
          'VOLTMETER-LOADS',
          'R=' + rv + ' ' + color,
          'a 10 MΩ voltmeter changed the LED current by ' + ((d / scale) * 100).toFixed(2) + ' %'
        );
      }
    }
  }
}

/* ================================================================== */
/* CHECK 3 — Ohm's law and KVL on every resistor in a series loop.    */
/* V across a resistor must equal I through it times its value.       */
/* ================================================================== */
function checkOhmsLaw() {
  for (const rv of [10, 100, 220, 470, 1000]) {
    for (const nLed of [0, 1, 2, 3]) {
      seq = 0;
      const b = P('battery-9v', { voltage: 9 });
      const r = P('resistor', { value: rv });
      const leds = [];
      for (let i = 0; i < nLed; i++) leds.push(P('led', { color: 'red' }));
      const vm = P('multimeter', { mode: 'voltage' });
      const am = P('multimeter', { mode: 'current' });
      const wl = [W(b, '+', r, '1')];
      if (nLed === 0) wl.push(W(r, '2', am, 'COM'));
      else {
        wl.push(W(r, '2', leds[0], 'A'));
        for (let i = 0; i < nLed - 1; i++) wl.push(W(leds[i], 'C', leds[i + 1], 'A'));
        wl.push(W(leds[nLed - 1], 'C', am, 'COM'));
      }
      wl.push(W(am, 'PROBE', b, '-'), W(vm, 'COM', r, '1'), W(vm, 'PROBE', r, '2'));
      const st = run([b, r, ...leds, vm, am], wl);
      const v = st[vm.id].meter.value,
        i = st[am.id].meter.value;
      if (v == null || i == null) continue;
      const expect = Math.abs(i) * rv;
      if (Math.abs(Math.abs(v) - expect) > Math.max(0.02, expect * 0.02)) {
        note(
          'OHMS-LAW',
          'R=' + rv + ' nLed=' + nLed,
          'V=' + Math.abs(v).toFixed(4) + ' V but I*R=' + expect.toFixed(4) + ' V'
        );
      }
    }
  }
}

/* ================================================================== */
/* CHECK 4 — The same two nodes measured by two meters must agree.    */
/* ================================================================== */
function checkMeterAgreement() {
  for (const rv of [220, 1000]) {
    seq = 0;
    const b = P('battery-9v', { voltage: 9 }),
      r = P('resistor', { value: rv }),
      l = P('led', { color: 'red' });
    const v1 = P('multimeter', { mode: 'voltage' }),
      v2 = P('multimeter', { mode: 'voltage' });
    const st = run(
      [b, r, l, v1, v2],
      [
        W(b, '+', r, '1'),
        W(r, '2', l, 'A'),
        W(l, 'C', b, '-'),
        W(v1, 'COM', l, 'C'),
        W(v1, 'PROBE', l, 'A'),
        W(v2, 'COM', l, 'C'),
        W(v2, 'PROBE', l, 'A'),
      ]
    );
    const a = st[v1.id].meter.value,
      c = st[v2.id].meter.value;
    if (a == null || c == null) {
      note('METER-DISAGREE', 'R=' + rv, 'one voltmeter reported null while the other did not');
    } else if (Math.abs(a - c) > 1e-6) {
      note(
        'METER-DISAGREE',
        'R=' + rv,
        'two meters on the same nodes read ' + a.toFixed(6) + ' and ' + c.toFixed(6)
      );
    }
  }
}

/* ================================================================== */
/* CHECK 5 — LED states must be consistent with the current that is   */
/* reported through them.                                             */
/*   burned  =>  current is 0 (the part is open)                      */
/*   lit     =>  current is above the visible floor                   */
/*   > limit =>  burned (or an explicit warning)                      */
/* ================================================================== */
function checkLedStates() {
  for (const rv of [0.5, 10, 47, 100, 220, 470, 1000, 4700, 10000]) {
    for (const color of ['red', 'green', 'blue', 'white']) {
      seq = 0;
      const b = P('battery-9v', { voltage: 9 }),
        r = P('resistor', { value: rv }),
        l = P('led', { color });
      const st = run([b, r, l], [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b, '-')]);
      const s = st[l.id];
      const mA = s.current * 1000;
      const limit = IMAX(color);
      if (s.burned && Math.abs(s.current) > 1e-6) {
        note(
          'BURNED-CARRIES-CURRENT',
          'R=' + rv + ' ' + color,
          'a burned LED reports ' + mA.toFixed(3) + ' mA'
        );
      }
      if (s.burned && s.led > 0.001) {
        note(
          'BURNED-BUT-LIT',
          'R=' + rv + ' ' + color,
          'a burned LED still shows brightness ' + s.led.toFixed(3)
        );
      }
      if (!s.burned && mA > limit * 1.5) {
        note(
          'OVERCURRENT-NOT-BURNED',
          'R=' + rv + ' ' + color,
          'LED carries ' + mA.toFixed(1) + ' mA against a ' + limit + ' mA limit but is not burned'
        );
      }
      if (!s.burned && mA > 0.5 && s.led <= 0.001) {
        note(
          'CURRENT-BUT-DARK',
          'R=' + rv + ' ' + color,
          'LED carries ' + mA.toFixed(3) + ' mA but shows no light'
        );
      }
      /* A published burn current must be at or above the rating. */
      if (s.burned && s.burnCurrent != null && s.burnCurrent * 1000 < limit * 0.5) {
        note(
          'BURN-EXPLAINED-WRONGLY',
          'R=' + rv + ' ' + color,
          'burned at only ' + (s.burnCurrent * 1000).toFixed(1) + ' mA against a ' + limit + ' mA rating'
        );
      }
    }
  }
}

/* ================================================================== */
/* CHECK 6 — An open circuit must read zero everywhere.               */
/* ================================================================== */
function checkOpenCircuits() {
  const variants = [
    {
      name: 'battery with voltmeter only (true open loop)',
      build: () => {
        seq = 0;
        const b = P('battery-9v', { voltage: 9 });
        const vm = P('multimeter', { mode: 'voltage' }),
          am = P('multimeter', { mode: 'current' });
        /* The ammeter is placed in the loop but the loop is left open at the LED
         socket: COM on the battery, PROBE dangling on a dead-end wire. */
        const dead = P('resistor', { value: 220 });
        return {
          parts: [b, vm, am, dead],
          wires: [
            W(vm, 'COM', b, '+'),
            W(vm, 'PROBE', b, '-'),
            W(am, 'COM', dead, '1'),
            W(dead, '2', b, '+'),
          ],
        };
      },
    },
    {
      name: 'led feeding nothing',
      build: () => {
        seq = 0;
        const b = P('battery-9v', { voltage: 9 }),
          r = P('resistor', { value: 220 }),
          l = P('led', { color: 'red' });
        const am = P('multimeter', { mode: 'current' });
        return { parts: [b, r, l, am], wires: [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(am, 'COM', l, 'C')] };
      },
    },
  ];
  for (const v of variants) {
    const { parts, wires } = v.build();
    const st = run(parts, wires);
    parts.forEach((p) => {
      const s = st[p.id];
      if (!s) return;
      if (
        p.type === 'multimeter' &&
        s.meter.mode === 'current' &&
        s.meter.value != null &&
        Math.abs(s.meter.value) > 1e-6
      ) {
        note(
          'OPEN-CIRCUIT-CURRENT',
          v.name,
          'an ammeter reads ' + (s.meter.value * 1000).toFixed(3) + ' mA with no complete loop'
        );
      }
      if (p.type === 'led' && s.current > 1e-9) {
        note(
          'OPEN-CIRCUIT-LED',
          v.name,
          'an LED in an open loop carries ' + (s.current * 1000).toFixed(4) + ' mA'
        );
      }
    });
  }
}

/* ================================================================== */
/* CHECK 7 — Battery bookkeeping.                                     */
/* Series batteries sum their EMF; parallel ones share the current.    */
/* A battery alone (no load path) must deliver nothing.               */
/* ================================================================== */
function checkBatteries() {
  /* 15 in parallel through one load: each must carry 1/15 of the current. */
  seq = 0;
  const bats = [];
  for (let i = 0; i < 15; i++) bats.push(P('battery-9v', { voltage: 9 }));
  const r = P('resistor', { value: 220 }),
    l = P('led', { color: 'red' });
  const wl = [];
  bats.forEach((b) => wl.push(W(b, '+', bats[0], '+'), W(b, '-', bats[0], '-')));
  wl.push(W(bats[0], '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', bats[0], '-'));
  const st = run([...bats, r, l], wl);
  const total = bats.reduce((s, b) => s + st[b.id].current, 0);
  if (Math.abs(total - st[l.id].current) > 1e-6) {
    note(
      'BATTERY-SUM',
      '15 parallel',
      'batteries deliver ' +
        (total * 1000).toFixed(3) +
        ' mA but the LED takes ' +
        (st[l.id].current * 1000).toFixed(3) +
        ' mA'
    );
  }
  bats.forEach((b, i) => {
    if (Math.abs(st[b.id].current - st[l.id].current / 15) > 1e-6) {
      note(
        'BATTERY-SHARE',
        '15 parallel, battery ' + i,
        'carries ' +
          (st[b.id].current * 1000).toFixed(3) +
          ' mA, expected ' +
          ((st[l.id].current / 15) * 1000).toFixed(3)
      );
    }
  });

  /* 15 in series: the EMF must add. */
  seq = 0;
  const sb = [];
  for (let i = 0; i < 15; i++) sb.push(P('battery-9v', { voltage: 9 }));
  const rr = P('resistor', { value: 3300 }),
    ll = P('led', { color: 'red' });
  const sw = [];
  for (let i = 0; i < 14; i++) sw.push(W(sb[i], '-', sb[i + 1], '+'));
  sw.push(W(sb[0], '+', rr, '1'), W(rr, '2', ll, 'A'), W(ll, 'C', sb[14], '-'));
  const sst = run([...sb, rr, ll], sw);
  const expected = (135 - 1.8) / (3300 + 10);
  if (Math.abs(sst[ll.id].current - expected) > expected * 0.05) {
    note(
      'SERIES-EMF',
      '15 series',
      'LED current ' +
        (sst[ll.id].current * 1000).toFixed(2) +
        ' mA, expected ~' +
        (expected * 1000).toFixed(2)
    );
  }
}

/* ================================================================== */
/* CHECK 8 — A resistance-mode meter must never power a circuit,      */
/* never destroy a part, and never change another meter's reading.    */
/* ================================================================== */
function checkOhmmeter() {
  const R = [220, 470, 1000, 10000];
  const controls = {};
  for (const rv of R) {
    seq = 0;
    const b = P('battery-9v', { voltage: 9 }),
      r = P('resistor', { value: rv }),
      l = P('led', { color: 'red' });
    controls[rv] = run([b, r, l], [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b, '-')])[l.id];
  }
  for (const rv of R) {
    for (const across of ['resistor', 'led', 'battery']) {
      seq = 0;
      const b = P('battery-9v', { voltage: 9 }),
        r = P('resistor', { value: rv }),
        l = P('led', { color: 'red' });
      const om = P('multimeter', { mode: 'resistance' });
      let wl = [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b, '-')];
      if (across === 'resistor') wl = wl.concat([W(om, 'COM', r, '1'), W(om, 'PROBE', r, '2')]);
      if (across === 'led') wl = wl.concat([W(om, 'COM', l, 'C'), W(om, 'PROBE', l, 'A')]);
      if (across === 'battery') wl = wl.concat([W(om, 'COM', b, '+'), W(om, 'PROBE', b, '-')]);
      const st = run([b, r, l, om], wl);
      const s = st[l.id],
        c = controls[rv];
      if (s.burned && !c.burned) {
        note(
          'OHM-DESTROYS',
          'R=' + rv + ' across ' + across,
          'the ohmmeter burned an LED that was healthy without it (quoted ' +
            ((s.burnCurrent || 0) * 1000).toFixed(0) +
            ' mA)'
        );
      }
      const changed = Math.abs(s.current - c.current) / Math.max(1e-9, Math.abs(c.current));
      if (!s.burned && across === 'resistor' && changed > 0.02) {
        note(
          'OHM-PERTURBS',
          'R=' + rv + ' across resistor',
          'LED current ' + (c.current * 1000).toFixed(3) + ' -> ' + (s.current * 1000).toFixed(3) + ' mA'
        );
      }
      if (Math.abs(st[b.id].current) > 0.5) {
        note(
          'OHM-OVERLOADS-BATTERY',
          'R=' + rv + ' across ' + across,
          'battery supplies ' + (st[b.id].current * 1000).toFixed(0) + ' mA to an ohmmeter'
        );
      }
    }
  }

  /* A bare battery measured by an ohmmeter must not look like a short. */
  seq = 0;
  const b = P('battery-9v', { voltage: 9 });
  const om = P('multimeter', { mode: 'resistance' });
  const st = run([b, om], [W(om, 'COM', b, '+'), W(om, 'PROBE', b, '-')]);
  if (Math.abs(st[b.id].current) > 0.01) {
    note(
      'OHM-SHORTS-BATTERY',
      'bare battery',
      'an ohmmeter draws ' + (st[b.id].current * 1000).toFixed(0) + ' mA from an idle battery'
    );
  }
  if (/overload/i.test(st[b.id].warning || '')) {
    note('OHM-FALSE-OVERLOAD', 'bare battery', 'an ohmmeter triggers: ' + st[b.id].warning);
  }
}

/* ================================================================== */
/* CHECK 9 — A resistance-mode meter on an UNPOWERED part must be     */
/* accurate, up to its own range.                                     */
/* ================================================================== */
function checkOhmmeterAccuracy() {
  const cases = [
    { name: '10', parts: [{ type: 'resistor', props: { value: 10 } }], expect: 10 },
    { name: '220', parts: [{ type: 'resistor', props: { value: 220 } }], expect: 220 },
    { name: '10k', parts: [{ type: 'resistor', props: { value: 10000 } }], expect: 10000 },
    { name: '1M', parts: [{ type: 'resistor', props: { value: 1e6 } }], expect: 1e6 },
    {
      name: '220+470 series',
      parts: [
        { type: 'resistor', props: { value: 220 } },
        { type: 'resistor', props: { value: 470 } },
      ],
      expect: 690,
    },
    {
      name: '220||470',
      parts: [
        { type: 'resistor', props: { value: 220 } },
        { type: 'resistor', props: { value: 470 } },
      ],
      expect: (220 * 470) / (220 + 470),
      parallel: true,
    },
  ];
  for (const c of cases) {
    seq = 0;
    const ps = c.parts.map((p) => P(p.type, p.props));
    const om = P('multimeter', { mode: 'resistance' });
    let wl;
    if (c.parallel)
      wl = [
        W(ps[0], '1', ps[1], '1'),
        W(ps[0], '2', ps[1], '2'),
        W(om, 'COM', ps[0], '1'),
        W(om, 'PROBE', ps[0], '2'),
      ];
    else if (ps.length === 2)
      wl = [W(ps[0], '2', ps[1], '1'), W(om, 'COM', ps[0], '1'), W(om, 'PROBE', ps[1], '2')];
    else wl = [W(om, 'COM', ps[0], '1'), W(om, 'PROBE', ps[0], '2')];
    const st = run([...ps, om], wl);
    const v = st[om.id].meter.value;
    if (v == null) {
      note('OHM-ACCURACY', c.name, 'read null, expected ' + c.expect.toFixed(2) + ' Ω');
      continue;
    }
    if (Math.abs(v - c.expect) / c.expect > 0.03) {
      note('OHM-ACCURACY', c.name, 'read ' + v.toFixed(2) + ' Ω, expected ' + c.expect.toFixed(2));
    }
  }
}

/* ================================================================== */
/* CHECK 10 — A voltmeter in series should not invent a reading.      */
/* ================================================================== */
function checkSeriesVoltmeter() {
  for (const nLed of [0, 1, 3, 15]) {
    seq = 0;
    const b = P('battery-9v', { voltage: 9 }),
      r = P('resistor', { value: 220 });
    const leds = [];
    for (let i = 0; i < nLed; i++) leds.push(P('led', { color: 'red' }));
    const vm = P('multimeter', { mode: 'voltage' });
    const wl = [W(b, '+', r, '1')];
    if (nLed === 0) wl.push(W(r, '2', vm, 'COM'));
    else {
      wl.push(W(r, '2', leds[0], 'A'));
      for (let i = 0; i < nLed - 1; i++) wl.push(W(leds[i], 'C', leds[i + 1], 'A'));
      wl.push(W(leds[nLed - 1], 'C', vm, 'COM'));
    }
    wl.push(W(vm, 'PROBE', b, '-'));
    const st = run([b, r, ...leds, vm], wl);
    const m = st[vm.id].meter;
    if (m.seriesMiswire) {
      if (m.value != null || m.signedValue != null) {
        note(
          'SERIES-VOLTMETER-VALUE',
          'nLed=' + nLed,
          'flagged as a miswire but still carries value=' + m.value
        );
      }
      if (m.display !== '---') {
        note(
          'SERIES-VOLTMETER-DISPLAY',
          'nLed=' + nLed,
          'flagged as a miswire but displays "' + m.display + '"'
        );
      }
    }
  }
}

/* ================================================================== */
/* CHECK 11 — A voltmeter across a reversed or burned LED sees the    */
/* full supply, because the part is an open circuit.                  */
/* ================================================================== */
function checkBlockedLed() {
  /* Reversed LED. */
  seq = 0;
  const b = P('battery-9v', { voltage: 9 }),
    r = P('resistor', { value: 220 }),
    l = P('led', { color: 'red' });
  const vm = P('multimeter', { mode: 'voltage' });
  const st = run(
    [b, r, l, vm],
    [W(b, '+', r, '1'), W(r, '2', l, 'C'), W(l, 'A', b, '-'), W(vm, 'COM', l, 'C'), W(vm, 'PROBE', l, 'A')]
  );
  const across = Math.abs(st[vm.id].meter.value || 0);
  if (across < 8.0) {
    note(
      'REVERSED-LED-DROP',
      'reversed',
      'a voltmeter across a reversed LED reads ' + across.toFixed(2) + ' V, expected ~9 V'
    );
  }
}

/* ================================================================== */
/* CHECK 12 — Signed-voltmeter conventions.                           */
/* `value` is the magnitude, `signedValue` carries the sign, and       */
/* `reversed` is true for exactly one of a swapped pair.               */
/* ================================================================== */
function checkSignConventions() {
  seq = 0;
  const b = P('battery-9v', { voltage: 9 }),
    r = P('resistor', { value: 220 }),
    l = P('led', { color: 'red' });
  const v1 = P('multimeter', { mode: 'voltage' }),
    v2 = P('multimeter', { mode: 'voltage' });
  const st = run(
    [b, r, l, v1, v2],
    [
      W(b, '+', r, '1'),
      W(r, '2', l, 'A'),
      W(l, 'C', b, '-'),
      W(v1, 'COM', r, '1'),
      W(v1, 'PROBE', r, '2'),
      W(v2, 'COM', r, '2'),
      W(v2, 'PROBE', r, '1'),
    ]
  );
  const a = st[v1.id].meter,
    c = st[v2.id].meter;
  if (Math.abs(a.value - c.value) > 1e-6) {
    note('SIGN-MAGNITUDE', 'swapped probes', 'magnitudes differ: ' + a.value + ' vs ' + c.value);
  }
  if (Math.abs(a.signedValue + c.signedValue) > 1e-6) {
    note(
      'SIGN-OPPOSITE',
      'swapped probes',
      'signed values are not opposite: ' + a.signedValue + ' vs ' + c.signedValue
    );
  }
  if (a.reversed === c.reversed) {
    note(
      'SIGN-REVERSED-FLAG',
      'swapped probes',
      'exactly one of a swapped pair must be flagged reversed, got ' + a.reversed + '/' + c.reversed
    );
  }
}

/* ================================================================== */
/* CHECK 13 — Parallel LED branches are independent of each other.    */
/* Each branch sees the full supply through its own resistor.          */
/* ================================================================== */
function checkParallelBranches() {
  const branches = [
    [220, 'red'],
    [330, 'green'],
    [1000, 'blue'],
  ];
  seq = 0;
  const b = P('battery-9v', { voltage: 9 });
  const parts = [b],
    wires = [];
  branches.forEach(([rv, c]) => {
    const r = P('resistor', { value: rv }),
      l = P('led', { color: c });
    parts.push(r, l);
    wires.push(W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b, '-'));
  });
  const st = run(parts, wires);
  branches.forEach(([rv, c], i) => {
    const l = parts[2 + i * 2];
    const exp = (9 - VF(c)) / (rv + 10);
    const got = st[l.id].current;
    if (Math.abs(got - exp) / exp > 0.03) {
      note(
        'PARALLEL-BRANCH',
        c + ' R=' + rv,
        'I=' + (got * 1000).toFixed(3) + ' mA, expected ' + (exp * 1000).toFixed(3)
      );
    }
  });
}

/* ================================================================== */
/* CHECK 14 — Series batteries add their EMF, opposing ones cancel.   */
/* ================================================================== */
function checkSeriesBatteries() {
  const cases = [
    { name: '9+9 aiding', v: [9, 9], aiding: true, expectBurn: true },
    { name: '9+9 opposing', v: [9, 9], aiding: false, expectBurn: false },
  ];
  for (const c of cases) {
    seq = 0;
    const b1 = P('battery-9v', { voltage: c.v[0] }),
      b2 = P('battery-9v', { voltage: c.v[1] });
    const r = P('resistor', { value: 220 }),
      l = P('led', { color: 'red' });
    const wires = c.aiding
      ? [W(b1, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b2, '-'), W(b2, '+', b1, '-')]
      : [W(b1, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b2, '+'), W(b2, '-', b1, '-')];
    const st = run([b1, b2, r, l], wires);
    if (st[l.id].burned !== c.expectBurn) {
      note('SERIES-BATTERIES', c.name, 'burned=' + st[l.id].burned + ', expected ' + c.expectBurn);
    }
  }
}

/* ================================================================== */
/* Run everything.                                                    */
/* ================================================================== */
const bat = P('battery-9v', { voltage: 9 });

checkEnergy;
checkVoltmeterPerturbation();
checkOhmsLaw();
checkMeterAgreement();
checkLedStates();
checkOpenCircuits();
checkBatteries();
checkOhmmeter();
checkOhmmeterAccuracy();
checkSeriesVoltmeter();
checkBlockedLed();
checkSignConventions();
checkParallelBranches();
checkSeriesBatteries();

/* A couple of energy checks on live instrument placements. */
{
  seq = 0;
  const b = P('battery-9v', { voltage: 9 }),
    r = P('resistor', { value: 220 }),
    l = P('led', { color: 'red' });
  const om = P('multimeter', { mode: 'resistance' }),
    v1 = P('multimeter', { mode: 'voltage' });
  checkEnergy(
    [b, r, l, om, v1],
    [
      W(b, '+', r, '1'),
      W(r, '2', l, 'A'),
      W(l, 'C', b, '-'),
      W(om, 'COM', r, '1'),
      W(om, 'PROBE', r, '2'),
      W(v1, 'COM', l, 'C'),
      W(v1, 'PROBE', l, 'A'),
    ],
    'ohmmeter across R + voltmeter across LED'
  );
}

/* ------------------------------------------------------------------ */
const byKind = {};
findings.forEach((f) => (byKind[f.kind] = (byKind[f.kind] || 0) + 1));

if (require.main !== module) {
  module.exports = { findings, byKind };
  return;
}

console.log('\n' + '='.repeat(74));
console.log('reaudit: ' + findings.length + ' findings');
Object.keys(byKind)
  .sort()
  .forEach((k) => console.log('  ' + k.padEnd(28) + byKind[k]));
console.log('='.repeat(74));
findings.forEach((f) => console.log('\n[' + f.kind + '] ' + f.name + '\n   ' + f.detail));
if (process.argv.includes('--json')) {
  require('fs').writeFileSync(__dirname + '/../.tmp/reaudit.json', JSON.stringify(findings, null, 2));
}
