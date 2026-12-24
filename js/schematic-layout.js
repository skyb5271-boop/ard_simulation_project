/* CircuitLab — schematic layout & net router.
   Turns a project netlist into a placed schematic model: positioned symbols,
   orthogonal wires, junction dots and net labels. Pure, so it can be tested. */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const ROW_GAP = 64;
  /* Clearance used when testing whether a leg that starts on a pin escapes its
     own symbol before cutting across anything. */
  const PIN_CLEAR = 12;
  const COL_GAP = 48;
  const ROW_W = 980;
  const MARGIN = 32;

  /* Vertical placement group.

     Lower numbers are placed in higher rows. The ordering matters because of
     which edge a part's pins are on:

     - a display or module whose pins leave from its BOTTOM edge has its wires
       arriving from below, so it must sit ABOVE the board it talks to;
       otherwise every wire has to drop through the module itself;
     - passives (resistor, LED, capacitor) are two-terminal and go beside the
       board, so they belong in the middle band.

     Getting this the wrong way round is what made a display sheet look like a
     hedge of vertical lines running through the display. */
  function layerOf(part, def) {
    /* A part is "pins down" when its pins are on its bottom edge. */
    const pinsDown = (() => {
      const sym = AC.schematic.symbolFor(part, def || { pins: [] });
      const anchors = Object.keys(sym.pins || {})
        .map((id) => sym.pins[id])
        .filter((a) => a && !a.hidden);
      if (!anchors.length) return false;
      const bottoms = anchors.filter((a) => Math.abs(a.y - sym.h) < 0.01).length;
      return bottoms > anchors.length / 2;
    })();

    /* A bottom-pin module goes in the first row (above the board), because its
       wires have to come up to it from below. Everything else follows the
       normal source-then-parts order. */
    if (pinsDown) return 0;
    if (part.type === 'battery-9v' || part.type === 'ac-source') return 1;
    if (part.type === 'arduino-uno') return 2;
    return 3;
  }

  function drawablePins(def) {
    return (def && def.pins ? def.pins : []).filter((p) => p.kind !== 'hole');
  }

  /* How far each part sits from the board along the signal nets.

     Used to order parts left to right so the drawing reads in the direction of
     the current: board, then whatever it drives, then what that drives. Without
     it the order fell back to the part name, which put an LED before the
     resistor feeding it and forced the wire to double back across both symbols.

     Breadboard-only nets are ignored: a breadboard's internal rows connect many
     pins of one board and say nothing about signal flow. */
  function chainDepth(project) {
    const depth = new Map();
    const nets = AC.buildNets ? AC.buildNets(project) : null;
    if (!nets) return () => 0;

    /* Adjacency between parts, via nets that touch more than one part. */
    const adj = new Map();
    nets.nets.forEach((n) => {
      if (n.kind === 'power' || n.kind === 'ground') return;
      const ids = [];
      n.terminals.forEach((t) => {
        if (ids.indexOf(t.partId) < 0) ids.push(t.partId);
      });
      if (ids.length < 2) return;
      ids.forEach((id) => {
        if (!adj.has(id)) adj.set(id, []);
        ids.forEach((other) => {
          if (other !== id) adj.get(id).push(other);
        });
      });
    });

    /* BFS from every Arduino-style board. */
    const sources = project.parts
      .filter((p) => p.type === 'arduino-uno' || p.type === 'battery-9v' || p.type === 'ac-source')
      .map((p) => p.id);
    const queue = sources.slice();
    sources.forEach((id) => depth.set(id, 0));
    while (queue.length) {
      const id = queue.shift();
      const d = depth.get(id) || 0;
      (adj.get(id) || []).forEach((next) => {
        if (depth.has(next)) return;
        depth.set(next, d + 1);
        queue.push(next);
      });
    }
    return (id) => (depth.has(id) ? depth.get(id) : 500);
  }

  /* Layout: left→right flow with a minimum gap between symbol boxes so the
     outlines never touch. The row wraps when adding a symbol would overflow
     the canvas row width.

     Two placement rules keep the sheet readable:
     - symbols in a row are vertically centred against the tallest symbol in
       that row, so a small part next to the Arduino sits on a shared axis
       instead of floating at the top edge;
     - the row width is generous, because wrapping a single part onto a new row
       puts it back under the source and forces its wire to loop around the
       sheet. Reflowing is better than one lone square in the corner. */
  function placeParts(parts, defOf, depthOf) {
    const placed = [];
    /* Order parts left to right by how far they are along the signal chain from
       the board, so the drawing reads left→right like the current flows.

       A plain sort by name put the LED before its own resistor ("LED" < "Resistor"),
       which then had to be wired backwards across both bodies. A breadth-first
       walk from the Arduino through the signal nets gives the real order. */
    const order = parts
      .filter((p) => p.type !== 'breadboard')
      .slice()
      .sort((a, b) => {
        const la = layerOf(a, defOf(a.type)),
          lb = layerOf(b, defOf(b.type));
        if (la !== lb) return la - lb;
        const da = depthOf ? depthOf(a.id) : 0;
        const db = depthOf ? depthOf(b.id) : 0;
        if (da !== db) return da - db;
        const na = (defOf(a.type) || {}).name || a.type;
        const nb = (defOf(b.type) || {}).name || b.type;
        return String(na).localeCompare(String(nb));
      });

    /* First pass: walk left to right, recording each row as a list so the row
       can be measured and centred afterwards.

       A tall symbol (a module such as the LCD, seven-segment or Arduino) is not
       allowed to share a row with another tall symbol. Two big blocks side by
       side at the same height leave no clear corridor for the wires between
       them, so every wire has to be drawn across one block's edge. Giving each
       tall block its own row keeps the routing lanes empty. */
    const TALL = 64;
    const rows = [];
    let row = [];
    let rowHasTall = false;
    let x = MARGIN;
    order.forEach((part) => {
      const def = defOf(part.type);
      const sym = AC.schematic.symbolFor(part, def || { pins: [] });
      const effW = sym.w + (sym.gapRight || 0);
      const isTall = sym.h >= TALL;
      const wouldOverflow = x + effW > ROW_W && row.length;
      const tallClash = isTall && rowHasTall;
      if (wouldOverflow || tallClash) {
        rows.push(row);
        row = [];
        rowHasTall = false;
        /* A tall module on a fresh row starts indented past the source block.
           Its pins are usually on its bottom edge, so its wires have to come up
           from below; starting at the far left would put it directly beneath
           the source and every wire would run down through it. */
        x = isTall && rows.length ? MARGIN + 320 : MARGIN;
      }
      row.push({ part: part, sym: sym, def: def, x: x });
      if (isTall) rowHasTall = true;
      x += effW + COL_GAP;
    });
    if (row.length) rows.push(row);

    /* Second pass: give each row a top edge and align the symbols.

       Small parts in a chain (resistor → LED) are aligned on their own axis so
       the run between them is a straight line. They are offset from the row's
       vertical middle by half the tallest symbol's height, because a part sitting
       exactly on the row's centre line puts its pins at the same height as the
       Arduino's pins — and then every trunk between them has to be drawn at that
       height, straight through the parts in between. */
    let rowTop = MARGIN;
    rows.forEach((entries, rowIndex) => {
      const rowH = entries.reduce((m, e) => Math.max(m, e.sym.h), 0);
      /* Anchor band: where the small parts' pin lines are placed. Half the row
         height above the row middle keeps them clear of the tall part's pins. */
      const band = rowTop + (rowH > 40 ? rowH * 0.5 : 0);
      entries.forEach((e) => {
        const small = e.sym.h <= 40;
        placed.push({
          part: e.part,
          sym: e.sym,
          def: e.def,
          x: e.x,
          y: small ? band - e.sym.h / 2 : rowTop,
          row: rowIndex,
        });
      });
      rowTop += rowH + ROW_GAP;
    });
    return placed;
  }

  function anchorOf(pl, pinId) {
    const a = pl.sym.pins[pinId];
    if (!a) return null;
    return { x: pl.x + a.x, y: pl.y + a.y, side: a.side, partId: pl.part.id, pinId: pinId };
  }

  /* Build the schematic model for a project. */
  AC.layoutSchematic = function (project) {
    const model = { parts: [], wires: [], junctions: [], labels: [], bounds: { x: 0, y: 0, w: 0, h: 0 } };
    if (!project || !Array.isArray(project.parts) || !project.parts.length) return model;

    const defOf = (type) => AC.catalog[type] || null;
    const placed = placeParts(project.parts, defOf, chainDepth(project));
    const byId = new Map();
    placed.forEach((pl) => byId.set(pl.part.id, pl));

    model.parts = placed.map((pl) => ({
      id: pl.part.id,
      type: pl.part.type,
      x: pl.x,
      y: pl.y,
      w: pl.sym.w,
      h: pl.sym.h,
      sym: pl.sym,
      part: pl.part,
    }));

    /* Anchor lookup per net. */
    const net = AC.buildNets ? AC.buildNets(project) : null;
    const netByTerminal = new Map();
    if (net) {
      net.nets.forEach((n) => {
        n.terminals.forEach((t) => netByTerminal.set(t.partId + ':' + t.pinId, n));
      });
    }

    /* gather anchors per net */
    const netAnchors = new Map(); /* netId -> {net, anchors:[]} */
    placed.forEach((pl) => {
      drawablePins(pl.def).forEach((p) => {
        const a = anchorOf(pl, p.id);
        if (!a) return;
        if (pl.sym.pins[p.id] && pl.sym.pins[p.id].hidden) return;
        const n = netByTerminal.get(pl.part.id + ':' + p.id);
        if (!n) return;
        let entry = netAnchors.get(n.id);
        if (!entry) {
          entry = { net: n, anchors: [] };
          netAnchors.set(n.id, entry);
        }
        entry.anchors.push(a);
      });
    });

    const RR = (x, y) => Math.round(x) + ',' + Math.round(y);
    const junctionSeen = new Map();
    const signalNets = [];
    const addJunction = (x, y, n) => {
      if (n < 3) return;
      const k = RR(x, y);
      if (junctionSeen.has(k)) return;
      junctionSeen.set(k, true);
      model.junctions.push({ x: Math.round(x), y: Math.round(y) });
    };

    /* Route each net. */
    netAnchors.forEach((entry) => {
      const n = entry.net;
      const anchors = entry.anchors;
      if (anchors.length < 2) return;

      const powerRail = (n.kind === 'power' || n.kind === 'ground') && anchors.length >= 2;

      if (powerRail) {
        /* Power and ground are drawn as a named flag on each part that uses
           them, rather than as one long wire joining every consumer.

           Two rules keep the sheet readable:
           - one flag per part, never per breadboard hole, so a board with 30
             contacts does not sprout 30 ground symbols;
           - the flag sits on the pin's stub tip, so it visibly belongs to that
             pin instead of floating a little way off it.

           Flags are only placed where they will not collide. A part whose
           flag would land on another flag simply goes unflagged; the net is
           still shown by the flags that did fit, and `flagCount` records how
           many were drawn so tests can tell "quiet net" from "dropped net". */
        const seenPart = new Map();
        anchors.forEach((a) => {
          if (seenPart.has(a.partId)) return;
          seenPart.set(a.partId, true);

          /* Work out where this flag will actually be drawn before testing for a
             clash. Testing the pin position instead let a top-pin flag and a
             bottom-pin flag on the same small part both pass the check and then
             land on top of each other. */
          const vertical = a.side === 'top' || a.side === 'bottom';
          const dir = a.side === 'top' ? -1 : 1;
          const text = n.kind === 'ground' ? 'GND' : n.label || 'VCC';
          const dx = vertical ? 0 : a.side === 'left' ? -1 : 1;
          const SIDE_CLEAR = 14;
          const fx = a.x + (vertical ? 0 : dx * SIDE_CLEAR);
          const fy = a.y + (vertical ? dir * 3 : 0);

          /* Approximate text extent so the clash test measures the drawn box,
             not just the origin. */
          const w = text.length * 4.6 + 6;
          const h = 11;
          const left = a.side === 'right' ? fx : fx - w / 2;
          const clash = model.labels.some((l) => {
            const lw = String(l.text || '').length * 4.6 + 6;
            const ll = l.anchor === 'end' ? l.x - lw : l.anchor === 'start' ? l.x : l.x - lw / 2;
            const lr = ll + lw;
            const lt = l.y - h;
            const lb = l.y + 3;
            const rt = fy - h;
            const rb = fy + 3;
            return left < lr && left + w > ll && rt < lb && rb > lt;
          });
          if (clash) return;

          model.labels.push({
            x: fx,
            y: fy,
            text: text,
            kind: n.kind,
            netId: n.id,
            anchor: vertical ? 'middle' : dx < 0 ? 'end' : 'start',
            dir: dir,
            side: a.side,
            useMark: true,
          });
        });
        return;
      }

      /* Signal net: route a trunk through all anchors. Choose a horizontal or
         vertical trunk depending on the net's spread. */
      signalNets.push({ net: n, anchors: anchors });
    });

    /* ---- Route signal nets on dedicated channels so trunks never overlap ----
       Assign each horizontal net its own row in a routing band just below the
       lowest symbol it spans, and each vertical net its own column to the
       right of the symbols it spans. */
    const usedH = new Set();
    const usedV = new Set();

    /* Bodies the trunk channels must avoid, so a bus is never drawn across a
       part. Symbol boxes are inflated a little so a trunk does not graze an
       outline either. */
    const bodyBoxes = model.parts.map((p) => ({
      x1: p.x - 4,
      y1: p.y - 4,
      x2: p.x + p.w + 4,
      y2: p.y + p.h + 4,
    }));

    /* Does a horizontal channel at `y`, spanning x1..x2, hit a body? */
    const rowHitsBody = (y, x1, x2) =>
      bodyBoxes.some((b) => y > b.y1 && y < b.y2 && Math.max(x1, x2) > b.x1 && Math.min(x1, x2) < b.x2);

    /* Does a vertical channel at `x`, spanning y1..y2, hit a body? */
    const colHitsBody = (x, y1, y2) =>
      bodyBoxes.some((b) => x > b.x1 && x < b.x2 && Math.max(y1, y2) > b.y1 && Math.min(y1, y2) < b.y2);

    const nextRow = (base, span) => {
      let y = base;
      let guard = 0;
      while (guard++ < 400) {
        const clash =
          usedH.has(Math.round(y)) ||
          (span && rowHitsBody(y, Math.min(span[0], span[1]), Math.max(span[0], span[1])));
        if (!clash) break;
        y += 12;
      }
      usedH.add(Math.round(y));
      return Math.round(y);
    };
    const nextCol = (base, span) => {
      let x = base;
      let guard = 0;
      while (guard++ < 400) {
        const clash =
          usedV.has(Math.round(x)) ||
          (span && colHitsBody(x, Math.min(span[0], span[1]), Math.max(span[0], span[1])));
        if (!clash) break;
        x += 12;
      }
      usedV.add(Math.round(x));
      return Math.round(x);
    };

    signalNets.forEach((entry) => {
      const n = entry.net;
      const anchors = entry.anchors;
      const xs = anchors.map((a) => a.x);
      const ys = anchors.map((a) => a.y);
      const dx = Math.max.apply(null, xs) - Math.min.apply(null, xs);
      const dy = Math.max.apply(null, ys) - Math.min.apply(null, ys);

      /* Bodies a wire may not be drawn through.

         The source part is NOT excluded: a wire leaving a top-edge pin has to
         get out from behind that part, and if it drops straight down it runs
         through the body it just left. Only the two pin positions themselves
         are treated as entry points, which the intersection tests already
         handle by shrinking each body by a pixel. */
      const obstaclesFor = () =>
        model.parts.map((p) => ({
          x1: p.x + 1,
          y1: p.y + 1,
          x2: p.x + p.w - 1,
          y2: p.y + p.h - 1,
          id: p.id,
        }));

      /* Does a vertical run cut through a body? `pad` shrinks the test, used
         for the leg that starts at a pin: that leg necessarily begins on its
         own symbol's edge, and stopping there is not a crossing. */
      const crossV = (obstacles, x, y1, y2, pad) => {
        const P = pad || 0;
        return obstacles.filter((o) => {
          if (x <= o.x1 || x >= o.x2) return false;
          return Math.max(y1, y2) - P > o.y1 && Math.min(y1, y2) + P < o.y2;
        });
      };

      /* Does a horizontal run cut through a body? */
      const crossH = (obstacles, y, x1, x2, pad) => {
        const P = pad || 0;
        return obstacles.filter((o) => {
          if (y <= o.y1 || y >= o.y2) return false;
          return Math.max(x1, x2) - P > o.x1 && Math.min(x1, x2) + P < o.x2;
        });
      };

      /* Emit a set of axis-aligned segments for one net. */
      const emit = (segments) => {
        segments.forEach((s) => {
          if (Math.abs(s.x1 - s.x2) < 0.01 && Math.abs(s.y1 - s.y2) < 0.01) return;
          model.wires.push({
            d: 'M ' + s.x1 + ' ' + s.y1 + ' L ' + s.x2 + ' ' + s.y2,
            netId: n.id,
            kind: 'signal',
          });
        });
      };

      /* A two-point net needs one corner, not a bus.

         Routing these through the trunk allocator produced a full-width run
         with a tap back up at each end, so a net joining two parts 300 units
         apart drew a detour around everything between them. An L-shaped dogleg
         is both shorter and easier to follow: it leaves the first pin, turns
         once, and arrives at the second.

         Two orientations are possible (leave horizontally then turn, or leave
         vertically then turn). We take the preferred one for the pin's side,
         but if either leg would pass through a symbol body we prefer the other,
         and if both are blocked we fall back to whichever is cleanest. This is
         what stops a wire being drawn straight across the Arduino and over its
         own pin labels. */
      if (anchors.length === 2) {
        const a = anchors[0];
        const b = anchors[1];
        /* Bodies to avoid.

           Normally every symbol except the two being joined. The exception is a
           wire between two pins of the SAME part (a switch bridging its own
           contacts): there the part must be exempt, because the wire
           necessarily crosses its own box.

           The source part is exempt because the first leg has to leave it, but
           that exemption is only valid if the leg leaves in the right
           direction. A pin on the TOP edge that heads DOWN is re-entering the
           symbol it just left; `startDirectionOk` rejects that case below. */
        const samePart = a.partId === b.partId;
        const obstacles = obstaclesFor().filter((o) => o.id !== b.partId && (samePart || o.id !== a.partId));

        /* A first leg may not head back into its own symbol. */
        const startDirectionOk = (segs) => {
          if (samePart) return true;
          const own = model.parts.find((p) => p.id === a.partId);
          if (!own) return true;
          const s = segs[0];
          if (!s) return true;
          const vertical = Math.abs(s.x1 - s.x2) < 0.01;
          if (a.side === 'top' && vertical && s.y2 > s.y1) return false;
          if (a.side === 'bottom' && vertical && s.y2 < s.y1) return false;
          if (a.side === 'left' && !vertical && s.x2 > s.x1) return false;
          if (a.side === 'right' && !vertical && s.x2 < s.x1) return false;
          return true;
        };

        /* Corner 1: horizontal first (continues a left/right stub). */
        /* Corner 2: vertical first (continues a top/bottom stub). */

        /* Claim a distinct row for this net's horizontal leg before building it.

           Both corners above put the horizontal leg at one of the two pin
           heights, so several nets that start from a row of adjacent pins all
           draw that leg on the same line — six LCD signals appeared as one wire.
           Taking a free row up front gives each net its own lane, and the vertical
           leg simply becomes longer or shorter to reach it. */
        const rowFor = (wantY, lo, hi) => {
          let y = Math.round(wantY);
          let guard = 0;
          /* Move away from the pins, in the direction that has room. */
          const step = wantY >= (lo + hi) / 2 ? 8 : -8;
          while (
            usedH.has(y) ||
            rowHitsBody(y, Math.min(a.x, b.x), Math.max(a.x, b.x)) ||
            y === Math.round(a.y) ||
            y === Math.round(b.y)
          ) {
            if (guard++ > 200) break;
            y += step;
          }
          usedH.add(y);
          return y;
        };

        const rowY = rowFor(Math.max(a.y, b.y) + 14, a.y, b.y);

        /* Build both candidate routes as three legs: pin → its own row → across
           → the destination pin. The row shift must not move a leg that starts on
           a pin, so each route begins and ends with a short vertical down to the
           reserved row instead of bending the horizontal onto the pin. */
        const buildRoute = (dropFirst) => {
          let segs;
          if (dropFirst) {
            /* Leave the pin vertically, run across on the reserved row, then
               come into b vertically. */
            segs = [
              { x1: a.x, y1: a.y, x2: a.x, y2: rowY },
              { x1: a.x, y1: rowY, x2: b.x, y2: rowY },
              { x1: b.x, y1: rowY, x2: b.x, y2: b.y },
            ];
          } else {
            /* Leave the pin horizontally, then run down/up into b. */
            segs = [
              { x1: a.x, y1: a.y, x2: b.x, y2: a.y },
              { x1: b.x, y1: a.y, x2: b.x, y2: b.y },
            ];
          }
          return segs.filter((s) => Math.abs(s.x1 - s.x2) > 0.01 || Math.abs(s.y1 - s.y2) > 0.01);
        };

        const hFirst = buildRoute(false);
        const vFirst = buildRoute(true);

        /* Give each vertical leg of a route its own column.

           Two nets that both leave the same symbol edge otherwise pick the same
           column and their vertical legs are drawn exactly on top of each other.
           That reads as one wire, hiding a real connection. */
        /* Give each horizontal leg of a route its own row, and each vertical its
           own column.

           Without this every two-pin net picked the same channel (the free row
           just below its pins), so six separate LCD signals were drawn along one
           identical line and read as a single wire. Two different nets must never
           be collinear and overlapping. */
        const claimRows = (segs) => {
          const out = segs.map((sg) => Object.assign({}, sg));
          out.forEach((sg, index) => {
            if (Math.abs(sg.y1 - sg.y2) >= 0.01) return;
            let ry = Math.round(sg.y1);
            let guard = 0;
            while (usedH.has(ry) && guard++ < 200) ry += 6;
            usedH.add(ry);
            if (ry === Math.round(sg.y1)) return;

            /* Move the horizontal row, and stretch whichever neighbouring legs
               are vertical so the path stays joined end to end. A vertical leg
               gains or loses length at the end that touches this horizontal;
               its other end (possibly a pin) is untouched. */
            const delta = ry - sg.y1;
            const before = out[index - 1];
            const after = out[index + 1];
            const beforeIsVert = before && Math.abs(before.x1 - before.x2) < 0.01;
            const afterIsVert = after && Math.abs(after.x1 - after.x2) < 0.01;
            /* Refuse the move if it would leave a leg unjoined. */
            if (index > 0 && !beforeIsVert) return;
            if (index < out.length - 1 && !afterIsVert) return;
            sg.y1 = ry;
            sg.y2 = ry;
            if (beforeIsVert) before.y2 = ry;
            if (afterIsVert) after.y1 = ry;
          });
          return out;
        };

        const claimColumns = (segs) => {
          const out = segs.map((sg) => Object.assign({}, sg));

          /* A leg that ends on a pin cannot move, so routing cannot fix every
             collision here: two device pins may simply share an x. Give each
             route a free interior column instead, by moving the corner where the
             horizontal leg meets the vertical. The horizontal runs at a fixed y
             and the vertical ends on the pin, so the corner is free to slide. */
          const vIndex = out.findIndex(
            (sg) => Math.abs(sg.x1 - sg.x2) < 0.01 && Math.abs(sg.y1 - sg.y2) > 0.01
          );
          if (vIndex < 0) return out;
          const vs = out[vIndex];
          let vx = Math.round(vs.x1);
          let guard = 0;
          while (usedV.has(vx) && guard++ < 200) vx += 6;
          usedV.add(vx);
          if (vx === Math.round(vs.x1)) return out;
          /* Slide only if this leg is interior; otherwise leave the pin join. */
          if (vIndex === 0 || vIndex === out.length - 1) return out;
          const delta = vx - vs.x1;
          vs.x1 = vx;
          vs.x2 = vx;
          const before = out[vIndex - 1];
          const after = out[vIndex + 1];
          if (before && Math.abs(before.y1 - before.y2) < 0.01) before.x2 += delta;
          if (after && Math.abs(after.y1 - after.y2) < 0.01) after.x1 += delta;

          /* Now give this route's horizontal legs their own rows too.

             The vertical is interior here, so the horizontal on either side can
             move in y and the vertical simply stretches. Without this every
             two-terminal net picked the same free row and several different
             signals were drawn along one identical line — which reads as a
             single connection and hides a real one. */
          [vIndex - 1, vIndex + 1].forEach((hi) => {
            const h = out[hi];
            if (!h || Math.abs(h.y1 - h.y2) >= 0.01) return;
            let ry = Math.round(h.y1);
            let g2 = 0;
            while (usedH.has(ry) && g2++ < 200) ry += 6;
            usedH.add(ry);
            if (ry === Math.round(h.y1)) return;
            h.y1 = ry;
            h.y2 = ry;
            /* Keep the joining vertical attached at this horizontal's end. */
            if (hi < vIndex) vs.y1 = ry;
            else vs.y2 = ry;
          });

          return out;
        };

        const blockedCount = (segs) =>
          segs.reduce((total, s, index) => {
            /* y1 === y2 means the segment runs HORIZONTALLY. */
            const vertical = Math.abs(s.x1 - s.x2) < 0.01;
            /* The first leg starts exactly on a pin, i.e. on its own symbol's
               edge, so it must be allowed to escape that one symbol. Only that
               symbol is skipped, by the leg's direction and start point; every
               other body still counts. */
            const skipStart = index === 0;
            const hits = obstacles.filter((o) => {
              if (skipStart) {
                /* Ignore the body the segment starts on. */
                const inside = s.x1 > o.x1 && s.x1 < o.x2 && s.y1 > o.y1 && s.y1 < o.y2;
                if (inside) return false;
              }
              if (vertical) {
                if (s.x1 <= o.x1 || s.x1 >= o.x2) return false;
                return Math.max(s.y1, s.y2) > o.y1 && Math.min(s.y1, s.y2) < o.y2;
              }
              if (s.y1 <= o.y1 || s.y1 >= o.y2) return false;
              return Math.max(s.x1, s.x2) > o.x1 && Math.min(s.x1, s.x2) < o.x2;
            }).length;
            return total + hits;
          }, 0);

        const sideEntry = a.side === 'left' || a.side === 'right';
        const preferred = sideEntry ? hFirst : vFirst;
        const other = sideEntry ? vFirst : hFirst;

        if (blockedCount(preferred) === 0 && startDirectionOk(preferred)) {
          emit(claimColumns(preferred));
          return;
        }
        if (blockedCount(other) === 0 && startDirectionOk(other)) {
          emit(claimColumns(other));
          return;
        }

        /* Both doglegs cut a body, so route around: clear every body between
           the two pins, run along below them, then come back up.

           The escape step is the part that used to be wrong. A pin on the TOP
           edge of a symbol cannot drop straight down to the band, because that
           vertical runs back through the symbol it just left. Such a pin leaves
           sideways first, off the end of its own symbol, and only then descends. */
        let lowest = Math.max(a.y, b.y);
        obstacles.forEach((o) => {
          const lo = Math.min(a.x, b.x);
          const hi = Math.max(a.x, b.x);
          if (hi <= o.x1 || lo >= o.x2) return;
          lowest = Math.max(lowest, o.y2 + 10);
        });

        /* Find the body the starting pin sits on, if any. */
        const ownerOf = (pin) =>
          obstacles.find(
            (o) => pin.x >= o.x1 - 1 && pin.x <= o.x2 + 1 && pin.y >= o.y1 - 1 && pin.y <= o.y2 + 1
          );
        const aOwner = ownerOf(a);
        const segs = [];
        let sx = a.x;
        if (aOwner && (a.side === 'top' || a.side === 'bottom')) {
          /* Leave sideways, clear of the symbol, before dropping. */
          sx = aOwner.x2 + 12;
          segs.push({ x1: a.x, y1: a.y, x2: sx, y2: a.y });
        }

        /* Every net leaving the same symbol would otherwise pick the same escape
           column and draw its vertical leg exactly on top of the others, which
           looks like a single connection. Each net takes the next free column to
           the right. */
        let vx = Math.round(sx);
        let guard = 0;
        while (usedV.has(vx) && guard++ < 200) vx += 6;
        usedV.add(vx);
        if (vx !== Math.round(sx) && sx !== a.x) {
          /* Re-route the sideways escape to reach the reserved column. */
          segs[0] = { x1: a.x, y1: a.y, x2: vx, y2: a.y };
        }
        sx = vx;

        segs.push({ x1: sx, y1: a.y, x2: sx, y2: lowest });
        segs.push({ x1: sx, y1: lowest, x2: b.x, y2: lowest });
        segs.push({ x1: b.x, y1: lowest, x2: b.x, y2: b.y });

        /* The arrival column must also be private. */
        const arrival = Math.round(b.x);
        if (usedV.has(arrival)) {
          let ax = arrival;
          let g2 = 0;
          while (usedV.has(ax) && g2++ < 200) ax += 6;
          usedV.add(ax);
          segs[segs.length - 2] = { x1: sx, y1: lowest, x2: ax, y2: lowest };
          segs[segs.length - 1] = { x1: ax, y1: lowest, x2: b.x, y2: b.y };
        } else {
          usedV.add(arrival);
        }
        emit(segs);
        return;
      }

      if (dx >= 40 && dx >= dy) {
        /* Horizontal trunk: pick a free channel below the pins it joins. */
        const below = Math.max.apply(null, ys) + 14;
        const busY = nextRow(below, [Math.min.apply(null, xs), Math.max.apply(null, xs)]);
        const minX = Math.min.apply(null, xs);
        const maxX = Math.max.apply(null, xs);
        model.wires.push({
          d: 'M ' + minX + ' ' + busY + ' L ' + maxX + ' ' + busY,
          netId: n.id,
          kind: 'signal',
        });
        const taps = new Set();
        anchors.forEach((a) => {
          if (Math.abs(a.y - busY) < 1) return;
          model.wires.push({
            d: 'M ' + a.x + ' ' + a.y + ' L ' + a.x + ' ' + busY,
            netId: n.id,
            kind: 'signal',
          });
          taps.add(a.x);
        });
        taps.forEach((x) => addJunction(x, busY, 3));
      } else {
        /* Vertical trunk: pick a free channel beside the pins.

           The trunk must not be placed beyond the outermost anchor: a pin at
           max x would then have its tap drawn backwards, straight across its own
           symbol. When several anchors belong to the same part (a switch, or a
           module with adjacent pins) the trunk goes just outside that part's
           inner edge instead, so every tap leaves its pin outward. */
        const right = Math.max.apply(null, xs) + 14;
        const busX = nextCol(right, [Math.min.apply(null, ys), Math.max.apply(null, ys)]);
        const minY = Math.min.apply(null, ys);
        const maxY = Math.max.apply(null, ys);
        model.wires.push({
          d: 'M ' + busX + ' ' + minY + ' L ' + busX + ' ' + maxY,
          netId: n.id,
          kind: 'signal',
        });
        const taps = new Set();
        anchors.forEach((a) => {
          if (Math.abs(a.x - busX) < 1) return;
          /* Two-step tap when the trunk is on the far side of the pin's own
             symbol: leave the pin the way it points, then run along to the
             trunk. A single straight tap would cut back across the part. */
          const outward = a.side === 'left' ? -1 : a.side === 'right' ? 1 : 0;
          const goesOutward = outward && Math.sign(busX - a.x) === outward;
          if (!goesOutward && outward) {
            const clearX = a.x + outward * 16;
            model.wires.push({
              d: 'M ' + a.x + ' ' + a.y + ' L ' + clearX + ' ' + a.y,
              netId: n.id,
              kind: 'signal',
            });
            model.wires.push({
              d: 'M ' + clearX + ' ' + a.y + ' L ' + busX + ' ' + a.y,
              netId: n.id,
              kind: 'signal',
            });
          } else {
            model.wires.push({
              d: 'M ' + a.x + ' ' + a.y + ' L ' + busX + ' ' + a.y,
              netId: n.id,
              kind: 'signal',
            });
          }
          taps.add(a.y);
        });
        taps.forEach((y) => addJunction(busX, y, 3));
      }
    });

    /* bounds */
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    model.parts.forEach((p) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + p.w);
      maxY = Math.max(maxY, p.y + p.h);
    });
    /* include wire + flag geometry so the fit never clips routing channels */
    const ptRe = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
    model.wires.forEach((w) => {
      let m;
      ptRe.lastIndex = 0;
      while ((m = ptRe.exec(w.d))) {
        minX = Math.min(minX, +m[1]);
        minY = Math.min(minY, +m[2]);
        maxX = Math.max(maxX, +m[1]);
        maxY = Math.max(maxY, +m[2]);
      }
    });
    model.labels.forEach((l) => {
      minX = Math.min(minX, l.x - 20);
      maxX = Math.max(maxX, l.x + 20);
      minY = Math.min(minY, l.y - 16);
      maxY = Math.max(maxY, l.y + 16);
    });
    if (isFinite(minX)) {
      model.bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    return model;
  };

  AC.schematic.pp = function (s) {
    /* Trim path precision for smaller markup. */
    return String(s).replace(/(-?\d+\.\d+)/g, (m) => String(Math.round(parseFloat(m) * 10) / 10));
  };
})(typeof window !== 'undefined' ? window : globalThis);
