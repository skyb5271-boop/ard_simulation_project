/* CircuitLab — project library, inspector, export, context menu, tour, command palette */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const {
    csvCell,
    getLocalStorage,
    TOUR_KEY,
    THEME_LABELS,
    fuzzyScore,
    normalizeSettingsSection,
    nextTabIndex,
    sanitizeSettings,
    clampPanelWidth,
    asEnum,
    SETTINGS_SECTIONS,
    validateSettingsExport,
    buildStorePayload,
    DENSITY_VALUES,
    EDITOR_THEME_VALUES,
    MAT_VALUES,
    TAB_VALUES,
    SPEED_MIN,
    SPEED_MAX,
    THEME_VALUES,
  } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  AC.AppDialogs = {
    openProjects() {
      const store = AC.Projects;
      if (!store) return;
      this.renderProjects();
      this.openModal(this.els.projectsModal);
      store
        .init()
        .then((ok) => {
          if (!ok && this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Project storage is unavailable in this browser context.');
            this.els.projectsEmpty.hidden = false;
          }
          this.migrateProjectsOnce();
        })
        .catch(() => {
          if (this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Project storage is unavailable in this browser context.');
            this.els.projectsEmpty.hidden = false;
          }
        });
    },

    /* Capture a lightweight SVG thumbnail of the current canvas. Keeps only the
       artwork group, drops overlays/handles, and downsizes to keep storage small. */
    captureThumbnail() {
      const scene = document.getElementById('scene');
      if (!scene || typeof XMLSerializer === 'undefined') return '';
      try {
        const clone = scene.cloneNode(true);
        clone.removeAttribute('class');
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const vb = scene.getAttribute('viewBox') || '0 0 1000 800';
        clone.setAttribute('viewBox', vb);
        clone.setAttribute('width', '190');
        clone.setAttribute('height', '88');
        clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        /* Drop transient overlays by class name. */
        ['wire-halo', 'wire-preview', 'pin-tip', 'selection-box', 'ghost'].forEach((cls) => {
          const nodes = clone.querySelectorAll('.' + cls);
          for (let i = 0; i < nodes.length; i++) nodes[i].remove();
        });
        const svg = new XMLSerializer().serializeToString(clone);
        return svg.length > 38000 ? '' : svg;
      } catch (e) {
        return '';
      }
    },

    /* Persist the current project into the IndexedDB library (T6.2). */
    saveCurrentToLibrary() {
      const store = AC.Projects;
      if (!store || !this.project) return Promise.resolve(null);
      const record = Object.assign({}, this.project, {
        thumbnail: this.captureThumbnail(),
        updatedAt: Date.now(),
      });
      if (!record.id) record.id = this.project.id = AC.uid('p');
      return store.put(record).then(
        (saved) => {
          if (this.els.projectsCount) this.renderProjects();
          return saved;
        },
        () => {
          this.toast('Could not save to the project library.', 'warn');
          return null;
        }
      );
    },

    /* One-time migration: if the library is empty but an autosaved project
       exists in localStorage, seed the library with it (T6.2c). */
    migrateProjectsOnce() {
      const store = AC.Projects;
      if (!store || this._migrationDone) return;
      this._migrationDone = true;
      store
        .count()
        .then((n) => {
          if (n > 0) return;
          if (this.project && this.project.parts && this.project.parts.length) {
            this.saveCurrentToLibrary().then((saved) => {
              if (saved) this.renderProjects();
            });
          }
        })
        .catch(() => {
          /* Storage is optional; a failed count must never stall the UI. */
        });
    },

    renderProjects() {
      const store = AC.Projects;
      const grid = this.els.projectsGrid;
      if (!store || !grid) return;
      store.list().then(
        (records) => {
          grid.innerHTML = '';
          const list = records || [];
          if (this.els.projectsEmpty) this.els.projectsEmpty.hidden = list.length > 0;
          if (this.els.projectsCount) {
            this.els.projectsCount.textContent =
              list.length === 1
                ? T('{n} project', { n: list.length })
                : T('{n} projects', { n: list.length });
          }
          list.forEach((rec) => grid.appendChild(this.buildProjectCard(rec)));
        },
        () => {
          if (this.els.projectsEmpty) {
            this.els.projectsEmpty.textContent = T('Could not load projects from this browser.');
            this.els.projectsEmpty.hidden = false;
          }
          if (this.els.projectsCount) this.els.projectsCount.textContent = T('0 projects');
        }
      );
    },

    buildProjectCard(rec) {
      const card = document.createElement('div');
      card.className = 'project-card' + (rec.id === (this.project && this.project.id) ? ' active' : '');
      card.setAttribute('data-project', rec.id);

      const thumb = document.createElement('div');
      thumb.className = 'project-thumb' + (rec.thumbnail ? '' : ' empty');
      if (rec.thumbnail) thumb.innerHTML = rec.thumbnail;
      else thumb.innerHTML = AC.icon('board');

      const info = document.createElement('div');
      info.className = 'project-info';
      const h = document.createElement('h3');
      h.textContent = rec.name || T('Untitled circuit');
      const meta = document.createElement('div');
      meta.className = 'project-meta';
      const parts = Array.isArray(rec.parts) ? rec.parts.length : 0;
      const when = rec.updatedAt ? new Date(rec.updatedAt).toLocaleDateString() : '';
      const partsText = parts === 1 ? T('{n} part', { n: parts }) : T('{n} parts', { n: parts });
      meta.textContent = partsText + (when ? ' · ' + when : '');
      info.appendChild(h);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'project-actions';
      const openBtn = document.createElement('button');
      openBtn.className = 'btn primary';
      openBtn.type = 'button';
      openBtn.textContent = T('Open');
      openBtn.addEventListener('click', () => this.openStoredProject(rec.id));
      const dupBtn = document.createElement('button');
      dupBtn.className = 'btn ghost';
      dupBtn.type = 'button';
      dupBtn.textContent = T('Duplicate');
      dupBtn.addEventListener('click', () => this.duplicateStoredProject(rec.id));
      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger';
      delBtn.type = 'button';
      delBtn.textContent = T('Delete');
      delBtn.addEventListener('click', () => this.deleteStoredProject(rec.id));
      actions.appendChild(openBtn);
      actions.appendChild(dupBtn);
      actions.appendChild(delBtn);

      card.appendChild(thumb);
      card.appendChild(info);
      card.appendChild(actions);
      return card;
    },

    openStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      store.get(id).then(
        (rec) => {
          if (!rec) {
            this.toast('That project could not be found.', 'err');
            return;
          }
          if (this.dirty) {
            const ok = global.confirm(
              T('Open this project? The current circuit changes are saved in the browser.')
            );
            if (!ok) return;
          }
          const project = this.sanitizeProject(rec);
          if (!project) {
            this.toast('That project is empty or invalid.', 'err');
            return;
          }
          this.closeModal(this.els.projectsModal);
          this.loadProject(project, { fit: true });
          this.toast(T('Opened “{name}”.', { name: project.name }));
        },
        () => this.toast('Could not open that project.', 'err')
      );
    },

    duplicateStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      store.duplicate(id).then(
        () => {
          this.renderProjects();
          this.toast('Project duplicated.');
        },
        () => this.toast('Could not duplicate that project.', 'err')
      );
    },

    deleteStoredProject(id) {
      const store = AC.Projects;
      if (!store) return;
      const ok = global.confirm(T('Delete this project? This cannot be undone.'));
      if (!ok) return;
      store.remove(id).then(
        () => {
          this.renderProjects();
          this.toast('Project deleted.');
        },
        () => this.toast('Could not delete that project.', 'err')
      );
    },

    newProject() {
      if (this.dirty) {
        const ok = global.confirm(T('Start a new project? The current circuit is saved in the browser.'));
        if (!ok) return;
      }
      const fresh = this.createStarter();
      fresh.id = AC.uid('p');
      this.closeModal(this.els.projectsModal);
      this.loadProject(fresh, { fit: true });
      this.saveCurrentToLibrary();
      this.toast('New project created.');
    },

    /* ------------------------------------------- circuit inspector (T6.4) */

    openInspect() {
      this.renderInspect();
      this.openModal(this.els.inspectModal);
    },

    renderInspect() {
      if (!this.project || !AC.inspectCircuit) return;
      const data = AC.inspectCircuit(this.project);
      this._inspect = data;

      /* Warnings / checks. */
      const warnBox = this.els.inspectWarnings;
      if (warnBox) {
        warnBox.innerHTML = '';
        if (!data.warnings.length) {
          const li = document.createElement('li');
          li.className = 'ok';
          li.innerHTML = AC.icon('check') + '<span>No problems found.</span>';
          warnBox.appendChild(li);
        } else {
          data.warnings.forEach((w) => {
            const li = document.createElement('li');
            li.innerHTML = AC.icon('warning');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'inspect-warn-btn';
            btn.textContent = w.message;
            btn.addEventListener('click', () => {
              this.closeModal(this.els.inspectModal);
              if (this.canvas) this.canvas.select({ kind: 'part', id: w.partId });
              this.selectTab('props');
            });
            li.appendChild(btn);
            warnBox.appendChild(li);
          });
        }
      }

      /* Live current budget, read from the running simulator so it reflects
         the sketch's pin modes and PWM duty cycles. */
      const powerBox = this.els.inspectPower;
      if (powerBox) {
        powerBox.innerHTML = this.renderPowerBudget();
      }

      /* BOM table. */
      const bom = this.els.inspectBom;
      if (bom) {
        let html = '<thead><tr><th>Part</th><th>Qty</th><th>Values</th></tr></thead><tbody>';
        data.bom.forEach((g) => {
          const parts = Object.keys(g.values).map((k) => {
            const vals = Object.keys(g.values[k]).map((v) => v + '×' + g.values[k][v]);
            return AC.escapeHtml(k) + ': ' + AC.escapeHtml(vals.join(', '));
          });
          html +=
            '<tr><td>' +
            AC.escapeHtml(g.name) +
            '</td><td class="num">' +
            g.quantity +
            '</td><td>' +
            (parts.join('; ') || '—') +
            '</td></tr>';
        });
        html += '</tbody>';
        bom.innerHTML = html;
      }

      /* Nets. */
      const nets = this.els.inspectNets;
      if (nets) {
        let html = '';
        data.nets.forEach((n) => {
          if (!n.endpoints.length) return;
          const pins = n.endpoints.map((e) => AC.escapeHtml(e.ref + '.' + e.pinId)).join(', ');
          html +=
            '<div class="inspect-net"><span class="net-label">' +
            AC.escapeHtml(n.label) +
            '</span><span class="net-kind">' +
            AC.escapeHtml(n.kind) +
            '</span><span class="net-pins" title="' +
            pins +
            '">' +
            pins +
            '</span></div>';
        });
        nets.innerHTML = html || '<p class="projects-empty">No nets yet.</p>';
      }
      applyI18n(this.els.inspectModal);
    },

    /* A compact set of "used / limit" meters for the two real current budgets
       an Uno imposes: the ATmega328P's 200 mA chip total and the ~500 mA the
       5 V regulator/USB can supply. Values come from the live simulator. */
    renderPowerBudget() {
      const sim = this.sim;
      const misc = 'This circuit has no Arduino Uno, so it has no board-level current budget.';
      if (!sim || !sim.pinLoadCurrent) return '<p class="projects-empty">' + AC.escapeHtml(misc) + '</p>';
      const board = sim.board;
      if (!board) return '<p class="projects-empty">' + AC.escapeHtml(misc) + '</p>';
      const mode = AC.MODE_OUTPUT;
      let pinTotal = 0;
      Object.keys(sim.modes || {}).forEach((pinId) => {
        if (sim.modes[pinId] !== mode) return;
        if (sim.damagedPins && sim.damagedPins[pinId]) return;
        pinTotal += sim.pinLoadCurrent(pinId);
      });
      const rail5 = sim.railCurrent ? sim.railCurrent('5V') : 0;
      const rows = [
        {
          label: 'I/O pins total',
          used: pinTotal,
          limit: 0.2,
          unit: 'mA',
          scale: 1000,
          hint: 'ATmega328P VCC/GND limit',
        },
        {
          label: '5 V rail',
          used: rail5,
          limit: 0.5,
          unit: 'mA',
          scale: 1000,
          hint: 'regulator / USB supply',
        },
      ];
      return rows
        .map((r) => {
          const used = r.used * r.scale;
          const limit = r.limit * r.scale;
          const pct = Math.max(0, Math.min(100, (used / limit) * 100));
          const state = pct >= 100 ? 'over' : pct >= 75 ? 'warn' : 'ok';
          const fmt = used >= 1000 ? (used / 1000).toFixed(2) + ' A' : Math.round(used) + ' ' + r.unit;
          const limitFmt = limit >= 1000 ? (limit / 1000).toFixed(1) + ' A' : limit + ' ' + r.unit;
          return (
            '<div class="pb-row pb-' +
            state +
            '">' +
            '<div class="pb-head"><span class="pb-label">' +
            AC.escapeHtml(r.label) +
            '</span><span class="pb-value"><b>' +
            AC.escapeHtml(fmt) +
            '</b> / ' +
            AC.escapeHtml(limitFmt) +
            '</span></div>' +
            '<div class="pb-bar"><span style="width:' +
            pct.toFixed(1) +
            '%"></span></div>' +
            '<div class="pb-hint">' +
            AC.escapeHtml(r.hint) +
            '</div></div>'
          );
        })
        .join('');
    },

    exportBOM() {
      const data = this._inspect || (AC.inspectCircuit && AC.inspectCircuit(this.project));
      if (!data) return;
      const rows = [['part', 'quantity', 'values']];
      data.bom.forEach((g) => {
        const vals = Object.keys(g.values)
          .map((k) => k + '=' + Object.keys(g.values[k]).join('|'))
          .join('; ');
        rows.push([g.name, String(g.quantity), vals]);
      });
      const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
      this.downloadText(csv, 'bom.csv', 'text/csv');
      this.toast('BOM exported.', 'ok');
    },

    exportNetlistJSON() {
      const data = this._inspect || (AC.inspectCircuit && AC.inspectCircuit(this.project));
      if (!data) return;
      const payload = {
        type: 'circuitlab-netlist',
        version: 1,
        nets: data.nets.map((n) => ({
          label: n.label,
          kind: n.kind,
          pins: n.endpoints.map((e) => ({ ref: e.ref, part: e.partId, pin: e.pinId })),
        })),
      };
      this.downloadText(JSON.stringify(payload, null, 2), 'netlist.json', 'application/json');
      this.toast('Netlist exported.', 'ok');
    },

    /* ---------------------------------------------------- image export (P3)
       Serialise what is on screen to a standalone SVG and, from that, a PNG.
       In schematic mode the sheet is exported; otherwise the breadboard view.
       Everything is inlined (no external fonts or images) so the file opens
       in Figma, Illustrator, Inkscape or a document. */
    currentViewSvg() {
      const src = this.schematicMode ? this.canvas.layerSch : this.canvas.scene;
      if (!src) return null;
      let clone;
      if (src.tagName.toLowerCase() === 'svg') {
        clone = src.cloneNode(true);
      } else {
        /* The schematic lives in a <g>; wrap it in a fresh <svg> so the
           exported file is a complete document. */
        clone = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        clone.appendChild(src.cloneNode(true));
      }
      clone.querySelectorAll('.selection, .tooltip, .marquee, .ghost, .temp-wire').forEach((n) => n.remove());
      /* Drop the live-view transform so the exported file is unscaled. */
      clone.removeAttribute('style');
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

      /* Fit to the content rather than the viewport. Measure the *live* node:
         a cloned, detached SVG has no layout, so getBBox() returns zeros. */
      let box;
      try {
        box = src.getBBox();
      } catch (e) {
        box = null;
      }
      if (!box || !box.width || !box.height) box = null;
      const pad = 24;
      const width = box ? box.width + pad * 2 : 1200;
      const height = box ? box.height + pad * 2 : 800;
      const vb = box
        ? { x: box.x - pad, y: box.y - pad, w: width, h: height }
        : { x: 0, y: 0, w: width, h: height };
      clone.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].join(' '));
      clone.setAttribute('width', String(Math.round(vb.w)));
      clone.setAttribute('height', String(Math.round(vb.h)));

      /* Paper background so a PNG is not transparent-on-transparent. */
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', String(vb.x));
      bg.setAttribute('y', String(vb.y));
      bg.setAttribute('width', String(vb.w));
      bg.setAttribute('height', String(vb.h));
      bg.setAttribute('fill', this.schematicMode ? '#ffffff' : '#0f172a');
      clone.insertBefore(bg, clone.firstChild);

      /* Inline the sans/mono stacks: SVG has no cascade, so viewers would use
         their own serif default without this. The form-light overlay needs its
         blend mode too: outside the page there is no stylesheet, so without this
         rule the gradient would paint as a visible veil over every part rather
         than as gentle shading. */
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent =
        'text{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
        '.mono,code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}' +
        '.part-form{mix-blend-mode:soft-light}';
      clone.insertBefore(style, bg.nextSibling);

      return { svg: new XMLSerializer().serializeToString(clone), width: vb.w, height: vb.h };
    },

    exportSVG() {
      const out = this.currentViewSvg();
      if (!out) {
        this.toast('Nothing to export yet.', 'warn');
        return;
      }
      const base = (this.project.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit';
      const suffix = this.schematicMode ? 'schematic' : 'breadboard';
      this.downloadText(
        out.svg,
        (base + '-' + suffix + '.svg').replace(/\s+/g, '-').toLowerCase(),
        'image/svg+xml'
      );
      this.toast('Exported as SVG.', 'ok');
    },

    exportPNG() {
      const out = this.currentViewSvg();
      if (!out) {
        this.toast('Nothing to export yet.', 'warn');
        return;
      }
      /* Rasterise at 2x for documents without shipping a blurry image. */
      const scale = 2;
      const img = new Image();
      const blob = new Blob([out.svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(out.width * scale));
        canvas.height = Math.max(1, Math.round(out.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        try {
          const png = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          const base = (this.project.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit';
          const suffix = this.schematicMode ? 'schematic' : 'breadboard';
          a.href = png;
          a.download = (base + '-' + suffix + '.png').replace(/\s+/g, '-').toLowerCase();
          document.body.appendChild(a);
          a.click();
          a.remove();
          this.toast('Exported as PNG.', 'ok');
        } catch (e) {
          /* Tainted canvas (should not happen: no external images) or quota. */
          this.toast('Could not rasterise the image; the SVG export still works.', 'warn');
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        this.toast('Could not read the drawing; try the SVG export.', 'err');
      };
      img.src = url;
    },

    downloadText(text, filename, mime) {
      try {
        const blob = new Blob([text], { type: mime || 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch (e) {
        this.toast('Could not export that file.', 'err');
      }
    },

    /* ---------------------------------------------- context menu (T6.5a) */

    bindContextMenu() {
      const menu = this.els.contextMenu;
      const scene = document.getElementById('scene');
      if (!menu || !scene || !this.canvas) return;
      scene.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const partEl = e.target.closest ? e.target.closest('.part') : null;
        const wireEl = e.target.closest ? e.target.closest('[data-wire]') : null;
        if (partEl) this.canvas.select({ kind: 'part', id: partEl.getAttribute('data-id') });
        else if (wireEl) this.canvas.select({ kind: 'wire', id: wireEl.getAttribute('data-wire') });
        else this.canvas.select(null);
        this.showContextMenu(e.clientX, e.clientY);
      });
      document.addEventListener('pointerdown', (e) => {
        if (menu.hidden) return;
        if (!menu.contains(e.target)) this.closeContextMenu();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !menu.hidden) this.closeContextMenu();
      });
    },

    showContextMenu(x, y) {
      const menu = this.els.contextMenu;
      if (!menu) return;
      const sel = this.canvas ? this.canvas.selection : null;
      const items = [];
      if (sel && sel.kind === 'part') {
        items.push({ label: 'Rotate 90°', icon: 'rotate', run: () => this.canvas.rotateSelection() });
        items.push({ label: 'Flip horizontal', icon: 'flip', run: () => this.canvas.flipSelection('x') });
        items.push({ label: 'Flip vertical', icon: 'flip', run: () => this.canvas.flipSelection('y') });
        items.push({ label: 'Reset orientation', icon: 'rotate', run: () => this.canvas.resetOrientation() });
        items.push({ sep: true });
        items.push({ label: 'Duplicate', icon: 'copy', run: () => this.canvas.duplicateSelection() });
        items.push({ label: 'Copy', icon: 'copy', run: () => this.copySelectionToClip() });
        items.push({ sep: true });
        items.push({
          label: 'Delete',
          icon: 'trash',
          danger: true,
          run: () => this.canvas.deleteSelection(),
        });
      } else if (sel && sel.kind === 'wire') {
        items.push({ label: 'Flip elbow', icon: 'rotate', run: () => this.canvas.rotateSelection() });
        items.push({ label: 'Next colour', icon: 'palette', run: () => this.canvas.cycleWireColor() });
        items.push({
          label: 'Delete wire',
          icon: 'trash',
          danger: true,
          run: () => this.canvas.deleteSelection(),
        });
      } else {
        items.push({
          label: 'Paste',
          icon: 'copy',
          disabled: !(this.canvas && this.canvas.clipboard),
          run: () => this.pasteClipboardSelection(),
        });
      }

      menu.innerHTML = '';
      items.forEach((it) => {
        if (it.sep) {
          const sep = document.createElement('div');
          sep.className = 'ctx-sep';
          menu.appendChild(sep);
          return;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        if (it.danger) b.className = 'danger';
        if (it.disabled) b.disabled = true;
        b.innerHTML = AC.icon(it.icon || 'check') + '<span>' + AC.escapeHtml(it.label) + '</span>';
        b.addEventListener('click', () => {
          this.closeContextMenu();
          it.run();
        });
        menu.appendChild(b);
      });
      applyI18n(menu);

      menu.hidden = false;
      /* Keep the menu on screen. */
      const rect = menu.getBoundingClientRect();
      const vw = global.innerWidth || 1024;
      const vh = global.innerHeight || 768;
      const left = Math.min(x, vw - rect.width - 8);
      const top = Math.min(y, vh - rect.height - 8);
      menu.style.left = Math.max(8, left) + 'px';
      menu.style.top = Math.max(8, top) + 'px';
      const first = menu.querySelector('button');
      if (first) first.focus();
    },

    closeContextMenu() {
      if (this.els.contextMenu) this.els.contextMenu.hidden = true;
    },

    /* Register the offline service worker (T8.1) on HTTP(S) only; file:// and
       test environments are skipped. */
    registerServiceWorker() {
      try {
        if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
        if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return;
        if (navigator.webdriver) return;
        navigator.serviceWorker.register('sw.js').catch(() => null);
      } catch (e) {
        /* ignore */
      }
    },

    bindTour() {
      if (this.els.tourNext) this.els.tourNext.addEventListener('click', () => this.nextTourStep());
      if (this.els.tourSkip) this.els.tourSkip.addEventListener('click', () => this.endTour(true));
      document.addEventListener('keydown', (e) => {
        if (this.els.tourOverlay && !this.els.tourOverlay.hidden) {
          if (e.key === 'Escape') {
            e.preventDefault();
            this.endTour(true);
          }
        }
      });
      this.maybeStartTour();
    },

    copySelectionToClip() {
      if (this.canvas && this.canvas.copySelection()) this.toast('Copied.');
    },

    pasteClipboardSelection() {
      if (this.canvas && this.canvas.pasteSelection()) this.toast('Pasted.');
    },

    /* ------------------------------------------------ onboarding tour (T6.6) */

    tourSteps: [
      {
        sel: '#palettePanel',
        title: 'Add parts',
        body: 'Drag a part from the palette onto the breadboard, or press Enter on a part to add it.',
      },
      {
        sel: '#scene',
        title: 'The workbench',
        body: 'Drag parts to move them, press R to rotate, H (or Shift+H) to flip, and drag from one pin to another to wire them.',
      },
      {
        sel: '#runBtn',
        title: 'Run your sketch',
        body: 'Press Run (or Ctrl+Enter) to compile and simulate your Arduino code.',
      },
      {
        sel: '#panel-code',
        title: 'Edit the code',
        body: 'Change the sketch here. Errors are marked right on the line that failed.',
      },
      {
        sel: '.tabs',
        title: 'Panels',
        body: 'Switch between Code, Serial, and Properties. Open Settings any time with Ctrl+comma.',
      },
    ],

    startTour() {
      if (!this.els.tourOverlay) return;
      this._tourIndex = 0;
      this.els.tourOverlay.hidden = false;
      this.showTourStep(0);
      if (this.els.tourNext) this.els.tourNext.focus();
    },

    showTourStep(i) {
      const steps = this.tourSteps;
      if (i < 0 || i >= steps.length) {
        this.endTour(true);
        return;
      }
      this._tourIndex = i;
      const step = steps[i];
      const target = document.querySelector(step.sel);
      if (this.els.tourTitle) this.els.tourTitle.textContent = T(step.title);
      if (this.els.tourBody) this.els.tourBody.textContent = T(step.body);
      if (this.els.tourStep) this.els.tourStep.textContent = i + 1 + ' / ' + steps.length;
      if (this.els.tourNext) this.els.tourNext.textContent = i === steps.length - 1 ? T('Done') : T('Next');

      const spot = this.els.tourSpot;
      const card = this.els.tourCard;
      if (!target || !spot || !card) return;
      const r = target.getBoundingClientRect();
      const pad = 6;
      spot.style.top = r.top - pad + 'px';
      spot.style.left = r.left - pad + 'px';
      spot.style.width = r.width + pad * 2 + 'px';
      spot.style.height = r.height + pad * 2 + 'px';

      /* Place the card below the spotlight if there's room, else above. */
      const vw = global.innerWidth || 1024;
      const vh = global.innerHeight || 768;
      const cardW = 320;
      let left = Math.min(Math.max(12, r.left), vw - cardW - 12);
      let top = r.bottom + 14;
      if (top + 150 > vh) top = Math.max(12, r.top - 150 - 14);
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    },

    nextTourStep() {
      this.showTourStep((this._tourIndex || 0) + 1);
    },

    endTour(complete) {
      if (this.els.tourOverlay) this.els.tourOverlay.hidden = true;
      if (complete) {
        try {
          const store = getLocalStorage();
          if (store) store.setItem(TOUR_KEY, '1');
        } catch (e) {
          /* ignore */
        }
      }
    },

    maybeStartTour() {
      /* Skip during automated browser tests (navigator.webdriver) so the
         overlay never intercepts clicks in Playwright specs. */
      try {
        if (global.navigator && global.navigator.webdriver) return;
      } catch (e) {
        /* ignore */
      }
      let done = false;
      try {
        const store = getLocalStorage();
        done = !!(store && store.getItem(TOUR_KEY));
      } catch (e) {
        /* ignore */
      }
      if (!done) {
        /* Wait a beat so layout settles before measuring targets. */
        setTimeout(() => this.startTour(), 400);
      }
    },

    /* ------------------------------------------------ command palette (T6.1) */

    /* Build the flat command list for the palette. Rebuilt on open so stateful
       entries (run/stop, theme, panels) reflect the current app. */
    buildCommands() {
      const cmds = [];
      const add = (group, label, hint, icon, run) =>
        cmds.push({ group: T(group), label: T(label), hint: hint ? T(hint) : hint, icon, run });

      add('Run', this.running ? 'Stop' : 'Run sketch', 'Ctrl+Enter', this.running ? 'stop' : 'play', () =>
        this.toggleRun()
      );
      add('Run', 'Open settings', 'Ctrl+,', 'settings', () => this.openSettings());
      add('View', 'Fit canvas to view', '', 'zoom', () => this.canvas && this.canvas.fit());
      add('View', this.paletteHidden ? 'Show parts palette' : 'Hide parts palette', 'Ctrl+B', 'layout', () =>
        this.setPaletteHidden(!this.paletteHidden)
      );
      add('View', this.sideHidden ? 'Show side panel' : 'Hide side panel', 'Ctrl+J', 'layout', () =>
        this.setSideHidden(!this.sideHidden)
      );
      add('Edit', 'Rotate selection 90°', 'R', 'rotate', () => this.canvas && this.canvas.rotateSelection());
      add(
        'Edit',
        'Flip selection horizontally',
        'H',
        'flip',
        () => this.canvas && this.canvas.flipSelection('x')
      );
      add(
        'Edit',
        'Flip selection vertically',
        'Shift+H',
        'flip',
        () => this.canvas && this.canvas.flipSelection('y')
      );
      add(
        'Edit',
        'Reset part orientation',
        '',
        'rotate',
        () => this.canvas && this.canvas.resetOrientation()
      );
      add('View', 'Focus canvas layout', 'Ctrl+Shift+F', 'layout', () => this.applyLayout('focus'));
      add('View', 'Build layout', '', 'layout', () => this.applyLayout('build'));
      add('View', 'Code layout', '', 'layout', () => this.applyLayout('code'));
      add('View', 'Debug layout', '', 'layout', () => this.applyLayout('debug'));

      const themes = ['system', 'light', 'dark', 'contrast'];
      themes.forEach((t) => add('Theme', 'Theme: ' + THEME_LABELS[t], '', 'sun', () => this.setTheme(t)));
      add('Theme', 'Toggle schematic view', '', 'wire', () => this.toggleSchematic());
      add('View', 'Toggle 3D board view', '', 'chip', () => this.setBoard3D(!this.board3dActive));

      add('Project', 'Save now', 'Ctrl+S', 'save', () => this.saveNow(true));
      add('Project', 'Open project library', '', 'folder', () => this.openProjects());
      add('Project', 'New project', '', 'plus', () => this.newProject());
      add('Project', 'Clear board (remove every part and wire)', '', 'trash', () => {
        this.closeMenu();
        this.clearBoard();
      });
      add('Project', 'Inspect circuit (BOM & nets)', '', 'gauge', () => this.openInspect());
      add('Help', 'Start the guided tour', '', 'help', () => this.startTour());
      add('Project', 'Download project', '', 'download', () => this.downloadProject());
      add('Project', 'Copy share link', '', 'copy', () => this.copyShareLink());
      add('Edit', 'Tidy parts onto the board', '', 'grid', () => this.tidyParts());
      add('Project', 'Export image (SVG)', '', 'download', () => this.exportSVG());
      add('Project', 'Export image (PNG)', '', 'download', () => this.exportPNG());
      add('Project', 'Browse examples', '', 'folder', () => this.openExamples());
      add('Project', 'Open help', '?', 'help', () => this.openHelp());

      if (AC.examples && AC.examples.length) {
        AC.examples.forEach((ex) =>
          add('Examples', ex.title || ex.id, ex.badge || '', 'folder', () => this.loadExample(ex.id))
        );
      }

      const order = AC.catalogOrder || Object.keys(AC.catalog || {});
      order.forEach((type) => {
        const def = AC.catalog && AC.catalog[type];
        if (!def) return;
        add('Add part', def.name || type, '', 'plus', () => {
          this.canvas.addPart(type);
          this.closeDrawers();
          this.toast(T('Added {name}.', { name: T(def.name || type) }));
        });
      });
      return cmds;
    },

    openCommands() {
      this.closeMenu();
      this.closeThemeMenu();
      this._commands = this.buildCommands();
      if (this.els.commandInput) this.els.commandInput.value = '';
      this.renderCommands('');
      this.openModal(this.els.commandModal);
      if (this.els.commandInput && typeof this.els.commandInput.focus === 'function') {
        this.els.commandInput.focus();
      }
    },

    closeCommands() {
      this.closeModal(this.els.commandModal);
    },

    /* Filter + rank commands for a query and paint the listbox (T6.1). */
    renderCommands(query) {
      const list = this.els.commandList;
      if (!list) return;
      const all = this._commands || [];
      const q = String(query || '').trim();
      let items;
      if (!q) {
        items = all.slice(0, 40);
      } else {
        const scored = [];
        all.forEach((cmd) => {
          const s = Math.max(fuzzyScore(q, cmd.label), cmd.group ? fuzzyScore(q, cmd.group) - 50 : -1);
          if (s >= 0) scored.push({ cmd, s });
        });
        scored.sort((a, b) => b.s - a.s);
        items = scored.slice(0, 40).map((x) => x.cmd);
      }
      this._commandResults = items;
      if (!items.length) {
        list.innerHTML = '<div class="command-empty">No matching commands.</div>';
        applyI18n(list);
        return;
      }
      let html = '';
      let lastGroup = null;
      items.forEach((cmd, i) => {
        if (cmd.group !== lastGroup) {
          html += '<div class="command-group-label">' + AC.escapeHtml(cmd.group) + '</div>';
          lastGroup = cmd.group;
        }
        html +=
          '<div class="command-item" role="option" id="command-opt-' +
          i +
          '" data-index="' +
          i +
          '" aria-selected="true">' +
          AC.icon(cmd.icon || 'check') +
          '<span class="command-item-label">' +
          AC.escapeHtml(cmd.label) +
          '</span>' +
          (cmd.hint ? '<span class="command-item-hint">' + AC.escapeHtml(cmd.hint) + '</span>' : '') +
          '</div>';
      });
      list.innerHTML = html;
      applyI18n(list);
      this._commandIndex = 0;
      this.highlightCommand(0);
    },

    highlightCommand(index) {
      const items = this.els.commandList ? this.els.commandList.querySelectorAll('.command-item') : [];
      if (!items.length) return;
      const n = items.length;
      const i = ((index % n) + n) % n;
      this._commandIndex = i;
      items.forEach((el, idx) => el.setAttribute('aria-selected', idx === i ? 'true' : 'false'));
      const active = items[i];
      if (active && typeof active.scrollIntoView === 'function') {
        active.scrollIntoView({ block: 'nearest' });
      }
    },

    moveCommand(delta) {
      const results = this._commandResults || [];
      if (!results.length) return;
      this.highlightCommand((this._commandIndex || 0) + delta);
    },

    runCommandAt(index) {
      const results = this._commandResults || [];
      const cmd = results[index != null ? index : this._commandIndex];
      if (!cmd) return;
      this.closeCommands();
      try {
        cmd.run();
      } catch (e) {
        this.toast('That command failed.', 'err');
      }
    },

    onCommandKeyDown(e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveCommand(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.moveCommand(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.runCommandAt();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeCommands();
      }
    },

    /* Show one settings section and keep the nav tablist in sync. Returns the
       resolved section id so callers can deep-link safely. */
    selectSettingsSection(name) {
      const id = normalizeSettingsSection(name);
      (this.els.settingsTabs || []).forEach((tab) => {
        const active = tab.getAttribute('data-section') === id;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      });
      (this.els.settingsSections || []).forEach((section) => {
        section.classList.toggle('active', section.getAttribute('data-section') === id);
      });
      return id;
    },

    /* Arrow/Home/End navigation across the settings nav (T5.1), matching the
       side-panel tablist: moving focus also selects the section. */
    onSettingsNavKeyDown(e) {
      const tabs = this.els.settingsTabs || [];
      const current = tabs.indexOf(document.activeElement);
      const next = nextTabIndex(current, tabs.length, e.key);
      if (next < 0) return;
      e.preventDefault();
      const target = tabs[next];
      if (!target) return;
      this.selectSettingsSection(target.getAttribute('data-section'));
      target.focus();
    },

    /* Restore every setting to its default and re-apply the ones already wired
       to the UI. T5.2/T5.5 extend this as sections gain controls. */
    resetSettings() {
      const defaults = sanitizeSettings({});
      this.settings = defaults;
      this.speed = defaults.speed;
      this.muted = defaults.muted;
      this.paletteWidth = clampPanelWidth('palette', defaults.paletteWidth);
      this.sideWidth = clampPanelWidth('side', defaults.sideWidth);
      this.paletteHidden = defaults.paletteHidden;
      this.sideHidden = defaults.sideHidden;
      this.layout = defaults.layout;
      this.schematicMode = defaults.schematic;
      this.audio.setMuted(this.muted);
      if (this.els.speedSelect) this.els.speedSelect.value = String(this.speed);
      if (this.els.muteLabel)
        this.els.muteLabel.textContent = T(this.muted ? 'Unmute buzzer' : 'Mute buzzer');
      if (this.els.muteWave) this.els.muteWave.style.display = this.muted ? 'none' : '';
      this.applyDensity(defaults.density);
      this.applyTheme(defaults.theme);
      this.applyEditorTheme(defaults.editorTheme);
      /* T5.2: re-apply every section that now has controls. */
      this.applyReduceMotion(defaults.reduceMotion);
      this.applyGrid(defaults.grid);
      this.applyMat(defaults.mat);
      this.applyEditorFont(defaults.editorFont);
      this.applyWordWrap(defaults.wordWrap);
      this.applyLineNumbers(defaults.lineNumbers);
      this.applyTabSize(defaults.tabSize);
      this.applyVolume(defaults.volume);
      this.applyPauseOnError(defaults.pauseOnError);
      this.applyShowClock(defaults.showClock);
      this.applyShowPinStates(defaults.showPinStates);
      this.applySnap(defaults.snap);
      this.applyAutoColorWires(defaults.autoColorWires);
      this.applyShowPinLabels(defaults.showPinLabels);
      this.applyPerformanceMode(defaults.performanceMode);
      this.applyAutosave(defaults.autosave);
      this.applyAutosaveDelay(defaults.autosaveDelay);
      if (this.canvas) this.canvas.setSchematicMode(this.schematicMode);
      this.syncSchematicBtn();
      this.selectTab(defaults.tab);
      this.applyPanelVisibility();
      this.applyPanelWidths();
      this.syncLayoutMenu();
      this.syncDrawers();
      this.syncSettingsUi();
      this.saveNow(false);
      this.toast('Settings reset to defaults.', 'ok');
    },

    closeMenu() {
      this.els.menu.classList.remove('open');
    },

    openThemeMenu(open) {
      const els = this.els;
      if (!els || !els.themeMenu) return;
      const isOpen = open != null ? !!open : !els.themeMenu.classList.contains('open');
      if (isOpen) this.closeMenu();
      els.themeMenu.classList.toggle('open', isOpen);
      if (els.themeBtn) els.themeBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (isOpen) {
        const checked = els.themeMenu.querySelector('[data-theme-value][aria-checked="true"]');
        if (checked && typeof checked.focus === 'function') checked.focus();
      }
    },

    closeThemeMenu() {
      const els = this.els;
      if (!els || !els.themeMenu) return;
      els.themeMenu.classList.remove('open');
      if (els.themeBtn) els.themeBtn.setAttribute('aria-expanded', 'false');
    },

    applyDensity(density) {
      const value = asEnum(
        density != null ? density : this.settings && this.settings.density,
        DENSITY_VALUES,
        'comfortable'
      );
      if (this.settings) this.settings.density = value;
      if (typeof document === 'undefined' || !document.documentElement) return;
      document.documentElement.setAttribute('data-density', value);
    },

    systemPrefersDark() {
      try {
        const mqFn = typeof matchMedia === 'function' ? matchMedia : global.matchMedia;
        if (typeof mqFn !== 'function') return false;
        const mq = mqFn('(prefers-color-scheme: dark)');
        return !!(mq && mq.matches);
      } catch (e) {
        return false;
      }
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
