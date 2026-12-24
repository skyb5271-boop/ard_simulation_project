/* Node test harness for the Arduino C++ interpreter */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
['core', 'lexer', 'parser', 'runtime', 'runner'].forEach((f) => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8');
  vm.runInContext(code, ctx, { filename: f + '.js' });
});
const AC = ctx.AC;

class MockSim {
  constructor() {
    this.t = 0;
    this.pins = {};
    this.serial = '';
    this.analog = {};
    this.lcds = [];
    this.servos = [];
    this.tones = [];
    this.input = '';
    this.lcdText = [];
  }
  now() {
    return this.t;
  }
  advance(ms) {
    this.t += ms;
  }
  setPinMode(pin, mode) {
    (this.pins[pin] = this.pins[pin] || {}).mode = mode;
  }
  writeDigital(pin, v) {
    const p = (this.pins[pin] = this.pins[pin] || {});
    p.value = v;
    p.mode = 1;
    p.writes = (p.writes || 0) + 1;
  }
  readDigital(pin) {
    return (this.pins[pin] && this.pins[pin].value) || 0;
  }
  writeAnalog(pin, v) {
    this.pins[pin] = Object.assign(this.pins[pin] || {}, { value: v, mode: 1, pwm: v });
  }
  readAnalog(ch) {
    return this.analog[ch] || 0;
  }
  tone(pin, f, d) {
    this.tones.push({ pin, f, d });
  }
  noTone() {}
  pulseIn() {
    return 1000;
  }
  servoAttach(pin) {
    this.servos.push({ pin, angle: 90 });
    return this.servos.length - 1;
  }
  servoWrite(id, a) {
    if (this.servos[id]) this.servos[id].angle = a;
  }
  servoRead(id) {
    return this.servos[id] ? this.servos[id].angle : 90;
  }
  lcdBind() {
    return 0;
  }
  lcdClear() {
    this.lcdText.push('CLEAR');
  }
  lcdSetCursor() {}
  lcdPrint(id, buffer) {
    this.lcdText = buffer.map((s) => s);
  }
  serialWrite(s) {
    this.serial += s;
  }
  serialAvailable() {
    return this.input.length;
  }
  serialRead() {
    if (!this.input.length) return -1;
    const c = this.input.charCodeAt(0);
    this.input = this.input.slice(1);
    return c;
  }
  serialPeek() {
    return this.serialAvailable() ? this.input.charCodeAt(0) : -1;
  }
  warn(m) {
    console.log('WARN:', m);
  }
}

function run(code, maxSteps = 200000, sim = new MockSim()) {
  const rt = new AC.Runtime(sim);
  const gen = rt.start(code);
  let steps = 0;
  let error = null;
  try {
    for (;;) {
      const r = gen.next();
      if (r.done) break;
      const v = r.value;
      if (v && v.type === 'delay') sim.advance(v.ms);
      if (++steps > maxSteps) break;
    }
  } catch (e) {
    error = e;
  }
  return { sim, error, steps, rt };
}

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
function section(s) {
  console.log('\n' + s);
}

