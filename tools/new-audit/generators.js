/* Generators for the new deep audit.
 *
 * Every builder returns { name, parts, wires, meta } so the checkers can reason
 * about what a circuit *is* without re-deriving it from the netlist.
 */
'use strict';

const path = require('path');
const { P, W } = require('./harness.js');

/* ------------------------------------------------------------------ */
/* Parameter banks. Up to 15 of each, as asked, spread across the range */
/* so a defect that only shows at the extremes is still reached.       */
/* ------------------------------------------------------------------ */

const AC_SOURCES = [
  { voltage: 1, frequency: 50 },
  { voltage: 2.5, frequency: 60 },
  { voltage: 3, frequency: 50 },
  { voltage: 5, frequency: 50 },
  { voltage: 6, frequency: 1000 },
  { voltage: 9, frequency: 50 },
  { voltage: 12, frequency: 50 },
  { voltage: 12, frequency: 1 },
  { voltage: 15, frequency: 60 },
  { voltage: 18, frequency: 400 },
  { voltage: 24, frequency: 50 },
  { voltage: 24, frequency: 1000 },
  { voltage: 0.5, frequency: 1 },
  { voltage: 7.5, frequency: 120 },
  { voltage: 20, frequency: 500 },
];

const RESISTORS = [10, 47, 100, 220, 330, 470, 680, 1000, 2200, 4700, 10000, 47000, 100000, 1, 1000000];

const LEDS = [
  { color: 'red' },
  { color: 'orange' },
  { color: 'yellow' },
  { color: 'lime' },
  { color: 'green' },
  { color: 'cyan' },
  { color: 'blue' },
  { color: 'purple' },
  { color: 'pink' },
  { color: 'white' },
  { color: 'red' },
  { color: 'green' },
  { color: 'blue' },
  { color: 'white' },
  { color: 'yellow' },
];

const CAPS = [1, 4.7, 10, 22, 47, 100, 220, 470, 1000, 2200, 4700, 10000, 22000, 47000, 100000];

const BATTERIES = [
  { voltage: 1.5, cellType: 'aaa' },
  { voltage: 1.5, cellType: 'aa' },
  { voltage: 3, cellType: 'aa2' },
  { voltage: 3, cellType: 'cr2032' },
  { voltage: 1.5, cellType: 'c' },
  { voltage: 1.5, cellType: 'd' },
  { voltage: 9, cellType: 'pp3' },
  { voltage: 3.7, cellType: 'li-ion' },
  { voltage: 5, cellType: 'custom' },
  { voltage: 12, cellType: 'custom' },
  { voltage: 1.5, cellType: 'aa' },
  { voltage: 9, cellType: 'pp3' },
  { voltage: 3, cellType: 'cr2032' },
  { voltage: 4.5, cellType: 'custom' },
  { voltage: 7.2, cellType: 'custom' },
];

const METER_MODES = ['voltage', 'current', 'resistance'];

/* ------------------------------------------------------------------ */
/* Single-load batteries: battery -> resistor -> LED, one meter.       */
/* ------------------------------------------------------------------ */

/** battery + resistor + LED, series, closed. */
function battResLedSeries(batt, res, led) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const l = P('led', led);
  return {
    name: 'batt+res+led series V=' + batt.voltage + ' R=' + res + ' ' + led.color,
    parts: [b, r, l],
    wires: [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', b, '-')],
    meta: { kind: 'battResLedSeries', batt, res, led, closed: true },
  };
}

/** battery + resistor + LED, series, but the loop is OPEN (lead removed). */
function battResLedSeriesOpen(batt, res, led) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const l = P('led', led);
  return {
    name: 'batt+res+led series OPEN V=' + batt.voltage + ' R=' + res,
    parts: [b, r, l],
    wires: [W(b, '+', r, '1'), W(r, '2', l, 'A')],
    meta: { kind: 'battResLedSeriesOpen', batt, res, led, closed: false },
  };
}

/** battery + resistor + LED, PARALLEL (each branch straight across the cell). */
function battResLedParallel(batt, res, led) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const l = P('led', led);
  return {
    name: 'batt+(res)+(led) parallel V=' + batt.voltage + ' R=' + res,
    parts: [b, r, l],
    wires: [W(b, '+', r, '1'), W(b, '+', l, 'A'), W(b, '-', r, '2'), W(b, '-', l, 'C')],
    meta: { kind: 'battResLedParallel', batt, res, led, closed: true },
  };
}

/* ------------------------------------------------------------------ */
/* Batteries in series / parallel.                                     */
/* ------------------------------------------------------------------ */

function batteriesSeries(list) {
  const bs = list.map((c) => P('battery-9v', c));
  const r = P('resistor', { value: 1000 });
  const wires = [];
  for (let i = 0; i + 1 < bs.length; i += 1) wires.push(W(bs[i], '-', bs[i + 1], '+'));
  wires.push(W(bs[bs.length - 1], '-', r, '1'));
  wires.push(W(r, '2', bs[0], '+'));
  return {
    name: 'batteries x' + list.length + ' SERIES',
    parts: bs.concat([r]),
    wires,
    meta: { kind: 'batteriesSeries', cells: list, n: list.length },
  };
}

