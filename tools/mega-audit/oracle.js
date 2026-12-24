/* An independent circuit solver used as the ORACLE for the deep audit.
 *
 * This deliberately shares no code with js/sim.js. The previous audit derived
 * "expected" node voltages from the simulator's own dcSolve(), which means a
 * bug in the solve would be invisible: the checker would agree with the bug.
 * Everything here is recomputed from the schematic with modified nodal
 * analysis, so a disagreement is evidence that one of the two is wrong.
 *
 * Elements modelled:
 *   resistor   R
 *   battery    EMF in series with an internal resistance (Norton equivalent)
 *   LED        vf + rd while conducting, open while not  (solved by iterating
 *              the on/off state, which is the standard piecewise-linear method)
 *   capacitor  open in DC steady state (the runtime's settling behaviour is
 *              checked separately, by watching it converge)
 *   multimeter the real burden of its dial position: 1e-3 ohm in current mode,
 *              1e7 ohm in voltage mode, and for ohms mode a Thevenin estimate
 *
 * Meters are included because a good instrument still disturbs the circuit
 * slightly. Predicting the reading WITH the burden included is a stricter test
 * than comparing against an idealised answer.
 */
'use strict';

const AMMETER_SHUNT = 1e-3;
const VOLTMETER_INPUT = 1e7;

/** Dense Gaussian elimination with partial pivoting. Returns null if singular. */
function solveDense(A, b) {
  const n = b.length;
  if (!n) return [];
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col += 1) {
    let piv = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < 1e-15) return null;
    if (piv !== col) {
      const t = M[col];
      M[col] = M[piv];
      M[piv] = t;
    }
    const p = M[col][col];
    for (let c = col; c <= n; c += 1) M[col][c] /= p;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const f = M[r][col];
      if (!f) continue;
      for (let c = col; c <= n; c += 1) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** State of charge, 0..1, clamped the way the app clamps it. */
function chargeOf(p) {
  const q = Number(p && p.props && p.props.charge != null ? p.props.charge : 100);
  return Math.min(100, Math.max(0, q)) / 100;
}

/** Open-circuit voltage. Alkaline holds most of its voltage until nearly flat. */
function emfOf(AC, p) {
  const nominal = Number(p && p.props && p.props.voltage != null ? p.props.voltage : 9);
  return nominal * (0.65 + 0.35 * Math.sqrt(chargeOf(p)));
}

/**
 * Internal resistance, from the datasheet fresh value for the chosen chemistry
 * and the documented flat-cell rise. Written out here rather than called from the
 * app: if the app's own model is wrong, asking it what it thinks the resistance
 * is would simply agree.
 */
function internalResistanceOf(AC, p) {
  const props = (p && p.props) || {};
  const type = (AC.BATTERY_TYPES || []).find((t) => t.key === props.cellType);
  const nominal = Number(props.voltage != null ? props.voltage : 9);
  const fresh = type && type.rFull != null ? type.rFull : (nominal / 9) * 1.5;
  return fresh * (1 + (400 / 1.5) * Math.pow(1 - chargeOf(p), 5));
}

/** Union-find so that every wire (and every internal short) collapses nets. */
function makeNets(parts, wires) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) {
      const nx = parent.get(x);
      parent.set(x, r);
      x = nx;
    }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  (parts || []).forEach((p) => {
    // Every pin a part declares is a terminal, even if unwired.
    Object.keys(p.pins || {}).forEach((pin) => find(p.id + ':' + pin));
  });
  (wires || []).forEach((w) => union(w.a.part + ':' + w.a.pin, w.b.part + ':' + w.b.pin));
  return { find, union };
}

/**
 * Solve the circuit.
 *
 * `opts.meters` is a list of { part, com, probe, mode } describing the meters
 * already present in the part list, so their burden can be included.
 * `opts.extraShorts` collapses additional terminal pairs (used by ohms mode,
 * where the supply is shorted but its internal resistance kept).
 */
