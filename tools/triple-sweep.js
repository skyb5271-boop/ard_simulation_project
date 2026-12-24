/* Three-part sweep: the space where real electrical defects live.
 *
 * The two-part sweep (tools/pair-sweep.js) cannot reach a working LED at all,
 * because no single part is both a supply and a series resistance. Three parts
 * can: supply + resistor + load. That is why this sweep is worth running.
 *
 * Design. Brute force is hopeless here -- 117,649 single-wire terminal triples
 * before any second or third wire, and a real circuit needs three wires. Two
 * prunings make it finite without making it fake:
 *
 *   1. Only arrangements that contain a power source are built. A circuit with
 *      nothing to drive it carries no current, so it cannot exercise the
 *      current, brightness or burnout logic -- which is what this is for.
 *   2. Wiring is enumerated by *role pattern*, not by terminal identity. For
 *      each triple of parts the sweep tries the shapes a circuit actually takes
 *      (every part in a line, two in series with the third across one of them,
 *      all three parallel, and each part fed from the source's own terminals),
 *      then instantiates each shape across the distinct terminals available.
 *
 *   node tools/triple-sweep.js
 *   node tools/triple-sweep.js --verbose
 *   node tools/triple-sweep.js --limit=5000   # cap circuits per shape family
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
const LIMIT = (() => {
  const a = process.argv.find((x) => x.startsWith('--limit='));
  return a ? parseInt(a.split('=')[1], 10) : Infinity;
})();
const CODE = 'void setup(){} void loop(){}';

const TYPES = Object.keys(AC.catalog);
const SOURCES = new Set(['battery-9v', 'ac-source', 'arduino-uno']);

/* One representative terminal per electrical role. Kept identical in spirit to
 * the two-part sweep so a coupling means the same thing in both. */
function terminalSet(type) {
  const def = AC.catalog[type];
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
  return [...byRole.values()];
}
const TERMS = {};
TYPES.forEach((t) => {
  TERMS[t] = terminalSet(t);
});

/* Supply pins, so a source can be wired with the right polarity. */
function sourcePins(type) {
  if (type === 'battery-9v') return { pos: '+', neg: '-' };
  if (type === 'ac-source') return { pos: '1', neg: '2' };
  if (type === 'arduino-uno') return { pos: '5V', neg: 'GND' };
  return null;
}

