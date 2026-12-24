/* CircuitLab — Scratch block editor UI.

   Renders the block palette, the two script stacks ("when Arduino starts" and
   "forever") and edits the Scratch model from js/scratch.js in place. Clicking
   a palette block inserts it at the highlighted "+ add here" slot; every block
   has up/down/delete controls, and its fields (pin menus, expression boxes,
   variable menus) write straight into the model and report through onChange. */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const S = AC.Scratch;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function uniqueVarName(model, base) {
    let name = S.identName(base, 'myVariable');
    let n = 2;
    const taken = new Set(model.vars.map((v) => v.name));
    while (taken.has(name)) {
      name = S.identName(String(base || 'myVariable') + '_' + n);
      n++;
    }
    return name;
  }

  class ScratchEditor {
    constructor(refs, opts) {
      this.root = refs.root;
      this.tabsEl = refs.tabs;
      this.paletteEl = refs.palette;
      this.scriptsEl = refs.scripts;
      this.opts = opts || {};
      this.model = S.empty();
      this.cat = 'control';
      this.target = 'loop';
      this.bind();
    }

    bind() {
      if (!this.root) return;
      this.root.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (this.opts.onRun) this.opts.onRun();
        }
      });
    }

    /* One shared <datalist> per pin set, lazily added to the document. */
    ensurePinList(set) {
      const doc = global.document;
      if (!doc || !doc.body) return '';
      const key = S.PIN_SETS[set] ? set : 'digital';
      const id = 'scratch-pin-list-' + key;
      if (!doc.getElementById(id)) {
        const dl = el('datalist');
        dl.id = id;
        (S.PIN_SETS[key] || []).forEach((pinVal) => {
          const o = el('option');
          o.value = pinVal;
          if (S.PIN_LABELS[pinVal]) o.label = S.PIN_LABELS[pinVal];
          dl.appendChild(o);
        });
        doc.body.appendChild(dl);
      }
      return id;
    }

    load(model) {
      this.model = S.sanitize(model || S.empty());
      this.target = 'loop';
      if (!S.CATEGORIES.some((c) => c.id === this.cat)) this.cat = 'control';
      this.renderAll();
    }

    getModel() {
      return S.sanitize(this.model);
    }

    changed(commit) {
      if (this.opts.onChange) this.opts.onChange(this.getModel(), { commit: !!commit });
    }

    /* ------------------------------------------------------- navigation */

    /* Find a block by id, together with the list that holds it. */
    findBlock(id) {
      const stacks = [this.model.setup, this.model.loop];
      for (let s = 0; s < stacks.length; s++) {
        const found = this.findInList(stacks[s], id);
        if (found) return found;
      }
      return null;
    }

    findInList(list, id) {
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.id === id) return { block: b, list: list, index: i };
        if (b.children) {
          const inBody = this.findInList(b.children, id);
          if (inBody) return inBody;
        }
        if (b.elseChildren) {
          const inElse = this.findInList(b.elseChildren, id);
          if (inElse) return inElse;
        }
      }
      return null;
    }

    listForTarget(target) {
      if (target === 'setup') return this.model.setup;
      if (target === 'loop') return this.model.loop;
      const m = /^(.+):(body|else)$/.exec(target || '');
      if (!m) return this.model.loop;
      const found = this.findBlock(m[1]);
      if (!found) return this.model.loop;
      const b = found.block;
      const def = S.BLOCKS[b.type];
      if (m[2] === 'else' && def && def.elseBody) return b.elseChildren || (b.elseChildren = []);
      if (def && def.body) return b.children || (b.children = []);
      return this.model.loop;
    }

    /* ---------------------------------------------------------- render */

    renderAll() {
      this.renderTabs();
      this.renderPalette();
      this.renderScripts();
    }

    renderTabs() {
      const tabs = this.tabsEl;
      if (!tabs) return;
      tabs.innerHTML = '';
      S.CATEGORIES.forEach((cat) => {
        const btn = el('button', 'scratch-tab cat-' + cat.id, T(cat.label));
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', cat.id === this.cat ? 'true' : 'false');
        btn.style.setProperty('--cat', S.COLORS[cat.id] || '#888');
        if (cat.id === this.cat) btn.classList.add('active');
        btn.addEventListener('click', () => {
          this.cat = cat.id;
          this.renderTabs();
          this.renderPalette();
        });
        tabs.appendChild(btn);
      });
    }

    renderPalette() {
      const palette = this.paletteEl;
      if (!palette) return;
      palette.innerHTML = '';
      const cat = S.CATEGORIES.find((c) => c.id === this.cat) || S.CATEGORIES[0];
      if (cat.id === 'variables') this.renderVarManager(palette);
      const wrap = el('div', 'scratch-palette-blocks');
      cat.blocks.forEach((type) => wrap.appendChild(this.paletteBlockEl(type)));
      palette.appendChild(wrap);
    }

    paletteBlockEl(type) {
      const def = S.BLOCKS[type];
      const btn = el('button', 'scratch-palette-block cat-' + def.cat);
      btn.type = 'button';
      btn.appendChild(this.templateEl(def, null, true));
      btn.title = T('Click to add this block');
      btn.addEventListener('click', () => this.addBlock(type));
      return btn;
    }

    /* Build the translated template: static words as spans, {fields} as
       controls (or as preview chips in the palette). */
    templateEl(def, block, preview) {
      const frag = document.createDocumentFragment();
      const tpl = T(def.template);
      const fieldDefs = {};
      (def.fields || []).forEach((f) => {
        fieldDefs[f.name] = f;
      });
      const re = /\{(\w+)\}/g;
      let last = 0;
      let m;
      while ((m = re.exec(tpl))) {
        if (m.index > last) frag.appendChild(el('span', 'scratch-word', tpl.slice(last, m.index)));
        const name = m[1];
        const fdef = fieldDefs[name];
        if (fdef) {
          if (preview) {
            let sample = fdef.def != null && fdef.def !== '' ? fdef.def : '…';
            if (fdef.kind === 'var') sample = T('variable');
            frag.appendChild(el('span', 'scratch-chip', sample));
          } else {
            frag.appendChild(this.fieldEl(def, fdef, block));
          }
        }
        last = m.index + m[0].length;
      }
      if (last < tpl.length) frag.appendChild(el('span', 'scratch-word', tpl.slice(last)));
      return frag;
    }

    fieldEl(def, fdef, block) {
      const value = block.fields[fdef.name] == null ? '' : String(block.fields[fdef.name]);
      const set = (v, commit) => {
        block.fields[fdef.name] = v;
        this.changed(commit);
      };
      if (fdef.kind === 'pin') {
        /* A pin is a dropdown that can also be typed into: the standard pins
           are suggestions, and a variable pin name (ledPin) is accepted too. */
        const input = el('input', 'scratch-field scratch-input scratch-pin');
        input.type = 'text';
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = value;
        const listId = this.ensurePinList(fdef.set);
        if (listId) input.setAttribute('list', listId);
        const pinWidth = (text) =>
          Math.round(Math.min(16, Math.max(5, String(text || '').length)) * 7.4 + 24) + 'px';
        input.style.width = pinWidth(value);
        input.setAttribute('aria-label', T('pin'));
        input.addEventListener('input', () => {
          input.style.width = pinWidth(input.value);
          set(input.value, false);
        });
        input.addEventListener('change', () => {
          const norm = S.sanitizePin(input.value, fdef.def);
          input.value = norm;
          set(norm, true);
        });
        return input;
      }
      if (fdef.kind === 'choice' || fdef.kind === 'var') {
        const sel = el('select', 'scratch-field scratch-select');
        let options;
        if (fdef.kind === 'choice') options = fdef.options || [];
        else options = this.model.vars.map((v) => v.name);
        const list = options.slice();
        if (fdef.kind === 'var' && value && list.indexOf(value) < 0) list.push(value);
        if (fdef.kind === 'var' && !list.length) {
          const o = el('option', '', T('no variables'));
          o.value = '';
          sel.appendChild(o);
        }
        list.forEach((opt) => {
          const o = el('option', '', opt);
          o.value = opt;
          sel.appendChild(o);
        });
        sel.value = value;
        if (fdef.kind === 'var') sel.setAttribute('aria-label', T('variable'));
        else sel.setAttribute('aria-label', T('mode'));
        sel.addEventListener('change', () => set(sel.value, true));
        return sel;
      }
      if (fdef.kind === 'code') {
        const ta = el('textarea', 'scratch-field scratch-code');
        ta.value = value;
        ta.rows = Math.max(1, Math.min(6, value.split('\n').length));
        ta.spellcheck = false;
        ta.setAttribute('aria-label', T('C++ code'));
        ta.addEventListener('input', () => {
          ta.rows = Math.max(1, Math.min(6, ta.value.split('\n').length));
          set(ta.value, false);
        });
        ta.addEventListener('change', () => set(ta.value, true));
        return ta;
      }
      /* expr / text */
      const input = el('input', 'scratch-field scratch-input');
      input.type = 'text';
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.value = value;
      if (fdef.kind === 'expr') input.classList.add('scratch-expr');
      const baseWidth = Number(fdef.width) || 6;
      /* Width in px (box-sizing: border-box) so the pill never clips its own
         text: ~7px per character in the 11px mono/UI font plus padding. */
      const widthFor = (text) =>
        Math.round(Math.min(30, Math.max(baseWidth, String(text || '').length + 1)) * 7 + 24) + 'px';
      input.style.width = widthFor(value);
      if (fdef.placeholder) input.placeholder = T(fdef.placeholder);
      input.addEventListener('input', () => {
        input.style.width = widthFor(input.value);
        set(input.value, false);
      });
      input.addEventListener('change', () => set(input.value, true));
      return input;
    }

    renderVarManager(palette) {
      const box = el('div', 'scratch-vars');
      this.model.vars.forEach((v, idx) => {
        const row = el('div', 'scratch-var-row');
        const nameInput = el('input', 'scratch-field scratch-input scratch-expr scratch-var-name');
        nameInput.type = 'text';
        nameInput.value = v.name;
        nameInput.spellcheck = false;
        nameInput.setAttribute('aria-label', T('Variable name'));
        nameInput.addEventListener('change', () => this.renameVar(idx, nameInput.value));
        const eq = el('span', 'scratch-var-eq', '=');
        const initInput = el('input', 'scratch-field scratch-input scratch-var-init scratch-expr');
        initInput.type = 'text';
        initInput.value = v.init;
        initInput.spellcheck = false;
        initInput.setAttribute('aria-label', T('Starting value'));
        initInput.addEventListener('change', () => {
          v.init = String(initInput.value || '0').trim() || '0';
          this.changed(true);
        });
        const del = el('button', 'scratch-var-del', '✕');
        del.type = 'button';
        del.title = T('Delete variable');
        del.setAttribute('aria-label', T('Delete variable'));
        del.addEventListener('click', () => this.deleteVar(idx));
        row.appendChild(nameInput);
        row.appendChild(eq);
        row.appendChild(initInput);
        row.appendChild(del);
        box.appendChild(row);
      });
      const addRow = el('div', 'scratch-var-add');
      const addInput = el('input', 'scratch-field scratch-input');
      addInput.type = 'text';
      addInput.placeholder = T('New variable');
      addInput.spellcheck = false;
      const addBtn = el('button', 'scratch-var-add-btn', T('Add variable'));
      addBtn.type = 'button';
      const add = () => {
        const base = String(addInput.value || '').trim() || 'myVariable';
        const name = uniqueVarName(this.model, base);
        this.model.vars.push({ name: name, type: 'int', init: '0' });
        this.renderAll();
        this.changed(true);
      };
      addBtn.addEventListener('click', add);
      addInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          add();
        }
      });
      addRow.appendChild(addInput);
      addRow.appendChild(addBtn);
      box.appendChild(addRow);
      palette.appendChild(box);
    }

    renameVar(idx, raw) {
      const v = this.model.vars[idx];
      if (!v) return;
      const old = v.name;
      let next = S.identName(raw, old);
      if (next !== old) {
        const taken = new Set(this.model.vars.filter((_, i) => i !== idx).map((x) => x.name));
        if (taken.has(next)) next = uniqueVarName(this.model, next);
        v.name = next;
        const renameIn = (blocks) => {
          (blocks || []).forEach((b) => {
            if (b.type === 'vars.setVar' || b.type === 'vars.changeVar') {
              if (b.fields.var === old) b.fields.var = next;
            }
            renameIn(b.children);
            renameIn(b.elseChildren);
          });
        };
        renameIn(this.model.setup);
        renameIn(this.model.loop);
      }
      this.renderAll();
      this.changed(true);
    }

    deleteVar(idx) {
      const v = this.model.vars[idx];
      if (!v) return;
      this.model.vars.splice(idx, 1);
      const remaining = this.model.vars.length ? this.model.vars[0].name : '';
      const prune = (list) => {
        if (!list) return list;
        const out = [];
        list.forEach((b) => {
          if (b.type === 'vars.setVar' || b.type === 'vars.changeVar') {
            if (b.fields.var === v.name) {
              if (!remaining) return; // no variable left: drop the block
              b.fields.var = remaining;
            }
          }
          if (b.children) b.children = prune(b.children);
          if (b.elseChildren) b.elseChildren = prune(b.elseChildren);
          out.push(b);
        });
        return out;
      };
      this.model.setup = prune(this.model.setup);
      this.model.loop = prune(this.model.loop);
      this.renderAll();
      this.changed(true);
    }

    renderScripts() {
      const host = this.scriptsEl;
      if (!host) return;
      host.innerHTML = '';

      const setupStack = el('div', 'scratch-stack');
      setupStack.appendChild(this.hatEl(T('when Arduino starts'), 'events'));
      const setupBody = el('div', 'scratch-stack-body');
      this.renderList(this.model.setup, 'setup', setupBody);
      setupStack.appendChild(setupBody);
      host.appendChild(setupStack);

      const loopStack = el('div', 'scratch-stack');
      const forever = el('div', 'scratch-block is-container scratch-loop cat-control');
      const head = el('div', 'scratch-row scratch-loop-head');
      head.appendChild(el('span', 'scratch-word', T('forever')));
      forever.appendChild(head);
      const loopBody = el('div', 'scratch-body');
      this.renderList(this.model.loop, 'loop', loopBody);
      forever.appendChild(loopBody);
      forever.appendChild(el('div', 'scratch-cfoot'));
      loopStack.appendChild(forever);
      host.appendChild(loopStack);
    }

    hatEl(text, cls) {
      const hat = el('div', 'scratch-hat hat-' + cls);
      hat.appendChild(el('span', 'scratch-word', text));
      return hat;
    }

    renderList(blocks, listKey, container) {
      const list = blocks || [];
      list.forEach((b, i) => container.appendChild(this.blockEl(b, list, i, listKey)));
      container.appendChild(this.slotEl(listKey));
    }

    slotEl(listKey) {
      const active = this.target === listKey;
      const slot = el('button', 'scratch-slot' + (active ? ' active' : ''), active ? T('+ add here') : '+');
      slot.type = 'button';
      slot.title = T('Add the next block here');
      slot.setAttribute('aria-label', T('Add the next block here'));
      slot.addEventListener('click', () => {
        this.target = listKey;
        this.renderScripts();
      });
      return slot;
    }

    blockEl(block, list, index, listKey) {
      const def = S.BLOCKS[block.type];
      if (!def) return document.createDocumentFragment();
      const isContainer = !!(def.body || def.elseBody);
      const wrap = el('div', 'scratch-block cat-' + def.cat + (isContainer ? ' is-container' : ''));
      wrap.dataset.block = block.id;

      const row = el('div', 'scratch-row');
      row.appendChild(this.templateEl(def, block, false));

      const ctl = el('span', 'scratch-ctl');
      const mk = (symbol, label, handler, disabled) => {
        const b = el('button', 'scratch-ctl-btn', symbol);
        b.type = 'button';
        b.title = T(label);
        b.setAttribute('aria-label', T(label));
        b.disabled = !!disabled;
        b.addEventListener('click', handler);
        return b;
      };
      ctl.appendChild(mk('↑', 'Move block up', () => this.moveBlock(list, index, -1), index === 0));
      ctl.appendChild(
        mk('↓', 'Move block down', () => this.moveBlock(list, index, 1), index === list.length - 1)
      );
      ctl.appendChild(mk('✕', 'Delete block', () => this.deleteBlock(block, list, index)));
      row.appendChild(ctl);
      wrap.appendChild(row);

      if (def.body) {
        const body = el('div', 'scratch-body');
        this.renderList(block.children || [], block.id + ':body', body);
        wrap.appendChild(body);
      }
      if (def.elseBody) {
        wrap.appendChild(el('div', 'scratch-else-label', T('else')));
        const alt = el('div', 'scratch-body scratch-else');
        this.renderList(block.elseChildren || [], block.id + ':else', alt);
        wrap.appendChild(alt);
      }
      if (isContainer) wrap.appendChild(el('div', 'scratch-cfoot'));
      return wrap;
    }

    addBlock(type) {
      const def = S.BLOCKS[type];
      if (!def) return;
      if ((type === 'vars.setVar' || type === 'vars.changeVar') && !this.model.vars.length) {
        this.model.vars.push({ name: 'myVariable', type: 'int', init: '0' });
      }
      const block = S.createBlock(type);
      if (type === 'vars.setVar' || type === 'vars.changeVar') {
        block.fields.var = this.model.vars[0] ? this.model.vars[0].name : 'myVariable';
      }
      const list = this.listForTarget(this.target);
      list.push(block);
      if (def.body) this.target = block.id + ':body';
      this.renderAll();
      this.changed(true);
    }

    moveBlock(list, index, delta) {
      const to = index + delta;
      if (to < 0 || to >= list.length) return;
      const tmp = list[index];
      list[index] = list[to];
      list[to] = tmp;
      this.renderScripts();
      this.changed(true);
    }

    deleteBlock(block, list, index) {
      list.splice(index, 1);
      if (this.target && this.target.indexOf(block.id + ':') === 0) this.target = 'loop';
      this.renderAll();
      this.changed(true);
    }
  }

  AC.ScratchEditor = ScratchEditor;
})(typeof window !== 'undefined' ? window : globalThis);
