/* CircuitLab — canvas: rendering, pan & zoom, dragging, wiring */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const P = AC.PITCH;
  const MIN_SCALE = 0.3;
  const MAX_SCALE = 2.5;
  /* The zoom a circuit settles on when the view is fitted to the window.

     100 % was too close: a starter circuit with a breadboard filled the screen
     edge to edge and rarely left room to see the whole build. Fitting now stops
     at 50 %, which is the comfortable overview zoom, while circuits that need to
     shrink further to be visible still shrink further -- this is a CEILING on
     the fit, not a fixed zoom. Anything already on screen at 100 % simply opens
     twice as far out. */
  const FIT_SCALE_MAX = 0.5;

  function inBox(p, b) {
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }

  function projectPart(project, id) {
    if (!project || !project.parts) return { id: id, props: {} };
    for (let i = 0; i < project.parts.length; i++) {
      if (project.parts[i].id === id) return project.parts[i];
    }
    return { id: id, props: {} };
  }

  class Canvas {
    constructor(opts) {
      this.opts = opts || {};
      this.project = null;
      this.sim = null;
      this.view = { x: 40, y: 20, scale: 1 };
      this.selection = null; /* { kind: 'part'|'wire', id } */
      this.pending = null; /* { part, pin } */
      this.pressPin = null; /* armed pin press: only starts a wire on drag or click */
      this.hoverPin = null; /* { part, pin } */
      this.waypoints = []; /* extra 90° corners while dragging a wire */
      this.schematicMode = false;
      this.snapEnabled = true;
      this.autoColorWires = true;
      this.showPinStates = true;
      this.showPinLabels = false;
      this.drag = null;
      this.pan = null;
      this.space = false;
      this.pressedCap = null;
      this.partEls = new Map();
      this.wireEls = [];
      this.holePoints = [];
      this._pinTimer = 0;
      this._chipCache = '';

      this.scene = document.getElementById('scene');
      this.stage = document.getElementById('stage');
      this.world = document.getElementById('world');
      this.layerWires = document.getElementById('layerWires');
      this.layerParts = document.getElementById('layerParts');
      this.layerOverlay = document.getElementById('layerOverlay');
      this.layerSch = document.getElementById('layerSch');
      this.schModel = null;
      this.schPartEls = new Map();
      this.layerJunctions = null;
      this.hintEl = document.getElementById('hintText');
      this.pinTip = document.getElementById('pinTip');
      this.netChipText = document.getElementById('netChipText');
      this.warnChip = document.getElementById('warnChip');
      this.warnChipText = document.getElementById('warnChipText');
      this.zoomLabel = document.getElementById('zoomLabel');
      this.zoomReset = document.getElementById('zoomReset');

      this.bind();
      this.applyView();
    }

    /* ------------------------------------------------------------ view */

    applyView() {
      const v = this.view;
      this.world.setAttribute('transform', 'translate(' + v.x + ' ' + v.y + ') scale(' + v.scale + ')');
      const pct = Math.round(v.scale * 100) + '%';
      if (this.zoomLabel) this.zoomLabel.textContent = pct;
      if (this.zoomReset) this.zoomReset.textContent = pct;
    }

    screenToWorld(clientX, clientY) {
      const r = this.scene.getBoundingClientRect();
      return {
        x: (clientX - r.left - this.view.x) / this.view.scale,
        y: (clientY - r.top - this.view.y) / this.view.scale,
      };
    }

    zoomAt(factor, clientX, clientY) {
      this._userView = true;
      const r = this.scene.getBoundingClientRect();
      const cx = clientX == null ? r.width / 2 : clientX - r.left;
      const cy = clientY == null ? r.height / 2 : clientY - r.top;
      const before = { x: (cx - this.view.x) / this.view.scale, y: (cy - this.view.y) / this.view.scale };
      const scale = AC.clamp(this.view.scale * factor, MIN_SCALE, MAX_SCALE);
      this.view.scale = scale;
      this.view.x = cx - before.x * scale;
      this.view.y = cy - before.y * scale;
      this.applyView();
      if (this.opts.onView) this.opts.onView(this.view);
    }

    fit() {
      this._userView = false;
      if (this.schematicMode) {
        const model =
          this.schModel || (this.project && AC.layoutSchematic ? AC.layoutSchematic(this.project) : null);
        const b = model && model.bounds;
        if (!b || !b.w || !b.h) {
          this.view = { x: 60, y: 40, scale: FIT_SCALE_MAX };
          this.applyView();
          return;
        }
        const r0 = this.stage.getBoundingClientRect();
        const pad0 = 48;
        const s0 = AC.clamp(
          Math.min((r0.width - pad0 * 2) / Math.max(1, b.w), (r0.height - pad0 * 2) / Math.max(1, b.h)),
          MIN_SCALE,
          3.2
        );
        this.view.scale = s0;
        this.view.x = (r0.width - b.w * s0) / 2 - b.x * s0;
        this.view.y = (r0.height - b.h * s0) / 2 - b.y * s0;
        this.applyView();
        if (this.opts.onView) this.opts.onView(this.view);
        return;
      }
      if (!this.project || !this.project.parts.length) {
        this.view = { x: 60, y: 40, scale: FIT_SCALE_MAX };
        this.applyView();
        return;
      }
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      this.project.parts.forEach((part) => {
        const b = AC.partBox(part);
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.w);
        maxY = Math.max(maxY, b.y + b.h);
      });
      const r = this.stage.getBoundingClientRect();
      const pad = 54;
      const scale = AC.clamp(
        Math.min(
          (r.width - pad * 2) / Math.max(1, maxX - minX),
          (r.height - pad * 2) / Math.max(1, maxY - minY)
        ),
        MIN_SCALE,
        FIT_SCALE_MAX
      );
      this.view.scale = scale;
      /* Centre the circuit on whole pixels.

         At 50 % a part edge landed on x = 462.5 with a width of 296.767 px, so
         the artwork straddled half-pixels and the browser anti-aliased its edges
         slightly differently from run to run. That was invisible to the eye but
         made the main-view screenshot test flaky: a smattering of a few pixels
         along the Arduino's edges changed between runs.

         Rounding the translation puts every edge back on a pixel boundary, so
         the render is deterministic. It shifts the view by at most half a pixel,
         which is imperceptible. */
      this.view.x = Math.round((r.width - (maxX - minX) * scale) / 2 - minX * scale);
      this.view.y = Math.round((r.height - (maxY - minY) * scale) / 2 - minY * scale);
      this.applyView();
      if (this.opts.onView) this.opts.onView(this.view);
    }

    center() {
      const r = this.stage.getBoundingClientRect();
      return this.screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
    }

    /* ------------------------------------------------------- project api */

    setProject(project, opts) {
      this.project = project;
      this.selection = null;
      this.pending = null;
      this.pressPin = null;
      this.hoverPin = null;
      this.waypoints = [];
      this.drag = null;
      this.dragStartPin = null;
      this.tempPath = null;
      this._burnNotified = {};
      if (this.scene) this.scene.classList.remove('wiring');
      this.partEls.clear();
      this.refreshHoles();
      this.renderAll();
      if (!opts || opts.fit !== false) this.fit();
      this.setHint();
    }

    refreshHoles() {
      this.holePoints = [];
      if (!this.project) return;
      const bb = this.project.parts.find((p) => p.type === 'breadboard');
      if (!bb) return;
      AC.catalog.breadboard.pins.forEach((pin) => {
        if (pin.kind !== 'hole') return;
        this.holePoints.push(AC.pinWorld(bb, pin));
      });
    }

    setSim(sim) {
      this.sim = sim;
      this._burnNotified = {};
      this.update();
    }

    refreshPart(part) {
      if (this.schematicMode) {
        this.renderSchematic();
        return;
      }
      const g = this.partEls.get(part.id);
      if (!g) return;
      const art = g.querySelector('.part-art');
      const def = AC.partDef(part);
      if (art && def) {
        art.innerHTML = this.schematicMode && AC.schematicDraw ? AC.schematicDraw(part) : def.draw(part);
        /* Live values rebuild the artwork; reapply the counter-mirror so a
           flipped battery/multimeter never flips its readout back. */
        this.unmirrorTextForFlip(art, part, def);
      }
    }

    setSchematicMode(on, opts) {
      const next = !!on;
      const changed = next !== this.schematicMode;
      /* Remember the view for the mode we are leaving so switching back restores
         it instead of re-framing the circuit behind the user's back. */
      if (changed && this.view) {
        if (this.schematicMode)
          this._viewSchematic = { x: this.view.x, y: this.view.y, scale: this.view.scale };
        else this._viewBreadboard = { x: this.view.x, y: this.view.y, scale: this.view.scale };
      }
      this.schematicMode = next;
      if (this.scene) this.scene.classList.toggle('schematic', this.schematicMode);
      const grid = this.scene && this.scene.querySelector('.grid-dots');
      if (grid) grid.setAttribute('fill', this.schematicMode ? 'url(#schGrid)' : 'url(#dotPattern)');
      this.renderAll();
      const fitOpt = opts && opts.fit;
      const saved = this.schematicMode ? this._viewSchematic : this._viewBreadboard;
      if (fitOpt === true) {
        this.fit();
      } else if (fitOpt === false) {
        /* keep whatever view we have */
      } else if (changed && saved) {
        /* Restore the view the user last had in this mode. */
        this.view = { x: saved.x, y: saved.y, scale: saved.scale };
        this._userView = true;
        this.applyView();
        if (this.opts.onView) this.opts.onView(this.view);
      } else if (changed) {
        /* First time in this mode: frame the circuit once. */
        this.fit();
      }
    }

    refreshAll() {
      this.renderAll();
    }

    /* ---- canvas preferences (T5.2d) ---- */

    setSnap(on) {
      this.snapEnabled = !!on;
    }

    setAutoColorWires(on) {
      this.autoColorWires = !!on;
      this.renderWires();
    }

    setShowPinStates(on) {
      this.showPinStates = !!on;
      if (!this.showPinStates) {
        this.partEls.forEach((el) => {
          el.querySelectorAll('.pin.net-lit').forEach((dot) => dot.classList.remove('net-lit'));
        });
      } else {
        this.updatePinNetStates();
      }
    }

    setShowPinLabels(on) {
      this.showPinLabels = !!on;
      this.renderParts();
    }

    renderAll() {
      if (this.schematicMode) {
        this.renderSchematic();
        this.renderOverlay();
        return;
      }
      if (this.layerSch) this.layerSch.innerHTML = '';
      this.renderParts();
      this.renderWires();
      this.renderOverlay();
    }

    /* ----------------------------------------------------- schematic view */

    /* Render the auto-laid-out schematic (tidy IEEE symbols, orthogonal net
       routing, junction dots and power/ground flags) into #layerSch. The
       breadboard layers are hidden by CSS while schematic mode is on. */
    renderSchematic() {
      const layer = this.layerSch;
      if (!layer) return;
      layer.innerHTML = '';
      this.layerParts.innerHTML = '';
      this.layerWires.innerHTML = '';
      this.partEls.clear();
      this.schPartEls = new Map();
      this.schModel = null;
      if (!this.project || !AC.layoutSchematic) return;

      const model = AC.layoutSchematic(this.project);
      this.schModel = model;
      if (!model.parts.length) return;

      const S = AC.schematic;

      /* wires first, under the symbols */
      const wireLayer = AC.el('g', { class: 'sch-wires' }, layer);
      model.wires.forEach((w) => {
        AC.el(
          'path',
          {
            class: 'sch-wire sch-net-' + w.kind,
            d: w.d,
            fill: 'none',
            stroke: w.kind === 'power' ? '#dc2626' : w.kind === 'ground' ? '#111827' : S.WIRE,
            'stroke-width': 1.6,
            'stroke-linejoin': 'miter',
            'stroke-linecap': 'square',
          },
          wireLayer
        );
      });

      /* junction dots */
      model.junctions.forEach((j) => {
        AC.el('circle', { class: 'sch-dot', cx: j.x, cy: j.y, r: 2.6, fill: S.INK }, wireLayer);
      });

      /* power / ground rail symbols: a stub plus a ground mark or a supply
         chevron, with the rail name printed beside it (never on the wire) */
      model.labels.forEach((l) => {
        const up = l.dir < 0;
        const flag = AC.el('g', { class: 'sch-flag sch-flag-' + l.kind }, wireLayer);
        const mark = l.kind === 'ground' ? S.groundMark(l.x, l.y, 13) : S.vccMark(l.x, l.y, 12);
        flag.innerHTML = mark;
        const ty = l.kind === 'ground' ? l.y + 22 : l.y - 16;
        AC.el(
          'text',
          {
            class: 'sch-rail-name',
            x: l.x,
            y: ty,
            'text-anchor': 'middle',
            'font-size': 7.5,
            'font-weight': 600,
            fill: l.kind === 'ground' ? S.INK : '#b91c1c',
            'font-family': 'ui-monospace,Consolas,monospace',
            stroke: S.PAPER,
            'stroke-width': 2.6,
            'paint-order': 'stroke',
            'stroke-linejoin': 'round',
          },
          flag
        ).textContent = l.text;
      });

      /* symbols */
      const partLayer = AC.el('g', { class: 'sch-parts' }, layer);
      model.parts.forEach((mp) => {
        const g = AC.el(
          'g',
          {
            class: 'sch-part',
            'data-id': mp.id,
            'data-part': mp.id,
            transform: 'translate(' + mp.x + ' ' + mp.y + ')',
          },
          partLayer
        );
        const art = AC.el('g', { class: 'sch-art' }, g);
        art.innerHTML = mp.sym.draw(projectPart(this.project, mp.id));
        /* transparent hit rect for selection */
        AC.el(
          'rect',
          { class: 'sch-hit', x: -4, y: -4, width: mp.w + 8, height: mp.h + 8, fill: 'transparent' },
          g
        );
        if (this.selection && this.selection.kind === 'part' && this.selection.id === mp.id) {
          g.classList.add('selected');
        }
        this.schPartEls.set(mp.id, g);
      });

      /* live state (LED glow, meter value) reflects the running simulation */
      this.applySchematicState(model);
    }

    /* Reflect the simulation onto schematic symbols: LED/RGB glow, 7-seg and
       LCD text, and the multimeter readout. Best-effort and null-safe. */
    applySchematicState(model) {
      if (!this.sim || !model) return;
      const stateOf = (id) => (AC.partState ? AC.partState[id] : null) || {};
      model.parts.forEach((mp) => {
        const g = this.schPartEls.get(mp.id);
        if (!g) return;
        const st = stateOf(mp.id);
        const glow = g.querySelector('[data-role="glow"]');
        if (glow) {
          const on = st.lit != null ? st.lit : st.on;
          glow.setAttribute('display', on ? 'inline' : 'none');
          glow.setAttribute('opacity', on ? '0.85' : '0');
        }
        const ledBody = g.querySelector('[data-role="led-body"]');
        if (ledBody && st.color) ledBody.setAttribute('fill', st.color);
        const mv = g.querySelector('[data-role="meter-value"]');
        if (mv && st.meterValue != null) mv.textContent = String(st.meterValue);
      });
    }

    /* --------------------------------------------------------- elements */

    partTransform(part) {
      const def = AC.partDef(part);
      const rot = part.rot || 0;
      const sx = part.flipX ? -1 : 1;
      const sy = part.flipY ? -1 : 1;
      const cx = def.w / 2;
      const cy = def.h / 2;
      let t = 'translate(' + part.x + ' ' + part.y + ')';
      if (rot) t += ' rotate(' + rot + ' ' + cx + ' ' + cy + ')';
      if (sx !== 1 || sy !== 1) {
        t +=
          ' translate(' + cx + ' ' + cy + ') scale(' + sx + ' ' + sy + ') translate(' + -cx + ' ' + -cy + ')';
      }
      return t;
    }

    /* When a part is mirrored, its text nodes would render backwards. Counter-
       mirror each text around its own anchor so labels/values stay readable
       while the rest of the artwork keeps the flipped orientation. */
    unmirrorTextForFlip(art, part, def) {
      const sx = part.flipX ? -1 : 1;
      const sy = part.flipY ? -1 : 1;
      if (sx === 1 && sy === 1) return;
      art.querySelectorAll('text').forEach((t) => {
        const x = parseFloat(t.getAttribute('x') || '0');
        const y = parseFloat(t.getAttribute('y') || '0');
        const prev = t.getAttribute('transform');
        const fix =
          'translate(' + x + ' ' + y + ') scale(' + sx + ' ' + sy + ') translate(' + -x + ' ' + -y + ')';
        t.setAttribute('transform', prev ? prev + ' ' + fix : fix);
      });
    }

    renderParts() {
      if (!this.project) return;
      this.layerParts.innerHTML = '';
      this.partEls.clear();
      this.project.parts.forEach((part) => this.addPartEl(part));
    }

    addPartEl(part) {
      const def = AC.partDef(part);
      if (!def) return;
      const g = AC.el('g', { class: 'part', 'data-id': part.id, 'data-type': part.type });
      g.setAttribute('transform', this.partTransform(part));
      const art = AC.el('g', { class: 'part-art' }, g);
      art.innerHTML = this.schematicMode && AC.schematicDraw ? AC.schematicDraw(part) : def.draw(part);
      this.unmirrorTextForFlip(art, part, def);

      /* A light from the upper left, laid over the artwork so the part reads as a
         solid object with a lit top edge instead of flat colour. Only in the
         breadboard view; the schematic stays flat on purpose. */
      if (!this.schematicMode) {
        AC.el(
          'rect',
          {
            class: 'part-form',
            x: 0,
            y: 0,
            width: Math.max(1, part.w || def.w || 1),
            height: Math.max(1, part.h || def.h || 1),
            rx: 1.5,
            fill: 'url(#formLight)',
          },
          g
        );
      }

      const pinLayer = AC.el('g', { class: 'pin-layer' }, g);
      def.pins.forEach((pin) => {
        if (pin.kind !== 'hole') {
          AC.el(
            'circle',
            {
              class: 'pin pin-' + (pin.kind || 'pin'),
              cx: pin.x,
              cy: pin.y,
              r: this.schematicMode ? 2.4 : 4,
              'data-part': part.id,
              'data-pin': pin.id,
              'data-kind': pin.kind,
            },
            pinLayer
          );
        } else {
          /* Breadboard holes stay subtle until wiring mode highlights targets. */
          AC.el(
            'circle',
            {
              class: 'pin pin-hole',
              cx: pin.x,
              cy: pin.y,
              r: 2.2,
              'data-part': part.id,
              'data-pin': pin.id,
              'data-kind': pin.kind,
            },
            pinLayer
          );
        }
        AC.el(
          'circle',
          {
            class: 'pin-hit',
            cx: pin.x,
            cy: pin.y,
            r: pin.kind === 'hole' ? 8 : 10,
            'data-part': part.id,
            'data-pin': pin.id,
            'data-kind': pin.kind,
            style: 'pointer-events:all',
          },
          pinLayer
        );
        /* Optional pin-name labels (T5.2d). Holes stay unlabelled. */
        if (this.showPinLabels && pin.kind !== 'hole') {
          const label = pin.label || pin.id;
          let anchor = pin.x < def.w / 2 ? 'end' : 'start';
          const tx = pin.x + (anchor === 'end' ? -5 : 5);
          /* Mirroring swaps left/right, so the anchor has to swap too or the
             label would sit inside the component instead of beside the pin. */
          if (part.flipX) anchor = anchor === 'end' ? 'start' : 'end';
          AC.el(
            'text',
            {
              class: 'pin-label',
              x: tx,
              y: part.flipY ? pin.y - 2 : pin.y + 2,
              'text-anchor': anchor,
            },
            pinLayer
          ).textContent = label;
        }
      });
      this.unmirrorTextForFlip(pinLayer, part, def);

      /* Hidden flame overlay; shown by update() when a part burns out. */
      const flameY = {
        led: 6,
        'rgb-led': 6,
        buzzer: 28,
        capacitor: 8,
        'seven-segment': 16,
        lcd: 28,
        servo: 16,
      }[part.type];
      const flameScale =
        {
          lcd: 2.2,
          servo: 1.9,
          'seven-segment': 1.7,
          led: 1.5,
          'rgb-led': 1.5,
          buzzer: 1.35,
          capacitor: 1.25,
        }[part.type] || 1.15;
      g.insertAdjacentHTML('beforeend', AC.flameMarkup(def.w / 2, flameY == null ? 10 : flameY, flameScale));
      /* Hidden fault marker; shown when a component is malfunctioning. */
      if (AC.faultMarkup) g.insertAdjacentHTML('beforeend', AC.faultMarkup(def.w, def.h));
      /* Small, symmetric badge so a flipped part is obvious at a glance.
         The glyph itself is symmetric, so it survives the parent mirror. */
      if (part.flipX || part.flipY) {
        const badgeY = part.flipY ? def.h - 7 : 7;
        const badge = AC.el(
          'g',
          { class: 'flip-badge', transform: 'translate(' + def.w / 2 + ' ' + badgeY + ')' },
          g
        );
        AC.el('circle', { cx: 0, cy: 0, r: 6.5 }, badge);
        AC.el('path', { d: 'M-3 0h6M-3 0l2-2M-3 0l2 2M3 0l-2-2M3 0l-2 2' }, badge);
      }

      if (this.selection && this.selection.kind === 'part' && this.selection.id === part.id) {
        g.classList.add('selected');
      }
      this.layerParts.appendChild(g);
      this.partEls.set(part.id, g);
      /* Paint the part's own values on its first frame. update() is normally
         driven by the simulation tick, so a freshly built part would otherwise
         be drawn from the static markup until something re-rendered it -- which
         in practice means the value appears with a one-frame flash. Calling it
         here with a null state is safe: update() guards for that, and the ones
         that only show live readings simply leave the placeholder alone. */
      if (def.update && !this.schematicMode) {
        try {
          def.update(g, part, null);
        } catch (e) {
          /* keep rendering */
        }
      }
      return g;
    }

    endpoint(ref) {
      const part = this.project.parts.find((p) => p.id === ref.part);
      if (!part) return null;
      return AC.pinWorld(part, ref.pin);
    }

    wireEnds(w) {
      const a = this.endpoint(w.a),
        b = this.endpoint(w.b);
      if (!a || !b) return null;
      /* Pass the turn gap converted from SCREEN pixels, so two bends are always
         the same distance apart to the eye no matter what the zoom is. A
         world-unit floor made the same wire look tidy at 100% and cramped at
         30%, because every bend shrank with the drawing. */
      return {
        a,
        b,
        d:
          AC.wireStyle(w) === 'elbow'
            ? AC.wirePath(a, b, w.route, w.waypoints, { minRun: AC.wireMinRun(this.view.scale) })
            : AC.wirePathStraight(a, b, w.waypoints),
      };
    }

    wireD(w) {
      const ends = this.wireEnds(w);
      return ends ? ends.d : '';
    }

    /* ------------------------------------------------- net highlight (P3)
       Selecting a wire (or hovering with Alt held) dims every wire and part
       that is not on the same electrical net, so a shared ground or a signal
       path can be followed at a glance. */
    setHighlightNet(netKey) {
      this.highlightNet = netKey || null;
      this.applyHighlightNet();
    }

    /* Which pins are on the given net, for the current project. */
    pinsOnNet(netKey) {
      const out = new Set();
      if (!netKey || !this.nets) return out;
      this.project.wires.forEach((w) => {
        const n = this.nets.netOf(w.a.part, w.a.pin);
        if (!n || n.id !== netKey) return;
        out.add(w.a.part + '.' + w.a.pin);
        out.add(w.b.part + '.' + w.b.pin);
      });
      return out;
    }

    applyHighlightNet() {
      const key = this.highlightNet;
      if (this.layerWires) {
        this.layerWires.classList.toggle('net-dimmed', !!key);
      }
      if (this.layerParts) {
        this.layerParts.classList.toggle('net-dimmed', !!key);
      }
      if (!key) {
        (this.wireEls || []).forEach((we) => we.w && we.g && we.g.classList.remove('net-on'));
        return;
      }
      const pins = this.pinsOnNet(key);
      (this.wireEls || []).forEach((we) => {
        if (!we.w || !we.g) return;
        const on = pins.has(we.w.a.part + '.' + we.w.a.pin) || pins.has(we.w.b.part + '.' + we.w.b.pin);
        we.g.classList.toggle('net-on', on);
      });
      /* A part is lit when any of its pins touches the net. */
      (this.project ? this.project.parts : []).forEach((part) => {
        const el = this.partEls.get(part.id);
        if (!el) return;
        const def = AC.partDef(part);
        const on = !!(def && def.pins && def.pins.some((p) => pins.has(part.id + '.' + p.id)));
        el.classList.toggle('net-on', on);
      });
    }

    clearHighlightNet() {
      if (!this.highlightNet) return;
      this.highlightNet = null;
      this.applyHighlightNet();
    }

    renderWires() {
      this.layerWires.innerHTML = '';
      this.wireEls = [];
      if (!this.project) return;
      const nets = AC.buildNets(this.project);
      this.nets = nets;
      this.project.wires.forEach((w) => {
        const ends = this.wireEnds(w);
        if (!ends) return;
        const d = ends.d;
        const net = nets.netOf(w.a.part, w.a.pin);
        const color = w.color || (this.autoColorWires ? AC.wireColorFor(net) : '#64748b');
        const dark = AC.shade(color, -0.42);
        const darker = AC.shade(color, -0.6);
        const g = AC.el('g', { class: 'wire-g', 'data-id': w.id }, this.layerWires);
        /* Thickness is one multiplier on every layer, carried on the group as a
           custom property. The wire is drawn as several stacked paths -- shadow,
           glow, edge, line, shine and the two plugs -- so setting each one's
           width by hand would drift out of step and let a thick wire lose its
           highlight. The stylesheet derives each layer from --wire-w instead. */
        const width = AC.wireWidth(w);
        g.style.setProperty('--wire-w', String(width));
        const shadow = AC.el('path', { class: 'wire-shadow', d: d, transform: 'translate(2.4 3.4)' }, g);
        const glow = AC.el('path', { class: 'wire-glow', d: d, stroke: color }, g);
        let halo = null;
        if (this.selection && this.selection.kind === 'wire' && this.selection.id === w.id) {
          halo = AC.el('path', { class: 'wire-halo', d: d }, g);
        }
        const edge = AC.el('path', { class: 'wire-edge', d: d, stroke: dark }, g);
        const line = AC.el('path', { class: 'wire' + (halo ? ' selected' : ''), d: d, stroke: color }, g);
        const shine = AC.el('path', { class: 'wire-shine', d: d, transform: 'translate(-0.45 -1.05)' }, g);
        const plugs = [];
        [
          ['a', ends.a],
          ['b', ends.b],
        ].forEach(([slot, pt]) => {
          const plug = AC.el(
            'circle',
            { class: 'wire-plug', cx: pt.x, cy: pt.y, r: 3.1, fill: darker, stroke: AC.shade(color, -0.72) },
            g
          );
          const cap = AC.el(
            'circle',
            { class: 'wire-plug-shine', cx: pt.x - 0.7, cy: pt.y - 0.9, r: 1.25, fill: AC.shade(color, 0.5) },
            g
          );
          /* The plugs grow with the wire so a thick wire does not end in a
             small cap that looks like a different part. */
          plug.setAttribute('r', String(3.1 * Math.sqrt(width)));
          cap.setAttribute('r', String(1.25 * Math.sqrt(width)));
          plugs.push({ slot: slot, plug: plug, cap: cap });
        });
        const hit = AC.el('path', { class: 'wire-hit', d: d, 'data-wire': w.id }, g);
        this.wireEls.push({
          w: w,
          g: g,
          d: d,
          shadow: shadow,
          glow: glow,
          edge: edge,
          line: line,
          shine: shine,
          hit: hit,
          halo: halo,
          plugs: plugs,
        });
      });
      this.renderJunctions();
      this.applyHighlightNet();
    }

    renderJunctions() {
      if (this.layerJunctions && this.layerJunctions.parentNode) {
        this.layerJunctions.parentNode.removeChild(this.layerJunctions);
      }
      this.layerJunctions = null;
      if (!this.schematicMode || !this.project) return;
      const g = AC.el('g', { class: 'sch-junctions' }, this.layerWires);
      this.layerJunctions = g;
      const counts = new Map();
      const bump = (pt) => {
        if (!pt) return;
        const key = Math.round(pt.x) + ',' + Math.round(pt.y);
        const entry = counts.get(key) || { n: 0, x: pt.x, y: pt.y };
        entry.n += 1;
        counts.set(key, entry);
      };
      this.project.wires.forEach((w) => {
        const ends = this.wireEnds(w);
        if (!ends) return;
        bump(ends.a);
        bump(ends.b);
      });
      counts.forEach((entry) => {
        if (entry.n < 1) return;
        AC.el('circle', { class: 'sch-junction', cx: entry.x, cy: entry.y, r: entry.n > 1 ? 3.4 : 2.4 }, g);
      });
    }

    updateWireGeometry() {
      this.wireEls.forEach((entry) => {
        const ends = this.wireEnds(entry.w);
        if (!ends) return;
        const d = ends.d;
        if (d !== entry.d) {
          entry.d = d;
          entry.shadow.setAttribute('d', d);
          entry.glow.setAttribute('d', d);
          entry.edge.setAttribute('d', d);
          entry.line.setAttribute('d', d);
          entry.shine.setAttribute('d', d);
          entry.hit.setAttribute('d', d);
          if (entry.halo) entry.halo.setAttribute('d', d);
        }
        (entry.plugs || []).forEach((p) => {
          const pt = ends[p.slot];
          p.plug.setAttribute('cx', pt.x);
          p.plug.setAttribute('cy', pt.y);
          p.cap.setAttribute('cx', pt.x - 0.7);
          p.cap.setAttribute('cy', pt.y - 0.9);
        });
      });
      if (this.schematicMode) this.renderJunctions();
    }

    renderOverlay() {
      this.layerOverlay.innerHTML = '';
      if (this.schematicMode) return; /* schematic draws its own selection */
      if (this.selection && this.selection.kind === 'part') {
        const part = this.project.parts.find((p) => p.id === this.selection.id);
        if (part) {
          const b = AC.partBox(part);
          AC.el(
            'rect',
            { class: 'sel-outline', x: b.x - 5, y: b.y - 5, width: b.w + 10, height: b.h + 10, rx: 7 },
            this.layerOverlay
          );
        }
      }
      if (this.pending) {
        const part = this.project.parts.find((p) => p.id === this.pending.part);
        if (part) {
          const w = AC.pinWorld(part, this.pending.pin);
          AC.el(
            'circle',
            { cx: w.x, cy: w.y, r: 8, fill: 'rgba(15,118,110,.10)', stroke: '#0f766e', 'stroke-width': 2 },
            this.layerOverlay
          );
          AC.el('circle', { cx: w.x, cy: w.y, r: 3.2, fill: '#0f766e' }, this.layerOverlay);
        }
        (this.waypoints || []).forEach((pt) => {
          AC.el(
            'circle',
            { cx: pt.x, cy: pt.y, r: 3.4, fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.2 },
            this.layerOverlay
          );
        });
        if (
          this.hoverPin &&
          !(this.hoverPin.part === this.pending.part && this.hoverPin.pin === this.pending.pin)
        ) {
          const hp = this.project.parts.find((p) => p.id === this.hoverPin.part);
          if (hp) {
            const hw = AC.pinWorld(hp, this.hoverPin.pin);
            AC.el(
              'circle',
              {
                cx: hw.x,
                cy: hw.y,
                r: 9,
                fill: 'rgba(14,165,233,.14)',
                stroke: '#0284c7',
                'stroke-width': 2,
              },
              this.layerOverlay
            );
            AC.el('circle', { cx: hw.x, cy: hw.y, r: 3.2, fill: '#0284c7' }, this.layerOverlay);
          }
        }
      }
      if (this.tempPath) {
        AC.el(
          'path',
          { class: 'temp-wire-shadow', d: this.tempPath, transform: 'translate(1.6 2.2)' },
          this.layerOverlay
        );
        AC.el('path', { class: 'temp-wire', d: this.tempPath }, this.layerOverlay);
      }
    }

    /* ------------------------------------------------------- selection */

    select(sel) {
      if (sel && this.selection && sel.kind === this.selection.kind && sel.id === this.selection.id) {
        return;
      }
      this.selection = sel || null;
      this.partEls.forEach((el, id) =>
        el.classList.toggle('selected', !!sel && sel.kind === 'part' && sel.id === id)
      );
      this.schPartEls.forEach((el, id) =>
        el.classList.toggle('selected', !!sel && sel.kind === 'part' && sel.id === id)
      );
      /* Selecting a wire dims everything not on that net (press Esc to clear). */
      if (this.opts.netHighlight !== false) {
        if (sel && sel.kind === 'wire' && this.nets) {
          const wire = this.project.wires.find((w) => w.id === sel.id);
          const net = wire ? this.nets.netOf(wire.a.part, wire.a.pin) : null;
          this.setHighlightNet(net ? net.id : null);
        } else if (this.highlightNet) {
          this.clearHighlightNet();
        }
      }
      if (this.schematicMode) {
        this.renderOverlay();
        this.setHint();
        if (this.opts.onSelect) this.opts.onSelect(this.selection);
        return;
      }
      this.renderWires();
      this.renderOverlay();
      this.setHint();
      if (this.opts.onSelect) this.opts.onSelect(this.selection);
    }

    clearSelection() {
      this.select(null);
    }

    /* The part element actually painted under a screen point, if any.

       A wire drawn with direct lines can cross a part's body, because nothing
       forces it around the part any more. Where that happens the part wins the
       click: it is the bigger target and the user aimed at the part, not at the
       line passing over it. The wire stays selectable along its free length. */
    partUnderPoint(x, y) {
      const list = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
      for (let i = 0; i < list.length; i++) {
        const part = list[i].closest ? list[i].closest('.part') : null;
        if (part) return part;
      }
      return null;
    }

    selectionInfo() {
      if (!this.selection) return null;
      if (this.selection.kind === 'part') {
        return { kind: 'part', part: this.project.parts.find((p) => p.id === this.selection.id) };
      }
      return { kind: 'wire', wire: this.project.wires.find((w) => w.id === this.selection.id) };
    }

    /* ---------------------------------------------------------- wiring */

    startWire(partId, pinId) {
      this.pending = { part: partId, pin: pinId };
      this.pressPin = null;
      this.hoverPin = null;
      this.waypoints = [];
      this.tempPath = null;
      if (this.scene) this.scene.classList.add('wiring');
      this.refreshWirePinClasses();
      this.renderOverlay();
      this.setHint();
      this.refreshWireChip();
    }

    cancelWire() {
      if (!this.pending && !this.tempPath && !this.pressPin) return;
      this.pending = null;
      this.pressPin = null;
      this.hoverPin = null;
      this.waypoints = [];
      this.tempPath = null;
      this.dragStartPin = null;
      if (this.scene) this.scene.classList.remove('wiring');
      this.refreshWirePinClasses();
      this.renderOverlay();
      this.applyView();
      this.setHint();
      this.refreshWireChip();
    }

    lastWirePoint() {
      if (this.waypoints && this.waypoints.length) return this.waypoints[this.waypoints.length - 1];
      if (!this.pending || !this.project) return null;
      const part = this.project.parts.find((p) => p.id === this.pending.part);
      return part ? AC.pinWorld(part, this.pending.pin) : null;
    }

    addWaypoint(world) {
      const from = this.lastWirePoint();
      if (!from || !world) return;
      /* Keep the corner EXACTLY where the user put it.

         This used to run the point through AC.orthoCorner, which snaps it onto
         one of the start point's axes -- dragging to (150, 200) was stored as
         (0, 200), so the user's x was discarded and the wire jumped to a path
         they never drew. A wire is meant to follow the drag.

         The 90-degree bend is not lost by keeping the real point: wirePath()
         draws each leg between consecutive points with its own orthogonal bend,
         so the finished wire still passes through exactly this corner and stays
         all-horizontal/all-vertical. */
      const corner = { x: world.x, y: world.y };
      const last = this.waypoints[this.waypoints.length - 1];

      /* One rule decides whether this click becomes a corner: it must be far
         enough from the previous point that the wire actually travels.

         There used to be three overlapping distance guards here -- an 8-unit
         test against the previous point, a 4-unit test against the last corner,
         and a run-length check -- all in WORLD units. World units shrink on
         screen as you zoom out, so the same gesture was refused at one zoom
         level and accepted at another, and the smallest guard silently overrode
         the others. They are replaced by a single check measured in screen
         pixels, so the wire behaves the same at every zoom.

         The gap applies from the previous point whatever it was: a turn may not
         follow the one before it until the wire has moved the minimum distance
         away, which is what stops a double click in nearly the same spot from
         making a crammed staircase.

         Read from AC.WIRE_MIN_TURN_SCREEN rather than a local constant, so the
         distance a corner must travel before another one is allowed is the same
         number the renderer uses when it decides whether a bend is worth
         drawing. Two separate constants drifted before and the tighter one
         silently won. */
      const zoom = Math.max(0.001, this.view.scale);
      const gap = AC.WIRE_MIN_TURN_SCREEN / zoom;
      if (Math.hypot(corner.x - from.x, corner.y - from.y) < gap) return;
      if (last && Math.hypot(corner.x - last.x, corner.y - last.y) < gap) return;
      /* Snap the corner onto the previous point's row or column when it is only
         a pixel or so off it. Dragging out from a pin usually lands a pixel away
         from the pin's exact row, and keeping that offset put a visible 1 px
         step in a run the user intended to be straight. This snaps only to the
         axis already in play, so a deliberate corner is moved by at most a
         pixel and a deliberate diagonal is untouched. */
      if (Math.abs(corner.y - from.y) < 1.5) corner.y = from.y;
      if (Math.abs(corner.x - from.x) < 1.5) corner.x = from.x;
      /* Record which axis the drag entered this corner along. The renderer adds
         one 90° bend per pair of points; without this it would pick the axis
         from whichever side is longer, so the same corner could render on the
         opposite side of the pins from the one the user drew. */
      corner.turn = Math.abs(from.x - corner.x) >= Math.abs(from.y - corner.y) ? 'h' : 'v';
      this.waypoints.push(corner);
      this.setHint('Click empty space for another corner, or a pin to finish.');
    }

    completeWire(partId, pinId) {
      if (!this.canEdit()) return;
      const pending = this.pending;
      /* Corners recorded while the pointer wandered are dropped here: once the
         wire lands on a real pin it must stop on that pin, not run out to
         wherever the mouse was last released and double back. */
      const startPin = pending
        ? (() => {
            const p = this.project.parts.find((q) => q.id === pending.part);
            return p ? AC.pinWorld(p, pending.pin) : null;
          })()
        : null;
      const endPart = this.project.parts.find((q) => q.id === partId);
      const endPin = endPart ? AC.pinWorld(endPart, pinId) : null;
      const waypoints =
        startPin && endPin
          ? AC.trimWaypoints(startPin, endPin, this.waypoints || [])
          : (this.waypoints || []).slice();
      this.pending = null;
      this.pressPin = null;
      this.hoverPin = null;
      this.waypoints = [];
      this.tempPath = null;
      this.dragStartPin = null;
      if (this.scene) this.scene.classList.remove('wiring');
      this.refreshWirePinClasses();
      if (!pending) return;
      if (pending.part === partId && pending.pin === pinId) {
        this.renderOverlay();
        this.setHint();
        this.refreshWireChip();
        return;
      }
      const exists = this.project.wires.some(
        (w) =>
          (w.a.part === pending.part &&
            w.a.pin === pending.pin &&
            w.b.part === partId &&
            w.b.pin === pinId) ||
          (w.b.part === pending.part && w.b.pin === pending.pin && w.a.part === partId && w.a.pin === pinId)
      );
      if (exists) {
        this.toast(AC.t ? AC.t('Those pins are already wired.') : 'Those pins are already wired.', 'warn');
        this.renderOverlay();
        this.setHint();
        this.refreshWireChip();
        return;
      }
      const wire = {
        id: AC.uid('w'),
        a: { part: pending.part, pin: pending.pin },
        b: { part: partId, pin: pinId },
      };
      if (waypoints.length) wire.waypoints = waypoints;
      this.project.wires.push(wire);
      this.renderWires();
      this.renderOverlay();
      this.setHint();
      this.refreshWireChip();
      if (this.opts.onChange) this.opts.onChange('wire');
    }

    setHoverPin(pin) {
      const same =
        (!pin && !this.hoverPin) ||
        (pin && this.hoverPin && pin.part === this.hoverPin.part && pin.pin === this.hoverPin.pin);
      if (same) return false;
      this.hoverPin = pin || null;
      this.refreshWirePinClasses();
      return true;
    }

    refreshWirePinClasses() {
      this.partEls.forEach((el) => {
        el.querySelectorAll('.pin[data-pin]').forEach((dot) => {
          const part = dot.getAttribute('data-part');
          const pin = dot.getAttribute('data-pin');
          const kind = dot.getAttribute('data-kind');
          const isStart = !!(this.pending && this.pending.part === part && this.pending.pin === pin);
          const isTarget = !!(
            this.hoverPin &&
            this.hoverPin.part === part &&
            this.hoverPin.pin === pin &&
            !isStart
          );
          dot.classList.toggle('wire-start', isStart);
          dot.classList.toggle('pin-target', isTarget);
          const base = kind === 'hole' ? 2.2 : this.schematicMode ? 2.4 : 4;
          const startR = this.schematicMode ? 4.2 : 5.8;
          const targetR = this.schematicMode ? 4 : 5.4;
          dot.setAttribute('r', isStart ? startR : isTarget ? targetR : base);
        });
      });
    }

    /* ------------------------------------------------------------ drag */

    snapPart(part) {
      if (!this.snapEnabled) return false;
      if (!this.holePoints.length) return false;
      if (part.type === 'breadboard' || part.type === 'arduino-uno') {
        part.x = Math.round(part.x / 10) * 10;
        part.y = Math.round(part.y / 10) * 10;
        return true;
      }
      const def = AC.partDef(part);
      let best = null;
      const cx = def.w / 2,
        cy = def.h / 2;
      def.pins.forEach((pin) => {
        const r = AC.rotate(pin.x, pin.y, cx, cy, part.rot || 0);
        const wx = part.x + r.x,
          wy = part.y + r.y;
        for (let i = 0; i < this.holePoints.length; i++) {
          const h = this.holePoints[i];
          const d = Math.hypot(wx - h.x, wy - h.y);
          if (!best || d < best.d) best = { d: d, dx: h.x - wx, dy: h.y - wy };
        }
      });
      if (best && best.d <= 11) {
        part.x = Math.round(part.x + best.dx);
        part.y = Math.round(part.y + best.dy);
        return true;
      }
      return false;
    }

    /* ------------------------------------------------------ tidy (P3)
       Pull every breadboard-mounted part onto its nearest hole, and dust off
       sub-pixel coordinates. Returns how many parts moved so the UI can say
       nothing happened when the board was already neat. */
    tidy() {
      if (!this.canEdit() || !this.project) return 0;
      let moved = 0;
      this.project.parts.forEach((part) => {
        if (part.type === 'breadboard') return;
        const bx = part.x;
        const by = part.y;
        this.snapPart(part);
        /* Count only real movement, so tidy is idempotent. */
        if (Math.abs(part.x - bx) > 0.01 || Math.abs(part.y - by) > 0.01) moved++;
        const el = this.partEls.get(part.id);
        if (el) el.setAttribute('transform', this.partTransform(part));
      });
      if (moved) {
        this.renderWires();
        this.renderOverlay();
        if (this.opts.onChange) this.opts.onChange('move');
      }
      this.applyHighlightNet();
      return moved;
    }

    beginDrag(part, e) {
      if (!this.canEdit()) return null;
      const w = this.screenToWorld(e.clientX, e.clientY);
      this.drag = {
        part: part,
        startX: part.x,
        startY: part.y,
        wx: w.x,
        wy: w.y,
        moved: false,
        sx: e.clientX,
        sy: e.clientY,
      };
      const el = this.partEls.get(part.id);
      if (el) el.classList.add('dragging');
    }

    updateDrag(e) {
      const drag = this.drag;
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
      drag.moved = true;
      const w = this.screenToWorld(e.clientX, e.clientY);
      const part = drag.part;
      part.x = Math.round(drag.startX + (w.x - drag.wx));
      part.y = Math.round(drag.startY + (w.y - drag.wy));
      this.snapPart(part);
      const el = this.partEls.get(part.id);
      if (el) el.setAttribute('transform', this.partTransform(part));
      this.updateWireGeometry();
      this.renderOverlay();
      this.setHint('Line up the pins with the breadboard holes.');
    }

    endDrag(e) {
      const drag = this.drag;
      this.drag = null;
      if (!drag) return;
      const el = this.partEls.get(drag.part.id);
      if (el) el.classList.remove('dragging');
      if (drag.moved) {
        this.snapPart(drag.part);
        if (drag.part.type === 'breadboard') this.refreshHoles();
        if (el) el.setAttribute('transform', this.partTransform(drag.part));
        this.renderWires();
        this.renderOverlay();
        this.setHint();
        /* The drag has finished: record one history entry for the whole
           gesture. Intermediate frames report 'move' and are deliberately not
           committed, so a single drag cannot bury the undo stack. */
        if (this.opts.onChange) this.opts.onChange('move-end');
      } else {
        /* A press on a part that never moved is a click-to-select, not a drag.
           That is the gesture Tinkercad uses to open a component's settings, so
           the compact inspector follows the click. Dragging never trips this,
           which keeps re-arranging a circuit free of popovers. */
        this.clickedPart = drag.part.id;
        if (this.opts.onSelectPartClick) {
          const pt =
            e && e.clientX != null
              ? { clientX: e.clientX, clientY: e.clientY }
              : { clientX: drag.sx, clientY: drag.sy };
          this.opts.onSelectPartClick(drag.part, pt);
        }
      }
    }

    /* ---------------------------------------------------------- pointer */

    bind() {
      const scene = this.scene;
      scene.addEventListener('pointerdown', (e) => this.onPointerDown(e));
      /* Double-clicking a part opens the quick-edit popover, so a value, an LED
         colour or a battery type can be changed without selecting the part and
         then hunting for the Properties tab. Editing through the side panel is
         still there for the full set of options. */
      scene.addEventListener('dblclick', (e) => this.onDoubleClick(e));
      scene.addEventListener('pointermove', (e) => this.onPointerMove(e));
      scene.addEventListener('pointerup', (e) => this.onPointerUp(e));
      scene.addEventListener('pointercancel', () => {
        this.pressPin = null;
        this.dragStartPin = null;
        if (this.pending) this.cancelWire();
        this.setHint();
      });
      scene.addEventListener('pointerleave', () => {
        this.hideTip();
        if (this.pressPin) {
          this.pressPin = null;
          this.setHint();
        }
      });
      scene.addEventListener('contextmenu', (e) => e.preventDefault());

      scene.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.045 : 0.0016));
          this.zoomAt(factor, e.clientX, e.clientY);
        },
        { passive: false }
      );

      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !this.isTyping()) {
          this.space = true;
          this.scene.style.cursor = 'grab';
        }
      });
      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
          this.space = false;
          if (!this.pan) this.scene.style.cursor = '';
        }
      });
      window.addEventListener('blur', () => {
        this.space = false;
        this.pressPin = null;
        if (this.pan) this.endPan();
        if (this.drag) this.endDrag();
      });
      window.addEventListener('resize', () => {
        if (!this._resizeTimer) {
          this._resizeTimer = setTimeout(() => {
            this._resizeTimer = 0;
            if (!this._userView) this.fit();
            else this.applyView();
          }, 180);
        }
      });
      window.addEventListener('pointerup', (e) => {
        this.releaseCap();
        /* Releasing outside the stage must not leave a pending wire. */
        if (e && e.target && !scene.contains(e.target)) this.onPointerUp(e);
      });

      const zi = document.getElementById('zoomIn');
      const zo = document.getElementById('zoomOut');
      const fit = document.getElementById('fitBtn');
      if (zi) zi.addEventListener('click', () => this.zoomAt(1.18));
      if (zo) zo.addEventListener('click', () => this.zoomAt(1 / 1.18));
      if (fit) fit.addEventListener('click', () => this.fit());
      if (this.zoomReset) this.zoomReset.addEventListener('click', () => this.fit());
    }

    isTyping() {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }

    pinFromEvent(e) {
      return this.pinAt(e.clientX, e.clientY);
    }

    onPointerDown(e) {
      /* Right-click cancels a wire that is still being drawn. Without this the
         only ways out of a half-drawn connection were Escape or clicking the
         first pin again, so a misplaced press left a wire following the pointer
         with nothing obvious to stop it. Two quick right-clicks used to do
         nothing at all: the button was ignored here and the browser's menu was
         suppressed, so the wire stayed live. Cancelling is what a user expects
         from "right click to drop what I started". */
      if (e.button === 2) {
        if (this.pending || this.tempPath || this.pressPin) {
          this.cancelWire();
          this.setHint('Connection cancelled.');
        }
        return;
      }
      /* Schematic mode: symbols are select-only (wiring happens in the
         breadboard view). Clicking a symbol selects its part. */
      if (this.schematicMode) {
        if (e.button === 1 || this.space) {
          this.startPan(e);
          return;
        }
        const symEl = e.target.closest ? e.target.closest('.sch-part') : null;
        if (symEl) {
          this.select({ kind: 'part', id: symEl.getAttribute('data-id') });
          return;
        }
        this.startPan(e);
        return;
      }
      /* Exact pin hits start wiring. A small snap is used only when the press
         lands on empty background, so that grabbing a part near its pins drags
         the part instead of accidentally starting a wire. */
      const exact = this.pinAt(e.clientX, e.clientY, { noSnap: true });
      /* A touch rarely lands on the 16px wire halo, and at phone zoom the
         pin snap radius is wide enough to swallow taps meant for a wire. When
         the press landed directly on a wire, honour it and select the wire. */
      const wireHit = !exact && e.target.closest ? e.target.closest('[data-wire]') : null;
      if (wireHit && !this.partUnderPoint(e.clientX, e.clientY)) {
        this.select({ kind: 'wire', id: wireHit.getAttribute('data-wire') });
        return;
      }
      const overPart = e.target.closest ? e.target.closest('.part, [data-wire]') : null;
      const near =
        exact || overPart
          ? null
          : this.nearestPin(e.clientX, e.clientY, 6 / Math.max(0.001, this.view.scale));
      const arm = exact || (near ? { part: near.part, pin: near.pin } : null);
      const pin = this.pending ? exact || this.pinAt(e.clientX, e.clientY) : arm;

      /* panning: middle button, space, or empty background */
      if (e.button === 1 || this.space) {
        this.startPan(e);
        return;
      }

      if (this.pending && pin) {
        if (pin.part === this.pending.part && pin.pin === this.pending.pin) this.cancelWire();
        else this.completeWire(pin.part, pin.pin);
        return;
      }
      /* A click on empty space while a connection is open places a 90° corner
         and keeps the wire live. This has to happen BEFORE the pan fallback:
         otherwise the press starts a pan, the click is consumed by it, and the
         corner the user asked for is silently dropped -- the wire then jumped
         straight to the next pin instead of following the route they drew. */
      if (this.pending && !pin && e.button === 0) {
        this.addWaypoint(this.screenToWorld(e.clientX, e.clientY));
        const part = this.project.parts.find((p) => p.id === this.pending.part);
        if (part) {
          const a = AC.pinWorld(part, this.pending.pin);
          const b = this.screenToWorld(e.clientX, e.clientY);
          this.tempPath = AC.wirePathStraight(a, b, this.waypoints);
          this.renderOverlay();
        }
        return;
      }

      if (pin) {
        const part = this.project.parts.find((p) => p.id === pin.part);
        if (!part) return;
        this.select({ kind: 'part', id: pin.part });
        /* Arm the pin. The wire is only created once the pointer actually
           moves away or the press is released as a click, so brushing past
           pins while moving the mouse can never create one. */
        this.pressPin = { part: pin.part, pin: pin.pin, clientX: e.clientX, clientY: e.clientY };
        this.setHint('Drag from the pin to wire it, or click it to start a connection.');
        return;
      }

      const wireEl = e.target.closest ? e.target.closest('[data-wire]') : null;
      /* A wire drawn with direct lines can cross a part's body, because nothing
         forces it around the part any more. When it does, the part wins the
         click: its body is the bigger target and the user meant the part, not
         the line passing over it. The wire stays selectable anywhere along its
         free length. */
      const partUnder = this.partUnderPoint(e.clientX, e.clientY);
      if (wireEl && !partUnder) {
        this.select({ kind: 'wire', id: wireEl.getAttribute('data-wire') });
        return;
      }

      const partEl = partUnder || (e.target.closest ? e.target.closest('.part') : null);
      if (partEl) {
        const part = this.project.parts.find((p) => p.id === partEl.getAttribute('data-id'));
        if (!part) return;
        if (this.pending) this.cancelWire();
        this.select({ kind: 'part', id: part.id });
        const isCap = part.type === 'button' && e.target.closest('[data-role="cap"]');
        if (isCap) {
          this.pressedCap = part;
          part.props.pressed = true;
          if (this.sim) this.sim.rebuild();
          this.update();
          return;
        }
        const isDial =
          part.type === 'multimeter' &&
          e.target.closest('[data-role="meter-dial-hit"], [data-role="meter-dial"]');
        if (isDial) {
          const order = ['voltage', 'current', 'resistance'];
          const cur = (part.props && part.props.mode) || 'voltage';
          const next = order[(order.indexOf(cur) + 1) % order.length];
          part.props.mode = next;
          this.refreshPart(part);
          if (this.sim) this.sim.rebuild();
          this.update();
          if (this.opts.onChange) this.opts.onChange('prop');
          this.setHint(
            'Meter set to ' +
              (next === 'current' ? 'current' : next === 'resistance' ? 'resistance' : 'voltage') +
              '. Click the dial to cycle V / A / Ω.'
          );
          return;
        }
        this.beginDrag(part, e);
        return;
      }

      /* background */
      this.select(null);
      this.startPan(e);
    }

    onPointerMove(e) {
      if (this.pan) {
        const dx = e.clientX - this.pan.cx,
          dy = e.clientY - this.pan.cy;
        this.view.x = this.pan.vx + dx;
        this.view.y = this.pan.vy + dy;
        this.applyView();
        if (this.opts.onView) this.opts.onView(this.view);
        return;
      }
      if (this.drag) {
        this.updateDrag(e);
        return;
      }
      if (this.pressPin && !this.pending) {
        const moved = Math.hypot(e.clientX - this.pressPin.clientX, e.clientY - this.pressPin.clientY);
        if (moved > 6) {
          const armed = this.pressPin;
          this.pressPin = null;
          this.dragStartPin = { x: 0, y: 0, clientX: armed.clientX, clientY: armed.clientY };
          this.startWire(armed.part, armed.pin);
        }
      }
      if (this.pending) {
        const near = this.nearestPin(e.clientX, e.clientY);
        const target =
          near && !(near.part === this.pending.part && near.pin === this.pending.pin) ? near : null;
        if (this.setHoverPin(target ? { part: target.part, pin: target.pin } : null)) {
          /* classes updated */
        }
        const part = this.project.parts.find((p) => p.id === this.pending.part);
        if (part) {
          const a = AC.pinWorld(part, this.pending.pin);
          const b = target && target.world ? target.world : this.screenToWorld(e.clientX, e.clientY);
          this.tempPath = AC.wirePathStraight(a, b, this.waypoints);
          this.renderOverlay();
        }
      }
      this.showTipFor(e);
    }

    onPointerUp(e) {
      if (this.pan) {
        this.endPan();
        return;
      }
      if (this.drag) {
        this.endDrag(e);
        return;
      }
      /* A press that never moved is a click-to-connect, not a drag. */
      if (this.pressPin) {
        const press = this.pressPin;
        this.pressPin = null;
        const moved = Math.hypot(
          (e.clientX || press.clientX) - press.clientX,
          (e.clientY || press.clientY) - press.clientY
        );
        if (moved <= 6) {
          this.select({ kind: 'part', id: press.part });
          this.startWire(press.part, press.pin);
        } else {
          this.setHint();
        }
        return;
      }
      /* Drag-to-connect completes when the release lands on a target pin.
         Releasing in empty space places a 90° corner and keeps the wire live. */
      if (this.pending && this.dragStartPin) {
        const moved = Math.hypot(
          e.clientX - this.dragStartPin.clientX,
          e.clientY - this.dragStartPin.clientY
        );
        if (moved > 6) {
          const target =
            this.pinAt(e.clientX, e.clientY, { noSnap: true }) || this.pinAt(e.clientX, e.clientY);
          if (target && (target.part !== this.pending.part || target.pin !== this.pending.pin)) {
            this.completeWire(target.part, target.pin);
            return;
          }
          /* The release point becomes the corner you just drew. Only record it
             when it is genuinely somewhere new: a long drag followed by a click
             in roughly the same spot used to store two corners a pixel apart,
             which left a stub segment in the finished wire. */
          const release = this.screenToWorld(e.clientX, e.clientY);
          const last = this.waypoints[this.waypoints.length - 1];
          const dup = last && Math.hypot(release.x - last.x, release.y - last.y) < 6;
          if (!dup) {
            /* A corner made by letting go of a drag is provisional: it is where
               the pointer happened to stop, not a deliberate click. Marking it
               lets the cleanup when the wire lands on a pin drop it if it sits
               past the destination, while corners the user clicked are never
               thrown away. */
            this.addWaypoint(release);
            const made = this.waypoints[this.waypoints.length - 1];
            if (made) made.released = true;
          }
          this.dragStartPin = null;
          const part = this.project.parts.find((p) => p.id === this.pending.part);
          if (part) {
            const a = AC.pinWorld(part, this.pending.pin);
            const b = this.screenToWorld(e.clientX, e.clientY);
            this.tempPath = AC.wirePathStraight(a, b, this.waypoints);
            this.renderOverlay();
          }
          this.setHint();
          return;
        }
      }
    }

    nearestPin(clientX, clientY, radiusWorld) {
      if (!this.project) return null;
      const world = this.screenToWorld(clientX, clientY);
      const r = radiusWorld == null ? 8 / Math.max(0.001, this.view.scale) : radiusWorld;
      const r2 = r * r;
      let best = null;
      for (const part of this.project.parts) {
        const def = AC.partDef(part);
        if (!def) continue;
        for (const pin of def.pins) {
          const w = AC.pinWorld(part, pin);
          const d2 = (w.x - world.x) * (w.x - world.x) + (w.y - world.y) * (w.y - world.y);
          if (d2 <= r2 && (!best || d2 < best.d2)) best = { part: part.id, pin: pin.id, d2: d2, world: w };
        }
      }
      return best;
    }

    pinAt(clientX, clientY, opts) {
      const stack = document.elementsFromPoint
        ? document.elementsFromPoint(clientX, clientY)
        : [document.elementFromPoint(clientX, clientY)];
      for (const el of stack) {
        if (!el || !el.closest) continue;
        const pinEl = el.closest('[data-pin]');
        if (pinEl) return { part: pinEl.getAttribute('data-part'), pin: pinEl.getAttribute('data-pin') };
      }
      if (opts && opts.noSnap) return null;
      const near = this.nearestPin(clientX, clientY);
      return near ? { part: near.part, pin: near.pin } : null;
    }

    /* Double-click handler: open the quick-edit popover for the part (or for a
     * schematic symbol) under the pointer. Wiring, panning and dragging are all
     * single-press gestures, so a double-click is unambiguous here. */
    onDoubleClick(e) {
      if (e.button !== 0) return;
      if (!e.target || !e.target.closest) return;

      /* A wire gets the same treatment as a part: double-clicking it opens a
         compact panel with the two settings people actually adjust -- colour and
         thickness -- so a wire can be restyled without selecting it and hunting
         through the Properties tab. */
      const wireEl = e.target.closest('[data-wire]');
      if (wireEl) {
        const wireId = wireEl.getAttribute('data-wire');
        const wire = this.project.wires.find((w) => w.id === wireId);
        if (wire) {
          this.select({ kind: 'wire', id: wire.id });
          if (e.preventDefault) e.preventDefault();
          if (this.opts.onQuickEditWire) {
            this.opts.onQuickEditWire(wire, { clientX: e.clientX, clientY: e.clientY });
          }
          return;
        }
      }

      /* The part's BODY group carries `data-id`; only the pin circles carry
         `data-part`. Looking for `data-part` alone found a pin (or nothing) and
         the popover never opened for a double-click on the body itself. */
      const bodyEl = e.target.closest('.part[data-id], .sch-part[data-id]');
      const pinEl = e.target.closest('[data-part]');
      const partId =
        (bodyEl && bodyEl.getAttribute('data-id')) || (pinEl && pinEl.getAttribute('data-part')) || null;
      if (!partId) return;
      const part = this.project.parts.find((p) => p.id === partId);
      if (!part) return;
      this.select({ kind: 'part', id: part.id });
      if (e.preventDefault) e.preventDefault();
      if (this.opts.onQuickEdit) this.opts.onQuickEdit(part, { clientX: e.clientX, clientY: e.clientY });
    }

    startPan(e) {
      this._userView = true;
      this.pan = { cx: e.clientX, cy: e.clientY, vx: this.view.x, vy: this.view.y };
      this.scene.classList.add('panning');
      if (e.preventDefault) e.preventDefault();
    }

    endPan() {
      this.pan = null;
      this.scene.classList.remove('panning');
      if (!this.space) this.scene.style.cursor = '';
    }

    releaseCap() {
      if (!this.pressedCap) return;
      const part = this.pressedCap;
      this.pressedCap = null;
      part.props.pressed = false;
      if (this.sim) this.sim.rebuild();
      this.update();
    }

    /* --------------------------------------------------------- tooltip */

    showTipFor(e) {
      const pin = this.pinFromEvent(e);
      if (!pin) {
        this.hideTip();
        return;
      }
      const part = this.project.parts.find((p) => p.id === pin.part);
      const def = AC.partDef(part);
      if (!part || !def) return;
      const pd = AC.pinDef(part, pin.pin);
      let label = def.name;
      if (pd && pd.label) label += ' · ' + pd.label;
      if (this.sim) {
        const net = this.sim.nets.netOf(pin.part, pin.pin);
        if (net && net.terminals.length > 1) label += '  ·  connected';
      }
      this.tipAt(e.clientX, e.clientY, label);
    }

    tipAt(clientX, clientY, label) {
      if (!this.pinTip) return;
      this.pinTip.textContent = label;
      this.pinTip.classList.add('show');
      const pad = 14;
      let x = clientX + pad;
      let y = clientY + pad;
      const rect = this.pinTip.getBoundingClientRect();
      if (x + rect.width > window.innerWidth - 8) x = clientX - rect.width - pad;
      if (y + rect.height > window.innerHeight - 8) y = clientY - rect.height - pad;
      this.pinTip.style.left = x + 'px';
      this.pinTip.style.top = y + 'px';
    }

    hideTip() {
      if (this.pinTip) this.pinTip.classList.remove('show');
    }

    canEdit() {
      return !this.readOnly;
    }

    /* ------------------------------------------------------ mutations */

    addPart(type, point) {
      if (!this.canEdit()) return null;
      const def = AC.catalog[type];
      if (!def) return null;
      const at = point || this.center();
      const part = {
        id: AC.uid('p'),
        type: type,
        x: Math.round(at.x - def.w / 2),
        y: Math.round(at.y - def.h / 2),
        rot: 0,
        props: AC.deepClone(def.defaults || {}),
      };
      this.project.parts.push(part);
      if (type === 'breadboard') this.refreshHoles();
      this.snapPart(part);
      this.addPartEl(part);
      this.renderWires();
      this.select({ kind: 'part', id: part.id });
      if (this.opts.onChange) this.opts.onChange('add');
      return part;
    }

    deleteSelection() {
      if (!this.canEdit()) return false;
      if (!this.selection) return false;
      const sel = this.selection;
      if (sel.kind === 'wire') {
        const idx = this.project.wires.findIndex((w) => w.id === sel.id);
        if (idx < 0) return false;
        this.project.wires.splice(idx, 1);
      } else {
        const idx = this.project.parts.findIndex((p) => p.id === sel.id);
        if (idx < 0) return false;
        this.project.parts.splice(idx, 1);
        this.project.wires = this.project.wires.filter((w) => w.a.part !== sel.id && w.b.part !== sel.id);
        this.partEls.delete(sel.id);
        this.refreshHoles();
      }
      this.selection = null;
      this.renderAll();
      this.setHint();
      if (this.opts.onSelect) this.opts.onSelect(null);
      if (this.opts.onChange) this.opts.onChange('delete');
      return true;
    }

    rotateSelection() {
      if (!this.selection) return false;
      if (this.selection.kind === 'wire') {
        const wire = this.project.wires.find((w) => w.id === this.selection.id);
        if (!wire) return false;
        const ends = this.wireEnds(wire);
        if (!ends) return false;
        /* Flip the elbow between horizontal-first and vertical-first. */
        wire.route = AC.wireRoute(ends.a, ends.b, wire.route) ? 0 : 1;
        this.renderWires();
        this.renderOverlay();
        if (this.opts.onChange) this.opts.onChange('rotate');
        return true;
      }
      if (this.selection.kind !== 'part') return false;
      const part = this.project.parts.find((p) => p.id === this.selection.id);
      if (!part) return false;
      part.rot = ((part.rot || 0) + 90) % 360;
      this.renderParts();
      this.renderOverlay();
      this.renderWires();
      if (this.opts.onChange) this.opts.onChange('rotate');
      return true;
    }

    flipSelection(axis) {
      if (!this.selection || this.selection.kind !== 'part') return false;
      const part = this.project.parts.find((p) => p.id === this.selection.id);
      if (!part) return false;
      /* Flip in the part's local axes (before rotation). This keeps pin
         positions and wiring consistent and gives a predictable result
         regardless of rotation. */
      if (axis === 'y') part.flipY = !part.flipY;
      else part.flipX = !part.flipX;
      // normalize booleans (avoid undefined clutter in saved projects)
      part.flipX = !!part.flipX;
      part.flipY = !!part.flipY;
      this.renderParts();
      this.renderOverlay();
      this.renderWires();
      if (this.opts.onChange) this.opts.onChange('flip');
      return true;
    }

    resetOrientation() {
      if (!this.selection || this.selection.kind !== 'part') return false;
      const part = this.project.parts.find((p) => p.id === this.selection.id);
      if (!part) return false;
      const changed = !!(part.rot || part.flipX || part.flipY);
      part.rot = 0;
      delete part.flipX;
      delete part.flipY;
      if (!changed) return false;
      this.renderParts();
      this.renderOverlay();
      this.renderWires();
      if (this.opts.onChange) this.opts.onChange('flip');
      return true;
    }

    duplicateSelection() {
      if (!this.selection || this.selection.kind !== 'part') return false;
      const part = this.project.parts.find((p) => p.id === this.selection.id);
      if (!part) return false;
      const clone = AC.deepClone(part);
      clone.id = AC.uid('p');
      clone.x += P;
      clone.y += P;
      this.project.parts.push(clone);
      this.snapPart(clone);
      this.renderParts();
      this.renderWires();
      this.select({ kind: 'part', id: clone.id });
      if (this.opts.onChange) this.opts.onChange('duplicate');
      return true;
    }

    /* Copy the selected part (and any wires fully inside the selection) into a
       clipboard structure held on the canvas (T6.5b). */
    copySelection() {
      if (!this.selection || this.selection.kind !== 'part') return false;
      const part = this.project.parts.find((p) => p.id === this.selection.id);
      if (!part) return false;
      this.clipboard = { part: AC.deepClone(part) };
      return true;
    }

    /* Paste the clipboard as a new part offset by one grid step (T6.5b). */
    pasteSelection() {
      if (!this.clipboard || !this.clipboard.part) return false;
      const clone = AC.deepClone(this.clipboard.part);
      clone.id = AC.uid('p');
      clone.x += P;
      clone.y += P;
      this.project.parts.push(clone);
      this.snapPart(clone);
      this.renderParts();
      this.renderWires();
      this.select({ kind: 'part', id: clone.id });
      /* Keep the clipboard so repeated pastes cascade. */
      this.clipboard.part = AC.deepClone(clone);
      if (this.opts.onChange) this.opts.onChange('paste');
      return true;
    }

    /* Cycle the selected wire's colour through a palette (T6.5a context menu). */
    cycleWireColor() {
      if (!this.selection || this.selection.kind !== 'wire') return false;
      const wire = this.project.wires.find((w) => w.id === this.selection.id);
      if (!wire) return false;
      const palette = ['#0f766e', '#c0392b', '#2563eb', '#111827', '#b45309', '#7c3aed'];
      const cur = wire.color || palette[0];
      const idx = palette.indexOf(cur);
      wire.color = palette[(idx + 1) % palette.length];
      this.renderWires();
      this.renderOverlay();
      if (this.opts.onChange) this.opts.onChange('color');
      return true;
    }

    setPressed(part, pressed) {
      if (!part) return;
      part.props.pressed = !!pressed;
      if (this.sim) this.sim.rebuild();
      this.update();
    }

    selectedPart() {
      if (!this.selection || this.selection.kind !== 'part') return null;
      return this.project.parts.find((p) => p.id === this.selection.id) || null;
    }

    /* ----------------------------------------------------- live states */

    update() {
      if (!this.project) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let states = null;
      if (this.sim) {
        try {
          states = this.sim.states();
        } catch (e) {
          states = null;
        }
      }
      this.lastStates = states;
      this.project.parts.forEach((part) => {
        const el = this.partEls.get(part.id);
        if (!el) return;
        const def = AC.partDef(part);
        const st = states ? states[part.id] : null;
        if (def && def.update && st) {
          try {
            def.update(el, part, st);
          } catch (e) {
            /* keep rendering */
          }
        }
        const burn = el.querySelector('[data-role="burn"]');
        if (burn) {
          const on = !!(st && st.burned);
          burn.style.display = on ? '' : 'none';
          el.classList.toggle('burned', on);
        }
        const fault = el.querySelector('[data-role="fault"]');
        if (fault) {
          const on = !!(st && st.warning && !st.burned);
          fault.style.display = on ? '' : 'none';
          el.classList.toggle('malfunction', on);
        }
        if (part.type === 'arduino-uno') this.updateBoardLeds(el);
      });

      if (now - this._pinTimer > 120) {
        this._pinTimer = now;
        this.updatePinNetStates();
        this.updateChips(states);
      }
      if (this.pending && this.tempPath) {
        /* nothing: overlay already drawn */
      }
    }

    updateBoardLeds(el) {
      if (!this.sim) return;
      /* The on-board "L" LED only follows D13 while the pin is an output. */
      const driven = this.sim.modes && this.sim.modes['D13'] === AC.MODE_OUTPUT;
      const d13 = driven && this.sim.outputs ? this.sim.outputs['D13'] : 0;
      const led = el.querySelector('[data-role="ledL"]');
      if (led) {
        const on = d13 > 127;
        led.setAttribute('fill', on ? '#ffe9a8' : '#ffb02e');
        led.setAttribute('opacity', on ? '1' : '.55');
      }
    }

    updatePinNetStates() {
      if (!this.sim || !this.sim.board) return;
      if (!this.showPinStates) return;
      this.partEls.forEach((el, id) => {
        const part = this.project.parts.find((p) => p.id === id);
        if (!part) return;
        const def = AC.partDef(part);
        if (!def || part.type === 'breadboard') return;
        const pins = el.querySelectorAll('.pin[data-pin]');
        pins.forEach((dot) => {
          const pinId = dot.getAttribute('data-pin');
          let level = -1;
          try {
            level = this.sim.netLevel(part, pinId);
          } catch (e) {
            level = -1;
          }
          dot.classList.toggle('net-lit', level > 127);
        });
      });
    }

    wireChipText() {
      const t = (s, vars) => (AC.t ? AC.t(s, vars) : s);
      const wires = this.project.wires.length;
      let text;
      if (!wires) text = t('No connections');
      else {
        const nets = this.nets ? this.nets.nets.filter((n) => n.terminals.length > 1).length : 0;
        const wireText = wires === 1 ? t('{n} wire', { n: wires }) : t('{n} wires', { n: wires });
        const netText = nets === 1 ? t('{n} net', { n: nets }) : t('{n} nets', { n: nets });
        text = wireText + ' · ' + netText;
      }
      if (this.pending) {
        text =
          this.waypoints && this.waypoints.length
            ? t('Click empty space for a 90° turn, or a pin to finish')
            : this.dragStartPin
              ? t('Drag to a pin, or click empty space for a 90° turn')
              : t('Click a pin to finish, or empty space for a 90° turn');
      }
      return text;
    }

    refreshWireChip() {
      if (!this.netChipText) return;
      const text = this.wireChipText();
      if (text === this._chipCache) return;
      this._chipCache = text;
      this.netChipText.textContent = text;
    }

    updateChips(states) {
      this.refreshWireChip();

      if (!this._burnNotified) this._burnNotified = {};
      let notice = '';
      let noticeErr = false;
      if (states) {
        for (const id in states) {
          const st = states[id];
          if (!st) continue;
          if (st.burned) {
            if (!this._burnNotified[id]) {
              this._burnNotified[id] = true;
              const part = this.project.parts.find((p) => p.id === id);
              const name = part && AC.partDef(part) ? AC.partDef(part).name : 'Component';
              const el = this.partEls.get(id);
              if (el) {
                el.classList.remove('just-burned');
                void el.getBoundingClientRect();
                el.classList.add('just-burned');
                setTimeout(() => el.classList.remove('just-burned'), 1500);
              }
              const burnMsg = AC.t
                ? AC.t('{name} burned out!', { name: AC.t(name) }) +
                  ' ' +
                  (st.warning || AC.t('Check the wiring.'))
                : name + ' burned out! ' + (st.warning || 'Check the wiring.');
              this.toast(burnMsg, 'err');
            }
            if (!notice) {
              notice = st.warning || 'A component burned out.';
              noticeErr = true;
            }
          } else if (st.error && st.warning) {
            if (!this._burnNotified['err:' + id]) {
              this._burnNotified['err:' + id] = true;
              this.toast(st.warning, 'err');
            }
            if (!notice) {
              notice = st.warning;
              noticeErr = true;
            }
          } else if (this._burnNotified[id]) {
            delete this._burnNotified[id];
          } else if (this._burnNotified['err:' + id]) {
            delete this._burnNotified['err:' + id];
          }
          if (!notice && st.warning) notice = st.warning;
        }
      }
      if (this.warnChip) {
        const show = !!notice;
        this.warnChip.style.display = show ? '' : 'none';
        this.warnChip.classList.toggle('err', !!noticeErr);
        if (show && this.warnChipText) this.warnChipText.textContent = notice;
        this.warnChip.title = notice;
      }
    }

    setHint(text) {
      if (!this.hintEl) return;
      if (!text) {
        if (this.pending) {
          text =
            this.waypoints && this.waypoints.length
              ? 'Click empty space for another 90° turn, or a pin to finish. Esc cancels.'
              : this.dragStartPin
                ? 'Release on a pin to finish, or click empty space for a 90° turn. Esc cancels.'
                : 'Click a pin to finish, or empty space for a 90° turn. Esc cancels.';
        } else if (this.selection)
          text = 'Drag to move · R rotates · H flips · Del deletes · Ctrl+D duplicates';
        else
          text =
            'Drag from a pin, or click one pin then another, to wire them. Click empty space for a 90° turn.';
      }
      this.hintEl.textContent = text;
    }

    toast(msg, kind) {
      if (this.opts.toast) this.opts.toast(msg, kind);
    }
  }

  AC.Canvas = Canvas;
})(typeof window !== 'undefined' ? window : globalThis);
