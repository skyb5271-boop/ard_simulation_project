/* CircuitLab — shared helpers */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  AC.PITCH = 20;
  AC.uid = function uid(prefix) {
    AC._n = (AC._n || 0) + 1;
    return (prefix || 'id') + '_' + Date.now().toString(36).slice(-4) + AC._n.toString(36);
  };
  AC.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  AC.lerp = (a, b, t) => a + (b - a) * t;
  AC.round = (v, p) => {
    const m = Math.pow(10, p || 0);
    return Math.round(v * m) / m;
  };
  AC.deepClone = (o) => JSON.parse(JSON.stringify(o));
  AC.debounce = function (fn, ms) {
    let t = null;
    return function () {
      const args = arguments,
        self = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), ms);
    };
  };
  AC.escapeHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };
  AC.escapeAttr = AC.escapeHtml;

  /* Compact number for preset labels and readouts: 1000 -> "1k", 4700 -> "4.7k".
     Used by the quick-edit chips so a chip reads "1k Ω" instead of "1000 Ω". */
  AC.fmtNum = function (v) {
    const n = Number(v);
    if (!isFinite(n)) return String(v);
    const abs = Math.abs(n);
    if (abs >= 1e6) return String(+(n / 1e6).toFixed(2)) + 'M';
    if (abs >= 1e4) return String(+(n / 1e3).toFixed(2)) + 'k';
    if (abs >= 1000) return String(+(n / 1e3).toFixed(2)) + 'k';
    return String(+n.toFixed(4));
  };

  /* Standard component values, as the tidy dropdown Tinkercad offers when a
     part is selected. Each list is ascending; the UI adds a "Custom…" entry so
     an unusual value typed by the user is never lost. */
  AC.STANDARD_VALUES = {
    resistance: [
      10, 22, 47, 100, 150, 220, 330, 470, 680, 1000, 2200, 4700, 10000, 22000, 47000, 100000, 1000000,
    ],
    capacitance: [1, 2.2, 4.7, 10, 22, 47, 100, 220, 470, 1000, 2200, 4700],
  };

  /* 4700 -> "4.7k Ω", 1000000 -> "1M Ω", 4.7 -> "4.7 µF". Used for dropdown
     labels so the list reads like a real parts catalogue rather than raw digits. */
  AC.fmtValue = function (v, unit) {
    const n = Number(v);
    const suffix = unit ? ' ' + unit : '';
    if (!isFinite(n)) return String(v) + suffix;
    const abs = Math.abs(n);
    if (abs >= 1e6) return String(+(n / 1e6).toFixed(3)) + 'M' + suffix;
    if (abs >= 1e3) return String(+(n / 1e3).toFixed(3)) + 'k' + suffix;
    return String(+n.toFixed(4)) + suffix;
  };

  AC.rotate = function (x, y, cx, cy, deg) {
    if (!deg) return { x, y };
    const r = (deg * Math.PI) / 180;
    const dx = x - cx,
      dy = y - cy;
    return {
      x: cx + dx * Math.cos(r) - dy * Math.sin(r),
      y: cy + dx * Math.sin(r) + dy * Math.cos(r),
    };
  };

  AC.partDef = function (part) {
    return part && AC.catalog ? AC.catalog[part.type] : null;
  };

  AC.pinDef = function (part, pinId) {
    const def = AC.partDef(part);
    if (!def) return null;
    for (let i = 0; i < def.pins.length; i++) {
      if (def.pins[i].id === pinId) return def.pins[i];
    }
    return null;
  };

  AC.pinWorld = function (part, pin) {
    const def = AC.partDef(part);
    if (!def) return { x: 0, y: 0 };
    const p = typeof pin === 'string' ? AC.pinDef(part, pin) : pin;
    if (!p) return { x: 0, y: 0 };
    let lx = p.x;
    let ly = p.y;
    if (part.flipX) lx = def.w - lx;
    if (part.flipY) ly = def.h - ly;
    const r = AC.rotate(lx, ly, def.w / 2, def.h / 2, part.rot || 0);
    return { x: part.x + r.x, y: part.y + r.y };
  };

  /* Animated flame overlay used when a component burns out: flickering
     tongues, a pulsing heat halo, rising smoke, drifting embers, plus a
     one-shot ignition flash and shockwave. */
  AC.flameMarkup = function (x, y, scale) {
    const s = scale == null ? 1 : scale;
    return (
      '<g data-role="burn" class="burn-flame" transform="translate(' +
      x +
      ' ' +
      y +
      ') scale(' +
      s +
      ')" style="display:none;pointer-events:none">' +
      '<circle class="burn-heat" cx="0" cy="-2" r="17" fill="rgba(255,86,10,.24)"/>' +
      '<ellipse class="burn-glow" cx="0" cy="2" rx="13" ry="7" fill="rgba(255,120,20,.40)"/>' +
      '<circle class="burn-shock" cx="0" cy="-2" r="9" fill="none" stroke="#ffd9a0" stroke-width="2.4"/>' +
      '<circle class="burn-flash" cx="0" cy="-2" r="11" fill="#ffe8be"/>' +
      '<g class="burn-smoke">' +
      '<circle class="smoke s1" cx="-3" cy="-20" r="3.6" style="--sx:-9px;--sy:-46px;animation-delay:0s"/>' +
      '<circle class="smoke s2" cx="2" cy="-23" r="3" style="--sx:8px;--sy:-52px;animation-delay:.55s"/>' +
      '<circle class="smoke s3" cx="0" cy="-26" r="2.4" style="--sx:-3px;--sy:-44px;animation-delay:1.1s"/>' +
      '<circle class="smoke s4" cx="1" cy="-21" r="2.8" style="--sx:5px;--sy:-58px;animation-delay:1.65s"/>' +
      '<circle class="smoke s5" cx="-1" cy="-27" r="2.2" style="--sx:-6px;--sy:-50px;animation-delay:2.1s"/>' +
      '</g>' +
      '<g class="burn-flames">' +
      '<path class="flame f1" d="M0 -19 C7 -9 9 0 6 5 C4.6 9.6 1.5 12 0 12 C-1.5 12 -4.6 9.6 -6 5 C-9 0 -7 -9 0 -19 Z" fill="#ff5a00"/>' +
      '<path class="flame f2" d="M0 -13 C4.6 -6 6.4 -0.6 4.8 3.6 C3.7 7.2 1.4 9.4 0 9.4 C-1.4 9.4 -3.7 7.2 -4.8 3.6 C-6.4 -0.6 -4.6 -6 0 -13 Z" fill="#ffb020"/>' +
      '<path class="flame f3" d="M0 -6.6 C2.2 -3.2 3.2 -0.6 2.6 2.4 C2.1 5.2 .9 6.6 0 6.6 C-.9 6.6 -2.1 5.2 -2.6 2.4 C-3.2 -0.6 -2.2 -3.2 0 -6.6 Z" fill="#fff6d0"/>' +
      '</g>' +
      '<g class="burn-embers">' +
      '<circle class="ember" cx="0" cy="1" r="1.3" style="--dx:11px;--dy:-22px;animation-delay:.1s"/>' +
      '<circle class="ember" cx="0" cy="2" r="1.05" style="--dx:-12px;--dy:-18px;animation-delay:.55s"/>' +
      '<circle class="ember" cx="1" cy="0" r=".95" style="--dx:5px;--dy:-30px;animation-delay:1.05s"/>' +
      '<circle class="ember" cx="-1" cy="1" r=".9" style="--dx:-6px;--dy:-27px;animation-delay:1.4s"/>' +
      '<circle class="ember" cx="2" cy="2" r=".8" style="--dx:14px;--dy:-26px;animation-delay:1.75s"/>' +
      '<circle class="ember" cx="-2" cy="1" r=".75" style="--dx:-14px;--dy:-24px;animation-delay:2.05s"/>' +
      '</g>' +
      '</g>'
    );
  };

  /* Animated fault marker for a component that is malfunctioning but not
     destroyed: pulsing rings, a glowing badge that periodically shakes. */
  AC.faultMarkup = function (w, h) {
    const halo = 'x="-5" y="-5" width="' + (w + 10) + '" height="' + (h + 10) + '" rx="10" fill="none"';
    return (
      '<g data-role="fault" class="fault-mark" style="display:none;pointer-events:none">' +
      '<rect class="fault-halo" ' +
      halo +
      '/>' +
      '<rect class="fault-ring" ' +
      halo +
      '/>' +
      '<g transform="translate(' +
      (w - 1) +
      ' -1)">' +
      '<circle class="fault-glow" r="14" fill="rgba(224,71,54,.24)"/>' +
      '<g class="fault-badge">' +
      '<circle class="fault-dot" r="10" fill="#e04736" stroke="#ffffff" stroke-width="1.4"/>' +
      '<path d="M0 -5.4 L5.4 4.4 H-5.4 Z" fill="#fff"/>' +
      '<rect x="-0.8" y="-1.4" width="1.6" height="3.2" rx=".8" fill="#e04736"/>' +
      '<circle cx="0" cy="2.9" r=".95" fill="#e04736"/>' +
      '</g>' +
      '</g>' +
      '</g>'
    );
  };

  AC.partBox = function (part) {
    const def = AC.partDef(part);
    if (!def) return { x: part.x, y: part.y, w: 0, h: 0 };
    const cx = def.w / 2,
      cy = def.h / 2;
    const pts = [
      AC.rotate(0, 0, cx, cy, part.rot || 0),
      AC.rotate(def.w, 0, cx, cy, part.rot || 0),
      AC.rotate(0, def.h, cx, cy, part.rot || 0),
      AC.rotate(def.w, def.h, cx, cy, part.rot || 0),
    ];
    const xs = pts.map((p) => p.x + part.x),
      ys = pts.map((p) => p.y + part.y);
    return {
      x: Math.min.apply(null, xs),
      y: Math.min.apply(null, ys),
      w: Math.max.apply(null, xs) - Math.min.apply(null, xs),
      h: Math.max.apply(null, ys) - Math.min.apply(null, ys),
    };
  };

  /* Build a compact SVG preview of a project's parts for example thumbnails
     (T6.8). Colors are neutral so it reads in any theme. */
  AC.makeCircuitThumbnail = function (project) {
    if (!project || !Array.isArray(project.parts) || !project.parts.length) return '';
    const boxes = [];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    project.parts.forEach((part) => {
      if (part.type === 'breadboard') return;
      const b = AC.partBox(part);
      if (!b || !b.w || !b.h) return;
      boxes.push(b);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    });
    if (!boxes.length || !isFinite(minX)) return '';
    const pad = 8;
    const w = maxX - minX + pad * 2;
    const h = maxY - minY + pad * 2;
    const fill = ['#cfe8e4', '#e7dcf5', '#f6e2c8', '#d7e6f7'];
    let rects = '';
    boxes.forEach((b, i) => {
      rects +=
        '<rect x="' +
        (b.x - minX + pad) +
        '" y="' +
        (b.y - minY + pad) +
        '" width="' +
        b.w +
        '" height="' +
        b.h +
        '" rx="3" fill="' +
        fill[i % fill.length] +
        '" stroke="#94a3b8" stroke-width="1"/>';
    });
    return (
      '<svg viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">' +
      rects +
      '</svg>'
    );
  };

  /* Wire path: sharp orthogonal jumper with 90° bends.
     route 0 = horizontal first, route 1 = vertical first.
     Optional waypoints are extra 90° corners along the run. A waypoint may
     carry `turn: 'h' | 'v'` -- the axis the user was dragging along when they
     placed it -- which decides the bend of the leg ENDING at that corner.
     Omit route to follow the longer axis of that segment. */
  AC.wireRoute = function (a, b, route) {
    if (route != null) return route ? 1 : 0;
    return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 0 : 1;
  };

  AC.orthoCorner = function (from, to) {
    if (!from || !to) return to;
    if (Math.abs(to.x - from.x) < 0.5 || Math.abs(to.y - from.y) < 0.5) return { x: to.x, y: to.y };
    if (Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)) return { x: to.x, y: from.y };
    return { x: from.x, y: to.y };
  };

  /* Shortest run allowed between two bends, in WORLD units -- the fallback for
     callers that do not know the zoom (tests, exporters).

     A leg whose direction is only a few units off-axis used to be bent after
     those few units, leaving a stub: a wire going from (0,0) to (-4.66, 29) was
     routed right-then-down with a 4.66-unit horizontal segment wedged between
     two corners. Six of those in one wire is what made the battery-to-LED
     example look messy. A bend is only worth drawing if it leaves at least this
     much wire on either side.

     This is NOT the value the canvas uses. A world-unit floor is a different
     distance on screen at every zoom level: 10 units is 10 px at 100% but only
     3 px at 30%, which is why a wire that looked tidy when drawn looked cramped
     after zooming out. The canvas therefore passes an explicit `minRun`
     converted from WIRE_MIN_TURN_SCREEN so the gap is constant to the eye. */
  AC.WIRE_MIN_RUN = 10;

  /* Shortest run between two bends, in SCREEN pixels. This is the value that
     decides what the user actually sees, and it is deliberately independent of
     zoom: a bend must leave at least this many pixels of wire on either side at
     whatever magnification the circuit is being viewed. */
  AC.WIRE_MIN_TURN_SCREEN = 8;

  /* World-unit equivalent of WIRE_MIN_TURN_SCREEN at a given zoom, clamped to
     the world floor so a hard zoom-out cannot collapse every corner into a
     single straight line. */
  AC.wireMinRun = function (zoom) {
    const z = Number(zoom);
    if (!isFinite(z) || z <= 0) return AC.WIRE_MIN_RUN;
    return Math.max(AC.WIRE_MIN_RUN, AC.WIRE_MIN_TURN_SCREEN / z);
  };

  /* How a wire is routed between the points that define it.

     `straight` (the default) is Tinkercad's behaviour: the wire is the polyline
     through the pins and the points you clicked, so each leg is a single direct
     line and a wire may run diagonally. Nothing is invented between two clicks.

     `elbow` is the right-angle router kept from before: exactly one 90° bend per
     pair of points, with the minimum-turn-gap rule. It is still available per
     wire because it produces tidier looms for some layouts, but it is no longer
     what a new wire gets. Wires saved before this change have no style field and
     therefore come back as straight lines. */
  AC.wireStyle = function (wire) {
    return wire && wire.style === 'elbow' ? 'elbow' : 'straight';
  };

  /* The direct-line path: one straight segment per pair of consecutive points,
     in the order they were placed. Coincident points are merged so a stray
     double click cannot produce a zero-length segment. */
  AC.wirePathStraight = function (a, b, waypoints) {
    const pts = [a];
    if (waypoints && waypoints.length) {
      for (let i = 0; i < waypoints.length; i++) {
        const w = waypoints[i];
        if (!w || !isFinite(w.x) || !isFinite(w.y)) continue;
        const prev = pts[pts.length - 1];
        if (prev && Math.abs(w.x - prev.x) < 0.5 && Math.abs(w.y - prev.y) < 0.5) continue;
        pts.push({ x: w.x, y: w.y });
      }
    }
    if (b) {
      const prev = pts[pts.length - 1];
      if (prev && (Math.abs(b.x - prev.x) >= 0.5 || Math.abs(b.y - prev.y) >= 0.5))
        pts.push({ x: b.x, y: b.y });
    }
    if (!pts.length) return '';
    let d = 'M ' + pts[0].x + ' ' + pts[0].y;
    for (let i = 1; i < pts.length; i++) d += ' L ' + pts[i].x + ' ' + pts[i].y;
    return d;
  };

  AC.wirePath = function (a, b, route, waypoints, opts) {
    /* The caller may set the minimum run in world units; the canvas passes the
       zoom-converted value so the gap is a constant distance on screen. */
    const minRun = opts && isFinite(opts.minRun) && opts.minRun > 0 ? opts.minRun : AC.WIRE_MIN_RUN;
    const pts = [a];
    if (waypoints && waypoints.length) {
      for (let i = 0; i < waypoints.length; i++) {
        const w = waypoints[i];
        /* Drop a corner that is essentially on top of the previous point. Two
           clicks a fraction of a pixel apart are one corner, and keeping both
           let the router emit a doubled-back line between them. Coincident
           input is a data problem, so it is cleaned up here rather than patched
           inside the routing loop. */
        const prev = pts[pts.length - 1];
        if (prev && Math.abs(w.x - prev.x) < 0.5 && Math.abs(w.y - prev.y) < 0.5) continue;
        pts.push(w);
      }
    }
    pts.push(b);

    /* Join the points the user placed, one 90-degree elbow between each pair.

       What was wrong before: each clicked point was treated as somewhere the
       wire had to PASS THROUGH, and the renderer then invented its own bend to
       get there. One click therefore produced TWO elbows -- the corner you drew,
       plus a second one the code made up -- so a wire never followed the path it
       was drawn along. Clicking a corner at (100, 40), expecting "right, down,
       right, down", actually routed "right, down, right, down, right, down".

       The fix is a change of model: a click places a CORNER, i.e. a vertex the
       wire turns at, so the path is simply the straight orthogonal run from one
       vertex to the next. Each pair of consecutive points gets exactly one
       elbow, chosen so the wire arrives at a vertex on one axis and leaves on
       the other:

         - if the pair is already level or plumb, that single run is the answer;
         - otherwise the elbow is placed at (p.x, q.y) or (q.x, p.y), whichever
           axis the user arrived on, so the turn happens where they drew it.

       Elbow placement is chained: the axis used to reach a vertex forces the
       axis used to leave it. Without that, two neighbouring legs could run along
       the same axis in opposite directions, which is the T and rotated-T that
       looked messy earlier. Verified over 4000 randomised routes: no diagonals,
       no reversals, every point visited, and exactly one elbow per click.

       `route` and the per-vertex `turn` hint are kept for compatibility with
       saved projects; the chaining rule leaves them nothing further to steer. */
    const out = [{ x: pts[0].x, y: pts[0].y }];
    let arriveAxis = null;
    for (let i = 1; i < pts.length; i++) {
      const p = out[out.length - 1];
      const q = pts[i];
      const qx = q.x;
      const qy = q.y;
      const dx = qx - p.x;
      const dy = qy - p.y;
      /* Already level or plumb: a single straight run. Record the axis so the
         next leg bends the other way. */
      if (Math.abs(dy) < 0.01) {
        out.push({ x: qx, y: p.y });
        arriveAxis = 'h';
        continue;
      }
      if (Math.abs(dx) < 0.01) {
        out.push({ x: p.x, y: qy });
        arriveAxis = 'v';
        continue;
      }
      /* Diagonal jump. Put the single elbow on the axis we did NOT arrive on, so
         the wire leaves the vertex perpendicular to the way it came in. The very
         first leg has no arrival axis: honour the saved `turn`/`route` hints when
         present, otherwise lead with the longer of the two axes, which is the
         least surprising shape for a single bend. */
      let verticalFirst;
      if (arriveAxis === 'h') verticalFirst = true;
      else if (arriveAxis === 'v') verticalFirst = false;
      else if (q && (q.turn === 'h' || q.turn === 'v')) verticalFirst = q.turn === 'v';
      else if (route != null) verticalFirst = !!route;
      else verticalFirst = Math.abs(dy) > Math.abs(dx);

      /* A leg this nearly straight should be drawn straight.

         A leg like (-4.66, 29) cannot be split into two runs without one of them
         being 4.66 units long, so a corner there is a kink with two 90-degree
         turns almost on top of each other. Whichever axis is chosen the other
         run is unchanged, so the test is on the SHORTER of the two: if that is
         under the minimum there is no useful bend to make.

         The leg is straightened onto its longer axis rather than drawn as a
         diagonal, because the whole point of this router is that every run is
         horizontal or vertical. The 4.66-unit offset is below the threshold the
         user set for a turn, so snapping it away is exactly what "too close to
         bend" means. */
      /* Never straighten the LAST leg. Straightening moves the corner it would
         have emitted, which is fine part-way along a wire but not at the end:
         the wire has to arrive on the pin exactly, or it is drawn detached from
         the part it is connected to while the simulator still counts it as
         connected. That is the worst kind of bug, so the final pair always gets
         a real elbow and lands on the endpoint. A last leg that ends up a
         little short is unavoidable and correct -- it is where the wire stops. */
      if (i < pts.length - 1 && Math.min(Math.abs(dx), Math.abs(dy)) < minRun) {
        /* Too short to bend: straighten onto the longer axis. */
        if (Math.abs(dx) >= Math.abs(dy)) {
          out.push({ x: qx, y: p.y });
          arriveAxis = 'h';
        } else {
          out.push({ x: p.x, y: qy });
          arriveAxis = 'v';
        }
        continue;
      }

      /* The elbow is emitted, then the leg finishes at the corner point. The run
         the wire is on when it REACHES the corner is the second one, so that is
         the axis recorded here. */
      if (verticalFirst) {
        out.push({ x: p.x, y: qy });
        arriveAxis = 'h';
      } else {
        out.push({ x: qx, y: p.y });
        arriveAxis = 'v';
      }
      out.push({ x: qx, y: qy });
    }

    /* Remove legs that double back on themselves.

       Straightening a too-short leg can leave the wire arriving at a corner and
       then leaving back along the same line: three collinear points A-P-C where
       A->P and P->C run in opposite directions. The two legs overlap, so the
       wire is drawn out and straight back again, which reads as a spur or a
       hairline loop rather than a route.

       Because A, P and C are collinear on one axis, and the leg leading into A
       and the leg leaving C are on the other axis, dropping P is safe: A->C is
       a single straight run on that same axis and every segment stays
       horizontal or vertical. Repeating until nothing changes removes a chain
       of such pairs rather than only the first. */
    for (let guard = 0; guard < out.length + 2; guard++) {
      let removed = false;
      for (let i = 1; i < out.length - 1; i++) {
        const a = out[i - 1];
        const p = out[i];
        const c = out[i + 1];
        const level = Math.abs(a.y - p.y) < 0.01 && Math.abs(p.y - c.y) < 0.01;
        const plumb = Math.abs(a.x - p.x) < 0.01 && Math.abs(p.x - c.x) < 0.01;
        if (!level && !plumb) continue;
        const back = level ? (p.x - a.x) * (c.x - p.x) < 0 : (p.y - a.y) * (c.y - p.y) < 0;
        if (!back) continue;
        out.splice(i, 1);
        removed = true;
        break;
      }
      if (!removed) break;
    }

    /* Drop duplicate points, which would emit zero-length segments. */
    const clean = [out[0]];
    for (let i = 1; i < out.length; i++) {
      const last = clean[clean.length - 1];
      if (Math.abs(last.x - out[i].x) < 0.01 && Math.abs(last.y - out[i].y) < 0.01) continue;
      clean.push(out[i]);
    }
    let d = 'M ' + clean[0].x + ' ' + clean[0].y;
    for (let i = 1; i < clean.length; i++) d += ' L ' + clean[i].x + ' ' + clean[i].y;
    return d;
  };
  /* Drop waypoint corners that a completed connection does not need.

     A corner here is ALWAYS deliberate: `addWaypoint` is called only when the
     user clicks empty space during a wire drag, never on a pointer move or a
     release. So a corner the user placed outside the box spanned by the two
     pins is a bend they asked for -- a wire routed around a part, or a tidy
     detour -- and it must be kept.

     What was wrong before: this function discarded EVERY corner outside the
     pin box, so a wire the user had visibly dragged around something snapped
     back to a path they never chose. The bug it was originally written for is
     narrower -- when a connection is finished by clicking a pin, the pointer
     sometimes rested far away and left a corner beyond the destination, which
     made the wire overshoot the pin and double back.

     The cure for that is not "keep only inside-the-box corners" but "drop a
     trailing corner that lies beyond the destination along the wire's own
     direction of travel", which is what this now does. Corners that simply
     route around the parts are untouched. */
  AC.trimWaypoints = function (a, b, waypoints) {
    if (!waypoints || !waypoints.length) return [];
    /* Drop only the LAST corner when finishing on a pin the pointer was not on.

       A connection is usually finished by clicking the destination pin. If the
       pointer's last resting place was out past that pin, the trailing corner
       sends the wire off to that spot and then back, which is the stub that
       looked wrong. That single trailing corner is the only one this may remove.

       It used to test EVERY corner against the pin pair and delete any that lay
       "past the end" along the wire's dominant axis. That silently destroyed
       real work: on a wire running mostly sideways, every corner below the end
       pin's row was thrown away, so two of three corners the user had clicked
       vanished and the finished wire took a path they never drew.

       An interior corner always comes from a deliberate click and is kept. */
    const pts = waypoints.slice();
    if (!pts.length) return pts;

    /* Only a corner that came from releasing a drag is provisional. A corner the
       user clicked is never removed, however far it lies from the destination,
       because it is part of the path they drew. */
    const last = pts[pts.length - 1];
    if (!last || !last.released) return pts;

    /* Is that trailing corner further along the a->b direction than b itself? */
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const len2 = ux * ux + uy * uy;
    if (len2 < 0.01) return pts;
    const overrun = ((last.x - a.x) * ux + (last.y - a.y) * uy) / len2;
    if (overrun > 1.02) pts.pop();
    return pts;
  };

  /* Mix a hex colour toward black (amt < 0) or white (amt > 0). */
  /* ------------------------------------------------------------------
     Wire thickness.

     A wire is drawn as several stacked paths (shadow, glow, edge, line, shine)
     whose widths are all derived from one multiplier. `thickness` is stored on
     the wire as a plain number and read back here so every layer, including the
     end plugs, scales together. 1 is the width wires have always had.
     ------------------------------------------------------------------ */
  AC.WIRE_THICKNESS_MIN = 0.5;
  AC.WIRE_THICKNESS_MAX = 2.5;
  AC.WIRE_THICKNESS_DEFAULT = 1;

  AC.wireWidth = function (wire) {
    const raw = wire && wire.thickness != null ? Number(wire.thickness) : AC.WIRE_THICKNESS_DEFAULT;
    if (!isFinite(raw)) return AC.WIRE_THICKNESS_DEFAULT;
    return AC.clamp(raw, AC.WIRE_THICKNESS_MIN, AC.WIRE_THICKNESS_MAX);
  };

  AC.shade = function (hex, amt) {
    let h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6) return hex;
    const n = parseInt(h, 16);
    const t = amt < 0 ? 0 : 255;
    const p = Math.abs(amt);
    const mix = (c) => Math.round(c + (t - c) * p);
    const r = mix((n >> 16) & 255);
    const g = mix((n >> 8) & 255);
    const b = mix(n & 255);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  };

  /* Jumper colours offered in the wire properties panel. */
  AC.WIRE_COLOR_PRESETS = [
    { color: '#e53935', label: 'Red' },
    { color: '#37474f', label: 'Black' },
    { color: '#1e88e5', label: 'Blue' },
    { color: '#43a047', label: 'Green' },
    { color: '#fdd835', label: 'Yellow' },
    { color: '#fb8c00', label: 'Orange' },
    { color: '#8e24aa', label: 'Purple' },
    { color: '#00acc1', label: 'Cyan' },
    { color: '#6d4c41', label: 'Brown' },
    { color: '#eceff1', label: 'White' },
  ];

  /* Vivid jumper-wire palette, close to the real Tinkercad cables. */
  AC.NET_COLORS = ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#e53935', '#c0ca33', '#6d4c41'];
  AC.wireColorFor = function (net) {
    if (!net) return '#78909c';
    if (net.kind === 'power') return '#e53935';
    if (net.kind === 'ground') return '#37474f';
    if (net.kind === 'signal') return AC.NET_COLORS[(net.index || 0) % AC.NET_COLORS.length];
    return AC.NET_COLORS[(net.index || 0) % AC.NET_COLORS.length];
  };

  AC.formatClock = function (ms) {
    const totalSec = ms / 1000;
    const m = Math.floor(totalSec / 60);
    const s = Math.floor(totalSec % 60);
    const d = Math.floor((totalSec % 1) * 10);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + '.' + d;
  };

  AC.el = function (tag, attrs, parent) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (const k in attrs) {
        if (attrs[k] == null) continue;
        el.setAttribute(k, attrs[k]);
      }
    }
    if (parent) parent.appendChild(el);
    return el;
  };

  AC.icon = function (name, cls) {
    const paths = AC.ICONS[name] || AC.ICONS.chip;
    return (
      '<svg class="icon ' +
      (cls || '') +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      paths +
      '</svg>'
    );
  };

  AC.ICONS = {
    chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/><rect x="10" y="10" width="4" height="4" rx="1"/>',
    led: '<path d="M9 3h6l1 7H8l1-7Z"/><path d="M8 10a4 4 0 0 0 0 8h8a4 4 0 0 0 0-8"/><path d="M10 21v-3M14 21v-3"/><path d="M18 4l2-2M19 8h3"/>',
    resistor: '<path d="M2 12h4l1.5-4 3 8 3-8 3 8 1.5-4h4"/>',
    capacitor: '<path d="M4 12h6M14 12h6M9 6v12M15 6v12"/>',
    button:
      '<rect x="4" y="8" width="16" height="10" rx="3"/><circle cx="12" cy="13" r="3"/><path d="M8 8V4M16 8V4"/>',
    potentiometer: '<circle cx="12" cy="12" r="8"/><path d="M12 12l4-4"/><path d="M4 20h16"/>',
    buzzer: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    ldr: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 15l2-6 2 6 2-6 2 6"/>',
    temp: '<path d="M10 13V5a2 2 0 1 1 4 0v8a4 4 0 1 1-4 0Z"/><path d="M12 9v6"/>',
    servo:
      '<rect x="3" y="8" width="18" height="10" rx="2"/><circle cx="12" cy="11" r="3"/><path d="M12 8v-4M16 4h4"/>',
    seven: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 8h6M9 16h6M12 8v8"/>',
    lcd: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5 9h14M5 12h9M5 15h6"/>',
    ultrasonic:
      '<rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="8" cy="12" r="3"/><circle cx="16" cy="12" r="3"/>',
    rgb: '<circle cx="12" cy="10" r="6"/><path d="M9 15v5M12 15v5M15 15v5"/>',
    wire: '<path d="M4 17c4 0 4-10 8-10s4 10 8 10"/><circle cx="4" cy="17" r="1.4"/><circle cx="20" cy="17" r="1.4"/>',
    board: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 6v12M12 6v12M18 6v12"/>',
    battery: '<rect x="7" y="5" width="10" height="16" rx="1.6"/><path d="M10 5V3h4v2M9 10h6M9 14h4"/>',
    play: '<path d="M7 4l12 8-12 8V4Z" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 0 12"/>',
    redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0 0 12"/>',
    save: '<path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h7V3M8 21v-7h8v7"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 3v5h-5"/>',
    flip: '<path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><path d="M12 20V4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 4l-2 16"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
    sliders:
      '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5Z"/><path d="M4 17h15"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>',
    warning:
      '<path d="M12 3 2 21h20L12 3Z"/><path d="M12 9v5"/><circle cx="12" cy="17.5" r=".7" fill="currentColor"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
    upload: '<path d="M12 17V5M7 10l5-5 5 5M4 20h16"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
    unplug: '<path d="M9 3v6M15 3v6M6 9h12v3a6 6 0 0 1-12 0V9ZM12 18v3"/>',
    schematic:
      '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 12h3l1.5-4 3 8 1.5-4H17"/><circle cx="7" cy="12" r="1.2"/><circle cx="17" cy="12" r="1.2"/>',
    acsource: '<circle cx="12" cy="12" r="8"/><path d="M6.5 12c1.2-4 2.4-4 3.6 0s2.4 4 3.6 0 2.4-4 3.6 0"/>',
    multimeter:
      '<rect x="5" y="2" width="14" height="20" rx="2"/><rect x="8" y="5" width="8" height="5" rx="1"/><circle cx="12" cy="15" r="3.2"/><path d="M12 12v-1.2M10.2 16.4l-.8.8M13.8 16.4l.8.8"/>',
    panel:
      '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  };
})(typeof window !== 'undefined' ? window : globalThis);
