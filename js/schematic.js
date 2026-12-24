/* CircuitLab — schematic view: tidy IEEE-style symbols, auto-layout and
   orthogonal net routing. Pure functions so they can be unit-tested.

   Everything works in "schematic space" (its own coordinate system). The
   renderer in canvas.js maps schematic space to the canvas world so the same
   pan/zoom and selection code keeps working.

   Label conventions (so text never collides with the drawing):
     • value / state text goes *below* the symbol body, in resLabel;
     • internal pin names sit inside the symbol box, in its own clear band;
     • floating reference names (SW, BZ, …) go above the body, in refLabel;
     • every label carries a paper-coloured halo so a stranded wire behind it
       never makes it unreadable. */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const INK = '#111827';
  const MUTED = '#64748b';
  const WIRE = '#1f2937';
  const PAPER = '#ffffff';
  const FONT = 'font-family="ui-monospace,Consolas,\'JetBrains Mono\',monospace"';

  const esc = (s) => AC.escapeHtml(s == null ? '' : String(s));

  function fmt(v) {
    if (v == null) return '';
    const n = Number(v);
    if (!isFinite(n)) return String(v);
    if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + ' M';
    if (n >= 1e3) return (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + ' k';
    return String(n);
  }

  /* ------------------------------------------------------------------ */
  /* Drawing primitives                                                 */
  /* ------------------------------------------------------------------ */

  function lead(x1, y1, x2, y2, color, width) {
    return (
      '<line x1="' +
      x1 +
      '" y1="' +
      y1 +
      '" x2="' +
      x2 +
      '" y2="' +
      y2 +
      '" stroke="' +
      (color || INK) +
      '" stroke-width="' +
      (width || 1.6) +
      '"/>'
    );
  }

  function pinDot(x, y) {
    return '<circle class="sch-anchor" cx="' + x + '" cy="' + y + '" r="2.1" fill="' + INK + '"/>';
  }

  /* Text with a paper-coloured halo so overlapping wires stay behind it. */
  function label(x, y, text, opts) {
    opts = opts || {};
    const size = opts.size || 9;
    return (
      '<text class="sch-label" x="' +
      x +
      '" y="' +
      y +
      '" text-anchor="' +
      (opts.anchor || 'middle') +
      '" font-size="' +
      size +
      '" fill="' +
      (opts.fill || MUTED) +
      '" stroke="' +
      (opts.halo || PAPER) +
      '" stroke-width="' +
      (opts.halo === 'none' ? 0 : size * 0.36) +
      '" stroke-linejoin="round" paint-order="stroke" ' +
      FONT +
      '>' +
      esc(text) +
      '</text>'
    );
  }

  /* Part value / live state, centred under the body (never on a pin lead). */
  function resLabel(part, text, opts) {
    opts = opts || {};
    return label(opts.x || 0, opts.y || 0, text, {
      size: opts.size || 8,
      fill: opts.fill || INK,
      anchor: opts.anchor,
    });
  }

  /* Floating reference name (SW, BZ…), centred above the body. */
  function refLabel(x, y, text, opts) {
    opts = opts || {};
    return label(x, y, text, { size: opts.size || 8, fill: opts.fill || MUTED });
  }

  /* Pin names inside a box, laid out along the bottom band. */
  function pinBand(ids, x0, x1, y) {
    const n = ids.length;
    let out = '';
    ids.forEach((id, i) => {
      const x = n === 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (n - 1);
      out += label(x, y, id, { size: 6.5, fill: MUTED, halo: 'none' });
    });
    return out;
  }

  /* Ground symbol: a stub plus stacked decreasing bars, drawn downwards from
     (x,y). Never carries text, so it can never collide with a label. */
  function groundMark(x, y, len) {
    const L = len == null ? 12 : len;
    const y1 = y + L * 0.35;
    const y2 = y + L * 0.65;
    const y3 = y + L;
    return (
      '<g class="sch-gnd" stroke="' +
      INK +
      '" stroke-width="1.5" fill="none">' +
      '<line x1="' +
      x +
      '" y1="' +
      y +
      '" x2="' +
      x +
      '" y2="' +
      y1 +
      '"/>' +
      '<line x1="' +
      (x - 8) +
      '" y1="' +
      y1 +
      '" x2="' +
      (x + 8) +
      '" y2="' +
      y1 +
      '" stroke-width="2"/>' +
      '<line x1="' +
      (x - 5) +
      '" y1="' +
      y2 +
      '" x2="' +
      (x + 5) +
      '" y2="' +
      y2 +
      '"/>' +
      '<line x1="' +
      (x - 2) +
      '" y1="' +
      y3 +
      '" x2="' +
      (x + 2) +
      '" y2="' +
      y3 +
      '"/>' +
      '</g>'
    );
  }

  /* Supply / rail chevron pointing up from (x,y). */
  function vccMark(x, y, len) {
    const L = len == null ? 10 : len;
    return (
      '<g class="sch-vcc" stroke="' +
      INK +
      '" stroke-width="1.5" fill="none">' +
      '<line x1="' +
      x +
      '" y1="' +
      y +
      '" x2="' +
      x +
      '" y2="' +
      (y - L) +
      '"/>' +
      '<path d="M' +
      (x - 5) +
      ' ' +
      (y - L + 4) +
      ' L' +
      x +
      ' ' +
      (y - L) +
      ' L' +
      (x + 5) +
      ' ' +
      (y - L + 4) +
      '"/>' +
      '</g>'
    );
  }

  /* ------------------------------------------------------------------ */
  /* Symbol library                                                     */
  /*                                                                    */
  /* Each symbol is described in a local coordinate box (w x h). `pins`  */
  /* gives each part-pin an anchor {x,y,side}.                            */
  /*                                                                    */
  /* Pin anchors sit at the OUTER TIP of a short stub, not on the body   */
  /* outline. A wire that starts exactly on a box edge is what makes a   */
  /* diagram hard to read: the reader cannot tell whether the line joins */
  /* that box or merely passes behind it. Every real schematic draws pins */
  /* as stubs that stick out, so the join is unambiguous. Keep PIN_STUB  */
  /* in sync between the anchor maths and the drawn lead.                */
  /* ------------------------------------------------------------------ */

  const PIN_STUB = 10;

  /* Box for a body of w x h whose pins stick out on the given sides.
     `stubs` is a set of sides, e.g. {left:true,right:true}. The returned box
     includes the stub length on each side, and `off` is the distance from the
     box origin to the body origin. */
  function boxWithStubs(w, h, stubs, len) {
    const L = len == null ? PIN_STUB : len;
    const left = !!(stubs && stubs.left);
    const right = !!(stubs && stubs.right);
    const top = !!(stubs && stubs.top);
    const bottom = !!(stubs && stubs.bottom);
    return {
      w: w + (left ? L : 0) + (right ? L : 0),
      h: h + (top ? L : 0) + (bottom ? L : 0),
      off: { x: left ? L : 0, y: top ? L : 0 },
    };
  }

  /* The tip of a pin stub, in symbol-box coordinates. `bx/by` is the body
     origin inside the box (i.e. boxWithStubs().off), and `x/y` is the point on
     the body edge the stub grows from. */
  function stubTip(side, x, y, off, len) {
    const L = len == null ? PIN_STUB : len;
    const bx = off.x;
    const by = off.y;
    if (side === 'left') return { x: bx + x - L, y: by + y };
    if (side === 'right') return { x: bx + x + L, y: by + y };
    if (side === 'top') return { x: bx + x, y: by + y - L };
    if (side === 'bottom') return { x: bx + x, y: by + y + L };
    return { x: bx + x, y: by + y };
  }

  /* Draw a stub from the body edge out to its tip. */
  function stubLine(side, x, y, off, len, color) {
    const L = len == null ? PIN_STUB : len;
    const bx = off.x;
    const by = off.y;
    const t = stubTip(side, x, y, off, L);
    return lead(bx + x, by + y, t.x, t.y, color || INK, 1.6);
  }

  const SYM = {};

  SYM.resistor = function () {
    const B = { w: 72, h: 26 };
    const box = boxWithStubs(B.w, B.h, { left: true, right: true });
    return {
      w: box.w,
      h: box.h,
      pins: {
        1: Object.assign(stubTip('left', 0, 13, box.off), { side: 'left' }),
        2: Object.assign(stubTip('right', B.w, 13, box.off), { side: 'right' }),
      },
      draw: function (part) {
        const y = 13;
        return (
          '<g transform="translate(' +
          box.off.x +
          ',' +
          box.off.y +
          ')">' +
          '<path d="M0 ' +
          y +
          ' H16 l4 -7 6 14 6 -14 6 14 6 -14 4 7 H' +
          B.w +
          '" fill="none" stroke="' +
          INK +
          '" stroke-width="1.6" stroke-linejoin="miter"/>' +
          resLabel(part, fmt(part.props && part.props.value) + ' Ω', { x: B.w / 2, y: 30 }) +
          '</g>' +
          stubLine('left', 0, y, box.off) +
          stubLine('right', B.w, y, box.off)
        );
      },
    };
  };

  SYM.capacitor = function () {
    const B = { w: 56, h: 32 };
    const box = boxWithStubs(B.w, B.h, { left: true, right: true });
    return {
      w: box.w,
      h: box.h,
      pins: {
        1: Object.assign(stubTip('left', 0, 16, box.off), { side: 'left' }),
        2: Object.assign(stubTip('right', B.w, 16, box.off), { side: 'right' }),
      },
      draw: function (part) {
        return (
          '<g transform="translate(' +
          box.off.x +
          ',' +
          box.off.y +
          ')">' +
          '<line x1="22" y1="4" x2="22" y2="28" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          '<line x1="32" y1="4" x2="32" y2="28" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          lead(0, 16, 22, 16) +
          lead(32, 16, 56, 16) +
          label(15, 8, '+', { size: 9, fill: INK, halo: 'none' }) +
          resLabel(part, fmt(part.props && part.props.value) + ' µF', { x: 27, y: 36 }) +
          '</g>' +
          stubLine('left', 0, 16, box.off) +
          stubLine('right', B.w, 16, box.off)
        );
      },
    };
  };

  function ledColor(props) {
    const map = {
      red: '#dc2626',
      green: '#16a34a',
      blue: '#2563eb',
      yellow: '#eab308',
      orange: '#ea580c',
      white: '#e2e8f0',
      purple: '#7c3aed',
    };
    return map[(props && props.color) || 'red'] || '#dc2626';
  }

  SYM.led = function () {
    const B = { w: 48, h: 30 };
    const box = boxWithStubs(B.w, B.h, { left: true, right: true });
    return {
      w: box.w,
      h: box.h,
      pins: {
        A: Object.assign(stubTip('left', 0, 15, box.off), { side: 'left' }),
        C: Object.assign(stubTip('right', B.w, 15, box.off), { side: 'right' }),
      },
      draw: function (part) {
        const c = ledColor(part.props);
        return (
          '<g data-role="led-sym" transform="translate(' +
          box.off.x +
          ',' +
          box.off.y +
          ')">' +
          '<circle cx="22" cy="15" r="14" fill="' +
          c +
          '" fill-opacity="0.12"/>' +
          '<path data-role="led-body" d="M17 5 L17 25 L31 15 Z" fill="' +
          c +
          '" fill-opacity="0.22" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<line x1="31" y1="5" x2="31" y2="25" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          /* Internal leads join the body edge to the diode. Without these the
             symbol has a visible gap between its stub and the triangle. */
          lead(0, 15, 17, 15) +
          lead(31, 15, B.w, 15) +
          '<path d="M35 3 l6 -6 M41 -3 h-3.4 M41 -3 v3.4 M34 11 l6 -6" fill="none" stroke="' +
          INK +
          '" stroke-width="1.1"/>' +
          '<g data-role="glow" opacity="0" display="none"><circle cx="24" cy="15" r="13" fill="' +
          c +
          '" opacity="0.5"/></g>' +
          '</g>' +
          stubLine('left', 0, 15, box.off) +
          stubLine('right', B.w, 15, box.off)
        );
      },
    };
  };

  SYM['rgb-led'] = function () {
    return {
      w: 72,
      h: 42,
      pins: {
        R: { x: 0, y: 9, side: 'left' },
        C: { x: 0, y: 21, side: 'left' },
        G: { x: 0, y: 33, side: 'left' },
        B: { x: 72, y: 21, side: 'right' },
      },
      draw: function () {
        return (
          '<g data-role="rgb-sym">' +
          '<path d="M40 7 L40 35 L58 21 Z" fill="#e6e9ee" fill-opacity="0.5" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<line x1="58" y1="7" x2="58" y2="35" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          lead(0, 9, 40, 9, '#dc2626', 1.4) +
          lead(0, 21, 40, 21, '#16a34a', 1.4) +
          lead(0, 33, 40, 33, '#2563eb', 1.4) +
          lead(58, 21, 72, 21) +
          /* lead tags sit on the incoming wire, left of the body */
          label(6, 6, 'R', { size: 6.5, fill: '#dc2626' }) +
          label(6, 18, 'G', { size: 6.5, fill: '#16a34a' }) +
          label(6, 30, 'B', { size: 6.5, fill: '#2563eb' }) +
          '</g>'
        );
      },
    };
  };

  SYM['battery-9v'] = function () {
    return {
      w: 44,
      h: 46,
      pins: { '+': { x: 22, y: 0, side: 'top' }, '-': { x: 22, y: 46, side: 'bottom' } },
      draw: function (part) {
        const v = part.props && part.props.voltage != null ? part.props.voltage : 9;
        return (
          '<line x1="22" y1="0" x2="22" y2="12" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<line x1="8" y1="12" x2="36" y2="12" stroke="' +
          INK +
          '" stroke-width="3"/>' +
          '<line x1="13" y1="18" x2="31" y2="18" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          '<line x1="8" y1="24" x2="36" y2="24" stroke="' +
          INK +
          '" stroke-width="3"/>' +
          '<line x1="13" y1="30" x2="31" y2="30" stroke="' +
          INK +
          '" stroke-width="1.8"/>' +
          '<line x1="22" y1="30" x2="22" y2="46" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          label(26, 9, '+', { size: 11, fill: INK, anchor: 'start', halo: 'none' }) +
          label(26, 40, '−', { size: 11, fill: INK, anchor: 'start', halo: 'none' }) +
          label(0, 9, v + 'V', { size: 8, fill: INK, anchor: 'end' })
        );
      },
    };
  };

  SYM['ac-source'] = function () {
    return {
      w: 56,
      h: 52,
      pins: { 1: { x: 28, y: 0, side: 'top' }, 2: { x: 28, y: 52, side: 'bottom' } },
      draw: function (part) {
        const v = part.props && part.props.voltage != null ? part.props.voltage : 5;
        return (
          '<line x1="28" y1="0" x2="28" y2="14" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<circle cx="28" cy="26" r="12" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<path d="M20 26 c2 -6 4 -6 8 0 s6 6 8 0" fill="none" stroke="' +
          INK +
          '" stroke-width="1.4"/>' +
          '<line x1="28" y1="38" x2="28" y2="52" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          label(42, 29, v + 'V', { size: 8, fill: INK, anchor: 'start' })
        );
      },
    };
  };

  /* Four-pin tact switch. Two contact pairs are bridged inside the part, so
     the symbol shows one contact pair plus the button actuator (a proper
     pushbutton glyph), with the reference name above the body. */
  SYM.button = function () {
    return {
      w: 56,
      h: 40,
      pins: {
        1: { x: 0, y: 16, side: 'left' },
        2: { x: 0, y: 34, side: 'left' },
        3: { x: 56, y: 16, side: 'right' },
        4: { x: 56, y: 34, side: 'right' },
      },
      draw: function () {
        return (
          '<circle cx="18" cy="25" r="2.2" fill="' +
          INK +
          '"/>' +
          '<circle cx="38" cy="25" r="2.2" fill="' +
          INK +
          '"/>' +
          '<path d="M18 25 L38 19" stroke="' +
          INK +
          '" stroke-width="1.6" fill="none"/>' +
          '<line x1="20" y1="34" x2="36" y2="34" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<line x1="28" y1="34" x2="28" y2="29" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<line x1="24" y1="34" x2="32" y2="34" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          lead(0, 16, 18, 16) +
          lead(18, 16, 18, 22.8) +
          lead(38, 16, 38, 22.8) +
          lead(38, 16, 56, 16) +
          lead(0, 34, 18, 34) +
          lead(38, 34, 56, 34) +
          refLabel(28, 13, 'SW')
        );
      },
    };
  };

  SYM.potentiometer = function () {
    return {
      w: 64,
      h: 48,
      pins: {
        1: { x: 0, y: 36, side: 'left' },
        3: { x: 64, y: 36, side: 'right' },
        2: { x: 46, y: 0, side: 'top' },
      },
      draw: function (part) {
        const v = part.props && part.props.value != null ? part.props.value : 50;
        return (
          lead(0, 36, 10, 36) +
          lead(54, 36, 64, 36) +
          '<path d="M12 36 H18 l4 -6 6 12 6 -12 6 12 4 -6 H52" fill="none" stroke="' +
          INK +
          '" stroke-width="1.4"/>' +
          /* wiper lead on the right so it never runs through the % label */
          lead(46, 0, 46, 21) +
          '<path d="M42 21 L46 27 L50 21 Z" fill="' +
          INK +
          '"/>' +
          resLabel(part, v + '%', { x: 26, y: 48 })
        );
      },
    };
  };

  SYM.buzzer = function () {
    return {
      w: 48,
      h: 46,
      pins: { 1: { x: 8, y: 0, side: 'top' }, 2: { x: 40, y: 0, side: 'top' } },
      draw: function () {
        return (
          lead(8, 0, 8, 16) +
          lead(40, 0, 40, 16) +
          '<path d="M8 16 A 16 16 0 0 0 40 16" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.6"/>' +
          '<path d="M20 22 v14 l12 -7 z" fill="' +
          INK +
          '"/>' +
          refLabel(24, 44, 'BZ', { fill: INK })
        );
      },
    };
  };

  SYM.photoresistor = function () {
    return {
      w: 64,
      h: 40,
      pins: { 1: { x: 0, y: 26, side: 'left' }, 2: { x: 64, y: 26, side: 'right' } },
      draw: function (part) {
        const light = part.props && part.props.light != null ? part.props.light : 60;
        return (
          '<rect x="16" y="16" width="32" height="16" rx="8" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>' +
          lead(0, 26, 16, 26) +
          lead(48, 26, 64, 26) +
          '<path d="M44 8 l-8 8 M48 11 l-8 8" stroke="' +
          INK +
          '" stroke-width="1.1"/>' +
          resLabel(part, light + '%', { x: 32, y: 11 })
        );
      },
    };
  };

  /* ---- Modules: a box with real pin names printed inside the bottom band.
     Text is never placed outside the body, so it cannot hit wires or
     neighbouring symbols. `pinY` is the lead exit edge. ---- */
  function moduleSymbol(opts) {
    const w = opts.w;
    const h = opts.h;
    const title = opts.title;
    const ids = opts.ids;
    const pins = {};
    const x0 = w * 0.16;
    const x1 = w * 0.84;
    ids.forEach((id, i) => {
      const x = ids.length === 1 ? w / 2 : x0 + (i * (x1 - x0)) / (ids.length - 1);
      pins[id] = { x: x, y: h, side: 'bottom' };
    });
    return {
      w: w,
      h: h,
      pins: pins,
      titleSize: title && title.length > 6 ? 9 : 10,
      draw: function (part) {
        const bandY = h - (opts.bodyY ? h - opts.bodyY : h * 0.38);
        let out =
          '<rect x="0" y="0" width="' +
          w +
          '" height="' +
          h +
          '" rx="2" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>';
        out += lead(0, bandY, w, bandY, INK, 0.8);
        out += label(w / 2, bandY * 0.5 - 2, title, { size: 10, fill: INK, halo: 'none' });
        if (opts.sub)
          out += label(w / 2, bandY * 0.5 + 10, opts.sub(part), { size: 6.5, fill: INK, halo: 'none' });
        /* names live in the lower band, above the body edge — leads start
           outside the body so they can never cross the text */
        out += pinBand(ids, x0, x1, h - 8);
        return out;
      },
    };
  }

  SYM.tmp36 = function () {
    return moduleSymbol({
      w: 92,
      h: 62,
      title: 'TMP36',
      ids: ['VCC', 'VOUT', 'GND'],
      sub: function (part) {
        const t = part.props && part.props.temp != null ? part.props.temp : 22;
        return t + ' °C';
      },
    });
  };

  SYM.servo = function () {
    return moduleSymbol({
      w: 96,
      h: 56,
      title: 'SERVO',
      ids: ['S', 'V', 'G'],
      bodyY: 26,
    });
  };

  SYM.ultrasonic = function () {
    const ids = ['VCC', 'TRIG', 'ECHO', 'GND'];
    const w = 124;
    const h = 64;
    const pins = {};
    ids.forEach((id, i) => {
      pins[id] = { x: 20 + i * ((w - 40) / (ids.length - 1)), y: h, side: 'bottom' };
    });
    return {
      w: w,
      h: h,
      pins: pins,
      draw: function (part) {
        const d = part.props && part.props.distance != null ? part.props.distance : 40;
        let out =
          '<rect x="0" y="0" width="' +
          w +
          '" height="' +
          h +
          '" rx="2" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>' +
          lead(0, 34, w, 34, INK, 0.8) +
          '<circle cx="34" cy="19" r="12" fill="none" stroke="' +
          INK +
          '" stroke-width="1.3"/>' +
          '<circle cx="82" cy="19" r="12" fill="none" stroke="' +
          INK +
          '" stroke-width="1.3"/>' +
          label(w / 2, 41, 'HC-SR04 · ' + d + ' cm', { size: 6.5, fill: INK, halo: 'none' });
        return out + pinBand(ids, 20, w - 20, h - 12);
      },
    };
  };

  SYM['seven-segment'] = function () {
    const top = ['g', 'f', 'com2', 'a', 'b'];
    const bottom = ['e', 'd', 'com', 'c', 'dp'];
    const w = 152;
    const h = 76;
    const pins = {};
    const span = (w - 44) / 4;
    top.forEach((id, i) => (pins[id] = { x: 22 + i * span, y: 0, side: 'top' }));
    bottom.forEach((id, i) => (pins[id] = { x: 22 + i * span, y: h, side: 'bottom' }));
    return {
      w: w,
      h: h,
      pins: pins,
      draw: function () {
        let out =
          '<rect x="14" y="10" width="' +
          (w - 28) +
          '" height="48" rx="4" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>' +
          '<text x="' +
          w / 2 +
          '" y="43" text-anchor="middle" font-size="22" fill="' +
          INK +
          '" ' +
          FONT +
          '>8</text>' +
          '<rect x="' +
          (w / 2 - 9) +
          '" y="44" width="16" height="3" rx="1.5" fill="' +
          INK +
          '"/>';
        top.forEach((id) => (out += lead(pins[id].x, 0, pins[id].x, 10)));
        bottom.forEach((id) => (out += lead(pins[id].x, 52, pins[id].x, h)));
        out += pinBand(top, 22, w - 22, 21);
        out += pinBand(bottom, 22, w - 22, h - 21);
        return out;
      },
    };
  };

  SYM.lcd = function () {
    const ids = ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D4', 'D5', 'D6', 'D7', 'A', 'K'];
    const w = 228;
    const h = 76;
    const pins = {};
    ids.forEach((id, i) => (pins[id] = { x: 20 + i * ((w - 40) / (ids.length - 1)), y: h, side: 'bottom' }));
    return {
      w: w,
      h: h,
      pins: pins,
      draw: function () {
        let out =
          '<rect x="2" y="4" width="' +
          (w - 4) +
          '" height="' +
          (h - 8) +
          '" rx="2" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>' +
          '<rect x="12" y="12" width="' +
          (w - 24) +
          '" height="30" rx="1" fill="#eef4ee" stroke="' +
          INK +
          '" stroke-width="0.8"/>' +
          label(w / 2, 31, 'LCD 16×2', { size: 9, fill: INK, halo: 'none' }) +
          lead(2, 50, w - 2, 50, INK, 0.8);
        /* pin names sit in the band *inside* the body, above the bottom edge;
           the leads only start below the body so they never cross the text */
        out += pinBand(ids, 20, w - 20, h - 14);
        return out;
      },
    };
  };

  SYM.multimeter = function () {
    return {
      w: 64,
      h: 60,
      pins: { COM: { x: 18, y: 60, side: 'bottom' }, PROBE: { x: 46, y: 60, side: 'bottom' } },
      draw: function (part) {
        const mode = (part.props && part.props.mode) || 'voltage';
        const g = mode === 'current' ? 'A' : mode === 'resistance' ? 'Ω' : 'V';
        return (
          '<circle cx="32" cy="30" r="26" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.5"/>' +
          lead(18, 56, 18, 60) +
          lead(46, 56, 46, 60) +
          /* readout above, mode glyph below: no overlap between the two */
          '<text data-role="meter-value" x="32" y="26" text-anchor="middle" font-size="10" font-weight="700" fill="' +
          INK +
          '" ' +
          FONT +
          '>0.00</text>' +
          '<text x="32" y="48" text-anchor="middle" font-size="18" font-weight="700" fill="' +
          MUTED +
          '" ' +
          FONT +
          '>' +
          g +
          '</text>' +
          label(18, 58, 'COM', { size: 5.5, fill: MUTED, halo: 'none' }) +
          label(46, 58, '+', { size: 6.5, fill: MUTED, halo: 'none' })
        );
      },
    };
  };

  /* The Arduino board symbol — a tall box with readable pin labels printed
     just inside the header rows. Side rails (left/right quarters) are kept
     free of text so incoming wires can cross the box cleanly. */
  SYM['arduino-uno'] = function (part, def) {
    const topIds = ['D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'];
    const bottomIds = ['5V', '3V3', 'GND1', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
    const w = 280;
    const h = 124;
    const x0 = 34;
    const x1 = w - 34;
    const span = (arr) => (x1 - x0) / Math.max(1, arr.length - 1);
    const pins = {};
    topIds.forEach((id, i) => (pins[id] = { x: x0 + i * span(topIds), y: 0, side: 'top' }));
    bottomIds.forEach((id, i) => (pins[id] = { x: x0 + i * span(bottomIds), y: h, side: 'bottom' }));
    /* Any real pin not mapped above still needs an anchor (e.g. SDA/SCL/AREF
       /GND/IOREF/RESET). Park them on the left rail, hidden from routing. */
    (def.pins || []).forEach((p) => {
      if (pins[p.id]) return;
      pins[p.id] = { x: 8, y: 0, side: 'top', hidden: true };
    });
    return {
      w: w,
      h: h,
      pins: pins,
      draw: function () {
        let out =
          '<rect x="0" y="0" width="' +
          w +
          '" height="' +
          h +
          '" rx="2" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.6"/>';
        out += label(w / 2, 20, 'ARDUINO UNO', { size: 14, fill: INK, halo: 'none' });
        out += lead(x0, 34, x1, 34, INK, 0.8);
        out += lead(x0, h - 26, x1, h - 26, INK, 0.8);
        out += label(w / 2, 50, 'ATmega328P · 5 V logic', { size: 7.5, fill: MUTED, halo: 'none' });
        /* pin names sit inside their header rows, clear of the leads */
        topIds.forEach(
          (id, i) => (out += label(x0 + i * span(topIds), 31, id, { size: 7.5, fill: INK, halo: 'none' }))
        );
        bottomIds.forEach(
          (id, i) =>
            (out += label(x0 + i * span(bottomIds), h - 13, id === 'GND1' ? 'GND' : id, {
              size: 7.5,
              fill: INK,
              halo: 'none',
            }))
        );
        out += label(w / 2, h - 31, 'DIGITAL · ANALOG HEADERS', { size: 6.5, fill: MUTED, halo: 'none' });
        return out;
      },
    };
  };

  /* Fallback symbol for anything without a bespoke shape: pins down the left
     edge, name printed inside the body. */
  SYM.__default = function (part, def) {
    const list = (def.pins || []).filter((p) => p.kind !== 'hole');
    const w = 96;
    const h = Math.max(40, 20 + list.length * 12);
    const pins = {};
    list.forEach((p, i) => {
      pins[p.id] = { x: 0, y: (h * (i + 1)) / (list.length + 1), side: 'left' };
    });
    return {
      w: w,
      h: h,
      pins: pins,
      draw: function () {
        let out =
          '<rect x="0" y="0" width="' +
          w +
          '" height="' +
          h +
          '" rx="2" fill="' +
          PAPER +
          '" stroke="' +
          INK +
          '" stroke-width="1.4"/>' +
          label(w / 2, h / 2 + 3, def.name || part.type, { size: 8.5, fill: INK, halo: 'none' });
        list.forEach(
          (p) =>
            (out += label(5, pins[p.id].y + 2, p.id, { size: 6, fill: MUTED, anchor: 'start', halo: 'none' }))
        );
        return out;
      },
    };
  };

  /* Symbols whose body already includes its own stub geometry (they were
     authored with boxWithStubs directly). Everything else gets wrapped. */
  const HAS_OWN_STUBS = { resistor: true, capacitor: true, led: true };

  function symbolFor(part, def) {
    const make = SYM[part.type] || SYM.__default;
    if (HAS_OWN_STUBS[part.type]) return make(part, def);
    return withStubs(make)(part, def);
  }

  /* Add pin stubs to a symbol that already draws its body in a box of w x h
     with anchors on the edges.

     This wraps an existing definition rather than editing every `draw`: the
     body drawing and its internal leads stay untouched, while the box grows by
     PIN_STUB on each side that carries a pin and each anchor moves out to the
     stub tip. Wires therefore land on a stub tip outside the outline, which is
     what makes a schematic readable — a line that stops exactly on a box edge
     is ambiguous, because it could equally be passing behind the part. */
  function withStubs(make, len) {
    const L = len == null ? PIN_STUB : len;
    return function (part, def) {
      const sym = make(part, def);
      const pins = {};
      const sides = { left: false, right: false, top: false, bottom: false };
      Object.keys(sym.pins || {}).forEach((id) => {
        const a = sym.pins[id];
        if (!a || a.hidden) {
          pins[id] = a;
          return;
        }
        sides[a.side] = true;
      });
      const box = boxWithStubs(sym.w, sym.h, sides, L);
      Object.keys(sym.pins || {}).forEach((id) => {
        const a = sym.pins[id];
        if (!a || a.hidden) return;
        pins[id] = Object.assign(stubTip(a.side, a.x, a.y, box.off, L), { side: a.side });
      });

      const bodyDraw = sym.draw;
      return {
        w: box.w,
        h: box.h,
        pins: pins,
        draw: function (p, d) {
          let stubs = '';
          Object.keys(sym.pins || {}).forEach((id) => {
            const a = sym.pins[id];
            if (!a || a.hidden) return;
            stubs += stubLine(a.side, a.x, a.y, box.off, L);
          });
          return (
            '<g transform="translate(' + box.off.x + ',' + box.off.y + ')">' + bodyDraw(p, d) + '</g>' + stubs
          );
        },
      };
    };
  }

  AC.schematic = {
    SYM: SYM,
    INK: INK,
    MUTED: MUTED,
    WIRE: WIRE,
    PAPER: PAPER,
    FONT: FONT,
    fmt: fmt,
    esc: esc,
    lead: lead,
    pinDot: pinDot,
    label: label,
    resLabel: resLabel,
    refLabel: refLabel,
    groundMark: groundMark,
    vccMark: vccMark,
    symbolFor: symbolFor,
    ledColor: ledColor,
    PIN_STUB: PIN_STUB,
    boxWithStubs: boxWithStubs,
    stubTip: stubTip,
    stubLine: stubLine,
  };
})(typeof window !== 'undefined' ? window : globalThis);
