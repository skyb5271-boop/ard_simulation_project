/* CircuitLab — parts palette and examples gallery (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  AC.AppPalette = {
    paletteThumb(type, def) {
      /* Cache the thumbnail markup per part type (T7.1) so rebuilds skip
         draw() + markup work. */
      this._thumbCache = this._thumbCache || new Map();
      const cached = this._thumbCache.get(type);
      if (cached) return cached;
      const fake = {
        id: 'thumb-' + type,
        type: type,
        x: 0,
        y: 0,
        rot: 0,
        props: AC.deepClone(def.defaults || {}),
      };
      let markup = '';
      try {
        markup = def.draw(fake) || '';
      } catch (e) {
        markup = '';
      }
      let html;
      if (!markup) {
        html = '<span class="part-ico">' + AC.icon(def.icon || 'chip') + '</span>';
      } else {
        const pad = Math.max(3, Math.round(Math.max(def.w, def.h) * 0.015));
        const vb = -pad + ' ' + -pad + ' ' + (def.w + pad * 2) + ' ' + (def.h + pad * 2);
        html =
          '<span class="part-ico part-thumb" aria-hidden="true"><svg viewBox="' +
          vb +
          '" preserveAspectRatio="xMidYMid meet">' +
          markup +
          '</svg></span>';
      }
      this._thumbCache.set(type, html);
      return html;
    },

    buildPalette(query) {
      const list = this.els.paletteList;
      const q = String(query || '')
        .trim()
        .toLowerCase();
      list.innerHTML = '';
      AC.CATEGORIES.forEach((cat) => {
        const types = AC.catalogOrder.filter((type) => {
          const def = AC.catalog[type];
          if (!def || def.category !== cat.id) return false;
          if (!q) return true;
          return (def.name + ' ' + (def.keywords || '')).toLowerCase().indexOf(q) >= 0;
        });
        if (!types.length) return;
        const group = document.createElement('div');
        group.className = 'palette-group';
        group.innerHTML = '<h4>' + AC.escapeHtml(T(cat.label)) + '</h4>';
        types.forEach((type) => {
          const def = AC.catalog[type];
          const item = document.createElement('button');
          item.className = 'part-item';
          item.type = 'button';
          item.setAttribute('data-type', type);
          item.setAttribute('aria-label', T('Add {name} to the canvas', { name: T(def.name) }));
          item.title = T('{name} — drag onto the canvas', { name: T(def.name) });
          item.innerHTML =
            this.paletteThumb(type, def) +
            '<span class="part-label"><b>' +
            AC.escapeHtml(T(def.name)) +
            '</b><span>' +
            AC.escapeHtml(T((def.keywords || '').split(' ').slice(0, 3).join(' · '))) +
            '</span></span>';
          item.addEventListener('pointerdown', (e) => this.onPaletteDown(e, type, item));
          item.addEventListener('click', (e) => {
            if (e.detail !== 0) return;
            if (item._palettePointer) return;
            this.canvas.addPart(type);
            this.closeDrawers();
            this.toast(T('Added {name}.', { name: T(def.name) }));
          });
          group.appendChild(item);
        });
        list.appendChild(group);
        /* Fit each thumbnail precisely to its artwork bounding box. */
        group.querySelectorAll('.part-thumb svg').forEach((svg) => {
          try {
            const bb = svg.getBBox();
            if (!bb || !bb.width || !bb.height) return;
            const pad = Math.max(2, Math.max(bb.width, bb.height) * 0.045);
            svg.setAttribute(
              'viewBox',
              bb.x - pad + ' ' + (bb.y - pad) + ' ' + (bb.width + pad * 2) + ' ' + (bb.height + pad * 2)
            );
          } catch (e) {
            /* keep the geometric viewBox */
          }
        });
      });
      if (!list.children.length) {
        list.innerHTML =
          '<div class="prop-note" style="margin:12px 6px">' +
          AC.escapeHtml(T('No parts match “{query}”.', { query: query })) +
          '</div>';
      }
      applyI18n(list);
    },

    onPaletteDown(e, type, item) {
      if (e.button !== 0) return;
      if (!e.pointerType) return;
      e.preventDefault();
      item._palettePointer = true;
      const startX = e.clientX,
        startY = e.clientY;
      let ghost = null;
      let moved = false;
      item.classList.add('dragging');
      const def = AC.catalog[type];

      const makeGhost = () => {
        const fake = {
          id: 'ghost',
          type: type,
          x: 0,
          y: 0,
          rot: 0,
          props: AC.deepClone(def.defaults || {}),
        };
        const pad = 8;
        const scale = Math.min(1.4, 150 / Math.max(def.w, def.h));
        const w = Math.round((def.w + pad * 2) * scale);
        const h = Math.round((def.h + pad * 2) * scale);
        const div = document.createElement('div');
        div.className = 'drag-ghost';
        div.innerHTML =
          '<svg width="' +
          w +
          '" height="' +
          h +
          '" viewBox="' +
          -pad +
          ' ' +
          -pad +
          ' ' +
          (def.w + pad * 2) +
          ' ' +
          (def.h + pad * 2) +
          '">' +
          '<g>' +
          def.draw(fake) +
          '</g></svg>';
        document.body.appendChild(div);
        return div;
      };

      const move = (ev) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        moved = true;
        if (!ghost) ghost = makeGhost();
        ghost.style.left = ev.clientX + 'px';
        ghost.style.top = ev.clientY + 'px';
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        item.classList.remove('dragging');
        if (ghost) ghost.remove();
        const rect = this.els.stage.getBoundingClientRect();
        const overStage =
          ev.clientX >= rect.left &&
          ev.clientX <= rect.right &&
          ev.clientY >= rect.top &&
          ev.clientY <= rect.bottom;
        if (!moved) {
          this.canvas.addPart(type);
          this.closeDrawers();
        } else if (overStage) {
          const pt = this.canvas.screenToWorld(ev.clientX, ev.clientY);
          this.canvas.addPart(type, pt);
          this.closeDrawers();
        }
        window.setTimeout(() => {
          item._palettePointer = false;
        }, 0);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