function solve(AC, parts, wires, opts) {
  opts = opts || {};
  const byId = new Map(parts.map((p) => [p.id, p]));
  const nets = makeNets(parts, wires);

  /* Index every distinct net that actually appears in a device. */
  const netIndex = new Map();
  const netList = [];
  const netOf = (partId, pin) => {
    const key = nets.find(partId + ':' + pin);
    if (!netIndex.has(key)) {
      netIndex.set(key, netList.length);
      netList.push(key);
    }
    return netIndex.get(key);
  };

  const def = (p) => AC.catalog[p.type] || null;

  /* Collect elements. Every two-terminal device becomes a conductance plus an
   * optional equivalent current source (Norton), which keeps the system purely
   * nodal and avoids stamping ideal voltage sources. */
  const devices = [];

  const push = (d) => devices.push(d);

  parts.forEach((p) => {
    const d = def(p);
    if (!d) return;
    if (p.type === 'resistor') {
      const R = Number(p.props && p.props.value);
      if (!(R > 0)) return;
      push({
        kind: 'resistor',
        part: p,
        a: netOf(p.id, '1'),
        b: netOf(p.id, '2'),
        G: 1 / R,
        I: 0,
        R,
      });
    } else if (p.type === 'battery-9v') {
      const emf = emfOf(AC, p);
      const rint = internalResistanceOf(AC, p);
      if (!(rint > 0)) return;
      const shorted = opts.shortedSources;
      push({
        kind: 'battery',
        part: p,
        /* Which terminal is positive matters: the Norton source injects into
           `a` and pulls from `b` when `a` is the + terminal. */
        a: netOf(p.id, '+'),
        b: netOf(p.id, '-'),
        emf: shorted ? 0 : emf,
        rint,
        G: 1 / rint,
        I: (shorted ? 0 : emf) / rint,
      });
    } else if (p.type === 'led') {
      const spec = AC.ledSpec ? AC.ledSpec(p.props && p.props.color) : null;
      const vf = spec ? spec.vf : 1.8;
      const rd = 10;
      push({
        kind: 'led',
        part: p,
        a: netOf(p.id, 'A'),
        b: netOf(p.id, 'C'),
        vf,
        rd,
        on: true,
      });
    } else if (p.type === 'capacitor') {
      /* DC steady state: no current, so nothing to stamp in the first solve.
         It constrains its two nets only through the separate settling check. */
      push({ kind: 'cap', part: p, a: netOf(p.id, '1'), b: netOf(p.id, '2') });
    } else if (p.type === 'multimeter') {
      const mode = (p.props && p.props.mode) || 'voltage';
      if (mode === 'resistance') return; // handled by the ohms oracle
      const R = mode === 'current' ? AMMETER_SHUNT : VOLTMETER_INPUT;
      push({
        kind: 'meter',
        part: p,
        a: netOf(p.id, 'COM'),
        b: netOf(p.id, 'PROBE'),
        G: 1 / R,
        I: 0,
        R,
        mode,
      });
    }
  });

  /* Nothing but physical earth/anchor needed: the nodal system is well posed as
   * long as at least one net is grounded. Pick the battery's negative terminal
   * when there is one, otherwise net 0. */
  let ground = 0;
  const firstBattery = devices.find((d) => d.kind === 'battery');
  if (firstBattery) ground = firstBattery.b;

  /* Injection endpoints must exist as nets before the matrix is sized. */
  if (opts.inject) {
    netOf(opts.inject.aPart, opts.inject.aPin);
    netOf(opts.inject.bPart, opts.inject.bPin);
  }

  const n = netList.length;
  const ledStates = devices.filter((d) => d.kind === 'led').map(() => true);

  const buildAndSolve = (states) => {
    const A = [];
    const rhs = [];
    for (let i = 0; i < n; i += 1) {
      A.push(new Array(n).fill(0));
      rhs.push(0);
    }
    let ledIdx = 0;
    devices.forEach((d) => {
      if (d.kind === 'led') {
        const on = states[ledIdx] && !(opts.forceOff && opts.forceOff.has(d.part.id));
        ledIdx += 1;
        if (!on) return; // reverse/off: open circuit
        /* Norton equivalent of a vf source in series with rd. */
        const G = 1 / d.rd;
        const I = d.vf / d.rd;
        if (d.a !== d.b) {
          A[d.a][d.a] += G;
          A[d.b][d.b] += G;
          A[d.a][d.b] -= G;
          A[d.b][d.a] -= G;
        }
        rhs[d.a] += I;
        rhs[d.b] -= I;
        return;
      }
      if (d.kind === 'cap') return;
      const G = d.G;
      if (G == null) return;
      if (d.a !== d.b) {
        A[d.a][d.a] += G;
        A[d.b][d.b] += G;
        A[d.a][d.b] -= G;
        A[d.b][d.a] -= G;
      }
      /* A Norton source pushes current INTO `a` and out of `b`. */
      if (d.I) {
        rhs[d.a] += d.I;
        rhs[d.b] -= d.I;
      }
    });

    /* An external test current, for Thevenin measurements. */
    if (opts.inject) {
      const ia = netOf(opts.inject.aPart, opts.inject.aPin);
      const ib = netOf(opts.inject.bPart, opts.inject.bPin);
      const amps = opts.inject.amps || 1;
      rhs[ia] += amps;
      rhs[ib] -= amps;
    }

    /* A tiny conductance to ground at every node. Without it an isolated
     * branch makes the matrix singular and the whole circuit is unmeasurable --
     * which is a property of the harness, not of the simulator being audited. */
    for (let i = 0; i < n; i += 1) A[i][i] += 1e-12;

    /* Ground: replace that row with v = 0. */
    for (let c = 0; c < n; c += 1) A[ground][c] = 0;
    A[ground][ground] = 1;
    rhs[ground] = 0;

    const v = solveDense(A, rhs);
    if (!v) return null;
    return v;
  };

  /* Iterate the diode on/off states. A diode is ON when it would carry forward
   * current, OFF otherwise. This is the standard piecewise-linear iteration and
   * converges in a few passes for every topology this audit generates. */
  let v = buildAndSolve(ledStates);
  if (!v) return null;
  for (let iteration = 0; iteration < 40; iteration += 1) {
    const next = [];
    let li = 0;
    let changed = false;
    devices.forEach((d) => {
      if (d.kind !== 'led') return;
      const va = v[d.a];
      const vb = v[d.b];
      /* Current if it were on: (V - vf)/rd when V > vf, else 0. */
      const iOn = (va - vb - d.vf) / d.rd;
      const shouldBeOn = iOn > 1e-12 && !(opts.forceOff && opts.forceOff.has(d.part.id));
      if (shouldBeOn !== ledStates[li]) changed = true;
      next.push(shouldBeOn);
      li += 1;
    });
    if (!changed) break;
    ledStates.splice(0, ledStates.length, ...next);
    const v2 = buildAndSolve(ledStates);
    if (!v2) return null;
    v = v2;
  }

  /* Terminal voltages, keyed by "partId:pin". */
  const voltsAt = (partId, pin) => v[netOf(partId, pin)];

  /* Branch currents, positive in the device's own a->b direction. */
  const currents = new Map();
  const ledStateByPart = new Map();
  let li = 0;
  devices.forEach((d) => {
    if (d.kind === 'led') {
      const on = ledStates[li] && !(opts.forceOff && opts.forceOff.has(d.part.id));
      ledStateByPart.set(d.part.id, on);
      li += 1;
      const va = v[d.a];
      const vb = v[d.b];
      currents.set(d.part.id, on ? Math.max(0, (va - vb - d.vf) / d.rd) : 0);
      return;
    }
    if (d.kind === 'cap') {
      currents.set(d.part.id, 0);
      return;
    }
    if (d.kind === 'battery') {
      /* Through the battery, from - to + is discharge. The audit compares
         magnitudes and the terminal law, so keep the a->b convention. */
      const va = v[d.a];
      const vb = v[d.b];
      currents.set(d.part.id, d.I - d.G * (va - vb));
      return;
    }
    if (d.G != null) {
      const va = v[d.a];
      const vb = v[d.b];
      currents.set(d.part.id, d.I ? d.I - d.G * (va - vb) : d.G * (va - vb));
    }
  });

  /* Power balance, from the independent solve. */
  let supplied = 0;
  let dissipated = 0;
  devices.forEach((d) => {
    if (d.kind === 'battery') {
      const va = v[d.a];
      const vb = v[d.b];
      const i = currents.get(d.part.id);
      /* Ideal EMF delivers emf * i; the internal resistance dissipates i^2 r. */
      supplied += d.emf * i;
      dissipated += i * i * d.rint;
    } else if (d.kind === 'resistor') {
      const dv = v[d.a] - v[d.b];
      dissipated += (dv * dv) / d.R;
    } else if (d.kind === 'led') {
      const i = currents.get(d.part.id) || 0;
      const dv = v[d.a] - v[d.b];
      dissipated += dv * i;
    } else if (d.kind === 'meter' && d.G) {
      const dv = v[d.a] - v[d.b];
      dissipated += dv * dv * d.G;
    }
  });

  return {
    voltage: (partId, pin) => voltsAt(partId, pin),
    current: (partId) => (currents.has(partId) ? currents.get(partId) : null),
    netVoltage: (i) => v[i],
    ledOn: (partId) => ledStateByPart.get(partId),
    devices,
    netOf,
    power: { supplied, dissipated },
    netCount: n,
  };
}

