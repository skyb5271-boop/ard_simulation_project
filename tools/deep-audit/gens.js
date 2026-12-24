/* Generators for parts the older audits never looked at: the HC-SR04 distance
 * sensor and the piezo buzzer, plus boards running a sketch with loads on them.
 *
 * Each generator returns { name, kind, parts, wires, code, meta }. `meta` states
 * what the circuit is *for*, so a check never has to guess the topology: the
 * sweep bug where a checker mis-identifies the source produces findings that
 * look like simulator bugs and are not.
 */
'use strict';

const path = require('path');
const { loadCatalogue } = require(path.join(__dirname, '..', 'sweep-common.js'));
const AC = loadCatalogue();

let seq = 0;
const uid = (p) => p + ++seq;
/* Parts that share a point are joined into one net (that is how a breadboard
 * works), so every part needs its own place or the circuits short themselves. */
const layout = () => ({ x: 760 * seq, y: 620 * (seq % 6) });

function part(type, props) {
  const def = AC.catalog[type];
  if (!def) throw new Error('unknown part ' + type);
  const d = def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: uid('p'), type, ...layout(), rot: 0, props: Object.assign({}, d, props || {}) };
}
function wire(a, ap, b, bp) {
  return { id: uid('w'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

/* ---------------- buzzers ---------------- */

/* A sketch names pins by number (`pinMode(8, OUTPUT)`); `D8` is not a C++
   identifier, and a sketch that fails to compile must never be read as a
   simulator fault. */
const pinNumber = (pin) => (typeof pin === 'number' ? pin : Number(String(pin).replace(/^[DA]/, '')));

const TONE_CODE = (pins) => {
  const nums = [].concat(pins).map(pinNumber);
  if (nums.length === 1) {
    return (
      'void setup(){ pinMode(' +
      nums[0] +
      ', OUTPUT); }\nvoid loop(){ tone(' +
      nums[0] +
      ', 440); delay(400); }'
    );
  }
  return (
    'void setup(){ ' +
    nums.map((n) => 'pinMode(' + n + ', OUTPUT);').join(' ') +
    ' }\nvoid loop(){ ' +
    nums.map((n) => 'tone(' + n + ', 440);').join(' ') +
    ' delay(400); }'
  );
};

/**
 * opts.series      'none' | 'meter' | 'resistor'
 * opts.meterAcross put a voltmeter on the driving pin instead
 * opts.feeding     'pin' | 'battery'
 * opts.mode        'normal' | 'shorted' | 'floating'
 */
function buzzerCircuit(n, opts) {
  opts = opts || {};
  const boards = [];
  if (opts.feeding !== 'battery') boards.push(part('arduino-uno'));
  const board = boards[0] || null;
  const sensorPin = 'D8';
  const series = opts.series || 'none';
  const buzzers = [];
  const usedPins = new Set();
  const parts = boards.slice();
  const wires = [];
  const meta = { buzzers: [], seriesMeter: null, voltmeter: null, pin: null, expect: 'none' };
  if (opts.mode === 'shorted' || opts.mode === 'floating') meta.expect = 'silent';
  else if (opts.feeding === 'battery') meta.expect = 'none';
  else if (series === 'none' || series === 'meter') meta.expect = 'sound';

  for (let i = 0; i < n; i += 1) {
    const b = part('buzzer');
    buzzers.push(b);
    parts.push(b);
    meta.buzzers.push(b.id);
    /* Spread the buzzers over several pins once there are many, so the circuit
       also covers "one tone() per pin" rather than only the parallel case. */
    const pin = opts.pins === 'many' ? 'D' + (2 + (i % 11)) : sensorPin;
    usedPins.add(pin);
    if (opts.mode === 'shorted') {
      wires.push(wire(b, '1', b, '2'));
      continue;
    }
    if (opts.mode === 'floating') {
      wires.push(wire(board, pin, b, '1'));
      continue;
    }
    if (series === 'meter') {
      const am = part('multimeter', { mode: 'current' });
      parts.push(am);
      meta.seriesMeter = am.id;
      wires.push(wire(board, pin, am, 'PROBE'), wire(am, 'COM', b, '1'), wire(b, '2', board, 'GND'));
    } else if (series === 'resistor') {
      const r = part('resistor', { value: opts.resistor });
      parts.push(r);
      wires.push(wire(board, pin, r, '1'), wire(r, '2', b, '1'), wire(b, '2', board, 'GND'));
    } else if (opts.feeding === 'battery') {
      const bat = part('battery-9v');
      parts.push(bat);
      wires.push(wire(bat, '+', b, '1'), wire(b, '2', bat, '-'));
    } else {
      wires.push(wire(board, pin, b, '1'), wire(b, '2', board, 'GND'));
    }
    if (opts.meterAcross && i === 0) {
      const vm = part('multimeter', { mode: 'voltage' });
      parts.push(vm);
      meta.voltmeter = vm.id;
      wires.push(wire(vm, 'PROBE', board, pin), wire(vm, 'COM', board, 'GND'));
    }
    if (i === 0) meta.pin = pin;
  }
  return {
    name:
      'buzzer x' +
      n +
      ' ' +
      (opts.feeding === 'battery' ? 'on a battery' : series + (opts.mode ? '/' + opts.mode : '')),
    kind: 'buzzer',
    parts,
    wires,
    code: board ? TONE_CODE([...usedPins]) : '',
    meta,
  };
}

/* ---------------- distance sensors ---------------- */

/* Pin pairs available on one Uno for eight sensors: D2..D9 for TRIG and D10..D13
 * plus A0..A3 for ECHO. Analog pins work as digital I/O on a real board. */
const TRIG_PINS = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
const ECHO_PINS = ['D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3'];

/**
 * opts.perBoard    sensors per board (max 8)
 * opts.boards      number of boards
 * opts.distance    cm
 * opts.echo        'direct' | 'shorted' | 'meter' | 'resistor'
 * opts.powered     false leaves VCC/GND off
 */
function sensorCircuit(opts) {
  opts = opts || {};
  const perBoard = opts.perBoard || 1;
  const nBoards = opts.boards || 1;
  const parts = [];
  const wires = [];
  const sensors = [];
  const meta = {
    sensors: [],
    distance: opts.distance == null ? 40 : opts.distance,
    echo: opts.echo || 'direct',
    powered: opts.powered !== false,
  };

  for (let b = 0; b < nBoards; b += 1) {
    const board = part('arduino-uno');
    parts.push(board);
    for (let i = 0; i < perBoard; i += 1) {
      const trig = TRIG_PINS[i % TRIG_PINS.length];
      const echo = ECHO_PINS[i % ECHO_PINS.length];
      const s = part('ultrasonic', { distance: meta.distance });
      sensors.push({ id: s.id, trig, echo, board: board.id });
      parts.push(s);
      if (opts.powered !== false) {
        wires.push(wire(board, '5V', s, 'VCC'), wire(board, 'GND', s, 'GND'));
      }
      wires.push(wire(board, trig, s, 'TRIG'));
      if (meta.echo === 'shorted') {
        wires.push(wire(board, echo, s, 'ECHO'), wire(s, 'ECHO', board, 'GND'));
      } else if (meta.echo === 'meter') {
        const am = part('multimeter', { mode: 'current' });
        parts.push(am);
        wires.push(wire(s, 'ECHO', am, 'PROBE'), wire(am, 'COM', board, echo));
      } else if (meta.echo === 'resistor') {
        const r = part('resistor', { value: 1000 });
        parts.push(r);
        wires.push(wire(s, 'ECHO', r, '1'), wire(r, '2', board, echo));
      } else {
        wires.push(wire(board, echo, s, 'ECHO'));
      }
    }
  }
  meta.sensors = sensors;
  return {
    name:
      'ultrasonic x' +
      perBoard * nBoards +
      ' (' +
      meta.echo +
      (opts.powered === false ? ', unpowered' : '') +
      ')',
    kind: 'ultrasonic',
    parts,
    wires,
    code: '',
    meta,
  };
}

/* A board running a sketch with a real load on it, so multiple boards can be
 * compared against each other. */
function boardWithLoad(n, load) {
  const parts = [];
  const wires = [];
  const leds = [];
  for (let i = 0; i < n; i += 1) {
    const board = part('arduino-uno');
    parts.push(board);
    if (load === 'led') {
      const r = part('resistor', { value: 220 });
      const led = part('led', { color: 'red' });
      parts.push(r, led);
      leds.push(led.id);
      wires.push(wire(board, 'D13', r, '1'), wire(r, '2', led, 'A'), wire(led, 'C', board, 'GND'));
    } else if (load === 'meter') {
      const vm = part('multimeter', { mode: 'voltage' });
      parts.push(vm);
      wires.push(wire(vm, 'PROBE', board, '5V'), wire(vm, 'COM', board, 'GND'));
    }
  }
  return {
    name: n + ' board(s) with a ' + load,
    kind: 'boards',
    parts,
    wires,
    code: 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); }',
    meta: { leds, load, n },
  };
}

module.exports = {
  AC,
  part,
  wire,
  buzzerCircuit,
  sensorCircuit,
  boardWithLoad,
  mixedCircuit,
  TRIG_PINS,
  ECHO_PINS,
};

/* ---------------- mixed circuits ---------------- */
/* A deterministic pseudo-random generator so a finding can be reproduced from
 * its seed. */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * A battery, a chain of two to five parts drawn from resistors, LEDs,
 * capacitors and buzzers, and one or two meters placed in series or across a
 * random part. These circuits mix every requested element, including the ones
 * without an electrical model, so the check is about consistency (no crash, no
 * impossible reading) rather than about a number the oracle could predict.
 */
function mixedCircuit(seed) {
  const rnd = lcg(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const bat = part('battery-9v', { cellType: 'pp3', charge: 100 });
  const parts = [bat];
  const wires = [];
  const chain = [];
  const n = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i += 1) {
    const kind = pick(['resistor', 'resistor', 'led', 'capacitor', 'buzzer']);
    if (kind === 'resistor') chain.push(part('resistor', { value: pick([10, 100, 220, 1000, 10000]) }));
    else if (kind === 'led') chain.push(part('led', { color: pick(['red', 'green', 'blue']) }));
    else if (kind === 'capacitor') chain.push(part('capacitor', { value: pick([10, 100, 470]) }));
    else chain.push(part('buzzer'));
  }
  const pinsOf = (p) => (p.type === 'led' ? ['A', 'C'] : p.type === 'battery-9v' ? ['+', '-'] : ['1', '2']);
  parts.push(...chain);
  let prev = { part: bat, pin: '+' };
  chain.forEach((p) => {
    const [a, b] = pinsOf(p);
    wires.push(wire(prev.part, prev.pin, p, a));
    prev = { part: p, pin: b };
  });
  wires.push(wire(prev.part, prev.pin, bat, '-'));

  /* Meters: one in series somewhere in the chain, one across a random part. */
  const spots = [bat].concat(chain);
  const seriesAt = Math.floor(rnd() * chain.length);
  {
    const am = part('multimeter', { mode: pick(['current', 'voltage', 'resistance']) });
    parts.push(am);
    const target = chain[seriesAt];
    const [a, b] = pinsOf(target);
    /* Rewire "prev -> target.a" through the meter. */
    const feed = wires[seriesAt];
    wires[seriesAt] = wire(feed.a.part, feed.a.pin, am, 'PROBE');
    wires.push(wire(am, 'COM', target, a));
    void b;
  }
  {
    const vm = part('multimeter', { mode: pick(['voltage', 'current', 'resistance']) });
    parts.push(vm);
    const t = pick(spots);
    const [a, b] = pinsOf(t);
    wires.push(wire(vm, 'PROBE', t, a), wire(vm, 'COM', t, b));
  }
  return { name: 'mixed-' + seed, kind: 'mixed', parts, wires, code: '', meta: { seed } };
}
