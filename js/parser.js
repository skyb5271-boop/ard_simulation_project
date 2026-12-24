/* CircuitLab — parser for the Arduino C++ subset */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const TYPES = AC.CPP_TYPES;

  const DEVICE_TYPES = new Set(['Servo', 'LiquidCrystal', 'Stepper', 'DHT', 'SoftwareSerial']);

  class Parser {
    constructor(tokens) {
      this.t = tokens;
      this.i = 0;
    }
    peek(k) {
      return this.t[Math.min(this.i + (k || 0), this.t.length - 1)];
    }
    next() {
      return this.t[this.i++];
    }
    isOp(v, k) {
      const t = this.peek(k);
      return t.type === 'op' && t.value === v;
    }
    isId(v, k) {
      const t = this.peek(k);
      return t.type === 'id' && (v == null || t.value === v);
    }
    eatOp(v) {
      if (this.isOp(v)) return this.next();
      return null;
    }
    expectOp(v) {
      if (!this.isOp(v)) this.fail("expected '" + v + "'");
      return this.next();
    }
    expectId() {
      if (!this.isId()) this.fail('expected a name');
      return this.next();
    }
    fail(msg) {
      const t = this.peek();
      throw new AC.ParseError(msg + (t && t.value ? " near '" + t.value + "'" : ''), t ? t.line : 0);
    }

    /* ---------- top level ---------- */
    parseProgram() {
      const items = [];
      while (this.peek().type !== 'eof') {
        if (this.isOp(';')) {
          this.next();
          continue;
        }
        if (this.isOp('#')) {
          while (this.peek().type !== 'eof' && !this.isOp(';')) this.next();
          this.eatOp(';');
          continue;
        }
        if (this.isId('enum')) {
          items.push(this.parseEnum());
          continue;
        }
        if (this.isId('struct') || this.isId('class')) {
          items.push(this.parseStructDef());
          continue;
        }
        if (this.isId('typedef') || this.isId('using') || this.isId('namespace')) {
          this.fail('typedef/using/namespace are not supported by this simulator');
        }
        items.push(this.parseTopItem());
      }
      return { type: 'Program', items };
    }

    parseStructDef() {
      const t = this.next();
      let name = null;
      if (this.isId()) name = this.next().value;
      this.expectOp('{');
      const fields = [];
      while (!this.isOp('}')) {
        if (this.isId('public') || this.isId('private') || this.isId('protected')) {
          this.next();
          if (this.isOp(':')) this.next();
          continue;
        }
        const ftype = this.parseTypeWords();
        while (this.isOp('*')) this.next();
        while (this.isId()) {
          const fname = this.next();
          let dims = 0;
          while (this.isOp('[')) {
            this.next();
            if (!this.isOp(']')) this.parseExpression();
            this.expectOp(']');
            dims++;
          }
          fields.push({ name: fname.value, type: ftype, dims, line: fname.line });
          if (this.eatOp(',')) continue;
          break;
        }
        this.expectOp(';');
      }
      this.expectOp('}');
      let decls = null;
      if (!this.isOp(';')) {
        const vname = this.expectId();
        decls = {
          type: name || 'struct',
          items: [{ name: vname.value, dims: [], init: null, ctorArgs: null, line: vname.line }],
          pointer: false,
          static: false,
          line: t.line,
        };
      }
      this.expectOp(';');
      const node = { type: 'StructDef', name: name || 'anon', fields, line: t.line };
      if (decls) node.decl = decls;
      return node;
    }

    parseEnum() {
      const t = this.next();
      if (this.isId()) this.next();
      this.expectOp('{');
      const items = [];
      let nextVal = 0;
      while (!this.isOp('}')) {
        const id = this.expectId();
        let value = null;
        if (this.isOp('=')) {
          this.next();
          value = this.parseAssignment();
        }
        items.push({ name: id.value, value, nextVal, line: id.line });
        nextVal++;
        if (!this.eatOp(',')) break;
      }
      this.expectOp('}');
      if (this.isOp(';')) this.next();
      return { type: 'Enum', items, line: t.line };
    }

    parseTopItem() {
      const type = this.parseTypeWords();
      if (this.isOp(';')) {
        /* forward declaration of a type: ignore */
        this.next();
        return { type: 'Empty', line: this.peek().line };
      }
      let pointer = false;
      let ref = false;
      while (this.isOp('*') || this.isOp('&')) {
        if (this.isOp('&')) ref = true;
        else pointer = true;
        this.next();
      }
      const nameTok = this.expectId();
      if (this.isOp('(')) {
        const firstWord = type.split(/\s+/)[0];
        if (DEVICE_TYPES.has(firstWord)) {
          /* Servo myservo(9);  /  LiquidCrystal lcd(12, 11, ...); */
          return this.finishVarDecl(type, nameTok, true);
        }
        /* function or prototype */
        const params = this.parseParams();
        if (this.isOp(';')) {
          this.next();
          return { type: 'FuncProto', name: nameTok.value, line: nameTok.line };
        }
        if (!this.isOp('{')) this.fail("expected '{' to start function body");
        const body = this.parseBlock();
        return {
          type: 'Func',
          name: nameTok.value,
          returnType: type,
          params,
          body,
          line: nameTok.line,
        };
      }
      return this.finishVarDecl(type, nameTok, true, pointer, ref);
    }

    parseTypeWords() {
      let words = [];
      if (this.isId('struct') || this.isId('class') || this.isId('enum')) {
        const kw = this.next().value;
        if (this.isId()) return kw + ' ' + this.next().value;
        return kw;
      }
      while (this.peek().type === 'id') {
        const w = this.peek().value;
        if (TYPES.has(w)) {
          words.push(w);
          this.next();
          continue;
        }
        break;
      }
      if (!words.length) {
        const t = this.peek();
        if (t.type === 'id') {
          words.push(t.value);
          this.next();
        } else this.fail('expected a type');
      }
      return words.join(' ');
    }

    isDeclStart() {
      const t = this.peek();
      if (t.type !== 'id') return false;
      if (TYPES.has(t.value)) return true;
      const n = this.peek(1);
      return n.type === 'id';
    }

    parseParams() {
      this.expectOp('(');
      const params = [];
      if (this.eatOp(')')) return params;
      if (this.isId('void') && this.isOp(')', 1)) {
        this.next();
        this.next();
        return params;
      }
      while (true) {
        const type = this.parseTypeWords();
        let name = 'arg' + params.length;
        const star = this.isOp('*');
        if (star) this.next();
        let ref = false;
        if (this.isOp('&')) {
          this.next();
          ref = true;
        }
        if (this.isId()) name = this.next().value;
        let isArray = false;
        if (this.isOp('[')) {
          this.next();
          if (!this.isOp(']')) this.parseExpression();
          this.expectOp(']');
          isArray = true;
        }
        let def = null;
        if (this.isOp('=')) {
          this.next();
          def = this.parseAssignment();
        }
        params.push({ type, name, isArray, pointer: !!star, ref: !!ref, default: def });
        if (this.eatOp(',')) continue;
        break;
      }
      this.expectOp(')');
      return params;
    }

    finishVarDecl(type, nameTok, topLevel, pointer, ref) {
      const items = [];
      let tok = nameTok;
      while (true) {
        const item = { name: tok.value, dims: [], init: null, ctorArgs: null, line: tok.line };
        while (this.isOp('[')) {
          this.next();
          if (this.isOp(']')) {
            item.dims.push(null);
            this.next();
          } else {
            const e = this.parseExpression();
            item.dims.push(e);
            this.expectOp(']');
          }
        }
        if (this.isOp('=')) {
          this.next();
          if (this.isOp('{')) {
            item.init = this.parseInitList();
          } else {
            item.init = this.parseAssignment();
          }
        } else if (this.isOp('(')) {
          this.next();
          const args = [];
          if (!this.isOp(')')) {
            while (true) {
              args.push(this.parseAssignment());
              if (!this.eatOp(',')) break;
            }
          }
          this.expectOp(')');
          item.ctorArgs = args;
        }
        items.push(item);
        if (this.isOp(',')) {
          this.next();
          tok = this.expectId();
          continue;
        }
        break;
      }
      if (this.isId('PROGMEM')) this.next();
      this.expectOp(';');
      return {
        type: 'Decl',
        declType: type,
        items,
        pointer: !!pointer,
        ref: !!ref,
        static: type.indexOf('static') >= 0,
        line: nameTok.line,
      };
    }

    parseInitList() {
      this.expectOp('{');
      const elements = [];
      if (!this.isOp('}')) {
        while (true) {
          if (this.isOp('{')) elements.push(this.parseInitList());
          else elements.push(this.parseAssignment());
          if (!this.eatOp(',')) break;
          if (this.isOp('}')) break;
        }
      }
      this.expectOp('}');
      return { type: 'InitList', elements };
    }

    /* ---------- statements ---------- */
    parseBlock() {
      const line = this.peek().line;
      this.expectOp('{');
      const body = [];
      while (!this.isOp('}')) {
        if (this.peek().type === 'eof') this.fail("missing '}'");
        body.push(this.parseStatement());
      }
      this.next();
      return { type: 'Block', body, line };
    }

    parseStatement() {
      const t = this.peek();
      if (t.type === 'op' && t.value === '{') return this.parseBlock();
      if (t.type === 'op' && t.value === ';') {
        this.next();
        return { type: 'Empty', line: t.line };
      }
      if (t.type === 'op' && t.value === '#') {
        while (this.peek().type !== 'eof' && !this.isOp(';')) this.next();
        this.eatOp(';');
        return { type: 'Empty', line: t.line };
      }
      if (t.type === 'id') {
        switch (t.value) {
          case 'if': {
            this.next();
            this.expectOp('(');
            const test = this.parseExpression();
            this.expectOp(')');
            const consequent = this.parseStatement();
            let alternate = null;
            if (this.isId('else')) {
              this.next();
              alternate = this.parseStatement();
            }
            return { type: 'If', test, consequent, alternate, line: t.line };
          }
          case 'while': {
            this.next();
            this.expectOp('(');
            const test = this.parseExpression();
            this.expectOp(')');
            const body = this.parseStatement();
            return { type: 'While', test, body, line: t.line };
          }
          case 'do': {
            this.next();
            const body = this.parseStatement();
            if (!this.isId('while')) this.fail("expected 'while'");
            this.next();
            this.expectOp('(');
            const test = this.parseExpression();
            this.expectOp(')');
            this.expectOp(';');
            return { type: 'DoWhile', test, body, line: t.line };
          }
          case 'for': {
            this.next();
            this.expectOp('(');
            let init = null;
            if (!this.isOp(';')) {
              if (this.isDeclStart()) {
                const type = this.parseTypeWords();
                let pointer = false;
                while (this.isOp('*')) {
                  this.next();
                  pointer = true;
                }
                if (this.peek().type === 'id' && this.isOp(':', 1)) {
                  const vr = this.next();
                  this.next();
                  const iterable = this.parseExpression();
                  this.expectOp(')');
                  const body = this.parseStatement();
                  return { type: 'ForRange', declType: type, name: vr.value, iterable, body, line: vr.line };
                }
                init = this.finishVarDeclInFor(type, pointer);
              } else {
                init = { type: 'ExprStmt', expr: this.parseExpression(), line: t.line };
                this.expectOp(';');
              }
            } else this.next();
            let test = null;
            if (!this.isOp(';')) test = this.parseExpression();
            this.expectOp(';');
            let update = null;
            if (!this.isOp(')')) update = this.parseExpression();
            this.expectOp(')');
            const body = this.parseStatement();
            return { type: 'For', init, test, update, body, line: t.line };
          }
          case 'switch': {
            this.next();
            this.expectOp('(');
            const disc = this.parseExpression();
            this.expectOp(')');
            this.expectOp('{');
            const cases = [];
            let current = null;
            while (!this.isOp('}')) {
              const ct = this.peek();
              if (ct.type === 'id' && ct.value === 'case') {
                this.next();
                const test = this.parseExpression();
                this.expectOp(':');
                current = { test, body: [], line: ct.line };
                cases.push(current);
              } else if (ct.type === 'id' && ct.value === 'default') {
                this.next();
                this.expectOp(':');
                current = { test: null, body: [], line: ct.line };
                cases.push(current);
              } else {
                if (!current) this.fail('statement before case label');
                current.body.push(this.parseStatement());
              }
            }
            this.next();
            return { type: 'Switch', disc, cases, line: t.line };
          }
          case 'return': {
            this.next();
            let argument = null;
            if (!this.isOp(';')) argument = this.parseExpression();
            this.expectOp(';');
            return { type: 'Return', argument, line: t.line };
          }
          case 'break':
            this.next();
            this.expectOp(';');
            return { type: 'Break', line: t.line };
          case 'continue':
            this.next();
            this.expectOp(';');
            return { type: 'Continue', line: t.line };
          case 'else':
            this.fail("unexpected 'else'");
        }
        if (this.isDeclStart()) {
          const type = this.parseTypeWords();
          let pointer = false;
          let ref = false;
          while (this.isOp('*') || this.isOp('&')) {
            if (this.isOp('&')) ref = true;
            else pointer = true;
            this.next();
          }
          const name = this.expectId();
          return this.finishVarDecl(type, name, false, pointer, ref);
        }
      }
      const expr = this.parseExpression();
      this.expectOp(';');
      return { type: 'ExprStmt', expr, line: t.line };
    }

    finishVarDeclInFor(type, pointer, ref) {
      const name = this.expectId();
      const item = { name: name.value, dims: [], init: null, ctorArgs: null, line: name.line };
      while (this.isOp('[')) {
        this.next();
        if (this.isOp(']')) {
          item.dims.push(null);
          this.next();
        } else {
          item.dims.push(this.parseExpression());
          this.expectOp(']');
        }
      }
      if (this.isOp('=')) {
        this.next();
        item.init = this.parseAssignment();
      }
      this.expectOp(';');
      return {
        type: 'Decl',
        declType: type,
        items: [item],
        pointer: !!pointer,
        ref: !!ref,
        static: type.indexOf('static') >= 0,
        line: name.line,
      };
    }

    /* ---------- expressions ---------- */
    parseExpression() {
      let expr = this.parseAssignment();
      while (this.isOp(',')) {
        const line = this.next().line;
        const right = this.parseAssignment();
        expr = { type: 'Seq', left: expr, right, line };
      }
      return expr;
    }

    parseAssignment() {
      const left = this.parseConditional();
      const t = this.peek();
      if (
        t.type === 'op' &&
        ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].indexOf(t.value) >= 0
      ) {
        this.next();
        const value = this.parseAssignment();
        return { type: 'Assign', op: t.value, target: left, value, line: t.line };
      }
      return left;
    }

    parseConditional() {
      const test = this.parseBinary(1);
      if (this.isOp('?')) {
        const line = this.next().line;
        const consequent = this.parseAssignment();
        this.expectOp(':');
        const alternate = this.parseAssignment();
        return { type: 'Conditional', test, consequent, alternate, line };
      }
      return test;
    }

    binPrec(op) {
      switch (op) {
        case '||':
          return 1;
        case '&&':
          return 2;
        case '|':
          return 3;
        case '^':
          return 4;
        case '&':
          return 5;
        case '==':
        case '!=':
          return 6;
        case '<':
        case '>':
        case '<=':
        case '>=':
          return 7;
        case '<<':
        case '>>':
          return 8;
        case '+':
        case '-':
          return 9;
        case '*':
        case '/':
        case '%':
          return 10;
        default:
          return -1;
      }
    }

    parseBinary(minPrec) {
      let left = this.parseUnary();
      while (true) {
        const t = this.peek();
        if (t.type !== 'op') break;
        const prec = this.binPrec(t.value);
        if (prec < minPrec) break;
        this.next();
        const right = this.parseBinary(prec + 1);
        left = { type: 'Binary', op: t.value, left, right, line: t.line };
      }
      return left;
    }

    parseUnary() {
      const t = this.peek();
      if (t.type === 'op' && ['!', '~', '-', '+', '++', '--', '&', '*'].indexOf(t.value) >= 0) {
        this.next();
        const argument = this.parseUnary();
        return { type: 'Unary', op: t.value, argument, prefix: true, line: t.line };
      }
      if (t.type === 'id' && t.value === 'sizeof') {
        this.next();
        if (this.isOp('(')) {
          this.next();
          /* sizeof(type) or sizeof(expr) */
          const save = this.i;
          if (this.peek().type === 'id' && TYPES.has(this.peek().value)) {
            const words = [];
            while (this.peek().type === 'id' && TYPES.has(this.peek().value)) words.push(this.next().value);
            if (this.isOp('*')) return { type: 'Sizeof', typeName: 'char*', line: t.line };
            this.expectOp(')');
            return { type: 'Sizeof', typeName: words.join(' '), line: t.line };
          }
          this.i = save;
          const arg = this.parseExpression();
          this.expectOp(')');
          return { type: 'Sizeof', argument: arg, line: t.line };
        }
        const arg = this.parseUnary();
        return { type: 'Sizeof', argument: arg, line: t.line };
      }
      /* cast: (type) expr */
      if (t.type === 'op' && t.value === '(') {
        let k = 1;
        let words = [];
        while (this.peek(k).type === 'id' && TYPES.has(this.peek(k).value)) {
          words.push(this.peek(k).value);
          k++;
        }
        if (words.length && this.peek(k).type === 'op' && this.peek(k).value === ')') {
          const after = this.peek(k + 1);
          if (after && !(after.type === 'op' && [';', ',', ')', ']', '}', '?'].indexOf(after.value) >= 0)) {
            this.i += k + 1;
            const argument = this.parseUnary();
            return { type: 'Cast', to: words.join(' '), argument, line: t.line };
          }
        }
      }
      return this.parsePostfix();
    }

    parsePostfix() {
      let expr = this.parsePrimary();
      while (true) {
        if (this.isOp('(')) {
          const line = this.next().line;
          const args = [];
          if (!this.isOp(')')) {
            while (true) {
              args.push(this.parseAssignment());
              if (!this.eatOp(',')) break;
            }
          }
          this.expectOp(')');
          expr = { type: 'Call', callee: expr, args, line };
        } else if (this.isOp('[')) {
          const line = this.next().line;
          const index = this.parseExpression();
          this.expectOp(']');
          expr = { type: 'Index', object: expr, index, line };
        } else if (this.isOp('.') || this.isOp('->')) {
          const line = this.next().line;
          const prop = this.expectId();
          expr = { type: 'Member', object: expr, prop: prop.value, line };
        } else if (this.isOp('++') || this.isOp('--')) {
          const line = this.next().line;
          expr = { type: 'Update', op: this.t[this.i - 1].value, argument: expr, prefix: false, line };
        } else break;
      }
      return expr;
    }

    parsePrimary() {
      const t = this.peek();
      if (t.type === 'num') {
        this.next();
        return {
          type: 'Number',
          value: t.value,
          isFloat: !!t.isFloat,
          unsigned: !!t.isUnsigned,
          long: !!t.isLong,
          line: t.line,
        };
      }
      if (t.type === 'str') {
        this.next();
        return { type: 'String', value: t.value, line: t.line };
      }
      if (t.type === 'char') {
        this.next();
        return { type: 'Char', value: t.value, line: t.line };
      }
      if (t.type === 'id') {
        this.next();
        return { type: 'Ident', name: t.value, line: t.line };
      }
      if (t.type === 'op' && t.value === '(') {
        this.next();
        const expr = this.parseExpression();
        this.expectOp(')');
        return expr;
      }
      if (t.type === 'op' && t.value === '{') {
        return this.parseInitList();
      }
      this.fail('unexpected token');
    }
  }

  AC.parse = function (tokens) {
    return new Parser(tokens).parseProgram();
  };
  AC.compile = function (source) {
    const tokens = AC.tokenize(source);
    return AC.parse(tokens);
  };
  AC.Parser = Parser;
})(typeof window !== 'undefined' ? window : globalThis);