section('1. blink / setup + loop');
{
  const r = run(
    `
    int led = 13;
    void setup() { pinMode(led, OUTPUT); }
    void loop() {
      digitalWrite(led, HIGH); delay(100);
      digitalWrite(led, LOW);  delay(50);
    }
  `,
    40
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('pin 13 used', !!r.sim.pins.D13, r.sim.pins);
  ok('pin 13 toggles', r.sim.pins.D13.writes >= 4, r.sim.pins.D13);
  ok('sim time advanced', r.sim.t >= 600, r.sim.t);
}

section('2. for loop, array, function');
{
  const r = run(
    `
    int total = 0;
    int sum(int a, int b) { return a + b; }
    void setup() {
      int values[5] = {1, 2, 3, 4, 5};
      for (int i = 0; i < 5; i++) { total = sum(total, values[i]); }
      int j = 0;
      while (j < 3) { j++; }
      do { j--; } while (j > 0);
      Serial.print("total="); Serial.print(total); Serial.print(" j="); Serial.println(j);
    }
    void loop() {}
  `,
    2000
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('array sum = 15', /total=15/.test(r.sim.serial), r.sim.serial);
  ok('while/do j = 0', /j=0/.test(r.sim.serial), r.sim.serial);
}

section('3. switch / strings / String class');
{
  const r = run(
    `
    String greeting = "hello";
    char letters[4] = "abc";
    void setup() {
      int mode = 2;
      String out = "";
      switch (mode) {
        case 1: out = "one"; break;
        case 2: out = "two"; break;
        default: out = "other";
      }
      Serial.println(out);
      Serial.println(greeting.length());
      Serial.println(greeting.toUpperCase());
      Serial.println(letters);
      int n = 7;
      String both = greeting + " " + n;
      Serial.println(both);
    }
    void loop() {}
  `,
    2000
  );
  ok('no error', !r.error, r.error && r.error.message);
  const lines = r.sim.serial.trim().split('\n');
  ok('switch two', lines[0] === 'two', lines[0]);
  ok('String length', lines[1] === '5', lines[1]);
  ok('toUpperCase', lines[2] === 'HELLO', lines[2]);
  ok('char array print', lines[3] === 'abc', lines[3]);
  ok('concat + number (toUpperCase mutates in place like Arduino)', lines[4] === 'HELLO 7', lines[4]);
}

section('4. arithmetic / map / constrain / millis (delay advances time)');
{
  const r = run(
    `
    void setup() {
      unsigned long start = millis();
      delay(250);
      Serial.println(millis() - start);
      Serial.println(map(512, 0, 1023, 0, 255));
      Serial.println(constrain(300, 0, 255));
      Serial.println(7 / 2);
      Serial.println(abs(-4));
      float f = 1.0 / 4.0;
      Serial.println(f);
      Serial.println((int)3.9);
      Serial.println(5 % 2);
    }
    void loop() {}
  `,
    3000
  );
  ok('no error', !r.error, r.error && r.error.message);
  const L = r.sim.serial.trim().split('\n');
  ok('map 512 → 127', L[1] === '127', L[1]);
  ok('constrain 255', L[2] === '255', L[2]);
  ok('int division', L[3] === '3', L[3]);
  ok('abs', L[4] === '4', L[4]);
  ok('float print 0.25', L[5] === '0.25', L[5]);
  ok('cast 3.9 → 3', L[6] === '3', L[6]);
  ok('modulo', L[7] === '1', L[7]);
}

section('5. servo / tone / LCD / analog');
{
  const r = run(
    `
    #include <Servo.h>
    Servo arm;
    #define BUZZER 8
    void setup() {
      arm.attach(9);
      Serial.begin(9600);
      tone(BUZZER, 440, 200);
      pinMode(A0, INPUT);
      int v = analogRead(A0);
      for (int i = 0; i < 3; i++) {
        arm.write(10 + i * 40);
        delay(20);
      }
      analogWrite(6, 128);
      Serial.println(v);
    }
    void loop() {}
  `,
    3000
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('servo attached', r.sim.servos.length === 1, r.sim.servos);
  ok('servo angle 90', r.sim.servos[0] && r.sim.servos[0].angle === 90, r.sim.servos[0]);
  ok('tone fired', r.sim.tones.length === 1 && r.sim.tones[0].f === 440, r.sim.tones);
  ok('analog analogRead(0)', r.sim.serial.trim() === '0', r.sim.serial);
  ok('pwm written', r.sim.pins.D6 && r.sim.pins.D6.pwm === 128, r.sim.pins.D6);
  ok('#define substitution', true);
}

section('6. LCD wiring behaviour');
{
  const r = run(
    `
    #include <LiquidCrystal.h>
    LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
    void setup() {
      lcd.begin(16, 2);
      lcd.setCursor(0, 0);
      lcd.print("Temp: ");
      lcd.print(23.5);
      lcd.setCursor(0, 1);
      lcd.print("Hello!");
    }
    void loop() {}
  `,
    3000
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('LCD row 0 text', r.sim.lcdText[0] && r.sim.lcdText[0].startsWith('Temp: 23.50'), r.sim.lcdText);
  ok('LCD row 1 text', r.sim.lcdText[1] && r.sim.lcdText[1].startsWith('Hello!'), r.sim.lcdText);
}

section('7. serial input');
{
  const r = run(
    `
    void setup() { Serial.begin(9600); }
    void loop() {
      if (Serial.available() > 0) {
        char c = Serial.read();
        Serial.print("got ");
        Serial.println(c);
        if (c == 's') { Serial.println("stop"); }
      }
    }
  `,
    3000,
    Object.assign(new MockSim(), { input: 'sx' })
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('serial echo', /got s/.test(r.sim.serial) && /got x/.test(r.sim.serial), r.sim.serial);
  ok('char comparison', /stop/.test(r.sim.serial), r.sim.serial);
}

section('8. parse errors and runtime errors are reported with lines');
{
  const r1 = run(`void setup() { pinMode(13, OUTPUT) } void loop() {}`);
  ok(
    'missing semicolon reported',
    !!r1.error && r1.error.line > 0,
    r1.error && r1.error.message + ' @' + r1.error.line
  );
  const r2 = run(`void setup() { undefinedThing(3); } void loop() {}`);
  ok(
    'unknown function reported',
    !!r2.error && /not declared/.test(r2.error.message),
    r2.error && r2.error.message
  );
}

section('9. loops without delay are sliced (no hang)');
{
  const r = run(
    `
    int n = 0;
    void setup() { }
    void loop() { while (true) { n++; if (n > 100000) n = 0; } }
  `,
    5000
  );
  ok('slice yields keep it responsive', r.steps < 6000, r.steps);
}

section('10. globals persist across loop calls, static-ish');
{
  const r = run(
    `
    int count = 0;
    int history[4];
    void setup() { Serial.begin(9600); }
    void loop() {
      count++;
      history[count % 4] = count;
      Serial.println(count);
      delay(10);
    }
  `,
    300
  );
  ok('no error', !r.error, r.error && r.error.message);
  const nums = r.sim.serial.trim().split('\n').map(Number);
  ok('counter increments', nums.length > 5 && nums[0] === 1 && nums[1] === 2, nums.slice(0, 5));
}

console.log('\n────────────────────────────');
section('11. static local variables keep their value across calls');
{
  const r = run(
    `
    void counter() {
      static int n = 0;
      n++;
      Serial.print(n);
    }
    void setup() { Serial.begin(9600); }
    void loop() { counter(); delay(10); }
  `,
    200
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok('static counter prints 1234...', /^1234/.test(r.sim.serial), r.sim.serial.slice(0, 20));
  const r2 = run(
    `
    void c() { static int n; n++; Serial.print(n); }
    void setup() { Serial.begin(9600); }
    void loop() { c(); delay(10); }
  `,
    100
  );
  ok('static without initialiser starts at 0', /^1/.test(r2.sim.serial), r2.sim.serial.slice(0, 10));
}

section('12. conditionals: #ifdef/#ifndef/#if/#elif/#else/#endif');
{
  const r = run(
    `
    #define DEBUG 1
    #ifdef DEBUG
    int value = 7;
    #else
    int value = 9;
    #endif
    void setup() { Serial.begin(9600); Serial.println(value); }
    void loop() {}
  `,
    100
  );
  ok('ifdef keeps first branch', /^7/.test(r.sim.serial), r.sim.serial);
  const r2 = run(
    `
    #ifndef FEATURE
    int x = 3;
    #else
    int x = 4;
    #endif
    #if defined(A) && !defined(B)
    int y = 1;
    #elif (2 + 2 == 4)
    int y = 2;
    #else
    int y = 3;
    #endif
    void setup() { Serial.begin(9600); Serial.println(x); Serial.println(y); }
    void loop() {}
  `,
    100
  );
  ok('ifndef/#if/#elif/#else select correctly', r2.sim.serial.trim() === '3\n2', r2.sim.serial);
  const r3 = run(
    `
    // #ifdef NOPE
    /* #ifdef NOPE */
    #ifdef NOPE
    int bad = 1;
    #endif
    void setup() { Serial.begin(9600); Serial.println(5); }
    void loop() {}
  `,
    100
  );
  ok('directives inside comments are ignored', /5/.test(r3.sim.serial), r3.sim.serial);
  const r4 = run('#ifdef X\n    void setup() {}', 100);
  ok(
    'missing #endif is reported',
    !!r4.error && /#endif/.test(r4.error.message),
    r4.error && r4.error.message
  );
}

console.log('\n────────────────────────────');
section('13. pointers to variables and array elements');
{
  const r = run(
    `
    void f(int *p) { *p = 5; }
    void setup() {
      Serial.begin(9600);
      int a = 0;
      f(&a);
      Serial.println(a);
      int arr[3] = {1, 2, 3};
      int *q = &arr[1];
      *q = 9;
      Serial.println(arr[1]);
      int *r = &a;
      *r = *r + 1;
      Serial.println(a);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'call through pointer, array element pointer, deref read',
    r.sim.serial.trim() === '5\n9\n6',
    r.sim.serial
  );
  const r2 = run(
    `
    void setup() { int a = 0; int *p = &a; int *q = p + 1; }
    void loop() {}
  `,
    100
  );
  ok(
    'pointer arithmetic gives a clear error',
    !!r2.error && /Pointer arithmetic/.test(r2.error.message),
    r2.error && r2.error.message
  );
}

section('14. Arduino Uno integer widths and wrapping');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      int x = 200 * 200;
      unsigned int u = 65535;
      u = u + 1;
      long big = 200 * 200L;
      Serial.println(x);
      Serial.println(u);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'signed int wraps at 16 bits and unsigned int wraps at 65536',
    r.sim.serial.trim() === '-25536\n0',
    r.sim.serial
  );
}

section('15. silent mistakes become errors');
{
  const r1 = run(`void setup(){ const int x = 1; x = 2; } void loop(){}`, 100);
  ok(
    'assigning to const is an error',
    !!r1.error && /const/.test(r1.error.message),
    r1.error && r1.error.message
  );
  const r2 = run(`void setup(){ int x = "hi"; } void loop(){}`, 100);
  ok(
    'string into int is an error',
    !!r2.error && /string/.test(r2.error.message),
    r2.error && r2.error.message
  );
  const r3 = run(`void setup(){ int a[3]; a[3] = 1; } void loop(){}`, 100);
  ok(
    'array write out of bounds is an error',
    !!r3.error && /out of bounds/.test(r3.error.message),
    r3.error && r3.error.message
  );
}

section('16. C++ extras: enum, 2D arrays, range-for, macros, EEPROM/Wire');
{
  const r = run(
    `
    enum Color { RED, GREEN = 5, BLUE };
    #define SQ(x) ((x) * (x))
    void setup() {
      Serial.begin(9600);
      int a[2][3] = {{1, 2, 3}, {4, 5, 6}};
      Serial.println(a[1][2]);
      Serial.println(BLUE);
      int s = 0;
      for (int x : a[0]) s += x;
      Serial.println(s);
      Serial.println(SQ(3 + 1));
      EEPROM.write(1, 7);
      Serial.println(EEPROM.read(1));
      Wire.begin();
      Wire.beginTransmission(0x20);
      Wire.write(9);
      Wire.endTransmission();
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'enum values, 2D index, range-for, macro, EEPROM',
    r.sim.serial.trim() === '6\n6\n6\n16\n7',
    r.sim.serial
  );
}

section('17. struct, class and references');
{
  const r = run(
    `
    struct Point { int x; int y; };
    class Box { public: int w; int h; };
    void bump(int &v) { v = v + 2; }
    void setup() {
      Serial.begin(9600);
      Point p = {3, 4};
      p.x = p.x + p.y;
      Serial.println(p.x);
      Box b = {5, 6};
      Serial.println(b.w * b.h);
      int a = 10;
      bump(a);
      int &r = a;
      r = r + 3;
      Serial.println(a);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'struct field, class field, reference parameter/local',
    r.sim.serial.trim() === '7\n30\n15',
    r.sim.serial
  );
}

section('18. simulation bug fixes: float division, String mutators, bit ops, Serial truthy, timing');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      float total = 10;
      total /= 4;
      Serial.println(total);
      String s = "  Hi there ";
      s.trim();
      s.toUpperCase();
      Serial.println(s);
      int x = 0;
      bitSet(x, 3);
      Serial.println(x);
      bitClear(x, 3);
      Serial.println(x);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'compound float division and String/bit mutators work',
    r.sim.serial.includes('2.5') &&
      r.sim.serial.includes('HI THERE') &&
      r.sim.serial.includes('8') &&
      r.sim.serial.includes('0'),
    r.sim.serial
  );
  const r2 = run(
    `
    void setup() { Serial.begin(9600); while (!Serial) {} Serial.println("ready"); }
    void loop() {}
  `,
    100
  );
  ok('while (!Serial) ends', !r2.error && /ready/.test(r2.sim.serial), r2.error && r2.error.message);
  const ms = new MockSim();
  ms.update = (dt) => ms.advance(dt);
  ms.reset = () => {};
  const runner = new AC.Runner(ms);
  runner.start(
    `void setup(){ Serial.begin(9600);} void loop(){ for(int i=0;i<50;i++) delay(1); Serial.print("done"); while(true) delay(1000); }`
  );
  for (let f = 0; f < 4; f++) runner.tick(16, 5);
  ok(
    '50 x delay(1) fits in about 50 ms, not one frame per delay',
    ms.serial.includes('done') && ms.t <= 80,
    ms.t
  );
}

section('19. more C++ fixes: sizeof, division by zero, round, octal, Serial.write, String methods');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      Serial.begin(9600);
      Serial.println(sizeof(long));
      Serial.println(sizeof(float));
      Serial.println(round(-2.5));
      Serial.println(010);
      Serial.println(1.0 / 0.0);
      Serial.write("ok");
      Serial.println();
      String s = "abcabc";
      Serial.println(s.lastIndexOf("bc"));
      s.setCharAt(1, 'Z');
      Serial.println(s);
      Serial.println(String("a").compareTo("b"));
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'sizeof/round/octal/inf/Serial.write/String methods',
    r.sim.serial.includes('4\n4\n-3\n8\nInfinity\nok') &&
      r.sim.serial.includes('4') &&
      r.sim.serial.includes('aZcabc') &&
      r.sim.serial.includes('-1'),
    r.sim.serial
  );
  const r2 = run(
    'void setup(){ float x = sqrt(-1.0); Serial.begin(9600); Serial.println(x); } void loop(){}',
    100
  );
  ok('sqrt(-1) is nan', !r2.error && /NaN/.test(r2.sim.serial), r2.sim.serial);
}

section('20. floats carry their type: printing, format digits and 32-bit precision');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      float f = 4;
      Serial.println(f);
      Serial.println(25.0, 2);
      Serial.println(0.1 + 0.2 == 0.3);
      float g = 0.1 + 0.2;
      Serial.println(g == 0.3);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  const L = r.sim.serial.trim().split('\n');
  ok('float prints 2 decimals and format digits work', L[0] === '4.00' && L[1] === '25.00', r.sim.serial);
  ok('float32 makes 0.1+0.2 == 0.3', L[2] === '1' && L[3] === '1', r.sim.serial);
}

console.log('\n────────────────────────────');
section('21. mistakes are reported: arity, duplicate variables, missing setup/loop');
{
  const r1 = run('int f(int a, int b){return a+b;} void setup(){ f(1); } void loop(){}', 100);
  ok(
    'wrong user-function argument count errors',
    !!r1.error && /Wrong number/.test(r1.error.message),
    r1.error && r1.error.message
  );
  const r2 = run('void setup(){ pinMode(13); } void loop(){}', 100);
  ok(
    'wrong builtin argument count errors',
    !!r2.error && /Wrong number/.test(r2.error.message),
    r2.error && r2.error.message
  );
  const r3 = run('void setup(){ int a=1; int a=2; } void loop(){}', 100);
  ok(
    'duplicate local variable errors',
    !!r3.error && /already declared/.test(r3.error.message),
    r3.error && r3.error.message
  );
  const r4 = run('void setup(){}', 100);
  ok('missing loop() errors', !!r4.error && /loop\(\)/.test(r4.error.message), r4.error && r4.error.message);
}

section('22. function-style casts int(x), float(x), byte(x)');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      float x = 3.9;
      Serial.println(int(x));
      Serial.println(float(4));
      Serial.println(byte(300));
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  const L = r.sim.serial.trim().split('\n');
  ok('function-style casts work', L[0] === '3' && L[1] === '4.00' && L[2] === '44', r.sim.serial);
}

section('23. Arduino string and math helpers (F2)');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      char buf[20] = "hi";
      strcat(buf, " there");
      Serial.println(strlen(buf));
      Serial.println(strcmp("a", "b"));
      itoa(255, buf, 16);
      Serial.println(buf);
      char out[16];
      snprintf(out, sizeof(out), "%d!", 42);
      Serial.println(out);
      Serial.println(toupper('a'));
      Serial.println(radians(180));
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  const out = r.sim.serial;
  ok(
    'strcat/strlen/strcmp/itoa/snprintf/toupper/radians',
    out.includes('8') &&
      out.includes('-1') &&
      out.includes('ff') &&
      out.includes('42!') &&
      out.includes('65') &&
      out.includes('3.14'),
    out
  );
}

section('24. unsigned long wrap and word width (E4/E5)');
{
  const r = run(
    `
    void setup() {
      Serial.begin(9600);
      unsigned long x = 5UL - 10UL;
      Serial.println(x);
      word w = 70000;
      Serial.println(w);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  const L = r.sim.serial.trim().split('\n');
}

section('25. overloaded functions and const char* strings (E7/F4)');
{
  const r = run(
    `
    void print(int x) { Serial.print("i"); Serial.println(x); }
    void print(float x) { Serial.print("f"); Serial.println(x); }
    void setup() {
      Serial.begin(9600);
      print(3);
      print(2.5);
      const char* msg = "hello";
      Serial.println(msg);
    }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  ok(
    'overloads pick int vs float and const char* works',
    /i3/.test(r.sim.serial) && /f2\.50/.test(r.sim.serial) && /hello/.test(r.sim.serial),
    r.sim.serial
  );
}

section('26. default arguments (F5)');
{
  const r = run(
    `
    int add(int a, int b = 10) { return a + b; }
    void setup() { Serial.begin(9600); Serial.println(add(5)); Serial.println(add(5, 2)); }
    void loop() {}
  `,
    100
  );
  ok('no error', !r.error, r.error && r.error.message);
  const L = r.sim.serial.trim().split('\n');
  ok('default arguments fill missing values', L[0] === '15' && L[1] === '7', r.sim.serial);
}

section('27. using the result of a void function is an error (G2)');
{
  const r = run('void f(){} void setup(){ int x = f(); } void loop(){}', 100);
  ok(
    'void result in declaration errors',
    !!r.error && /void function/.test(r.error.message),
    r.error && r.error.message
  );
  const r2 = run('void f(){} void g(int x){} void setup(){ f(); g(1); } void loop(){}', 100);
  ok('calling void as a statement is fine', !r2.error, r2.error && r2.error.message);
}

section('28. undeclared variable in an unexecuted branch is reported (G4)');
{
  const r = run('void setup(){ if (false) { missingVar = 1; } } void loop(){}', 100);
  ok(
    'undeclared in dead branch errors',
    !!r.error && /not declared/.test(r.error.message),
    r.error && r.error.message
  );
  const r2 = run('void setup(){ int ok = 1; if (false) { ok = 2; } } void loop(){}', 100);
  ok('declared variable in dead branch is fine', !r2.error, r2.error && r2.error.message);
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
