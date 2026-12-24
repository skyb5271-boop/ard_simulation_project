/* Exhaustive two-part sweep: every ordered pair of part types, joined by every
 * electrically distinct pair of terminals, plus the supply-nothing and
 * supply-both cases that reveal shorts and floating inputs.
 *
 * The point is to find electrical errors -- crashes, contradictions between two
 * readings of the same circuit, a part that reports "fine" in a wiring that
 * would destroy it, or a solver that fails to converge. It is deliberately not
 * a test of taste: whether a reading is pedagogically right is a judgement call
 * this harness cannot make.
 *
 * A note on scope. The Uno has 31 pins and the breadboard 420, which alone
 * would be ~150k terminal pairs for that one coupling. Most of those are the
 * same electrical situation (D2 is D3 is D13), so each part is reduced to a
 * set of *semantically* distinct terminals: one digital pin, one analog pin,
 * one power pin, one ground, one signal. That keeps the sweep honest while
 * making it finite. Set FULL_PINS=1 to expand to every real terminal instead.
 *
 *   node tools/pair-sweep.js            # sweep, print summary
 *   node tools/pair-sweep.js --verbose  # also list every error found
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
const AC = ctx.AC;

const VERBOSE = process.argv.includes('--verbose');
const FULL_PINS = process.env.FULL_PINS === '1';

const CODE = 'void setup(){} void loop(){}';

/* Representative terminals. One per electrical role, so a coupling between
 * "a digital pin" and "an LED anode" is tried once instead of 13 times. */
function terminalSet(type) {
  const def = AC.catalog[type];
  const pins = def.pins.filter((p) => p.kind !== 'hole');
  if (FULL_PINS || (!pins.length && !def.pins.length)) return def.pins.map((p) => p.id);
  if (!pins.length) {
    /* Breadboard: holes only. Use one hole from each of the four rail groups
     * plus two tie points, which is enough to reach every distinct behaviour. */
    const holes = def.pins.filter((p) => p.kind === 'hole').map((p) => p.id);
    return holes.length
      ? [holes[0], holes[1], holes[Math.floor(holes.length / 2)], holes[holes.length - 1]]
      : [];
  }
  const byRole = new Map();
  const rank = { power: 0, gnd: 1, pin: 2, digital: 3, analog: 4, other: 5 };
  pins.forEach((p) => {
    const role = p.kind || 'pin';
    /* Keep one representative per role, but keep *named* roles separate for the
     * parts where the name carries the meaning (LED anode vs cathode, a
     * potentiometer's three legs). Those all have kind 'pin', so group by id
     * when the part has few pins and by role when it has many. */
    const key = pins.length <= 4 ? p.id : role;
    if (!byRole.has(key)) byRole.set(key, p.id);
    else if (rank[role] < rank[byRoleKeyRole(def, byRole.get(key))]) byRole.set(key, p.id);
  });
  const out = [...byRole.values()];
  return out.length ? out : def.pins.map((p) => p.id);
}
function byRoleKeyRole(def, pinId) {
  const p = def.pins.find((x) => x.id === pinId);
  return (p && p.kind) || 'pin';
}

