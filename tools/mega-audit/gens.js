/* Circuit generators for the deep audit.
 *
 * Each generator returns { name, parts, wires, kind, meta } where `kind` selects
 * which checks apply and `meta` carries the facts a check needs (which part is
 * the source, which meter is in series, and so on). Keeping the intent explicit
 * avoids the classic sweep bug where a checker guesses the topology wrongly and
 * reports a false positive.
 */
'use strict';

const { loadCatalogue } = require(require('path').join(__dirname, '..', 'sweep-common.js'));
const AC = loadCatalogue();

const CELLS = {
  cr2032: 3,
  aaa: 1.5,
  aa: 1.5,
  aa2: 3,
  c: 1.5,
  d: 1.5,
  pp3: 9,
  'li-ion': 3.7,
  custom: 9,
};

let seq = 0;
const uid = (p) => p + ++seq;

/* Parts must not sit on top of one another. The netlist joins pins that occupy
 * the same point (that is how a breadboard works), so generating every part at
 * (0,0) silently shorted whole circuits together -- which looked exactly like a
 * simulator bug and was not one. Lay them out on a wide grid instead. */
function layout() {
  const i = seq;
  return { x: 900 * i, y: 900 * (i % 5) };
}

function part(type, props) {
  const def = AC.catalog[type];
  if (!def) throw new Error('unknown part ' + type);
  const d = def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  const m = Object.assign({}, d, props || {});
  /* Battery cell type and nominal voltage describe one object; keep them in
     step the way the inspector does, otherwise the audit would be measuring a
     "CR2032 at 9 V", which no user can build. */
  if (type === 'battery-9v') {
    const cell = m.cellType || 'custom';
    if (CELLS[cell] != null && m.voltage == null) m.voltage = CELLS[cell];
  }
  return { id: uid('p'), type, ...layout(), rot: 0, props: m };
}