function batteriesParallel(list) {
  const bs = list.map((c) => P('battery-9v', c));
  const r = P('resistor', { value: 1000 });
  const wires = [];
  bs.forEach((b) => {
    wires.push(W(b, '+', r, '1'));
    wires.push(W(b, '-', r, '2'));
  });
  return {
    name: 'batteries x' + list.length + ' PARALLEL',
    parts: bs.concat([r]),
    wires,
    meta: { kind: 'batteriesParallel', cells: list, n: list.length },
  };
}

/* ------------------------------------------------------------------ */
/* Meter placement: the SAME circuit, meter in series or parallel,    */
/* dialed to V, A or Ω without being moved.                           */
/* ------------------------------------------------------------------ */

/**
 * Meter IN SERIES with the load, at each dial position.
 * A near-ideal voltmeter in series opens the loop; a near-short ammeter
 * passes it; an ohmmeter injects its own test current.
 */
function meterSeriesLoad(batt, res, mode) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode });
  return {
    name: 'meter(' + mode + ') IN SERIES with R=' + res + ' V=' + batt.voltage,
    parts: [b, m, r],
    wires: [W(b, '+', m, 'PROBE'), W(m, 'COM', r, '1'), W(r, '2', b, '-')],
    meta: { kind: 'meterSeriesLoad', batt, res, mode, placement: 'series' },
  };
}

/** Meter IN PARALLEL with the load (across the resistor), at each dial position. */
function meterParallelLoad(batt, res, mode) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode });
  return {
    name: 'meter(' + mode + ') IN PARALLEL with R=' + res + ' V=' + batt.voltage,
    parts: [b, m, r],
    wires: [W(b, '+', r, '1'), W(r, '2', b, '-'), W(m, 'PROBE', r, '1'), W(m, 'COM', r, '2')],
    meta: {
      kind: 'meterParallelLoad',
      batt,
      res,
      mode,
      placement: 'parallel',
      expectVolts: batt.voltage,
    },
  };
}

/** Meter across the BATTERY at each dial position. */
function meterAcrossSupply(batt, res, mode) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode });
  return {
    name: 'meter(' + mode + ') ACROSS SUPPLY R=' + res + ' V=' + batt.voltage,
    parts: [b, m, r],
    wires: [W(b, '+', r, '1'), W(r, '2', b, '-'), W(m, 'PROBE', b, '+'), W(m, 'COM', b, '-')],
    meta: { kind: 'meterAcrossSupply', batt, res, mode, placement: 'across-supply' },
  };
}

/* ------------------------------------------------------------------ */
/* AC source circuits (the user asked for up to 15 AC sources).        */
/* ------------------------------------------------------------------ */

function acResistor(src, res) {
  const s = P('ac-source', src);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode: 'voltage' });
  return {
    name: 'AC ' + src.voltage + 'V/' + src.frequency + 'Hz + R=' + res,
    parts: [s, r, m],
    wires: [W(s, '1', r, '1'), W(r, '2', s, '2'), W(m, 'PROBE', r, '1'), W(m, 'COM', r, '2')],
    meta: { kind: 'acResistor', src, res, expectRms: src.voltage },
  };
}

function acResistorLed(src, res, led) {
  const s = P('ac-source', src);
  const r = P('resistor', { value: res });
  const l = P('led', led);
  const m = P('multimeter', { mode: 'voltage' });
  return {
    name: 'AC ' + src.voltage + 'V + R=' + res + ' + LED ' + led.color,
    parts: [s, r, l, m],
    wires: [
      W(s, '1', r, '1'),
      W(r, '2', l, 'A'),
      W(l, 'C', s, '2'),
      W(m, 'PROBE', l, 'A'),
      W(m, 'COM', l, 'C'),
    ],
    meta: { kind: 'acResistorLed', src, res, led },
  };
}

/** Meter in series with an AC source at each dial position. */
function acMeterSeries(src, res, mode) {
  const s = P('ac-source', src);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode });
  return {
    name: 'AC meter(' + mode + ') SERIES R=' + res,
    parts: [s, m, r],
    wires: [W(s, '1', m, 'PROBE'), W(m, 'COM', r, '1'), W(r, '2', s, '2')],
    meta: { kind: 'acMeterSeries', src, res, mode, placement: 'series' },
  };
}

function acMeterParallel(src, res, mode) {
  const s = P('ac-source', src);
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode });
  return {
    name: 'AC meter(' + mode + ') PARALLEL R=' + res,
    parts: [s, m, r],
    wires: [W(s, '1', r, '1'), W(r, '2', s, '2'), W(m, 'PROBE', r, '1'), W(m, 'COM', r, '2')],
    meta: { kind: 'acMeterParallel', src, res, mode, placement: 'parallel' },
  };
}

/* ------------------------------------------------------------------ */
/* Capacitors. DC charging, series and parallel, with a meter.         */
/* ------------------------------------------------------------------ */

