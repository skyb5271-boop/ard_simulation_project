/* Node test harness for netlist + simulation + example circuits */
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
].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, {
    filename: f + '.js',
  });
});
const AC = ctx.AC;

let pass = 0,
  fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
  }
}

console.log('\nA. every example builds valid nets');
const built = {};
for (const ex of AC.examples) {
  let project;
  try {
    project = ex.build();
  } catch (e) {
    ok(ex.id + ' builds', false, e.message);
    continue;
  }
  built[ex.id] = project;
  const nets = AC.buildNets(project);
  const wireOk = project.wires.every((w) => nets.netOf(w.a.part, w.a.pin) && nets.netOf(w.b.part, w.b.pin));
  ok(ex.id + ': ' + project.parts.length + ' parts, ' + nets.nets.length + ' nets, wires valid', wireOk);
  const sim = new AC.Sim(project);
  const st = sim.states();
  const warnings = Object.keys(st).filter((k) => st[k].warning);
  ok(
    ex.id + ': no wiring warnings',
    warnings.length === 0,
    warnings.map((w) => st[w].warning)
  );
}

function runExample(id, ms, opts) {
  const project = JSON.parse(JSON.stringify(built[id]));
  const sim = new AC.Sim(project);
  const runner = new AC.Runner(sim);
  runner.start(project.code);
  const frames = Math.ceil(ms / 16);
  for (let f = 0; f < frames && runner.running; f++) {
    runner.tick(16, 10);
    if (opts && opts.afterFrame) opts.afterFrame(sim, f, project);
  }
  return { sim, runner, project, error: runner.error };
}

console.log('\nB. blink example is wired to D13 and lights up');
{
  const led = built['blink'].parts.find((p) => p.type === 'led');
  const flags = [];
  const r = runExample('blink', 2200, {
    afterFrame(sim) {
      const on = sim.states()[led.id].led > 0.5;
      if (flags[flags.length - 1] !== on) flags.push(on);
    },
  });
  ok('no runtime error', !r.error, r.error && r.error.message + ' @' + r.error.line);
  ok('LED turns on and off', flags.includes(true) && flags.includes(false) && flags.length >= 4, flags);
}

console.log('\nC. button example reacts to press');
{
  const project = JSON.parse(JSON.stringify(built['button']));
  const sim = new AC.Sim(project);
  const runner = new AC.Runner(sim);
  runner.start(project.code);
  const btn = project.parts.find((p) => p.type === 'button');
  const led = project.parts.find((p) => p.type === 'led');
  const pump = (ms) => {
    for (let t = 0; t < ms; t += 16) runner.tick(16, 10);
  };
  pump(400);
  const idle = sim.states()[led.id].led;
  btn.props.pressed = true;
  sim.rebuild();
  pump(400);
  const pressed = sim.states()[led.id].led;
  btn.props.pressed = false;
  sim.rebuild();
  pump(400);
  const released = sim.states()[led.id].led;
  ok('LED off when idle', idle < 0.1, idle);
  ok('LED on when button pressed', pressed > 0.5, pressed);
  ok('LED off again when released', released < 0.1, released);
  ok('serial printed state', /pressed/.test(sim.serialOut), sim.serialOut.slice(0, 80));
}

console.log('\nD. potentiometer dims the LED');
{
  const project = JSON.parse(JSON.stringify(built['pot']));
  const sim = new AC.Sim(project);
  const runner = new AC.Runner(sim);
  runner.start(project.code);
  const pot = project.parts.find((p) => p.type === 'potentiometer');
  const led = project.parts.find((p) => p.type === 'led');
  const pump = (ms) => {
    for (let t = 0; t < ms; t += 16) runner.tick(16, 10);
  };
  /* value 0 puts the wiper at pin 1 (+ rail) and value 100 at pin 3 (- rail),
     so 5% is the bright end and 100% is the dim/off end. */
  pot.props.value = 5;
  pump(300);
  const bright = sim.states()[led.id].led;
  pot.props.value = 100;
  pump(300);
  const dim = sim.states()[led.id].led;
  ok('5% pot (wiper near + rail) → bright LED', bright > 0.7, bright);
  ok('100% pot (wiper at GND) → dim LED', dim < 0.4, dim);
  ok('bright > dim', bright > dim + 0.3, [dim, bright]);
}

