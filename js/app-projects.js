/* CircuitLab — project loading, saving and starter circuit (module) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const { readSettingsStore, getLocalStorage, MAX_PARTS, MAX_WIRES, asNum } = AC.AppCore;
  const T = (s, vars) => (AC.t ? AC.t(s, vars) : s);
  AC.AppProjects = {
    loadStored() {
      const read = readSettingsStore(getLocalStorage());
      const project = this.sanitizeProject(read.data && read.data.project);
      return {
        project: project,
        settings: read.settings,
        source: read.source,
        migrated: read.source === 'v1',
        corrupt: !!read.corrupt,
      };
    },

    sanitizeProject(raw) {
      const p = raw && raw.project ? raw.project : raw;
      if (!p || !Array.isArray(p.parts)) return null;
      /* Import guard: a file or share link is untrusted text, so cap how much
         of it we will honour instead of stalling the browser. */
      if (p.parts.length > MAX_PARTS) {
        throw new Error('That project has ' + p.parts.length + ' parts; the limit is ' + MAX_PARTS + '.');
      }
      if (Array.isArray(p.wires) && p.wires.length > MAX_WIRES) {
        throw new Error('That project has ' + p.wires.length + ' wires; the limit is ' + MAX_WIRES + '.');
      }
      const seen = new Set();
      const parts = [];
      p.parts.forEach((pt) => {
        if (!pt || !AC.catalog[pt.type]) return;
        let id = pt.id == null ? AC.uid('p') : String(pt.id).slice(0, 64);
        if (seen.has(id)) id = AC.uid('p');
        seen.add(id);
        const def = AC.catalog[pt.type];
        const next = {
          id: id,
          type: pt.type,
          x: Number(pt.x) || 0,
          y: Number(pt.y) || 0,
          rot: (((Number(pt.rot) || 0) % 360) + 360) % 360,
          props: Object.assign(
            {},
            def.defaults || {},
            pt.props && typeof pt.props === 'object' ? pt.props : {}
          ),
        };
        if (pt.flipX) next.flipX = true;
        if (pt.flipY) next.flipY = true;
        parts.push(next);
      });
      /* An empty board is a legitimate project, not a broken one.

         This used to return null when there were no parts, which meant undo could
         never get back to an empty schematic: applySnapshot saw a falsy project
         and silently did nothing, so undoing the very first part you placed left
         it on the board while the history pointer still moved back. Only a
         non-object is rejected here. */
      const byId = new Map(parts.map((pt) => [pt.id, pt]));
      const wires = [];
      (Array.isArray(p.wires) ? p.wires : []).forEach((w) => {
        if (!w || !w.a || !w.b) return;
        const pa = byId.get(String(w.a.part)),
          pb = byId.get(String(w.b.part));
        if (!pa || !pb) return;
        if (!AC.pinDef(pa, String(w.a.pin)) || !AC.pinDef(pb, String(w.b.pin))) return;
        const wire = {
          id: w.id == null ? AC.uid('w') : String(w.id),
          a: { part: pa.id, pin: String(w.a.pin) },
          b: { part: pb.id, pin: String(w.b.pin) },
        };
        if (typeof w.color === 'string' && /^#[0-9a-f]{6}$/i.test(w.color)) wire.color = w.color;
        /* Routing style. Wires saved before this existed have no field and load
            as direct lines, which is the shape a new wire is drawn with. */
        if (w.style === 'elbow') wire.style = 'elbow';
        if (w.route != null) wire.route = Number(w.route) ? 1 : 0;
        if (Array.isArray(w.waypoints)) {
          const pts = w.waypoints
            .filter((pt) => pt && isFinite(pt.x) && isFinite(pt.y))
            .map((pt) => ({ x: Number(pt.x), y: Number(pt.y) }));
          if (pts.length) wire.waypoints = pts;
        }
        wires.push(wire);
      });
      /* Project-level metadata (T5.4). All optional so older files open. */
      const tags = (Array.isArray(p.tags) ? p.tags : [])
        .map((t) =>
          String(t == null ? '' : t)
            .trim()
            .slice(0, 24)
        )
        .filter(Boolean)
        .slice(0, 12);
      return {
        id: p.id == null ? AC.uid('p') : String(p.id).slice(0, 40),
        name: String(p.name == null ? 'Untitled circuit' : p.name).slice(0, 60) || 'Untitled circuit',
        description: typeof p.description === 'string' ? p.description.slice(0, 500) : '',
        board: typeof p.board === 'string' && p.board === 'arduino-uno' ? p.board : 'arduino-uno',
        baud: asNum(p.baud, 9600, 300, 115200),
        tags: tags,
        createdAt: asNum(p.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        updatedAt: asNum(p.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        code: typeof p.code === 'string' ? p.code : AC.STARTER_CODE,
        lang: p.lang === 'scratch' && AC.Scratch && AC.Scratch.isValid(p.scratch) ? 'scratch' : 'cpp',
        scratch:
          p.lang === 'scratch' && AC.Scratch && AC.Scratch.isValid(p.scratch)
            ? AC.Scratch.sanitize(p.scratch)
            : null,
        parts: parts,
        wires: wires,
      };
    },

    createStarter() {
      const uno = {
        id: AC.uid('p'),
        type: 'arduino-uno',
        x: 40,
        y: 40,
        rot: 0,
        props: {},
      };
      const bb = {
        id: AC.uid('p'),
        type: 'breadboard',
        x: 228,
        y: 520,
        rot: 0,
        props: {},
      };
      const wires = [];
      const addWire = (ap, bp) =>
        wires.push({ id: AC.uid('w'), a: { part: uno.id, pin: ap }, b: { part: bb.id, pin: bp } });
      /* One jumper per power rail: W/Z are +5 V, X/Y are ground. */
      addWire('5V', 'W1');
      addWire('GND', 'X1');
      addWire('GND', 'Y1');
      addWire('5V', 'Z1');
      let scratch = null;
      if (this.codeLang === 'scratch' && AC.Scratch) {
        const conv = AC.Scratch.fromCode(AC.STARTER_CODE);
        if (conv.ok) scratch = conv.scratch;
      }
      return {
        id: AC.uid('p'),
        name: T('Untitled circuit'),
        description: '',
        board: 'arduino-uno',
        baud: 9600,
        tags: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        code: scratch ? AC.Scratch.toCode(scratch) : AC.STARTER_CODE,
        lang: scratch ? 'scratch' : 'cpp',
        scratch: scratch,
        parts: [uno, bb],
        wires: wires,
      };
    },

    loadProject(project, opts) {
      opts = opts || {};
      if (this.running) this.stopRun();
      this.project = project;
      this.normalizeProjectLang(project);
      this.baseCode = project.code;
      this.serialError = '';
      this._lastOut = '';
      this._serialLen = 0;
      this.unread = 0;

      this.sim = new AC.Sim(project);
      this.sim.audio = this.audio;
      this.sim.onSerial = (text) => this.onSerialChunk(text);

      this.canvas.setProject(project, { fit: opts.fit !== false });
      this.canvas.setSim(this.sim);
      this.editor.setValue(project.code, true);
      this.editor.setErrorLine(0);
      this.applyCodeModeUI();
      this.updateCodeStatus();
      this.els.projectName.value = project.name || T('Untitled circuit');
      this.updateFileState();
      this.renderProps();
      this.updatePartsCount();
      this.updateProjectMeta();
      this.updateRunUI(false);
      this.updateStatus('Ready');
      this.updateClock();
      this.clearSerialDisplay();
      this.renderSerial();
      this.selectTab(opts.tab || this.activeTab);
      this.history = [];
      this.hIndex = -1;
      this.dirty = false;
      this.setSaveState('Saved', false);
      this.commit(true);
      this.scheduleSimWarm();
    },

    /* Debounced idle warm of derived simulation caches after edits settle.
       Keeps the first frame after a change from paying the cold AC-waveform /
       capacitor-model extraction cost. */
    scheduleSimWarm() {
      if (typeof setTimeout !== 'function') return;
      if (this._simWarmTimer) clearTimeout(this._simWarmTimer);
      this._simWarmTimer = setTimeout(() => {
        this._simWarmTimer = null;
        if (this.sim && typeof this.sim.warmCaches === 'function') this.sim.warmCaches();
      }, 80);
    },

    /* Any edit is a fresh start for the simulation: reload it with the new
       parameters instead of carrying burn damage, a destroyed Arduino pin,
       trapped capacitor charge, a latched timer or old serial output from the
       previous circuit. If the sketch was running, restart it so its outputs
       reflect the edited circuit immediately. Moving a part does not change
       the netlist, so a drag only re-solves. */
    reloadSimOnEdit() {
      if (!this.sim) return;
      this.sim.reset();
      this.sim.audio = this.audio;
      this.sim.onSerial = (text) => this.onSerialChunk(text);
      this.canvas.setSim(this.sim);
      if (this.running) {
        this._lastOut = '';
        this._serialLen = 0;
        this.serialError = '';
        this.runner = new AC.Runner(this.sim);
        this.runner.onError = (err) => this.handleError(err, false);
        this.runner.onDone = () => this.handleDone();
        this.runner.start(this.project.code);
        this.runner.tick(0, 12);
        this.renderSerial();
        this.lastTs = null;
      }
    },

    onCircuitChange(reason) {
      if (!this.sim) return;
      if (this._simWarmTimer) {
        clearTimeout(this._simWarmTimer);
        this._simWarmTimer = null;
      }
      if (reason === 'move') this.sim.rebuild();
      else this.reloadSimOnEdit();
      this.sim.audio = this.audio;
      this.canvas.setSim(this.sim);
      this.updatePartsCount();
      this.renderProps();
      this.markDirty();
      /* A drag reports 'move' many times a second; history is committed once when
         the drag ends instead of on every frame, otherwise a single drag buries
         the rest of the undo stack. The condition used to read
         `reason !== 'move' || true`, which is always true, so every intermediate
         move committed as well. */
      if (reason !== 'move') {
        this.commit();
        this.scheduleSimWarm();
      }
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
