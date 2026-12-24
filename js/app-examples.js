/* CircuitLab — examples gallery (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  AC.AppExamples = {
    buildExamples() {
      const grid = this.els.exampleGrid;
      grid.innerHTML = '';
      this._exampleThumbs = this._exampleThumbs || {};
      AC.examples.forEach((ex) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'example-card';
        card.setAttribute('data-example', ex.id);
        card.innerHTML =
          '<div class="top"><span class="part-ico">' +
          AC.icon(AC.EXAMPLE_ICONS[ex.id] || 'chip') +
          '</span><span class="badge ' +
          String(ex.badge || '').toLowerCase() +
          '">' +
          AC.escapeHtml(ex.badge || 'Example') +
          '</span></div><h3>' +
          AC.escapeHtml(ex.title) +
          '</h3><p>' +
          AC.escapeHtml(ex.blurb || '') +
          '</p>';
        /* Thumbnail preview of the example's circuit (T6.8), cached. */
        try {
          if (!this._exampleThumbs[ex.id]) {
            const built = ex.build ? ex.build() : null;
            this._exampleThumbs[ex.id] = built ? AC.makeCircuitThumbnail(built) : '';
          }
          const svg = this._exampleThumbs[ex.id];
          if (svg) {
            const thumb = document.createElement('div');
            thumb.className = 'example-thumb';
            thumb.innerHTML = svg;
            card.insertBefore(thumb, card.firstChild);
          }
        } catch (e) {
          /* fall back to the icon-only card */
        }
        card.addEventListener('click', () => this.loadExample(ex.id));
        grid.appendChild(card);
      });
      applyI18n(grid);
    },

    loadExample(id) {
      const result = AC.createExample(id);
      if (!result || !result.project) return;
      if (this.dirty) {
        const ok = global.confirm(
          T('Open this example? The current circuit is saved in the browser but will be replaced.')
        );
        if (!ok) return;
      }
      this.closeModal(this.els.examplesModal);
      this.loadProject(result.project, { fit: true });
      this.toast(T('Loaded “{name}”. Press Run.', { name: T(result.example.title) }));
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
