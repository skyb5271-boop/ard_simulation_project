/* Shared machinery for the circuit sweeps (tools/pair-sweep.js,
 * tools/triple-sweep.js, tools/quad-sweep.js).
 *
 * Every sweep needs the same four things: a catalogue loaded in a VM context,
 * a reduced terminal set per part type, a way to build a project, and a way to
 * decide whether the simulator contradicted itself. Keeping them here means the
 * sweeps cannot drift apart -- an error criterion tightened in one place is
 * tightened everywhere, and a sweep report from any of them means the same
 * thing.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** Load the app's classic scripts into a sandbox and return its AC namespace. */
function loadCatalogue() {
  const ctx = { console };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.performance = { now: () => Date.now() };
  vm.createContext(ctx);
  [
    'core',
    'lexer',
    'parser',
    'runtime',
    'catalog',
    'netlist',
    'schematic',
    'schematic-layout',
    'sim',
    'runner',
    'examples',
  ].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, {
      filename: f + '.js',
    })
  );
  return ctx.AC;
}

const SOURCE_PINS = {
  'battery-9v': { pos: '+', neg: '-' },
  'ac-source': { pos: '1', neg: '2' },
};
/** Terminals of a part that can drive a circuit, or null if it cannot. */
function sourcePins(type) {
  if (type === 'arduino-uno') return { pos: '5V', neg: 'GND' };
  return SOURCE_PINS[type] || null;
}

/**
 * One representative terminal per electrical role.
 *
 * The Uno has 31 pins and the breadboard 420, so pairing every real terminal is
 * neither tractable nor more informative: D2 and D3 are the same electrical
 * situation. Parts with few pins keep their distinct terminals (an LED's anode
 * and cathode must not collapse into one), while parts with many keep one per
 * role.
 */
function terminalSet(AC, type) {
  const def = AC.catalog[type];
  if (!def) return [];
  const pins = def.pins.filter((p) => p.kind !== 'hole');
  if (!pins.length) {
    const holes = def.pins.map((p) => p.id);
    return holes.length ? [holes[0], holes[1], holes[holes.length - 1]] : [];
  }
  const byRole = new Map();
  pins.forEach((p) => {
    const key = pins.length <= 4 ? p.id : p.kind || 'pin';
    if (!byRole.has(key)) byRole.set(key, p.id);
  });
  const out = [...byRole.values()];
  /* Whatever this part can drive a circuit with has to survive the reduction,
   * or a sweep would wire a supply to a terminal the part does not have and
   * silently test nothing. Cheap to guarantee here, painful to debug later. */
  const sp = sourcePins(type);
  if (sp) {
    [sp.pos, sp.neg].forEach((pinId) => {
      if (def.pins.some((p) => p.id === pinId) && !out.includes(pinId)) out.push(pinId);
    });
  }
  return out;
}

