/* CircuitLab — Scratch blocks: model, C++ generator and C++ -> blocks converter.

   A Scratch program is plain data stored on the project:

     scratch = {
       vars:  [{ name: 'reading', type: 'int', init: '0' }],
       setup: [ block, ... ],      // "when Arduino starts"
       loop:  [ block, ... ],      // "forever"
       extraTop: [ 'Servo arm;' ]  // top-level C++ that has no block shape
     }

   Every block is { id, type, fields: { ... }, children?: [], elseChildren?: [] }.
   toCode() turns blocks into Arduino C++ that the simulator already compiles;
   fromCode() parses C++ with AC.compile and maps the AST back to blocks. Any
   statement it cannot represent is kept as a "C++ code" block (type
   'control.raw'), and unrepresentable top-level items go to extraTop, so
   converting C++ -> Scratch -> C++ never loses code. */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const MAX_DEPTH = 24;

  /* ------------------------------------------------------------ pins */

  const DIGITAL_PINS = [
    '0',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '10',
    '11',
    '12',
    '13',
    'LED_BUILTIN',
    'A0',
    'A1',
    'A2',
    'A3',
    'A4',
    'A5',
  ];
  const TONE_PINS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'];
  const PWM_PINS = ['3', '5', '6', '9', '10', '11'];
  const ANALOG_PINS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
  const PIN_LABELS = { LED_BUILTIN: '13 · LED' };
  const PIN_SETS = { digital: DIGITAL_PINS, tone: TONE_PINS, pwm: PWM_PINS, analog: ANALOG_PINS };

  /* ---------------------------------------------------------- blocks */

  /* template placeholders ({name}) are replaced by field controls in the
     editor. The template itself is a translatable phrase. */
  const BLOCKS = {
    'control.wait': {
      cat: 'control',
      template: 'wait {ms} ms',
      fields: [{ name: 'ms', kind: 'expr', def: '500', width: 5 }],
    },
    'control.repeat': {
      cat: 'control',
      template: 'repeat {times} times',
      fields: [{ name: 'times', kind: 'expr', def: '10', width: 5 }],
      body: true,
    },
    'control.if': {
      cat: 'control',
      template: 'if {cond} then',
      fields: [{ name: 'cond', kind: 'expr', def: 'digitalRead(2) == HIGH', wide: true }],
      body: true,
    },
    'control.ifElse': {
      cat: 'control',
      template: 'if {cond} then',
      fields: [{ name: 'cond', kind: 'expr', def: 'digitalRead(2) == HIGH', wide: true }],
      body: true,
      elseBody: true,
    },
    'control.while': {
      cat: 'control',
      template: 'repeat while {cond}',
      fields: [{ name: 'cond', kind: 'expr', def: 'true', wide: true }],
      body: true,
    },
    'pins.pinMode': {
      cat: 'pins',
      template: 'set pin {pin} as {mode}',
      fields: [
        { name: 'pin', kind: 'pin', set: 'digital', def: '13' },
        { name: 'mode', kind: 'choice', options: ['OUTPUT', 'INPUT', 'INPUT_PULLUP'], def: 'OUTPUT' },
      ],
    },
    'pins.digitalWrite': {
      cat: 'pins',
      template: 'set digital pin {pin} to {value}',
      fields: [
        { name: 'pin', kind: 'pin', set: 'digital', def: '13' },
        { name: 'value', kind: 'expr', def: 'HIGH', width: 6 },
      ],
    },
    'pins.analogWrite': {
      cat: 'pins',
      template: 'set PWM pin {pin} to {value}',
      fields: [
        { name: 'pin', kind: 'pin', set: 'pwm', def: '9' },
        { name: 'value', kind: 'expr', def: '128', width: 5 },
      ],
    },
    'serial.begin': {
      cat: 'serial',
      template: 'start serial at {baud} baud',
      fields: [{ name: 'baud', kind: 'expr', def: '9600', width: 6 }],
    },
    'serial.printText': {
      cat: 'serial',
      template: 'print text {text}',
      fields: [{ name: 'text', kind: 'text', def: 'Hello', wide: true }],
    },
    'serial.printlnText': {
      cat: 'serial',
      template: 'print text {text} + new line',
      fields: [{ name: 'text', kind: 'text', def: 'Hello', wide: true }],
    },
    'serial.printValue': {
      cat: 'serial',
      template: 'print value {value}',
      fields: [{ name: 'value', kind: 'expr', def: '0', wide: true }],
    },
    'serial.printlnValue': {
      cat: 'serial',
      template: 'print value {value} + new line',
      fields: [{ name: 'value', kind: 'expr', def: '0', wide: true }],
    },
    'sound.tone': {
      cat: 'sound',
      template: 'play tone on pin {pin} at {freq} Hz for {dur} ms',
      fields: [
        { name: 'pin', kind: 'pin', set: 'tone', def: '8' },
        { name: 'freq', kind: 'expr', def: '440', width: 5 },
        { name: 'dur', kind: 'expr', def: '', width: 5, placeholder: 'optional' },
      ],
    },
    'sound.noTone': {
      cat: 'sound',
      template: 'stop tone on pin {pin}',
      fields: [{ name: 'pin', kind: 'pin', set: 'tone', def: '8' }],
    },
    'vars.setVar': {
      cat: 'variables',
      template: 'set {var} to {value}',
      fields: [
        { name: 'var', kind: 'var' },
        { name: 'value', kind: 'expr', def: '0', width: 5 },
      ],
    },
    'vars.changeVar': {
      cat: 'variables',
      template: 'change {var} by {value}',
      fields: [
        { name: 'var', kind: 'var' },
        { name: 'value', kind: 'expr', def: '1', width: 5 },
      ],
    },
    'control.raw': {
      cat: 'advanced',
      template: 'C++ {code}',
      fields: [{ name: 'code', kind: 'code', def: '' }],
    },
  };

  const CATEGORIES = [
    {
      id: 'control',
      label: 'Control',
      blocks: ['control.wait', 'control.repeat', 'control.if', 'control.ifElse', 'control.while'],
    },
    { id: 'pins', label: 'Pins', blocks: ['pins.pinMode', 'pins.digitalWrite', 'pins.analogWrite'] },
    {
      id: 'serial',
      label: 'Serial',
      blocks: [
        'serial.begin',
        'serial.printText',
        'serial.printlnText',
        'serial.printValue',
        'serial.printlnValue',
      ],
    },
    { id: 'sound', label: 'Sound', blocks: ['sound.tone', 'sound.noTone'] },
    { id: 'variables', label: 'Variables', blocks: ['vars.setVar', 'vars.changeVar'] },
    { id: 'advanced', label: 'Advanced', blocks: ['control.raw'] },
  ];

  const COLORS = {
    control: '#f5a623',
    pins: '#22b573',
    serial: '#4c97ff',
    sound: '#9966ff',
    variables: '#ff8c1a',
    advanced: '#7c8794',
  };

  /* ------------------------------------------------------------ utils */

  let idSeq = 0;
  function newId() {
    if (AC.uid) return AC.uid('b');
    idSeq++;
    return 'b' + Date.now().toString(36) + idSeq.toString(36);
  }

  const RESERVED = new Set([
    'int',
    'float',
    'double',
    'char',
    'bool',
    'boolean',
    'byte',
    'long',
    'short',
    'void',
    'word',
    'String',
    'const',
    'if',
    'else',
    'for',
    'while',
    'do',
    'return',
    'break',
    'continue',
    'switch',
    'case',
    'default',
    'HIGH',
    'LOW',
    'OUTPUT',
    'INPUT',
    'INPUT_PULLUP',
    'true',
    'false',
    'A0',
    'A1',
    'A2',
    'A3',
    'A4',
    'A5',
    'LED_BUILTIN',
  ]);

  function identName(name, fallback) {
    let s = String(name == null ? '' : name)
      .trim()
      .replace(/[^A-Za-z0-9_]/g, '_');
    if (!s) s = fallback || 'value';
    if (/^[0-9]/.test(s)) s = '_' + s;
    s = s.slice(0, 24);
    if (RESERVED.has(s)) s += '_';
    return s;
  }

  function exprOf(raw, fallback) {
    const s = String(raw == null ? '' : raw)
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (!s) return fallback != null ? fallback : '0';
    return s;
  }

  /* A pin field accepts a standard pin (13, A0, LED_BUILTIN) or a variable /
     identifier such as "ledPin", so converted sketches keep their named pins
     instead of falling back to C++ code blocks. */
  function isPinToken(s) {
    return /^(LED_BUILTIN|A[0-5]|D?\d{1,2}|[A-Za-z_][A-Za-z0-9_]*)$/.test(String(s || ''));
  }

  function isLiteralPin(s) {
    return /^(LED_BUILTIN|A[0-5]|D?\d{1,2})$/.test(String(s || ''));
  }

  function pinOf(raw, fallback) {
    const s = String(raw == null ? '' : raw).trim();
    if (isPinToken(s)) return s;
    return fallback || '13';
  }

  function modeOf(raw) {
    const s = String(raw == null ? '' : raw).trim();
    return s === 'INPUT' || s === 'INPUT_PULLUP' ? s : 'OUTPUT';
  }

  function cppString(text) {
    return JSON.stringify(String(text == null ? '' : text));
  }

  function empty() {
    return { vars: [], setup: [], loop: [], extraTop: [] };
  }

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /* -------------------------------------------------------- sanitising */

  function sanitizeList(list, depth, stats) {
    if (!Array.isArray(list) || depth > MAX_DEPTH) return [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      if (!isObj(raw)) continue;
      const def = BLOCKS[raw.type];
      if (!def) continue;
      const block = { id: raw.id ? String(raw.id).slice(0, 40) : newId(), type: raw.type, fields: {} };
      const rf = isObj(raw.fields) ? raw.fields : {};
      (def.fields || []).forEach((f) => {
        let v = rf[f.name];
        if (v == null) v = f.def != null ? f.def : '';
        v = String(v).slice(0, 300);
        if (f.kind === 'pin') {
          v = v.trim();
          if (!isPinToken(v)) v = f.def || '13';
        } else if (f.kind === 'choice') {
          if (f.options.indexOf(v) < 0) v = f.def || f.options[0];
        }
        block.fields[f.name] = v;
      });
      if (def.body) block.children = sanitizeList(raw.children, depth + 1, stats);
      if (def.elseBody) block.elseChildren = sanitizeList(raw.elseChildren, depth + 1, stats);
      out.push(block);
      if (stats) stats.blocks++;
    }
    return out;
  }

  /* Return a clean, fully populated copy of a Scratch program. */
  function sanitize(raw) {
    const out = empty();
    if (!isObj(raw)) return out;
    const stats = { blocks: 0 };
    const seen = new Set();
    if (Array.isArray(raw.vars)) {
      raw.vars.slice(0, 24).forEach((v) => {
        if (!isObj(v)) return;
        const name = identName(v.name, 'value');
        if (seen.has(name)) return;
        seen.add(name);
        let type = String(v.type == null ? 'int' : v.type)
          .trim()
          .slice(0, 16);
        if (!/^[A-Za-z][A-Za-z0-9_ ]*$/.test(type)) type = 'int';
        out.vars.push({ name: name, type: type, init: exprOf(v.init, '0').slice(0, 80) });
      });
    }
    const collectVars = (blocks) => {
      (blocks || []).forEach((b) => {
        const def = BLOCKS[b.type];
        if (!def) return;
        if (b.type === 'vars.setVar' || b.type === 'vars.changeVar') {
          const name = identName(b.fields.var, 'value');
          b.fields.var = name;
          if (!seen.has(name)) {
            seen.add(name);
            out.vars.push({ name: name, type: 'int', init: '0' });
          }
        }
        collectVars(b.children);
        collectVars(b.elseChildren);
      });
    };
    out.setup = sanitizeList(raw.setup, 0, stats);
    out.loop = sanitizeList(raw.loop, 0, stats);
    collectVars(out.setup);
    collectVars(out.loop);
    if (Array.isArray(raw.extraTop)) {
      out.extraTop = raw.extraTop
        .filter((s) => typeof s === 'string' && s.trim())
        .slice(0, 12)
        .map((s) => s.slice(0, 8000));
    }
    return out;
  }

  function createBlock(type, fields) {
    const def = BLOCKS[type];
    if (!def) return null;
    const b = { id: newId(), type: type, fields: {} };
    (def.fields || []).forEach((f) => {
      b.fields[f.name] = f.def != null ? f.def : '';
    });
    if (fields) Object.assign(b.fields, fields);
    if (def.body) b.children = [];
    if (def.elseBody) b.elseChildren = [];
    return b;
  }

  function walkBlocks(blocks, fn) {
    (blocks || []).forEach((b) => {
      fn(b);
      walkBlocks(b.children, fn);
      walkBlocks(b.elseChildren, fn);
    });
  }

  function countBlocks(scratch) {
    let n = 0;
    walkBlocks(scratch && scratch.setup, () => n++);
    walkBlocks(scratch && scratch.loop, () => n++);
    return n;
  }

  /* ----------------------------------------------------- blocks -> C++ */

  function collectPinModes(blocks, configured) {
    walkBlocks(blocks, (b) => {
      if (b.type === 'pins.pinMode') {
        const pin = pinOf(b.fields.pin);
        if (isLiteralPin(pin)) configured.add(pin);
      }
    });
  }

  function collectOutputs(blocks, list) {
    walkBlocks(blocks, (b) => {
      if (b.type === 'pins.digitalWrite' || b.type === 'pins.analogWrite') {
        const pin = pinOf(b.fields.pin);
        if (isLiteralPin(pin)) list.push(pin);
      }
    });
  }

  function makeGenContext(scratch) {
    const used = new Set();
    scratch.vars.forEach((v) => used.add(identName(v.name)));
    return {
      used: used,
      freshCounter() {
        for (let n = 1; n < 500; n++) {
          const name = n === 1 ? 'i' : 'i' + n;
          if (!used.has(name)) {
            used.add(name);
            return name;
          }
        }
        return 'i_x';
      },
    };
  }

  function emitStack(blocks, depth, out, ctx) {
    const ind = '  '.repeat(depth);
    (blocks || []).forEach((b) => emitBlock(b, ind, depth, out, ctx));
  }

  function emitBlock(b, ind, depth, out, ctx) {
    const def = BLOCKS[b.type];
    if (!def) return;
    const f = b.fields || {};
    switch (b.type) {
      case 'control.wait':
        out.push(ind + 'delay(' + exprOf(f.ms, '0') + ');');
        return;
      case 'control.repeat': {
        const v = ctx.freshCounter();
        out.push(ind + 'for (int ' + v + ' = 0; ' + v + ' < ' + exprOf(f.times, '0') + '; ' + v + '++) {');
        emitStack(b.children, depth + 1, out, ctx);
        out.push(ind + '}');
        return;
      }
      case 'control.if':
        out.push(ind + 'if (' + exprOf(f.cond, 'false') + ') {');
        emitStack(b.children, depth + 1, out, ctx);
        out.push(ind + '}');
        return;
      case 'control.ifElse':
        out.push(ind + 'if (' + exprOf(f.cond, 'false') + ') {');
        emitStack(b.children, depth + 1, out, ctx);
        out.push(ind + '} else {');
        emitStack(b.elseChildren, depth + 1, out, ctx);
        out.push(ind + '}');
        return;
      case 'control.while':
        out.push(ind + 'while (' + exprOf(f.cond, 'false') + ') {');
        emitStack(b.children, depth + 1, out, ctx);
        out.push(ind + '}');
        return;
      case 'pins.pinMode':
        out.push(ind + 'pinMode(' + pinOf(f.pin) + ', ' + modeOf(f.mode) + ');');
        return;
      case 'pins.digitalWrite':
        out.push(ind + 'digitalWrite(' + pinOf(f.pin) + ', ' + exprOf(f.value, 'LOW') + ');');
        return;
      case 'pins.analogWrite':
        out.push(ind + 'analogWrite(' + pinOf(f.pin, '9') + ', ' + exprOf(f.value, '0') + ');');
        return;
      case 'serial.begin':
        out.push(ind + 'Serial.begin(' + exprOf(f.baud, '9600') + ');');
        return;
      case 'serial.printText':
        out.push(ind + 'Serial.print(' + cppString(f.text) + ');');
        return;
      case 'serial.printlnText':
        out.push(ind + 'Serial.println(' + cppString(f.text) + ');');
        return;
      case 'serial.printValue':
        out.push(ind + 'Serial.print(' + exprOf(f.value, '0') + ');');
        return;
      case 'serial.printlnValue':
        out.push(ind + 'Serial.println(' + exprOf(f.value, '0') + ');');
        return;
      case 'sound.tone': {
        const dur = String(f.dur == null ? '' : f.dur).trim();
        out.push(
          ind +
            'tone(' +
            pinOf(f.pin, '8') +
            ', ' +
            exprOf(f.freq, '440') +
            (dur ? ', ' + exprOf(dur, '') : '') +
            ');'
        );
        return;
      }
      case 'sound.noTone':
        out.push(ind + 'noTone(' + pinOf(f.pin, '8') + ');');
        return;
      case 'vars.setVar':
        out.push(ind + identName(f.var, 'value') + ' = ' + exprOf(f.value, '0') + ';');
        return;
      case 'vars.changeVar':
        out.push(ind + identName(f.var, 'value') + ' += ' + exprOf(f.value, '1') + ';');
        return;
      case 'control.raw': {
        const lines = String(f.code == null ? '' : f.code).split('\n');
        lines.forEach((line) => {
          if (line.trim()) out.push(ind + line.trim());
        });
        return;
      }
      default:
        return;
    }
  }

  /* Compile a Scratch program into Arduino C++. */
  function toCode(raw) {
    const scratch = sanitize(raw);
    const ctx = makeGenContext(scratch);
    const lines = [];
    lines.push('// Generated from Scratch blocks');
    lines.push('');

    /* Variable declarations. */
    scratch.vars.forEach((v) => {
      lines.push((v.type || 'int') + ' ' + v.name + ' = ' + v.init + ';');
    });

    /* Top-level C++ kept as text (functions, objects, arrays...). */
    if (scratch.extraTop.length) {
      if (scratch.vars.length) lines.push('');
      scratch.extraTop.forEach((src) => {
        lines.push(src);
      });
    }

    /* Pin modes used by write blocks but never configured by an explicit
       pinMode block are added to setup(), so beginners' LED programs work. */
    const configured = new Set();
    collectPinModes(scratch.setup, configured);
    collectPinModes(scratch.loop, configured);
    const writes = [];
    collectOutputs(scratch.setup, writes);
    collectOutputs(scratch.loop, writes);
    const autoModes = [];
    writes.forEach((pin) => {
      if (!configured.has(pin)) {
        configured.add(pin);
        autoModes.push(pin);
      }
    });

    if (scratch.vars.length || scratch.extraTop.length) lines.push('');
    lines.push('void setup() {');
    autoModes.forEach((pin) => lines.push('  pinMode(' + pin + ', OUTPUT);'));
    emitStack(scratch.setup, 1, lines, ctx);
    lines.push('}');
    lines.push('');
    lines.push('void loop() {');
    emitStack(scratch.loop, 1, lines, ctx);
    lines.push('}');
    return lines.join('\n') + '\n';
  }

  /* ----------------------------------------------------- C++ -> blocks */

  const BIN_PREC = {
    '||': 4,
    '&&': 5,
    '|': 6,
    '^': 7,
    '&': 8,
    '==': 9,
    '!=': 9,
    '<': 10,
    '>': 10,
    '<=': 10,
    '>=': 10,
    '<<': 11,
    '>>': 11,
    '+': 12,
    '-': 12,
    '*': 13,
    '/': 13,
    '%': 13,
  };

  function wrapPrec(text, prec, parentPrec) {
    return prec < parentPrec ? '(' + text + ')' : text;
  }

  function charLiteral(code) {
    const c = Number(code) || 0;
    if (c === 10) return "'\\n'";
    if (c === 9) return "'\\t'";
    if (c === 13) return "'\\r'";
    if (c === 0) return "'\\0'";
    if (c === 92) return "'\\\\'";
    if (c === 39) return "'\\''";
    if (c >= 32 && c < 127) return "'" + String.fromCharCode(c) + "'";
    return '(char)' + c;
  }

  function printExpr(n, parentPrec) {
    if (!n) return '';
    const p = parentPrec || 0;
    switch (n.type) {
      case 'Number':
        return String(n.value);
      case 'String':
        return JSON.stringify(String(n.value));
      case 'Char':
        return charLiteral(n.value);
      case 'Ident':
        return n.name;
      case 'Binary': {
        const prec = BIN_PREC[n.op] || 12;
        const text = printExpr(n.left, prec) + ' ' + n.op + ' ' + printExpr(n.right, prec + 1);
        return wrapPrec(text, prec, p);
      }
      case 'Unary': {
        const operand = printExpr(n.argument, 2);
        return wrapPrec(n.op + operand, 2, p);
      }
      case 'Update':
        return n.prefix ? n.op + printExpr(n.argument, 1) : printExpr(n.argument, 1) + n.op;
      case 'Assign':
        return printExpr(n.target, 14) + ' ' + n.op + ' ' + printExpr(n.value, 14);
      case 'Conditional':
        return (
          '(' +
          printExpr(n.test, 0) +
          ' ? ' +
          printExpr(n.consequent, 0) +
          ' : ' +
          printExpr(n.alternate, 0) +
          ')'
        );
      case 'Call':
        return printExpr(n.callee, 1) + '(' + (n.args || []).map((a) => printExpr(a, 0)).join(', ') + ')';
      case 'Member':
        return printExpr(n.object, 1) + '.' + n.prop;
      case 'Index':
        return printExpr(n.object, 1) + '[' + printExpr(n.index, 0) + ']';
      case 'Cast':
        return '(' + n.to + ')' + printExpr(n.argument, 2);
      case 'Sizeof':
        return 'sizeof(' + (n.argument ? printExpr(n.argument, 0) : '') + ')';
      case 'Seq':
        return printExpr(n.left, 0) + ', ' + printExpr(n.right, 0);
      default:
        return '';
    }
  }

  function printInit(item) {
    let s = (item.dims || []).map((d) => '[' + (d ? printExpr(d, 0) : '') + ']').join('');
    if (item.init) {
      if (item.init.type === 'InitList') {
        s += ' = {' + (item.init.elements || []).map(printInitValue).join(', ') + '}';
      } else {
        s += ' = ' + printExpr(item.init, 14);
      }
    }
    return s;
  }

  function printInitValue(v) {
    if (v && v.type === 'InitList') return '{' + (v.elements || []).map(printInitValue).join(', ') + '}';
    return printExpr(v, 14);
  }

  function stmtToCpp(n, indent) {
    const ind = indent || '';
    if (!n) return '';
    switch (n.type) {
      case 'Empty':
        return '';
      case 'ExprStmt':
        return ind + printExpr(n.expr, 0) + ';';
      case 'Decl':
        return ind + n.declType + ' ' + (n.items || []).map((it) => it.name + printInit(it)).join(', ') + ';';
      case 'Block': {
        const inner = (n.body || [])
          .map((s) => stmtToCpp(s, ind + '  '))
          .filter(Boolean)
          .join('\n');
        return ind + '{\n' + inner + (inner ? '\n' : '') + ind + '}';
      }
      case 'If': {
        let s = ind + 'if (' + printExpr(n.test, 0) + ') ' + stmtToCpp(n.consequent, ind).replace(/^\s+/, '');
        if (n.alternate) s += ' else ' + stmtToCpp(n.alternate, ind).replace(/^\s+/, '');
        return s;
      }
      case 'While':
        return ind + 'while (' + printExpr(n.test, 0) + ') ' + stmtToCpp(n.body, ind).replace(/^\s+/, '');
      case 'DoWhile':
        return (
          ind + 'do ' + stmtToCpp(n.body, ind).replace(/^\s+/, '') + ' while (' + printExpr(n.test, 0) + ');'
        );
      case 'For': {
        let init = '';
        if (n.init)
          init =
            n.init.type === 'Decl'
              ? stmtToCpp(n.init, '').replace(/^\s+/, '').replace(/;$/, '')
              : stmtToCpp(n.init, '').replace(/;$/, '');
        const test = n.test ? printExpr(n.test, 0) : '';
        const update = n.update ? printExpr(n.update, 0) : '';
        return (
          ind +
          'for (' +
          init +
          '; ' +
          test +
          '; ' +
          update +
          ') ' +
          stmtToCpp(n.body, ind).replace(/^\s+/, '')
        );
      }
      case 'Switch': {
        let s = ind + 'switch (' + printExpr(n.disc, 0) + ') {\n';
        (n.cases || []).forEach((c) => {
          s += ind + '  ' + (c.test ? 'case ' + printExpr(c.test, 0) + ':' : 'default:') + '\n';
          (c.body || []).forEach((st) => {
            const t = stmtToCpp(st, ind + '    ');
            if (t) s += t + '\n';
          });
        });
        return s + ind + '}';
      }
      case 'Return':
        return ind + 'return' + (n.argument ? ' ' + printExpr(n.argument, 0) : '') + ';';
      case 'Break':
        return ind + 'break;';
      case 'Continue':
        return ind + 'continue;';
      case 'Func': {
        const params = (n.params || [])
          .map((pr) => (pr.type ? pr.type + ' ' : '') + pr.name + (pr.dims || []).map(() => '[]').join(''))
          .join(', ');
        return (
          ind + n.returnType + ' ' + n.name + '(' + params + ') ' + stmtToCpp(n.body, ind).replace(/^\s+/, '')
        );
      }
      case 'FuncProto':
        return ind + ';';
      default:
        return '';
    }
  }

  function rawBlock(code, stats) {
    if (stats) stats.raw++;
    const block = createBlock('control.raw');
    block.fields.code = String(code == null ? '' : code).trim();
    return block;
  }

  function containsIdent(node, name) {
    if (!node || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some((x) => containsIdent(x, name));
    if (node.type === 'Ident' && node.name === name) return true;
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === 'line' || k === 'type') continue;
      const v = node[k];
      if (v && typeof v === 'object' && containsIdent(v, name)) return true;
    }
    return false;
  }

  function pinLiteral(node) {
    if (!node) return null;
    if (node.type === 'Number' && Number.isInteger(node.value)) {
      const n = node.value;
      if (n >= 0 && n <= 19) return String(n);
      return null;
    }
    /* Any identifier can name a pin (LED_BUILTIN, A0, ledPin, pin...). */
    if (node.type === 'Ident' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(node.name)) return node.name;
    return null;
  }

  function ensureVar(scratch, name, type, init) {
    const clean = identName(name, 'value');
    for (let i = 0; i < scratch.vars.length; i++) {
      if (scratch.vars[i].name === clean) return clean;
    }
    scratch.vars.push({ name: clean, type: type || 'int', init: init == null ? '0' : init });
    return clean;
  }

  function scalarType(type) {
    const t = String(type || '')
      .replace(/\b(const|static|volatile|register|signed|unsigned)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return (
      [
        'int',
        'long',
        'short',
        'float',
        'double',
        'char',
        'byte',
        'bool',
        'boolean',
        'size_t',
        'uint8_t',
        'int8_t',
        'uint16_t',
        'int16_t',
        'uint32_t',
        'int32_t',
      ].indexOf(t) >= 0
    );
  }

  function convertStatement(node, scratch, stats, out) {
    if (!node) return;
    switch (node.type) {
      case 'Empty':
        return;
      case 'Block':
        (node.body || []).forEach((s) => convertStatement(s, scratch, stats, out));
        return;
      case 'ExprStmt': {
        const e = node.expr;
        if (e && e.type === 'Call' && e.callee && e.callee.type === 'Ident') {
          const name = e.callee.name;
          const args = e.args || [];
          if (name === 'pinMode' && args.length === 2) {
            const pin = pinLiteral(args[0]);
            const mode = args[1] && args[1].type === 'Ident' ? args[1].name : '';
            if (pin && ['OUTPUT', 'INPUT', 'INPUT_PULLUP'].indexOf(mode) >= 0) {
              const b = createBlock('pins.pinMode', { pin: pin, mode: mode });
              out.push(b);
              return;
            }
          }
          if (name === 'digitalWrite' && args.length === 2) {
            const pin = pinLiteral(args[0]);
            if (pin) {
              out.push(createBlock('pins.digitalWrite', { pin: pin, value: printExpr(args[1], 0) }));
              return;
            }
          }
          if (name === 'analogWrite' && args.length === 2) {
            const pin = pinLiteral(args[0]);
            if (pin) {
              out.push(createBlock('pins.analogWrite', { pin: pin, value: printExpr(args[1], 0) }));
              return;
            }
          }
          if (name === 'delay' && args.length === 1) {
            out.push(createBlock('control.wait', { ms: printExpr(args[0], 0) }));
            return;
          }
          if (name === 'tone' && (args.length === 2 || args.length === 3)) {
            const pin = pinLiteral(args[0]);
            if (pin) {
              out.push(
                createBlock('sound.tone', {
                  pin: pin,
                  freq: printExpr(args[1], 0),
                  dur: args.length === 3 ? printExpr(args[2], 0) : '',
                })
              );
              return;
            }
          }
          if (name === 'noTone' && args.length === 1) {
            const pin = pinLiteral(args[0]);
            if (pin) {
              out.push(createBlock('sound.noTone', { pin: pin }));
              return;
            }
          }
        }
        if (
          e &&
          e.type === 'Call' &&
          e.callee &&
          e.callee.type === 'Member' &&
          e.callee.object.type === 'Ident' &&
          e.callee.object.name === 'Serial'
        ) {
          const prop = e.callee.prop;
          const args = e.args || [];
          if (prop === 'begin' && args.length === 1) {
            out.push(createBlock('serial.begin', { baud: printExpr(args[0], 0) }));
            return;
          }
          if ((prop === 'print' || prop === 'println') && args.length === 1) {
            if (args[0].type === 'String') {
              out.push(
                createBlock(prop === 'println' ? 'serial.printlnText' : 'serial.printText', {
                  text: String(args[0].value),
                })
              );
            } else {
              out.push(
                createBlock(prop === 'println' ? 'serial.printlnValue' : 'serial.printValue', {
                  value: printExpr(args[0], 0),
                })
              );
            }
            return;
          }
        }
        if (e && e.type === 'Assign' && e.target && e.target.type === 'Ident') {
          const clean = ensureVar(scratch, e.target.name);
          if (e.op === '=') {
            out.push(createBlock('vars.setVar', { var: clean, value: printExpr(e.value, 0) }));
            return;
          }
          if (e.op === '+=') {
            out.push(createBlock('vars.changeVar', { var: clean, value: printExpr(e.value, 0) }));
            return;
          }
        }
        if (
          e &&
          e.type === 'Update' &&
          e.argument &&
          e.argument.type === 'Ident' &&
          (e.op === '++' || e.op === '--')
        ) {
          const clean = ensureVar(scratch, e.argument.name);
          out.push(createBlock('vars.changeVar', { var: clean, value: e.op === '++' ? '1' : '-1' }));
          return;
        }
        out.push(rawBlock(printExpr(e, 0) + ';', stats));
        return;
      }
      case 'Decl': {
        if (/\bstatic\b/.test(node.declType || '')) {
          out.push(rawBlock(stmtToCpp(node, ''), stats));
          return;
        }
        const items = node.items || [];
        const simple =
          !node.pointer &&
          scalarType(node.declType) &&
          items.every(
            (it) => (!it.dims || !it.dims.length) && !it.ctorArgs && (!it.init || it.init.type !== 'InitList')
          );
        if (!simple) {
          out.push(rawBlock(stmtToCpp(node, ''), stats));
          return;
        }
        items.forEach((it) => {
          const clean = ensureVar(scratch, it.name, node.declType.replace(/\bconst\b/, '').trim() || 'int');
          if (it.init) {
            out.push(createBlock('vars.setVar', { var: clean, value: printExpr(it.init, 0) }));
          }
        });
        return;
      }
      case 'If': {
        const test = printExpr(node.test, 0);
        const body = [];
        convertStatement(node.consequent, scratch, stats, body);
        if (node.alternate) {
          const alt = [];
          convertStatement(node.alternate, scratch, stats, alt);
          const b = createBlock('control.ifElse', { cond: test });
          b.children = body;
          b.elseChildren = alt;
          out.push(b);
        } else {
          const b = createBlock('control.if', { cond: test });
          b.children = body;
          out.push(b);
        }
        return;
      }
      case 'While': {
        const b = createBlock('control.while', { cond: printExpr(node.test, 0) });
        convertStatement(node.body, scratch, stats, b.children);
        out.push(b);
        return;
      }
      case 'For': {
        const repeated = convertForToRepeat(node, scratch, stats);
        if (repeated) {
          out.push(repeated);
          return;
        }
        out.push(rawBlock(stmtToCpp(node, ''), stats));
        return;
      }
      default:
        out.push(rawBlock(stmtToCpp(node, ''), stats));
        return;
    }
  }

  /* for (int i = 0; i < N; i++) { ... } -> repeat N times, when the body does
     not use the counter. Anything else stays a C++ code block. */
  function convertForToRepeat(node, scratch, stats) {
    const init = node.init;
    const test = node.test;
    const update = node.update;
    if (!init || init.type !== 'Decl' || !scalarType(init.declType)) return null;
    if ((init.items || []).length !== 1) return null;
    const item = init.items[0];
    if (
      (item.dims && item.dims.length) ||
      !item.init ||
      item.init.type !== 'Number' ||
      Number(item.init.value) !== 0
    ) {
      return null;
    }
    const counter = item.name;
    if (!test || test.type !== 'Binary' || test.op !== '<') return null;
    if (!test.left || test.left.type !== 'Ident' || test.left.name !== counter) return null;
    if (!update || update.type !== 'Update' || update.op !== '++') return null;
    if (!update.argument || update.argument.type !== 'Ident' || update.argument.name !== counter) return null;
    if (containsIdent(node.body, counter)) return null;
    // N must not reference the counter either.
    if (containsIdent(test.right, counter)) return null;
    const b = createBlock('control.repeat', { times: printExpr(test.right, 0) });
    convertStatement(node.body, scratch, stats, b.children);
    return b;
  }

  function fromCode(code) {
    let ast;
    try {
      ast = AC.compile(String(code == null ? '' : code));
    } catch (err) {
      return {
        ok: false,
        error: (err && err.message ? err.message : String(err)) || 'syntax error',
        scratch: empty(),
        raw: 0,
        extraTop: 0,
      };
    }
    const scratch = empty();
    const stats = { raw: 0, extraTop: 0 };
    /* Keep #include lines where they were so the generated sketch still looks
       like the C++ the student started from (the lexer ignores them). */
    const includes = [];
    String(code == null ? '' : code)
      .split(String.fromCharCode(10))
      .map((line) => (line.charAt(line.length - 1) === String.fromCharCode(13) ? line.slice(0, -1) : line))
      .forEach((line) => {
        const m = /^\s*(#include\s+[<"][^>"]+[>"])\s*$/.exec(line);
        if (m && includes.indexOf(m[1]) < 0) includes.push(m[1]);
      });
    includes.forEach((inc) => scratch.extraTop.push(inc));
    const seenSetup = { v: false };
    const seenLoop = { v: false };
    (ast.items || []).forEach((item) => {
      if (item.type === 'Empty' || item.type === 'FuncProto') return;
      if (item.type === 'Func' && item.name === 'setup' && !seenSetup.v) {
        seenSetup.v = true;
        if (item.body) convertStatement(item.body, scratch, stats, scratch.setup);
        return;
      }
      if (item.type === 'Func' && item.name === 'loop' && !seenLoop.v) {
        seenLoop.v = true;
        if (item.body) convertStatement(item.body, scratch, stats, scratch.loop);
        return;
      }
      if (item.type === 'Decl' && scalarType(item.declType)) {
        const items = item.items || [];
        const simple =
          !item.pointer &&
          items.every(
            (it) => (!it.dims || !it.dims.length) && !it.ctorArgs && (!it.init || it.init.type !== 'InitList')
          );
        if (simple) {
          const type = item.declType.replace(/\bconst\b/, '').trim() || 'int';
          items.forEach((it) => {
            ensureVar(scratch, it.name, type, it.init ? printExpr(it.init, 0) : '0');
          });
          return;
        }
      }
      const text = stmtToCpp(item, '');
      if (text && text.trim()) {
        scratch.extraTop.push(text);
        stats.extraTop++;
      }
    });
    return { ok: true, scratch: sanitize(scratch), raw: stats.raw, extraTop: stats.extraTop };
  }

  function isValid(raw) {
    return isObj(raw) && Array.isArray(raw.setup) && Array.isArray(raw.loop);
  }

  AC.Scratch = {
    BLOCKS: BLOCKS,
    CATEGORIES: CATEGORIES,
    COLORS: COLORS,
    PIN_LABELS: PIN_LABELS,
    PIN_SETS: PIN_SETS,
    ANALOG_PINS: ANALOG_PINS,
    empty: empty,
    sanitize: sanitize,
    isValid: isValid,
    createBlock: createBlock,
    countBlocks: countBlocks,
    toCode: toCode,
    fromCode: fromCode,
    identName: identName,
    sanitizePin(raw, fallback) {
      const s = String(raw == null ? '' : raw).trim();
      if (isPinToken(s)) return s;
      return isPinToken(fallback) ? String(fallback) : '13';
    },
    printExpr: printExpr,
    stmtToCpp: stmtToCpp,
  };
})(typeof window !== 'undefined' ? window : globalThis);
