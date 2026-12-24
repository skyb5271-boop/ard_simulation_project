/* CircuitLab — C++ (Arduino sketch) lexer with a tiny preprocessor */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const TYPES = new Set([
    'void',
    'int',
    'float',
    'double',
    'char',
    'bool',
    'boolean',
    'byte',
    'word',
    'long',
    'short',
    'unsigned',
    'signed',
    'const',
    'static',
    'volatile',
    'String',
    'size_t',
    'uint8_t',
    'uint16_t',
    'uint32_t',
    'uint64_t',
    'int8_t',
    'int16_t',
    'int32_t',
    'int64_t',
    'auto',
    'register',
    'PROGMEM',
  ]);
  AC.CPP_TYPES = TYPES;

  const KEYWORDS = new Set([
    'if',
    'else',
    'for',
    'while',
    'do',
    'switch',
    'case',
    'default',
    'break',
    'continue',
    'return',
    'struct',
    'class',
    'typedef',
    'enum',
    'sizeof',
    'new',
    'delete',
    'private',
    'public',
    'protected',
    'using',
    'namespace',
    'template',
    'operator',
    'this',
    'inline',
  ]);
  AC.CPP_KEYWORDS = KEYWORDS;

  const OPS = [
    '>>=',
    '<<=',
    '...',
    '->',
    '++',
    '--',
    '+=',
    '-=',
    '*=',
    '/=',
    '%=',
    '&=',
    '|=',
    '^=',
    '==',
    '!=',
    '<=',
    '>=',
    '&&',
    '||',
    '<<',
    '>>',
    '::',
  ];

  function isIdStart(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
  }
  function isId(c) {
    return isIdStart(c) || (c >= '0' && c <= '9');
  }
  function isDigit(c) {
    return c >= '0' && c <= '9';
  }

  /* Preprocessor: #define (object-like), #undef, #ifdef/#ifndef/#if/#elif/
     #else/#endif with defined(). Directives inside comments or strings are
     ignored, and an unterminated conditional is reported. */
  function stripCommentsLine(line, st) {
    let out = '';
    let i = 0;
    let inStr = null;
    while (i < line.length) {
      const c = line[i];
      const n = line[i + 1];
      if (st.block) {
        if (c === '*' && n === '/') {
          st.block = false;
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (inStr) {
        out += c;
        if (c.charCodeAt(0) === 92) {
          if (i + 1 < line.length) out += line[i + 1];
          i += 2;
          continue;
        }
        if (c === inStr) inStr = null;
        i++;
        continue;
      }
      if (c === '"' || c === "'") {
        inStr = c;
        out += c;
        i++;
        continue;
      }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') {
        st.block = true;
        i += 2;
        continue;
      }
      out += c;
      i++;
    }
    return out;
  }

  function evalIfExpr(expr, macros) {
    let s = String(expr || '');
    s = s.replace(/defined\s*\(\s*([A-Za-z_]\w*)\s*\)/g, (m, name) => (macros.has(name) ? '1' : '0'));
    s = s.replace(/defined\s+([A-Za-z_]\w*)/g, (m, name) => (macros.has(name) ? '1' : '0'));
    /* Expand object-like macros recursively (numbers and simple expressions). */
    for (let pass = 0; pass < 20; pass++) {
      const before = s;
      s = s.replace(/\b[A-Za-z_]\w*\b/g, (name) => {
        if (macros.has(name) && macros.get(name).params == null) return '(' + macros.get(name).body + ')';
        return name;
      });
      if (s === before) break;
    }
    /* Any remaining identifier is an undefined macro -> 0 (C rule). */
    s = s.replace(/\b[A-Za-z_]\w*\b/g, (name) => (name === 'true' ? '1' : name === 'false' ? '0' : '0'));
    let i = 0;
    function skipWs() {
      while (i < s.length && /\s/.test(s[i])) i++;
    }
    function primary() {
      skipWs();
      if (s[i] === '(') {
        i++;
        const v = ternary();
        skipWs();
        if (s[i] === ')') i++;
        return v;
      }
      if (s[i] === '!') {
        i++;
        return primary() ? 0 : 1;
      }
      if (s[i] === '-') {
        i++;
        return -primary();
      }
      if (s[i] === '+') {
        i++;
        return primary();
      }
      const m = /^(0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?)/.exec(s.slice(i));
      if (!m) return 0;
      i += m[0].length;
      return Number(m[0]);
    }
    function mul() {
      let v = primary();
      for (;;) {
        skipWs();
        const c = s[i];
        if (c === '*' || c === '/' || c === '%') {
          i++;
          const r = primary();
          v = c === '*' ? v * r : c === '/' ? (r ? Math.trunc(v / r) : 0) : r ? v % r : 0;
        } else return v;
      }
    }
    function add() {
      let v = mul();
      for (;;) {
        skipWs();
        const c = s[i];
        if (c === '+' || c === '-') {
          i++;
          const r = mul();
          v = c === '+' ? v + r : v - r;
        } else return v;
      }
    }
    function rel() {
      let v = add();
      for (;;) {
        skipWs();
        const op = s.slice(i, i + 2);
        if (op === '==' || op === '!=' || op === '<=' || op === '>=') {
          i += 2;
          const r = add();
          v =
            op === '=='
              ? v === r
                ? 1
                : 0
              : op === '!='
                ? v !== r
                  ? 1
                  : 0
                : op === '<='
                  ? v <= r
                    ? 1
                    : 0
                  : v >= r
                    ? 1
                    : 0;
        } else if (s[i] === '<' || s[i] === '>') {
          const c = s[i++];
          const r = add();
          v = c === '<' ? (v < r ? 1 : 0) : v > r ? 1 : 0;
        } else return v;
      }
    }
    function eq() {
      let v = rel();
      for (;;) {
        skipWs();
        if (s[i] === '&' && s[i + 1] === '&') {
          i += 2;
          const r = rel();
          v = v && r ? 1 : 0;
        } else return v;
      }
    }
    function lor() {
      let v = eq() ? 1 : 0;
      for (;;) {
        skipWs();
        if (s[i] === '|' && s[i + 1] === '|') {
          i += 2;
          const r = eq();
          v = v || r ? 1 : 0;
        } else return v;
      }
    }
    function ternary() {
      const c = lor();
      skipWs();
      if (s[i] === '?') {
        i++;
        const a = ternary();
        skipWs();
        if (s[i] === ':') i++;
        const b = ternary();
        return c ? a : b;
      }
      return c;
    }
    try {
      return ternary() ? 1 : 0;
    } catch (e) {
      return 0;
    }
  }

  function preprocess(src) {
    const macros = new Map();
    const rawLines = src.replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      while (/\\s*$/.test(line) && i + 1 < rawLines.length) {
        line = line.replace(/\\s*$/, ' ') + ' ' + rawLines[++i];
      }
      lines.push(line);
    }
    const out = [];
    const cond = [];
    const active = () => cond.every((c) => c.active);
    const st = { block: false };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const visible = stripCommentsLine(line, st);
      const dm = /^\s*#\s*([A-Za-z_]\w*)(.*)$/.exec(visible);
      if (dm) {
        const dir = dm[1];
        const rest = dm[2].trim();
        if (dir === 'if' || dir === 'ifdef' || dir === 'ifndef') {
          let ok = false;
          if (dir === 'ifdef') ok = macros.has(rest.split(/\s+/)[0]);
          else if (dir === 'ifndef') ok = !macros.has(rest.split(/\s+/)[0]);
          else ok = !!evalIfExpr(rest, macros);
          const parent = active();
          cond.push({ parent, active: parent && ok, taken: !!ok, elseSeen: false, line: i + 1 });
          out.push('');
          continue;
        }
        if (dir === 'elif') {
          if (!cond.length) throw new AC.ParseError('#elif without #if', i + 1);
          const c = cond[cond.length - 1];
          if (c.elseSeen) throw new AC.ParseError('#elif after #else', i + 1);
          const ok = !c.taken && !!evalIfExpr(rest, macros);
          c.active = c.parent && ok;
          if (ok) c.taken = true;
          out.push('');
          continue;
        }
        if (dir === 'else') {
          if (!cond.length) throw new AC.ParseError('#else without #if', i + 1);
          const c = cond[cond.length - 1];
          if (c.elseSeen) throw new AC.ParseError('duplicate #else', i + 1);
          c.elseSeen = true;
          c.active = c.parent && !c.taken;
          c.taken = true;
          out.push('');
          continue;
        }
        if (dir === 'endif') {
          if (!cond.length) throw new AC.ParseError('#endif without #if', i + 1);
          cond.pop();
          out.push('');
          continue;
        }
        if (!active()) {
          out.push('');
          continue;
        }
        if (dir === 'define') {
          const m = /^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
          if (m) {
            const params = m[2]
              ? m[3]
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              : null;
            macros.set(m[1], { params, body: m[4].replace(/\/\/.*$/, '').trim() });
          }
          out.push('');
          continue;
        }
        if (dir === 'undef') {
          macros.delete(rest.split(/\s+/)[0]);
          out.push('');
          continue;
        }
        out.push(''); // #include, #pragma ...
        continue;
      }
      out.push(active() ? line : '');
    }
    if (cond.length) {
      const c = cond[cond.length - 1];
      throw new AC.ParseError('missing #endif', c.line);
    }
    return { code: out.join('\n'), macros };
  }

  AC.tokenize = function tokenize(src) {
    const pp = preprocess(src);
    return lexBody(pp.code, pp.macros);
  };

  function lexBody(code, macros, expanding) {
    expanding = expanding || new Set();
    const tokens = [];
    let i = 0,
      line = 1,
      n = code.length;

    function push(type, value, ln) {
      tokens.push({ type, value, line: ln == null ? line : ln });
    }

    while (i < n) {
      const c = code[i];

      if (c === '\n') {
        line++;
        i++;
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\u00a0') {
        i++;
        continue;
      }
      if (c === '/' && code[i + 1] === '/') {
        while (i < n && code[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && code[i + 1] === '*') {
        i += 2;
        while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
          if (code[i] === '\n') line++;
          i++;
        }
        i += 2;
        continue;
      }

      /* numbers */
      if (isDigit(c) || (c === '.' && isDigit(code[i + 1]))) {
        const start = i;
        let isFloat = false;
        if (c === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
          i += 2;
          while (i < n && /[0-9a-fA-F]/.test(code[i])) i++;
          push('num', parseInt(code.slice(start, i), 16), line);
          while (i < n && /[uUlL]/.test(code[i])) i++;
          continue;
        }
        if (c === '0' && (code[i + 1] === 'b' || code[i + 1] === 'B')) {
          i += 2;
          while (i < n && /[01]/.test(code[i])) i++;
          push('num', parseInt(code.slice(start + 2, i), 2), line);
          while (i < n && /[uUlL]/.test(code[i])) i++;
          continue;
        }
        while (i < n && isDigit(code[i])) i++;
        if (code[i] === '.') {
          isFloat = true;
          i++;
          while (i < n && isDigit(code[i])) i++;
        }
        if (code[i] === 'e' || code[i] === 'E') {
          isFloat = true;
          i++;
          if (code[i] === '+' || code[i] === '-') i++;
          while (i < n && isDigit(code[i])) i++;
        }
        const text = code.slice(start, i);
        /* Octal literals: 010 is 8, like the C++ compiler on the Uno. */
        let intVal = parseInt(text, 10);
        if (!isFloat && /^0[0-7]+$/.test(text)) intVal = parseInt(text, 8);
        let suffix = '';
        while (i < n && /[uUlLfF]/.test(code[i])) suffix += code[i++];
        push('num', isFloat ? parseFloat(text) : intVal, line);
        const nt = tokens[tokens.length - 1];
        nt.isFloat = isFloat || /[fF]/.test(suffix);
        nt.isUnsigned = /[uU]/.test(suffix);
        nt.isLong = /[lL]/.test(suffix);
        continue;
      }

      /* identifiers */
      if (isIdStart(c)) {
        const start = i;
        while (i < n && isId(code[i])) i++;
        const word = code.slice(start, i);
        if (macros && macros.has(word) && !expanding.has(word)) {
          const mac = macros.get(word);
          if (mac.params == null) {
            expanding.add(word);
            const sub = lexBody(mac.body, macros, expanding, line);
            expanding.delete(word);
            for (const t of sub) {
              if (t.type === 'eof') continue;
              tokens.push({ type: t.type, value: t.value, line: line });
            }
            continue;
          }
          let j = i;
          while (j < n && /\s/.test(code[j])) j++;
          if (code[j] === '(') {
            j++;
            let depth = 1;
            let cur = '';
            const args = [];
            while (j < n && depth > 0) {
              const ch = code[j];
              if (ch === '"' || ch === "'") {
                const q = ch;
                cur += ch;
                j++;
                while (j < n && code[j] !== q) {
                  cur += code[j++];
                }
                if (j < n) cur += code[j++];
                continue;
              }
              if (ch === '(') depth++;
              if (ch === ')') {
                depth--;
                if (depth === 0) {
                  j++;
                  break;
                }
              }
              if (ch === ',' && depth === 1) {
                args.push(cur);
                cur = '';
                j++;
                continue;
              }
              cur += ch;
              j++;
            }
            args.push(cur);
            i = j;
            let body = mac.body;
            mac.params.forEach((pn, idx) => {
              const re = new RegExp(String.fromCharCode(92) + 'b' + pn + String.fromCharCode(92) + 'b', 'g');
              body = body.replace(re, (args[idx] || '').trim());
            });
            expanding.add(word);
            const sub = lexBody(body, macros, expanding, line);
            expanding.delete(word);
            for (const t of sub) {
              if (t.type === 'eof') continue;
              tokens.push({ type: t.type, value: t.value, line: line });
            }
            continue;
          }
        }
        push('id', word, line);
        continue;
      }

      /* strings */
      if (c === '"') {
        i++;
        let s = '';
        while (i < n && code[i] !== '"') {
          if (code[i] === '\\') {
            const esc = code[i + 1];
            i += 2;
            if (esc === 'n') s += '\n';
            else if (esc === 't') s += '\t';
            else if (esc === 'r') s += '\r';
            else if (esc === '0') s += '\0';
            else if (esc === '\\') s += '\\';
            else if (esc === '"') s += '"';
            else if (esc === "'") s += "'";
            else if (esc === 'x') {
              let h = '';
              while (i < n && /[0-9a-fA-F]/.test(code[i])) h += code[i++];
              s += String.fromCharCode(parseInt(h || '0', 16));
            } else s += esc;
            continue;
          }
          if (code[i] === '\n') line++;
          s += code[i++];
        }
        i++;
        push('str', s, line);
        continue;
      }

      /* chars */
      if (c === "'") {
        i++;
        let v = 0;
        if (code[i] === '\\') {
          const esc = code[i + 1];
          i += 2;
          if (esc === 'n') v = 10;
          else if (esc === 't') v = 9;
          else if (esc === 'r') v = 13;
          else if (esc === '0') v = 0;
          else if (esc === '\\') v = 92;
          else if (esc === "'") v = 39;
          else v = esc.charCodeAt(0);
        } else {
          v = code.charCodeAt(i);
          i++;
        }
        while (i < n && code[i] !== "'") i++;
        i++;
        push('char', v, line);
        continue;
      }

      /* operators */
      let matched = null;
      for (const op of OPS) {
        if (code.startsWith(op, i)) {
          matched = op;
          break;
        }
      }
      if (matched) {
        i += matched.length;
        push('op', matched, line);
        continue;
      }
      if ('+-*/%=<>!&|^~?:;,.()[]{}#'.indexOf(c) >= 0) {
        i++;
        push('op', c, line);
        continue;
      }

      i++;
      push('op', c, line);
    }
    push('eof', '', line);
    return tokens;
  }

  AC.ParseError = class ParseError extends Error {
    constructor(message, line) {
      super(message);
      this.name = 'ParseError';
      this.line = line || 0;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