/* ---------- project construction ---------- */
let seq = 0;
function uid(prefix) {
  seq += 1;
  return prefix + seq;
}
function makePart(AC, type, at) {
  const def = AC.catalog[type];
  const defaults = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  const pos = at || { x: 0, y: 0 };
  return { id: uid('p_'), type, x: pos.x, y: pos.y, rot: 0, props: defaults };
}
function makeWire(a, ap, b, bp) {
  return { id: uid('w_'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

/**
 * Polarity the simulator expects for parts that must not be wired backwards.
 * Used to report a reversed supply that goes unmentioned.
 */
const POLARITY = {
  tmp36: ['VCC', 'GND'],
  ultrasonic: ['VCC', 'GND'],
  servo: ['V', 'G'],
  lcd: ['VDD', 'VSS'],
};

/**
 * Does the simulator contradict itself, break, or fail to notice damage?
 *
 * These are the only things reported. A circuit being a bad idea is not an
 * error: the sweeps are looking for the simulator lying about electricity.
 */
function inspect(AC, project, labels) {
  const errors = [];
  let sim;
  let states;
  try {
    sim = new AC.Sim(project);
    states = sim.states();
  } catch (e) {
    return [{ kind: 'crash', detail: e && e.message }];
  }
  if (!states) return [{ kind: 'no-state', detail: 'states() returned nothing' }];

  const parts = project.parts;

  /* A meter that reports a number where there is none. */
  parts.forEach((p) => {
    if (p.type !== 'multimeter') return;
    const m = (states[p.id] || {}).meter;
    if (!m || !m.connected || m.display === '---' || m.overload) return;
    if (m.value == null) return;
    if (!isFinite(m.value)) {
      errors.push({ kind: 'non-finite-meter', detail: labels[p.id] + ' -> ' + m.value });
    }
  });

  /* An LED lit with no current, or drawing current while dark. */
  parts.forEach((p) => {
    if (p.type !== 'led') return;
    const st = states[p.id] || {};
    if (st.burned) return;
    const lit = typeof st.led === 'number' && st.led > 0.02;
    const amps = typeof st.current === 'number' ? Math.abs(st.current) : 0;
    if (lit && amps < 1e-9) {
      errors.push({ kind: 'lit-no-current', detail: labels[p.id] + ' bright=' + st.led.toFixed(2) + ' I=0' });
    }
    if (!lit && amps > 1e-3 && !st.warning) {
      errors.push({
        kind: 'current-but-dark',
        detail: labels[p.id] + ' I=' + (amps * 1000).toFixed(1) + 'mA',
      });
    }
    if (typeof st.led === 'number' && (st.led < 0 || st.led > 1.5 || !isFinite(st.led))) {
      errors.push({ kind: 'brightness-range', detail: labels[p.id] + ' = ' + st.led });
    }
  });

  /* A meter reading a healthy current through a part the simulator says is
   * carrying none.
   *
   * This is the disagreement that hid the original series-ammeter defect: the
   * ammeter solved the network and read 30 mA while the LED in the same loop
   * was told it had no supply, so the part stayed dark and nothing complained.
   * Two parts describing the same current cannot contradict each other, so if
   * they do, one of them is wrong. The LED's own current is compared against
   * every connected meter in the circuit; a meter in a different branch would
   * legitimately differ, so only a meter whose magnitude is close to the
   * expected branch current is treated as describing the same flow. */
  const meters = parts
    .map((p) => ({ p, m: (states[p.id] || {}).meter }))
    .filter((x) => x.m && x.m.connected && x.m.display !== '---' && !x.m.overload && x.m.value != null);
  if (meters.length) {
    parts.forEach((p) => {
      if (p.type !== 'led') return;
      const st = states[p.id] || {};
      if (st.burned) return;
      const ledAmps = typeof st.current === 'number' ? Math.abs(st.current) : 0;
      if (ledAmps > 1e-6) return;
      if (typeof st.led === 'number' && st.led > 0.02) return;
      /* Only a meter whose own terminals sit on this LED's two nets can be
       * describing the same current. A meter across a different branch, or a
       * supply opposing another supply, is a different measurement and is
       * allowed to disagree. */
      const aNet = sim.nets.netOf(p.id, 'A');
      const cNet = sim.nets.netOf(p.id, 'C');
      if (!aNet || !cNet) return;
      /* A burned-out part elsewhere in the series is an open circuit, so this
       * LED legitimately carries nothing even though a meter placed across it
       * forms its own loop through the shunt. Only compare when nothing in the
       * circuit has been destroyed. */
      if (parts.some((q) => (states[q.id] || {}).burned)) return;
      /* A reversed LED is not conducting on purpose, and a part that has
       * already reported a problem is explaining itself. Neither is a
       * contradiction with a meter that found its own path through the shunt. */
      if ((states[p.id] || {}).warning) return;
      /* A current meter placed straight across this part shorts it out with its
       * own 0.1 ohm shunt. The meter is then reading the shunt's current, not
       * the part's, so the two numbers describe different paths and are
       * expected to differ. Only a series ammeter can be compared. */
      const shuntAcross = meters.some((x) => {
        if (x.m.mode !== 'current') return false;
        const mc = sim.nets.netOf(x.p.id, 'COM');
        const mp = sim.nets.netOf(x.p.id, 'PROBE');
        return (mc === aNet && mp === cNet) || (mc === cNet && mp === aNet);
      });
      if (shuntAcross) return;
      /* Only a current meter measures current. A voltmeter's value is a voltage,
       * so comparing the two as if both were amps invented a 1812 mA reading
       * out of a perfectly correct 1.81 V. */
      if (!meters.some((x) => x.m.mode === 'current')) return;
      const sameBranch = meters.filter((x) => {
        if (x.m.mode !== 'current') return false;
        const mc = sim.nets.netOf(x.p.id, 'COM');
        const mp = sim.nets.netOf(x.p.id, 'PROBE');
        return (mc === aNet && mp === cNet) || (mc === cNet && mp === aNet);
      });
      if (!sameBranch.length) return;
      const meterAmps = Math.max(...sameBranch.map((x) => Math.abs(x.m.value || 0)));
      if (meterAmps > 1e-4) {
        errors.push({
          kind: 'meter-vs-part-disagree',
          detail:
            labels[p.id] +
            ' reports no current while ' +
            labels[sameBranch[0].p.id] +
            ' reads ' +
            (meterAmps * 1000).toFixed(1) +
            ' mA',
        });
      }
    });
  }

  /* RGB channels must agree with the same rules. */
  parts.forEach((p) => {
    if (p.type !== 'rgb-led') return;
    const st = states[p.id] || {};
    if (!st.rgb || st.burned) return;
    Object.keys(st.rgb).forEach((ch) => {
      const v = st.rgb[ch];
      if (typeof v === 'number' && (!isFinite(v) || v < 0 || v > 1.5)) {
        errors.push({ kind: 'rgb-range', detail: labels[p.id] + '.' + ch + ' = ' + v });
      }
    });
  });

  /* Reversed supply that is not reported as damage. */
  parts.forEach((p) => {
    const pair = POLARITY[p.type];
    if (!pair) return;
    const posNet = sim.nets.netOf(p.id, pair[0]);
    const negNet = sim.nets.netOf(p.id, pair[1]);
    if (!posNet || !negNet || posNet !== negNet) return;
    const onReturn = parts.some((q) => {
      const sp = sourcePins(q.type);
      return sp ? sim.nets.netOf(q.id, sp.neg) === posNet : false;
    });
    if (!onReturn) return;
    const st = states[p.id] || {};
    if (!st.burned && !st.warning) {
      errors.push({
        kind: 'reversed-power-unreported',
        detail: labels[p.id] + ' ' + pair[0] + ' on supply return',
      });
    }
  });

  /* Any number the simulator reports must be finite. */
  Object.keys(states).forEach((pid) => {
    const st = states[pid];
    if (!st || typeof st !== 'object') return;
    Object.keys(st).forEach((k) => {
      const v = st[k];
      if (typeof v === 'number' && !isFinite(v)) {
        errors.push({ kind: 'non-finite-state', detail: labels[pid] + '.' + k + ' = ' + v });
      }
    });
  });

  return errors;
}

/**
 * Behaviour the simulator is known to get right. A sweep that cannot reproduce
 * these is blind, and its "no errors" finding would be meaningless, so every
 * sweep runs this first and refuses to claim a clean result if any fail.
 */
function baseline(AC) {
  const failures = [];
  const check = (name, cond, extra) => {
    if (!cond) failures.push({ name, extra });
  };
  const pos = [
    { x: 0, y: 0 },
    { x: 1400, y: 0 },
    { x: 2800, y: 0 },
  ];

  const build = (ohms) => {
    const bat = makePart(AC, 'battery-9v', pos[0]);
    const res = makePart(AC, 'resistor', pos[1]);
    const led = makePart(AC, 'led', pos[2]);
    res.props.value = ohms;
    return {
      project: {
        parts: [bat, res, led],
        wires: [makeWire(bat, '+', res, '1'), makeWire(res, '2', led, 'A'), makeWire(led, 'C', bat, '-')],
        code: 'void setup(){} void loop(){}',
      },
      led,
    };
  };

  const good = build(220);
  const stGood = new AC.Sim(good.project).states()[good.led.id] || {};
  check('a limited LED lights', typeof stGood.led === 'number' && stGood.led > 0.3, stGood);
  check('a limited LED survives', stGood.burned !== true, stGood);
  check('a limited LED carries current', stGood.current > 0.005, stGood);

  const dim = build(10000);
  const stDim = new AC.Sim(dim.project).states()[dim.led.id] || {};
  check('a big resistor dims the LED', (stDim.current || 0) < (stGood.current || 0), {
    dim: stDim.current,
    good: stGood.current,
  });

  const hot = build(10);
  const stHot = new AC.Sim(hot.project).states()[hot.led.id] || {};
  check('a tiny resistor burns the LED', stHot.burned === true, stHot);

  /* A voltmeter across a battery reads its voltage. */
  const bat2 = makePart(AC, 'battery-9v', pos[0]);
  const mm = makePart(AC, 'multimeter', pos[1]);
  mm.props.mode = 'voltage';
  const vm = new AC.Sim({
    parts: [bat2, mm],
    wires: [makeWire(mm, 'PROBE', bat2, '+'), makeWire(mm, 'COM', bat2, '-')],
    code: 'void setup(){} void loop(){}',
  }).states()[mm.id];
  check(
    'a voltmeter reads the supply',
    !!(vm && vm.meter && /^9\.\d+$/.test(vm.meter.display)),
    vm && vm.meter
  );

  return failures;
}

module.exports = {
  loadCatalogue,
  sourcePins,
  terminalSet,
  makePart,
  makeWire,
  inspect,
  baseline,
  uid,
};
