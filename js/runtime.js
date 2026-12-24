/* CircuitLab — Arduino C++ runtime (generator based, so delay() can suspend) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  class RuntimeError extends Error {
    constructor(message, line) {
      super(message);
      this.name = 'RuntimeError';
      this.line = line || 0;
    }
  }
  AC.RuntimeError = RuntimeError;

  class Env {
    constructor(parent) {
      this.vars = new Map();
      this.parent = parent || null;
    }
    declare(name, value, type) {
      this.vars.set(name, { value, type });
      return value;
    }
    find(name) {
      let e = this;
      while (e) {
        if (e.vars.has(name)) return e.vars.get(name);
        e = e.parent;
      }
      return null;
    }
    get(name) {
      const e = this.find(name);
      return e ? e.value : undefined;
    }
    has(name) {
      return !!this.find(name);
    }
  }

  class Char {
    constructor(code) {
      this.__char = true;
      this.code = code & 0xff;
    }
    valueOf() {
      return this.code;
    }
    toString() {
      return String.fromCharCode(this.code);
    }
  }

  class FloatVal {
    constructor(v) {
      this.__float = true;
      this.value = Number(v);
    }
    valueOf() {
      return this.value;
    }
    toString() {
      return String(this.value);
    }
  }

  class StringObj {
    constructor(v) {
      this.__obj = 'String';
      this.value = v == null ? '' : String(v);
    }
    toString() {
      return this.value;
    }
    valueOf() {
      return this.value;
    }
  }

  const Signals = {
    Return: class ReturnSignal {
      constructor(v) {
        this.value = v;
      }
    },
    Break: class BreakSignal {},
    Continue: class ContinueSignal {},
  };

  const BASE = (t) =>
    String(t || '')
      .replace(/\b(const|static|volatile|register|signed)\b/g, '')
      .replace(/\bunsigned\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const isUnsigned = (t) => /\bunsigned\b/.test(String(t || ''));

  /* ---------------------------------------------------------------- printf
     The subset of printf that Arduino sketches actually use: flags
     (- + space 0 #), width, .precision, and the d i u o x X c s f %
     conversions with optional l / ll length modifiers. Kept separate and self
     contained so it can be unit-tested on its own. */
  function formatPrintf(fmt, args, toStr) {
    let ai = 0;
    return String(fmt).replace(
      /%(?:%|([-+ 0#]*)(\d+)?(?:\.(\d+))?(?:l{1,2}|h{1,2})?([diuoxXcsf]))/g,
      (m, flags, width, prec, conv) => {
        if (m === '%%') return '%';
        const arg = args[ai++];
        const f = flags || '';
        const minW = width ? parseInt(width, 10) : 0;
        const precN = prec == null ? null : parseInt(prec, 10);
        let out;
        if (conv === 'c') out = String.fromCharCode(Math.trunc(num(arg)) & 0xffff);
        else if (conv === 's') out = toStr(arg);
        else if (conv === 'f') out = num(arg).toFixed(precN == null ? 6 : precN);
        else {
          const n =
            conv === 'u' || conv === 'o' || conv === 'x' || conv === 'X'
              ? Math.trunc(num(arg)) >>> 0
              : Math.trunc(num(arg));
          if (conv === 'd' || conv === 'i' || conv === 'u') out = String(Math.abs(n));
          else if (conv === 'o') out = n.toString(8);
          else if (conv === 'x') out = n.toString(16);
          else out = n.toString(16).toUpperCase();
          if ((conv === 'o' || conv === 'x' || conv === 'X') && f.indexOf('#') >= 0 && n !== 0) {
            out =
              (conv === 'o' ? '0' : conv).length && (conv === 'o' ? '0' : conv === 'x' ? '0x' : '0X') + out;
          }
          if (precN != null && out.length < precN) out = out.padStart(precN, '0');
          const neg = (conv === 'd' || conv === 'i') && n < 0;
          const sign = neg ? '-' : f.indexOf('+') >= 0 ? '+' : f.indexOf(' ') >= 0 ? ' ' : '';
          out = sign + out;
        }
        if (minW && out.length < minW) {
          if (f.indexOf('-') >= 0) out = out.padEnd(minW, ' ');
          else if (f.indexOf('0') >= 0 && /^[-+ ]?\d/.test(out)) {
            const s = out[0] === '-' || out[0] === '+' || out[0] === ' ' ? out[0] : '';
            out = s + out.slice(s.length).padStart(minW - s.length, '0');
          } else out = out.padStart(minW, ' ');
        }
        return out;
      }
    );
  }
  AC.formatPrintf = formatPrintf;

  function num(v) {
    if (typeof v === 'number') return v;
    if (v == null) return 0;
    if (typeof v === 'string') {
      const n = parseFloat(v);
      return isNaN(n) ? 0 : n;
    }
    if (v.__float) return v.value;
    if (v.__char) return v.code;
    if (v.__obj === 'String') {
      const n = parseFloat(v.value);
      return isNaN(n) ? 0 : n;
    }
    if (v.__array) return 0;
    const n = Number(v);
    return isNaN(n) ? 0 : n;
  }
  const isStr = (v) => typeof v === 'string' || (v && v.__obj === 'String');

  class Runtime {
    constructor(sim, options) {
      this.sim = sim || Runtime.mockSim();
      this.options = options || {};
      this.functions = {};
      this.depth = 0;
      this.currentLine = 0;
      this.randomState = 0;
      this.loopCount = 0;
      this.builtins = this.buildBuiltins();
    }

    static mockSim() {
      return {
        now: () => 0,
        setPinMode() {},
        writeDigital() {},
        readDigital: () => 0,
        writeAnalog() {},
        readAnalog: () => 0,
        tone() {},
        noTone() {},
        pulseIn: () => 0,
        servoAttach: () => null,
        servoWrite() {},
        servoRead: () => 90,
        lcdBind: () => null,
        lcdClear() {},
        lcdSetCursor() {},
        lcdPrint() {},
        lcdDisplay() {},
        serialWrite() {},
        serialInput: '',
        serialAvailable: () => 0,
        serialRead: () => -1,
        warn() {},
      };
    }

    err(message, line) {
      return new RuntimeError(message, line || this.currentLine);
    }

    /* ---------------- compile & run ---------------- */
    *start(source) {
      let program;
      try {
        program = AC.compile(source);
      } catch (e) {
        throw e;
      }
      this.program = program;
      this.functions = {};
      this.structDefs = {};
      this.statics = new Map();
      this.globals = new Env(null);
      this.installConstants(this.globals);

      this.functionList = {};
      for (const item of program.items) {
        if (item.type === 'Func') {
          if (!this.functions[item.name]) this.functions[item.name] = item;
          (this.functionList[item.name] = this.functionList[item.name] || []).push(item);
        }
      }

      /* global variable initialisation, in source order */
      for (const item of program.items) {
        if (item.type === 'StructDef') {
          this.structDefs[item.name] = item.fields || [];
          if (item.decl) yield* this.execDecl(item.decl, this.globals);
        } else if (item.type === 'Enum') {
          this.installEnum(item, this.globals);
        } else if (item.type === 'Decl') {
          yield* this.execDecl(item, this.globals);
        }
      }

      this.staticCheck(program);
      const setup = this.functions['setup'];
      const loop = this.functions['loop'];
      if (!setup) {
        throw this.err('Sketch is missing setup()', 1);
      }
      if (!loop) {
        throw this.err('Sketch is missing loop()', 1);
      }
      if (setup) yield* this.callUser(setup, []);
      if (!loop) return;
      for (;;) {
        /* Interrupt handlers fire between loop() iterations: the sketch is at
           a statement boundary, so a handler may safely mutate globals. This
           is not preemptive like real hardware — documented in the UI. */
        yield* this.runInterrupts();
        yield* this.callUser(loop, []);
        this.loopCount++;
        yield { type: 'tick' };
      }
    }

    staticCheck(program) {
      const globalNames = new Set(Array.from((this.globals.vars && this.globals.vars.keys()) || []));
      Object.keys(this.functions || {}).forEach((n) => globalNames.add(n));
      Object.keys(this.builtins || {}).forEach((n) => globalNames.add(n));
      [
        'delay',
        'delayMicroseconds',
        'pinMode',
        'digitalWrite',
        'digitalRead',
        'analogRead',
        'analogWrite',
        'tone',
        'noTone',
      ].forEach((n) => globalNames.add(n));
      (program.items || []).forEach((it) => {
        if (it.type === 'Enum') (it.items || []).forEach((e) => globalNames.add(e.name));
        if (it.type === 'StructDef') globalNames.add(it.name);
        if (it.type === 'Decl') (it.items || []).forEach((i) => globalNames.add(i.name));
      });
      const self = this;
      function checkExpr(n, scopes) {
        if (!n || typeof n !== 'object') return;
        switch (n.type) {
          case 'Ident':
            if (!scopes.some((sc) => sc.has(n.name)) && !globalNames.has(n.name)) {
              throw self.err("'" + n.name + "' was not declared in this scope", n.line);
            }
            return;
          case 'Member':
            checkExpr(n.object, scopes);
            return;
          case 'Call':
            if (n.callee && n.callee.type === 'Member') checkExpr(n.callee.object, scopes);
            else if (n.callee && n.callee.type === 'Ident') {
              const nm = n.callee.name;
              if (!globalNames.has(nm) && !TYPES_BASE.has(nm)) checkExpr(n.callee, scopes);
            } else checkExpr(n.callee, scopes);
            (n.args || []).forEach((a) => checkExpr(a, scopes));
            return;
          case 'Assign':
            checkExpr(n.target, scopes);
            checkExpr(n.value, scopes);
            return;
          case 'Unary':
            checkExpr(n.argument, scopes);
            return;
          case 'Binary':
          case 'Seq':
            checkExpr(n.left, scopes);
            checkExpr(n.right, scopes);
            return;
          case 'Conditional':
            checkExpr(n.test, scopes);
            checkExpr(n.consequent, scopes);
            checkExpr(n.alternate, scopes);
            return;
          case 'Index':
            checkExpr(n.object, scopes);
            checkExpr(n.index, scopes);
            return;
          case 'InitList':
            (n.elements || []).forEach((e) => checkExpr(e, scopes));
            return;
          case 'Cast':
            checkExpr(n.argument, scopes);
            return;
          case 'Sizeof':
            if (n.argument) checkExpr(n.argument, scopes);
            return;
          case 'Update':
            checkExpr(n.argument, scopes);
            return;
          default:
            return;
        }
      }
      function checkStmt(n, scopes) {
        if (!n || typeof n !== 'object') return;
        switch (n.type) {
          case 'Block': {
            const sc = new Set();
            scopes.push(sc);
            (n.body || []).forEach((st) => checkStmt(st, scopes));
            scopes.pop();
            return;
          }
          case 'Decl': {
            const sc = scopes[scopes.length - 1];
            (n.items || []).forEach((it) => {
              if (it.dims) (it.dims || []).forEach((d) => d && checkExpr(d, scopes));
              if (it.init) checkExpr(it.init, scopes);
              if (it.ctorArgs) it.ctorArgs.forEach((a) => checkExpr(a, scopes));
              sc.add(it.name);
            });
            return;
          }
          case 'ExprStmt':
            checkExpr(n.expr, scopes);
            return;
          case 'If':
            checkExpr(n.test, scopes);
            checkStmt(n.consequent, scopes);
            checkStmt(n.alternate, scopes);
            return;
          case 'While':
          case 'DoWhile':
            checkExpr(n.test, scopes);
            checkStmt(n.body, scopes);
            return;
          case 'For': {
            const sc = new Set();
            scopes.push(sc);
            checkStmt(n.init, scopes);
            checkExpr(n.test, scopes);
            checkExpr(n.update, scopes);
            checkStmt(n.body, scopes);
            scopes.pop();
            return;
          }
          case 'ForRange': {
            checkExpr(n.iterable, scopes);
            const sc = new Set([n.name]);
            scopes.push(sc);
            checkStmt(n.body, scopes);
            scopes.pop();
            return;
          }
          case 'Switch':
            checkExpr(n.disc, scopes);
            (n.cases || []).forEach((c) => {
              checkExpr(c.test, scopes);
              (c.body || []).forEach((st) => checkStmt(st, scopes));
            });
            return;
          case 'Return':
            checkExpr(n.argument, scopes);
            return;
          default:
            return;
        }
      }
      const TYPES_BASE = new Set([
        'int',
        'float',
        'char',
        'long',
        'byte',
        'word',
        'String',
        'bool',
        'unsigned',
        'double',
        'short',
      ]);
      (program.items || []).forEach((it) => {
        if (it.type !== 'Func') return;
        const sc = new Set();
        scopesPush.call(null);
        const scopes = [sc];
        (it.params || []).forEach((pp) => sc.add(pp.name));
        checkStmt(it.body, scopes);
      });
      function scopesPush() {}
    }

    *runInterrupts() {
      const sim = this.sim;
      if (!sim || !sim.takeInterrupts) return;
      const list = sim.takeInterrupts();
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const fn = list[i];
        if (fn && typeof fn.__invoke === 'function') yield* fn.__invoke();
      }
    }

    installConstants(env) {
      const C = {
        HIGH: 1,
        LOW: 0,
        INPUT: 0,
        OUTPUT: 1,
        INPUT_PULLUP: 2,
        LED_BUILTIN: 13,
        true: 1,
        false: 0,
        NULL: 0,
        PI: Math.PI,
        HALF_PI: Math.PI / 2,
        TWO_PI: Math.PI * 2,
        DEG_TO_RAD: Math.PI / 180,
        RAD_TO_DEG: 180 / Math.PI,
        DEC: 10,
        HEX: 16,
        OCT: 8,
        BIN: 2,
        A0: 14,
        A1: 15,
        A2: 16,
        A3: 17,
        A4: 18,
        A5: 19,
        CHANGE: 1,
        RISING: 2,
        FALLING: 3,
        LSBFIRST: 0,
        MSBFIRST: 1,
        DEFAULT: 0,
        EXTERNAL: 0,
        INTERNAL: 1,
        INTERNAL1V1: 1,
        INTERNAL2V56: 2,
        NOT_A_PIN: 0,
        NOT_AN_INTERRUPT: -1,
        SERIAL_8N1: 0,
        SERIAL_5N1: 1,
        PROGMEM: 0,
        LED_BUILTIN_RX: 0,
        LED_BUILTIN_TX: 1,
      };
      for (const k in C) env.declare(k, C[k], 'int');
      env.declare('Serial', { __obj: 'Serial' }, 'Serial');
      env.declare('EEPROM', { __obj: 'EEPROM' }, 'EEPROM');
      env.declare('Wire', { __obj: 'Wire' }, 'Wire');
    }

    /* ---------------- types ---------------- */
    coerce(type, value) {
      const base = BASE(type);
      if (typeof type === 'string' && type.indexOf('*') >= 0) return value;
      if (value && value.__float && base !== 'float' && base !== 'double') value = value.value;
      if (value && value.__char) {
        if (base === 'char') return value;
        value = value.code;
      }
      if (value && value.__obj === 'String') {
        if (base === 'String') return value;
        value = value.value;
      }
      if (base === 'String') {
        return value instanceof StringObj ? value : new StringObj(this.toStr(value));
      }
      if (base === 'char') {
        if (value && value.__char) return value;
        return new Char(num(value));
      }
      if (base === 'bool' || base === 'boolean') return num(value) ? 1 : 0;
      if (value && typeof value === 'object') return value;
      const n = num(value);
      switch (base) {
        case 'int':
          return isUnsigned(type) ? Math.trunc(n) & 0xffff : (Math.trunc(n) << 16) >> 16;
        case 'long':
          return isUnsigned(type) ? Math.trunc(n) >>> 0 : Math.trunc(n) | 0;
        case 'short':
          return isUnsigned(type) ? Math.trunc(n) & 0xffff : (Math.trunc(n) << 16) >> 16;
        case 'word':
          return Math.trunc(n) & 0xffff;
        case 'byte':
        case 'uint8_t':
          return Math.trunc(n) & 0xff;
        case 'uint16_t':
          return Math.trunc(n) & 0xffff;
        case 'uint32_t':
          return Math.trunc(n) >>> 0;
        case 'int8_t':
          return (Math.trunc(n) << 24) >> 24;
        case 'int16_t':
          return (Math.trunc(n) << 16) >> 16;
        case 'int32_t':
          return Math.trunc(n) | 0;
        case 'float':
        case 'double':
          return new FloatVal(Math.fround(n));
        default:
          return value;
      }
    }

    defaultValue(type) {
      const base = BASE(type);
      if (base === 'String') return new StringObj('');
      if (base === 'Servo') return this.makeServo();
      if (base === 'LiquidCrystal') return this.makeLCD([]);
      if (this.isDeviceType(base)) return this.makeDevice(base, []);
      if (base === 'char') return new Char(0);
      return 0;
    }

    isDeviceType(base) {
      return ['Servo', 'LiquidCrystal', 'LCD', 'Stepper', 'DHT', 'SoftwareSerial'].indexOf(base) >= 0;
    }

    makeDevice(base, args) {
      if (base === 'Servo') return this.makeServo();
      if (base === 'LiquidCrystal' || base === 'LCD') return this.makeLCD(args);
      return { __obj: base };
    }

    makeServo() {
      return { __obj: 'Servo', partId: null, pin: null, angle: 90, attached: false };
    }

    makeLCD(pins) {
      return {
        __obj: 'LCD',
        pins: pins || [],
        partId: null,
        col: 0,
        row: 0,
        cols: 16,
        rows: 2,
        buffer: Array.from({ length: 2 }, () => ' '.repeat(16)),
        display: true,
      };
    }

    toStr(v, format) {
      if (v == null) return '';
      if (typeof v === 'string') return v;
      if (v.__char) return String.fromCharCode(v.code);
      if (v.__float) {
        if (typeof format === 'number' && format >= 0 && format <= 10)
          return v.value.toFixed(Math.trunc(format));
        return v.value.toFixed(2);
      }
      if (v.__obj === 'String') return v.value;
      if (typeof v === 'number') {
        /* Format argument: only DEC/HEX/OCT/BIN are base switches; every other
           number is a decimal-place count for a float (Arduino semantics), so
           println(3.14159, 2) prints 3.14 while println(255, HEX) prints FF. */
        if (format === 16) return (v >>> 0).toString(16).toUpperCase();
        if (format === 2 && Number.isInteger(v)) return (v >>> 0).toString(2);
        if (format === 8) return (v >>> 0).toString(8);
        if (format === 10) return String(Math.trunc(v));
        const digits = typeof format === 'number' && format >= 0 && format <= 10 ? Math.trunc(format) : 2;
        if (Number.isInteger(v) && typeof format !== 'number') return String(v);
        if (Number.isInteger(v) && format === 2) return (v >>> 0).toString(2);
        return v.toFixed(digits);
      }
      if (v.__array) {
        if (v.charArray)
          return v.elems
            .map((c) => String.fromCharCode(num(c)))
            .join('')
            .replace(/\0+$/, '');
        return '[array]';
      }
      return String(v);
    }

    truthy(v) {
      if (typeof v === 'string') return v.length > 0;
      if (v && (v.__obj || v.__struct || v.__ptr || v.__array)) return v.__array ? v.elems.length > 0 : true;
      if (v && v.__array) return v.elems.length > 0;
      if (v && v.__obj === 'String') return v.value.length > 0;
      return num(v) !== 0;
    }

    pinId(v) {
      if (typeof v === 'string') return v;
      const n = Math.trunc(num(v));
      if (n >= 0 && n <= 13) return 'D' + n;
      if (n >= 14 && n <= 19) return 'A' + (n - 14);
      return 'D' + n;
    }

    analogChannel(v) {
      const n = Math.trunc(num(v));
      if (n <= 5 && n >= 0) return n;
      if (n >= 14 && n <= 19) return n - 14;
      if (n >= 54 && n <= 69) return n - 54;
      return n;
    }

    /* ---------------- statements ---------------- */
    *execStmt(node, env) {
      if (!node) return;
      this.currentLine = node.line || this.currentLine;
      switch (node.type) {
        case 'Block': {
          const inner = new Env(env);
          for (const s of node.body) {
            yield* this.execStmt(s, inner);
            yield* this.runInterrupts();
          }
          return;
        }
        case 'Empty':
          return;
        case 'Decl':
          yield* this.execDecl(node, env);
          return;
        case 'Enum':
          this.installEnum(node, env);
          return;
        case 'ForRange': {
          const iter = yield* this.evalExpr(node.iterable, env);
          let list = [];
          if (iter && iter.__array) list = iter.elems.slice();
          else if (typeof iter === 'string') list = Array.from(iter, (ch) => new Char(ch.charCodeAt(0)));
          else if (iter && iter.__obj === 'String')
            list = Array.from(iter.value, (ch) => new Char(ch.charCodeAt(0)));
          else throw this.err('Range-based for expects an array or String', node.line);
          const loopEnv = new Env(env);
          loopEnv.declare(node.name, this.defaultValue(node.declType), node.declType);
          const entry = loopEnv.vars.get(node.name);
          for (const v of list) {
            entry.value = this.coerce(node.declType, v);
            try {
              yield* this.execStmt(node.body, loopEnv);
            } catch (e) {
              if (e instanceof Signals.Break) break;
              if (e instanceof Signals.Continue) continue;
              throw e;
            }
          }
          return;
        }
        case 'ExprStmt': {
          const prevVoid = this._voidOk;
          this._voidOk = true;
          try {
            yield* this.evalExpr(node.expr, env);
          } finally {
            this._voidOk = prevVoid;
          }
          return;
        }
        case 'If': {
          if (this.truthy(yield* this.evalExpr(node.test, env))) {
            yield* this.execStmt(node.consequent, env);
          } else if (node.alternate) {
            yield* this.execStmt(node.alternate, env);
          }
          return;
        }
        case 'While': {
          let guard = 0;
          while (this.truthy(yield* this.evalExpr(node.test, env))) {
            try {
              yield* this.execStmt(node.body, env);
            } catch (e) {
              if (e instanceof Signals.Break) break;
              if (e instanceof Signals.Continue) {
                /* fallthrough */
              } else throw e;
            }
            if (++guard % 500 === 0) yield { type: 'slice' };
          }
          return;
        }
        case 'DoWhile': {
          let guard = 0;
          do {
            try {
              yield* this.execStmt(node.body, env);
            } catch (e) {
              if (e instanceof Signals.Break) break;
              if (!(e instanceof Signals.Continue)) throw e;
            }
            if (++guard % 500 === 0) yield { type: 'slice' };
          } while (this.truthy(yield* this.evalExpr(node.test, env)));
          return;
        }
        case 'For': {
          const inner = new Env(env);
          if (node.init) yield* this.execStmt(node.init, inner);
          let guard = 0;
          while (node.test == null || this.truthy(yield* this.evalExpr(node.test, inner))) {
            try {
              yield* this.execStmt(node.body, inner);
            } catch (e) {
              if (e instanceof Signals.Break) break;
              if (!(e instanceof Signals.Continue)) throw e;
            }
            if (node.update) yield* this.evalExpr(node.update, inner);
            if (++guard % 500 === 0) yield { type: 'slice' };
          }
          return;
        }
        case 'Switch': {
          const disc = num(yield* this.evalExpr(node.disc, env));
          let matched = -1;
          for (let i = 0; i < node.cases.length; i++) {
            const c = node.cases[i];
            if (c.test == null) continue;
            if (num(yield* this.evalExpr(c.test, env)) === disc) {
              matched = i;
              break;
            }
          }
          if (matched < 0) {
            for (let i = 0; i < node.cases.length; i++) {
              if (node.cases[i].test == null) {
                matched = i;
                break;
              }
            }
          }
          if (matched < 0) return;
          try {
            for (let i = matched; i < node.cases.length; i++) {
              for (const s of node.cases[i].body) yield* this.execStmt(s, env);
            }
          } catch (e) {
            if (!(e instanceof Signals.Break)) throw e;
          }
          return;
        }
        case 'Return': {
          const v = node.argument ? yield* this.evalExpr(node.argument, env) : 0;
          throw new Signals.Return(v);
        }
        case 'Break':
          throw new Signals.Break();
        case 'Continue':
          throw new Signals.Continue();
        case 'Func':
        case 'FuncProto':
          return;
        default:
          throw this.err('Unsupported statement: ' + node.type, node.line);
      }
    }

    installEnum(node, env) {
      let nextVal = 0;
      for (const it of node.items || []) {
        let v = nextVal;
        if (it.value) {
          if (it.value.type === 'Number') v = it.value.value;
          else if (it.value.type === 'Ident') {
            const e = env.find(it.value.name);
            v = e ? num(e.value) : nextVal;
          } else v = nextVal;
        }
        env.declare(it.name, v, 'int');
        const ent = env.vars.get(it.name);
        if (ent) ent.isConst = true;
        nextVal = num(v) + 1;
      }
    }

    *execDecl(node, env) {
      const rawType = node.declType;
      const cleanBase = rawType.replace(/^(struct|class|enum)\s+/, '');
      if (node.ref) {
        for (const item of node.items) {
          let entry = null;
          if (item.init && item.init.type === 'Ident') entry = env.find(item.init.name);
          else if (item.init && item.init.type === 'Unary' && item.init.op === '&') {
            const pv = yield* this.evalExpr(item.init, env);
            if (pv && pv.__ptr && pv.entry) entry = pv.entry;
          }
          if (!entry) throw this.err('Reference must bind to a variable', item.line);
          env.vars.set(item.name, entry);
        }
        return;
      }
      if (this.structDefs && this.structDefs[cleanBase]) {
        const fields = this.structDefs[cleanBase];
        for (const item of node.items) {
          const obj = { __struct: true, type: cleanBase, fields: {} };
          fields.forEach((f) => {
            obj.fields[f.name] = this.defaultValue(f.type);
          });
          if (item.init) {
            if (item.init.type === 'InitList') {
              const elems = item.init.elements;
              for (let i = 0; i < elems.length && i < fields.length; i++) {
                obj.fields[fields[i].name] = this.coerce(fields[i].type, yield* this.evalExpr(elems[i], env));
              }
            } else {
              const v = yield* this.evalExpr(item.init, env);
              if (v && v.__struct) Object.assign(obj.fields, v.fields);
            }
          }
          env.declare(item.name, obj, cleanBase);
        }
        return;
      }
      const type = node.pointer ? rawType + '*' : rawType;
      const base = BASE(rawType);
      for (const item of node.items) {
        let value;
        if (item.ctorArgs) {
          const args = [];
          for (const a of item.ctorArgs) args.push(yield* this.evalExpr(a, env));
          value = this.makeDevice(base, args);
        } else if (item.dims && item.dims.length) {
          let charArray = base === 'char' && !node.pointer;
          const sizes = [];
          for (const d of item.dims) {
            sizes.push(d ? Math.max(0, Math.trunc(num(yield* this.evalExpr(d, env)))) : null);
          }
          const coerceElem = (v) => (charArray ? new Char(num(v)) : this.coerce(type, v));
          if (item.dims.length === 1) {
            let size = sizes[0];
            const elems = [];
            if (item.init) {
              if (item.init.type === 'String' && charArray) {
                for (let i = 0; i < item.init.value.length; i++)
                  elems.push(new Char(item.init.value.charCodeAt(i)));
                if (size == null) size = item.init.value.length;
              } else if (item.init.type === 'InitList') {
                for (const e of item.init.elements) elems.push(coerceElem(yield* this.evalExpr(e, env)));
              } else {
                const v = yield* this.evalExpr(item.init, env);
                if (v && v.__array) elems.push.apply(elems, v.elems);
                else elems.push(coerceElem(v));
              }
            }
            if (size == null) size = elems.length;
            while (elems.length < size) elems.push(this.defaultValue(type));
            elems.length = size;
            value = { __array: true, elems, charArray, type: base };
          } else {
            const outerSize = sizes[0];
            const innerSize = sizes[1] == null ? 0 : sizes[1];
            const rows = [];
            if (item.init && item.init.type === 'InitList') {
              for (const rowNode of item.init.elements) {
                const row = [];
                if (rowNode && rowNode.type === 'InitList') {
                  for (const e of rowNode.elements) row.push(coerceElem(yield* this.evalExpr(e, env)));
                } else row.push(coerceElem(yield* this.evalExpr(rowNode, env)));
                while (row.length < innerSize) row.push(this.defaultValue(type));
                row.length = innerSize;
                rows.push({ __array: true, elems: row, charArray, type: base });
              }
            }
            const os = outerSize == null ? rows.length : outerSize;
            while (rows.length < os) {
              const row = [];
              for (let k = 0; k < innerSize; k++) row.push(this.defaultValue(type));
              rows.push({ __array: true, elems: row, charArray, type: base });
            }
            rows.length = os;
            value = { __array: true, elems: rows, charArray, type: base };
          }
        } else if (item.init) {
          const initVal = yield* this.evalExpr(item.init, env);
          if (
            (base === 'int' ||
              base === 'long' ||
              base === 'short' ||
              base === 'float' ||
              base === 'double' ||
              base === 'byte' ||
              base === 'unsigned int') &&
            (typeof initVal === 'string' || (initVal && initVal.__obj === 'String'))
          ) {
            throw this.err(
              "Cannot assign a string to '" + type + "' variable '" + item.name + "'",
              item.line
            );
          }
          value = this.coerce(type, initVal);
        } else {
          value = this.defaultValue(type);
        }
        if (!node.static && env.vars.has(item.name)) {
          throw this.err("'" + item.name + "' is already declared in this scope", item.line);
        }
        if (node.static) {
          let entry = this.statics.get(item);
          if (!entry) {
            entry = { value, type };
            this.statics.set(item, entry);
          }
          env.vars.set(item.name, entry);
        } else {
          const declared = env.declare(item.name, value, type);
          const entry = env.vars.get(item.name);
          if (entry && /\bconst\b/.test(rawType)) entry.isConst = true;
          void declared;
        }
      }
    }

    /* ---------------- expressions ---------------- */
    *evalExpr(node, env) {
      if (!node) return 0;
      switch (node.type) {
        case 'Number':
          return node.isFloat ? new FloatVal(Math.fround(node.value)) : node.value;
        case 'String':
          return node.value;
        case 'Char':
          return new Char(node.value);
        case 'Ident': {
          const entry = env.find(node.name);
          if (!entry) {
            /* A bare function name is a value, so sketches can pass a
               callback to attachInterrupt() the way real C does. The wrapper
               carries the AST node and is invoked by the runtime itself. */
            const fnNode = this.functions && this.functions[node.name];
            if (fnNode) {
              const rt = this;
              const cb = function () {};
              cb.__fnNode = fnNode;
              cb.__invoke = function* () {
                yield* rt.callUser(fnNode, []);
              };
              return cb;
            }
            throw this.err("'" + node.name + "' was not declared in this scope", node.line);
          }
          return entry.value;
        }
        case 'Member': {
          const obj = yield* this.evalExpr(node.object, env);
          if (obj && obj.__array && node.prop === 'length') return obj.elems.length;
          if (typeof obj === 'string' && node.prop === 'length') return obj.length;
          if (obj && obj.__obj === 'String' && node.prop === 'length') return obj.value.length;
          if (obj && obj.__struct) {
            if (Object.prototype.hasOwnProperty.call(obj.fields, node.prop)) return obj.fields[node.prop];
            throw this.err("Struct '" + obj.type + "' has no field '" + node.prop + "'", node.line);
          }
          throw this.err("Unknown property '" + node.prop + "'", node.line);
        }
        case 'Index': {
          const obj = yield* this.evalExpr(node.object, env);
          const idx = Math.trunc(num(yield* this.evalExpr(node.index, env)));
          if (obj && obj.__array) {
            if (idx < 0 || idx >= obj.elems.length) return obj.charArray ? new Char(0) : 0;
            return obj.elems[idx];
          }
          if (typeof obj === 'string') return new Char(obj.charCodeAt(idx) || 0);
          if (obj && obj.__obj === 'String') return new Char(obj.value.charCodeAt(idx) || 0);
          if (obj && obj.__bits) return (obj.value >> idx) & 1;
          throw this.err('Value is not indexable', node.line);
        }
        case 'Unary': {
          if (node.op === '++' || node.op === '--')
            return yield* this.applyUpdate(node.argument, node.op === '++' ? 1 : -1, true, env, node.line);
          if (node.op === '&') {
            const arg = node.argument;
            if (arg && arg.type === 'Ident') {
              const entry = env.find(arg.name);
              if (!entry) throw this.err("'" + arg.name + "' was not declared in this scope", node.line);
              return { __ptr: true, entry };
            }
            if (arg && arg.type === 'Index') {
              const obj = yield* this.evalExpr(arg.object, env);
              const idx = Math.trunc(num(yield* this.evalExpr(arg.index, env)));
              if (!obj || !obj.__array) throw this.err('Value is not indexable', node.line);
              if (idx < 0 || idx >= obj.elems.length) throw this.err('Array index out of bounds', node.line);
              return { __ptr: true, array: obj, index: idx };
            }
            throw this.err('Cannot take the address of this expression', node.line);
          }
          if (node.op === '*') {
            const pv = yield* this.evalExpr(node.argument, env);
            if (!pv || !pv.__ptr) throw this.err('Dereference of a non-pointer value', node.line);
            return this.derefPtr(pv);
          }
          const v = yield* this.evalExpr(node.argument, env);
          switch (node.op) {
            case '!':
              return this.truthy(v) ? 0 : 1;
            case '~':
              return ~Math.trunc(num(v));
            case '-':
              return -num(v);
            case '+':
              return num(v);
            default:
              throw this.err('Unsupported unary operator ' + node.op, node.line);
          }
        }
        case 'Update':
          return yield* this.applyUpdate(
            node.argument,
            node.op === '++' ? 1 : -1,
            node.prefix,
            env,
            node.line
          );
        case 'Cast': {
          const v = yield* this.evalExpr(node.argument, env);
          return this.coerce(node.to, v);
        }
        case 'Sizeof': {
          if (!node.argument) {
            if (node.typeName) {
              const b = BASE(node.typeName);
              if (b === 'char' || b === 'byte' || b === 'uint8_t' || b === 'int8_t') return 1;
              if (
                b === 'long' ||
                b === 'float' ||
                b === 'double' ||
                b === 'uint32_t' ||
                b === 'int32_t' ||
                /\*/.test(node.typeName)
              )
                return 4;
              return 2;
            }
            return 2;
          }
          const v = yield* this.evalExpr(node.argument, env);
          if (v && v.__array) {
            let width = 2;
            const t = BASE(v.type || 'int');
            if (t === 'char' || t === 'byte') width = 1;
            else if (t === 'long' || t === 'float' || t === 'double' || t === 'uint32_t' || t === 'int32_t')
              width = 4;
            return v.elems.length * width;
          }
          if (v && v.__obj === 'String') return v.value.length;
          return 2;
        }
        case 'Conditional':
          return this.truthy(yield* this.evalExpr(node.test, env))
            ? yield* this.evalExpr(node.consequent, env)
            : yield* this.evalExpr(node.alternate, env);
        case 'Seq': {
          yield* this.evalExpr(node.left, env);
          return yield* this.evalExpr(node.right, env);
        }
        case 'Assign':
          return yield* this.execAssign(node, env);
        case 'Binary':
          return yield* this.execBinary(node, env);
        case 'Call':
          return yield* this.execCall(node, env);
        case 'InitList': {
          const arr = [];
          for (const e of node.elements) {
            if (e.type === 'InitList')
              throw this.err('Nested initialiser lists are not supported', node.line);
            arr.push(yield* this.evalExpr(e, env));
          }
          return { __array: true, elems: arr, charArray: false, type: 'int' };
        }
        default:
          throw this.err('Unsupported expression: ' + node.type, node.line);
      }
    }

    exprIsLong(node, env) {
      if (!node) return false;
      if (node.type === 'Number') return !!node.long;
      if (node.type === 'Ident') {
        const e = env.find(node.name);
        return !!(e && /(^|[ *])(long|uint32_t|int32_t)($|[ *])/.test(e.type || ''));
      }
      if (node.type === 'Binary') return this.exprIsLong(node.left, env) || this.exprIsLong(node.right, env);
      if (node.type === 'Unary') return this.exprIsLong(node.argument, env);
      if (node.type === 'Cast') return /(^|\s)(long|uint32_t|int32_t)\b/.test(node.to || '');
      if (node.type === 'Call') {
        const name = node.callee && node.callee.type === 'Ident' ? node.callee.name : '';
        return /^(millis|micros)$/.test(name);
      }
      return false;
    }

    exprIsUnsigned(node, env) {
      if (!node) return false;
      if (node.type === 'Number') return !!node.unsigned;
      if (node.type === 'Ident') {
        const e = env.find(node.name);
        return !!(e && /\bunsigned\b|\buint/.test(e.type || ''));
      }
      if (node.type === 'Binary')
        return this.exprIsUnsigned(node.left, env) || this.exprIsUnsigned(node.right, env);
      if (node.type === 'Unary') return this.exprIsUnsigned(node.argument, env);
      return false;
    }

    /* Static float-ness so 1.0/4.0 and float variables divide in floating point */
    exprIsFloat(node, env) {
      if (!node) return false;
      switch (node.type) {
        case 'Number':
          return !!node.isFloat;
        case 'Cast':
          return /^(float|double)$/.test(BASE(node.to));
        case 'Ident': {
          const e = env.find(node.name);
          return e ? /^(float|double)$/.test(BASE(e.type)) : false;
        }
        case 'Binary':
          return this.exprIsFloat(node.left, env) || this.exprIsFloat(node.right, env);
        case 'Unary':
          return node.op === '-' || node.op === '+' ? this.exprIsFloat(node.argument, env) : false;
        case 'Conditional':
          return this.exprIsFloat(node.consequent, env) || this.exprIsFloat(node.alternate, env);
        case 'Call': {
          const name = node.callee && node.callee.type === 'Ident' ? node.callee.name : '';
          return /^(sqrt|pow|sin|cos|tan|asin|acos|atan|atan2|fabs|fmod|exp|log|log10|hypot)$/.test(name);
        }
        case 'Index': {
          const e = node.object && node.object.type === 'Ident' ? env.find(node.object.name) : null;
          return e ? /^(float|double)$/.test(BASE(e.type)) : false;
        }
        default:
          return false;
      }
    }

    *execBinary(node, env) {
      if (node.op === '&&') {
        const l = yield* this.evalExpr(node.left, env);
        if (!this.truthy(l)) return 0;
        return this.truthy(yield* this.evalExpr(node.right, env)) ? 1 : 0;
      }
      if (node.op === '||') {
        const l = yield* this.evalExpr(node.left, env);
        if (this.truthy(l)) return 1;
        return this.truthy(yield* this.evalExpr(node.right, env)) ? 1 : 0;
      }
      const a = yield* this.evalExpr(node.left, env);
      const b = yield* this.evalExpr(node.right, env);
      const op = node.op;
      if ((a && a.__ptr) || (b && b.__ptr)) {
        if (op === '==' || op === '!=') {
          const same = a === b;
          return (op === '==' ? same : !same) ? 1 : 0;
        }
        throw this.err('Pointer arithmetic is not supported by this simulator', node.line);
      }
      if (op === '+' && (isStr(a) || isStr(b))) {
        return this.toStr(a) + this.toStr(b);
      }
      const x = num(a),
        y = num(b);
      const longOp = this.exprIsLong(node.left, env) || this.exprIsLong(node.right, env);
      const unsignedOp = this.exprIsUnsigned(node.left, env) || this.exprIsUnsigned(node.right, env);
      const floatOp = this.exprIsFloat(node.left, env) || this.exprIsFloat(node.right, env);
      const wrapF = (v) => (floatOp ? new FloatVal(Math.fround(v)) : v);
      const wrap16 = (v) => {
        if (op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=') return v;
        if (floatOp) return new FloatVal(Math.fround(v));
        if (longOp) return unsignedOp ? v >>> 0 : v | 0;
        if (!Number.isInteger(v)) return v;
        return unsignedOp ? v & 0xffff : (v << 16) >> 16;
      };
      switch (op) {
        case '+':
          return wrapF(x + y);
        case '-':
          return wrapF(x - y);
        case '*':
          return wrapF(x * y);
        case '/':
          if (y === 0) return x === 0 ? NaN : x > 0 ? Infinity : -Infinity;
          if (
            !this.exprIsFloat(node.left, env) &&
            !this.exprIsFloat(node.right, env) &&
            Number.isInteger(x) &&
            Number.isInteger(y)
          ) {
            return wrap16(Math.trunc(x / y));
          }
          return wrapF(x / y);
        case '%':
          return y === 0 ? 0 : Math.trunc(x) % Math.trunc(y);
        case '==':
          return isStr(a) || isStr(b) ? (this.toStr(a) === this.toStr(b) ? 1 : 0) : x === y ? 1 : 0;
        case '!=':
          return isStr(a) || isStr(b) ? (this.toStr(a) !== this.toStr(b) ? 1 : 0) : x !== y ? 1 : 0;
        case '<':
          return x < y ? 1 : 0;
        case '>':
          return x > y ? 1 : 0;
        case '<=':
          return x <= y ? 1 : 0;
        case '>=':
          return x >= y ? 1 : 0;
        case '&':
          return (Math.trunc(x) & Math.trunc(y)) | 0;
        case '|':
          return Math.trunc(x) | Math.trunc(y) | 0;
        case '^':
          return (Math.trunc(x) ^ Math.trunc(y)) | 0;
        case '<<':
          return (Math.trunc(x) << (Math.trunc(y) & 31)) | 0;
        case '>>':
          return (Math.trunc(x) >> (Math.trunc(y) & 31)) | 0;
        default:
          throw this.err('Unsupported operator ' + op, node.line);
      }
    }

    *applyUpdate(target, delta, prefix, env, line) {
      if (target.type === 'Member') {
        const obj = yield* this.evalExpr(target.object, env);
        if (!obj || !obj.__struct) throw this.err('Member update needs a struct value', line);
        const old = num(obj.fields[target.prop]);
        const nv = old + delta;
        obj.fields[target.prop] = nv;
        return prefix ? nv : old;
      }
      if (target.type === 'Unary' && target.op === '*') {
        const pv = yield* this.evalExpr(target.argument, env);
        if (!pv || !pv.__ptr) throw this.err('Dereference of a non-pointer value', line);
        const old = num(this.derefPtr(pv));
        const nv = old + delta;
        this.setPtr(pv, nv);
        return prefix ? nv : old;
      }
      if (target.type === 'Ident') {
        const entry = env.find(target.name);
        if (!entry) throw this.err("'" + target.name + "' was not declared in this scope", line);
        if (entry.isConst) throw this.err("Cannot assign to const variable '" + target.name + "'", line);
        const old = num(entry.value);
        const nv = this.coerce(entry.type, old + delta);
        entry.value = nv;
        return prefix ? nv : old;
      }
      if (target.type === 'Index') {
        const obj = yield* this.evalExpr(target.object, env);
        const idx = Math.trunc(num(yield* this.evalExpr(target.index, env)));
        if (!obj || !obj.__array) throw this.err('Value is not indexable', line);
        if (idx < 0 || idx >= obj.elems.length)
          throw this.err('Array index ' + idx + ' is out of bounds (size ' + obj.elems.length + ')', line);
        const old = num(obj.elems[idx] || 0);
        const nv = obj.charArray ? new Char(old + delta) : old + delta;
        obj.elems[idx] = nv;
        return prefix ? nv : old;
      }
      throw this.err('Invalid increment target', line);
    }

    derefPtr(pv) {
      if (pv.entry) return pv.entry.value;
      if (pv.array) return pv.array.elems[pv.index];
      return 0;
    }

    setPtr(pv, value) {
      if (pv.entry) {
        pv.entry.value = this.coerce(pv.entry.type, value);
        return;
      }
      if (pv.array) pv.array.elems[pv.index] = value;
    }

    *execAssign(node, env) {
      const target = node.target;
      const value = yield* this.evalExpr(node.value, env);
      let result = value;
      if (node.op !== '=') {
        const op = node.op.slice(0, -1);
        const old = yield* this.evalExpr(target, env);
        if (op === '+' && isStr(old)) result = this.toStr(old) + this.toStr(value);
        else if (op === '+') result = num(old) + num(value);
        else if (op === '-') result = num(old) - num(value);
        else if (op === '*') result = num(old) * num(value);
        else if (op === '/')
          result =
            num(value) === 0
              ? this.exprIsFloat(node.value, env)
                ? Infinity
                : 0
              : this.exprIsFloat(node.value, env) || this.exprIsFloat(target, env)
                ? num(old) / num(value)
                : Math.trunc(num(old) / num(value));
        else if (op === '%') result = num(value) === 0 ? 0 : Math.trunc(num(old)) % Math.trunc(num(value));
        else if (op === '&') result = (num(old) & num(value)) | 0;
        else if (op === '|') result = num(old) | num(value) | 0;
        else if (op === '^') result = (num(old) ^ num(value)) | 0;
        else if (op === '<<') result = (num(old) << num(value)) | 0;
        else if (op === '>>') result = (num(old) >> num(value)) | 0;
      }
      if (target.type === 'Ident') {
        const entry = env.find(target.name);
        if (!entry) throw this.err("'" + target.name + "' was not declared in this scope", node.line);
        if (entry.isConst) throw this.err("Cannot assign to const variable '" + target.name + "'", node.line);
        if (
          (entry.type === 'int' ||
            entry.type === 'long' ||
            entry.type === 'short' ||
            entry.type === 'float' ||
            entry.type === 'double' ||
            entry.type === 'byte') &&
          (typeof result === 'string' || (result && result.__obj === 'String'))
        ) {
          throw this.err(
            "Cannot assign a string to '" + entry.type + "' variable '" + target.name + "'",
            node.line
          );
        }
        entry.value = this.coerce(entry.type, result);
        return entry.value;
      }
      if (target.type === 'Member') {
        const obj = yield* this.evalExpr(target.object, env);
        if (!obj || !obj.__struct) throw this.err('Member assignment needs a struct value', node.line);
        if (!Object.prototype.hasOwnProperty.call(obj.fields, target.prop))
          throw this.err("Struct '" + obj.type + "' has no field '" + target.prop + "'", node.line);
        obj.fields[target.prop] = result;
        return result;
      }
      if (target.type === 'Unary' && target.op === '*') {
        const pv = yield* this.evalExpr(target.argument, env);
        if (!pv || !pv.__ptr) throw this.err('Dereference of a non-pointer value', node.line);
        this.setPtr(pv, result);
        return result;
      }
      if (target.type === 'Index') {
        const obj = yield* this.evalExpr(target.object, env);
        const idx = Math.trunc(num(yield* this.evalExpr(target.index, env)));
        if (!obj || !obj.__array) throw this.err('Value is not indexable', node.line);
        if (idx < 0 || idx >= obj.elems.length)
          throw this.err(
            'Array index ' + idx + ' is out of bounds (size ' + obj.elems.length + ')',
            node.line
          );
        obj.elems[idx] = obj.charArray ? new Char(num(result)) : result;
        return result;
      }
      throw this.err('Invalid assignment target', node.line);
    }

    /* ---------------- calls ---------------- */
    *execCall(node, env) {
      const callee = node.callee;
      if (callee.type === 'Ident') {
        const name = callee.name;
        if (name !== 'String' && AC.CPP_TYPES && AC.CPP_TYPES.has(name) && node.args.length === 1) {
          const cv = yield* this.evalExpr(node.args[0], env);
          return this.coerce(name, cv);
        }
        if (this.functions[name]) {
          const list = (this.functionList && this.functionList[name]) || [this.functions[name]];
          let fn = list.find((f) => {
            const req = f.params.filter((p) => !p.default).length;
            return node.args.length >= req && node.args.length <= f.params.length;
          });
          if (!fn) {
            throw this.err(
              'Wrong number of arguments to ' +
                name +
                '() (expected ' +
                list[0].params.length +
                ', got ' +
                node.args.length +
                ')',
              node.line
            );
          }
          if (list.length > 1 && node.args.length >= 1) {
            const floatCall = node.args.some((a) => this.exprIsFloat(a, env));
            const typed = list.find((f) => {
              if (f.params.length !== node.args.length) return false;
              return f.params.some((p) => /^(float|double)$/.test(BASE(p.type))) === floatCall;
            });
            if (typed) fn = typed;
          }
          if (/^\s*void\s*$/.test(fn.returnType || '') && !this._voidOk) {
            throw this.err("Cannot use the result of void function '" + name + "()'", node.line);
          }
          const prevVoidArg = this._voidOk;
          this._voidOk = false;
          const args = [];
          for (let ai = 0; ai < node.args.length; ai++) {
            const a = node.args[ai];
            const pdef = fn.params[ai];
            if (pdef && pdef.ref && a && (a.type === 'Ident' || a.type === 'Index')) {
              if (a.type === 'Ident') {
                const ent = env.find(a.name);
                if (!ent) throw this.err("'" + a.name + "' was not declared in this scope", node.line);
                args.push({ __ptr: true, entry: ent });
              } else {
                const obj = yield* this.evalExpr(a.object, env);
                const idx = Math.trunc(num(yield* this.evalExpr(a.index, env)));
                args.push({ __ptr: true, array: obj, index: idx });
              }
            } else args.push(yield* this.evalExpr(a, env));
          }
          for (let ai = node.args.length; ai < fn.params.length; ai++) {
            const pdef = fn.params[ai];
            args.push(pdef.default ? yield* this.evalExpr(pdef.default, env) : 0);
          }
          this._voidOk = prevVoidArg;
          return yield* this.callUser(fn, args);
        }
        if (
          (name === 'bitSet' || name === 'bitClear' || name === 'bitWrite') &&
          node.args.length >= 2 &&
          node.args[0].type === 'Ident'
        ) {
          const ent = env.find(node.args[0].name);
          if (!ent) throw this.err("'" + node.args[0].name + "' was not declared in this scope", node.line);
          const bit = Math.trunc(num(yield* this.evalExpr(node.args[1], env)));
          let cur = num(ent.value);
          if (name === 'bitSet') cur = cur | (1 << bit);
          else if (name === 'bitClear') cur = cur & ~(1 << bit);
          else cur = num(yield* this.evalExpr(node.args[2], env)) ? cur | (1 << bit) : cur & ~(1 << bit);
          ent.value = this.coerce(ent.type, cur);
          return ent.value;
        }
        const args = [];
        for (const a of node.args) args.push(yield* this.evalExpr(a, env));
        return yield* this.invokeBuiltin(name, args, node.line);
      }
      if (callee.type === 'Member') {
        const obj = yield* this.evalExpr(callee.object, env);
        const args = [];
        for (const a of node.args) args.push(yield* this.evalExpr(a, env));
        return this.callMethod(obj, callee.prop, args, node.line);
      }
      throw this.err('Unsupported function call', node.line);
    }

    *callUser(fn, argVals) {
      if (this.depth > 80) throw this.err('Stack overflow: too many nested function calls');
      const env = new Env(this.globals);
      fn.params.forEach((p, i) => {
        let v = argVals[i];
        if (v === undefined) v = 0;
        if (p.ref) {
          if (v && v.__ptr && v.entry) {
            env.vars.set(p.name, v.entry);
            return;
          }
          if (v && v.__ptr && v.array) {
            const arr = v.array;
            const idx = v.index;
            const entry = { value: arr.elems[idx], type: p.type, __refArray: arr, __refIndex: idx };
            env.vars.set(p.name, entry);
            return;
          }
        }
        env.declare(p.name, p.pointer ? v : this.coerce(p.type, v), p.type + (p.pointer ? '*' : ''));
      });
      this.depth++;
      try {
        try {
          yield* this.execStmt(fn.body, env);
        } catch (e) {
          if (e instanceof Signals.Return) {
            return this.coerce(fn.returnType, e.value);
          }
          throw e;
        }
        return 0;
      } finally {
        this.depth--;
      }
    }

    checkPin(p) {
      if (p == null) return;
      if (typeof p === 'string') {
        if (/^(D|A)\d+$/.test(p)) return;
        if (this.sim && this.sim.warn) this.sim.warn('Invalid pin: ' + p);
        return;
      }
      const n = Math.trunc(num(p));
      if (!(n >= 0 && n <= 19)) {
        if (this.sim && this.sim.warn) this.sim.warn('Invalid pin ' + n + ' — the Uno has pins 0-19.');
      }
    }

    *invokeBuiltin(name, args, line) {
      this.currentLine = line || this.currentLine;
      const ARITY = {
        delay: 1,
        delayMicroseconds: 1,
        pinMode: 2,
        digitalWrite: 2,
        digitalRead: 1,
        analogRead: 1,
        analogWrite: 2,
        millis: 0,
        micros: 0,
      };
      if (Object.prototype.hasOwnProperty.call(ARITY, name) && args.length !== ARITY[name]) {
        throw this.err(
          'Wrong number of arguments to ' +
            name +
            '() (expected ' +
            ARITY[name] +
            ', got ' +
            args.length +
            ')',
          line
        );
      }
      if (name === 'delay') {
        const ms = Math.max(0, num(args[0]));
        if (ms > 0) yield { type: 'delay', ms };
        yield* this.runInterrupts();
        return 0;
      }
      if (name === 'delayMicroseconds') {
        const ms = Math.max(0, num(args[0]) / 1000);
        if (ms > 0) yield { type: 'delay', ms };
        yield* this.runInterrupts();
        return 0;
      }
      if (name === 'pulseIn' || name === 'pulseInLong') {
        const pinId = this.pinId(args[0]);
        const state = this.truthy(args[1]) ? 1 : 0;
        const timeoutUs = args.length > 2 ? num(args[2]) : 1000000;
        const got = this.sim.pulseIn(pinId, state, timeoutUs);
        if (got > 0) return got;
        /* No pulse: a real pulseIn waits for the whole timeout. */
        const ms = Math.max(0, timeoutUs / 1000);
        if (ms > 0) yield { type: 'delay', ms };
        yield* this.runInterrupts();
        return 0;
      }
      const b = this.builtins && this.builtins[name];
      if (b) return b.call(this, args);
      throw this.err("'" + name + "' was not declared in this scope", line);
    }

    buildBuiltins() {
      const self = this;
      const S = () => self.sim;
      return {
        analogReference: (a) => {
          const ref = Math.trunc(num(a[0]));
          S().analogRefVolts = ref === 1 || ref === 3 ? 1.1 : 5;
          return 0;
        },
        pgm_read_byte: (a) => {
          const v = a[0];
          if (v && v.__ptr) return self.derefPtr(v);
          return num(v) & 0xff;
        },
        pgm_read_word: (a) => {
          const v = a[0];
          if (v && v.__ptr) return num(self.derefPtr(v)) & 0xffff;
          return num(v) & 0xffff;
        },
        pgm_read_dword: (a) => {
          const v = a[0];
          if (v && v.__ptr) return num(self.derefPtr(v)) >>> 0;
          return num(v) >>> 0;
        },
        pinMode: (a) => {
          self.checkPin(a[0]);
          S().setPinMode(self.pinId(a[0]), Math.trunc(num(a[1])));
          return 0;
        },
        digitalWrite: (a) => {
          self.checkPin(a[0]);
          const pin = self.pinId(a[0]);
          const sim = S();
          /* Without pinMode(pin, OUTPUT), digitalWrite only enables/disables
             the weak internal pull-up, like a real Uno. */
          if (sim.modes && sim.modes[pin] !== 1) {
            sim.modes[pin] = self.truthy(a[1]) ? 2 : 0;
            sim.outputs[pin] = 0;
            sim._levels = null;
            sim._states = null;
            return 0;
          }
          sim.writeDigital(pin, self.truthy(a[1]) ? 1 : 0);
          return 0;
        },
        digitalRead: (a) => {
          self.checkPin(a[0]);
          return S().readDigital(self.pinId(a[0]));
        },
        analogWrite: (a) => {
          S().writeAnalog(self.pinId(a[0]), AC.clamp(Math.round(num(a[1])), 0, 255));
          return 0;
        },
        analogRead: (a) => S().readAnalog(self.analogChannel(a[0])),
        analogReadResolution: () => 0,
        analogWriteResolution: () => 0,
        millis: () => Math.floor(S().now()),
        micros: () => Math.floor(S().now() * 1000),
        tone: (a) => {
          S().tone(self.pinId(a[0]), num(a[1]), a.length > 2 ? num(a[2]) : null);
          return 0;
        },
        noTone: (a) => {
          S().noTone(self.pinId(a[0]));
          return 0;
        },
        pulseIn: (a) =>
          S().pulseIn(self.pinId(a[0]), self.truthy(a[1]) ? 1 : 0, a.length > 2 ? num(a[2]) : 1000000),
        pulseInLong: (a) =>
          S().pulseIn(self.pinId(a[0]), self.truthy(a[1]) ? 1 : 0, a.length > 2 ? num(a[2]) : 1000000),
        shiftOut: (a) => {
          /* shiftOut(dataPin, clockPin, bitOrder, value)
             Bit-banged: MSBFIRST (1) sends bit 7 first, LSBFIRST (0) bit 0. */
          const dataPin = self.pinId(a[0]);
          const clockPin = self.pinId(a[1]);
          const msb = num(a[2]) !== 0;
          const value = Math.trunc(num(a[3])) & 0xff;
          for (let i = 0; i < 8; i++) {
            const bit = msb ? (value >> (7 - i)) & 1 : (value >> i) & 1;
            S().writeDigital(dataPin, bit);
            S().writeDigital(clockPin, 1);
            S().writeDigital(clockPin, 0);
          }
          return 0;
        },
        shiftIn: (a) => {
          /* shiftIn(dataPin, clockPin, bitOrder) — reads eight clock pulses. */
          const dataPin = self.pinId(a[0]);
          const clockPin = self.pinId(a[1]);
          const msb = num(a[2]) !== 0;
          let out = 0;
          for (let i = 0; i < 8; i++) {
            S().writeDigital(clockPin, 1);
            const bit = S().readDigital(dataPin);
            S().writeDigital(clockPin, 0);
            out = msb ? (out << 1) | bit : out | (bit << i);
          }
          return out & 0xff;
        },
        attachInterrupt: (a) => {
          /* attachInterrupt(digitalPinToInterrupt(pin), handler, mode) */
          const pinId = self.pinId(a[0]);
          const fn = a[1];
          if (typeof fn !== 'function') {
            S().warn('attachInterrupt() needs a function as its second argument.');
            return 0;
          }
          if (S().attachInterrupt) S().attachInterrupt(pinId, fn, num(a[2]));
          return 0;
        },
        detachInterrupt: (a) => {
          if (S().detachInterrupt) S().detachInterrupt(self.pinId(a[0]));
          return 0;
        },
        interrupts: () => 0,
        noInterrupts: () => 0,
        digitalPinToInterrupt: (a) => num(a[0]),
        map: (a) => {
          const x = num(a[0]),
            inMin = num(a[1]),
            inMax = num(a[2]),
            outMin = num(a[3]),
            outMax = num(a[4]);
          if (inMax === inMin) return outMin;
          return Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin);
        },
        constrain: (a) => AC.clamp(num(a[0]), num(a[1]), num(a[2])),
        min: (a) => Math.min(num(a[0]), num(a[1])),
        max: (a) => Math.max(num(a[0]), num(a[1])),
        abs: (a) => Math.abs(num(a[0])),
        fabs: (a) => Math.abs(num(a[0])),
        sq: (a) => num(a[0]) * num(a[0]),
        sqrt: (a) => new FloatVal(Math.fround(Math.sqrt(num(a[0])))),
        pow: (a) => new FloatVal(Math.fround(Math.pow(num(a[0]), num(a[1])))),
        exp: (a) => Math.exp(num(a[0])),
        log: (a) => Math.log(Math.max(1e-12, num(a[0]))),
        log10: (a) => Math.log10(Math.max(1e-12, num(a[0]))),
        sin: (a) => Math.sin(num(a[0])),
        cos: (a) => Math.cos(num(a[0])),
        tan: (a) => Math.tan(num(a[0])),
        asin: (a) => Math.asin(num(a[0])),
        acos: (a) => Math.acos(num(a[0])),
        atan: (a) => Math.atan(num(a[0])),
        atan2: (a) => Math.atan2(num(a[0]), num(a[1])),
        floor: (a) => Math.floor(num(a[0])),
        ceil: (a) => Math.ceil(num(a[0])),
        round: (a) => {
          const x = num(a[0]);
          return x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5);
        },
        fmod: (a) => (num(a[1]) === 0 ? 0 : num(a[0]) % num(a[1])),
        hypot: (a) => Math.hypot(num(a[0]), num(a[1])),
        isnan: (a) => (isNaN(num(a[0])) ? 1 : 0),
        isinf: (a) => (!isFinite(num(a[0])) ? 1 : 0),
        randomSeed: (a) => {
          self.randomState = Math.trunc(num(a[0])) >>> 0;
          return 0;
        },
        random: (a) => {
          let lo = 0,
            hi = 100;
          if (a.length >= 2) {
            lo = Math.trunc(num(a[0]));
            hi = Math.trunc(num(a[1]));
          } else if (a.length === 1) hi = Math.trunc(num(a[0]));
          if (hi <= lo) return lo;
          self.randomState = (self.randomState * 1103515245 + 12345) >>> 0;
          const r = self.randomState / 4294967296;
          return lo + Math.floor(r * (hi - lo));
        },
        bitRead: (a) => (Math.trunc(num(a[0])) >> Math.trunc(num(a[1]))) & 1,
        bitWrite: (a) => {
          const x = Math.trunc(num(a[0]));
          const n = Math.trunc(num(a[1]));
          const b = self.truthy(a[2]) ? 1 : 0;
          return (x & ~(1 << n)) | (b << n);
        },
        bitSet: (a) => Math.trunc(num(a[0])) | (1 << Math.trunc(num(a[1]))) | 0,
        bitClear: (a) => (Math.trunc(num(a[0])) & ~(1 << Math.trunc(num(a[1])))) | 0,
        bit: (a) => 1 << Math.trunc(num(a[0])),
        lowByte: (a) => Math.trunc(num(a[0])) & 0xff,
        highByte: (a) => (Math.trunc(num(a[0])) >> 8) & 0xff,
        F: (a) => self.toStr(a[0]),
        String: (a) => {
          if (a.length > 1 && num(a[1]) === 16)
            return new StringObj((Math.trunc(num(a[0])) >>> 0).toString(16));
          return new StringObj(self.toStr(a[0], a.length > 1 ? num(a[1]) : undefined));
        },
        isDigit: (a) => (/[0-9]/.test(String.fromCharCode(num(a[0]))) ? 1 : 0),
        isAlpha: (a) => (/[a-zA-Z]/.test(String.fromCharCode(num(a[0]))) ? 1 : 0),
        isAlphaNumeric: (a) => (/[a-zA-Z0-9]/.test(String.fromCharCode(num(a[0]))) ? 1 : 0),
        isSpace: (a) => (/\s/.test(String.fromCharCode(num(a[0]))) ? 1 : 0),
        toUpperCase: (a) => String.fromCharCode(num(a[0])).toUpperCase(),
        toLowerCase: (a) => String.fromCharCode(num(a[0])).toLowerCase(),
        yield: () => 0,
        dtostrf: (a) => {
          const v = num(a[0]),
            width = num(a[1]),
            prec = num(a[2]);
          return v.toFixed(Math.max(0, Math.min(10, prec))).padStart(width, ' ');
        },
        sprintf: (a) => {
          /* sprintf(buffer, format, ...) -> number of chars written.
             Supports the printf subset Arduino sketches actually use:
             flags -+ 0 # space, width, precision, and d i u o x X c s f %%
             (plus l/ld length modifiers). */
          const buf = a[0];
          const fmt = this.toStr(a[1]);
          const rest = a.slice(2);
          const text = formatPrintf(fmt, rest, (v, f) => this.toStr(v, f));
          if (buf && buf.__array) {
            for (let i = 0; i < text.length && i < buf.elems.length; i++) {
              buf.elems[i] = buf.charArray ? new Char(text.charCodeAt(i)) : text.charCodeAt(i);
            }
          }
          return text.length;
        },
        snprintf: (a) => {
          const buf = a[0];
          const size = Math.max(0, Math.trunc(num(a[1])));
          const text = formatPrintf(this.toStr(a[2]), a.slice(3), (v, f) => this.toStr(v, f));
          if (buf && buf.__array) {
            const lim = Math.min(size > 0 ? size - 1 : 0, buf.elems.length - 1);
            for (let i = 0; i < lim; i++)
              buf.elems[i] = buf.charArray ? new Char(text.charCodeAt(i) || 0) : text.charCodeAt(i) || 0;
            if (buf.elems.length) buf.elems[Math.max(0, lim)] = buf.charArray ? new Char(0) : 0;
          }
          return text.length;
        },
        radians: (a) => new FloatVal(Math.fround((num(a[0]) * Math.PI) / 180)),
        degrees: (a) => new FloatVal(Math.fround((num(a[0]) * 180) / Math.PI)),
        toupper: (a) => String.fromCharCode(num(a[0])).toUpperCase().charCodeAt(0),
        tolower: (a) => String.fromCharCode(num(a[0])).toLowerCase().charCodeAt(0),
        strlen: (a) => {
          const v = a[0];
          if (typeof v === 'string') return v.length;
          if (v && v.__obj === 'String') return v.value.length;
          if (v && v.__array) {
            let n = 0;
            while (n < v.elems.length && num(v.elems[n]) !== 0) n++;
            return n;
          }
          return this.toStr(v).length;
        },
        itoa: (a) => {
          const val = Math.trunc(num(a[0]));
          const buf = a[1];
          const base = Math.trunc(num(a[2])) || 10;
          const text = val.toString(base);
          if (buf && buf.__array) {
            for (let i = 0; i < text.length && i < buf.elems.length; i++)
              buf.elems[i] = buf.charArray ? new Char(text.charCodeAt(i)) : text.charCodeAt(i);
            if (text.length < buf.elems.length) buf.elems[text.length] = buf.charArray ? new Char(0) : 0;
          }
          return 0;
        },
        strcpy: (a) => {
          const dest = a[0];
          const text = this.toStr(a[1]);
          if (dest && dest.__array)
            for (let i = 0; i <= text.length && i < dest.elems.length; i++)
              dest.elems[i] = dest.charArray
                ? new Char(i < text.length ? text.charCodeAt(i) : 0)
                : i < text.length
                  ? text.charCodeAt(i)
                  : 0;
          return dest;
        },
        strcat: (a) => {
          const dest = a[0];
          const text = this.toStr(a[1]);
          if (dest && dest.__array) {
            let len = 0;
            while (len < dest.elems.length && num(dest.elems[len]) !== 0) len++;
            for (let i = 0; i < text.length && len + i < dest.elems.length - 1; i++) {
              dest.elems[len + i] = dest.charArray ? new Char(text.charCodeAt(i)) : text.charCodeAt(i);
            }
            const end = Math.min(dest.elems.length - 1, len + text.length);
            dest.elems[end] = dest.charArray ? new Char(0) : 0;
          }
          return dest;
        },
        strcmp: (a) => {
          const x = this.toStr(a[0]),
            y = this.toStr(a[1]);
          return x < y ? -1 : x > y ? 1 : 0;
        },
        strncmp: (a) => {
          const x = this.toStr(a[0]).slice(0, num(a[2])),
            y = this.toStr(a[1]).slice(0, num(a[2]));
          return x < y ? -1 : x > y ? 1 : 0;
        },
      };
    }

    callMethod(obj, method, args, line) {
      if (obj == null) throw this.err('Cannot call ' + method + '() on an empty value', line);

      if (obj.__obj === 'Serial') {
        return this.serialCall(method, args, line);
      }
      if (obj.__obj === 'EEPROM') {
        if (!this.eeprom) this.eeprom = new Uint8Array(1024);
        switch (method) {
          case 'read':
          case 'readByte': {
            const a = Math.trunc(num(args[0]));
            return a >= 0 && a < this.eeprom.length ? this.eeprom[a] : 0;
          }
          case 'write':
          case 'writeByte': {
            const a = Math.trunc(num(args[0]));
            if (a >= 0 && a < this.eeprom.length) this.eeprom[a] = Math.trunc(num(args[1])) & 0xff;
            return 0;
          }
          case 'update': {
            const a = Math.trunc(num(args[0]));
            const v = Math.trunc(num(args[1])) & 0xff;
            if (a >= 0 && a < this.eeprom.length && this.eeprom[a] !== v) this.eeprom[a] = v;
            return 0;
          }
          case 'get':
          case 'put':
            return 0;
          case 'length':
            return this.eeprom.length;
          case 'begin':
            return 0;
          default:
            throw this.err('EEPROM has no method ' + method + '()', line);
        }
      }
      if (obj.__obj === 'Wire') {
        if (!this.wireBuf) this.wireBuf = [];
        switch (method) {
          case 'begin':
            return 0;
          case 'beginTransmission':
            this.wireBuf = [];
            return 0;
          case 'write':
            this.wireBuf.push(num(args[0]) & 0xff);
            return 1;
          case 'endTransmission':
            return 0;
          case 'requestFrom':
            this.wireBuf = [];
            return 0;
          case 'read':
            return this.wireBuf.length ? this.wireBuf.shift() : -1;
          case 'available':
            return this.wireBuf.length;
          case 'setClock':
          case 'end':
            return 0;
          default:
            throw this.err('Wire has no method ' + method + '()', line);
        }
      }
      if (obj.__obj === 'Servo') {
        switch (method) {
          case 'attach': {
            const pinId = this.pinId(args[0]);
            obj.pin = pinId;
            obj.partId = this.sim.servoAttach(pinId);
            obj.attached = true;
            return 0;
          }
          case 'detach':
            obj.attached = false;
            obj.partId = null;
            return 0;
          case 'write': {
            const angle = AC.clamp(num(args[0]), 0, 180);
            obj.angle = angle;
            if (obj.attached) this.sim.servoWrite(obj.partId, angle);
            return 0;
          }
          case 'writeMicroseconds': {
            const angle = AC.clamp(((num(args[0]) - 544) * 180) / (2400 - 544), 0, 180);
            obj.angle = angle;
            if (obj.attached) this.sim.servoWrite(obj.partId, angle);
            return 0;
          }
          case 'read':
            return Math.round(obj.angle);
          default:
            throw this.err('Servo has no method ' + method + '()', line);
        }
      }
      if (obj.__obj === 'LCD') {
        return this.lcdCall(obj, method, args, line);
      }
      if (obj.__obj === 'String' || typeof obj === 'string') {
        return this.stringCall(obj, method, args, line);
      }
      if (obj.__array) {
        if (method === 'length') return obj.elems.length;
        throw this.err('Arrays have no method ' + method + '()', line);
      }
      throw this.err('Unknown method ' + method + '()', line);
    }

    serialCall(method, args, line) {
      const sim = this.sim;
      switch (method) {
        case 'begin':
        case 'end':
        case 'flush':
        case 'setTimeout':
          return 0;
        case 'print':
        case 'println': {
          /* Real Arduino: println(val) / println(val, DEC|HEX|OCT|BIN) /
             println(floatVal, digits). The decimal formats are DEC=10, HEX=16,
             OCT=8, BIN=2; anything else is a decimal-place count. */
          const fmt = args.length > 1 ? num(args[1]) : undefined;
          let text = this.toStr(args[0], fmt);
          if (method === 'println') text += '\n';
          sim.serialWrite(text);
          return 0;
        }
        case 'write': {
          const a0 = args[0];
          if (typeof a0 === 'string') {
            sim.serialWrite(a0);
            return a0.length;
          }
          if (a0 && a0.__obj === 'String') {
            sim.serialWrite(a0.value);
            return a0.value.length;
          }
          sim.serialWrite(String.fromCharCode(Math.trunc(num(a0)) & 0xff));
          return 1;
        }
        case 'available':
          return sim.serialAvailable();
        case 'read':
          return sim.serialRead();
        case 'peek':
          return sim.serialPeek ? sim.serialPeek() : 0;
        case 'readString': {
          let out = '';
          while (sim.serialAvailable() > 0) {
            const c = sim.serialRead();
            if (c < 0) break;
            out += String.fromCharCode(c);
          }
          return new StringObj(out);
        }
        case 'readStringUntil': {
          let out = '';
          const term = num(args[0]);
          while (sim.serialAvailable() > 0) {
            const c = sim.serialRead();
            if (c < 0 || c === term) break;
            out += String.fromCharCode(c);
          }
          return new StringObj(out);
        }
        case 'parseInt': {
          let out = '';
          while (sim.serialAvailable() > 0) {
            const c = sim.serialRead();
            if (c < 0) break;
            const ch = String.fromCharCode(c);
            if (/[-0-9]/.test(ch)) out += ch;
            else if (out) break;
          }
          const n = parseInt(out, 10);
          return isNaN(n) ? 0 : n;
        }
        case 'readBytes':
        case 'readBytesUntil':
          return 0;
        default:
          throw this.err('Serial has no method ' + method + '()', line);
      }
    }

    lcdCall(obj, method, args, line) {
      const sim = this.sim;
      const ensure = () => {
        if (obj.partId == null) obj.partId = sim.lcdBind(obj.pins, obj.cols, obj.rows);
        return obj.partId;
      };
      switch (method) {
        case 'begin': {
          obj.cols = Math.trunc(num(args[0])) || 16;
          obj.rows = Math.trunc(num(args[1])) || 2;
          obj.buffer = Array.from({ length: obj.rows }, () => ' '.repeat(obj.cols));
          obj.col = 0;
          obj.row = 0;
          obj.autoscroll = false;
          ensure();
          return 0;
        }
        case 'clear': {
          obj.buffer = Array.from({ length: obj.rows }, () => ' '.repeat(obj.cols));
          obj.col = 0;
          obj.row = 0;
          ensure();
          sim.lcdClear(obj.partId, obj.cols, obj.rows);
          return 0;
        }
        case 'home':
          obj.col = 0;
          obj.row = 0;
          sim.lcdSetCursor(obj.partId, 0, 0);
          return 0;
        case 'setCursor': {
          const col = AC.clamp(Math.trunc(num(args[0])), 0, obj.cols - 1);
          const row = AC.clamp(Math.trunc(num(args[1])), 0, obj.rows - 1);
          obj.col = col;
          obj.row = row;
          sim.lcdSetCursor(obj.partId, col, row);
          return 0;
        }
        case 'print': {
          ensure();
          const text = this.toStr(args[0], args.length > 1 ? num(args[1]) : undefined);
          for (const ch of text) {
            if (ch === '\n') {
              obj.row = Math.min(obj.rows - 1, obj.row + 1);
              obj.col = 0;
              continue;
            }
            const line = obj.buffer[obj.row] || '';
            obj.buffer[obj.row] = (line.slice(0, obj.col) + ch + line.slice(obj.col + 1)).slice(0, obj.cols);
            obj.col++;
            if (obj.col >= obj.cols) {
              if (obj.autoscroll) {
                /* Auto-scroll: each new character at the right edge pushes
                   the line one column to the left. */
                const line = obj.buffer[obj.row] || '';
                obj.buffer[obj.row] = (line.slice(1) + ' ').slice(0, obj.cols);
                obj.col = obj.cols - 1;
              } else {
                /* HD44780 does 40 columns per DDRAM row: characters beyond
                   the visible width stay off-screen instead of wrapping to row 2. */
                obj.col = obj.cols - 1;
              }
            }
          }
          sim.lcdPrint(obj.partId, obj.buffer, obj.row, obj.col);
          return 0;
        }
        case 'write': {
          ensure();
          const code = Math.trunc(num(args[0]));
          const ch = args[0] && args[0].__char ? String.fromCharCode(code) : String.fromCharCode(code);
          const lineStr = obj.buffer[obj.row] || '';
          obj.buffer[obj.row] = (lineStr.slice(0, obj.col) + ch + lineStr.slice(obj.col + 1)).slice(
            0,
            obj.cols
          );
          obj.col++;
          if (obj.col >= obj.cols) {
            if (obj.autoscroll) {
              const line = obj.buffer[obj.row] || '';
              obj.buffer[obj.row] = (line.slice(1) + ' ').slice(0, obj.cols);
              obj.col = obj.cols - 1;
            } else {
              obj.col = 0;
              obj.row = (obj.row + 1) % obj.rows;
            }
          }
          sim.lcdPrint(obj.partId, obj.buffer, obj.row, obj.col);
          return 0;
        }
        case 'cursor':
        case 'noCursor':
        case 'blink':
        case 'noBlink':
        case 'backlight':
        case 'noBacklight':
        case 'leftToRight':
        case 'rightToLeft':
        case 'createChar':
          return 0;
        case 'display':
          ensure();
          sim.lcdSetDisplay(obj.partId, true);
          return 0;
        case 'noDisplay':
          ensure();
          sim.lcdSetDisplay(obj.partId, false);
          return 0;
        case 'scrollDisplayLeft':
          ensure();
          sim.lcdShift(obj.partId, 1);
          return 0;
        case 'scrollDisplayRight':
          ensure();
          sim.lcdShift(obj.partId, -1);
          return 0;
        case 'autoscroll':
          obj.autoscroll = true;
          return 0;
        case 'noAutoscroll':
          obj.autoscroll = false;
          return 0;
        default:
          throw this.err('LiquidCrystal has no method ' + method + '()', line);
      }
    }

    stringCall(obj, method, args, line) {
      const value = obj.__obj === 'String' ? obj.value : String(obj);
      switch (method) {
        case 'length':
        case 'lengthOf':
          return value.length;
        case 'charAt':
          return new Char(value.charCodeAt(Math.trunc(num(args[0]))) || 0);
        case 'substring': {
          let a = Math.trunc(num(args[0]));
          let b = args.length > 1 ? Math.trunc(num(args[1])) : value.length;
          if (a > b) {
            const t = a;
            a = b;
            b = t;
          }
          return new StringObj(value.substring(a, b));
        }
        case 'toInt':
          return parseInt(value, 10) || 0;
        case 'toFloat':
          return parseFloat(value) || 0;
        case 'toUpperCase':
          if (obj.__obj === 'String') {
            obj.value = value.toUpperCase();
            return obj;
          }
          return new StringObj(value.toUpperCase());
        case 'toLowerCase':
          if (obj.__obj === 'String') {
            obj.value = value.toLowerCase();
            return obj;
          }
          return new StringObj(value.toLowerCase());
        case 'trim':
          if (obj.__obj === 'String') {
            obj.value = value.trim();
            return obj;
          }
          return new StringObj(value.trim());
        case 'indexOf':
          return value.indexOf(this.toStr(args[0]), args.length > 1 ? Math.trunc(num(args[1])) : 0);
        case 'lastIndexOf':
          return value.lastIndexOf(
            this.toStr(args[0]),
            args.length > 1 ? Math.trunc(num(args[1])) : value.length
          );
        case 'setCharAt': {
          const at = Math.trunc(num(args[0]));
          if (at >= 0 && at < value.length)
            obj.value = value.substring(0, at) + this.toStr(args[1]) + value.substring(at + 1);
          return 0;
        }
        case 'compareTo': {
          const other = this.toStr(args[0]);
          return value < other ? -1 : value > other ? 1 : 0;
        }
        case 'startsWith':
          return value.startsWith(this.toStr(args[0])) ? 1 : 0;
        case 'endsWith':
          return value.endsWith(this.toStr(args[0])) ? 1 : 0;
        case 'equals':
          return value === this.toStr(args[0]) ? 1 : 0;
        case 'equalsIgnoreCase':
          return value.toLowerCase() === this.toStr(args[0]).toLowerCase() ? 1 : 0;
        case 'concat': {
          const next = new StringObj(value + this.toStr(args[0]));
          if (obj.__obj === 'String') {
            obj.value = next.value;
            return obj;
          }
          return next;
        }
        case 'replace': {
          const repl = value.split(this.toStr(args[0])).join(this.toStr(args[1]));
          if (obj.__obj === 'String') {
            obj.value = repl;
            return obj;
          }
          return new StringObj(repl);
        }
        case 'remove': {
          const at = Math.trunc(num(args[0]));
          const cut = Math.trunc(num(args[1]));
          const rem = value.substring(0, at) + value.substring(at + cut);
          if (obj.__obj === 'String') {
            obj.value = rem;
            return obj;
          }
          return new StringObj(rem);
        }
        case 'c_str':
          return new StringObj(value);
        case 'reserve':
          return 0;
        case 'toCharArray': {
          const dest = args[0];
          const maxLen = args.length > 1 ? Math.trunc(num(args[1])) : value.length + 1;
          if (dest && dest.__array) {
            for (let i = 0; i < dest.elems.length && i < maxLen; i++) {
              dest.elems[i] = new Char(i < value.length ? value.charCodeAt(i) : 0);
            }
          }
          return 0;
        }
        default:
          throw this.err('String has no method ' + method + '()', line);
      }
    }
  }

  AC.Runtime = Runtime;
  AC.Env = Env;
  AC.Char = Char;
  AC.FloatVal = FloatVal;
  AC.StringObj = StringObj;
})(typeof window !== 'undefined' ? window : globalThis);
