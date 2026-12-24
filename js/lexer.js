/* CircuitLab — C++ (Arduino sketch) lexer with a tiny preprocessor */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const TYPES = new Set([
    'void', 'int', 'float', 'double', 'char', 'bool', 'boolean', 'byte', 'word',
    'long', 'short', 'unsigned', 'signed', 'const', 'static', 'volatile', 'String',
    'size_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t',
    'int32_t', 'int64_t', 'auto', 'register',
  ]);
  AC.CPP_TYPES = TYPES;

  const KEYWORDS = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break',
    'continue', 'return', 'struct', 'class', 'typedef', 'enum', 'sizeof', 'new',
    'delete', 'private', 'public', 'protected', 'using', 'namespace', 'template',
    'operator', 'this', 'inline',
  ]);
  AC.CPP_KEYWORDS = KEYWORDS;

  const OPS = [
    '>>=', '<<=', '...', '->', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=',
    '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '::',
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

  function preprocess(src) {
    const macros = new Map();
    const rawLines = src.replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      while (/\\\s*$/.test(line) && i + 1 < rawLines.length) {
        line = line.replace(/\\\s*$/, ' ') + ' ' + rawLines[++i];
      }
      lines.push(line);
    }
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = /^\s*#\s*define\s+([A-Za-z_]\w*)(.*)$/.exec(line);
      if (m) {
        const name = m[1];
        let rest = m[2];
        if (/^\s*\(/.test(rest)) {
          /* function-like macro: ignored on purpose */
        } else {
          macros.set(name, rest.trim());
        }
        out.push('');
        continue;
      }
      if (/^\s*#/.test(line)) {
        out.push(''); // #include, #ifdef, #pragma ... ignored
        continue;
      }
      out.push(line);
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
        push('num', isFloat ? parseFloat(text) : parseInt(text, 10), line);
        if (isFloat) tokens[tokens.length - 1].isFloat = true;
        while (i < n && /[uUlLfF]/.test(code[i])) i++;
        continue;
      }

      /* identifiers */
      if (isIdStart(c)) {
        const start = i;
        while (i < n && isId(code[i])) i++;
        const word = code.slice(start, i);
        if (macros && macros.has(word) && !expanding.has(word)) {
          expanding.add(word);
          const sub = lexBody(macros.get(word), macros, expanding, line);
          expanding.delete(word);
          for (const t of sub) {
            if (t.type === 'eof') continue;
            tokens.push({ type: t.type, value: t.value, line: line });
          }
        } else {
          push('id', word, line);
        }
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