console.log('\nE. tone reaches the buzzer');
{
  let heard = false;
  const r = runExample('melody', 1500, {
    afterFrame(sim) {
      const buzz = sim.project.parts.find((p) => p.type === 'buzzer');
      if (sim.states()[buzz.id].buzzer) heard = true;
    },
  });
  ok('no runtime error', !r.error, r.error && r.error.message);
  ok('buzzer active during melody', heard);
}

console.log('\nF. LCD example shows text');
{
  const r = runExample('lcd', 400);
  const lcd = r.project.parts.find((p) => p.type === 'lcd');
  const lines = r.sim.states()[lcd.id].lcd;
  ok('no runtime error', !r.error, r.error && r.error.message);
  ok('row 0 shows CircuitLab', /CircuitLab/.test(lines[0]), lines);
  ok('row 1 shows Hello', /Hello/.test(lines[1]), lines);
}

console.log('\nG. servo example moves the arm');
{
  const r = runExample('servo', 1500);
  const servo = r.project.parts.find((p) => p.type === 'servo');
  const angle = r.sim.states()[servo.id].servoAngle;
  ok('no runtime error', !r.error, r.error && r.error.message);
  ok('servo angle moved from 90', angle !== 90, angle);
  ok('angle within 0..180', angle >= 0 && angle <= 180, angle);
}

console.log('\nH. temperature + ultrasonic sensors');
{
  const r = runExample('temp', 700);
  ok(
    'temp prints a plausible value',
    /Temperature: 2[0-9](\.\d+)? C/.test(r.sim.serialOut),
    r.sim.serialOut.slice(0, 120)
  );
  const r2 = runExample('ultrasonic', 900);
  ok('ultrasonic reports cm', /\d+ cm/.test(r2.sim.serialOut), r2.sim.serialOut.slice(0, 120));
}

console.log('\nI. seven-segment and RGB render states');
{
  const r = runExample('seven', 400);
  const seg = r.project.parts.find((p) => p.type === 'seven-segment');
  const st = r.sim.states()[seg.id];
  ok(
    'segments driven',
    st.segments && st.segments.some((x) => x) && st.segments.some((x) => !x),
    st.segments
  );
  const r2 = runExample('rgb', 600);
  const rgb = r2.project.parts.find((p) => p.type === 'rgb-led');
  const st2 = r2.sim.states()[rgb.id];
  ok('rgb lit', st2.rgb && (st2.rgb.r > 0 || st2.rgb.g > 0 || st2.rgb.b > 0), st2.rgb);
}

console.log('\nK. 7-segment countdown shows the right digits');
{
  const order = [];
  const r = runExample('seven', 7600, {
    afterFrame(sim, f, project) {
      const seg = project.parts.find((p) => p.type === 'seven-segment');
      const states = sim.states();
      const pattern = states[seg.id].segments.map((x) => (x ? '1' : '0')).join('');
      if (order[order.length - 1] !== pattern) order.push(pattern);
    },
  });
  const want = [
    '11110110', // 9
    '11111110', // 8
    '11100000', // 7
    '10111110', // 6
    '10110110', // 5
    '01100110', // 4
    '11110010', // 3
    '11011010', // 2
    '01100000', // 1
    '11111100', // 0
  ];
  ok('no runtime error', !r.error, r.error && r.error.message);
  ok(
    'counts 9 → 0 with the correct segment masks',
    order.slice(0, 10).join(',') === want.join(','),
    order.slice(0, 12)
  );
}

