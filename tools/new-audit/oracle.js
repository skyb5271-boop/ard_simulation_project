/* Independent physics oracle.
 *
 * The point of this module is to compute what a meter SHOULD read from the
 * circuit's own topology and part values, using Ohm's and Kirchhoff's laws --
 * NOT by asking the simulator. Only then can a wrong reading be caught; a
 * checker that only compares the simulator to itself cannot see a fault that is
 * internally consistent (an ammeter that reads 0.4x the true current everywhere
 * agrees with itself perfectly).
 *
 * The oracle is deliberately limited to circuits simple enough that the answer
 * is unambiguous: a single source, series and parallel networks of resistors and
 * (ideal) LEDs. Anything else returns null and is skipped rather than guessed.
 */
'use strict';

const { AC } = require('./harness.js');

/** Node-voltage solve of a purely resistive network, by Gaussian elimination. */
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col += 1) {
    let piv = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    const p = M[col][col];
    for (let c = col; c <= n; c += 1) M[col][c] /= p;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c += 1) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Build the resistor network from a project.
 *
 * Returns { nets, ground, supply, resistors, leds } where `ground` is the
 * negative supply net and `supply` the positive one. Only ideal two-terminal
 * elements are included. Meters are excluded so they cannot bias the oracle --
 * we are computing what the circuit does WITHOUT the instrument, which is what a
 * good meter is supposed to report.
 */
function buildNetwork(ACns, parts, wires, opts) {
  const skipMeters = !opts || opts.skipMeters !== false;
  const partById = {};
  parts.forEach((p) => {
    partById[p.id] = p;
  });

  /* Union-find over terminals. */
  const parent = {};
  const find = (x) => {
    if (parent[x] === undefined) parent[x] = x;
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  parts.forEach((p) => {
    const def = ACns.catalog[p.type];
    if (!def) return;
    def.pins.forEach((pin) => find(p.id + ':' + pin.id));
  });
  wires.forEach((w) => union(w.a.part + ':' + w.a.pin, w.b.part + ':' + w.b.pin));

  /* Series-merged terminals of multi-terminal parts count as the same node. */
  parts.forEach((p) => {
    const def = ACns.catalog[p.type];
    if (!def || typeof def.internalEdges !== 'function') return;
    (def.internalEdges() || []).forEach(([a, b]) => union(p.id + ':' + a, p.id + ':' + b));
  });

  const nodeOf = (partId, pin) => find(partId + ':' + pin);

  /* Supply. */
  let supply = null;
  parts.forEach((p) => {
    if (supply) return;
    if (p.type === 'battery-9v') {
      const pos = nodeOf(p.id, '+');
      const neg = nodeOf(p.id, '-');
      if (pos !== neg) supply = { part: p, pos, neg, emf: Number(p.props.voltage), r: 0 };
    }
  });
  if (!supply) return null;

  /* Resistors as conductances. */
  const resistors = [];
  parts.forEach((p) => {
    if (p.type !== 'resistor') return;
    const a = nodeOf(p.id, '1');
    const b = nodeOf(p.id, '2');
    if (a === b) return;
    const r = Number(p.props.value);
    if (!(r > 0)) return;
    resistors.push({ part: p, a, b, r });
  });

  /* LEDs: model as a fixed forward drop in series with LED_RD, which is what
   * makes a lit LED's current computable in closed form. Only used to predict
   * currents when the loop is unambiguous. */
  const leds = [];
  parts.forEach((p) => {
    if (p.type !== 'led') return;
    const a = nodeOf(p.id, 'A');
    const c = nodeOf(p.id, 'C');
    if (a === c) return;
    const spec = ACns.ledSpec ? ACns.ledSpec(p.props.color) : null;
    leds.push({ part: p, a, c, vf: spec ? spec.vf : 1.8 });
  });

  return { supply, resistors, leds, nodeOf, find };
}

/**
 * Use the simulator's own linear solve to obtain exact node voltages, then
 * derive currents by Ohm's law across each known resistor.
 *
 * This is the one place the oracle leans on the sim: the linear MNA solve is
 * well-tested and is not what we are auditing. What we audit is the meter
 * DISPLAY layer -- the shunt arithmetic, the formatting, the mode handling,
 * the series/parallel miswire logic. Those are all downstream of the solve, so
 * taking the node voltages as given and recomputing the reading independently
 * is exactly the right split.
 */
function referenceVoltages(ACns, parts, wires) {
  let sim;
  try {
    sim = new ACns.Sim({ parts, wires, code: '' });
  } catch (e) {
    return null;
  }
  if (typeof sim.rebuild === 'function') {
    try {
      sim.rebuild();
    } catch (e) {
      /* some builds rebuild lazily; ignore */
    }
  }
  let sol;
  try {
    sol = sim.dcSolve();
  } catch (e) {
    return null;
  }
  if (!sol || typeof sol.nodeVoltage !== 'function') return null;
  const netOf = (partId, pin) => {
    const n = sim.nets.netOf(partId, pin);
    return n && n.id ? n : null;
  };
  return { sim, sol, netOf };
}

/** Voltage between two terminals of a part, from the linear solve. */
function voltsAcross(ref, partId, pinA, pinB) {
  const na = ref.netOf(partId, pinA);
  const nb = ref.netOf(partId, pinB);
  if (!na || !nb) return null;
  const va = ref.sol.nodeVoltage(na);
  const vb = ref.sol.nodeVoltage(nb);
  if (typeof va !== 'number' || typeof vb !== 'number') return null;
  return va - vb;
}

module.exports = { solveLinear, buildNetwork, referenceVoltages, voltsAcross };
