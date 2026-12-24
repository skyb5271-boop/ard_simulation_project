/* Node tests for the Scratch block model, C++ generator and converter */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
['core.js', 'lexer.js', 'parser.js', 'scratch.js'].forEach((name) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8'), ctx, { filename: name });
});
const AC = ctx.AC;
const S = AC.Scratch;

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    console.log('  \u2717 ' + name + (extra !== undefined ? '  \u2192 ' + JSON.stringify(extra) : ''));
  }
}

function compileOk(code) {
  try {
    AC.compile(code);
    return true;
  } catch (e) {
    return false;
  }
}

function blockTypes(model) {
  const out = [];
  const walk = (list) => {
    (list || []).forEach((b) => {
      out.push(b.type);
      walk(b.children);
      walk(b.elseChildren);
    });
  };
  walk(model.setup);
  walk(model.loop);
  return out;
}

const STARTER = `// Welcome to CircuitLab.
// Wire parts on the canvas, then press Run (or Ctrl+Enter).

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
`;

console.log('\nS. Scratch blocks — model, generator, converter');
{
  ok('AC.Scratch exported', !!S && typeof S.toCode === 'function' && typeof S.fromCode === 'function');
  ok(
    'block catalogue has the expected families',
    !!S.BLOCKS['control.wait'] &&
      !!S.BLOCKS['pins.digitalWrite'] &&
      !!S.BLOCKS['serial.printlnText'] &&
      !!S.BLOCKS['vars.setVar'] &&
      !!S.BLOCKS['sound.tone']
  );

  /* Empty program */
  const emptyCode = S.toCode(S.empty());
  ok('empty program compiles', compileOk(emptyCode));
  ok(
    'empty program has setup and loop',
    /void setup\(\) \{\}/.test(emptyCode.replace(/\n/g, '')) || /void setup\(\) \{\n\}/.test(emptyCode)
  );
  ok('empty program round-trips with no blocks', S.countBlocks(S.fromCode(emptyCode).scratch) === 0);

  /* Starter code -> blocks */
  const starterConv = S.fromCode(STARTER);
  ok('starter converts', starterConv.ok);
  ok(
    'starter needs no raw blocks',
    starterConv.raw === 0 && starterConv.extraTop === 0,
    starterConv.raw + '/' + starterConv.extraTop
  );
  const types = blockTypes(starterConv.scratch);
  ok('starter setup has pinMode', types.indexOf('pins.pinMode') >= 0);
  ok(
    'starter loop has digitalWrite + wait',
    types.indexOf('pins.digitalWrite') >= 0 && types.indexOf('control.wait') >= 0
  );
  ok('starter block count is 5', S.countBlocks(starterConv.scratch) === 5);
  const starterOut = S.toCode(starterConv.scratch);
  ok('starter generated code compiles', compileOk(starterOut));
  const starterAgain = S.fromCode(starterOut);
  ok('starter round-trip is stable', S.toCode(starterAgain.scratch) === starterOut);

  /* Complex conversion */
  const complex = `int threshold = 400;
int count = 0;
void setup() {
  pinMode(13, OUTPUT);
  pinMode(8, OUTPUT);
  Serial.begin(9600);
  Serial.println("Ready");
}
void loop() {
  int v = analogRead(A0);
  Serial.print("v=");
  Serial.println(v);
  if (v > threshold) {
    digitalWrite(13, HIGH);
    tone(8, 440, 200);
  } else {
    digitalWrite(13, LOW);
    noTone(8);
  }
  for (int i = 0; i < 3; i++) {
    analogWrite(9, v / 4);
    delay(100);
  }
  count++;
  while (count < 5) { count += 1; }
}
`;
  const cc = S.fromCode(complex);
  ok('complex code converts', cc.ok);
  ok('complex code needs no raw blocks', cc.raw === 0 && cc.extraTop === 0, cc.raw + '/' + cc.extraTop);
  const ct = blockTypes(cc.scratch);
  ok('if/else block found', ct.indexOf('control.ifElse') >= 0);
  ok('repeat block found', ct.indexOf('control.repeat') >= 0);
  ok('while block found', ct.indexOf('control.while') >= 0);
  ok('serial text block found', ct.indexOf('serial.printlnText') >= 0);
  ok('serial value block found', ct.indexOf('serial.printlnValue') >= 0);
  ok('tone block found', ct.indexOf('sound.tone') >= 0);
  ok('variables detected', cc.scratch.vars.length === 3, cc.scratch.vars.map((x) => x.name).join(','));
  const complexOut = S.toCode(cc.scratch);
  ok('complex generated code compiles', compileOk(complexOut));
  ok('complex round-trip is stable', S.toCode(S.fromCode(complexOut).scratch) === complexOut);

  /* Auto pinMode for beginners */
  const model = S.empty();
  model.loop.push(S.createBlock('pins.digitalWrite', { pin: '13', value: 'HIGH' }));
  const autoCode = S.toCode(model);
  ok(
    'digitalWrite adds a setup pinMode automatically',
    /void setup\(\) \{\n {2}pinMode\(13, OUTPUT\);\n\}/.test(autoCode)
  );
  const autoBack = S.fromCode(autoCode).scratch;
  ok(
    'auto pinMode converts back to an explicit block',
    autoBack.setup.some((b) => b.type === 'pins.pinMode')
  );
  ok('auto pinMode does not duplicate', autoBack.setup.filter((b) => b.type === 'pins.pinMode').length === 1);

  /* Explicit pinMode is respected, INPUT modes preserved */
  const inputModel = S.empty();
  inputModel.setup.push(S.createBlock('pins.pinMode', { pin: '2', mode: 'INPUT_PULLUP' }));
  inputModel.loop.push(S.createBlock('pins.digitalWrite', { pin: '13', value: 'digitalRead(2)' }));
  const inCode = S.toCode(inputModel);
  ok('INPUT_PULLUP is kept', /pinMode\(2, INPUT_PULLUP\);/.test(inCode));
  ok('expression values are emitted', /digitalWrite\(13, digitalRead\(2\)\);/.test(inCode));

  /* Text escaping and variables */
  const vModel = S.empty();
  vModel.vars.push({ name: 'my value', type: 'int', init: '0' });
  vModel.loop.push(S.createBlock('vars.setVar', { var: 'my value', value: '5' }));
  vModel.loop.push(S.createBlock('vars.changeVar', { var: 'my value', value: '2' }));
  vModel.loop.push(S.createBlock('serial.printlnText', { text: 'say "hi" \\ ok' }));
  const vCode = S.toCode(vModel);
  ok('variable names are sanitised to identifiers', /int my_value = 0;/.test(vCode));
  ok('set and change blocks emit C++', /my_value = 5;/.test(vCode) && /my_value \+= 2;/.test(vCode));
  ok('text blocks escape quotes', /Serial\.println\("say \\"hi\\" \\\\ ok"\);/.test(vCode));
  ok('variable program compiles', compileOk(vCode));

  /* Unsupported C++ is preserved, never dropped */
  const extras = `#include <Servo.h>
Servo arm;
int leds[3] = {3, 5, 6};
int add(int a, int b) {
  return a + b;
}
void setup() {
  arm.attach(9);
  pinMode(3, OUTPUT);
}
void loop() {
  arm.write(90);
  digitalWrite(leds[0], HIGH);
  delay(add(2, 3));
}
`;
  const ex = S.fromCode(extras);
  ok('unsupported code still converts', ex.ok);
  ok('raw statements become C++ blocks', ex.raw >= 2, ex.raw);
  ok('top-level items are kept as extra C++', ex.extraTop >= 3, ex.extraTop);
  const exOut = S.toCode(ex.scratch);
  ok('kept C++ compiles', compileOk(exOut));
  ok('#include line is preserved', /#include <Servo\.h>/.test(exOut));
  ok('helper function is preserved', /int add\(int a, int b\)/.test(exOut));
  ok('array declaration is preserved', /int leds\[3\] = \{3, 5, 6\};/.test(exOut));
  ok('raw block is marked in the model', blockTypes(ex.scratch).indexOf('control.raw') >= 0);
  ok('extra round-trip is stable', S.toCode(S.fromCode(exOut).scratch) === exOut);

  /* Invalid C++ fails cleanly */
  const bad = S.fromCode('void setup( {');
  ok(
    'broken C++ returns ok:false with a message',
    bad.ok === false && typeof bad.error === 'string' && bad.error.length > 0
  );

  /* Sanitising hostile / corrupt data */
  const dirty = {
    vars: [
      { name: '1 bad name!', init: '0' },
      { name: 'dup', init: '1' },
      { name: 'dup', init: '2' },
    ],
    setup: [
      { type: 'pins.digitalWrite', fields: { pin: 'not-a-pin', value: 'HIGH' } },
      { type: 'bogus.block' },
      'nope',
    ],
    loop: [
      {
        type: 'control.repeat',
        fields: { times: '5' },
        children: [{ type: 'control.wait', fields: { ms: '10' } }],
      },
    ],
    extraTop: ['int helperHolder = 1;', 42],
  };
  const clean = S.sanitize(dirty);
  ok('unknown blocks are dropped', blockTypes(clean).indexOf('bogus.block') < 0);
  ok('invalid pins fall back to a valid pin', clean.setup[0].fields.pin === '13');
  ok(
    'variable names are cleaned and deduplicated',
    clean.vars.length === 2 && /^[A-Za-z_]/.test(clean.vars[0].name),
    clean.vars
  );
  ok('nested blocks survive sanitising', S.countBlocks(clean) === 3, S.countBlocks(clean));
  ok(
    'non-string extraTop entries are dropped',
    clean.extraTop.length === 1 && clean.extraTop[0] === 'int helperHolder = 1;'
  );
  ok('sanitised model compiles', compileOk(S.toCode(clean)));

  /* set/change blocks declare missing variables */
  const missingVar = {
    vars: [],
    setup: [],
    loop: [{ type: 'vars.setVar', fields: { var: 'My Counter', value: '3' } }],
  };
  const mv = S.sanitize(missingVar);
  ok(
    'a variable referenced by a block is declared',
    mv.vars.length === 1 && mv.vars[0].name === 'My_Counter',
    mv.vars
  );
  ok('undeclared-variable program compiles', compileOk(S.toCode(mv)));

  /* if/else and repeat nesting renders correctly */
  const nested = S.empty();
  const ifElse = S.createBlock('control.ifElse', { cond: 'digitalRead(2) == HIGH' });
  ifElse.children.push(S.createBlock('pins.digitalWrite', { pin: '13', value: 'HIGH' }));
  ifElse.elseChildren.push(S.createBlock('pins.digitalWrite', { pin: '13', value: 'LOW' }));
  nested.loop.push(ifElse);
  const nestedCode = S.toCode(nested);
  ok(
    'if/else emits both branches',
    /if \(digitalRead\(2\) == HIGH\) \{[\s\S]*digitalWrite\(13, HIGH\);[\s\S]*\} else \{[\s\S]*digitalWrite\(13, LOW\);/.test(
      nestedCode
    )
  );
  ok('nested program compiles', compileOk(nestedCode));
  ok(
    'nested program round-trips',
    blockTypes(S.fromCode(nestedCode).scratch).filter((x) => x === 'control.ifElse').length === 1
  );

  /* Interpolation-free template catalogue sanity: every block can be created and compiled */
  let allOk = true;
  Object.keys(S.BLOCKS).forEach((type) => {
    if (type === 'vars.setVar' || type === 'vars.changeVar') return;
    const m = S.empty();
    const b = S.createBlock(type);
    if (type === 'control.raw') b.fields.code = 'digitalWrite(13, HIGH);';
    if (b.children) b.children = [];
    m.setup.push(b);
    // Some blocks need variables to reference; skip variable blocks above.
    const code = S.toCode(m);
    if (!compileOk(code)) {
      allOk = false;
      console.log('    compile failed for', type, '\n' + code);
    }
  });
  ok('every block type generates compilable C++', allOk);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