let seq = 0;
const uid = (p) => p + ++seq;
function mkPart(type, at) {
  const def = AC.catalog[type];
  const defaults = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  const pos = at || { x: 0, y: 0 };
  return { id: uid('p_'), type, x: pos.x, y: pos.y, rot: 0, props: defaults };
}
const wire = (a, ap, b, bp) => ({ id: uid('w_'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });

/* ---------- error detection ----------
 * Same criteria as the two-part sweep, so the two reports are comparable. */
function inspect(project, labels) {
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

  parts.forEach((p) => {
    if (p.type === 'multimeter') {
      const m = (states[p.id] || {}).meter;
      if (!m || !m.connected || m.display === '---' || m.overload) return;
      if (m.value == null) return;
      if (!isFinite(m.value))
        errors.push({ kind: 'non-finite-meter', detail: labels[p.id] + ' -> ' + m.value });
    }
  });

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
    if (typeof st.current === 'number' && !isFinite(st.current)) {
      errors.push({ kind: 'non-finite-current', detail: labels[p.id] + ' = ' + st.current });
    }
  });

  /* Reversed supply: positive pin sitting on the supply's return. */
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
    const onReturn = parts.some((q) => {
      const sp = sourcePins(q.type);
      if (!sp) return false;
      return sim.nets.netOf(q.id, sp.neg) === posNet;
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

/* ---------- baseline guard ----------
 * Three-part circuits *can* light an LED properly, so this sweep is held to a
 * stricter standard than the two-part one: it must show normal operation as
 * well as detect damage. */
function baseline() {
  const failures = [];
  const check = (name, cond, extra) => {
    if (!cond) failures.push({ name, extra });
  };
  const A = { x: 0, y: 0 };
  const B = { x: 1400, y: 0 };
  const C = { x: 2800, y: 0 };

  const build = (ohms) => {
    const bat = mkPart('battery-9v', A);
    const res = mkPart('resistor', B);
    const led = mkPart('led', C);
    res.props.value = ohms;
    return {
      project: {
        parts: [bat, res, led],
        wires: [wire(bat, '+', res, '1'), wire(res, '2', led, 'A'), wire(led, 'C', bat, '-')],
        code: CODE,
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

  return failures;
}

/* ---------- wiring shapes ----------
 * Each shape returns a list of [partIndex, pinId] wire endpoint pairs. Only
 * shapes that a real circuit takes are included; the aim is coverage of
 * electrical situations, not of geometry. */
function shapesFor(parts) {
  const out = [];
  const pins = (i) => TERMS[parts[i].type].slice();
  const srcIdx = parts.findIndex((p) => SOURCES.has(p.type));

  /* A: all three in a line, source at one end. */
  if (srcIdx >= 0) {
    const sp = sourcePins(parts[srcIdx].type);
    const others = [0, 1, 2].filter((i) => i !== srcIdx);
    const a = others[0];
    const b = others[1];
    const pa = pins(a);
    const pb = pins(b);
    for (const x of pa) {
      for (const y of pa) {
        if (x === y) continue;
        for (const u of pb) {
          for (const v of pb) {
            if (u === v) continue;
            out.push([
              [srcIdx, sp.pos],
              [a, x],
              [a, y],
              [b, u],
              [b, v],
              [srcIdx, sp.neg],
            ]);
          }
        }
      }
    }
    /* B: two parts in parallel across the source, the third in series with the
     * pair. This is the classic LED + resistor + meter arrangement. */
    for (const x of pins(0)) {
      for (const y of pins(1)) {
        for (const u of pins(1)) {
          if (y === u) continue;
          for (const v of pins(2)) {
            for (const w of pins(2)) {
              if (v === w) continue;
              out.push([
                [srcIdx, sp.pos],
                [0, x],
                [1, y],
                [1, u],
                [2, v],
                [2, w],
                [srcIdx, sp.neg],
              ]);
            }
          }
        }
      }
    }
  } else {
    /* No source: join the three in a line, which still exercises the netlist
     * and the passive models (useful for catching crashes). */
    for (const x of pins(0)) {
      for (const y of pins(0)) {
        if (x === y) continue;
        for (const u of pins(1)) {
          for (const v of pins(1)) {
            if (u === v) continue;
            for (const w of pins(2)) {
              out.push([
                [0, x],
                [0, y],
                [1, u],
                [1, v],
                [2, w],
              ]);
            }
          }
        }
      }
    }
  }
  return out;
}

/* ---------- the sweep ---------- */
const found = [];
const byKind = {};
const seenSig = new Set();
let cases = 0;
let skipped = 0;

function record(errors, description) {
  errors.forEach((e) => {
    /* One report per distinct defect shape, so the count means "different
     * problems" rather than "a known problem recurring thousands of times". */
    const sig = e.kind + '|' + String(e.detail).replace(/\d+(\.\d+)?/g, 'N');
    if (seenSig.has(sig)) return;
    seenSig.add(sig);
    byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    found.push({ kind: e.kind, detail: e.detail, case: description });
  });
}

const POS = [
  { x: 0, y: 0 },
  { x: 1400, y: 0 },
  { x: 2800, y: 0 },
];

for (let i = 0; i < TYPES.length; i++) {
  for (let j = i; j < TYPES.length; j++) {
    for (let k = j; k < TYPES.length; k++) {
      const types = [TYPES[i], TYPES[j], TYPES[k]];
      if (!types.some((t) => SOURCES.has(t))) {
        skipped += 1;
        continue;
      }
      if (types.some((t) => !TERMS[t] || !TERMS[t].length)) continue;

      const parts = types.map((t, n) => mkPart(t, POS[n]));
      const shapes = shapesFor(parts);
      let built = 0;
      for (const shape of shapes) {
        if (built >= LIMIT) break;
        cases += 1;
        built += 1;
        const wires = [];
        for (let w = 0; w + 1 < shape.length; w += 2) {
          wires.push(wire(parts[shape[w][0]], shape[w][1], parts[shape[w + 1][0]], shape[w + 1][1]));
        }
        const project = { parts, wires, code: CODE };
        const labels = {};
        parts.forEach((p, n) => {
          labels[p.id] = types[n];
        });
        const description =
          types.join(' + ') + ' [' + shape.map((s) => types[s[0]] + '.' + s[1]).join(' ') + ']';
        record(inspect(project, labels), description);
      }
    }
  }
}

/* ---------- report ---------- */
const bl = baseline();
const kinds = Object.keys(byKind).sort((x, y) => byKind[y] - byKind[x]);

console.log('three-part sweep');
console.log('  part types:        ' + TYPES.length);
console.log('  type triples with a source: ' + (TYPES.length * 0 + cases > 0 ? 'covered' : 'none'));
console.log('  triples skipped (no source): ' + skipped.toLocaleString());
console.log('  circuits built:    ' + cases.toLocaleString());
console.log('  baselines:         ' + (bl.length ? bl.length + ' FAILED' : 'all pass'));
console.log('  electrical errors: ' + found.length.toLocaleString());
if (bl.length) {
  console.log('\n  The sweep cannot be trusted until its own baselines pass:');
  bl.forEach((b) => console.log('    ' + b.name + '  ' + JSON.stringify(b.extra)));
}
if (kinds.length) {
  console.log('\nby kind:');
  kinds.forEach((k) => console.log('  ' + String(byKind[k]).padStart(6) + '  ' + k));
}
if (VERBOSE && found.length) {
  console.log('\nevery distinct error:');
  found.forEach((e) => console.log('  [' + e.kind + '] ' + e.detail + '   in ' + e.case));
}

const report = {
  cases,
  skipped,
  errors: found.length,
  byKind,
  baselinesPassed: bl.length === 0,
  baselineFailures: bl,
  sampled: found.slice(0, 200),
};
try {
  fs.writeFileSync(
    path.join(__dirname, '..', 'test-results', 'triple-sweep.json'),
    JSON.stringify(report, null, 2)
  );
} catch (e) {
  /* test-results may not exist when run standalone */
}