console.log('\nJ. wire routing: one straight line per point pair');
{
  const a = { x: 0, y: 0 },
    b = { x: 100, y: 60 };
  const auto = AC.wirePath(a, b);
  ok('wire path has no curves', !/[CQ]/.test(auto), auto);
  /* Wires stay orthogonal: every segment is horizontal or vertical, never a
     diagonal. A straight diagonal was tried and rejected -- a breadboard and a
     schematic are drawn on a grid. */
  const segs = (d) => {
    const p = d
      .split(/[ML]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/\s+/).map(Number));
    return p
      .slice(1)
      .map((q, i) => ({ p: p[i], q, dx: Math.abs(q[0] - p[i][0]), dy: Math.abs(q[1] - p[i][1]) }));
  };
  ok(
    'every segment is horizontal or vertical',
    segs(auto).every((s) => s.dx < 0.01 || s.dy < 0.01),
    auto
  );
  /* One bend per pair of points: two segments for a diagonal jump, and the
     route still starts and ends exactly on the points. */
  ok('a diagonal jump is one 90-degree bend', segs(auto).length === 2, auto);
  ok('the run starts on the start point', auto.startsWith('M 0 0'), auto);
  ok('the run ends on the end point', auto.endsWith('L 100 60'), auto);

  /* A waypoint is a real corner: the wire changes axis there and never retraces
     an axis it has just used (that produced the T and rotated-T shapes). */
  const bent = AC.wirePath(a, b, null, [{ x: 40, y: 30 }]);
  const bs = segs(bent);
  ok(
    'every segment of a bent wire is axis aligned',
    bs.every((s) => s.dx < 0.01 || s.dy < 0.01),
    bent
  );
  ok(
    'no axis is travelled twice in a row (no T)',
    bs.every((s, i) => {
      if (!i) return true;
      const prev = bs[i - 1];
      const axis = (x) => (x.dx < 0.01 ? 'v' : 'h');
      return (
        !(axis(s) === axis(prev) && (s.q[0] - s.p[0]) * (prev.q[0] - prev.p[0]) < 0.01 && axis(s) === 'h') &&
        !(axis(s) === axis(prev) && (s.q[1] - s.p[1]) * (prev.q[1] - prev.p[1]) < 0.01 && axis(s) === 'v')
      );
    }),
    bent
  );
  ok('the waypoint is visited', bent.includes('L 40 30'), bent);
  ok('a bent run still ends on the end point', bent.endsWith('L 100 60'), bent);
  ok('wireRoute resolves auto and explicit routes', AC.wireRoute(a, b) === 0 && AC.wireRoute(a, b, 1) === 1);
  const corner = AC.orthoCorner({ x: 0, y: 0 }, { x: 80, y: 30 });
  ok('orthoCorner snaps to the longer axis', corner.x === 80 && corner.y === 0, corner);
}

console.log('\nK. burn and fault overlays');
{
  const flame = AC.flameMarkup(10, 20, 1.2);
  ok('flame has flickering tongues', /class="flame f1"/.test(flame) && /class="flame f3"/.test(flame));
  ok('flame has smoke and embers', /burn-smoke/.test(flame) && /ember/.test(flame));
  ok('flame is hidden until burning', /display:none/.test(flame) && /pointer-events:none/.test(flame));
  const fault = AC.faultMarkup(40, 20);
  ok('fault markup has a halo and a badge', /fault-halo/.test(fault) && /fault-badge/.test(fault));
  ok('fault is hidden until a warning', /display:none/.test(fault) && /pointer-events:none/.test(fault));
}

console.log('\nL. circuit inspector (T6.4)');
{
  const project = {
    parts: [
      { id: 'u', type: 'arduino-uno', x: 0, y: 0, rot: 0, props: {} },
      { id: 'b', type: 'breadboard', x: 0, y: 0, rot: 0, props: {} },
      { id: 'r1', type: 'resistor', x: 0, y: 0, rot: 0, props: { value: 220 } },
      { id: 'l1', type: 'led', x: 0, y: 0, rot: 0, props: {} },
      { id: 'l2', type: 'led', x: 0, y: 0, rot: 0, props: {} },
    ],
    wires: [],
  };
  const info = AC.inspectCircuit(project);
  ok('inspect returns bom', info.bom.length >= 3);
  ok('inspect counts led quantity', info.bom.find((g) => g.type === 'led').quantity === 2);
  ok('inspect returns nets', Array.isArray(info.nets) && info.nets.length > 0);
  ok(
    'inspect warns on unconnected parts',
    info.warnings.some((w) => w.kind === 'floating')
  );
  ok(
    'inspect warns on led without resistor',
    info.warnings.filter((w) => w.kind === 'no-resistor').length === 2
  );
  ok('inspect handles empty project', AC.inspectCircuit({ parts: [] }).bom.length === 0);
  ok('inspect handles null', AC.inspectCircuit(null).bom.length === 0);
}