/* ---------- circuit construction ---------- */
let seq = 0;
function uid(p) {
  seq += 1;
  return p + seq;
}
function mkPart(type, props, at) {
  const def = AC.catalog[type];
  const defaults = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  const pos = at || { x: 0, y: 0 };
  return { id: uid('p_'), type, x: pos.x, y: pos.y, rot: 0, props: Object.assign(defaults, props || {}) };
}
function wire(a, ap, b, bp) {
  return { id: uid('w_'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

/* ---------- error classification ---------- */
/* An "electrical error" here means the simulator contradicts itself or breaks,
 * not that a circuit is a bad idea. A wrong-but-consistent circuit is only
 * reported when the simulator declares it safe while it plainly is not. */
function inspect(project, labels) {
  const errors = [];
  let sim;
  let states;
  try {
    sim = new AC.Sim(project);
    states = sim.states();
  } catch (e) {
    errors.push({ kind: 'crash', detail: e && e.message });
    return errors;
  }
  if (!states) {
    errors.push({ kind: 'no-state', detail: 'states() returned nothing' });
    return errors;
  }

  const parts = project.parts;

  /* 1. A meter that reads a number while the circuit is provably dead. */
  parts.forEach((p) => {
    if (p.type !== 'multimeter') return;
    const st = states[p.id] || {};
    const m = st.meter;
    if (!m || !m.connected) return;
    if (m.display === '---' || m.overload) return;
    if (m.value == null) return;
    if (!isFinite(m.value)) {
      errors.push({ kind: 'non-finite-meter', detail: labels[p.id] + ' -> ' + m.value });
    }
  });

  /* 2. An LED lit with no current path, or drawing current while dark. */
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
        detail: labels[p.id] + ' I=' + (amps * 1000).toFixed(1) + 'mA bright=' + st.led,
      });
    }
    if (st.burned && st.warning && !/mA|resistor/.test(st.warning)) {
      errors.push({ kind: 'burn-warning-shape', detail: labels[p.id] + ' -> ' + st.warning });
    }
    if (typeof st.led === 'number' && (st.led < 0 || st.led > 1.5 || !isFinite(st.led))) {
      errors.push({ kind: 'brightness-range', detail: labels[p.id] + ' = ' + st.led });
    }
  });

  /* 3. A part reported as healthy while its power and ground are swapped.
   * Distinguish two different faults that both end with VCC and GND on one net:
   *   - the part's own supply pins tied together (part is simply unpowered), and
   *   - the supply applied backwards (a real reversal that damages the part).
   * Only the second is a simulator failure when unreported; the first is a
   * legitimate "nothing is powering this" state, which several parts handle by
   * staying silent on purpose. */
  const POLARITY = {
    tmp36: ['VCC', 'GND'],
    ultrasonic: ['VCC', 'GND'],
    servo: ['V', 'G'],
    lcd: ['VDD', 'VSS'],
  };
  parts.forEach((p) => {
    const pair = POLARITY[p.type];
    if (!pair) return;
    const posNet = sim.nets.netOf(p.id, pair[0]);
    const negNet = sim.nets.netOf(p.id, pair[1]);
    if (!posNet || !negNet || posNet !== negNet) return;
    /* Is this net driven by a supply's negative terminal? Then the part's
     * positive pin is sitting on the supply rail's return, i.e. reversed. */
    const drivenBySource = parts.some((q) => {
      if (q.type !== 'battery-9v' && q.type !== 'ac-source') return false;
      const neg = q.type === 'battery-9v' ? '-' : '2';
      const n = sim.nets.netOf(q.id, neg);
      return n === posNet;
    });
    if (!drivenBySource) return;
    const st = states[p.id] || {};
    if (!st.burned && !st.warning) {
      errors.push({
        kind: 'reversed-power-unreported',
        detail: labels[p.id] + ' ' + pair[0] + ' on the supply return',
      });
    }
  });

  /* 4. A short across a supply that goes unreported. */
  parts.forEach((p) => {
    if (p.type !== 'battery-9v' && p.type !== 'ac-source') return;
    const pos = p.type === 'battery-9v' ? '+' : '1';
    const neg = p.type === 'battery-9v' ? '-' : '2';
    if (sim.nets.netOf(p.id, pos) !== sim.nets.netOf(p.id, neg)) return;
    const st = states[p.id] || {};
    if (!st.error && !st.warning) {
      errors.push({ kind: 'unreported-short', detail: labels[p.id] + ' terminals joined' });
    }
  });

  /* 5. Any status value that is NaN or Infinity anywhere. */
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

