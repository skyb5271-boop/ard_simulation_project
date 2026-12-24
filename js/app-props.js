/* CircuitLab — properties panel and part editing (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  const applyI18n = (el) => {
    if (AC.i18n && AC.i18n.apply) AC.i18n.apply(el);
  };
  AC.AppProps = {
    /* The single write path for a part property, shared by the Properties tab
       and the quick-edit popover.

       It clamps to the property's own limits, applies the battery-type side
       effect (a cell type fixes the voltage too), redraws the part, re-solves the
       circuit and repaints. Because every edit funnels through here, both ways of
       editing always produce the same result and always refresh immediately. */
    setPartProp(part, key, value) {
      if (!part || !part.props) return false;
      const prop = (AC.partDef(part).props || []).find((p) => p.key === key);
      if (!prop) return false;

      let next = value;
      if (prop.type === 'number' || prop.type === 'range') {
        next = Number(value);
        if (!isFinite(next)) next = prop.min != null ? Number(prop.min) : 0;
        const lo = prop.min != null ? Number(prop.min) : -Infinity;
        const hi = prop.max != null ? Number(prop.max) : Infinity;
        next = AC.clamp(next, lo, hi);
      }
      const prev = part.props[key];
      part.props[key] = next;
      const changed = JSON.stringify(prev) !== JSON.stringify(next);

      /* Picking a cell type also sets the nominal voltage: a CR2032 and two AA
         cells are both "3 V" but differ thirtyfold in internal resistance, so
         one click should give a source that behaves like the cell in your hand. */
      if (key === 'cellType' && part.type === 'battery-9v') {
        const type = AC.BATTERY_TYPES.find((t) => t.key === next);
        if (type && type.emf != null) part.props.voltage = type.emf;
      }

      this.canvas.refreshPart(part);
      if (changed) this.reloadSimOnEdit();
      this.canvas.update();
      this.markDirty();
      return true;
    },

    /* Quick edit: a small popover over the part that was double-clicked.

       The Properties tab is complete but demands three steps for a one-number
       change -- select the part, find the tab, find the field. The three
       settings that actually get adjusted while experimenting are a resistor's
       value, an LED's colour and a battery's type, so those are offered as
       preset chips here. Every change is applied immediately and the circuit
       re-solves, so the effect is visible without any confirm step. */
    openQuickEdit(part, at) {
      const el = this.els.quickEdit;
      if (!el || !part) return;
      const def = AC.partDef(part);
      if (!def || !def.props || !def.props.length) return;

      const groups = [];

      /* Numeric properties (resistance, capacitance, voltage) get the usual
         round values plus a free-entry field, because a breadboard resistor is
         nearly always one of a handful of E-series values. */
      const NUMERIC_PRESETS = {
        value: [100, 220, 470, 1000, 4700, 10000],
        voltage: [1.5, 3, 5, 9, 12],
      };
      def.props.forEach((prop) => {
        if (prop.type !== 'number' && prop.type !== 'range') return;
        const current = part.props[prop.key];
        /* A capacitor's `value` is microfarads, where 100-220-470 is still the
           natural series; a battery's `voltage` is volts. Reuse one table per
           kind of quantity. */
        const presets = NUMERIC_PRESETS[prop.key] || [];
        const chips = presets.map(
          (v) =>
            '<button type="button" class="quickedit-chip' +
            (Number(current) === v ? ' is-active' : '') +
            '" data-qe-set="' +
            prop.key +
            '" data-qe-value="' +
            v +
            '">' +
            AC.escapeHtml(AC.fmtNum(v)) +
            (prop.unit ? ' ' + AC.escapeHtml(prop.unit) : '') +
            '</button>'
        );
        const lo = prop.min != null ? ' min="' + prop.min + '"' : '';
        const hi = prop.max != null ? ' max="' + prop.max + '"' : '';
        /* A standard value list (resistance, capacitance) adds a dropdown of
           the usual parts-catalogue values, the way Tinkercad's inspector does.
           "Custom..." keeps whatever the user typed in the number field below,
           so an unusual value is never silently rounded to a stock one. */
        let selectHtml = '';
        const standard = prop.standard && AC.STANDARD_VALUES ? AC.STANDARD_VALUES[prop.standard] : null;
        if (standard && standard.length) {
          const known = standard.some((v) => Number(v) === Number(current));
          const opts = standard.map(
            (v) =>
              '<option value="' +
              v +
              '"' +
              (Number(v) === Number(current) ? ' selected' : '') +
              '>' +
              AC.escapeHtml(AC.fmtValue(v, prop.unit)) +
              '</option>'
          );
          opts.push('<option value="custom"' + (known ? '' : ' selected') + '>Custom…</option>');
          selectHtml =
            '<div class="quickedit-row"><span class="quickedit-field">' +
            '<select data-qe-select="' +
            prop.key +
            '">' +
            opts.join('') +
            '</select></span></div>';
        }
        groups.push(
          '<div class="quickedit-row">' +
            '<span class="quickedit-label">' +
            AC.escapeHtml(prop.label || prop.key) +
            '</span>' +
            (selectHtml ? '' : chips.join('')) +
            '</div>' +
            selectHtml +
            '<div class="quickedit-row"><span class="quickedit-field">' +
            '<input type="number"' +
            lo +
            hi +
            ' step="any" value="' +
            AC.escapeHtml(String(current == null ? '' : current)) +
            '" data-qe-input="' +
            prop.key +
            '">' +
            '<span class="quickedit-unit">' +
            AC.escapeHtml(prop.unit || '') +
            '</span></span></div>'
        );
      });

      /* LED colour swatches. */
      const colorProp = def.props.find((p) => p.type === 'led-color');
      if (colorProp) {
        const cur = String(part.props.color || 'red');
        const swatches = (AC.LED_COLOR_ORDER || []).map((key) => {
          const spec = AC.ledSpec(key);
          return (
            '<button type="button" class="quickedit-swatch' +
            (cur === key ? ' is-active' : '') +
            '" data-qe-color="' +
            key +
            '" title="' +
            AC.escapeHtml(spec.label) +
            '" style="background:' +
            AC.escapeHtml(spec.hex || spec.fill || '#f00') +
            '"></button>'
          );
        });
        groups.push(
          '<div class="quickedit-row"><span class="quickedit-label">Colour</span>' +
            swatches.join('') +
            '</div>'
        );
      }

      /* Battery cell type: picking one sets both voltage and internal
         resistance, which is the whole point of choosing a cell. */
      const typeProp = def.props.find((p) => p.key === 'cellType');
      if (typeProp && Array.isArray(AC.BATTERY_TYPES)) {
        const cur = String(part.props.cellType || 'custom');
        const chips = AC.BATTERY_TYPES.map(
          (t) =>
            '<button type="button" class="quickedit-chip' +
            (cur === t.key ? ' is-active' : '') +
            '" data-qe-cell="' +
            AC.escapeHtml(t.key) +
            '" title="' +
            AC.escapeHtml(t.label || t.key) +
            '">' +
            AC.escapeHtml(t.short || t.label || t.key) +
            '</button>'
        );
        groups.push(
          '<div class="quickedit-row"><span class="quickedit-label">Battery type</span>' +
            chips.join('') +
            '</div>'
        );
      }

      /* A part with nothing quick to offer (the board, the breadboard) still gets
         a useful response: send the user to the full Properties tab rather than
         leaving a double-click doing apparently nothing. */
      if (!groups.length) {
        if (!this.sideHidden) this.setSideHidden(false);
        this.selectTab('props');
        this.renderProps();
        return;
      }

      el.innerHTML =
        '<div class="quickedit-head">' +
        '<span class="quickedit-title">' +
        AC.escapeHtml(def.name || part.type) +
        '</span>' +
        '<button type="button" class="quickedit-close" data-qe-close="1" aria-label="Close">&times;</button>' +
        '</div>' +
        groups.join('') +
        '<div class="quickedit-foot">' +
        '<button type="button" class="quickedit-more" data-qe-more="1">All properties…</button>' +
        '<span class="quickedit-live" data-qe-live="1"></span>' +
        '</div>';
      applyI18n(el);
      el.hidden = false;
      /* Role and label are attached only while it is on screen: a dialog role on
         a permanently-hidden empty element makes it visible to the accessibility
         tree (and to screenshot tests) for no benefit. */
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', def.name || part.type);
      el.dataset.part = part.id;

      /* Place it beside the click, kept fully on screen. */
      this.placeQuickEdit(el, at);

      this.refreshQuickEditLive(part);
      el.focus();
    },

    /* Place the popover beside the click, kept fully on screen. Shared by the
       part and wire panels so they always behave the same way. */
    placeQuickEdit(el, at) {
      const pad = 8;
      const rect = el.getBoundingClientRect();
      let x = (at && at.clientX ? at.clientX : window.innerWidth / 2) + 12;
      let y = (at && at.clientY ? at.clientY : window.innerHeight / 2) + 12;
      if (x + rect.width > window.innerWidth - pad) x = window.innerWidth - rect.width - pad;
      if (y + rect.height > window.innerHeight - pad) y = window.innerHeight - rect.height - pad;
      el.style.left = Math.max(pad, x) + 'px';
      el.style.top = Math.max(pad, y) + 'px';
    },

    /* Compact settings for a WIRE: colour and thickness, the two things that get
       adjusted to keep a busy board readable. Every control applies immediately,
       the same as the part panel, so the wire can be judged in place.

       The colour chips mirror the Properties panel's named swatches. That panel
       grew labelled chips because unlabelled dots made choosing a colour trial
       and error, and repeating that mistake here would just reintroduce it. */
    openWireQuickEdit(wire, at) {
      const el = this.els.quickEdit;
      if (!el || !wire) return;

      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const net = nets.netOf(wire.a.part, wire.a.pin);
      const autoColor = AC.wireColorFor(net);
      const current = wire.color || '';
      const presets = AC.WIRE_COLOR_PRESETS || [];

      const chip = (value, label, swatch, isActive) =>
        '<button type="button" class="quickedit-chip' +
        (isActive ? ' is-active' : '') +
        '" data-qe-wire-color="' +
        AC.escapeAttr(value) +
        '" title="' +
        AC.escapeAttr(label) +
        '">' +
        (swatch
          ? '<span class="quickedit-wire-dot" style="background:' + AC.escapeAttr(swatch) + '"></span>'
          : '') +
        AC.escapeHtml(label) +
        '</button>';

      const colorChips = [chip('', 'Auto', autoColor || null, !current)]
        .concat(
          presets.map((p) =>
            chip(
              p.color || p.value,
              p.name || p.label || 'Colour',
              p.color || p.value,
              current && (p.color || p.value) === current
            )
          )
        )
        .join('');

      const width = AC.wireWidth(wire);
      const widthPct = Math.round(
        ((width - AC.WIRE_THICKNESS_MIN) / (AC.WIRE_THICKNESS_MAX - AC.WIRE_THICKNESS_MIN)) * 100
      );

      el.innerHTML =
        '<div class="quickedit-head">' +
        '<span class="quickedit-title">Wire</span>' +
        '<button type="button" class="quickedit-close" data-qe-close="1" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="quickedit-row"><span class="quickedit-label">Colour</span></div>' +
        '<div class="quickedit-row quickedit-wire-colors">' +
        colorChips +
        '</div>' +
        '<div class="quickedit-row"><span class="quickedit-label">Thickness</span></div>' +
        '<div class="quickedit-field">' +
        '<input type="range" data-qe-wire-width min="' +
        AC.WIRE_THICKNESS_MIN +
        '" max="' +
        AC.WIRE_THICKNESS_MAX +
        '" step="0.1" value="' +
        width +
        '" aria-label="Wire thickness">' +
        '<span class="quickedit-unit" data-qe-wire-width-label>' +
        AC.escapeHtml(this.wireThicknessLabel(wire)) +
        '</span>' +
        '</div>' +
        '<div class="quickedit-foot">' +
        '<button type="button" class="quickedit-more" data-qe-more="1">All properties…</button>' +
        '<button type="button" class="quickedit-more" data-qe-wire-delete="1">Delete wire</button>' +
        '</div>';

      applyI18n(el);
      el.hidden = false;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Wire');
      el.dataset.part = '';
      el.dataset.wire = wire.id;
      this.placeQuickEdit(el, at);
      el.focus();
    },

    /* Keep the popover's live readout current while the simulation runs, and
       close it if the part it belongs to has been deleted. */
    refreshQuickEdit() {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      /* A wire popover has no live readout to update, so it is left alone. It
         still has to be closed if its wire was deleted. */
      if (el.dataset.wire) {
        if (!this.project.wires.some((w) => w.id === el.dataset.wire)) this.closeQuickEdit();
        return;
      }
      const part = this.project.parts.find((p) => p.id === el.dataset.part);
      if (!part) {
        this.closeQuickEdit();
        return;
      }
      this.refreshQuickEditLive(part);
    },

    /* Show the part's own reading inside the popover, so the effect of a change
       can be judged without looking anywhere else. */
    /* Keep the standard-value dropdown honest while the user types: a value
       from the list selects its own entry, anything else selects "Custom…" so
       the field and the dropdown never contradict each other. */
    syncQuickEditSelect(part, key, value) {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      const sel = el.querySelector('[data-qe-select="' + key + '"]');
      if (!sel) return;
      const match = Array.from(sel.options).find(
        (o) => o.value !== 'custom' && Number(o.value) === Number(value)
      );
      sel.value = match ? match.value : 'custom';
    },

    refreshQuickEditLive(part) {
      const el = this.els.quickEdit;
      if (!el || el.hidden) return;
      const slot = el.querySelector('[data-qe-live]');
      if (!slot || !this.sim || !part) return;
      let text = '';
      try {
        const st = this.sim.states()[part.id] || {};
        if (st.meter) {
          text = st.meter.display + (st.meter.unit ? ' ' + st.meter.unit : '');
        } else if (typeof st.current === 'number' && part.type !== 'battery-9v') {
          const a = Math.abs(st.current);
          text =
            a >= 1
              ? a.toFixed(2) + ' A'
              : a >= 1e-3
                ? (a * 1000).toFixed(1) + ' mA'
                : (a * 1e6).toFixed(0) + ' µA';
        } else if (typeof st.volts === 'number' && part.type === 'capacitor') {
          text = st.volts.toFixed(2) + ' V';
        } else if (typeof st.current === 'number') {
          text = Math.abs(st.current).toFixed(2) + ' A';
        }
      } catch (e) {
        text = '';
      }
      slot.textContent = text;
    },

    closeQuickEdit() {
      const el = this.els.quickEdit;
      if (el) {
        el.hidden = true;
        el.innerHTML = '';
        el.dataset.part = '';
        el.dataset.wire = '';
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
      }
    },

    /* One click on a chip writes the property and re-solves. This deliberately
       reuses `setPropValue` so the quick popover and the Properties tab can
       never drift apart in behaviour. */
    onQuickEditClick(e) {
      const el = this.els.quickEdit;
      if (!el) return;
      const t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      if (t.getAttribute('data-qe-close') === '1') {
        this.closeQuickEdit();
        return;
      }
      if (t.getAttribute('data-qe-more') === '1') {
        this.closeQuickEdit();
        this.selectTab('props');
        if (!this.sideHidden) this.setSideHidden(false);
        this.renderProps();
        return;
      }

      /* Wire controls live on their own path: the panel is addressed by
         `dataset.wire`, not by a part id. */
      if (el.dataset.wire) {
        const wire = this.project.wires.find((w) => w.id === el.dataset.wire);
        if (!wire) {
          this.closeQuickEdit();
          return;
        }
        if (t.getAttribute('data-qe-wire-delete') === '1') {
          this.project.wires = this.project.wires.filter((w) => w.id !== wire.id);
          this.closeQuickEdit();
          this.canvas.select(null);
          this.canvas.renderWires();
          this.markDirty();
          this.commit();
          this.toast('Wire deleted.');
          return;
        }
        const setColor = t.getAttribute('data-qe-wire-color');
        if (setColor !== null) {
          /* An empty value means Auto: clear the override and let the colour
             follow the net again. */
          wire.color = setColor ? setColor.toLowerCase() : '';
          this.canvas.renderWires();
          this.markDirty();
          this.commit();
          this.openWireQuickEdit(wire, {
            clientX: t.getBoundingClientRect().left,
            clientY: t.getBoundingClientRect().top,
          });
        }
        return;
      }

      const part = this.project.parts.find((p) => p.id === el.dataset.part);
      if (!part) return;

      const color = t.getAttribute('data-qe-color');
      if (color) {
        this.setPartProp(part, 'color', color);
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
        return;
      }
      const cell = t.getAttribute('data-qe-cell');
      if (cell) {
        this.setPartProp(part, 'cellType', cell);
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
        return;
      }
      const key = t.getAttribute('data-qe-set');
      if (key) {
        this.setPartProp(part, key, Number(t.getAttribute('data-qe-value')));
        this.openQuickEdit(part, {
          clientX: t.getBoundingClientRect().left,
          clientY: t.getBoundingClientRect().top,
        });
      }
    },

    renderProps() {
      const body = this.els.propsBody;
      if (!body) return;
      const info = this.canvas ? this.canvas.selectionInfo() : null;
      if (!info) {
        body.innerHTML = `
          <div class="overview-block">
            <h4>${AC.icon('bolt')} Quick start</h4>
            <p>Drag parts from the library onto the canvas. Drag from one pin to another to draw a wire,
            or click one pin and then another, then press <b>Run</b> to execute the sketch.</p>
          </div>
          <div class="overview-block">
            <h4>${AC.icon('board')} Breadboard</h4>
            <p>Columns connect five holes vertically. The + and − rails run horizontally and are
            continuous power buses, so one jumper powers a whole rail.</p>
          </div>
          <div class="overview-block">
            <h4>${AC.icon('sliders')} Make it interactive</h4>
            <p>Select a pushbutton and press its cap, or select a sensor and move its slider to change
            the readings while the sketch runs.</p>
          </div>
          <div class="props-empty">
            ${AC.icon('sliders')}
            <h4>Nothing selected</h4>
            <p>Select a part or a wire to see its properties, pins and actions here. Tip: press <b>R</b> to rotate, <b>H</b> to flip horizontal, <b>Shift+H</b> to flip vertical.</p>
          </div>`;
        applyI18n(body);
        return;
      }
      if (info.kind === 'wire') {
        this.renderWireProps(body, info.wire);
        return;
      }
      this.renderPartProps(body, info.part);
    },

    /* Wire colour chooser.

       This used to be a row of twelve 23 px dots with no labels. Choosing a
       colour meant hovering dot after dot, reading tooltips, clicking, looking
       at the wire, and repeating until you happened to land on the one you
       wanted -- exactly the trial-and-error that made the panel tiring. The
       swatches are now larger and named, so the colour you are picking is
       readable before you commit, and the custom-colour entry is a real visible
       control with a hex field rather than an invisible overlay on a dot. */
    wireThicknessLabel(wire) {
      const w = AC.wireWidth(wire);
      /* A plain multiplier means nothing on its own, so it is described the way
         a person would: how thick the line looks next to the default. */
      if (Math.abs(w - 1) < 0.05) return 'Normal';
      if (w < 0.75) return 'Thin';
      if (w < 1) return 'Slightly thin';
      if (w < 1.6) return 'Slightly thick';
      return 'Thick';
    },

    wireColorPickerHtml(wire, current) {
      const presets = AC.WIRE_COLOR_PRESETS || [];
      const used = wire.color || '';
      const swatches = presets
        .map((preset) => {
          const on = used === preset.color;
          return (
            '<button type="button" class="wc-swatch' +
            (on ? ' active' : '') +
            '" data-action="wire-color" data-color="' +
            preset.color +
            '" style="--dot:' +
            preset.color +
            '" title="' +
            preset.label +
            '" aria-pressed="' +
            (on ? 'true' : 'false') +
            '">' +
            '<span class="wc-chip"></span>' +
            '<span class="wc-name">' +
            preset.label +
            '</span>' +
            '</button>'
          );
        })
        .join('');
      return (
        '<div class="wc-colors">' +
        '<button type="button" class="wc-swatch auto' +
        (used ? '' : ' active') +
        '" data-action="wire-color" data-color="" aria-pressed="' +
        (used ? 'false' : 'true') +
        '">' +
        '<span class="wc-chip auto-chip"></span>' +
        '<span class="wc-name">Auto</span>' +
        '</button>' +
        swatches +
        '</div>' +
        /* Always-visible custom picker. The old one hid the native input behind
           the dot, so the only way to reach it was to guess that the last dot
           was different. Here the colour well shows the current colour and the
           hex box can be typed into directly. */
        '<div class="wire-custom">' +
        '<label class="wire-custom-well" style="--dot:' +
        current +
        '">' +
        '<input type="color" data-wire-key="color" value="' +
        current +
        '" aria-label="Pick any wire colour">' +
        '</label>' +
        '<input class="wire-hex" type="text" spellcheck="false" data-wire-key="color-hex" value="' +
        current +
        '" aria-label="Wire colour hex value" maxlength="7">' +
        '<span class="wire-custom-label">Custom</span>' +
        '</div>'
      );
    },

    renderWireProps(body, wire) {
      if (!wire) {
        this.renderProps();
        return;
      }
      const partA = this.project.parts.find((p) => p.id === wire.a.part);
      const partB = this.project.parts.find((p) => p.id === wire.b.part);
      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const net = nets.netOf(wire.a.part, wire.a.pin);
      const autoColor = AC.wireColorFor(net);
      const color = wire.color || autoColor;
      const nameOf = (part, pinId) => {
        if (!part) return pinId;
        const def = AC.partDef(part);
        const pin = AC.pinDef(part, pinId);
        return def.name + (pin && pin.label ? ' · ' + pin.label : '');
      };
      body.innerHTML = `
        <div class="prop-head">
          <div class="part-ico">${AC.icon('wire')}</div>
          <div class="prop-title">
            <h3>Wire</h3>
            <p>${AC.escapeHtml(net && net.label ? net.label : 'Signal connection')}</p>
          </div>
          <button class="prop-close" data-action="deselect" aria-label="Deselect">${AC.icon('close')}</button>
        </div>
        <div class="prop-group">
          <div class="prop-label">Connection</div>
          <div class="pin-list">
            <div class="pin-row"><span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(nameOf(partA, wire.a.pin))}</b></div>
            <div class="pin-row"><span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(nameOf(partB, wire.b.pin))}</b></div>
          </div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Colour</div>
          ${this.wireColorPickerHtml(wire, color)}
          <div class="prop-note">Automatic picks red for 5 V, black for GND and a distinct colour for signals.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Thickness
            <span class="value" data-value-for="thickness"
              >${this.wireThicknessLabel(wire)}</span></div>
          <input type="range" data-wire-key="thickness"
            min="${AC.WIRE_THICKNESS_MIN}" max="${AC.WIRE_THICKNESS_MAX}" step="0.1"
            value="${AC.wireWidth(wire)}">
          <div class="prop-note">Thicker wires show up against a busy board; thinner ones
          keep a dense layout readable.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Shape</div>
          <div class="prop-actions">
            <button class="btn ${AC.wireStyle(wire) === 'straight' ? '' : 'soft'}" data-action="wire-style" data-style="straight">Direct lines</button>
            <button class="btn ${AC.wireStyle(wire) === 'elbow' ? '' : 'soft'}" data-action="wire-style" data-style="elbow">Right angles</button>
          </div>
          <div class="prop-note">${
            AC.wireStyle(wire) === 'straight'
              ? 'Direct lines: the wire runs straight between the pins and the points you clicked, so a leg can be diagonal.'
              : 'Right angles: one 90° bend per pair of points, with a minimum gap between turns.'
          }</div>
          ${
            AC.wireStyle(wire) === 'elbow'
              ? `<div class="prop-actions"><button class="btn wide soft" data-action="rotate">${AC.icon('rotate')} Rotate bend 90°</button></div>`
              : ''
          }
        </div>
        <div class="prop-actions">
          <button class="btn wide danger" data-action="delete-wire">${AC.icon('trash')} Delete wire</button>
        </div>`;
      applyI18n(body);
    },

    renderPartProps(body, part) {
      if (!part) {
        this.renderProps();
        return;
      }
      const def = AC.partDef(part);
      const nets = this.sim ? this.sim.nets : AC.buildNets(this.project);
      const connectedPins = def.pins.filter((pin) => {
        const net = nets.netOf(part.id, pin.id);
        return net && net.terminals.length > 1;
      });
      const pins = def.pins.length > 24 ? connectedPins : def.pins;

      let propHtml = '';
      (def.props || []).forEach((prop) => {
        const value =
          part.props && part.props[prop.key] != null ? part.props[prop.key] : def.defaults[prop.key];
        if (prop.type === 'range') {
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}
                <span class="value" data-value-for="${prop.key}">${AC.escapeHtml(String(value))}${prop.unit ? ' ' + prop.unit : ''}</span>
              </div>
              <input type="range" data-key="${prop.key}" min="${prop.min == null ? 0 : prop.min}"
                max="${prop.max == null ? 100 : prop.max}" step="${prop.step || 1}" value="${value}">
            </div>`;
        } else if (prop.type === 'select') {
          const options = (prop.options || [])
            .map(
              (o) =>
                `<option value="${AC.escapeAttr(o[0])}"${String(o[0]) === String(value) ? ' selected' : ''}>` +
                AC.escapeHtml(o[1]) +
                '</option>'
            )
            .join('');
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}</div>
              <div class="prop-row"><select data-key="${prop.key}">${options}</select></div>
            </div>`;
        } else if (prop.type === 'led-color') {
          propHtml += this.ledColorPropsHtml(part, prop, value);
        } else {
          const presets =
            prop.presets && prop.presets.length
              ? '<div class="prop-presets">' +
                prop.presets
                  .map(
                    (v) =>
                      '<button type="button" class="prop-preset' +
                      (String(v) === String(value) ? ' active' : '') +
                      '" data-action="prop-preset" data-key="' +
                      prop.key +
                      '" data-value="' +
                      AC.escapeAttr(v) +
                      '">' +
                      AC.escapeHtml(String(v)) +
                      AC.escapeHtml(prop.unit || '') +
                      '</button>'
                  )
                  .join('') +
                '</div>'
              : '';
          /* A standard value list adds the same parts-catalogue dropdown the
             compact inspector shows, so the two editors offer identical
             choices rather than drifting apart. */
          let standardSelect = '';
          const stdList = prop.standard && AC.STANDARD_VALUES ? AC.STANDARD_VALUES[prop.standard] : null;
          if (stdList && stdList.length) {
            const known = stdList.some((v) => Number(v) === Number(value));
            const opts = stdList.map(
              (v) =>
                '<option value="' +
                v +
                '"' +
                (Number(v) === Number(value) ? ' selected' : '') +
                '>' +
                AC.escapeHtml(AC.fmtValue(v, prop.unit)) +
                '</option>'
            );
            opts.push('<option value="custom"' + (known ? '' : ' selected') + '>Custom…</option>');
            standardSelect =
              '<div class="prop-row"><select data-standard="' +
              prop.key +
              '">' +
              opts.join('') +
              '</select></div>';
          }
          propHtml += `
            <div class="prop-group">
              <div class="prop-label">${AC.escapeHtml(prop.label)}</div>
              ${standardSelect}
              <div class="prop-row">
                <input type="number" data-key="${prop.key}" value="${value}"
                  min="${prop.min == null ? '' : prop.min}" max="${prop.max == null ? '' : prop.max}"
                  step="${prop.step || 1}">
                <span class="prop-unit">${AC.escapeHtml(prop.unit || '')}</span>
              </div>
              ${presets}
            </div>`;
        }
      });

      /* Live read-only readouts a part computes from its own settings.

         The battery uses this to show its INTERNAL RESISTANCE, because that is
         the number that decides whether a source can burn an LED or collapse
         into a short, and it is otherwise invisible: it lives only inside
         AC.batteryResistance(). Four different 3 V sources differ by more than
         an order of magnitude here, so the value has to be on screen. */
      if (typeof def.readout === 'function') {
        let rows = [];
        try {
          rows = def.readout(part) || [];
        } catch (e) {
          rows = [];
        }
        if (rows.length) {
          propHtml += `
            <div class="prop-group">
              ${rows
                .map(
                  (r) =>
                    `<div class="prop-note"><b>${AC.escapeHtml(r.label)}:</b> ${AC.escapeHtml(
                      String(r.value)
                    )}</div>`
                )
                .join('')}
            </div>`;
        }
      }

      let pinsHtml = '';
      if (pins.length) {
        pinsHtml = pins
          .map((pin) => {
            const net = nets.netOf(part.id, pin.id);
            const color = net && net.terminals.length > 1 ? AC.wireColorFor(net) : '#cbd5e1';
            let label = 'not connected';
            if (net && net.terminals.length > 1) {
              if (net.kind === 'power') label = '5V rail';
              else if (net.kind === 'ground') label = 'GND rail';
              else label = net.terminals.length + ' pins';
            }
            return `<div class="pin-row${net && net.terminals.length > 1 ? ' connected' : ''}">
              <span class="swatch" style="background:${color}"></span>
              <b>${AC.escapeHtml(pin.label || pin.id)}</b>
              <span>${AC.escapeHtml(label)}</span>
            </div>`;
          })
          .join('');
        if (def.pins.length > 24) {
          pinsHtml += `<div class="prop-note" style="margin-top:6px">Showing ${pins.length} connected pin${
            pins.length === 1 ? '' : 's'
          }.</div>`;
        }
      } else {
        pinsHtml =
          '<div class="prop-note">No pins connected yet. Drag from a pin, or click it, to start a wire.</div>';
      }

      const isBoard = part.type === 'breadboard' || part.type === 'arduino-uno';
      const orient = !isBoard
        ? `
          <div class="prop-group">
            <div class="prop-label">Orientation</div>
            <div class="prop-actions">
              <button class="btn" data-action="rotate">${AC.icon('rotate')} Rotate 90°</button>
              <button class="btn" data-action="flip-x">${AC.icon('flip')} Flip H</button>
              <button class="btn" data-action="flip-y">${AC.icon('flip')} Flip V</button>
              <button class="btn" data-action="reset-orientation">Reset</button>
            </div>
            <div class="prop-note">Rotation: ${part.rot || 0}° · Flip: ${part.flipX ? 'X' : '-'}${part.flipY ? ' Y' : ''} · Keys: R, H, Shift+H.</div>
          </div>`
        : '';
      const actions = `
        <div class="prop-actions">
          ${isBoard ? '' : `<button class="btn" data-action="duplicate">${AC.icon('copy')} Duplicate</button>`}
          <button class="btn ${isBoard ? 'wide ' : ''}danger" data-action="delete">${AC.icon('trash')} Delete part</button>
        </div>`;

      let extra = '';
      if (part.type === 'button') {
        extra = `
          <div class="prop-group">
            <div class="prop-label">Momentary press</div>
            <div class="prop-actions">
              <button class="btn wide soft" data-action="press-hold">Hold to press</button>
              <button class="btn wide" data-action="toggle-press">${
                part.props && part.props.pressed ? 'Release (toggle)' : 'Hold (toggle)'
              }</button>
            </div>
          </div>`;
      } else if (part.type === 'multimeter') {
        extra = this.meterPropsHtml(part);
      }

      const category = (AC.CATEGORIES.find((c) => c.id === def.category) || {}).label || def.category;
      const categoryLabel = T(category);
      const pinCount =
        def.pins.length === 1 ? T('{n} pin', { n: def.pins.length }) : T('{n} pins', { n: def.pins.length });
      body.innerHTML = `
        <div class="prop-head">
          <div class="part-ico">${AC.icon(def.icon || 'chip')}</div>
          <div class="prop-title">
            <h3>${AC.escapeHtml(T(def.name))}</h3>
            <p>${AC.escapeHtml(categoryLabel)} - ${AC.escapeHtml(pinCount)}
              ${part.rot || part.flipX || part.flipY ? ` · R ${part.rot || 0}°${part.flipX ? ' · flip X' : ''}${part.flipY ? ' · flip Y' : ''}` : ''}</p>
          </div>
          <button class="prop-close" data-action="deselect" aria-label="Deselect">${AC.icon('close')}</button>
        </div>
        ${propHtml}
        ${this.liveReadingHtml(part)}
        ${extra}
        <div class="prop-group">
          <div class="prop-label">Pins</div>
          <div class="pin-list">${pinsHtml}</div>
        </div>
        ${actions}
        <div class="prop-note"><b>Tip:</b> drag from a pin to another, or click a pin then a second pin,
        to connect them. Click a wire to select it.</div>`;
      applyI18n(body);
    },

    meterPropsHtml(part) {
      const mode = (part.props && part.props.mode) || 'voltage';
      const label = mode === 'current' ? 'DC AMPS' : mode === 'resistance' ? 'OHMS' : 'DC VOLTS';
      return `
        <div class="prop-group meter-readout">
          <div class="prop-label">Display
            <span class="value" data-role="prop-meter-mode">${label}</span>
          </div>
          <div class="meter-lcd">
            <b data-role="prop-meter-value">---</b>
            <span data-role="prop-meter-unit"></span>
          </div>
          <div class="prop-note" data-role="prop-meter-note">Connect the black lead to COM and the red lead to VΩA.</div>
        </div>`;
    },

    /* A small "live" block in the properties panel that shows what the selected
       part is actually doing right now (current, brightness, voltage, board
       budgets). Reads the simulator's latest state so it updates as the sketch
       runs. Hidden for parts that have nothing to report. */
    liveReadingHtml(part) {
      if (!part) return '';
      const states = this.canvas && this.canvas.lastStates;
      const st = states && states[part.id];
      if (!st) return '';
      const rows = [];
      const add = (label, value, cls) => {
        rows.push(
          '<div class="live-row' +
            (cls ? ' ' + cls : '') +
            '"><span>' +
            label +
            '</span><b>' +
            value +
            '</b></div>'
        );
      };

      if (st.current != null && !st.burned) {
        const mA = st.current * 1000;
        const txt = mA >= 1000 ? (mA / 1000).toFixed(2) + ' A' : mA.toFixed(mA < 10 ? 1 : 0) + ' mA';
        add('Current', txt);
      }
      if (st.led != null && !st.burned) {
        add('Brightness', Math.round(st.led * 100) + '%');
      }
      if (st.burned) {
        rows.push('<div class="live-row live-bad"><span>State</span><b>Burned out</b></div>');
      }
      if (st.voltage != null) add('Voltage', st.voltage.toFixed(2) + ' V');
      if (st.meter && st.meter.display != null) {
        add('Reading', AC.escapeHtml(String(st.meter.display)) + ' ' + AC.escapeHtml(st.meter.unit || ''));
      }
      /* Board: show the two current budgets so the panel is useful when the Uno
         itself is selected. */
      if (part.type === 'arduino-uno' && st.warning) {
        rows.push(
          '<div class="live-row live-bad"><span>Board</span><b>' + AC.escapeHtml(st.warning) + '</b></div>'
        );
      }
      if (!rows.length) return '';
      return (
        '<div class="prop-group live-group"><div class="prop-label">Live</div>' + rows.join('') + '</div>'
      );
    },

    /* Update only the "Live" block so the running sketch's readings stay fresh
       without re-rendering the whole panel (which would steal input focus). */
    refreshLiveReading() {
      const body = this.els.propsBody;
      if (!body) return;
      const part = this.canvas && this.canvas.selectedPart();
      if (!part) return;
      const group = body.querySelector('.live-group');
      const html = this.liveReadingHtml(part);
      if (!html) {
        if (group) group.remove();
        return;
      }
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const fresh = tmp.firstElementChild;
      if (!fresh) return;
      if (group) {
        group.innerHTML = fresh.innerHTML;
        applyI18n(group);
      } else {
        /* The part was selected before its first state existed; insert the block
           right after the header so the panel fills in once the sketch runs. */
        const head = body.querySelector('.prop-head');
        if (head && head.nextSibling) body.insertBefore(fresh, head.nextSibling);
        else body.appendChild(fresh);
      }
    },

    updateMeterProps() {
      const body = this.els.propsBody;
      if (!body) return;
      const valueEl = body.querySelector('[data-role="prop-meter-value"]');
      if (!valueEl) return;
      const part = this.canvas && this.canvas.selectedPart();
      const states = this.canvas && this.canvas.lastStates;
      const meter = part && states && states[part.id] && states[part.id].meter;
      if (!meter) return;
      valueEl.textContent = meter.display;
      valueEl.classList.toggle('overload', !!meter.overload);
      const unitEl = body.querySelector('[data-role="prop-meter-unit"]');
      if (unitEl) unitEl.textContent = meter.unit || '';
      const modeEl = body.querySelector('[data-role="prop-meter-mode"]');
      if (modeEl) {
        modeEl.textContent =
          meter.mode === 'current' ? 'DC AMPS' : meter.mode === 'resistance' ? 'OHMS' : 'DC VOLTS';
      }
      const noteEl = body.querySelector('[data-role="prop-meter-note"]');
      if (noteEl) {
        noteEl.textContent =
          meter.warning ||
          (meter.mode === 'current'
            ? 'The meter must be wired in series with the load.'
            : meter.mode === 'resistance'
              ? 'Remove power, then measure across the component.'
              : 'The meter is wired in parallel with the points being measured.');
        noteEl.classList.toggle('warn', !!meter.warning);
      }
    },

    ledColorPropsHtml(part, prop, value) {
      const spec = AC.ledSpec(value);
      const labels = AC.ledSpecLabels(spec);
      const hex = spec.hex || '#ff2d2d';
      const currentKey = String(value || 'red').toLowerCase();
      const swatches = (AC.LED_COLOR_ORDER || Object.keys(AC.LED_COLORS || {}))
        .map((key) => {
          const c = AC.LED_COLORS[key];
          if (!c) return '';
          const active = currentKey === key ? ' active' : '';
          return (
            '<button type="button" class="color-dot led-swatch' +
            active +
            '" style="--dot:' +
            (c.hex || c.tint) +
            '" data-action="led-color" data-color="' +
            key +
            '" title="' +
            AC.escapeHtml(c.label) +
            '" aria-label="' +
            AC.escapeHtml(c.label) +
            '"></button>'
          );
        })
        .join('');
      return `
        <div class="prop-group">
          <div class="prop-label">${AC.escapeHtml(prop.label)}
            <span class="value">${AC.escapeHtml(spec.label)}</span>
          </div>
          <div class="wire-colors led-colors">
            ${swatches}
            <label class="color-dot custom${spec.custom ? ' active' : ''}" title="Custom colour" style="--dot:${hex}">
              <input type="color" data-key="${prop.key}" data-led-custom="1" value="${hex}" aria-label="Custom LED colour">
            </label>
          </div>
          <div class="led-custom-controls">
            <input type="range" class="led-hue" min="0" max="360" step="1"
              data-led-hue="1" style="--led-hue:${hex}" value="${Math.round(AC.hueOf(spec.hex || '#ff2d2d'))}" aria-label="LED hue">
            <input type="text" class="led-hex" inputmode="text" spellcheck="false"
              data-led-hex="1" maxlength="7" value="${hex}" aria-label="LED colour hex code">
          </div>
          <div class="prop-note">Pick a standard colour or dial in a custom hue. Electrical values follow the colour, the same way Tinkercad maps LED colour to Vf and wavelength.</div>
        </div>
        <div class="prop-group">
          <div class="prop-label">Electrical</div>
          <div class="led-elec">
            <div class="led-elec-row"><span>Forward voltage</span><b data-led-row="vf">${AC.escapeHtml(labels.vf)}</b></div>
            <div class="led-elec-row"><span>Wavelength</span><b data-led-row="wavelength">${AC.escapeHtml(labels.wavelength)}</b></div>
            <div class="led-elec-row"><span>Max current</span><b data-led-row="maxCurrent">${AC.escapeHtml(labels.maxCurrent)}</b></div>
          </div>
        </div>`;
    },

    updateLedElecLabels(part) {
      const body = this.els.propsBody;
      if (!body || !part) return;
      const spec = AC.ledSpec(part.props && part.props.color);
      const labels = AC.ledSpecLabels(spec);
      const setRow = (key, text) => {
        const el = body.querySelector('[data-led-row="' + key + '"]');
        if (el) el.textContent = text;
      };
      setRow('vf', labels.vf);
      setRow('wavelength', labels.wavelength);
      setRow('maxCurrent', labels.maxCurrent);
      const custom = body.querySelector('.led-colors .color-dot.custom');
      if (custom && spec.hex) {
        custom.style.setProperty('--dot', spec.hex);
        custom.classList.toggle('active', !!spec.custom);
      }
      const picker = body.querySelector('.led-colors input[type="color"]');
      if (picker && spec.hex && picker.value.toLowerCase() !== spec.hex.toLowerCase())
        picker.value = spec.hex;
      const hexField = body.querySelector('[data-led-hex]');
      if (hexField && document.activeElement !== hexField) hexField.value = spec.hex;
      const hue = body.querySelector('[data-led-hue]');
      if (hue && document.activeElement !== hue) {
        hue.value = String(Math.round(AC.hueOf(spec.hex || '#ff2d2d')));
        hue.style.setProperty('--led-hue', spec.hex || '#ff2d2d');
      }
      body.querySelectorAll('.led-colors .led-swatch').forEach((dot) => {
        dot.classList.toggle(
          'active',
          !spec.custom && dot.getAttribute('data-color') === (part.props && part.props.color)
        );
      });
    },

    onPropInput(e) {
      const target = e.target;
      if (!target || !target.getAttribute) return;
      const wireKey = target.getAttribute('data-wire-key');
      if (wireKey) {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        if (wireKey === 'color') {
          info.wire.color = target.value;
          this.canvas.renderWires();
          this.markDirty();
        } else if (wireKey === 'color-hex') {
          /* Typed hex. Only apply once it is a complete 6-digit value, so the
             wire does not jump to black on every keystroke while the user is
             still typing. */
          const hex = String(target.value || '').trim();
          if (/^#?[0-9a-fA-F]{6}$/.test(hex)) {
            const norm = hex.charAt(0) === '#' ? hex : '#' + hex;
            info.wire.color = norm.toLowerCase();
            this.canvas.renderWires();
            this.markDirty();
            const well = this.els.propsBody && this.els.propsBody.querySelector('.wire-custom-well');
            if (well) {
              well.style.setProperty('--dot', norm);
              const native = well.querySelector('input[type="color"]');
              if (native) native.value = norm;
            }
          }
        } else if (wireKey === 'thickness') {
          /* Live while dragging the slider: the wire is redrawn on every step so
             the weight is judged against the board rather than guessed. */
          info.wire.thickness = AC.clamp(Number(target.value), AC.WIRE_THICKNESS_MIN, AC.WIRE_THICKNESS_MAX);
          this.canvas.renderWires();
          this.markDirty();
          const thickLabel =
            this.els.propsBody && this.els.propsBody.querySelector('[data-value-for="thickness"]');
          if (thickLabel) thickLabel.textContent = T(this.wireThicknessLabel(info.wire));
        }
        return;
      }
      const key = target.getAttribute('data-key');
      /* LED custom hue slider and hex field share the colour property. */
      if (target.getAttribute('data-led-hue') === '1') {
        const part0 = this.canvas.selectedPart();
        if (!part0 || part0.type !== 'led') return;
        const hue = AC.clamp(Number(target.value) || 0, 0, 360);
        const hex = AC.hslToHex(hue, 1, 0.5);
        part0.props.color = hex;
        this.updateLedElecLabels(part0);
        const title0 = this.els.propsBody.querySelector('.prop-label .value');
        if (title0) title0.textContent = T(AC.ledSpec(hex).label);
        this.canvas.refreshPart(part0);
        this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        return;
      }
      if (target.getAttribute('data-led-hex') === '1') {
        const part1 = this.canvas.selectedPart();
        if (!part1 || part1.type !== 'led') return;
        const raw = String(target.value || '')
          .trim()
          .toLowerCase();
        if (!/^#?[0-9a-f]{6}$/.test(raw) && !/^#?[0-9a-f]{3}$/.test(raw)) return;
        const hex = raw.charAt(0) === '#' ? raw : '#' + raw;
        const specHex = AC.ledSpec(hex);
        part1.props.color = specHex.custom ? hex : String(part1.props.color || 'red');
        this.updateLedElecLabels(part1);
        const title1 = this.els.propsBody.querySelector('.prop-label .value');
        if (title1) title1.textContent = T(specHex.label);
        this.canvas.refreshPart(part1);
        this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        return;
      }
      if (!key) return;
      const part = this.canvas.selectedPart();
      if (!part) return;
      const prop = (AC.partDef(part).props || []).find((p) => p.key === key);
      if (!prop) return;
      let value = target.value;
      if (prop.type === 'number' || prop.type === 'range') {
        if (target.value === '') return;
        value = Number(value);
        if (!isFinite(value)) value = prop.min != null ? Number(prop.min) : 0;
        const lo = prop.min != null ? Number(prop.min) : -Infinity;
        const hi = prop.max != null ? Number(prop.max) : Infinity;
        value = AC.clamp(value, lo, hi);
        /* A number input happily accepts text beyond its max attribute;
           pull the field back so the circuit can never be given an
           impossible value such as a 24 V "9 V" battery. */
        if (String(target.value) !== String(value)) target.value = String(value);
      }
      if (target.getAttribute('data-led-custom') === '1') value = String(value).toLowerCase();
      const prevValue = part.props[key];
      part.props[key] = value;
      const valueChanged = JSON.stringify(prevValue) !== JSON.stringify(value);
      /* Choosing a battery type sets its nominal voltage too.

         A CR2032 and a pair of AA cells are both "3 V", but they differ by a
         factor of thirty in internal resistance, and that difference is the whole
         point of picking a cell type. Setting the voltage alongside the type
         keeps the two describing the same physical object, so one click gives a
         source that behaves like the battery in your hand. Picking "Custom"
         leaves whatever voltage is already set. */
      if (key === 'cellType' && part.type === 'battery-9v') {
        const type = AC.BATTERY_TYPES.find((t) => t.key === value);
        if (type && type.emf != null) {
          part.props.voltage = type.emf;
          const voltInput = this.els.propsBody.querySelector('[data-key="voltage"]');
          if (voltInput) voltInput.value = String(type.emf);
        }
        this.canvas.refreshPart(part);
        if (valueChanged) this.reloadSimOnEdit();
        this.canvas.update();
        this.markDirty();
        this.renderProps();
        return;
      }
      const badge = this.els.propsBody.querySelector('[data-value-for="' + key + '"]');
      if (badge) badge.textContent = String(value) + (prop.unit ? ' ' + prop.unit : '');
      if (prop.type === 'led-color') {
        this.updateLedElecLabels(part);
        const title = this.els.propsBody.querySelector('.prop-label .value');
        if (title) title.textContent = T(AC.ledSpec(value).label);
      }
      this.canvas.refreshPart(part);
      if (valueChanged) this.reloadSimOnEdit();
      this.canvas.update();
      this.markDirty();
    },

    onPropChange(e) {
      const target = e.target;
      if (!target || !target.getAttribute) return;
      if (target.getAttribute('data-wire-key')) {
        this.commit();
        this.renderProps();
        return;
      }
      /* The standard-value dropdown applies at once; "Custom..." only clears
         the selection so the number field below takes over. */
      const standard = target.getAttribute('data-standard');
      if (standard) {
        const info = this.canvas ? this.canvas.selectionInfo() : null;
        const part = info && info.part;
        const raw = String(target.value || '');
        if (part && raw !== 'custom') {
          this.setPartProp(part, standard, Number(raw));
          this.renderProps();
        }
        return;
      }
      const key = target.getAttribute('data-key');
      if (!key) return;
      this.commit();
      this.renderProps();
    },

    onPropsClick(e) {
      const btn = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'deselect') {
        this.canvas.clearSelection();
        return;
      }
      if (action === 'wire-color') {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        const value = btn.getAttribute('data-color');
        if (value) info.wire.color = value;
        else delete info.wire.color;
        this.canvas.renderWires();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'wire-style') {
        const info = this.canvas.selectionInfo();
        if (!info || info.kind !== 'wire') return;
        const style = btn.getAttribute('data-style');
        if (style === 'elbow') info.wire.style = 'elbow';
        else delete info.wire.style;
        this.canvas.renderWires();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'prop-preset') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        const key = btn.getAttribute('data-key');
        const value = btn.getAttribute('data-value');
        if (!key || value == null) return;
        const def = AC.partDef(part);
        const prop = (def.props || []).find((p) => p.key === key);
        if (!prop) return;
        let num = Number(value);
        if (prop.min != null) num = Math.max(num, Number(prop.min));
        if (prop.max != null) num = Math.min(num, Number(prop.max));
        part.props[key] = prop.type === 'number' || prop.type === 'range' ? num : value;
        this.canvas.refreshPart(part);
        if (this.sim) this.sim.rebuild();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'led-color') {
        const part = this.canvas.selectedPart();
        if (!part || part.type !== 'led') return;
        const value = btn.getAttribute('data-color');
        if (!value) return;
        part.props.color = value;
        this.canvas.refreshPart(part);
        if (this.sim) this.sim.rebuild();
        this.canvas.update();
        this.commit();
        this.renderProps();
        return;
      }
      if (action === 'delete' || action === 'delete-wire') {
        this.canvas.deleteSelection();
        return;
      }
      if (action === 'rotate') {
        this.canvas.rotateSelection();
        return;
      }
      if (action === 'flip-x') {
        this.canvas.flipSelection('x');
        return;
      }
      if (action === 'flip-y') {
        this.canvas.flipSelection('y');
        return;
      }
      if (action === 'reset-orientation') {
        this.canvas.resetOrientation();
        return;
      }
      if (action === 'duplicate') {
        this.canvas.duplicateSelection();
        return;
      }
      if (action === 'toggle-press') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        this.canvas.setPressed(part, !(part.props && part.props.pressed));
        this.renderProps();
        return;
      }
      if (action === 'press-hold') {
        const part = this.canvas.selectedPart();
        if (!part) return;
        this.canvas.setPressed(part, true);
        this.renderProps();
      }
    },

    onPropsPointerUp() {
      if (!this.canvas) return;
      const part = this.canvas.selectedPart();
      if (!part || part.type !== 'button') return;
      if (part.props && part.props.pressed) {
        /* only release if the user is not using the toggle action */
        const active = document.activeElement;
        if (active && active.getAttribute && active.getAttribute('data-action') === 'press-hold') {
          this.canvas.setPressed(part, false);
          this.renderProps();
        }
      }
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