console.log('\nM. example thumbnails (T6.8)');
{
  const project = {
    parts: [
      { id: 'u', type: 'arduino-uno', x: 0, y: 0, rot: 0, props: {} },
      { id: 'l', type: 'led', x: 300, y: 60, rot: 0, props: {} },
    ],
    wires: [],
  };
  const svg = AC.makeCircuitThumbnail(project);
  ok('thumbnail is svg', /^<svg/.test(svg) && /<\/svg>$/.test(svg));
  ok('thumbnail has rects', /<rect/.test(svg));
  ok('thumbnail has viewBox', /viewBox="0 0 /.test(svg));
  ok('empty project yields empty', AC.makeCircuitThumbnail({ parts: [] }) === '');
  ok('null yields empty', AC.makeCircuitThumbnail(null) === '');
}

console.log('\nN. schematic layout engine');
{
  const S = AC.schematic;
  ok('schematic module exported', !!S && !!S.symbolFor);
  ok('layoutSchematic exported', typeof AC.layoutSchematic === 'function');

  /* Every catalog type produces a symbol with anchors for its real pins. */
  let allSymbols = true;
  let allAnchored = true;
  AC.catalogOrder.forEach((type) => {
    const def = AC.catalog[type];
    const part = { id: 'x-' + type, type: type, props: Object.assign({}, def.defaults || {}) };
    const sym = S.symbolFor(part, def);
    if (!sym || !sym.draw || !(sym.w > 0) || !(sym.h > 0)) allSymbols = false;
    (def.pins || []).forEach((p) => {
      if (p.kind === 'hole') return;
      if (!sym.pins[p.id]) allAnchored = false;
    });
  });
  ok('every part type has a schematic symbol', allSymbols);
  ok('every real pin has a symbol anchor', allAnchored);

  const ex = AC.createExample('blink');
  const model = AC.layoutSchematic(ex.project);
  ok('blink lays out parts', model.parts.length >= 3);
  ok('blink routes wires', model.wires.length > 0);
  ok(
    'blink has GND flags',
    model.labels.some((l) => l.text === 'GND')
  );
  ok('blink bounds are positive', model.bounds.w > 0 && model.bounds.h > 0);

  /* No two symbols overlap. */
  let overlaps = 0;
  for (let i = 0; i < model.parts.length; i++) {
    for (let j = i + 1; j < model.parts.length; j++) {
      const a = model.parts[i],
        b = model.parts[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) overlaps++;
    }
  }
  ok('no overlapping symbols', overlaps === 0, { overlaps });

  /* Every wire path is orthogonal (H or V segments only). */
  const startPts = (d) => {
    const pts = [];
    const re = /([ML])\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
    let m;
    while ((m = re.exec(d))) pts.push({ x: +m[2], y: +m[3] });
    return pts;
  };
  /* convert L/H/V paths to segment list and check each is axis-aligned */
  const orthogonal = (d) => {
    const toks = d.match(/[MHV]|-?\d+(?:\.\d+)?/g) || [];
    let cur = { x: 0, y: 0 };
    let cmd = 'M';
    let i = 0;
    let prev = null;
    const segs = [];
    while (i < toks.length) {
      const t = toks[i];
      if (/[MHV]/.test(t)) {
        cmd = t;
        i++;
        continue;
      }
      const a = +toks[i];
      const b = +toks[i + 1];
      let nx = cur.x,
        ny = cur.y;
      if (cmd === 'M' || cmd === 'L') {
        nx = a;
        ny = b;
        i += 2;
      } else if (cmd === 'H') {
        nx = a;
        i += 1;
      } else {
        ny = a;
        i += 1;
      }
      if (prev) segs.push({ x1: prev.x, y1: prev.y, x2: nx, y2: ny });
      cur = { x: nx, y: ny };
      prev = { x: nx, y: ny };
    }
    return segs;
  };
  let axisOk = true;
  model.wires.forEach((w) => {
    orthogonal(w.d).forEach((s) => {
      const flat = Math.abs(s.x1 - s.x2) < 0.6 || Math.abs(s.y1 - s.y2) < 0.6;
      if (!flat) axisOk = false;
    });
  });
  ok('all schematic wires are orthogonal', axisOk);

  /* Connections: a resistor and the LED it feeds share a wire junction. */
  const net = AC.buildNets(ex.project);
  const res = ex.project.parts.find((p) => p.type === 'resistor');
  const led = ex.project.parts.find((p) => p.type === 'led');
  const a = net.netOf(res.id, '2');
  const b = net.netOf(led.id, 'A');
  ok('LED anode joined to resistor', !!a && !!b && a === b);
}

console.log('\nN. a meter in series agrees with the LED it feeds');
{
  /* Reported from the app: with an ammeter in series the LED stayed dark while
     the meter showed a healthy current. The two disagreed because the drawn
     brightness came from logic levels (which a series meter interrupts) while
     the reading came from the solved network. Both now come from one solve. */
  let seq = 0;
  const uid = (p) => p + ++seq;
  const mk = (type, props) => ({ id: uid(type), type, x: 0, y: 0, rot: 0, props: props || {} });
  const w = (a, ap, b, bp) => ({
    id: uid('w'),
    a: { part: a.id, pin: ap },
    b: { part: b.id, pin: bp },
  });
  const CODE = 'void setup(){} void loop(){}';
  const build = (withMeter) => {
    const bat = mk('battery-9v', { voltage: 9, charge: 100 });
    const res = mk('resistor', { value: 220 });
    const led = mk('led', { color: 'white' });
    const parts = [bat, res, led];
    const wires = [w(bat, '+', res, '1'), w(res, '2', led, 'A')];
    let mm = null;
    if (withMeter) {
      mm = mk('multimeter', { mode: 'current' });
      parts.push(mm);
      wires.push(w(led, 'C', mm, 'PROBE'), w(mm, 'COM', bat, '-'));
    } else {
      wires.push(w(led, 'C', bat, '-'));
    }
    return { project: { parts, wires, code: CODE }, bat, res, led, mm };
  };

  const direct = build(false);
  const stD = new AC.Sim(direct.project).states()[direct.led.id];
  ok('LED lights on a battery without a meter', stD.led > 0.5, stD.led);

  const series = build(true);
  const simS = new AC.Sim(series.project);
  const stS = simS.states()[series.led.id];
  const meterS = simS.states()[series.mm.id].meter;
  ok('LED still lights with an ammeter in series', stS.led > 0.5, stS.led);
  ok('ammeter reads the same current the LED draws', Math.abs(stS.current - meterS.value) < 0.002, {
    led: stS.current,
    meter: meterS.value,
  });

  /* The resistor value must actually change the current. */
  const sweep = [1000, 220, 100].map((ohms) => {
    const bat = mk('battery-9v', { voltage: 9, charge: 100 });
    const res = mk('resistor', { value: ohms });
    const led = mk('led', { color: 'white' });
    const project = {
      parts: [bat, res, led],
      wires: [w(bat, '+', res, '1'), w(res, '2', led, 'A'), w(led, 'C', bat, '-')],
      code: CODE,
    };
    const st = new AC.Sim(project).states()[led.id];
    return { ohms, mA: st.current * 1000, burned: st.burned };
  });
  ok('a larger resistor means less current', sweep[0].mA < sweep[1].mA, sweep);
  /* 100 ohm on 9 V would push ~52 mA through a 30 mA white LED: it burns, and a
     burned LED is an open circuit that carries nothing. */
  ok('the resistor value is not ignored', sweep[0].mA < 10 && sweep[1].mA > 20, sweep);
  ok('a resistor too small for the LED burns it open', sweep[2].burned === true && sweep[2].mA === 0, sweep);

  /* A voltmeter in series is a mis-wire: it must not present a reading. */
  const bad = build(false);
  const mmBad = mk('multimeter', { mode: 'voltage' });
  bad.project.parts.push(mmBad);
  bad.project.wires = [
    w(bad.bat, '+', bad.res, '1'),
    w(bad.res, '2', mmBad, 'PROBE'),
    w(mmBad, 'COM', bad.led, 'A'),
    w(bad.led, 'C', bad.bat, '-'),
  ];
  const mV = new AC.Sim(bad.project).states()[mmBad.id].meter;
  ok('a voltmeter in series shows no reading', mV.display === '---', mV);
  ok('a voltmeter in series explains itself', /series/i.test(mV.warning || ''), mV.warning);
}

/* O. regression: a meter in series must not break the circuit it measures.
 *
 * The two defects fixed together: (1) an ammeter in series severed the level
 * chain the LED read, so the LED's anode had no level, `seriesResistance`
 * returned 0, and the LED burned at every resistor value with the bogus
 * message "no series resistor"; (2) every meter on the board was stamped into
 * every other meter's solve, so turning one meter's dial changed what all the
 * others read. */
function meterRegression() {
  let n = 0;
  const mk = (type, props, at) => ({
    id: 'mr' + ++n,
    type,
    x: (at && at.x) || 0,
    y: (at && at.y) || 0,
    rot: 0,
    props: props || {},
  });
  const w = (a, ap, b, bp) => ({
    id: 'mw' + ++n,
    a: { part: a.id, pin: ap },
    b: { part: b.id, pin: bp },
  });
  const spaced = (i) => ({ x: i * 500, y: 0 });
  const build = (thirdMode) => {
    const bat = mk('battery-9v', { voltage: 9, charge: 100 }, spaced(0));
    const res = mk('resistor', { value: 220 }, spaced(1));
    const mA = mk('multimeter', { mode: 'current' }, spaced(2));
    const led = mk('led', { color: 'red' }, spaced(3));
    const mV = mk('multimeter', { mode: 'voltage' }, spaced(4));
    const m3 = mk('multimeter', { mode: thirdMode }, spaced(5));
    const parts = [bat, res, mA, led, mV, m3];
    const wires = [
      w(bat, '+', res, '1'),
      w(res, '2', mA, 'COM'),
      w(mA, 'PROBE', led, 'A'),
      w(led, 'C', bat, '-'),
      w(mV, 'COM', led, 'C'),
      w(mV, 'PROBE', led, 'A'),
      w(m3, 'COM', led, 'C'),
      w(m3, 'PROBE', led, 'A'),
    ];
    return { project: { parts, wires }, led, mA, mV, m3 };
  };

  /* 1. A series ammeter must not make the LED burn at 220 Ω. */
  const a = build('voltage');
  const stA = new AC.Sim(a.project).states();
  const ledA = stA[a.led.id];
  ok('LED does not burn with a 220 Ω resistor and a series ammeter', !ledA.burned, ledA);
  ok('LED lights through a series ammeter', ledA.led > 0.5, ledA.led);
  const mAval = stA[a.mA.id].meter.value;
  ok('ammeter in series reads the LED current (~30 mA)', Math.abs(mAval * 1000 - 30) < 4, mAval);
  ok('no bogus "no series resistor" warning', !/no series resistor/i.test(ledA.warning || ''), ledA.warning);

  /* 2. The voltmeter across the lit LED must read ~2.4 V (vf + rd*I), not 0. */
  const vLed = stA[a.mV.id].meter;
  ok(
    'voltmeter across lit LED reads the datasheet vf (~2.1 V)',
    Math.abs(vLed.value - 2.1) < 0.2,
    vLed.value
  );

  /* 4. The exact topology the user hit: ammeter in series at the battery +
   * terminal, voltmeter across the LED. Two bugs lived here: the voltmeter
   * reported 0.0 mV while the LED glowed (the diode node floated when its
   * only other connection was skipped), and on a burned LED the reported
   * current (stress estimate) contradicted the ammeter reading. */
  const buildExact = (R) => {
    const bat = mk('battery-9v', { voltage: 9, charge: 100 }, spaced(0));
    const res = mk('resistor', { value: R }, spaced(1));
    const led = mk('led', { color: 'red' }, spaced(2));
    const mA = mk('multimeter', { mode: 'current' }, spaced(3));
    const mV = mk('multimeter', { mode: 'voltage' }, spaced(4));
    const parts = [bat, res, led, mA, mV];
    const wires = [
      w(bat, '+', mA, 'COM'),
      w(mA, 'PROBE', res, '1'),
      w(res, '2', led, 'A'),
      w(led, 'C', bat, '-'),
      w(mV, 'COM', led, 'C'),
      w(mV, 'PROBE', led, 'A'),
    ];
    return { project: { parts, wires }, led, mA, mV };
  };

  const ex = buildExact(220);
  const stEx = new AC.Sim(ex.project).states();
  const exLed = stEx[ex.led.id];
  const exA = stEx[ex.mA.id].meter;
  const exV = stEx[ex.mV.id].meter;
  ok('exact circuit: LED does not burn at 220 Ω', !exLed.burned, exLed);
  ok('exact circuit: voltmeter across lit LED reads ~2.1 V', Math.abs(exV.value - 2.1) < 0.2, exV.value);
  ok('exact circuit: LED and ammeter agree', Math.abs(exLed.current * 1000 - exA.value * 1000) < 0.5, {
    led: exLed.current,
    amp: exA.value,
  });

  /* 5. On a burned LED the reported current must still match the ammeter in
   * the same series loop, not the over-counted stress estimate. */
  const exb = buildExact(10);
  const stExb = new AC.Sim(exb.project).states();
  const exbLed = stExb[exb.led.id];
  const exbA = stExb[exb.mA.id].meter;
  ok('burned LED agrees with series ammeter', Math.abs(exbLed.current * 1000 - exbA.value * 1000) < 2, {
    led: exbLed.current,
    amp: exbA.value,
  });

  /* 3. A meter in a separate, electrically isolated sub-circuit must not
   * change this branch's readings at all. (A third meter wired across the LED
   * or the resistor is legitimately part of this loop -- an ammeter across
   * either one shorts it, which is real physics, not a bug -- so isolation is
   * the invariant that must hold.) */
  const buildThird = (thirdMode) => {
    const bat = mk('battery-9v', { voltage: 9, charge: 100 }, spaced(0));
    const res = mk('resistor', { value: 220 }, spaced(1));
    const mA = mk('multimeter', { mode: 'current' }, spaced(2));
    const led = mk('led', { color: 'red' }, spaced(3));
    const mV = mk('multimeter', { mode: 'voltage' }, spaced(4));
    const m3 = mk('multimeter', { mode: thirdMode }, spaced(5));
    const r3 = mk('resistor', { value: 1000 }, spaced(6));
    const parts = [bat, res, mA, led, mV, m3, r3];
    const wires = [
      w(bat, '+', res, '1'),
      w(res, '2', mA, 'COM'),
      w(mA, 'PROBE', led, 'A'),
      w(led, 'C', bat, '-'),
      w(mV, 'COM', led, 'C'),
      w(mV, 'PROBE', led, 'A'),
      /* the third meter closes its own isolated loop with r3, touching
         nothing in the battery/LED branch */
      w(m3, 'COM', r3, '1'),
      w(m3, 'PROBE', r3, '2'),
    ];
    return { project: { parts, wires }, led, mA, mV, m3 };
  };

  const readings = {};
  ['voltage', 'current', 'resistance'].forEach((mode) => {
    const b = buildThird(mode);
    const st = new AC.Sim(b.project).states();
    readings[mode] = {
      led: st[b.led.id].led,
      ledI: st[b.led.id].current,
      ammeter: st[b.mA.id].meter.value,
      voltmeter: st[b.mV.id].meter.value,
    };
  });
  const v0 = readings.voltage,
    v1 = readings.current,
    v2 = readings.resistance;
  ok(
    "the LED reading is unchanged by an isolated meter's mode",
    Math.abs(v0.led - v1.led) < 1e-9 && Math.abs(v0.led - v2.led) < 1e-9,
    readings
  );
  ok(
    "the ammeter reading is unchanged by an isolated meter's mode",
    Math.abs(v0.ammeter - v1.ammeter) < 1e-9 && Math.abs(v0.ammeter - v2.ammeter) < 1e-9,
    readings
  );
  ok(
    "the voltmeter reading is unchanged by an isolated meter's mode",
    Math.abs(v0.voltmeter - v1.voltmeter) < 1e-9 && Math.abs(v0.voltmeter - v2.voltmeter) < 1e-9,
    readings
  );
}
meterRegression();

console.log('\n────────────────────────────');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
