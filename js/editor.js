/* CircuitLab — code editor: line numbers, syntax highlighting, smart keys */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const TYPES = AC.CPP_TYPES || new Set();
  const KEYWORDS = AC.CPP_KEYWORDS || new Set();

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  const TOKEN =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|^\s*#[^\n]*|\b\d[\w.]*\b|[A-Za-z_]\w*|[{}()[\];,.<>+\-*/%=!&|^~?:]+/gm;

  function highlight(source) {
    let out = '';
    let last = 0;
    let m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(source))) {
      const text = m[0];
      const start = m.index;
      if (start > last) out += escapeHtml(source.slice(last, start));
      let cls = '';
      if (text.startsWith('//') || text.startsWith('/*')) cls = 'tok-com';
      else if (text.startsWith('#')) cls = 'tok-pre';
      else if (text[0] === '"' || text[0] === "'") cls = 'tok-str';
      else if (/^\d/.test(text)) cls = 'tok-num';
      else if (/^[A-Za-z_]/.test(text)) {
        if (TYPES.has(text)) cls = 'tok-type';
        else if (KEYWORDS.has(text)) cls = 'tok-kw';
        else if (/^[A-Z][A-Z0-9_]*$/.test(text)) cls = 'tok-const';
        else {
          const after = source.slice(start + text.length);
          if (/^\s*\(/.test(after)) cls = 'tok-fn';
        }
      }
      out += cls ? '<span class="' + cls + '">' + escapeHtml(text) + '</span>' : escapeHtml(text);
      last = start + text.length;
      if (text.length === 0) TOKEN.lastIndex++;
    }
    out += escapeHtml(source.slice(last));
    return out;
  }

  class Editor {
    constructor(refs, opts) {
      this.ta = refs.textarea;
      this.hl = refs.highlight;
      this.gutter = refs.gutter;
      this.main = refs.main;
      this.opts = opts || {};
      this.value = '';
      this.onChange = opts && opts.onChange;
      this.onRun = opts && opts.onRun;
      this.tabSize = 2;
      this.errorLine = 0;
      this.errorEl = document.createElement('div');
      this.errorEl.className = 'error-line';
      this.errorEl.style.display = 'none';
      this.main.appendChild(this.errorEl);
      this.bind();
    }

    bind() {
      const ta = this.ta;
      ta.addEventListener('input', () => {
        this.value = ta.value;
        this.refresh();
        if (this.onChange) this.onChange(this.value, 'input');
      });
      ta.addEventListener('scroll', () => this.syncScroll());
      ta.addEventListener('keydown', (e) => this.onKeyDown(e));
      ta.addEventListener('blur', () => {
        if (this.onChange) this.onChange(this.value, 'blur');
      });
    }

    setValue(code, silent) {
      this.value = code == null ? '' : String(code);
      this.ta.value = this.value;
      /* Full document replace: refresh immediately rather than next frame. */
      this._lastHighlighted = null;
      this._lastLineCount = -1;
      this._doRefresh();
      if (!silent && this.onChange) this.onChange(this.value, 'set');
    }

    getValue() {
      return this.ta.value;
    }

    focus() {
      this.ta.focus();
    }

    /* Indent width used by the Tab/Enter smart keys (T5.2b). */
    setTabSize(size) {
      const n = Number(size);
      this.tabSize = isFinite(n) && n > 0 ? Math.round(n) : 2;
    }

    refresh() {
      /* Coalesce refreshes into one animation frame (T7.2) and skip the
         expensive highlight when the text is unchanged. */
      this._pendingRefresh = true;
      if (this._rafPending) return;
      const raf = global.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
      this._rafPending = true;
      raf(() => {
        this._rafPending = false;
        if (this._pendingRefresh) this._doRefresh();
      });
    }

    _doRefresh() {
      this._pendingRefresh = false;
      const src = this.ta.value;
      if (src !== this._lastHighlighted) {
        this.hl.innerHTML = highlight(src) + '\n';
        this._lastHighlighted = src;
      }
      const lines = src.split('\n').length;
      if (lines !== this._lastLineCount) {
        let gut = '';
        for (let i = 1; i <= lines; i++) gut += (i === lines ? String(i) : String(i) + '\n');
        this.gutter.textContent = gut;
        this._lastLineCount = lines;
      }
      this.placeError();
      this.syncScroll();
    }

    syncScroll() {
      const top = this.ta.scrollTop;
      const left = this.ta.scrollLeft;
      this.hl.scrollTop = top;
      this.hl.scrollLeft = left;
      this.gutter.scrollTop = top;
      this.placeError();
    }

    setErrorLine(line) {
      this.errorLine = line || 0;
      this.placeError();
    }

    placeError() {
      if (!this.errorLine) {
        this.errorEl.style.display = 'none';
        return;
      }
      const lineH = 20;
      const top = 12 + (this.errorLine - 1) * lineH - this.ta.scrollTop;
      this.errorEl.style.display = 'block';
      this.errorEl.style.transform = 'translateY(' + top + 'px)';
      this.errorEl.style.opacity = top < -lineH || top > this.main.clientHeight ? '0' : '1';
    }

    replaceRange(start, end, text, selStart, selEnd) {
      const ta = this.ta;
      const v = ta.value;
      ta.value = v.slice(0, start) + text + v.slice(end);
      const s = selStart == null ? start + text.length : selStart;
      const e = selEnd == null ? s : selEnd;
      ta.selectionStart = s;
      ta.selectionEnd = e;
      this.value = ta.value;
      this.refresh();
      if (this.onChange) this.onChange(this.value, 'input');
    }

    onKeyDown(e) {
      const ta = this.ta;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const v = ta.value;

      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (this.onRun) this.onRun();
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        const unit = ' '.repeat(this.tabSize);
        const dedentRe = new RegExp('^ {1,' + this.tabSize + '}');
        const lineStart = v.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = v.indexOf('\n', end);
        const blockEnd = lineEnd === -1 ? v.length : lineEnd;
        const multi = v.slice(start, end).indexOf('\n') >= 0;
        if (e.shiftKey) {
          if (multi) {
            const seg = v.slice(lineStart, blockEnd);
            const dedented = seg
              .split('\n')
              .map((l) => l.replace(dedentRe, ''))
              .join('\n');
            this.replaceRange(lineStart, blockEnd, dedented);
          } else {
            const line = v.slice(lineStart, blockEnd);
            const m = line.match(dedentRe);
            if (m) this.replaceRange(lineStart, lineStart + m[0].length, '');
          }
          return;
        }
        if (multi) {
          const seg = v.slice(lineStart, blockEnd);
          const indented = seg
            .split('\n')
            .map((l) => unit + l)
            .join('\n');
          this.replaceRange(lineStart, blockEnd, indented);
        } else {
          this.replaceRange(start, end, unit, start + unit.length, start + unit.length);
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const lineStart = v.lastIndexOf('\n', start - 1) + 1;
        const beforeCaret = v.slice(lineStart, start);
        const indentMatch = beforeCaret.match(/^[ \t]*/);
        let indent = indentMatch ? indentMatch[0] : '';
        const beforeTrim = beforeCaret.replace(/\s+$/, '');
        const opensBlock = /[{([<]$/.test(beforeTrim);
        const closesNext = /^\s*[}\])]/.test(v.slice(end, end + 4));
        if (opensBlock) indent += ' '.repeat(this.tabSize);
        const insert = '\n' + indent;
        if (closesNext && !opensBlock) {
          const outer = indentMatch ? indentMatch[0] : '';
          this.replaceRange(start, end, '\n' + outer + '\n' + outer, start + 1 + outer.length);
        } else {
          this.replaceRange(start, end, insert);
        }
        return;
      }

      if (e.key === 'Backspace') {
        const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
        if (start === end && start > 0) {
          const prev = v[start - 1];
          const next = v[start];
          if (pairs[prev] && pairs[prev] === next) {
            e.preventDefault();
            this.replaceRange(start - 1, start + 1, '');
          }
        }
        return;
      }

      if (e.key === '/' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        const lineStart = v.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = v.indexOf('\n', end);
        const blockEnd = lineEnd === -1 ? v.length : lineEnd;
        const seg = v.slice(lineStart, blockEnd);
        const lines = seg.split('\n');
        const allCommented = lines.every((l) => !l.trim() || /^\s*\/\//.test(l));
        const changed = lines
          .map((l) => {
            if (!l.trim()) return l;
            return allCommented ? l.replace(/^(\s*)\/\/\s?/, '$1') : l.replace(/^(\s*)/, '$1// ');
          })
          .join('\n');
        this.replaceRange(lineStart, blockEnd, changed);
        return;
      }

      const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
      if (pairs[e.key] && start === end) {
        const nextChar = v[start] || '';
        if (nextChar && /[\w"')\]]/.test(nextChar)) return;
        if ((e.key === '"' || e.key === "'") && /[\w]/.test(v[start - 1] || '')) return;
        e.preventDefault();
        const close = pairs[e.key];
        this.replaceRange(start, end, e.key + close, start + 1, start + 1);
      }
    }
  }

  AC.Editor = Editor;
  AC.highlightCpp = highlight;
})(typeof window !== 'undefined' ? window : globalThis);
