/* CircuitLab — electrical connectivity (union-find over terminals) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  function UF() {
    this.parent = new Map();
    this.rank = new Map();
  }
  UF.prototype.add = function (x) {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
    }
  };
  UF.prototype.find = function (x) {
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root);
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur);
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  UF.prototype.union = function (a, b) {
    this.add(a);
    this.add(b);
    const ra = this.find(a),
      rb = this.find(b);
    if (ra === rb) return;
    const raRank = this.rank.get(ra),
      rbRank = this.rank.get(rb);
    if (raRank < rbRank) this.parent.set(ra, rb);
    else if (raRank > rbRank) this.parent.set(rb, ra);
    else {
      this.parent.set(rb, ra);
      this.rank.set(ra, raRank + 1);
    }
  };

  AC.buildNets = function (project) {
    const uf = new UF();
    const key = (partId, pinId) => partId + ':' + pinId;
    /* Every Uno is a board. This used to be `find`, which meant a project with
       two boards silently ignored the second: its 5 V rail was dead and a
       voltmeter on it read a confident 0.00 V with no warning. The first board
       stays as `board` for the single-board parts of the code. */
    const boards = project.parts.filter((p) => p.type === 'arduino-uno');
    const board = boards[0] || null;

    project.parts.forEach((part) => {
      const def = AC.catalog[part.type];
      if (!def) return;
      def.pins.forEach((p) => uf.add(key(part.id, p.id)));
    });

    (project.wires || []).forEach((w) => {
      uf.union(key(w.a.part, w.a.pin), key(w.b.part, w.b.pin));
    });

    project.parts.forEach((part) => {
      const def = AC.catalog[part.type];
      if (!def || !def.internalEdges) return;
      def.internalEdges(part).forEach((edge) => {
        uf.union(key(part.id, edge[0]), key(part.id, edge[1]));
      });
    });

    /* Physical contact: pins that sit on the same point (a component plugged
       into a breadboard hole) are electrically joined, just like the real thing. */
    const grid = new Map();
    project.parts.forEach((part) => {
      const def = AC.catalog[part.type];
      if (!def) return;
      def.pins.forEach((p) => {
        const w = AC.pinWorld(part, p);
        const gx = Math.round(w.x * 2) / 2;
        const gy = Math.round(w.y * 2) / 2;
        const gk = gx + '|' + gy;
        const k = key(part.id, p.id);
        const list = grid.get(gk);
        if (list) {
          for (const other of list) uf.union(k, other);
          list.push(k);
        } else {
          grid.set(gk, [k]);
        }
      });
    });

    const rootToNet = new Map();
    const nets = [];
    const terms = new Map();

    project.parts.forEach((part) => {
      const def = AC.catalog[part.type];
      if (!def) return;
      def.pins.forEach((p) => {
        const k = key(part.id, p.id);
        const root = uf.find(k);
        let net = rootToNet.get(root);
        if (!net) {
          net = { id: 'n' + nets.length, index: nets.length, terminals: [], kind: 'signal', label: '' };
          rootToNet.set(root, net);
          nets.push(net);
        }
        net.terminals.push({ partId: part.id, pinId: p.id, key: k });
        terms.set(k, net);
      });
    });

    /* classify nets: power / ground / signal, and give friendly labels */
    if (board) {
      const powerPins = {
        '5V': 'power',
        '3V3': 'power',
        VIN: 'power',
        GND: 'ground',
        GND1: 'ground',
        GND2: 'ground',
      };
      Object.keys(powerPins).forEach((pinId) => {
        const net = terms.get(key(board.id, pinId));
        if (!net) return;
        if (powerPins[pinId] === 'power' && net.kind !== 'ground') net.kind = 'power';
        if (powerPins[pinId] === 'ground') net.kind = 'ground';
      });
      nets.forEach((n) => {
        if (n.kind === 'ground') {
          n.label = 'GND';
          n.drive = 0;
        } else if (n.kind === 'power') {
          n.label = '5V';
          n.drive = 255;
        }
      });
    }

    project.parts.forEach((part) => {
      if (part.type === 'battery-9v') {
        const pos = terms.get(key(part.id, '+'));
        const neg = terms.get(key(part.id, '-'));
        const volts = Number(part.props && part.props.voltage != null ? part.props.voltage : 9);
        if (neg && neg.kind !== 'power') {
          neg.kind = 'ground';
          neg.label = 'GND';
          neg.drive = 0;
        }
        if (pos && pos.kind !== 'ground') {
          pos.kind = 'power';
          if (!pos.label || pos.label === '5V' || pos.label === '9V') pos.label = volts + 'V';
          pos.drive = 255;
        }
      } else if (part.type === 'ac-source') {
        const a = terms.get(key(part.id, '1'));
        const b = terms.get(key(part.id, '2'));
        const volts = Number(part.props && part.props.voltage != null ? part.props.voltage : 5);
        if (a && a.kind === 'signal') {
          a.kind = 'power';
          a.label = a.label || 'AC ' + volts + 'V';
        }
        if (b && b.kind === 'signal') b.label = b.label || 'AC return';
      }
    });

    const netOf = (partId, pinId) => terms.get(key(partId, pinId)) || null;

    const resistorLinks = [];
    project.parts.forEach((part) => {
      if (part.type !== 'resistor') return;
      const a = netOf(part.id, '1'),
        b = netOf(part.id, '2');
      if (a && b && a !== b)
        resistorLinks.push({ partId: part.id, a, b, value: Number(part.props && part.props.value) || 220 });
    });

    return {
      terms,
      nets,
      netOf,
      keyOf: key,
      board,
      boards,
      resistorLinks,
      netById: (id) => nets.find((n) => n.id === id) || null,
      connectionsOf(partId) {
        const out = [];
        nets.forEach((n) => {
          if (n.terminals.some((t) => t.partId === partId)) {
            n.terminals.forEach((t) => {
              if (t.partId === partId && t.pinId) out.push({ pinId: t.pinId, net: n });
            });
          }
        });
        return out;
      },
    };
  };

  AC.UF = UF;

  /* Inspect a project for the BOM / netlist / check panel (T6.4). Pure so it can
     be unit-tested. Returns parts grouped by type, nets with readable labels and
     endpoints, and a list of human warnings. */
  AC.inspectCircuit = function (project) {
    const result = { bom: [], nets: [], warnings: [] };
    if (!project || !Array.isArray(project.parts)) return result;
    const net = AC.buildNets(project);
    const defOf = (part) => AC.catalog[part.type] || null;
    const nameOf = (part) => {
      const d = defOf(part);
      return d ? d.name || part.type : part.type;
    };

    /* BOM grouped by type, with quantities and a property summary. */
    const groups = new Map();
    project.parts.forEach((part) => {
      if (!defOf(part)) return;
      const key = part.type;
      let g = groups.get(key);
      if (!g) {
        g = { type: part.type, name: nameOf(part), quantity: 0, values: {}, partIds: [] };
        groups.set(key, g);
      }
      g.quantity++;
      g.partIds.push(part.id);
      const props = part.props || {};
      Object.keys(props).forEach((k) => {
        if (k === 'x' || k === 'y') return;
        const v = props[k];
        if (v == null || v === '') return;
        g.values[k] = g.values[k] || {};
        g.values[k][v] = (g.values[k][v] || 0) + 1;
      });
    });
    result.bom = Array.from(groups.values()).sort(
      (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name)
    );

    /* Nets: label power/ground/signal, list connected pins with references. */
    const refOf = (() => {
      const counters = {};
      const map = new Map();
      project.parts.forEach((part) => {
        const d = defOf(part);
        if (!d) return;
        counters[part.type] = (counters[part.type] || 0) + 1;
        map.set(part.id, (d.ref || part.type.toUpperCase().slice(0, 3)) + counters[part.type]);
      });
      return (partId) => map.get(partId) || partId;
    })();
    net.nets.forEach((n) => {
      if (!n.terminals.length) return;
      const endpoints = n.terminals.map((t) => {
        const part = project.parts.find((p) => p.id === t.partId);
        return {
          partId: t.partId,
          pinId: t.pinId,
          ref: refOf(t.partId),
          name: part ? nameOf(part) : t.partId,
        };
      });
      result.nets.push({
        id: n.id,
        kind: n.kind,
        label: n.label || 'Net ' + n.id,
        endpoints: endpoints,
      });
    });

    /* Warnings: floating pins on non-board parts that have no connection. */
    const connectedParts = new Set();
    project.parts.forEach((part) => {
      const d = defOf(part);
      if (!d) return;
      d.pins.forEach((pin) => {
        const n = net.netOf(part.id, pin.id);
        /* A pin is wired if its net has more than just this one terminal. */
        if (n && n.terminals.length > 1) connectedParts.add(part.id);
      });
    });
    project.parts.forEach((part) => {
      if (part.type === 'breadboard' || part.type === 'arduino-uno') return;
      if (!connectedParts.has(part.id) && connectedParts.size > 0) {
        result.warnings.push({
          kind: 'floating',
          partId: part.id,
          message: refOf(part.id) + ' (' + nameOf(part) + ') is not connected to anything.',
        });
      }
    });

    /* Warnings: LED with no series resistor in its current path. */
    project.parts.forEach((part) => {
      if (part.type !== 'led' && part.type !== 'rgb-led') return;
      const anode = net.netOf(part.id, part.type === 'led' ? 'a' : 'R');
      const cathode = net.netOf(part.id, part.type === 'led' ? 'k' : 'G');
      const hasResistor = net.resistorLinks.some(
        (rl) => rl.a === anode || rl.b === anode || rl.a === cathode || rl.b === cathode
      );
      if (!hasResistor) {
        result.warnings.push({
          kind: 'no-resistor',
          partId: part.id,
          message:
            refOf(part.id) + ' (' + nameOf(part) + ') has no series resistor — add ~220Ω to protect it.',
        });
      }
    });

    return result;
  };
})(typeof window !== 'undefined' ? window : globalThis);