function capResistorCharge(batt, cap, res) {
  const b = P('battery-9v', batt);
  const c = P('capacitor', { value: cap, voltage: 25 });
  const r = P('resistor', { value: res });
  const m = P('multimeter', { mode: 'voltage' });
  return {
    name: 'cap charge V=' + batt.voltage + ' C=' + cap + 'uF R=' + res,
    parts: [b, c, r, m],
    wires: [
      W(b, '+', r, '1'),
      W(r, '2', c, '1'),
      W(c, '2', b, '-'),
      W(m, 'PROBE', c, '1'),
      W(m, 'COM', c, '2'),
    ],
    meta: { kind: 'capResistorCharge', batt, cap, res },
  };
}

function capParallelResistor(batt, cap, res) {
  const b = P('battery-9v', batt);
  const c = P('capacitor', { value: cap, voltage: 25 });
  const r = P('resistor', { value: res });
  return {
    name: 'cap || resistor V=' + batt.voltage + ' C=' + cap + 'uF R=' + res,
    parts: [b, c, r],
    wires: [W(b, '+', c, '1'), W(b, '+', r, '1'), W(c, '2', b, '-'), W(r, '2', b, '-')],
    meta: { kind: 'capParallelResistor', batt, cap, res },
  };
}

/* ------------------------------------------------------------------ */
/* Series chains of many elements, and multi-LED series strings.       */
/* ------------------------------------------------------------------ */

function ledString(batt, count, ledSpec, res) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const leds = [];
  for (let i = 0; i < count; i += 1) leds.push(P('led', ledSpec || LEDS[i % LEDS.length]));
  const wires = [W(b, '+', r, '1'), W(r, '2', leds[0].A ? leds[0].id : leds[0].id, 'A')];
  wires.length = 0;
  wires.push(W(b, '+', r, '1'));
  wires.push(W(r, '2', leds[0], 'A'));
  for (let i = 0; i + 1 < leds.length; i += 1) wires.push(W(leds[i], 'C', leds[i + 1], 'A'));
  wires.push(W(leds[leds.length - 1], 'C', b, '-'));
  return {
    name: 'LED string x' + count + ' series V=' + batt.voltage + ' R=' + res,
    parts: [b, r].concat(leds),
    wires,
    meta: { kind: 'ledString', batt, count, res, leds: leds.map((l) => l.props.color) },
  };
}

function resistorChain(batt, list) {
  const b = P('battery-9v', batt);
  const rs = list.map((v) => P('resistor', { value: v }));
  const wires = [W(b, '+', rs[0], '1')];
  for (let i = 0; i + 1 < rs.length; i += 1) wires.push(W(rs[i], '2', rs[i + 1], '1'));
  wires.push(W(rs[rs.length - 1], '2', b, '-'));
  return {
    name: 'resistor chain x' + list.length + ' series V=' + batt.voltage,
    parts: [b].concat(rs),
    wires,
    meta: { kind: 'resistorChain', batt, list, total: list.reduce((a, b2) => a + b2, 0) },
  };
}

function resistorParallel(batt, list) {
  const b = P('battery-9v', batt);
  const rs = list.map((v) => P('resistor', { value: v }));
  const wires = [];
  rs.forEach((r) => {
    wires.push(W(b, '+', r, '1'));
    wires.push(W(b, '-', r, '2'));
  });
  return {
    name: 'resistor parallel x' + list.length + ' V=' + batt.voltage,
    parts: [b].concat(rs),
    wires,
    meta: {
      kind: 'resistorParallel',
      batt,
      list,
      equiv: 1 / list.reduce((a, v) => a + 1 / v, 0),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Mixed: battery + resistor + LED + meter + capacitor together.       */
/* ------------------------------------------------------------------ */

function mixedAll(batt, res, led, cap, mode) {
  const b = P('battery-9v', batt);
  const r = P('resistor', { value: res });
  const l = P('led', led);
  const c = P('capacitor', { value: cap, voltage: 25 });
  const m = P('multimeter', { mode });
  return {
    name: 'mixed B+R+LED+C+meter(' + mode + ') R=' + res + ' C=' + cap,
    parts: [b, r, l, c, m],
    wires: [
      W(b, '+', r, '1'),
      W(r, '2', l, 'A'),
      W(l, 'C', c, '1'),
      W(c, '2', b, '-'),
      W(m, 'PROBE', l, 'A'),
      W(m, 'COM', l, 'C'),
    ],
    meta: { kind: 'mixedAll', batt, res, led, cap, mode },
  };
}

module.exports = {
  AC_SOURCES,
  RESISTORS,
  LEDS,
  CAPS,
  BATTERIES,
  METER_MODES,
  battResLedSeries,
  battResLedSeriesOpen,
  battResLedParallel,
  batteriesSeries,
  batteriesParallel,
  meterSeriesLoad,
  meterParallelLoad,
  meterAcrossSupply,
  acResistor,
  acResistorLed,
  acMeterSeries,
  acMeterParallel,
  capResistorCharge,
  capParallelResistor,
  ledString,
  resistorChain,
  resistorParallel,
  mixedAll,
};