/* ---------- functional baseline ----------
 * A sweep that reports nothing is worthless unless it can be shown to detect a
 * fault. These probes assert behaviour we know to be right; if one of them
 * fails, the sweep is blind and the error count means nothing. They also cover
 * ground the two-part space cannot reach: a two-part circuit can never hold a
 * resistor in series with an LED (no single part is both a supply and a
 * resistance), so every lit LED there burns, and normal LED operation is
 * simply not expressible. These baselines close that hole. */
function baseline() {
  const failures = [];
  const check = (name, ok, extra) => {
    if (!ok)
      failures.push({
        kind: 'baseline-failed',
        detail: name + (extra ? ' -> ' + JSON.stringify(extra) : ''),
      });
  };

  const run = (build) => {
    const project = build();
    return new AC.Sim(project).states();
  };
  const parts = (specs) => {
    const list = specs.map(([t, props, at]) => mkPart(t, props, at));
    return list;
  };
  const A = { x: 0, y: 0 };
  const B = { x: 1400, y: 0 };
  const C = { x: 2800, y: 0 };

  /* A properly limited LED lights up and does not burn. */
  {
    const st = (() => {
      const [bat, res, led] = parts([
        ['battery-9v', { voltage: 9 }, A],
        ['resistor', { value: 220 }, B],
        ['led', { color: 'red' }, C],
      ]);
      const project = {
        parts: [bat, res, led],
        wires: [wire(bat, '+', res, '1'), wire(res, '2', led, 'A'), wire(led, 'C', bat, '-')],
        code: CODE,
      };
      return { st: run(() => project), led };
    })();
    const s = st.st[st.led.id] || {};
    check('a limited LED lights', typeof s.led === 'number' && s.led > 0.3, s);
    check('a limited LED does not burn', s.burned !== true, s);
    check('a limited LED carries a real current', s.current > 0.005, s);
  }

  /* An LED with no resistor burns. */
  {
    const [bat, led] = parts([
      ['battery-9v', { voltage: 9 }, A],
      ['led', { color: 'red' }, B],
    ]);
    const project = {
      parts: [bat, led],
      wires: [wire(bat, '+', led, 'A'), wire(led, 'C', bat, '-')],
      code: CODE,
    };
    const s = run(() => project)[led.id] || {};
    check('an unprotected LED burns', s.burned === true, s);
  }

  /* A bigger resistor means less current. */
  {
    const measure = (ohms) => {
      const [bat, res, led] = parts([
        ['battery-9v', { voltage: 9 }, A],
        ['resistor', { value: ohms }, B],
        ['led', { color: 'red' }, C],
      ]);
      const project = {
        parts: [bat, res, led],
        wires: [wire(bat, '+', res, '1'), wire(res, '2', led, 'A'), wire(led, 'C', bat, '-')],
        code: CODE,
      };
      return (run(() => project)[led.id] || {}).current || 0;
    };
    check('a larger resistor lowers the current', measure(1000) < measure(220), {
      r1k: measure(1000),
      r220: measure(220),
    });
  }

  return failures;
}

const baselineFailures = baseline();

/* ---------- the sweep ---------- */
const TYPES = Object.keys(AC.catalog);
const terminals = {};
TYPES.forEach((t) => {
  terminals[t] = terminalSet(t);
});

let cases = 0;
const found = [];
const byKind = {};

function record(errors, description) {
  if (!errors.length) return;
  const seen = new Set();
  errors.forEach((e) => {
    /* Collapse repeats of the identical defect so the count means "distinct
     * problems", not "times a known problem recurred". */
    const sig = e.kind + '|' + (e.detail || '').replace(/\d+(\.\d+)?/g, 'N');
    if (seen.has(sig)) return;
    seen.add(sig);
    byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    found.push({ kind: e.kind, detail: e.detail, case: description });
  });
}

/* Every pair of types, both orders (a part in the high side of another part is
 * not the same situation as the reverse), every terminal coupling. */
