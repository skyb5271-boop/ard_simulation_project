/* Shared construction + measurement helpers for the new deep audit.
 *
 * The audit checks the simulator against physics and against ITSELF. Nothing
 * here decides what a circuit *should* read beyond what the physics demands,
 * so a finding always means the simulator contradicted electricity or its own
 * numbers -- never merely that the circuit is a bad design.
 */
'use strict';

const path = require('path');
const { loadCatalogue } = require(path.join(__dirname, '..', 'sweep-common.js'));

const AC = loadCatalogue();

let seq = 0;
function uid(p) {
  seq += 1;
  return p + seq;
}

/** Build a part with explicit properties. */
function P(type, props) {
  const def = AC.catalog[type];
  if (!def) throw new Error('no such part type: ' + type);
  const d = def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return {
    id: uid('n'),
    type,
    x: seq * 400,
    y: 0,
    rot: 0,
    props: Object.assign({}, d, props || {}),
  };
}

function W(a, ap, b, bp) {
  return { id: uid('w'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

/** Build and solve. Returns { sim, st } or { crash }. */
function solve(parts, wires) {
  let sim;
  try {
    sim = new AC.Sim({ parts, wires: wires || [], code: '' });
  } catch (e) {
    return { crash: 'construct: ' + (e && e.message) };
  }
  let st;
  try {
    st = sim.states();
  } catch (e) {
    return { crash: 'states(): ' + (e && e.message) };
  }
  if (!st) return { crash: 'states() returned nothing' };
  return { sim, st };
}

const meterOf = (st, part) => (st[part.id] || {}).meter || null;

/** A part's current magnitude/through-flow as the simulator reports it. */
function partCurrent(st, part) {
  const s = st[part.id] || {};
  if (s.current != null && isFinite(s.current)) return Math.abs(s.current);
  if (s.led != null) return null; // brightness only
  return null;
}

function finite(x) {
  return typeof x === 'number' && isFinite(x);
}

/** Collects findings, de-duplicated by (kind, signature). */
function makeReporter() {
  const findings = [];
  const seen = new Set();
  return {
    findings,
    add(kind, circuit, detail, extra) {
      const sig = kind + '|' + (circuit && circuit.name) + '|' + (extra || '');
      if (seen.has(sig)) return;
      seen.add(sig);
      findings.push({ kind, circuit, detail, extra: extra || '' });
    },
  };
}

module.exports = {
  AC,
  P,
  W,
  uid,
  solve,
  meterOf,
  partCurrent,
  finite,
  makeReporter,
};
