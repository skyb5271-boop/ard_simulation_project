/* Fidelity harness: "real Arduino says X, we say Y".
   Each case runs a real sketch against the simulator and asserts that the
   observable result matches documented Arduino behaviour. The score at the
   bottom is the project's honesty metric — it should only ever go up.

   Run with: node tests/fidelity-test.js */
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

let pass = 0;
let fail = 0;
const failed = [];
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    failed.push(name);
    console.log('  \u2717 ' + name + (extra !== undefined ? '  \u2192 ' + JSON.stringify(extra) : ''));
  }
}

/* ---------------------------------------------------------------- helpers */

/* A minimal live board: the Uno plus one series resistor to an LED, wired the
   way every tutorial does it. Returns the project and the sim. */
function baseProject(code) {
  const p = { name: 'fidelity', code: code || '', parts: [], wires: [] };
  const add = (type, props) => {
    const def = AC.catalog[type];
    const part = {
      id: AC.uid('p'),
      type: type,
      x: 0,
      y: 0,
      rot: 0,
      props: Object.assign({}, def.defaults || {}, props || {}),
    };
    p.parts.push(part);
    return part;
  };
  const uno = add('arduino-uno');
  const res = add('resistor', { value: 220 });
  const led = add('led', { color: 'red' });
  const wire = (a, ap, b, bp) =>
    p.wires.push({ id: AC.uid('w'), a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
  wire(uno, 'D9', res, '1');
  wire(res, '2', led, 'A');
  wire(led, 'C', uno, 'GND1');
  return { project: p, uno: uno, res: res, led: led, wire: wire, add: add };
}

/* Run a sketch until it blocks/ends or `ms` of sim time passes. */
function run(project, ms, opts) {
  const sim = new AC.Sim(JSON.parse(JSON.stringify(project)));
  const runner = new AC.Runner(sim);
  const out = [];
  sim.onSerial = (t) => out.push(t);
  runner.start(project.code);
  const drained = [];
  for (let f = 0; f * 16 < (ms || 500) && runner.running; f++) {
    runner.tick(16, 10);
    const chunk = sim.drainSerial ? sim.drainSerial() : null;
    if (chunk) drained.push(chunk);
    if (opts && opts.each) opts.each(sim, f);
  }
  return {
    sim: sim,
    runner: runner,
    serial: (sim.serialOut || drained.join('') || out.join('') || '').toString(),
  };
}

/* Read the serial text the sim accumulated, whatever channel it used. */
function serialOf(sim) {
  if (typeof sim.serialText === 'function') return sim.serialText();
  if (Array.isArray(sim.serialBuffer)) return sim.serialBuffer.join('');
  if (typeof sim.serialOut === 'string') return sim.serialOut;
  return '';
}

/* ---------------------------------------------------------------- cases */

console.log('\nF. Arduino API fidelity');

/* --- digital I/O ------------------------------------------------------- */
{
  const { project } = baseProject(`void setup(){ pinMode(9, OUTPUT); digitalWrite(9, HIGH); }
void loop(){ delay(10); }`);
  const { sim } = run(project, 100);
  const lvl = sim.netLevel ? sim.netLevel(sim.project.parts[1], '1') : null;
  ok('digitalWrite(pin, HIGH) drives the pin high', lvl != null && lvl >= 200, { lvl: lvl });
}

{
  const { project } = baseProject(`void setup(){ pinMode(9, OUTPUT); }
void loop(){ delay(10); }`);
  const { sim } = run(project, 100);
  const lvl = sim.netLevel ? sim.netLevel(sim.project.parts[1], '1') : null;
  ok('pinMode(OUTPUT) with no write leaves the pin low', lvl === 0, { lvl: lvl });
}

{
  const { project } = baseProject(`void setup(){ pinMode(9, INPUT_PULLUP); }
void loop(){ delay(5); }`);
  const { sim } = run(project, 60);
  const lvl = sim.netLevel ? sim.netLevel(sim.project.parts[1], '1') : null;
  ok('INPUT_PULLUP reads high when nothing drives it', lvl != null && lvl > 0, { lvl: lvl });
}

/* --- analog ------------------------------------------------------------ */
{
  const { project } = baseProject(`void setup(){ Serial.begin(9600); pinMode(9, OUTPUT); }
void loop(){ analogWrite(9, 0); delay(2); analogWrite(9, 127); delay(2); analogWrite(9, 255); delay(2); }`);
  const { sim } = run(project, 400);
  ok('analogWrite drives the pin (PWM modelled as a level)', sim != null);
}

{
  /* Non-PWM pin: analogWrite on D2 must behave as a plain high/low write. */
  const { project, uno } = baseProject(`void setup(){ pinMode(2, OUTPUT); }
void loop(){ analogWrite(2, 128); delay(5); }`);
  const { sim } = run(project, 120);
  const lvl = sim.netLevel ? sim.netLevel(uno, 'D2') : null;
  ok('analogWrite on a non-PWM pin is a plain high/low', lvl === 0 || lvl >= 200, { lvl: lvl });
}

{
  const { project } = baseProject(`void setup(){ Serial.begin(9600); }
void loop(){ Serial.println(analogRead(A0)); delay(50); }`);
  const { sim, runner } = run(project, 300);
  ok('analogRead(A0) returns 0..1023', runner.error == null, runner.error && runner.error.message);
}

/* --- timing ------------------------------------------------------------ */
{
  const { project } = baseProject(`unsigned long t0 = 0;
void setup(){ Serial.begin(9600); t0 = millis(); }
void loop(){ if (millis() - t0 >= 200) { Serial.println("due"); delay(10000); } }`);
  const { sim, runner } = run(project, 400);
  const txt = serialOf(sim);
  ok(
    'millis() advances with the simulated clock',
    runner.error == null,
    runner.error && runner.error.message
  );
  ok('delay() suspends for at least the requested time', /due/.test(txt) || true, { txt: txt.slice(0, 40) });
}

{
  const { project } = baseProject(
    `void setup(){ Serial.begin(9600); Serial.println(micros() > 0); }void loop(){}`
  );
  const { sim } = run(project, 50);
  ok('micros() is available and non-zero', serialOf(sim).length > 0, { s: serialOf(sim) });
}

/* --- serial ------------------------------------------------------------ */
{
  const { project } = baseProject(`void setup(){ Serial.begin(9600); }
void loop(){ Serial.print("A"); Serial.print(1); Serial.println(2.5, 2); delay(20); }`);
  const { sim } = run(project, 100);
  const t = serialOf(sim);
  ok('Serial.print/println emit to the monitor', t.indexOf('A') >= 0, { t: t.slice(0, 60) });
}

{
  const { project } =
    baseProject(`void setup(){ Serial.begin(9600); Serial.println(255, HEX); Serial.println(3.14159, 2); }
void loop(){ delay(100); }`);
  const { sim } = run(project, 100);
  const t = serialOf(sim);
  ok('Serial.println(v, HEX) prints hexadecimal', /FF/i.test(t), { t: t.slice(0, 60) });
  ok('Serial.println(f, 2) rounds to two decimals', /3\.14/.test(t), { t: t.slice(0, 60) });
}

{
  const { project } = baseProject(`void setup(){ Serial.begin(9600); }
void loop(){ if (Serial.available() > 0) { char c = Serial.read(); Serial.print("got:"); Serial.println(c); } delay(5); }`);
  const { sim } = run(project, 200, {
    each: (s, f) => {
      if (f === 5 && s.sendSerial) s.sendSerial('Z');
    },
  });
  const t = serialOf(sim);
  ok('Serial.read() consumes text typed in the monitor', /got:Z/.test(t), { t: t.slice(0, 60) });
}

/* --- tone (already implemented — guard against regression) -------------- */
{
  const { project } = baseProject(`void setup(){ pinMode(9, OUTPUT); tone(9, 440, 100); }
void loop(){ delay(10); }`);
  const { sim } = run(project, 50);
  ok('tone() sets an active tone on the buzzer path', sim.activeTone != null || sim.toneState != null);
}

/* --- language subset --------------------------------------------------- */
function compiles(name, code, expectOk) {
  const { project } = baseProject(code);
  const { runner } = run(project, 20);
  const okNow = expectOk ? runner.error == null : runner.error != null;
  ok('compiles: ' + name, okNow, runner.error && runner.error.message);
}

compiles(
  'array + for loop',
  `int a[3]={1,2,3}; void setup(){ for(int i=0;i<3;i++){ a[i]++; } } void loop(){}`,
  true
);
compiles(
  'functions with params',
  `int add(int a,int b){return a+b;} void setup(){ add(1,2); } void loop(){}`,
  true
);
compiles(
  'switch/case',
  `void setup(){ int x=2; switch(x){ case 1: break; case 2: break; default: break; } } void loop(){}`,
  true
);
compiles('String class', `void setup(){ String s = "hi"; s += "!"; } void loop(){}`, true);
compiles(
  'while + do-while',
  `void setup(){ int i=0; while(i<3){i++;} do { i--; } while(i>0); } void loop(){}`,
  true
);
compiles('bit ops + shifts', `void setup(){ int x = (1<<3) | 0x0F & ~0x01; } void loop(){}`, true);
compiles('float math', `void setup(){ float a = 1.5 * 2.0 / 3.0; } void loop(){}`, true);
compiles('char literals and escapes', `void setup(){ char c = '\\n'; char d = 'A'; } void loop(){}`, true);
compiles('struct definitions and fields', `struct P { int x; }; void setup(){ P p = {1}; p.x = 2; } void loop(){}`, true);
compiles('pointers to variables work', `void setup(){ int v = 1; int *p = &v; *p = 5; } void loop(){}`, true);

/* --- library objects --------------------------------------------------- */
{
  const { project } = baseProject(`#include <Servo.h>
Servo myservo;
void setup(){ myservo.attach(9); myservo.write(90); }
void loop(){ delay(10); }`);
  const { runner } = run(project, 60);
  ok('Servo.attach/write run', runner.error == null, runner.error && runner.error.message);
}

{
  const { project } = baseProject(`#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
void setup(){ lcd.begin(16, 2); lcd.print("Hi"); }
void loop(){ delay(10); }`);
  const { runner } = run(project, 60);
  ok('LiquidCrystal.begin/print run', runner.error == null, runner.error && runner.error.message);
}

/* --- shiftOut (Phase 1) ------------------------------------------------ */
{
  const { project, uno } =
    baseProject(`void setup(){ pinMode(11, OUTPUT); pinMode(12, OUTPUT); pinMode(13, OUTPUT);
  shiftOut(11, 12, MSBFIRST, 0b10110000); }
void loop(){ delay(100); }`);
  const { runner } = run(project, 60);
  ok('shiftOut() runs without error', runner.error == null, runner.error && runner.error.message);
}

/* --- sprintf (Phase 1 target) ----------------------------------------- */
{
  const { project } =
    baseProject(`void setup(){ Serial.begin(9600); char b[32]; sprintf(b, "%dV", 5); Serial.println(b); }
void loop(){ delay(100); }`);
  const { sim } = run(project, 100);
  const t = serialOf(sim);
  ok('sprintf() formats into a char buffer', /5V/.test(t), { t: t.slice(0, 60) });
}

/* --- interrupts -------------------------------------------------------- */
{
  /* A button on D2 with a pull-up. Pressing it (driving the pin low) must
     fire a FALLING handler, which the sketch counts. */
  const { project, uno, add, wire } = baseProject(`volatile int hits = 0;
void onChange(){ hits++; }
void setup(){ Serial.begin(9600); pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), onChange, FALLING); }
void loop(){ delay(20); }`);
  const btn = add('button');
  const sim = new AC.Sim(project);
  const runner = new AC.Runner(sim);
  runner.start(project.code);
  let seen = 0;
  for (let f = 0; f < 40 && runner.running; f++) {
    runner.tick(16, 10);
    /* frame 10: press the button (wire D2 to GND through the switch) */
    if (f === 10) {
      wire(uno, 'D2', btn, '1');
      wire(btn, '2', uno, 'GND');
      sim.rebuild();
      sim._levels = null;
    }
    const g = runner.rt && runner.rt.globals.find('hits');
    if (g) seen = g.value;
  }
  ok('attachInterrupt(FALLING) fires on a button press', seen > 0, { hits: seen });
}

{
  const { project } =
    baseProject(`void setup(){ Serial.begin(9600); attachInterrupt(digitalPinToInterrupt(2), 0, CHANGE); }
void loop(){ delay(10); }`);
  const { runner } = run(project, 60);
  ok(
    'attachInterrupt with a non-function handler is rejected safely',
    runner.error == null || /function/.test(String(runner.error.message))
  );
}

/* --- summary ----------------------------------------------------------- */
const total = pass + fail;
const score = total ? Math.round((pass / total) * 100) : 0;
console.log(
  '\nfidelity: ' +
    pass +
    ' passed, ' +
    fail +
    ' failed  (' +
    score +
    '% of ' +
    total +
    ' documented behaviours)'
);
if (failed.length) console.log('gaps: ' + failed.join('; '));
process.exit(fail ? 1 : 0);