function wire(a, ap, b, bp) {
  return { id: uid('w'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

function battery(props) {
  return part('battery-9v', Object.assign({ cellType: 'pp3', charge: 100 }, props || {}));
}

/** battery -> [chain of two-terminal parts] -> battery. */
function seriesLoop(chain, opts) {
  opts = opts || {};
  const bat = opts.battery || battery();
  const parts = [bat].concat(chain);
  const wires = [];
  let prev = { part: bat, pin: '+' };
  chain.forEach((p, i) => {
    const isLed = p.type === 'led';
    const a = isLed ? 'A' : '1';
    const b = isLed ? 'C' : '2';
    wires.push(wire(prev.part, prev.pin, p, a));
    const last = i === chain.length - 1;
    prev = { part: p, pin: last && opts.openLoop ? b : b };
    if (last && opts.openLoop) {
      /* Leave the loop open: no wire back to the battery. */
      return;
    }
    if (last) wires.push(wire(p, b, bat, '-'));
  });
  if (!opts.openLoop && !chain.length) wires.push(wire(bat, '+', bat, '-'));
  return { parts, wires, bat };
}

/** battery -> N equal resistors in parallel -> battery. */
function parallelBank(n, value, opts) {
  opts = opts || {};
  const bat = opts.battery || battery();
  const rs = [];
  for (let i = 0; i < n; i += 1) rs.push(part('resistor', { value }));
  const parts = [bat].concat(rs);
  const wires = [];
  rs.forEach((r) => {
    wires.push(wire(bat, '+', r, '1'));
    wires.push(wire(r, '2', bat, '-'));
  });
  return { parts, wires, bat, rs };
}

/** battery -> N branches, each (seriesCount resistors) -> battery. */
function seriesParallel(nBranches, seriesCount, value) {
  const bat = battery();
  const parts = [bat];
  const wires = [];
  for (let b = 0; b < nBranches; b += 1) {
    let prev = { part: bat, pin: '+' };
    for (let i = 0; i < seriesCount; i += 1) {
      const r = part('resistor', { value });
      parts.push(r);
      wires.push(wire(prev.part, prev.pin, r, '1'));
      prev = { part: r, pin: '2' };
    }
    wires.push(wire(prev.part, prev.pin, bat, '-'));
  }
  return { parts, wires, bat };
}

/**
 * A meter placed in one of two PHYSICAL positions, with a chosen dial.
 *   position 'parallel': both leads across the load resistor
 *   position 'series':   the meter sits in the loop between battery and load
 * The dial is the only thing that changes between variants.
 */
function meterCircuit(position, dial, opts) {
  opts = opts || {};
  const bat = opts.battery || battery();
  const load = part('resistor', { value: opts.load == null ? 220 : opts.load });
  const mm = part('multimeter', { mode: dial });
  const parts = [bat, load, mm];
  const wires = [];
  if (position === 'parallel') {
    wires.push(wire(bat, '+', load, '1'));
    wires.push(wire(load, '2', bat, '-'));
    wires.push(wire(mm, 'PROBE', load, '1'));
    wires.push(wire(mm, 'COM', load, '2'));
  } else {
    wires.push(wire(bat, '+', mm, 'PROBE'));
    wires.push(wire(mm, 'COM', load, '1'));
    wires.push(wire(load, '2', bat, '-'));
  }
  return { parts, wires, bat, load, mm };
}

/** Meter in series in a loop that also has an LED, to see if the light agrees. */
function meterSeriesWithLed(dial, value) {
  const bat = battery();
  const r = part('resistor', { value: value == null ? 220 : value });
  const led = part('led', { color: 'red' });
  const mm = part('multimeter', { mode: dial });
  const parts = [bat, mm, r, led];
  const wires = [
    wire(bat, '+', mm, 'PROBE'),
    wire(mm, 'COM', r, '1'),
    wire(r, '2', led, 'A'),
    wire(led, 'C', bat, '-'),
  ];
  return { parts, wires, bat, r, led, mm };
}

/** N batteries in series driving one resistor. */
function batteryStack(n, cell, loadValue) {
  const bats = [];
  for (let i = 0; i < n; i += 1)
    bats.push(battery({ cellType: cell || 'pp3', voltage: cell ? CELLS[cell] : 9 }));
  const load = part('resistor', { value: loadValue == null ? 100 : loadValue });
  const parts = bats.concat([load]);
  const wires = [];
  for (let i = 0; i < n - 1; i += 1) wires.push(wire(bats[i], '+', bats[i + 1], '-'));
  wires.push(wire(bats[n - 1], '+', load, '1'));
  wires.push(wire(load, '2', bats[0], '-'));
  return { parts, wires, bats, load };
}

/** N capacitors in series or in parallel across a battery through a resistor. */
function capacitorBank(n, mode, microFarads) {
  const bat = battery();
  const r = part('resistor', { value: 1000 });
  const caps = [];
  for (let i = 0; i < n; i += 1)
    caps.push(part('capacitor', { value: microFarads == null ? 100 : microFarads }));
  const parts = [bat, r].concat(caps);
  const wires = [wire(bat, '+', r, '1')];
  if (mode === 'parallel') {
    caps.forEach((c) => {
      wires.push(wire(r, '2', c, '1'));
      wires.push(wire(c, '2', bat, '-'));
    });
  } else {
    let prev = { part: r, pin: '2' };
    caps.forEach((c, i) => {
      wires.push(wire(prev.part, prev.pin, c, '1'));
      prev = { part: c, pin: i === caps.length - 1 ? '2' : '2' };
    });
    wires.push(wire(prev.part, prev.pin, bat, '-'));
  }
  return { parts, wires, bat, r, caps };
}

/** N meters all measuring the same node pair (parallel) or chained in series. */
function meterFarm(n, dial, position) {
  const bat = battery();
  const load = part('resistor', { value: 470 });
  const meters = [];
  for (let i = 0; i < n; i += 1) meters.push(part('multimeter', { mode: dial }));
  const parts = [bat, load].concat(meters);
  const wires = [];
  if (position === 'parallel') {
    /* Every meter across the same load: they must all agree. */
    wires.push(wire(bat, '+', load, '1'), wire(load, '2', bat, '-'));
    meters.forEach((m) => {
      wires.push(wire(m, 'PROBE', load, '1'), wire(m, 'COM', load, '2'));
    });
  } else {
    /* A true daisy chain: battery -> m1 -> m2 -> ... -> load -> battery.
       Each ammeter must read the same branch current. */
    let prev = { part: bat, pin: '+' };
    meters.forEach((m) => {
      wires.push(wire(prev.part, prev.pin, m, 'PROBE'));
      prev = { part: m, pin: 'COM' };
    });
    wires.push(wire(prev.part, prev.pin, load, '1'));
    wires.push(wire(load, '2', bat, '-'));
  }
  return { parts, wires, bat, load, meters };
}

/** A pure resistor network with no supply, measured by one ohmmeter.
 * This is the only situation where an ohmmeter produces a real number, so it is
 * the only situation that can test its arithmetic. */
function ohmmeterNetwork(n, mode, value) {
  const rs = [];
  for (let i = 0; i < n; i += 1) rs.push(part('resistor', { value: value * (i + 1) }));
  const mm = part('multimeter', { mode: 'resistance' });
  const parts = rs.concat([mm]);
  const wires = [];
  if (mode === 'parallel') {
    rs.forEach((r) => {
      wires.push(wire(rs[0], '1', r, '1'), wire(rs[0], '2', r, '2'));
    });
  } else {
    for (let i = 0; i < n - 1; i += 1) wires.push(wire(rs[i], '2', rs[i + 1], '1'));
  }
  wires.push(wire(mm, 'PROBE', rs[0], '1'), wire(mm, 'COM', rs[n - 1], '2'));
  return { parts, wires, rs, mm };
}

/** A battery, an LED and a resistor, but with no return path (open circuit). */
function openLedLoop() {
  const bat = battery();
  const r = part('resistor', { value: 220 });
  const led = part('led', { color: 'red' });
  const parts = [bat, r, led];
  const wires = [wire(bat, '+', r, '1'), wire(r, '2', led, 'A')];
  return { parts, wires, bat, r, led };
}

/** Two batteries of differing chemistry in parallel -- a real mismatch test. */
function parallelBatteries(types) {
  const bats = types.map((t) => battery({ cellType: t, voltage: CELLS[t] }));
  const load = part('resistor', { value: 100 });
  const parts = bats.concat([load]);
  const wires = [];
  bats.forEach((b) => {
    wires.push(wire(b, '+', load, '1'));
    wires.push(wire(b, '-', load, '2'));
  });
  return { parts, wires, bats, load };
}

/** N Arduino boards, each running the same tiny sketch. */
function arduinoFarm(n, sketch) {
  const parts = [];
  const wires = [];
  const boards = [];
  const meters = [];
  for (let i = 0; i < n; i += 1) {
    const b = part('arduino-uno', {});
    parts.push(b);
    boards.push(b);
    /* Every board gets its own instrument across 5 V/GND. Independent rails mean
       one board's sketch must not disturb another's reading. */
    const m = part('multimeter', { mode: 'voltage' });
    parts.push(m);
    meters.push(m);
    wires.push(wire(m, 'PROBE', b, '5V'), wire(m, 'COM', b, 'GND'));
  }
  return {
    parts,
    wires,
    boards,
    meters,
    code: sketch || 'void setup(){ pinMode(8, OUTPUT); }\nvoid loop(){ digitalWrite(8, HIGH); }',
  };
}

/** Deterministic pseudo-random numbers, so a finding can always be reproduced. */
function lcg(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

const RESISTOR_VALUES = [10, 47, 100, 220, 330, 470, 1000, 2200, 4700, 10000, 100000, 1000000];
const LED_COLORS = ['red', 'green', 'blue', 'yellow', 'white', 'orange'];

/**
 * A random but electrically sane circuit: a battery stack feeding one to four
 * parallel branches of resistors, LEDs and capacitors, sometimes with an ammeter
 * spliced into a branch or a voltmeter clipped across a part. Every branch is a
 * chain between the two rails, so nothing is shorted by accident and the oracle's
 * answer is meaningful.
 */
function randomCircuit(seed, opts) {
  const withCaps = !!(opts && opts.caps);
  const rnd = lcg(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const cell = pick(['pp3', 'aa', 'aaa', 'li-ion', 'cr2032', 'aa2']);
  const nBat = 1 + Math.floor(rnd() * 3);
  const bats = [];
  for (let i = 0; i < nBat; i += 1) {
    bats.push(battery({ cellType: cell, voltage: CELLS[cell], charge: 60 + Math.floor(rnd() * 41) }));
  }
  const parts = bats.slice();
  const wires = [];
  for (let i = 0; i < nBat - 1; i += 1) wires.push(wire(bats[i], '+', bats[i + 1], '-'));
  const top = { part: bats[nBat - 1], pin: '+' };
  const bottom = { part: bats[0], pin: '-' };

  const branches = 1 + Math.floor(rnd() * 4);
  const elements = [];
  for (let b = 0; b < branches; b += 1) {
    let prev = top;
    /* Sometimes the branch begins with an ammeter in series. */
    if (rnd() < 0.25) {
      const mm = part('multimeter', { mode: 'current' });
      parts.push(mm);
      wires.push(wire(prev.part, prev.pin, mm, 'PROBE'));
      prev = { part: mm, pin: 'COM' };
    }
    const depth = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < depth; i += 1) {
      const roll = rnd();
      let p;
      if (roll < 0.28) p = part('led', { color: pick(LED_COLORS) });
      else if (withCaps && roll < 0.38) p = part('capacitor', { value: pick([10, 100, 470, 1000]) });
      else p = part('resistor', { value: pick(RESISTOR_VALUES) });
      parts.push(p);
      const a = p.type === 'led' ? 'A' : '1';
      const bb = p.type === 'led' ? 'C' : '2';
      wires.push(wire(prev.part, prev.pin, p, a));
      prev = { part: p, pin: bb };
      elements.push(p);
    }
    wires.push(wire(prev.part, prev.pin, bottom.part, bottom.pin));
  }

  /* Clip a voltmeter across one random element. */
  if (rnd() < 0.5 && elements.length) {
    const target = elements[Math.floor(rnd() * elements.length)];
    const mmV = part('multimeter', { mode: 'voltage' });
    parts.push(mmV);
    const a = target.type === 'led' ? 'A' : '1';
    const bb = target.type === 'led' ? 'C' : '2';
    wires.push(wire(mmV, 'PROBE', target, a), wire(mmV, 'COM', target, bb));
  }

  return { parts, wires, bats };
}

module.exports = {
  AC,
  CELLS,
  part,
  wire,
  battery,
  seriesLoop,
  parallelBank,
  seriesParallel,
  meterCircuit,
  meterSeriesWithLed,
  batteryStack,
  capacitorBank,
  meterFarm,
  openLedLoop,
  ohmmeterNetwork,
  parallelBatteries,
  arduinoFarm,
  randomCircuit,
  lcg,
};