/**
 * Thevenin resistance seen between two terminals, with every supply reduced to
 * its internal resistance -- which is exactly what an ohmmeter does physically.
 *
 * Inject 1 A between the probes and read the voltage rise. Stated this way the
 * answer needs no special-casing of how the meter is implemented, which is the
 * point: the expected resistance is derived from the schematic, not from the
 * simulator's chopping.
 */
function thevenin(AC, parts, wires, comPart, comPin, probePart, probePin) {
  /* The meter is not part of the circuit under test, so its own pins no longer
     exist once it is removed. Find what each lead was actually clipped to. */
  const otherEnd = (partId, pin) => {
    const w = (wires || []).find(
      (x) => (x.a.part === partId && x.a.pin === pin) || (x.b.part === partId && x.b.pin === pin)
    );
    if (!w) return null;
    if (w.a.part === partId && w.a.pin === pin) return { part: w.b.part, pin: w.b.pin };
    return { part: w.a.part, pin: w.a.pin };
  };
  const a = otherEnd(probePart, probePin);
  const b = otherEnd(comPart, comPin);
  if (!a || !b) return null;
  const sol = solve(AC, parts, wires, {
    shortedSources: true,
    inject: { aPart: a.part, aPin: a.pin, bPart: b.part, bPin: b.pin, amps: 1 },
  });
  if (!sol) return null;
  const v = sol.voltage(a.part, a.pin) - sol.voltage(b.part, b.pin);
  return Math.abs(v);
}

module.exports = {
  solve,
  thevenin,
  solveDense,
  emfOf,
  internalResistanceOf,
  AMMETER_SHUNT,
  VOLTMETER_INPUT,
};