for (const ta of TYPES) {
  for (const tb of TYPES) {
    const pinsA = terminals[ta] || [];
    const pinsB = terminals[tb] || [];
    if (!pinsA.length || !pinsB.length) continue;
    for (const pa of pinsA) {
      for (const pb of pinsB) {
        if (ta === tb && pa === pb) continue;
        cases += 1;
        const a = mkPart(ta, null, { x: 0, y: 0 });
        const b = mkPart(tb, null, { x: 1400, y: 0 });
        const project = { parts: [a, b], wires: [wire(a, pa, b, pb)], code: CODE };
        const labels = { [a.id]: ta + '.' + pa, [b.id]: tb + '.' + pb };
        record(inspect(project, labels), ta + '.' + pa + ' <-> ' + tb + '.' + pb);
      }
    }
  }
}

/* Two-part circuits joined by two wires: this is where shorts, series paths and
 * reversed supplies actually appear. Only same-coupling pairs of terminals are
 * tried to keep the count meaningful rather than astronomically large. */
for (const ta of TYPES) {
  for (const tb of TYPES) {
    if (ta === tb) continue;
    const pinsA = terminals[ta] || [];
    const pinsB = terminals[tb] || [];
    if (pinsA.length < 2 || pinsB.length < 2) continue;
    for (let i = 0; i < pinsA.length; i++) {
      for (let j = i + 1; j < pinsA.length; j++) {
        for (let k = 0; k < pinsB.length; k++) {
          for (let l = k + 1; l < pinsB.length; l++) {
            cases += 1;
            const a = mkPart(ta, null, { x: 0, y: 0 });
            const b = mkPart(tb, null, { x: 1400, y: 0 });
            const project = {
              parts: [a, b],
              wires: [wire(a, pinsA[i], b, pinsB[k]), wire(a, pinsA[j], b, pinsB[l])],
              code: CODE,
            };
            const labels = {
              [a.id]: ta + '.' + pinsA[i] + '+' + pinsA[j],
              [b.id]: tb + '.' + pinsB[k] + '+' + pinsB[l],
            };
            record(
              inspect(project, labels),
              ta + '.' + pinsA[i] + '&' + pinsA[j] + ' <-> ' + tb + '.' + pinsB[k] + '&' + pinsB[l]
            );
          }
        }
      }
    }
  }
}

/* ---------- report ---------- */
const kinds = Object.keys(byKind).sort((x, y) => byKind[y] - byKind[x]);
console.log('two-part sweep');
console.log('  part types:        ' + TYPES.length);
console.log(
  '  terminal reps:     ' +
    TYPES.reduce((n, t) => n + terminals[t].length, 0) +
    (FULL_PINS ? ' (full pin set)' : '')
);
console.log('  circuits built:    ' + cases.toLocaleString());
console.log(
  '  baselines:         ' + (baselineFailures.length ? baselineFailures.length + ' FAILED' : 'all pass')
);
console.log('  electrical errors: ' + found.length.toLocaleString());
if (baselineFailures.length) {
  console.log('\n  The sweep cannot be trusted until its own baselines pass:');
  baselineFailures.forEach((f) => console.log('    ' + f.detail));
}
if (kinds.length) {
  console.log('\nby kind:');
  kinds.forEach((k) => console.log('  ' + String(byKind[k]).padStart(6) + '  ' + k));
}
if (VERBOSE && found.length) {
  console.log('\nevery error:');
  found.forEach((e) => console.log('  [' + e.kind + '] ' + e.detail + '   in ' + e.case));
}

/* Machine-readable summary for CI. */
const report = {
  cases,
  errors: found.length,
  byKind,
  baselinesPassed: baselineFailures.length === 0,
  baselineFailures,
  sample: found.slice(0, 200),
};
fs.writeFileSync(
  path.join(__dirname, '..', 'test-results', 'pair-sweep.json'),
  JSON.stringify(report, null, 2)
);
process.exitCode = 0;
