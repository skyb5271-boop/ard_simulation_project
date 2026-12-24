/* Component behaviour tests: each catalog part against Arduino semantics.
   Run with: node tests/components-test.js */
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
  'parts-art',
  'lexer',
  'parser',
  'runtime',
  'catalog',
  'netlist',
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
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    console.log('  \u2717 ' + name + (extra !== undefined ? '  \u2192 ' + JSON.stringify(extra) : ''));
  }
}
function near(name, got, want, tol, extra) {
  ok(name, Math.abs(got - want) <= (tol == null ? 1 : tol), extra === undefined ? { got, want } : extra);
}

/* ---------------------------------------------------------------- helpers */
let nextId = 0;
function blank() {
  return { name: 'test', code: '', parts: [], wires: [] };
}
function add(p, type, x, y, props, rot) {
  const def = AC.catalog[type];
  const part = {
    id: 'p' + ++nextId,
    type,
    x: x,
    y: y,
    rot: rot || 0,
    props: Object.assign({}, def.defaults || {}, props || {}),
  };
  p.parts.push(part);
  return part;
}
function link(p, a, ap, b, bp) {
  p.wires.push({ id: 'w' + ++nextId, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
}

const OUT = AC.MODE_OUTPUT,
  IN = AC.MODE_INPUT,
  PULL = AC.MODE_PULLUP;

/* An Uno on the left, room for four 590px-wide free-standing parts. */
function rig() {
  const p = blank();
  p.uno = add(p, 'arduino-uno', 0, 0);
  return p;
}

/* ---------------------------------------------------------------- the tests */

console.log('\nA. LED');
{
  const p = rig();
  const r = add(p, 'resistor', 700, 0, { value: 220 });
  const led = add(p, 'led', 1400, 0, { color: 'green' });
  link(p, p.uno, 'D9', r, '1');
  link(p, r, '2', led, 'A');
  link(p, led, 'C', p.uno, 'GND');
  const sim = new AC.Sim(p);
  sim.setPinMode('D9', OUT);
  sim.writeDigital('D9', 1);
  ok('HIGH lights the LED', sim.states()[led.id].led > 0.7, sim.states()[led.id]);
  sim.writeDigital('D9', 0);
  ok('LOW turns it off', sim.states()[led.id].led === 0);
  sim.writeAnalog('D9', 128);
  const half = sim.states()[led.id].led;
  ok('analogWrite dims it', half > 0.35 && half < 0.85, half);
  ok('no warning in a correct circuit', !sim.states()[led.id].warning, sim.states()[led.id].warning);

  const pDim = rig();
  const rDim = add(pDim, 'resistor', 700, 0, { value: 10000 });
  const ledDim = add(pDim, 'led', 1400, 0);
  link(pDim, pDim.uno, 'D9', rDim, '1');
  link(pDim, rDim, '2', ledDim, 'A');
  link(pDim, ledDim, 'C', pDim.uno, 'GND');
  const simDim = new AC.Sim(pDim);
  simDim.setPinMode('D9', OUT);
  simDim.writeDigital('D9', 1);
  const dim = simDim.states()[ledDim.id].led;
  ok('a large series resistor dims the LED', dim > 0 && dim < 0.3, dim);

  const p2 = rig();
  const led2 = add(p2, 'led', 700, 0);
  link(p2, p2.uno, 'D13', led2, 'A');
  link(p2, led2, 'C', p2.uno, 'GND');
  const sim2 = new AC.Sim(p2);
  sim2.writeDigital('D13', 1);
  ok('missing series resistor burns the LED', sim2.states()[led2.id].burned === true, sim2.states()[led2.id]);
  ok('burned LED warns', /burned/i.test(sim2.states()[led2.id].warning), sim2.states()[led2.id].warning);
  ok('burned LED goes dark', sim2.states()[led2.id].led === 0, sim2.states()[led2.id]);

  const p3 = rig();
  const led3 = add(p3, 'led', 700, 0);
  link(p3, p3.uno, '5V', led3, 'C');
  link(p3, led3, 'A', p3.uno, 'GND');
  const sim3 = new AC.Sim(p3);
  ok('reversed LED stays dark', sim3.states()[led3.id].led === 0);
  ok('reversed LED warns', /backwards/.test(sim3.states()[led3.id].warning), sim3.states()[led3.id].warning);

  const red = AC.ledSpec('red');
  const blue = AC.ledSpec('blue');
  const custom = AC.ledSpec('#245cff');
  const teal = AC.ledSpec('#14b8a6');
  ok('red LED Vf is 1.8 V', red.vf === 1.8, red);
  ok('red LED wavelength is 645 nm', red.wavelength === 645, red);
  ok('blue LED Vf is higher than red', blue.vf > red.vf, { red: red.vf, blue: blue.vf });
  ok('preset hex maps to the named colour', custom.label === 'Blue' && custom.vf === blue.vf, custom);
  ok('custom hue gets a forward voltage', teal.vf >= 1.5 && teal.vf <= 3.4 && teal.custom === true, teal);
  ok('custom hue reports a wavelength or broadband', teal.wavelength === 0 || teal.wavelength >= 430, teal);
}

console.log('\nB. pushbutton');
{
  const p = rig();
  const b = add(p, 'button', 700, 0);
  link(p, p.uno, 'D2', b, '1');
  link(p, b, '3', p.uno, 'GND');
  const sim = new AC.Sim(p);
  sim.setPinMode('D2', PULL);
  ok('unpressed reads HIGH (pull-up)', sim.readDigital('D2') === 1);
  b.props.pressed = true;
  sim.rebuild();
  ok('pressed reads LOW', sim.readDigital('D2') === 0);
  const nets = sim.nets;
  ok(
    'same-side legs are permanently joined',
    nets.netOf(b.id, '1') === nets.netOf(b.id, '2') && nets.netOf(b.id, '3') === nets.netOf(b.id, '4')
  );
  ok('pressing joins the two sides', nets.netOf(b.id, '1') === nets.netOf(b.id, '3'));
  b.props.pressed = false;
  sim.rebuild();
  const nets2 = sim.nets;
  ok('released breaks the contact', nets2.netOf(b.id, '1') !== nets2.netOf(b.id, '3'));
  sim.setPinMode('D2', IN);
  ok('floating input reads LOW', sim.readDigital('D2') === 0);
}

console.log('\nC. potentiometer');
{
  const p = rig();
  const pot = add(p, 'potentiometer', 700, 0, { value: 50 });
  link(p, p.uno, '5V', pot, '1');
  link(p, p.uno, 'GND', pot, '3');
  link(p, pot, '2', p.uno, 'A0');
  const sim = new AC.Sim(p);
  pot.props.value = 0;
  near('0 % wiper (at pin 1 / 5 V) reads full scale', sim.readAnalog(0), 1023, 2);
  pot.props.value = 50;
  near('50 % wiper reads mid-scale', sim.readAnalog(0), 512, 4);
  pot.props.value = 100;
  near('100 % wiper (at pin 3 / GND) reads 0', sim.readAnalog(0), 0, 1);

  /* flipped ends: the reading must follow the physical divider */
  const p2 = rig();
  const pot2 = add(p2, 'potentiometer', 700, 0, { value: 0 });
  link(p2, p2.uno, 'GND', pot2, '1');
  link(p2, p2.uno, '5V', pot2, '3');
  link(p2, pot2, '2', p2.uno, 'A0');
  const sim2 = new AC.Sim(p2);
  near('flipped ends invert 0 %', sim2.readAnalog(0), 0, 2);
  pot2.props.value = 100;
  near('flipped ends invert 100 %', sim2.readAnalog(0), 1023, 2);

  /* the knob graphic follows the property */
  const part = pot;
  const el = {
    q: null,
    querySelector() {
      return el.q;
    },
  };
  el.q = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  AC.catalog.potentiometer.update(el, part, {});
  const t = el.q.attrs.transform;
  ok(
    'knob rotates across its sweep',
    t === 'rotate(-135 123.56896 163.419)' || /rotate\(-?[\d.]+ /.test(t),
    t
  );
  part.props.value = 100;
  AC.catalog.potentiometer.update(el, part, {});
  ok('knob reaches +135 at 100 %', /rotate\(135 /.test(el.q.attrs.transform), el.q.attrs.transform);
}

console.log('\nD. photoresistor');
{
  const p = rig();
  const ldr = add(p, 'photoresistor', 700, 0, { light: 100 });
  const r = add(p, 'resistor', 1400, 0, { value: 10000 });
  link(p, p.uno, '5V', ldr, '1');
  link(p, ldr, '2', p.uno, 'A0');
  link(p, p.uno, 'A0', r, '1');
  link(p, r, '2', p.uno, 'GND');
  const sim = new AC.Sim(p);
  const bright = sim.readAnalog(0);
  ok('bright light reads high', bright > 850 && bright < 1023, bright);
  ldr.props.light = 0;
  const dark = sim.readAnalog(0);
  ok('dark reads low', dark < 60, dark);

  /* A smaller fixed resistor pulls the node lower, so the same light reads
     a clearly different value — the divider now matters. */
  ldr.props.light = 50;
  const midFixed = sim.readAnalog(0);
  r.props.value = 1000;
  sim.rebuild();
  const smallFixed = sim.readAnalog(0);
  ok('fixed resistor value changes the LDR reading', smallFixed < midFixed - 50, { midFixed, smallFixed });

  /* LDR to ground with the fixed resistor to 5 V: the response inverts */
  const p2 = rig();
  const ldr2 = add(p2, 'photoresistor', 700, 0, { light: 100 });
  const r2 = add(p2, 'resistor', 1400, 0, { value: 10000 });
  link(p2, p2.uno, 'GND', ldr2, '1');
  link(p2, ldr2, '2', p2.uno, 'A0');
  link(p2, p2.uno, 'A0', r2, '1');
  link(p2, r2, '2', p2.uno, '5V');
  const sim2 = new AC.Sim(p2);
  const invBright = sim2.readAnalog(0);
  ok('inverted divider reads low in bright light', invBright < 150, invBright);
  ldr2.props.light = 0;
  const invDark = sim2.readAnalog(0);
  ok('inverted divider reads high in the dark', invDark > 850, invDark);
}

console.log('\nE. TMP36');
{
  const p = rig();
  const t = add(p, 'tmp36', 700, 0, { temp: 25 });
  link(p, p.uno, '5V', t, 'VCC');
  link(p, p.uno, 'GND', t, 'GND');
  link(p, t, 'VOUT', p.uno, 'A0');
  const sim = new AC.Sim(p);
  near('25 °C → 0.75 V', sim.readAnalog(0), 153, 2);
  t.props.temp = 0;
  near('0 °C → 0.50 V', sim.readAnalog(0), 102, 2);
  t.props.temp = 60;
  near('60 °C → 1.10 V', sim.readAnalog(0), 225, 2);
  t.props.temp = -10;
  near('-10 °C → 0.40 V', sim.readAnalog(0), 82, 2);
}

console.log('\nF. servo');
{
  const p = rig();
  const s = add(p, 'servo', 700, 0);
  link(p, p.uno, '5V', s, 'V');
  link(p, p.uno, 'GND', s, 'G');
  link(p, s, 'S', p.uno, 'D9');
  const sim = new AC.Sim(p);
  const rt = new AC.Runtime(sim);
  const servo = rt.makeServo();
  rt.callMethod(servo, 'attach', [9], 1);
  ok('attach() finds the servo on D9', servo.partId === s.id, servo.partId);
  rt.callMethod(servo, 'write', [0], 1);
  ok('write(0) reaches the servo', sim.states()[s.id].servoAngle === 0, sim.states()[s.id]);
  rt.callMethod(servo, 'write', [45], 1);
  ok('write(45) reaches the servo', sim.states()[s.id].servoAngle === 45);
  ok('read() reports the angle', rt.callMethod(servo, 'read', [], 1) === 45);
  rt.callMethod(servo, 'write', [400], 1);
  ok('write clamps to 180', sim.states()[s.id].servoAngle === 180);
  /* Pulling the supply stops the motor from holding its position. */
  p.wires = p.wires.filter(
    (w) => !(w.a.part === s.id && w.a.pin === 'V') && !(w.b.part === s.id && w.b.pin === 'V')
  );
  sim.rebuild();
  rt.callMethod(servo, 'write', [90], 1);
  ok(
    'servo stops responding when its supply is removed',
    sim.states()[s.id].servoAngle === 180,
    sim.states()[s.id].servoAngle
  );

  const p2 = rig();
  const s2 = add(p2, 'servo', 700, 0);
  link(p2, p2.uno, '5V', s2, 'V');
  link(p2, p2.uno, 'GND', s2, 'G');
  link(p2, s2, 'S', p2.uno, 'D5');
  const sim2 = new AC.Sim(p2);
  const rt2 = new AC.Runtime(sim2);
  const servo2 = rt2.makeServo();
  rt2.callMethod(servo2, 'attach', [9], 1);
  ok('unattached pin leaves the servo alone', servo2.partId == null, servo2.partId);
  rt2.callMethod(servo2, 'write', [10], 1);
  ok('unattached write does nothing', sim2.states()[s2.id].servoAngle === 90, sim2.states()[s2.id]);
}

console.log('\nG. piezo buzzer');
{
  const p = rig();
  const b = add(p, 'buzzer', 700, 0);
  link(p, b, '1', p.uno, 'GND');
  link(p, b, '2', p.uno, 'D8');
  const sim = new AC.Sim(p);
  sim.tone('D8', 440);
  ok('tone() starts the buzzer', sim.states()[b.id].buzzer === true);
  sim.noTone('D8');
  ok('noTone() stops it', sim.states()[b.id].buzzer === false);
  sim.tone('D8', 440, 100);
  sim.update(50);
  ok('timed tone still running at 50 ms', sim.states()[b.id].buzzer === true);
  sim.update(60);
  ok('timed tone stops after its duration', sim.states()[b.id].buzzer === false);
  sim.tone('D8', 440);
  sim.tone('D13', 440);
  ok('tone on an unwired pin is silent', sim.states()[b.id].buzzer === true);
  sim.noTone('D13');
  ok('noTone on an unwired pin keeps the tone', sim.states()[b.id].buzzer === true);
  sim.noTone('D8');
  ok('noTone on the wired pin stops it', sim.states()[b.id].buzzer === false);
  sim.tone('D13', 440);
  ok('tone on an unwired pin does not start the buzzer', sim.states()[b.id].buzzer === false);
}

console.log('\nH. seven-segment');
{
  const p = rig();
  const seg = add(p, 'seven-segment', 700, 0);
  const segPins = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
  const unoPins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
  segPins.forEach((name, i) => link(p, seg, name, p.uno, unoPins[i]));
  link(p, seg, 'com', p.uno, 'GND');
  const sim = new AC.Sim(p);
  segPins.forEach((name, i) => {
    sim.setPinMode(unoPins[i], OUT);
    sim.writeDigital(unoPins[i], 0);
  });
  const digits = {
    0: 'abcdef',
    1: 'bc',
    2: 'abged',
    3: 'abcdg',
    4: 'fgbc',
    5: 'afgcd',
    6: 'afgecd',
    7: 'abc',
    8: 'abcdefg',
    9: 'abcdfg',
  };
  let allOk = true;
  const seen = {};
  Object.keys(digits).forEach((digit) => {
    const lit = digits[digit];
    segPins.forEach((name, i) => sim.writeDigital(unoPins[i], lit.indexOf(name) >= 0 ? 1 : 0));
    const got = sim.states()[seg.id].segments;
    const want = segPins.map((n) => lit.indexOf(n) >= 0);
    seen[digit] = got.map((v) => (v ? 1 : 0)).join('');
    if (got.join(',') !== want.join(',')) allOk = false;
  });
  ok('digits 0–9 decode correctly', allOk, seen);

  /* common anode: the same segment is lit by driving it LOW */
  const p2 = rig();
  const seg2 = add(p2, 'seven-segment', 700, 0);
  link(p2, seg2, 'a', p2.uno, 'D2');
  link(p2, seg2, 'com', p2.uno, '5V');
  const sim2 = new AC.Sim(p2);
  sim2.setPinMode('D2', OUT);
  sim2.writeDigital('D2', 0);
  ok(
    'common-anode segment lights on LOW',
    sim2.states()[seg2.id].segments[0] === true,
    sim2.states()[seg2.id]
  );
  sim2.writeDigital('D2', 1);
  ok('common-anode segment off on HIGH', sim2.states()[seg2.id].segments[0] === false);
}

console.log('\nI. RGB LED');
{
  const p = rig();
  const rr = add(p, 'resistor', 700, 0, { value: 220 });
  const rg = add(p, 'resistor', 700, 60, { value: 220 });
  const rb = add(p, 'resistor', 700, 120, { value: 220 });
  const rgb = add(p, 'rgb-led', 1400, 0);
  link(p, rgb, 'C', p.uno, 'GND');
  link(p, p.uno, 'D9', rr, '1');
  link(p, rr, '2', rgb, 'R');
  link(p, p.uno, 'D10', rg, '1');
  link(p, rg, '2', rgb, 'G');
  link(p, p.uno, 'D11', rb, '1');
  link(p, rb, '2', rgb, 'B');
  const sim = new AC.Sim(p);
  ['D9', 'D10', 'D11'].forEach((pin) => sim.setPinMode(pin, OUT));
  sim.writeDigital('D9', 1);
  ok('red channel lights', sim.states()[rgb.id].rgb.r > 0.45);
  ok('green and blue stay off', sim.states()[rgb.id].rgb.g === 0 && sim.states()[rgb.id].rgb.b === 0);
  sim.writeAnalog('D10', 128);
  ok(
    'green channel is partial on PWM',
    sim.states()[rgb.id].rgb.g > 0.25 && sim.states()[rgb.id].rgb.g < 0.9
  );
  sim.writeDigital('D9', 0);
  sim.writeDigital('D10', 0);
  sim.writeDigital('D11', 1);
  ok('blue channel lights', sim.states()[rgb.id].rgb.b > 0.45 && sim.states()[rgb.id].rgb.r === 0);
}

console.log('\nJ. LCD 16x2');
{
  const p = rig();
  const lcd = add(p, 'lcd', 700, 0);
  link(p, lcd, 'VSS', p.uno, 'GND');
  link(p, lcd, 'VDD', p.uno, '5V');
  link(p, lcd, 'RS', p.uno, 'D12');
  link(p, lcd, 'E', p.uno, 'D11');
  link(p, lcd, 'D4', p.uno, 'D5');
  link(p, lcd, 'D5', p.uno, 'D4');
  link(p, lcd, 'D6', p.uno, 'D3');
  link(p, lcd, 'D7', p.uno, 'D2');
  link(p, lcd, 'A', p.uno, '5V');
  link(p, lcd, 'K', p.uno, 'GND');
  const sim = new AC.Sim(p);
  const rt = new AC.Runtime(sim);
  const dev = rt.makeLCD([12, 11, 5, 4, 3, 2]);
  rt.callMethod(dev, 'begin', [16, 2], 1);
  ok('begin() binds the wired LCD', dev.partId === lcd.id, dev.partId);
  rt.callMethod(dev, 'print', ['CircuitLab'], 1);
  ok('print() writes row 0', /^CircuitLab\s*$/.test(sim.states()[lcd.id].lcd[0]), sim.states()[lcd.id].lcd);
  rt.callMethod(dev, 'setCursor', [0, 1], 1);
  rt.callMethod(dev, 'print', ['Hello, Arduino!'], 1);
  ok(
    'row 1 shows the second line',
    /^Hello, Arduino!\s*$/.test(sim.states()[lcd.id].lcd[1]),
    sim.states()[lcd.id].lcd
  );
  rt.callMethod(dev, 'setCursor', [0, 0], 1);
  rt.callMethod(dev, 'print', ['OK'], 1);
  ok(
    'print() overprints at the cursor',
    /^OKrcuitLab/.test(sim.states()[lcd.id].lcd[0]),
    sim.states()[lcd.id].lcd[0]
  );
  rt.callMethod(dev, 'clear', [], 1);
  ok('clear() empties both rows', sim.states()[lcd.id].lcd.join('').trim() === '', sim.states()[lcd.id].lcd);

  /* a numeric print with a base and a float print */
  rt.callMethod(dev, 'print', [255, 16], 1);
  ok('print(255, HEX) prints FF', /^FF/.test(sim.states()[lcd.id].lcd[0]), sim.states()[lcd.id].lcd[0]);
  rt.callMethod(dev, 'clear', [], 1);
  rt.callMethod(dev, 'print', [1.5], 1);
  ok(
    'print(float) keeps two decimals',
    /^1\.50/.test(sim.states()[lcd.id].lcd[0]),
    sim.states()[lcd.id].lcd[0]
  );

  /* Scroll commands move the visible window over the display RAM. */
  rt.callMethod(dev, 'clear', [], 1);
  rt.callMethod(dev, 'print', ['ABCDEFGHIJKLMNOP'], 1);
  rt.callMethod(dev, 'scrollDisplayLeft', [], 1);
  ok(
    'scrollDisplayLeft moves the text left',
    /^BCDEFGHIJKLMNOP\s$/.test(sim.states()[lcd.id].lcd[0]),
    sim.states()[lcd.id].lcd[0]
  );
  rt.callMethod(dev, 'scrollDisplayRight', [], 1);
  ok(
    'scrollDisplayRight restores the position',
    /^ABCDEFGHIJKLMNOP$/.test(sim.states()[lcd.id].lcd[0]),
    sim.states()[lcd.id].lcd[0]
  );

  /* Autoscroll keeps the newest characters at the right edge. */
  rt.callMethod(dev, 'clear', [], 1);
  rt.callMethod(dev, 'autoscroll', [], 1);
  rt.callMethod(dev, 'print', ['0123456789ABCDEFGHIJ'], 1);
  ok(
    'autoscroll scrolls long text',
    sim.states()[lcd.id].lcd[0] === '56789ABCDEFGHIJ ',
    JSON.stringify(sim.states()[lcd.id].lcd[0])
  );
  rt.callMethod(dev, 'noAutoscroll', [], 1);

  /* noDisplay() blanks the panel but keeps the buffered text. */
  rt.callMethod(dev, 'clear', [], 1);
  rt.callMethod(dev, 'print', ['Visible'], 1);
  rt.callMethod(dev, 'noDisplay', [], 1);
  ok(
    'noDisplay() blanks the panel',
    sim.states()[lcd.id].lcd.join('').trim() === '',
    sim.states()[lcd.id].lcd
  );
  rt.callMethod(dev, 'display', [], 1);
  ok(
    'display() restores the buffered text',
    /^Visible/.test(sim.states()[lcd.id].lcd[0]),
    sim.states()[lcd.id].lcd[0]
  );

  /* Removing VDD blanks the display immediately. */
  p.wires = p.wires.filter(
    (w) => !(w.a.part === lcd.id && w.a.pin === 'VDD') && !(w.b.part === lcd.id && w.b.pin === 'VDD')
  );
  sim.rebuild();
  ok('unpowered LCD goes blank', sim.states()[lcd.id].lcd.join('').trim() === '', sim.states()[lcd.id].lcd);
}

console.log('\nK. HC-SR04 ultrasonic');
{
  const p = rig();
  const u = add(p, 'ultrasonic', 700, 0, { distance: 100 });
  link(p, u, 'VCC', p.uno, '5V');
  link(p, u, 'GND', p.uno, 'GND');
  link(p, u, 'TRIG', p.uno, 'D9');
  link(p, u, 'ECHO', p.uno, 'D10');
  const sim = new AC.Sim(p);
  const trigger = () => {
    sim.writeDigital('D9', 0);
    sim.writeDigital('D9', 1);
    sim.writeDigital('D9', 0);
  };
  ok('pulseIn before any trigger is 0', sim.pulseIn('D10', 1, 1000000) === 0);
  trigger();
  const first = sim.pulseIn('D10', 1, 1000000);
  ok('pulseIn(ECHO) returns the round-trip time', first === 5800, first);
  u.props.distance = 20;
  trigger();
  const second = sim.pulseIn('D10', 1, 1000000);
  ok('distance property changes the pulse', second === 1160, second);
  trigger();
  ok('pulseIn on an unconnected pin is 0', sim.pulseIn('D12', 1, 1000000) === 0);

  /* end-to-end: the example sketch converts the pulse back to centimetres */
  const proj = AC.createExample('ultrasonic').project;
  const s2 = new AC.Sim(proj);
  const runner = new AC.Runner(s2);
  runner.start(proj.code);
  for (let f = 0; f < 120 && runner.running; f++) runner.tick(16, 10);
  ok('ultrasonic sketch prints a distance', /\d+ cm/.test(s2.serialOut), s2.serialOut.slice(0, 80));
}

console.log('\nL. analog and digital inputs');
{
  const p = rig();
  link(p, p.uno, '5V', p.uno, 'A0');
  link(p, p.uno, '3V3', p.uno, 'A1');
  link(p, p.uno, '5V', p.uno, 'D2');
  const sim = new AC.Sim(p);
  near('A0 tied to 5 V reads 1023', sim.readAnalog(0), 1023, 1);
  near('A1 tied to 3.3 V reads ~675', sim.readAnalog(1), Math.round((3.3 / 5) * 1023), 2);
  sim.setPinMode('D2', IN);
  ok('D2 tied to 5 V reads HIGH', sim.readDigital('D2') === 1);
  sim.setPinMode('D2', PULL);
  ok('pull-up does not fight a hard 5 V', sim.readDigital('D2') === 1);

  sim.setPinMode('D9', PULL);
  ok('INPUT_PULLUP sets an unconnected pin HIGH', sim.readDigital('D9') === 1);
  sim.setPinMode('D9', OUT);
  sim.writeAnalog('D9', 64);
  ok('analogWrite 64 stores the duty cycle', sim.outputs['D9'] === 64, sim.outputs['D9']);
  near('analogWrite 64 → ~64 when reading the pin level', sim.levelOfPin('D9'), 64, 2);

  sim.setPinMode('D13', OUT);
  sim.writeAnalog('D13', 100);
  ok('analogWrite below 128 on a non-PWM pin is LOW', sim.outputs['D13'] === 0, sim.outputs['D13']);
  sim.writeAnalog('D13', 128);
  ok('analogWrite 128 on a non-PWM pin is HIGH', sim.outputs['D13'] === 255, sim.outputs['D13']);
  sim.writeAnalog('D13', 255);
  ok('analogWrite 255 on a non-PWM pin is HIGH', sim.outputs['D13'] === 255, sim.outputs['D13']);
}

console.log('\nM. capacitor is inert but complete');
{
  const p = rig();
  const c = add(p, 'capacitor', 700, 0, { value: 100 });
  link(p, c, '1', p.uno, '5V');
  link(p, c, '2', p.uno, 'GND');
  const sim = new AC.Sim(p);
  ok('capacitor pins exist and connect', AC.catalog.capacitor.pins.length === 2);
  ok('capacitor does not disturb the nets', sim.nets.netOf(c.id, '1') !== sim.nets.netOf(c.id, '2'));
  const st = sim.states()[c.id];
  ok('capacitor exposes a state entry', !!st && !st.warning);
}

console.log('\nN. missing return paths and power');
{
  /* An LED with a floating cathode cannot conduct. */
  const pLed = rig();
  const led = add(pLed, 'led', 700, 0);
  link(pLed, pLed.uno, 'D13', led, 'A');
  const simLed = new AC.Sim(pLed);
  simLed.setPinMode('D13', OUT);
  simLed.writeDigital('D13', 1);
  ok('LED with a floating cathode stays dark', simLed.states()[led.id].led === 0, simLed.states()[led.id]);

  /* RGB common pin floating. */
  const pRgb = rig();
  const rgb = add(pRgb, 'rgb-led', 700, 0);
  link(pRgb, rgb, 'R', pRgb.uno, 'D9');
  link(pRgb, rgb, 'G', pRgb.uno, 'D10');
  link(pRgb, rgb, 'B', pRgb.uno, 'D11');
  const simRgb = new AC.Sim(pRgb);
  ['D9', 'D10', 'D11'].forEach((pin) => simRgb.setPinMode(pin, OUT));
  simRgb.writeDigital('D9', 1);
  ok('RGB with a floating common stays dark', simRgb.states()[rgb.id].rgb.r === 0, simRgb.states()[rgb.id]);

  /* Seven-segment common pin floating. */
  const pSeg = rig();
  const seg = add(pSeg, 'seven-segment', 700, 0);
  link(pSeg, seg, 'a', pSeg.uno, 'D2');
  const simSeg = new AC.Sim(pSeg);
  simSeg.setPinMode('D2', OUT);
  simSeg.writeDigital('D2', 1);
  ok(
    '7-segment with a floating common stays dark',
    simSeg.states()[seg.id].segments.every((v) => !v),
    simSeg.states()[seg.id]
  );

  /* Piezo with only one leg connected, or with both legs shorted. */
  const pBz = rig();
  const bz = add(pBz, 'buzzer', 700, 0);
  link(pBz, bz, '2', pBz.uno, 'D8');
  const simBz = new AC.Sim(pBz);
  simBz.tone('D8', 440);
  ok('buzzer with a floating return leg is silent', simBz.states()[bz.id].buzzer === false);
  const pBz2 = rig();
  const bz2 = add(pBz2, 'buzzer', 700, 0);
  link(pBz2, bz2, '1', pBz2.uno, 'D8');
  link(pBz2, bz2, '2', pBz2.uno, 'D8');
  const simBz2 = new AC.Sim(pBz2);
  simBz2.tone('D8', 440);
  ok('shorted buzzer legs make no sound', simBz2.states()[bz2.id].buzzer === false);

  /* Pot with only one end wired: the wiper follows that end. */
  const pPot = rig();
  const pot = add(pPot, 'potentiometer', 700, 0, { value: 50 });
  link(pPot, pPot.uno, '5V', pot, '1');
  link(pPot, pot, '2', pPot.uno, 'A0');
  const simPot = new AC.Sim(pPot);
  ok('pot used as a rheostat follows the wired end', simPot.readAnalog(0) === 1023, simPot.readAnalog(0));

  const pPotG = rig();
  const potG = add(pPotG, 'potentiometer', 700, 0, { value: 50 });
  link(pPotG, potG, '3', pPotG.uno, 'GND');
  link(pPotG, potG, '2', pPotG.uno, 'A0');
  const simPotG = new AC.Sim(pPotG);
  ok('pot wired only to ground reads 0', simPotG.readAnalog(0) === 0, simPotG.readAnalog(0));

  const pPotOpen = rig();
  const potOpen = add(pPotOpen, 'potentiometer', 700, 0, { value: 50 });
  link(pPotOpen, potOpen, '2', pPotOpen.uno, 'A0');
  const simPotOpen = new AC.Sim(pPotOpen);
  ok('pot with both ends floating reads 0', simPotOpen.readAnalog(0) === 0, simPotOpen.readAnalog(0));

  /* LDR without a fixed resistor has no defined analog voltage. */
  const pLdr = rig();
  const ldr = add(pLdr, 'photoresistor', 700, 0, { light: 100 });
  link(pLdr, pLdr.uno, '5V', ldr, '1');
  link(pLdr, ldr, '2', pLdr.uno, 'A0');
  const simLdr = new AC.Sim(pLdr);
  ok('LDR without a pull-down is pulled to the 5 V rail', simLdr.readAnalog(0) > 1010, simLdr.readAnalog(0));

  /* Unpowered TMP36. */
  const pTmp = rig();
  const tmp = add(pTmp, 'tmp36', 700, 0, { temp: 25 });
  link(pTmp, tmp, 'VOUT', pTmp.uno, 'A0');
  const simTmp = new AC.Sim(pTmp);
  ok('unpowered TMP36 reads 0', simTmp.readAnalog(0) === 0, simTmp.readAnalog(0));

  /* Unpowered ultrasonic sensor. */
  const pUs = rig();
  const us = add(pUs, 'ultrasonic', 700, 0, { distance: 100 });
  link(pUs, us, 'ECHO', pUs.uno, 'D10');
  const simUs = new AC.Sim(pUs);
  ok('unpowered HC-SR04 returns no echo', simUs.pulseIn('D10', 1, 1000000) === 0);

  /* Servo signal without its own supply. */
  const pSv = rig();
  const sv = add(pSv, 'servo', 700, 0);
  link(pSv, sv, 'S', pSv.uno, 'D9');
  const simSv = new AC.Sim(pSv);
  const rtSv = new AC.Runtime(simSv);
  const servo = rtSv.makeServo();
  rtSv.callMethod(servo, 'attach', [9], 1);
  ok('unpowered servo does not attach', servo.partId == null, servo.partId);
  rtSv.callMethod(servo, 'write', [30], 1);
  ok('unpowered servo does not move', simSv.states()[sv.id].servoAngle === 90, simSv.states()[sv.id]);

  /* LCD object bound to a pin that is not wired to the display. */
  const pLcd = rig();
  const lcd = add(pLcd, 'lcd', 700, 0);
  link(pLcd, lcd, 'VSS', pLcd.uno, 'GND');
  link(pLcd, lcd, 'VDD', pLcd.uno, '5V');
  link(pLcd, lcd, 'RS', pLcd.uno, 'D12');
  link(pLcd, lcd, 'E', pLcd.uno, 'D11');
  link(pLcd, lcd, 'D4', pLcd.uno, 'D5');
  link(pLcd, lcd, 'D5', pLcd.uno, 'D4');
  link(pLcd, lcd, 'D6', pLcd.uno, 'D3');
  link(pLcd, lcd, 'D7', pLcd.uno, 'D2');
  const simLcd = new AC.Sim(pLcd);
  const rtLcd = new AC.Runtime(simLcd);
  const wrong = rtLcd.makeLCD([7, 11, 5, 4, 3, 2]);
  rtLcd.callMethod(wrong, 'begin', [16, 2], 1);
  rtLcd.callMethod(wrong, 'print', ['nope'], 1);
  ok(
    'LCD bound to an unwired RS pin stays blank',
    (simLcd.states()[lcd.id].lcd || []).join('').trim() === '',
    simLcd.states()[lcd.id].lcd
  );
  const right = rtLcd.makeLCD([12, 11, 5, 4, 3, 2]);
  rtLcd.callMethod(right, 'begin', [16, 2], 1);
  rtLcd.callMethod(right, 'print', ['yes'], 1);
  ok(
    'LCD bound to the wired RS pin updates',
    /^yes/.test(simLcd.states()[lcd.id].lcd[0]),
    simLcd.states()[lcd.id].lcd
  );
}

console.log('\nO. runtime helpers used by components');
{
  const rt = new AC.Runtime(new AC.Sim(rig()));
  ok('bitWrite sets a bit', rt.builtins.bitWrite([0, 2, 1]) === 4, rt.builtins.bitWrite([0, 2, 1]));
  ok('bitWrite clears a bit', rt.builtins.bitWrite([7, 1, 0]) === 5, rt.builtins.bitWrite([7, 1, 0]));
  ok('bitRead reads a bit', rt.builtins.bitRead([5, 2]) === 1);

  const pUs = rig();
  const us = add(pUs, 'ultrasonic', 700, 0, { distance: 100 });
  link(pUs, us, 'VCC', pUs.uno, '5V');
  link(pUs, us, 'GND', pUs.uno, 'GND');
  link(pUs, us, 'TRIG', pUs.uno, 'D9');
  link(pUs, us, 'ECHO', pUs.uno, 'D10');
  const simUs = new AC.Sim(pUs);
  ok('pulseIn(LOW) finds no low pulse', simUs.pulseIn('D10', 0, 1000000) === 0);
  ok('pulseIn without a trigger returns 0', simUs.pulseIn('D10', 1, 1000000) === 0);
  simUs.writeDigital('D9', 0);
  simUs.writeDigital('D9', 1);
  simUs.writeDigital('D9', 0);
  ok('pulseIn(HIGH) works after a trigger pulse', simUs.pulseIn('D10', 1, 1000000) === 5800);
  ok('one trigger produces one echo pulse', simUs.pulseIn('D10', 1, 1000000) === 0);

  /* A display missing one data line is not driven. */
  const pLcd = rig();
  const lcd = add(pLcd, 'lcd', 700, 0);
  link(pLcd, lcd, 'VSS', pLcd.uno, 'GND');
  link(pLcd, lcd, 'VDD', pLcd.uno, '5V');
  link(pLcd, lcd, 'RS', pLcd.uno, 'D12');
  link(pLcd, lcd, 'E', pLcd.uno, 'D11');
  link(pLcd, lcd, 'D4', pLcd.uno, 'D5');
  link(pLcd, lcd, 'D5', pLcd.uno, 'D4');
  link(pLcd, lcd, 'D6', pLcd.uno, 'D3');
  /* D7 deliberately unwired */
  const simLcd = new AC.Sim(pLcd);
  const rtLcd = new AC.Runtime(simLcd);
  const broken = rtLcd.makeLCD([12, 11, 5, 4, 3, 2]);
  rtLcd.callMethod(broken, 'begin', [16, 2], 1);
  rtLcd.callMethod(broken, 'print', ['x'], 1);
  ok(
    'LCD with an unwired data line stays blank',
    (simLcd.states()[lcd.id].lcd || []).join('').trim() === '',
    simLcd.states()[lcd.id].lcd
  );
}

console.log('\nQ. component burn-out errors (fire indication)');
{
  /* LED burns on direct 5 V with no resistor. */
  const p = rig();
  const led = add(p, 'led', 700, 0, { color: 'red' });
  link(p, p.uno, 'D9', led, 'A');
  link(p, led, 'C', p.uno, 'GND');
  const sim = new AC.Sim(p);
  sim.setPinMode('D9', OUT);
  sim.writeDigital('D9', 1);
  const st = sim.states()[led.id];
  ok('direct-drive LED burns', st.burned === true, st);
  ok('burned LED is dark', st.led === 0, st);
  ok('burned LED reports an error', /burned/i.test(st.warning), st.warning);
  /* Burn damage is HISTORY. Fixing the wiring and re-reading the project
     (rebuild) must not bring a destroyed LED back; only a new part does. */
  const r = add(p, 'resistor', 350, 0, { value: 220 });
  p.wires = [];
  link(p, p.uno, 'D9', r, '1');
  link(p, r, '2', led, 'A');
  link(p, led, 'C', p.uno, 'GND');
  sim.rebuild();
  ok(
    'adding a resistor does not un-burn the LED',
    sim.states()[led.id].burned === true,
    sim.states()[led.id]
  );
  ok(
    'a burned LED stays dark after the wiring is fixed',
    sim.states()[led.id].led === 0,
    sim.states()[led.id]
  );
  sim.repair(led.id);
  ok(
    'swapping in a new LED (repair) clears the burn',
    sim.states()[led.id].burned !== true,
    sim.states()[led.id]
  );
  ok('the replacement LED lights', sim.states()[led.id].led > 0.7, sim.states()[led.id]);
  led.props.color = 'green';
  sim.burned[led.id] = { at: 0, sig: 'led|red|' };
  sim.rebuild();
  ok('changing an LED colour (a different part) clears its burn', !sim.burned[led.id], sim.burned);

  /* RGB LED burns when a channel is driven without a resistor. */
  const pRgb = rig();
  const rgb = add(pRgb, 'rgb-led', 700, 0);
  link(pRgb, pRgb.uno, 'D9', rgb, 'R');
  link(pRgb, rgb, 'C', pRgb.uno, 'GND');
  const simRgb = new AC.Sim(pRgb);
  simRgb.setPinMode('D9', OUT);
  simRgb.writeDigital('D9', 1);
  ok('RGB LED burns without resistors', simRgb.states()[rgb.id].burned === true, simRgb.states()[rgb.id]);
  ok(
    'burned RGB reports an error',
    /burned|resistor/i.test(simRgb.states()[rgb.id].warning),
    simRgb.states()[rgb.id].warning
  );

  /* Electrolytic capacitor reverse polarity. */
  const pCap = rig();
  const cap = add(pCap, 'capacitor', 700, 0, { value: 100 });
  link(pCap, cap, '1', pCap.uno, 'GND');
  link(pCap, cap, '2', pCap.uno, '5V');
  const simCap = new AC.Sim(pCap);
  ok('reversed capacitor is damaged', simCap.states()[cap.id].burned === true, simCap.states()[cap.id]);
  ok(
    'reversed capacitor reports an error',
    /damaged|reversed|polarity/i.test(simCap.states()[cap.id].warning),
    simCap.states()[cap.id].warning
  );

  /* Reverse-powered sensor. */
  const pTmp = rig();
  const tmp = add(pTmp, 'tmp36', 700, 0, { temp: 25 });
  link(pTmp, tmp, 'VCC', pTmp.uno, 'GND');
  link(pTmp, tmp, 'GND', pTmp.uno, '5V');
  link(pTmp, tmp, 'VOUT', pTmp.uno, 'A0');
  const simTmp = new AC.Sim(pTmp);
  ok('reverse-powered TMP36 is damaged', simTmp.states()[tmp.id].burned === true, simTmp.states()[tmp.id]);
  ok('damaged TMP36 reads 0', simTmp.readAnalog(0) === 0, simTmp.readAnalog(0));
}

console.log('\nP. stopping the sketch powers the circuit down');
{
  const p = rig();
  const r = add(p, 'resistor', 700, 0, { value: 220 });
  const led = add(p, 'led', 1400, 0);
  const bz = add(p, 'buzzer', 2100, 0);
  link(p, p.uno, 'D9', r, '1');
  link(p, r, '2', led, 'A');
  link(p, led, 'C', p.uno, 'GND');
  link(p, bz, '2', p.uno, 'D8');
  link(p, bz, '1', p.uno, 'GND');
  const sim = new AC.Sim(p);
  sim.setPinMode('D9', OUT);
  sim.writeDigital('D9', 1);
  sim.tone('D8', 440);
  ok('LED is lit while running', sim.states()[led.id].led > 0.7);
  ok('buzzer sounds while running', sim.states()[bz.id].buzzer === true);
  sim.powerDown();
  ok('LED goes dark when the sketch stops', sim.states()[led.id].led === 0);
  ok('buzzer goes silent when the sketch stops', sim.states()[bz.id].buzzer === false);
  ok('pin drive is cleared when the sketch stops', !sim.outputs['D9'], sim.outputs);
}

console.log('\nQ. 9V battery');
{
  const p = blank();
  const bat = add(p, 'battery-9v', 0, 0);
  const r = add(p, 'resistor', 400, 0, { value: 220 });
  const led = add(p, 'led', 800, 0);
  link(p, bat, '+', r, '1');
  link(p, r, '2', led, 'A');
  link(p, led, 'C', bat, '-');
  const sim = new AC.Sim(p);
  ok('battery lights an LED without an Arduino', sim.states()[led.id].led > 0.9, sim.states()[led.id]);
  const pos = sim.nets.netOf(bat.id, '+');
  const neg = sim.nets.netOf(bat.id, '-');
  ok('positive terminal is a power net', pos && pos.kind === 'power', pos && pos.kind);
  ok('negative terminal is ground', neg && neg.kind === 'ground', neg && neg.kind);

  const pVin = rig();
  const batVin = add(pVin, 'battery-9v', 700, 0);
  const rVin = add(pVin, 'resistor', 1100, 0, { value: 220 });
  const ledVin = add(pVin, 'led', 1500, 0);
  link(pVin, batVin, '+', pVin.uno, 'VIN');
  link(pVin, batVin, '-', pVin.uno, 'GND');
  link(pVin, pVin.uno, 'VIN', rVin, '1');
  link(pVin, rVin, '2', ledVin, 'A');
  link(pVin, ledVin, 'C', pVin.uno, 'GND');
  const simVin = new AC.Sim(pVin);
  ok('battery on VIN lights an LED', simVin.states()[ledVin.id].led > 0.9, simVin.states()[ledVin.id]);

  const pShort = blank();
  const batShort = add(pShort, 'battery-9v', 0, 0);
  link(pShort, batShort, '+', batShort, '-');
  const simShort = new AC.Sim(pShort);
  ok(
    'shorted battery reports an error',
    simShort.states()[batShort.id].error === true,
    simShort.states()[batShort.id]
  );
  ok(
    'shorted battery warns',
    /short/i.test(simShort.states()[batShort.id].warning),
    simShort.states()[batShort.id].warning
  );

  const pLow = blank();
  const batLow = add(pLow, 'battery-9v', 0, 0, { voltage: 3 });
  const rLow = add(pLow, 'resistor', 400, 0, { value: 220 });
  const ledLow = add(pLow, 'led', 800, 0);
  link(pLow, batLow, '+', rLow, '1');
  link(pLow, rLow, '2', ledLow, 'A');
  link(pLow, ledLow, 'C', batLow, '-');
  const simLow = new AC.Sim(pLow);
  const full = sim.states()[led.id].led;
  const low = simLow.states()[ledLow.id].led;
  ok('a lower battery voltage dims the LED', low > 0 && low < full, { low, full });
}

console.log('\nR. AC voltage source');
{
  ok('ac-source is in the catalog', !!AC.catalog['ac-source']);
  const def = AC.catalog['ac-source'];
  ok('ac-source voltage is customizable', !!(def.props || []).find((p) => p.key === 'voltage'));
  const p = blank();
  const ac = add(p, 'ac-source', 0, 0, { voltage: 5, frequency: 50 });
  const r = add(p, 'resistor', 400, 0, { value: 220 });
  const led = add(p, 'led', 800, 0);
  link(p, ac, '1', r, '1');
  link(p, r, '2', led, 'A');
  link(p, led, 'C', ac, '2');
  const sim = new AC.Sim(p);
  sim.time = 5;
  const st = sim.states()[ac.id];
  ok('ac-source does not warn when loaded', !st.warning, st);
  const pShort = blank();
  const acShort = add(pShort, 'ac-source', 0, 0);
  link(pShort, acShort, '1', acShort, '2');
  const simShort = new AC.Sim(pShort);
  ok(
    'shorted AC source reports an error',
    simShort.states()[acShort.id].error === true,
    simShort.states()[acShort.id]
  );
}

console.log('\nS. Battery limits and realistic voltage');
{
  const def = AC.catalog['battery-9v'];
  const voltage = (def.props || []).find((p) => p.key === 'voltage');
  ok('battery voltage has a sensible maximum', !!voltage && voltage.max <= 10 && voltage.max >= 9, voltage);
  /* The artwork is the PP3 block with enlarged polarity marks on its snap
     contacts. Its size is asserted outright rather than by an upper bound: the
     part was deliberately rebuilt from the reference project at 219x411, which
     puts a real 9 V cell in proportion with the 590x420 Uno, and pinning the
     numbers keeps a later edit from quietly stretching it again. */
  ok('battery artwork is the agreed PP3 block', def.w === 219 && def.h === 411, { w: def.w, h: def.h });
  const uno = AC.catalog['arduino-uno'];
  ok(
    'battery is proportionate to the board it powers',
    def.w < uno.w && def.h > uno.h * 0.9 && def.h < uno.h * 1.05,
    { battery: { w: def.w, h: def.h }, uno: { w: uno.w, h: uno.h } }
  );
  ok(
    'battery pins stay inside its artwork',
    def.pins.every((p) => p.x <= def.w && p.y <= def.h),
    def.pins
  );
  /* Both terminals sit on the top edge, on the visible snap contacts, with no
     leads drawn beyond them — the point of the replacement artwork. */
  ok(
    'battery terminals sit on the snap contacts at the top',
    def.pins.every((p) => p.y < 30) && Math.abs(def.pins[0].x - def.pins[1].x) > 100,
    def.pins
  );
  const markup = def.draw({ type: 'battery-9v', props: { voltage: 7.2 } });
  ok(
    'battery label shows the configured voltage',
    /data-role="battery-label"/.test(markup) && /7\.2V/.test(markup),
    markup
  );
  ok('battery artwork no longer bakes in 9v', !/>\s*9V\s*<\/text>/.test(markup));
  ok(
    'battery artwork keeps its printed polarity marks',
    /−/.test(markup) && />\+<\/text>/.test(markup),
    markup.length
  );

  /* A 1 V source is below the red LED's forward voltage, so no current can
     flow and the LED must stay dark even though a resistor is present. */
  const pLow = blank();
  const batLow = add(pLow, 'battery-9v', 0, 0, { voltage: 1 });
  const rLow = add(pLow, 'resistor', 400, 0, { value: 220 });
  const ledLow = add(pLow, 'led', 800, 0);
  link(pLow, batLow, '+', rLow, '1');
  link(pLow, rLow, '2', ledLow, 'A');
  link(pLow, ledLow, 'C', batLow, '-');
  const simLow = new AC.Sim(pLow);
  ok('a 1 V battery cannot light an LED', simLow.states()[ledLow.id].led === 0, simLow.states()[ledLow.id]);

  /* The battery voltage should also reach the netlist entry as real volts,
     not just the clamped 0–255 logic level. */
  const pNine = blank();
  const batNine = add(pNine, 'battery-9v', 0, 0, { voltage: 9 });
  const rNine = add(pNine, 'resistor', 400, 0, { value: 220 });
  const ledNine = add(pNine, 'led', 800, 0);
  link(pNine, batNine, '+', rNine, '1');
  link(pNine, rNine, '2', ledNine, 'A');
  link(pNine, ledNine, 'C', batNine, '-');
  const simNine = new AC.Sim(pNine);
  const entry = simNine.computeLevels().get(simNine.nets.netOf(batNine.id, '+').id);
  ok('battery nets carry their real voltage', entry && Math.abs(entry.volts - 9) < 0.001, entry);

  const pThree = blank();
  const batThree = add(pThree, 'battery-9v', 0, 0, { voltage: 3 });
  const rThree = add(pThree, 'resistor', 400, 0, { value: 220 });
  const ledThree = add(pThree, 'led', 800, 0);
  link(pThree, batThree, '+', rThree, '1');
  link(pThree, rThree, '2', ledThree, 'A');
  link(pThree, ledThree, 'C', batThree, '-');
  const simThree = new AC.Sim(pThree);
  const nine = simNine.states()[ledNine.id].led;
  const three = simThree.states()[ledThree.id].led;
  ok('9 V is visibly brighter than 3 V through the same resistor', nine > three && three > 0.1, {
    nine,
    three,
  });
}

console.log('\nT. Multimeter');
{
  const def = AC.catalog['multimeter'];
  ok('multimeter is in the catalog', !!def);
  ok(
    'multimeter has COM and VΩA pins',
    def.pins.some((p) => p.id === 'COM') && def.pins.some((p) => p.id === 'PROBE'),
    def.pins
  );
  ok('multimeter defaults to voltage', def.defaults.mode === 'voltage', def.defaults);

  /* Voltage across a battery. */
  const pVolt = blank();
  const bat = add(pVolt, 'battery-9v', 0, 0, { voltage: 9 });
  const vm = add(pVolt, 'multimeter', 300, 0, { mode: 'voltage' });
  link(pVolt, vm, 'COM', bat, '-');
  link(pVolt, vm, 'PROBE', bat, '+');
  let meter = new AC.Sim(pVolt).states()[vm.id].meter;
  near('voltmeter reads the battery voltage', meter.value, 9, 0.01, meter);
  ok('voltmeter shows volts', meter.unit === 'V' && meter.display === '9.00', meter);

  /* Voltage across the LED in a normal battery + resistor + LED circuit. */
  const pLed = blank();
  const bat2 = add(pLed, 'battery-9v', 0, 0, { voltage: 9 });
  const rLed = add(pLed, 'resistor', 300, 0, { value: 220 });
  const led2 = add(pLed, 'led', 600, 0);
  const vmLed = add(pLed, 'multimeter', 900, 0, { mode: 'voltage' });
  link(pLed, bat2, '+', rLed, '1');
  link(pLed, rLed, '2', led2, 'A');
  link(pLed, led2, 'C', bat2, '-');
  link(pLed, vmLed, 'COM', bat2, '-');
  link(pLed, vmLed, 'PROBE', led2, 'A');
  meter = new AC.Sim(pLed).states()[vmLed.id].meter;
  /* A real red LED sits near 2.0 V typical at 20 mA (OSRAM LS M676: 1.80/2.00/2.30),
     so ~2.1 V at 31 mA is right. The old 2.4 V target matched a 20 ohm internal
     resistance, which put every reading at the datasheet maximum. */
  near('voltmeter measures the LED forward voltage', meter.value, 2.1, 0.2, meter);

  /* Current through the same branch, meter in series. */
  const pAmp = blank();
  const bat3 = add(pAmp, 'battery-9v', 0, 0, { voltage: 9 });
  const rAmp = add(pAmp, 'resistor', 300, 0, { value: 220 });
  const am = add(pAmp, 'multimeter', 600, 0, { mode: 'current' });
  const led3 = add(pAmp, 'led', 900, 0);
  link(pAmp, bat3, '+', rAmp, '1');
  link(pAmp, rAmp, '2', am, 'PROBE');
  link(pAmp, am, 'COM', led3, 'A');
  link(pAmp, led3, 'C', bat3, '-');
  meter = new AC.Sim(pAmp).states()[am.id].meter;
  near('ammeter reads about 30 mA', meter.value, 0.03, 0.006, meter);
  ok('ammeter switches to mA', meter.unit === 'mA', meter);

  /* Current meter straight across a battery is an overload. */
  const pShort = blank();
  const bat4 = add(pShort, 'battery-9v', 0, 0);
  const amShort = add(pShort, 'multimeter', 300, 0, { mode: 'current' });
  link(pShort, amShort, 'COM', bat4, '-');
  link(pShort, amShort, 'PROBE', bat4, '+');
  meter = new AC.Sim(pShort).states()[amShort.id].meter;
  /* A real battery has internal resistance, so a near-short draws a large but
     FINITE current (9 V / 1.5 ohm = 6 A), not an infinite one. The meter shows
     it and says the wiring is wrong; the battery reports the overload. */
  near('ammeter across a battery reads the short-circuit current', meter.value, 5.996, 0.05, meter);
  ok(
    'ammeter across a battery explains the mis-wiring',
    /across the supply/i.test(meter.warning || ''),
    meter
  );
  {
    const stBat = new AC.Sim(pShort).states()[bat4.id];
    ok(
      'the battery reports being overloaded',
      /overloaded/i.test(stBat.warning || '') && stBat.error === true,
      stBat
    );
  }

  /* Resistance of a lone resistor, with the power off. */
  const pOhm = blank();
  const rOhm = add(pOhm, 'resistor', 0, 0, { value: 4700 });
  const om = add(pOhm, 'multimeter', 300, 0, { mode: 'resistance' });
  link(pOhm, om, 'COM', rOhm, '1');
  link(pOhm, om, 'PROBE', rOhm, '2');
  meter = new AC.Sim(pOhm).states()[om.id].meter;
  near('ohmmeter reads a 4.7 kΩ resistor', meter.value, 4700, 1, meter);
  ok('ohmmeter shows kΩ', meter.unit === 'kΩ' && meter.display === '4.70', meter);

  /* A diode is open to the ohmmeter's small test voltage. */
  const pDiode = blank();
  const dOhm = add(pDiode, 'led', 0, 0);
  const om2 = add(pDiode, 'multimeter', 300, 0, { mode: 'resistance' });
  link(pDiode, om2, 'COM', dOhm, 'A');
  link(pDiode, om2, 'PROBE', dOhm, 'C');
  meter = new AC.Sim(pDiode).states()[om2.id].meter;
  ok('ohmmeter reports an LED as open circuit', meter.overload && meter.display === 'OL', meter);

  /* Resistance mode warns when the circuit still has a supply. */
  const pPowered = blank();
  const batP = add(pPowered, 'battery-9v', 0, 0);
  const rP = add(pPowered, 'resistor', 300, 0, { value: 1000 });
  const omP = add(pPowered, 'multimeter', 600, 0, { mode: 'resistance' });
  link(pPowered, batP, '+', rP, '1');
  link(pPowered, rP, '2', batP, '-');
  link(pPowered, omP, 'COM', rP, '1');
  link(pPowered, omP, 'PROBE', rP, '2');
  meter = new AC.Sim(pPowered).states()[omP.id].meter;
  /* An ohmmeter DEACTIVATES a powered supply (EMF -> short, internal resistance
     kept); it does not delete it. With the battery across the resistor the
     meter sees R in parallel with the battery's 1.5 ohm, and says the circuit is
     powered. The unpowered control below reads the resistor itself. */
  near(
    'powered ohmmeter sees the deactivated supply in parallel',
    meter.value,
    (1000 * 1.5) / 1001.5,
    0.01,
    meter
  );
  ok('powered ohmmeter warns', /powered/i.test(meter.warning || ''), meter);
  {
    const pOff = blank();
    const rOff = add(pOff, 'resistor', 300, 0, { value: 1000 });
    const omOff = add(pOff, 'multimeter', 600, 0, { mode: 'resistance' });
    link(pOff, omOff, 'COM', rOff, '1');
    link(pOff, omOff, 'PROBE', rOff, '2');
    near(
      'unpowered ohmmeter reads the resistor',
      new AC.Sim(pOff).states()[omOff.id].meter.value,
      1000,
      0.01
    );
  }
  ok('ohmmeter warns about a powered circuit', /powered/i.test(meter.warning), meter);

  /* Unconnected probes must not pretend to measure the circuit. */
  const pOpen = blank();
  add(pOpen, 'battery-9v', 0, 0);
  const omOpen = add(pOpen, 'multimeter', 300, 0);
  meter = new AC.Sim(pOpen).states()[omOpen.id].meter;
  ok('unconnected probes show dashes', meter.display === '---' && !meter.connected, meter);
}

console.log('\nU. Schematic view');
{
  Object.keys(AC.catalog).forEach((type) => {
    const def = AC.catalog[type];
    const markup = AC.schematicDraw({ type: type, props: Object.assign({}, def.defaults || {}) });
    ok('schematic draws ' + type, typeof markup === 'string' && markup.length > 20, {
      type: type,
      len: markup && markup.length,
    });
  });
  const resistor = AC.schematicDraw({ type: 'resistor', props: { value: 10000 } });
  ok('schematic resistor shows its value', /10 kΩ/.test(resistor), resistor);
  const battery = AC.schematicDraw({ type: 'battery-9v', props: { voltage: 9.6 } });
  ok(
    'schematic battery shows its voltage',
    /9\.6V/.test(battery) && /data-role="battery-label"/.test(battery),
    battery
  );
  const board = AC.schematicDraw({ type: 'arduino-uno', props: {} });
  ok('schematic Arduino is a labelled symbol', /ARDUINO UNO/.test(board) && /ATmega328P/.test(board), board);
  const led = AC.schematicDraw({ type: 'led', props: { color: 'red' } });
  ok('schematic LED is a diode triangle', /led-body/.test(led) && /L20 68 Z/.test(led), led);
  const meter = AC.schematicDraw({ type: 'multimeter', props: { mode: 'voltage' } });
  ok('schematic meter is a circled V', /VOLTMETER/.test(meter) && />V</.test(meter), meter);
  const amp = AC.schematicDraw({ type: 'multimeter', props: { mode: 'current' } });
  ok('schematic ammeter is a circled A', /AMMETER/.test(amp) && />A</.test(amp), amp);
  const ohm = AC.schematicDraw({ type: 'multimeter', props: { mode: 'resistance' } });
  ok('schematic ohmmeter is a circled Ω', /OHMMETER/.test(ohm), ohm);
  const cap = AC.schematicDraw({ type: 'capacitor', props: { value: 100 } });
  ok(
    'schematic capacitor uses two plates',
    /line x1="2" y1="50"/.test(cap) && /line x1="2" y1="62"/.test(cap),
    cap
  );
}

console.log('\nW. LED overcurrent, colour, battery and meter wiring');
{
  /* Per-colour forward-current limits come from the colour family. */
  const redSpec = AC.ledSpec('red');
  const blueSpec = AC.ledSpec('blue');
  ok('red LED tolerates more current than blue', redSpec.maxCurrent > blueSpec.maxCurrent, {
    red: redSpec.maxCurrent,
    blue: blueSpec.maxCurrent,
  });
  const custom = AC.ledSpec('#00ff88');
  ok(
    'custom colour derives a current limit',
    custom.maxCurrent > 0 && custom.custom === true,
    custom.maxCurrent
  );
  ok('hue of red is ~0°', Math.abs(AC.hueOf('#ff0000')) < 1, AC.hueOf('#ff0000'));
  ok(
    'hslToHex(120) is green',
    AC.hslToHex(120, 1, 0.5).toLowerCase() === '#00ff00',
    AC.hslToHex(120, 1, 0.5)
  );

  /* A modest 220 Ω on 5 V is well within a red LED's limit — it must survive. */
  const pSafe = blank();
  const uSafe = add(pSafe, 'arduino-uno', 0, 0);
  const rSafe = add(pSafe, 'resistor', 700, 0, { value: 220 });
  const ledSafe = add(pSafe, 'led', 1000, 0, { color: 'red' });
  link(pSafe, uSafe, 'D9', rSafe, '1');
  link(pSafe, rSafe, '2', ledSafe, 'A');
  link(pSafe, ledSafe, 'C', uSafe, 'GND');
  const sSafe = new AC.Sim(pSafe);
  sSafe.setPinMode('D9', OUT);
  sSafe.writeDigital('D9', 1);
  ok('220Ω on a red LED survives', sSafe.states()[ledSafe.id].burned === false, sSafe.states()[ledSafe.id]);

  /* A resistor anywhere in the loop protects every part in that loop.

     Two identical red LEDs in series behind one 220 Ω resistor carry the same
     5.83 mA. The burn test used to look only for a resistor on the part's own
     pins: the upstream LED found one, the downstream LED found none, so the
     "no current limiting" rule fired on the downstream one and it burned while
     its twin glowed. A real pair with identical current and identical parts
     cannot behave differently. */
  const pPair = blank();
  const bPair = add(pPair, 'battery-9v', 0, 0, { voltage: 5 });
  const rPair = add(pPair, 'resistor', 300, 0, { value: 220 });
  const ledA = add(pPair, 'led', 600, 0, { color: 'red' });
  const ledB = add(pPair, 'led', 900, 0, { color: 'red' });
  link(pPair, bPair, '+', rPair, '1');
  link(pPair, rPair, '2', ledA, 'A');
  link(pPair, ledA, 'C', ledB, 'A');
  link(pPair, ledB, 'C', bPair, '-');
  const stPairSim = new AC.Sim(pPair).states();
  const stA = stPairSim[ledA.id];
  const stB = stPairSim[ledB.id];
  ok(
    'two identical series LEDs behind one resistor behave the same',
    stA.burned === stB.burned &&
      Math.abs(stA.current - stB.current) < 1e-6 /* 1 uA: float noise only */ &&
      stA.burned === false,
    { a: stA.current * 1000, b: stB.current * 1000, aBurned: stA.burned, bBurned: stB.burned }
  );

  /* A healthy LED must not be destroyed. 3 V through 20 Ω carries
     (3 - 1.8) / (20 + 10) = 40 mA, under a red LED's 50 mA rating. The burn
     estimate used to ignore the LED's own dynamic resistance, claim 60 mA and
     burn it. */
  const pHealthy = blank();
  const bHealthy = add(pHealthy, 'battery-9v', 0, 0, { voltage: 3 });
  const rHealthy = add(pHealthy, 'resistor', 300, 0, { value: 20 });
  const ledHealthy = add(pHealthy, 'led', 600, 0, { color: 'red' });
  link(pHealthy, bHealthy, '+', rHealthy, '1');
  link(pHealthy, rHealthy, '2', ledHealthy, 'A');
  link(pHealthy, ledHealthy, 'C', bHealthy, '-');
  const stHealthy = new AC.Sim(pHealthy).states()[ledHealthy.id];
  ok(
    'a red LED at 40 mA on a 50 mA rating survives',
    stHealthy.burned === false && Math.abs(stHealthy.current * 1000 - 40) < 1,
    stHealthy
  );

  /* 9 V through 100 Ω drives ≈72 mA — past the 50 mA red limit, so it burns. */
  const pBurn = blank();
  const bBurn = add(pBurn, 'battery-9v', 0, 0);
  const rBurn = add(pBurn, 'resistor', 300, 0, { value: 100 });
  const ledBurn = add(pBurn, 'led', 600, 0, { color: 'red' });
  link(pBurn, bBurn, '+', rBurn, '1');
  link(pBurn, rBurn, '2', ledBurn, 'A');
  link(pBurn, ledBurn, 'C', bBurn, '-');
  const stBurn = new AC.Sim(pBurn).states()[ledBurn.id];
  ok('100Ω on 9V burns a red LED', stBurn.burned === true && /mA/.test(stBurn.warning || ''), stBurn);

  /* A blue LED has an even lower limit, so the same 100 Ω destroys it too.
     It needs its own circuit: adding it next to the red LED put the two in
     PARALLEL across one resistor, and the red diode clamped the shared node at
     1.8 V, below the blue part's 3.2 V forward voltage. The blue LED was then
     genuinely reverse-biased and drawing nothing, so not burning was correct
     and this check was measuring the wrong thing. */
  const pBlue = blank();
  const bBlue = add(pBlue, 'battery-9v', 0, 0);
  const rBlue = add(pBlue, 'resistor', 300, 0, { value: 100 });
  const ledBlue = add(pBlue, 'led', 600, 0, { color: 'blue' });
  link(pBlue, bBlue, '+', rBlue, '1');
  link(pBlue, rBlue, '2', ledBlue, 'A');
  link(pBlue, ledBlue, 'C', bBlue, '-');
  const stBlue = new AC.Sim(pBlue).states()[ledBlue.id];
  ok('blue LED also burns on 100Ω / 9V', stBlue.burned === true, stBlue);

  /* RGB channels obey the same rule. */
  const pRgb = blank();
  const bRgb = add(pRgb, 'battery-9v', 0, 0);
  const rRgb = add(pRgb, 'resistor', 300, 0, { value: 100 });
  const rgb = add(pRgb, 'rgb-led', 600, 0);
  link(pRgb, bRgb, '+', rRgb, '1');
  link(pRgb, rRgb, '2', rgb, 'R');
  link(pRgb, rgb, 'C', bRgb, '-');
  ok('RGB channel burns over its limit', new AC.Sim(pRgb).states()[rgb.id].burned === true);

  /* Battery state of charge lowers the terminal voltage. */
  const full = AC.batteryVoltage({ props: { voltage: 9, charge: 100 } });
  const flat = AC.batteryVoltage({ props: { voltage: 9, charge: 0 } });
  ok('a full battery is at nominal voltage', Math.abs(full - 9) < 1e-9, full);
  ok('a flat battery sags below nominal', flat < full && flat > full * 0.6, flat);

  /* Multimeter: a voltmeter wired in series is flagged, but across a battery
     (open circuit) is a normal reading with no warning. */
  const pSeries = blank();
  const bS = add(pSeries, 'battery-9v', 0, 0, { voltage: 9, charge: 100 });
  const rS = add(pSeries, 'resistor', 300, 0, { value: 470 });
  const mS = add(pSeries, 'multimeter', 600, 0, { mode: 'voltage' });
  link(pSeries, bS, '+', mS, 'PROBE');
  link(pSeries, mS, 'COM', rS, '1');
  link(pSeries, rS, '2', bS, '-');
  const seriesMeter = new AC.Sim(pSeries).states()[mS.id].meter;
  ok(
    'voltmeter in series warns about the mis-wiring',
    /series/i.test(seriesMeter.warning || ''),
    seriesMeter
  );

  const pDirect = blank();
  const bD = add(pDirect, 'battery-9v', 0, 0, { voltage: 9, charge: 100 });
  const mD = add(pDirect, 'multimeter', 600, 0, { mode: 'voltage' });
  link(pDirect, mD, 'PROBE', bD, '+');
  link(pDirect, mD, 'COM', bD, '-');
  const directMeter = new AC.Sim(pDirect).states()[mD.id].meter;
  near('voltmeter across a battery reads 9 V', directMeter.value, 9, 0.01);
  ok('reading a battery directly is not flagged as a mis-wiring', !directMeter.warning, directMeter);

  /* An ammeter placed across the supply overloads and explains why. */
  const pAmp = blank();
  const bA = add(pAmp, 'battery-9v', 0, 0, { voltage: 9, charge: 100 });
  const mA = add(pAmp, 'multimeter', 600, 0, { mode: 'current' });
  link(pAmp, mA, 'PROBE', bA, '+');
  link(pAmp, mA, 'COM', bA, '-');
  const parallelMeter = new AC.Sim(pAmp).states()[mA.id].meter;
  ok(
    'ammeter across the supply is flagged and reads the short-circuit current',
    !!parallelMeter.warning && parallelMeter.value > 5,
    parallelMeter
  );
  ok(
    'overload warning mentions wiring in series',
    /series/i.test(parallelMeter.warning || ''),
    parallelMeter
  );
}

console.log('\nX. Arduino pin protection');
{
  function boardState(p, sim) {
    const board = p.parts.find((x) => x.type === 'arduino-uno');
    return sim.states()[board.id] || {};
  }

  /* A bare LED on an output pin (no resistor) would pull ~130 mA through the
     ATmega328P driver — past its 40 mA absolute maximum — so the pin dies. */
  const pBare = blank();
  const uBare = add(pBare, 'arduino-uno', 0, 0);
  const ledBare = add(pBare, 'led', 700, 0, { color: 'red' });
  link(pBare, uBare, 'D9', ledBare, 'A');
  link(pBare, ledBare, 'C', uBare, 'GND');
  const sBare = new AC.Sim(pBare);
  sBare.setPinMode('D9', OUT);
  sBare.writeDigital('D9', 1);
  const bare = boardState(pBare, sBare);
  ok('a bare LED damages the driving pin', (bare.damagedPins || []).indexOf('D9') >= 0, bare);
  ok('the damaged-pin warning mentions the 40 mA limit', /40 mA/.test(bare.warning || ''), bare.warning);
  ok('a damaged pin no longer drives its net', sBare.levelOfPin('D9') < 0, sBare.levelOfPin('D9'));

  /* The same LED through 220 Ω draws ~15 mA — well within spec, no damage. */
  const pSafe = blank();
  const uSafe = add(pSafe, 'arduino-uno', 0, 0);
  const rSafe = add(pSafe, 'resistor', 400, 0, { value: 220 });
  const ledSafe = add(pSafe, 'led', 700, 0, { color: 'red' });
  link(pSafe, uSafe, 'D9', rSafe, '1');
  link(pSafe, rSafe, '2', ledSafe, 'A');
  link(pSafe, ledSafe, 'C', uSafe, 'GND');
  const sSafe = new AC.Sim(pSafe);
  sSafe.setPinMode('D9', OUT);
  sSafe.writeDigital('D9', 1);
  const safe = boardState(pSafe, sSafe);
  ok(
    'a resistor-protected LED leaves the pin healthy',
    !safe.damagedPins || safe.damagedPins.length === 0,
    safe
  );
  ok('the LED still lights through its resistor', sSafe.states()[ledSafe.id].led > 0.4);

  /* Driving a pin straight into ground is a hard short — pin destroyed. */
  const pShort = blank();
  const uShort = add(pShort, 'arduino-uno', 0, 0);
  link(pShort, uShort, 'D9', uShort, 'GND');
  const sShort = new AC.Sim(pShort);
  sShort.setPinMode('D9', OUT);
  sShort.writeDigital('D9', 1);
  const short = boardState(pShort, sShort);
  ok('an output pin shorted to ground is destroyed', (short.damagedPins || []).indexOf('D9') >= 0, short);
  ok('the short warning explains the short', /short/i.test(short.warning || ''), short.warning);

  /* A 100 Ω load draws 50 mA — over the limit, so the pin is destroyed even
     though there is a resistor in the path. */
  const pOver = blank();
  const uOver = add(pOver, 'arduino-uno', 0, 0);
  const rOver = add(pOver, 'resistor', 400, 0, { value: 100 });
  link(pOver, uOver, 'D9', rOver, '1');
  link(pOver, rOver, '2', uOver, 'GND');
  const sOver = new AC.Sim(pOver);
  sOver.setPinMode('D9', OUT);
  sOver.writeDigital('D9', 1);
  ok(
    'a 100Ω load overdrives and destroys the pin',
    (boardState(pOver, sOver).damagedPins || []).indexOf('D9') >= 0
  );

  /* PWM at a low duty cycle keeps the average current within spec, so even a
     small load does not destroy the pin on its own. */
  const pPwm = blank();
  const uPwm = add(pPwm, 'arduino-uno', 0, 0);
  const rPwm = add(pPwm, 'resistor', 400, 0, { value: 220 });
  link(pPwm, uPwm, 'D9', rPwm, '1');
  link(pPwm, rPwm, '2', uPwm, 'GND');
  const sPwm = new AC.Sim(pPwm);
  sPwm.setPinMode('D9', OUT);
  sPwm.writeAnalog('D9', 128);
  ok('a 220Ω load is within spec (no false damage)', (boardState(pPwm, sPwm).damagedPins || []).length === 0);

  /* Chip-wide limit: every pin can be under 40 mA while the sum across the
     chip tops the ATmega328P's 200 mA VCC/GND budget. 12 LEDs at ~32 mA each
     (100 Ω) is 384 mA — no single pin dies, but the chip is overloaded. */
  const PINS = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13'];
  function manyLeds(n, ohms) {
    const p = blank();
    const u = add(p, 'arduino-uno', 0, 0);
    PINS.slice(0, n).forEach((pin, i) => {
      const r = add(p, 'resistor', 400, i * 40, { value: ohms });
      const led = add(p, 'led', 700, i * 40, { color: 'red' });
      link(p, u, pin, r, '1');
      link(p, r, '2', led, 'A');
      link(p, led, 'C', u, 'GND');
    });
    const s = new AC.Sim(p);
    PINS.slice(0, n).forEach((pin) => {
      s.setPinMode(pin, OUT);
      s.writeDigital(pin, 1);
    });
    return boardState(p, s);
  }
  const eight = manyLeds(8, 220);
  ok('eight modest loads stay under the chip total', !eight.warning, eight.warning);
  ok(
    'the chip reports the summed pin current',
    eight.pinTotal > 0.08 && eight.pinTotal < 0.2,
    eight.pinTotal
  );
  const twelve = manyLeds(12, 100);
  ok('twelve loads trip the 200 mA chip total', /200 mA/.test(twelve.warning || ''), twelve.warning);
  ok(
    'no single pin is destroyed by a chip-total overload',
    (twelve.damagedPins || []).length === 0,
    twelve.damagedPins
  );

  /* Rail budget: a couple of servos powered from the board's 5 V pin exceed
     what the regulator/USB can supply. */
  const pRail = blank();
  const uRail = add(pRail, 'arduino-uno', 0, 0);
  for (let i = 0; i < 4; i++) {
    const sv = add(pRail, 'servo', 700, i * 120);
    link(pRail, uRail, '5V', sv, 'V');
    link(pRail, uRail, 'GND', sv, 'G');
    link(pRail, uRail, PINS[i], sv, 'S');
  }
  const sRail = new AC.Sim(pRail);
  const rail = boardState(pRail, sRail);
  ok('four servos overload the 5 V rail', /5 V rail/.test(rail.warning || ''), rail.warning);
  ok('the rail current is reported in amps', rail.rail5 > 0.5, rail.rail5);

  /* Two servos are within the rail budget — no warning. */
  const pRailOk = blank();
  const uRailOk = add(pRailOk, 'arduino-uno', 0, 0);
  for (let i = 0; i < 2; i++) {
    const sv = add(pRailOk, 'servo', 700, i * 120);
    link(pRailOk, uRailOk, '5V', sv, 'V');
    link(pRailOk, uRailOk, 'GND', sv, 'G');
    link(pRailOk, uRailOk, PINS[i], sv, 'S');
  }
  ok('two servos fit the 5 V rail', !boardState(pRailOk, new AC.Sim(pRailOk)).warning);
}

console.log('\n────────────────────────────');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
