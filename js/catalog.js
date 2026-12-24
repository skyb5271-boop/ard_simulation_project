/* CircuitLab — component catalog: geometry, pins, drawings, properties */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const P = AC.PITCH;

  AC.CATEGORIES = [
    { id: 'basic', label: 'Basic components' },
    { id: 'advanced', label: 'Advanced components' },
  ];

  const LED_COLORS = {
    red: {
      hex: '#ff2d2d',
      body: '#f26b6b',
      base: '#d94a4a',
      dark: '#9e2f2f',
      tint: '#e21b1b',
      glow: '#ff3b30',
      label: 'Red',
      vf: 1.8,
      wavelength: 645,
      current: 20,
      maxCurrent: 50,
      brightness: 1.15,
    },
    orange: {
      hex: '#ff7a18',
      body: '#ff9a4a',
      base: '#e07018',
      dark: '#b45309',
      tint: '#f97316',
      glow: '#ff7a18',
      label: 'Orange',
      vf: 2.0,
      wavelength: 605,
      current: 20,
      maxCurrent: 50,
      brightness: 1.05,
    },
    yellow: {
      hex: '#ffe14a',
      body: '#ffd95e',
      base: '#e8bc2c',
      dark: '#a4861a',
      tint: '#efbf12',
      glow: '#ffe14a',
      label: 'Yellow',
      vf: 2.1,
      wavelength: 590,
      current: 20,
      maxCurrent: 50,
      brightness: 1.2,
    },
    lime: {
      hex: '#b6ff3a',
      body: '#b6e85a',
      base: '#84cc16',
      dark: '#4d7c0f',
      tint: '#84cc16',
      glow: '#c8ff4a',
      label: 'Lime',
      vf: 2.2,
      wavelength: 555,
      current: 20,
      maxCurrent: 40,
      brightness: 1.15,
    },
    green: {
      hex: '#18c94a',
      body: '#63d889',
      base: '#37b463',
      dark: '#1f7a41',
      tint: '#18b84a',
      glow: '#3dff7a',
      label: 'Green',
      vf: 2.2,
      wavelength: 530,
      current: 20,
      maxCurrent: 30,
      brightness: 1.1,
    },
    cyan: {
      hex: '#22d3ee',
      body: '#67e8f9',
      base: '#06b6d4',
      dark: '#0e7490',
      tint: '#06b6d4',
      glow: '#67e8f9',
      label: 'Cyan',
      vf: 3.0,
      wavelength: 490,
      current: 20,
      maxCurrent: 30,
      brightness: 1.0,
    },
    blue: {
      hex: '#245cff',
      body: '#6d9bff',
      base: '#3e6fe0',
      dark: '#274a9e',
      tint: '#245cf0',
      glow: '#5aa4ff',
      label: 'Blue',
      vf: 3.2,
      wavelength: 470,
      current: 20,
      maxCurrent: 30,
      brightness: 0.95,
    },
    purple: {
      hex: '#8b5cf6',
      body: '#c4b5fd',
      base: '#7c3aed',
      dark: '#5b21b6',
      tint: '#7c3aed',
      glow: '#c4b5fd',
      label: 'Purple',
      vf: 3.3,
      wavelength: 430,
      current: 20,
      maxCurrent: 25,
      brightness: 0.95,
    },
    pink: {
      hex: '#ff4fa3',
      body: '#f9a8d4',
      base: '#ec4899',
      dark: '#9d174d',
      tint: '#ec4899',
      glow: '#ff7ac8',
      label: 'Pink',
      vf: 3.1,
      wavelength: 0,
      current: 20,
      maxCurrent: 30,
      brightness: 1.05,
    },
    white: {
      hex: '#f8fafc',
      body: '#f2f5f8',
      base: '#dfe5ec',
      dark: '#9aa3ad',
      tint: '#e8eef2',
      glow: '#fff4c2',
      label: 'White',
      vf: 3.2,
      wavelength: 0,
      current: 20,
      maxCurrent: 30,
      brightness: 1.25,
    },
  };
  AC.LED_COLORS = LED_COLORS;
  AC.LED_COLOR_ORDER = [
    'red',
    'orange',
    'yellow',
    'lime',
    'green',
    'cyan',
    'blue',
    'purple',
    'pink',
    'white',
  ];

  function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return { r: 226, g: 27, b: 27 };
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  function rgbToHex(r, g, b) {
    const ch = (n) => ('0' + Math.round(AC.clamp(n, 0, 255)).toString(16)).slice(-2);
    return '#' + ch(r) + ch(g) + ch(b);
  }

  function mixHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return rgbToHex(A.r + (B.r - A.r) * t, A.g + (B.g - A.g) * t, A.b + (B.b - A.b) * t);
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l: l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: h * 60, s: s, l: l };
  }

  function expandHex(value) {
    const v = String(value || '')
      .trim()
      .toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    if (/^#[0-9a-f]{3}$/.test(v)) return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    return '';
  }

  function wavelengthFromHsl(hsl) {
    if (!hsl || hsl.s < 0.14 || hsl.l > 0.92) return 0;
    if (hsl.l < 0.08) return 940;
    const h = ((hsl.h % 360) + 360) % 360;
    if (h <= 15 || h >= 345) return 645;
    if (h < 40) return 605;
    if (h < 70) return 590;
    if (h < 100) return 555;
    if (h < 155) return 530;
    if (h < 195) return 490;
    if (h < 255) return 470;
    if (h < 290) return 430;
    return 0;
  }

  function vfFromWavelength(nm) {
    if (!nm) return 3.2;
    if (nm >= 850) return 1.5;
    if (nm >= 620) return 1.8;
    if (nm >= 600) return 2.0;
    if (nm >= 580) return 2.1;
    if (nm >= 500) return 2.2;
    if (nm >= 480) return 3.0;
    if (nm >= 450) return 3.2;
    return 3.4;
  }

  function brightnessFromVf(vf) {
    if (vf <= 1.8) return 1.15;
    if (vf <= 2.1) return 1.2;
    if (vf <= 2.2) return 1.1;
    if (vf <= 3.0) return 1.0;
    return 0.95;
  }

  /* Continuous forward-current limit, in mA, for a given colour family.
     AlGaInP parts (red/orange/yellow/green) tolerate more current than the
     InGaN ones (cyan/blue/purple/white), which run at a higher forward
     voltage and so dissipate more power for the same current. */
  function maxCurrentFromVf(vf) {
    if (vf <= 2.2) return 50; // AlGaInP — red / orange / yellow
    if (vf <= 3.1) return 30; // green / cyan / pink
    return 25; // blue / purple / white (InGaN, highest Vf)
  }

  function ledSpec(color) {
    const key = String(color == null ? 'red' : color)
      .trim()
      .toLowerCase();
    if (LED_COLORS[key]) return LED_COLORS[key];
    const hex = expandHex(key);
    if (!hex) return LED_COLORS.red;
    for (const name of Object.keys(LED_COLORS)) {
      if ((LED_COLORS[name].hex || '').toLowerCase() === hex) return LED_COLORS[name];
    }
    const rgb = hexToRgb(hex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const nm = wavelengthFromHsl(hsl);
    const vf = vfFromWavelength(nm);
    const glow = hsl.s < 0.14 || hsl.l > 0.85 ? '#fff4c2' : mixHex(hex, '#ffffff', 0.28);
    return {
      hex: hex,
      body: hex,
      base: mixHex(hex, '#000000', 0.22),
      dark: mixHex(hex, '#000000', 0.45),
      tint: hex,
      glow: glow,
      label: 'Custom',
      vf: vf,
      wavelength: nm,
      current: 20,
      maxCurrent: maxCurrentFromVf(vf),
      brightness: brightnessFromVf(vf),
      custom: true,
    };
  }

  AC.ledSpec = ledSpec;
  AC.ledSpecLabels = function (spec) {
    const s = spec || LED_COLORS.red;
    return {
      vf: (Math.round(s.vf * 10) / 10).toFixed(1) + ' V',
      wavelength: s.wavelength ? s.wavelength + ' nm' : 'broadband',
      current: (s.current || 20) + ' mA',
      maxCurrent: (s.maxCurrent || maxCurrentFromVf(s.vf)) + ' mA',
    };
  };
  AC.maxCurrentFromVf = maxCurrentFromVf;

  /* Open-circuit voltage (EMF) of a battery at its state of charge. An alkaline
     block holds close to nominal for most of its life and then falls away, so
     this is a gentle sqrt curve: nominal at 100 %, 65 % of nominal at 0 %.
     A flat 9 V block still reads ~6 V on a voltmeter with nothing attached,
     which is exactly why it can look "fine" on a meter yet not run a load.
     What makes it unable to run a load is NOT this number but the internal
     resistance below: the terminal voltage under load is
     EMF - I * batteryResistance(), a function of the current actually drawn. */
  AC.batteryVoltage = function (part) {
    const props = (part && part.props) || {};
    const nominal = Number(props.voltage != null ? props.voltage : 9);
    const charge = AC.clamp(Number(props.charge != null ? props.charge : 100), 0, 100);
    const factor = 0.65 + 0.35 * Math.sqrt(charge / 100);
    return nominal * factor;
  };

  /* Battery CHEMISTRY / CELL TYPE.

     The internal resistance of a source is what decides whether it can burn an
     LED or collapse under a short, and two batteries of the SAME nominal voltage
     can differ by more than an order of magnitude: a fresh 3 V CR2032 coin cell
     is around 10-20 ohm, while a pair of AA alkalines at 3 V is under 1 ohm.
     That is why "3 V into two red LEDs" destroys the LEDs on AA cells and is
     perfectly safe on a coin cell.

     `rFull` is the fresh internal resistance in ohms. `emf` is the nominal
     voltage the cell is sold as; choosing a type sets it, which keeps the
     voltage and the resistance describing the same physical object.

     Figures are typical fresh-cell values from manufacturer datasheets and the
     usual battery-modelling references (Energizer / Duracell data sheets, the
     onsemi "Powering LEDs from coin cell batteries" note, and CR2032 impedance
     figures of 8-20 ohm fresh rising past 100 ohm near end of life). */
  AC.BATTERY_TYPES = [
    { key: 'cr2032', label: 'CR2032 coin cell (3 V)', short: 'CR2032', rFull: 12, emf: 3 },
    { key: 'aaa', label: 'AAA alkaline (1.5 V)', short: 'AAA', rFull: 0.35, emf: 1.5 },
    { key: 'aa', label: 'AA alkaline (1.5 V)', short: 'AA', rFull: 0.2, emf: 1.5 },
    { key: 'aa2', label: 'AA alkaline x2 pack (3 V)', short: '2×AA', rFull: 0.4, emf: 3 },
    { key: 'c', label: 'C alkaline (1.5 V)', short: 'C', rFull: 0.12, emf: 1.5 },
    { key: 'd', label: 'D alkaline (1.5 V)', short: 'D', rFull: 0.08, emf: 1.5 },
    { key: 'pp3', label: 'PP3 / 9 V block', short: 'PP3 9V', rFull: 1.5, emf: 9 },
    { key: 'li-ion', label: 'Li-ion 18650 (3.7 V)', short: '18650', rFull: 0.05, emf: 3.7 },
    { key: 'custom', label: 'Custom', short: 'Custom', rFull: null, emf: null },
  ];

  AC.batteryType = function (part) {
    const key = part && part.props && part.props.cellType;
    /* A project created before cell types existed has no `cellType`. It must keep
       behaving exactly as it did, so the fallback is 'custom' (the legacy
       voltage-scaled formula), NOT a chemistry -- defaulting to PP3 would give
       every saved 3 V battery the internal resistance of a 9 V block and
       silently change circuits that already worked. */
    return AC.BATTERY_TYPES.find((t) => t.key === key) || AC.BATTERY_TYPES.find((t) => t.key === 'custom');
  };

  /* How fast the internal resistance climbs as the charge falls. A small cell
     degrades relatively faster than a big one, but in practice the shape is
     similar and 1 % charge adds a few hundred times the fresh resistance. */
  AC.batteryResistance = function (part) {
    const props = (part && part.props) || {};
    const charge = AC.clamp(Number(props.charge != null ? props.charge : 100), 0, 100) / 100;
    const type = AC.batteryType(part);
    let fresh;
    if (type && type.rFull != null) {
      fresh = type.rFull;
    } else {
      /* Custom, or a legacy project with no cell type: keep the historical
         behaviour exactly, so existing circuits do not change. */
      const nominal = Number(props.voltage != null ? props.voltage : 9);
      fresh = (nominal / 9) * 1.5;
    }
    /* The flat-battery term scales with the fresh resistance, so a coin cell
       does not gain a 9 V block's several hundred ohms when it dies. */
    return fresh * (1 + (400 / 1.5) * Math.pow(1 - charge, 5));
  };

  /* Internal resistance formatted for the UI, e.g. "12 Ω" or "400 mΩ". */
  AC.fmtResistance = function (r) {
    if (!isFinite(r)) return '∞';
    if (r >= 1) return (r >= 10 ? r.toFixed(0) : r.toFixed(r < 2 ? 2 : 1)) + ' Ω';
    return Math.round(r * 1000) + ' mΩ';
  };

  /* Hue (0–360) of a hex colour, for the LED custom-hue slider. */
  AC.hueOf = function (hex) {
    const rgb = hexToRgb(expandHex(hex) || '#ff2d2d');
    return rgbToHsl(rgb.r, rgb.g, rgb.b).h;
  };

  /* Build a saturated, mid-lightness hex colour from a hue in degrees, so a
     hue slider yields vivid LED colours rather than muddy pastels. */
  AC.hslToHex = function (h, s, l) {
    const hh = (((Number(h) || 0) % 360) + 360) % 360;
    const ss = AC.clamp(s == null ? 1 : s, 0, 1);
    const ll = AC.clamp(l == null ? 0.5 : l, 0, 1);
    const c = (1 - Math.abs(2 * ll - 1)) * ss;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = ll - c / 2;
    let r = 0,
      g = 0,
      b = 0;
    if (hh < 60) [r, g, b] = [c, x, 0];
    else if (hh < 120) [r, g, b] = [x, c, 0];
    else if (hh < 180) [r, g, b] = [0, c, x];
    else if (hh < 240) [r, g, b] = [0, x, c];
    else if (hh < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  };
  AC.RESISTOR_PRESETS = [220, 330, 470, 1000, 2200, 4700, 10000, 100000, 1000000];

  /* Standard resistor colour codes. */
  const RESISTOR_DIGIT_COLORS = [
    '#1b1f24',
    '#7a4b1e',
    '#d33a2c',
    '#e8872e',
    '#e8c72e',
    '#3fae52',
    '#2f6fcf',
    '#8a54c4',
    '#9a9a9a',
    '#f1f1f1',
  ];
  const RESISTOR_MULT_COLORS = {
    '-2': '#c8c8c8', // silver ×0.01
    '-1': '#d4af37', // gold ×0.1
    0: '#1b1f24',
    1: '#7a4b1e',
    2: '#d33a2c',
    3: '#e8872e',
    4: '#e8c72e',
    5: '#3fae52',
    6: '#2f6fcf',
    7: '#8a54c4',
    8: '#9a9a9a',
    9: '#f1f1f1',
  };

  /* Five-band resistor: three significant digits, multiplier, gold tolerance. */
  function resistorColors(value) {
    let v = Math.max(0.01, Number(value) || 220);
    let exp = 0;
    while (v >= 1000) {
      v /= 10;
      exp++;
    }
    while (v < 100) {
      v *= 10;
      exp--;
    }
    const d1 = Math.floor(v / 100) % 10;
    const d2 = Math.floor(v / 10) % 10;
    const d3 = Math.floor(v) % 10;
    const mult = RESISTOR_MULT_COLORS[String(AC.clamp(exp, -2, 9))] || '#1b1f24';
    return [RESISTOR_DIGIT_COLORS[d1], RESISTOR_DIGIT_COLORS[d2], RESISTOR_DIGIT_COLORS[d3], mult, '#d4af37'];
  }

  const pin = (id, label, x, y, kind, extra) =>
    Object.assign({ id, label: label == null ? id : label, x, y, kind: kind || 'pin' }, extra || {});

  /* ------------------------------------------------------------------ */
  /* Fritzing breadboard-view artwork (CC BY-SA 3.0 — see ATTRIBUTION).   */
  /* ------------------------------------------------------------------ */

  const rawArt = (key) => (AC.fritzing && AC.fritzing.raw && AC.fritzing.raw[key]) || '';

  function art(key, transform) {
    const raw = rawArt(key);
    if (!raw) return '';
    return '<g class="fz-art" transform="' + transform + '">' + raw + '</g>';
  }

  function repaint(markup, from, to) {
    return markup.split(from).join(to);
  }

  const catalog = {};

  /* How far a lit LED's light reaches, as a multiple of its base halo radius.
     One knob so the effect can be made more or less pronounced without hunting
     through the draw code. */
  const GLOW_SCALE = 2.0;

  /* ------------------------------ Arduino Uno ------------------------------ */
  {
    const pins = [];
    const top = [
      ['SCL', 198, 'other'],
      ['SDA', 218, 'other'],
      ['AREF', 238, 'other'],
      ['GND', 258, 'gnd'],
      ['D13', 278, 'digital'],
      ['D12', 298, 'digital'],
      ['D11', 318, 'digital'],
      ['D10', 338, 'digital'],
      ['D9', 358, 'digital'],
      ['D8', 378, 'digital'],
      ['D7', 410, 'digital'],
      ['D6', 430, 'digital'],
      ['D5', 450, 'digital'],
      ['D4', 470, 'digital'],
      ['D3', 490, 'digital'],
      ['D2', 510, 'digital'],
      ['D1', 530, 'digital'],
      ['D0', 550, 'digital'],
    ];
    top.forEach(([id, x, kind]) => {
      pins.push(
        pin(id, id[0] === 'D' ? id.slice(1) : id, x, 20, kind, {
          pwm: /^(D3|D5|D6|D9|D10|D11)$/.test(id),
        })
      );
    });
    const bottom = [
      ['IOREF', 290, 'other'],
      ['RESET', 310, 'other'],
      ['3V3', 330, 'power'],
      ['5V', 350, 'power'],
      ['GND1', 370, 'gnd'],
      ['GND2', 390, 'gnd'],
      ['VIN', 410, 'power'],
      ['A0', 450, 'analog'],
      ['A1', 470, 'analog'],
      ['A2', 490, 'analog'],
      ['A3', 510, 'analog'],
      ['A4', 530, 'analog'],
      ['A5', 550, 'analog'],
    ];
    bottom.forEach(([id, x, kind]) => {
      const label = id === 'GND1' || id === 'GND2' ? 'GND' : id;
      pins.push(pin(id, label, x, 400, kind));
    });

    catalog['arduino-uno'] = {
      name: 'Arduino Uno R3',
      category: 'basic',
      w: 590,
      h: 420,
      keywords: 'arduino uno board microcontroller atmega328',
      icon: 'chip',
      pins,
      internalEdges() {
        return [
          ['GND', 'GND1'],
          ['GND1', 'GND2'],
          ['SDA', 'A4'],
          ['SCL', 'A5'],
        ];
      },
      draw() {
        return (
          art('uno', 'scale(2.7778)') +
          '<rect data-role="ledL" x="258.8" y="89.6" width="20.4" height="10.6" rx="2" fill="#ffb02e" opacity=".55"/>'
        );
      },
    };
  }

  /* ------------------------------ Breadboard ------------------------------ */
  {
    const rowsA = ['a', 'b', 'c', 'd', 'e'];
    const rowsB = ['f', 'g', 'h', 'i', 'j'];
    const rowY = { a: 100, b: 120, c: 140, d: 160, e: 180, f: 240, g: 260, h: 280, i: 300, j: 320 };
    const cols = [];
    for (let c = 1; c <= 30; c++) cols.push(c);
    cols.push(98, 99);
    const colX = (c) => (c === 98 ? 30 : c === 99 ? 50 : 70 + (c - 1) * 20);
    const rails = [
      { id: 'W', y: 20, positive: true },
      { id: 'X', y: 40, positive: false },
      { id: 'Y', y: 380, positive: false },
      { id: 'Z', y: 400, positive: true },
    ];
    const railSegments = [
      [1, 2, 3, 4, 5],
      [7, 8, 9, 10, 11],
      [13, 14, 15, 16, 17],
      [19, 20, 21, 22, 23],
      [25, 26, 27, 28, 29],
    ];

    const pins = [];
    rowsA.concat(rowsB).forEach((r) => {
      cols.forEach((c) => {
        pins.push(pin(r + c, r + c, colX(c), rowY[r], 'hole'));
      });
    });
    rails.forEach((rail) => {
      railSegments.forEach((segment) => {
        segment.forEach((c) => {
          pins.push(pin(rail.id + c, (rail.positive ? '+' : '−') + c, colX(c), rail.y, 'hole'));
        });
      });
    });

    const edges = [];
    cols.forEach((c) => {
      for (let i = 0; i < rowsA.length - 1; i++) {
        edges.push([rowsA[i] + c, rowsA[i + 1] + c]);
        edges.push([rowsB[i] + c, rowsB[i + 1] + c]);
      }
    });
    rails.forEach((rail) => {
      const list = [];
      railSegments.forEach((segment) => segment.forEach((c) => list.push(rail.id + c)));
      for (let i = 0; i < list.length - 1; i++) edges.push([list[i], list[i + 1]]);
    });

    function railMarks() {
      let out = '';
      const colors = { W: '#d4514a', X: '#4b6fb5', Y: '#4b6fb5', Z: '#d4514a' };
      railSegments.forEach((segment) => {
        for (let i = 0; i < segment.length - 1; i++) {
          const x1 = colX(segment[i]) + 5;
          const x2 = colX(segment[i + 1]) - 5;
          ['W', 'X', 'Y', 'Z'].forEach((id) => {
            const rail = rails.find((r) => r.id === id);
            out +=
              '<line x1="' +
              x1 +
              '" y1="' +
              rail.y +
              '" x2="' +
              x2 +
              '" y2="' +
              rail.y +
              '" stroke="' +
              colors[id] +
              '" stroke-width="3.2" stroke-linecap="round" opacity=".58"/>';
          });
        }
      });
      const tag = (x, y, text, color) =>
        '<text x="' +
        x +
        '" y="' +
        y +
        '" font-size="13" font-weight="700" fill="' +
        color +
        '" opacity=".78" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif">' +
        text +
        '</text>';
      out += tag(16, 25, '+', colors.W) + tag(16, 45, '−', colors.X);
      out += tag(16, 385, '−', colors.Y) + tag(16, 405, '+', colors.Z);
      out += tag(666, 25, '+', colors.W) + tag(666, 45, '−', colors.X);
      out += tag(666, 385, '−', colors.Y) + tag(666, 405, '+', colors.Z);
      return '<g class="rail-marks" pointer-events="none">' + out + '</g>';
    }

    catalog['breadboard'] = {
      name: 'Breadboard',
      category: 'basic',
      w: 682,
      h: 420,
      keywords: 'breadboard prototype board 830 half',
      icon: 'board',
      pins,
      internalEdges() {
        return edges;
      },
      draw() {
        return art('breadboard', 'translate(-0.333 0) scale(2.7778)') + railMarks();
      },
    };
  }

  /* ------------------------------ 9V Battery ------------------------------ */
  catalog['battery-9v'] = {
    name: '9V Battery',
    category: 'basic',
    /* The artwork is Fritzing's PP3 block redrawn with enlarged −/+ marks on the
       two snap contacts, so the polarity is readable without hovering and there
       are no dangling leads. Its coordinates run 0..219 × 26..399 once the SVG's
       32-unit box is scaled by 14 and shifted by (−114.55, −20.59); the pins sit
       on the contacts themselves, above the body, which is where a real battery
       presents its terminals. */
    w: 219,
    h: 411,
    keywords: 'battery 9v power supply vin block',
    icon: 'battery',
    pins: [pin('+', '+', 163, 14, 'power'), pin('-', '−', 52, 14, 'gnd')],
    defaults: { voltage: 9, charge: 100, cellType: 'custom' },
    /* A fresh alkaline PP3 is about 9.6 V; beyond that it is not a 9 V
       battery any more, so the property panel must not allow it. */
    props: [
      {
        key: 'cellType',
        label: 'Battery type',
        type: 'select',
        options: AC.BATTERY_TYPES.map((t) => [t.key, t.label]),
      },
      {
        key: 'voltage',
        label: 'Nominal voltage',
        type: 'number',
        min: 1,
        max: 10,
        step: 0.1,
        unit: 'V',
        presets: [1.5, 3, 3.7, 4.5, 5, 6, 7.2, 9, 9.6],
      },
      { key: 'charge', label: 'Charge', type: 'range', min: 0, max: 100, step: 1, unit: '%' },
    ],
    /* Expose the internal resistance, which is the number that decides whether
       this source can burn an LED or sag under load. It is derived, not stored,
       so it is shown as a readout rather than an editable property. */
    readout(part) {
      const r = AC.batteryResistance(part);
      const type = AC.batteryType(part);
      const emf = AC.batteryVoltage(part);
      return [
        { label: 'Internal resistance', value: AC.fmtResistance(r) },
        {
          label: 'Open-circuit voltage',
          value: emf.toFixed(2) + ' V' + (type && type.rFull == null ? ' (custom)' : ''),
        },
      ];
    },
    draw(part) {
      const volts = Number(part && part.props && part.props.voltage != null ? part.props.voltage : 9);
      /* The artwork carries its own "9V" caption on the body. Hide it and draw
         the configured voltage instead, so a 3 V or 7.2 V cell reads correctly.
         The − and + marks are separate text nodes and are left untouched. */
      let markup = art('battery', 'translate(-114.55 -20.59) scale(14)');
      markup = markup.replace(/<text[^>]*>\s*9V\s*<\/text>/g, '');
      return (
        markup +
        '<text data-role="battery-label" x="109.5" y="252" text-anchor="middle" ' +
        'font-size="44" font-weight="700" fill="#ffffff" font-family="sans-serif">' +
        AC.escapeHtml(volts) +
        'V</text>' +
        '<rect data-role="battery-gauge-bg" x="62" y="356" width="96" height="12" rx="6" ' +
        'fill="#000000" opacity="0.28"/>' +
        '<rect data-role="battery-gauge" x="62" y="356" width="96" height="12" rx="6" ' +
        'fill="#7CFF6B"/>'
      );
    },
    update(el, part) {
      const label = el.querySelector('[data-role="battery-label"]');
      const volts = Number(part && part.props && part.props.voltage != null ? part.props.voltage : 9);
      if (label) label.textContent = volts + 'V';
      const charge = AC.clamp(
        Number(part && part.props && part.props.charge != null ? part.props.charge : 100),
        0,
        100
      );
      const gauge = el.querySelector('[data-role="battery-gauge"]');
      if (gauge) {
        gauge.setAttribute('width', String(Math.max(0.001, (96 * charge) / 100)));
        gauge.setAttribute('fill', charge > 50 ? '#7CFF6B' : charge > 20 ? '#FFD54A' : '#FF6B5A');
      }
    },
  };

  catalog['ac-source'] = {
    name: 'AC Voltage Source',
    category: 'basic',
    /* The battery grew to 219x411 when its artwork was replaced, and this source
       must not be the smaller of the two: at 146x218 it stood at half the
       battery's height. The drawing is scaled uniformly by 1.885, so the knob
       and screen stay circular instead of being stretched to fit the width. */
    w: 275,
    h: 411,
    keywords: 'ac source generator sine alternating voltage power',
    icon: 'acsource',
    pins: [pin('1', '~', 15, 205.5, 'power'), pin('2', '~', 260.5, 205.5, 'gnd')],
    defaults: { voltage: 5, frequency: 50 },
    props: [
      { key: 'voltage', label: 'Peak voltage', type: 'number', min: 0.5, max: 24, step: 0.1, unit: 'V' },
      { key: 'frequency', label: 'Frequency', type: 'number', min: 1, max: 1000, step: 1, unit: 'Hz' },
    ],
    draw() {
      /* A bench signal generator, shaded as a solid object rather than drawn as
         an outline.

         Realism here comes from light behaving the way it does on a plastic case,
         not from extra detail. The parts that do the work:

           - the case is lit from the upper left and falls off to the base, with
             a specular streak on the shoulder;
           - the front panel is recessed behind a bevel, so the case reads as
             sitting in front of it;
           - the screen has its own dark recess, a warm centre that falls off to
             the bezel, and a glass reflection laid over the top;
           - the knob is a lit cylinder: the radial gradient is offset towards
             the light and there is a rim light on the shadow side;
           - the binding posts are colour coded, with metal collars and a
             specular dot.

         None of this touches the electrical model: draw() returns markup only.
         update() still owns the live reading through the same data-role node. */
      return (
        '<g class="ac-source-art" transform="scale(1.885)">' +
        '<defs>' +
        /* Case: lit at the top, darker at the base. */
        '<linearGradient id="acs-case" x1="0.15" y1="0" x2="0.5" y2="1">' +
        '<stop offset="0" stop-color="#5c6b7a"/>' +
        '<stop offset="0.42" stop-color="#3f4c5a"/>' +
        '<stop offset="1" stop-color="#222b35"/>' +
        '</linearGradient>' +
        /* Front panel, recessed into the case. */
        '<linearGradient id="acs-panel" x1="0" y1="0" x2="0.25" y2="1">' +
        '<stop offset="0" stop-color="#1d252e"/>' +
        '<stop offset="0.5" stop-color="#151c24"/>' +
        '<stop offset="1" stop-color="#0d1218"/>' +
        '</linearGradient>' +
        /* Glossy highlight running down the left shoulder. */
        '<linearGradient id="acs-gloss" x1="0" y1="0" x2="1" y2="0.2">' +
        '<stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/>' +
        '<stop offset="0.35" stop-color="#ffffff" stop-opacity="0.10"/>' +
        '<stop offset="1" stop-color="#ffffff" stop-opacity="0"/>' +
        '</linearGradient>' +
        /* Screen: warm amber-green centre falling off to the bezel. */
        '<radialGradient id="acs-screen" cx="0.5" cy="0.42" r="0.78">' +
        '<stop offset="0" stop-color="#2f5a3c"/>' +
        '<stop offset="0.55" stop-color="#1c3a26"/>' +
        '<stop offset="1" stop-color="#0a1a10"/>' +
        '</radialGradient>' +
        /* Glass laid over the screen. */
        '<linearGradient id="acs-glass" x1="0" y1="0" x2="0.7" y2="1">' +
        '<stop offset="0" stop-color="#ffffff" stop-opacity="0.20"/>' +
        '<stop offset="0.45" stop-color="#ffffff" stop-opacity="0.04"/>' +
        '<stop offset="1" stop-color="#ffffff" stop-opacity="0"/>' +
        '</linearGradient>' +
        /* Knob: cylinder lit from the upper left. */
        '<radialGradient id="acs-knob" cx="0.34" cy="0.28" r="0.85">' +
        '<stop offset="0" stop-color="#8b98a6"/>' +
        '<stop offset="0.5" stop-color="#4e5a67"/>' +
        '<stop offset="1" stop-color="#242c35"/>' +
        '</radialGradient>' +
        /* Binding posts. */
        '<radialGradient id="acs-post-red" cx="0.35" cy="0.3" r="0.8">' +
        '<stop offset="0" stop-color="#ff7b72"/>' +
        '<stop offset="0.55" stop-color="#c62828"/>' +
        '<stop offset="1" stop-color="#7c1212"/>' +
        '</radialGradient>' +
        '<radialGradient id="acs-post-black" cx="0.35" cy="0.3" r="0.8">' +
        '<stop offset="0" stop-color="#5a6672"/>' +
        '<stop offset="0.55" stop-color="#232a32"/>' +
        '<stop offset="1" stop-color="#0b0f13"/>' +
        '</radialGradient>' +
        '</defs>' +
        /* Cast shadow: two puffs so the unit looks like it is standing, not pasted. */
        '<ellipse cx="73" cy="207" rx="54" ry="5.4" fill="#0b1220" opacity="0.22"/>' +
        '<ellipse cx="73" cy="205" rx="40" ry="3.2" fill="#0b1220" opacity="0.18"/>' +
        /* Case body. */
        '<rect x="8" y="10" width="130" height="196" rx="11" fill="url(#acs-case)" stroke="#0e1319" stroke-width="1.2"/>' +
        /* Rim light along the top edge, then the recessed front panel. */
        '<path d="M20 12h104" stroke="#9fb0c2" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>' +
        '<rect x="14" y="17" width="118" height="182" rx="7" fill="url(#acs-panel)" stroke="#05080b" stroke-width="1.1"/>' +
        /* Glossy streak across the upper-left of the panel. */
        '<path d="M15 19h44l-16 78H15z" fill="url(#acs-gloss)"/>' +
        /* Screen recess: outer frame, inner glass well. */
        '<rect x="23" y="26" width="100" height="58" rx="3.4" fill="#05080b"/>' +
        '<rect x="25.5" y="28.5" width="95" height="53" rx="2.4" fill="url(#acs-screen)"/>' +
        /* Faint scan grid inside the screen. */
        '<g stroke="#5effa8" stroke-width="0.35" opacity="0.16">' +
        '<path d="M25.5 46h95M25.5 64h95"/>' +
        '<path d="M44 28.5v53M63 28.5v53M82 28.5v53M101 28.5v53"/>' +
        '</g>' +
        /* The waveform itself, bright in the middle of the screen. Two cycles,
           wide enough to read as a sine rather than a squiggle. */
        '<path d="M30 55c4-18 8-18 12 0s8 18 12 0 8-18 12 0 8 18 12 0 8-18 12 0 8 18 12 0 8-18 12 0" ' +
        'fill="none" stroke="#57f59b" stroke-width="2.2" stroke-linecap="round"/>' +
        /* Glass reflection over the screen. */
        '<rect x="25.5" y="28.5" width="95" height="53" rx="2.4" fill="url(#acs-glass)"/>' +
        /* Live rating. update() rewrites this node. */
        '<text data-role="ac-rating" x="73" y="104" text-anchor="middle" font-size="11" font-weight="700" fill="#8fe3b0" font-family="ui-monospace,Consolas,monospace" opacity="0.92">5 V · 50 Hz</text>' +
        /* Knob, low on the panel, with a pointer and grip ring. */
        '<ellipse cx="73" cy="158" rx="27" ry="7" fill="#05080b" opacity="0.5"/>' +
        '<circle cx="73" cy="146" r="25" fill="url(#acs-knob)" stroke="#0a0e12" stroke-width="1.1"/>' +
        '<circle cx="73" cy="146" r="19.5" fill="none" stroke="#95a3b2" stroke-width="0.7" opacity="0.45"/>' +
        '<path d="M73 146L73 126" stroke="#dfe7ef" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M64.4 156.5a25 25 0 0 0 17.2 6.7" stroke="#aebbc8" stroke-width="0.9" fill="none" opacity="0.5" stroke-linecap="round"/>' +
        /* Binding posts with metal collars. */
        '<circle cx="45" cy="182" r="10" fill="#0a0e12" stroke="#39434e" stroke-width="0.8"/>' +
        '<circle cx="45" cy="182" r="8.2" fill="url(#acs-post-red)" stroke="#6d1010" stroke-width="0.8"/>' +
        '<circle cx="45" cy="182" r="3.4" fill="#400707"/>' +
        '<circle cx="42.8" cy="179.5" r="1.9" fill="#ffd7d3" opacity="0.55"/>' +
        '<circle cx="101" cy="182" r="10" fill="#0a0e12" stroke="#39434e" stroke-width="0.8"/>' +
        '<circle cx="101" cy="182" r="8.2" fill="url(#acs-post-black)" stroke="#000" stroke-width="0.8"/>' +
        '<circle cx="101" cy="182" r="3.4" fill="#000"/>' +
        '<circle cx="98.8" cy="179.5" r="1.9" fill="#b9c4d0" opacity="0.5"/>' +
        /* Polarity marks, so which post is which is readable at a glance. */
        '<text x="45" y="173" text-anchor="middle" font-size="9" font-weight="800" fill="#ffb4ae" font-family="Inter,Segoe UI,sans-serif">+</text>' +
        '<text x="101" y="173" text-anchor="middle" font-size="9" font-weight="800" fill="#b9c4d0" font-family="Inter,Segoe UI,sans-serif">&#8722;</text>' +
        /* Terminal lugs at the pins, drawn last so the wire meets metal. */
        '<rect x="2" y="101" width="12" height="16" rx="3" fill="#7d8b99" stroke="#39434e" stroke-width="0.8"/>' +
        '<rect x="132" y="101" width="12" height="16" rx="3" fill="#7d8b99" stroke="#39434e" stroke-width="0.8"/>' +
        '<circle cx="8" cy="109" r="3.6" fill="#c3ccd6"/>' +
        '<circle cx="138" cy="109" r="3.6" fill="#c3ccd6"/>' +
        '</g>'
      );
    },
    update(el, part) {
      /* Print the live peak voltage and frequency on the display. The artwork
         used to show a bare "AC", so the component never told you what it was set
         to until you opened Properties. */
      const rating = el.querySelector && el.querySelector('[data-role="ac-rating"]');
      if (!rating) return;
      const p = (part && part.props) || {};
      const v = p.voltage != null ? p.voltage : 5;
      const f = p.frequency != null ? p.frequency : 50;
      rating.textContent = AC.fmtNum
        ? AC.fmtNum(v) + ' V · ' + AC.fmtNum(f) + ' Hz'
        : v + ' V · ' + f + ' Hz';
    },
  };

  /* ------------------------------ Multimeter ------------------------------ */
  catalog['multimeter'] = {
    name: 'Multimeter',
    category: 'basic',
    w: 190,
    h: 260,
    keywords: 'multimeter meter voltmeter ammeter ohmmeter measure voltage current resistance test',
    icon: 'multimeter',
    pins: [pin('COM', 'COM', 55, 260, 'gnd'), pin('PROBE', 'VΩA', 135, 260, 'pin')],
    defaults: { mode: 'voltage' },
    props: [
      {
        key: 'mode',
        label: 'Measurement',
        type: 'select',
        options: [
          ['voltage', 'Voltage — probes in parallel'],
          ['current', 'Current — meter in series'],
          ['resistance', 'Resistance — circuit unpowered'],
        ],
      },
    ],
    draw() {
      const ticks = [];
      for (let i = -60; i <= 60; i += 15) {
        const a = ((i - 90) * Math.PI) / 180;
        const x1 = 95 + Math.cos(a) * 31;
        const y1 = 168 + Math.sin(a) * 31;
        const x2 = 95 + Math.cos(a) * 36;
        const y2 = 168 + Math.sin(a) * 36;
        ticks.push(
          '<line x1="' +
            x1 +
            '" y1="' +
            y1 +
            '" x2="' +
            x2 +
            '" y2="' +
            y2 +
            '" stroke="#3d4650" stroke-width="1.4"/>'
        );
      }
      /* A hand-held meter, drawn as an object rather than a flat yellow card:
         a dark rubber boot with rounded corners, a yellow body inset into it, a
         moulded upper shoulder, a recessed LCD behind glass with a bezel, a
         rotary dial that actually looks like a knob, and rubber-shrouded jacks.

         Only markup changes here. update() still drives the reading, unit, mode
         label, dial angle and overload colour through the same data-role nodes,
         and the pins stay at COM (55, 260) and VΩA (135, 260). */
      return (
        '<g class="meter-part">' +
        '<defs>' +
        '<linearGradient id="mm-boot" x1="0" y1="0" x2="0.4" y2="1">' +
        '<stop offset="0" stop-color="#39424e"/>' +
        '<stop offset="0.5" stop-color="#222933"/>' +
        '<stop offset="1" stop-color="#151a21"/>' +
        '</linearGradient>' +
        '<linearGradient id="mm-body" x1="0" y1="0" x2="0.3" y2="1">' +
        '<stop offset="0" stop-color="#ffe36a"/>' +
        '<stop offset="0.45" stop-color="#f7c400"/>' +
        '<stop offset="1" stop-color="#d9a600"/>' +
        '</linearGradient>' +
        '<linearGradient id="mm-glass" x1="0" y1="0" x2="0.55" y2="1">' +
        '<stop offset="0" stop-color="#cfe0b4"/>' +
        '<stop offset="0.5" stop-color="#b6cb98"/>' +
        '<stop offset="1" stop-color="#a3bb85"/>' +
        '</linearGradient>' +
        '<linearGradient id="mm-knob" x1="0.2" y1="0" x2="0.8" y2="1">' +
        '<stop offset="0" stop-color="#5d6874"/>' +
        '<stop offset="0.45" stop-color="#333b45"/>' +
        '<stop offset="1" stop-color="#1b2027"/>' +
        '</linearGradient>' +
        '<radialGradient id="mm-jack" cx="0.35" cy="0.3" r="0.8">' +
        '<stop offset="0" stop-color="#4a545f"/>' +
        '<stop offset="1" stop-color="#12161b"/>' +
        '</radialGradient>' +
        '</defs>' +
        /* Rubber boot, then the body inset into it. */
        '<rect x="2" y="2" width="186" height="256" rx="18" fill="url(#mm-boot)"/>' +
        '<rect x="4" y="4" width="182" height="252" rx="16" fill="#11161c"/>' +
        '<rect x="8" y="8" width="174" height="244" rx="13" fill="url(#mm-body)" stroke="#b88f00" stroke-width="1.2"/>' +
        /* Moulded highlight along the top shoulder. */
        '<path d="M20 10 q75 -5 150 0 q6 1 6 7 q-81 -6 -162 0 q0 -6 6 -7 z" fill="#ffffff" opacity="0.34"/>' +
        /* Brand line on the shoulder. */
        '<text x="95" y="30" text-anchor="middle" font-size="8" font-weight="800" letter-spacing="2.2" fill="#6b5000" font-family="Inter,Segoe UI,sans-serif">DIGITAL MULTIMETER</text>' +
        /* LCD: dark bezel, then the glass, then a sheen across it. */
        '<rect x="19" y="34" width="152" height="80" rx="6" fill="#1a2218" stroke="#0d120c" stroke-width="2"/>' +
        '<rect x="23" y="38" width="144" height="72" rx="4" fill="url(#mm-glass)" stroke="#6e8254" stroke-width="1"/>' +
        '<rect x="26" y="41" width="138" height="66" rx="3" fill="#c5d6a4"/>' +
        '<path d="M26 41 h60 l-24 66 h-36 z" fill="#ffffff" opacity="0.14"/>' +
        '<text data-role="meter-value" x="93" y="79" text-anchor="middle" font-size="29" font-weight="700" fill="#1a2414" font-family="ui-monospace,Consolas,monospace">0.00</text>' +
        '<text data-role="meter-unit" x="150" y="55" text-anchor="end" font-size="11" font-weight="700" fill="#31432c" font-family="ui-monospace,Consolas,monospace">V</text>' +
        '<text data-role="meter-mode" x="30" y="101" font-size="8" font-weight="700" fill="#3d4c32" font-family="Inter,Segoe UI,sans-serif">DC VOLTS</text>' +
        /* Rotary dial: outer ring, graduated detent ring, knob with grip ribs. */
        '<circle cx="95" cy="168" r="44" fill="#c9a300" opacity="0.35"/>' +
        '<circle cx="95" cy="168" r="41" fill="#e8bd00" stroke="#a88600" stroke-width="1.6"/>' +
        ticks.join('') +
        '<circle cx="95" cy="168" r="30" fill="url(#mm-knob)" stroke="#0f1318" stroke-width="1.4"/>' +
        '<circle cx="95" cy="168" r="21" fill="none" stroke="#5f6a76" stroke-width="1" opacity="0.6"/>' +
        '<g data-role="meter-dial">' +
        '<path d="M95 168 L95 142" stroke="#e9eef4" stroke-width="4.4" stroke-linecap="round"/>' +
        '<path d="M95 140 L91.6 148 L98.4 148 Z" fill="#e9eef4"/>' +
        '<circle cx="95" cy="168" r="7" fill="#151a20"/>' +
        '<circle cx="95" cy="168" r="3" fill="#ffd54a"/>' +
        '</g>' +
        '<circle data-role="meter-dial-hit" cx="95" cy="168" r="44" fill="transparent"/>' +
        /* Function legends around the knob. */
        '<text x="44" y="136" font-size="11" font-weight="800" fill="#5d4700" font-family="Inter,Segoe UI,sans-serif">V</text>' +
        '<text x="95" y="122" text-anchor="middle" font-size="11" font-weight="800" fill="#5d4700" font-family="Inter,Segoe UI,sans-serif">A</text>' +
        '<text x="146" y="136" font-size="11" font-weight="800" fill="#5d4700" font-family="Inter,Segoe UI,sans-serif">Ω</text>' +
        /* Jacks. COM is black, VΩA is red; both sit in a rubber shroud. */
        '<circle cx="55" cy="226" r="15" fill="#1b2129" opacity="0.55"/>' +
        '<circle cx="55" cy="226" r="13" fill="url(#mm-jack)" stroke="#0b0e12" stroke-width="1.4"/>' +
        '<circle cx="55" cy="226" r="8.5" fill="#0a0d10"/>' +
        '<circle cx="55" cy="226" r="4.2" fill="#000000"/>' +
        '<circle cx="135" cy="226" r="15" fill="#7d1010" opacity="0.5"/>' +
        '<circle cx="135" cy="226" r="13" fill="#c62828" stroke="#8e1515" stroke-width="1.4"/>' +
        '<circle cx="135" cy="226" r="8.5" fill="#7c1212"/>' +
        '<circle cx="135" cy="226" r="4.2" fill="#480909"/>' +
        '<text x="55" y="251" text-anchor="middle" font-size="8" font-weight="800" fill="#5d4700" font-family="Inter,Segoe UI,sans-serif">COM</text>' +
        '<text x="135" y="251" text-anchor="middle" font-size="8" font-weight="800" fill="#5d4700" font-family="Inter,Segoe UI,sans-serif">VΩA</text>' +
        /* Probe leads leaving the jacks to the bottom edge. */
        '<line x1="55" y1="239" x2="55" y2="260" stroke="#27303a" stroke-width="3.4" stroke-linecap="round"/>' +
        '<line x1="135" y1="239" x2="135" y2="260" stroke="#8e1515" stroke-width="3.4" stroke-linecap="round"/>' +
        '</g>'
      );
    },
    update(el, part, st) {
      const meter = (st && st.meter) || {};
      const mode = meter.mode || (part.props && part.props.mode) || 'voltage';
      const value = el.querySelector('[data-role="meter-value"]');
      const unit = el.querySelector('[data-role="meter-unit"]');
      const modeLabel = el.querySelector('[data-role="meter-mode"]');
      const dial = el.querySelector('[data-role="meter-dial"]');
      if (value) {
        value.textContent = meter.display == null ? '---' : meter.display;
        value.setAttribute('fill', meter.overload ? '#a11414' : '#1c2a18');
      }
      if (unit) unit.textContent = meter.unit || '';
      const schematic = !!(el.querySelector && el.querySelector('.sch-meter'));
      if (modeLabel) {
        modeLabel.textContent = schematic
          ? mode === 'current'
            ? 'AMMETER'
            : mode === 'resistance'
              ? 'OHMMETER'
              : 'VOLTMETER'
          : mode === 'current'
            ? 'DC AMPS'
            : mode === 'resistance'
              ? 'OHMS'
              : 'DC VOLTS';
      }
      if (dial && !schematic) {
        const angle = mode === 'current' ? 0 : mode === 'resistance' ? 55 : -55;
        dial.setAttribute('transform', 'rotate(' + angle + ' 95 168)');
      }
      el.classList.toggle('meter-overload', !!meter.overload);
    },
  };

  /* ------------------------------ LED ------------------------------ */
  catalog['led'] = {
    name: 'LED',
    category: 'basic',
    w: 44,
    h: 114,
    keywords: 'led light lamp diode',
    icon: 'led',
    pins: [pin('A', 'Anode +', 10, 114, 'pin'), pin('C', 'Cathode −', 30, 114, 'pin')],
    defaults: { color: 'red' },
    props: [
      {
        key: 'color',
        label: 'Color',
        type: 'led-color',
      },
    ],
    draw(part) {
      const c = ledSpec((part.props && part.props.color) || 'red');
      let body = repaint(art('led', 'translate(42.578 0) scale(-2 2)'), '#E60000', c.tint);
      body = body.replace('id="fz-led-path16" opacity="0.5"', 'id="fz-led-path16" opacity="0.18"');
      body = body.replace('id="fz-led-path18" opacity="0.9"', 'id="fz-led-path18" opacity="0.22"');
      body = body.replace('id="fz-led-ellipse24" opacity="0.25"', 'id="fz-led-ellipse24" opacity="0.12"');
      /* Build this LED's own radial gradients.

         A `<fill>` cannot recolour a shared gradient, so each LED carries a pair
         defined with its own colour. They are wrapped in a <defs> block inside
         the part so the markup stays self-contained and several LEDs of
         different colours on one board never share a definition.

         Radial gradients, not a blurred flat ellipse: light falls off smoothly
         with distance from the die, and a gradient renders that falloff directly.
         The old hard-edged ellipse plus a CSS drop-shadow on the group traced the
         group's RECTANGULAR bounding box, which is what put a square box around
         the part when it lit up. */
      const uid = 'lg' + Math.random().toString(36).slice(2, 9);
      const grad = (id, stops) =>
        '<radialGradient id="' +
        id +
        '" cx="50%" cy="50%" r="50%">' +
        stops
          .map((s) => '<stop offset="' + s[0] + '" stop-color="' + c.glow + '" stop-opacity="' + s[1] + '"/>')
          .join('') +
        '</radialGradient>';
      const defs =
        '<defs>' +
        grad(uid + '-h', [
          [0, 0.5],
          [0.45, 0.22],
          [0.75, 0.06],
          [1, 0],
        ]) +
        grad(uid + '-c', [
          [0, 1],
          [0.35, 0.55],
          [0.65, 0.18],
          [1, 0],
        ]) +
        '</defs>';
      /* Light has to be painted on BOTH sides of the body.

         Only painting it behind (the previous order) hides almost all of it: the
         lamp's own opaque artwork sits on top, so the one visible part is the
         rim just past the silhouette -- a faint edge that is easy to miss, which
         is why a lit LED looked like it was merely its own colour. The glow is
         therefore drawn behind the body (so light spills onto the board around
         the part) and again in front of it at low opacity (so the epoxy lens
         itself appears washed with its own light). Both layers share the same
         gradients, so they always agree. */
      const glowGroup = (role) =>
        '<g data-role="' +
        role +
        '" opacity="0" display="none">' +
        '<ellipse data-role="glow-halo" cx="22" cy="26" rx="30" ry="30" fill="url(#' +
        uid +
        '-h)" opacity="0.9"/>' +
        '<ellipse data-role="glow-core" cx="22" cy="26" rx="16" ry="16" fill="url(#' +
        uid +
        '-c)" opacity="0.85"/>' +
        '</g>';
      return (
        '<g class="led-part">' +
        defs +
        glowGroup('glow') +
        body +
        glowGroup('glow-front') +
        '<ellipse data-role="glow-hot" cx="18" cy="16" rx="5" ry="4.2" fill="#ffffff" opacity="0"/>' +
        '</g>'
      );
    },
    update(el, part, st) {
      const c = ledSpec((part.props && part.props.color) || 'red');
      const on = !!(st && st.led > 0.04);
      const level = AC.clamp((st && st.led) || 0, 0, 1);
      const litFill = on ? mixHex(c.glow, '#ffffff', 0.08 + level * 0.18) : c.tint;
      el.querySelectorAll('[data-role="led-body"]').forEach((node) => {
        node.setAttribute('fill', litFill);
      });
      el.querySelectorAll('[id="fz-led-path16"], [id="fz-led-path18"], [id="fz-led-ellipse24"]').forEach(
        (node) => {
          if (!node.hasAttribute('data-off-op'))
            node.setAttribute('data-off-op', node.getAttribute('opacity') || '0.18');
          node.setAttribute('opacity', on ? '0.06' : node.getAttribute('data-off-op'));
        }
      );
      const glow = el.querySelector('[data-role="glow"]');
      if (glow) {
        /* Brightness drives three things together, the way a real lamp behaves:
           the halo grows, it gets brighter, and the hot core tightens. Keeping
           them coupled is what makes a dim LED look like a dim lamp instead of
           a small bright one. */
        glow.setAttribute('opacity', on ? String(0.4 + level * 0.6) : '0');
        glow.setAttribute('display', on ? 'inline' : 'none');
        const halo = glow.querySelector('[data-role="glow-halo"]');
        if (halo) {
          /* The halo expands with drive; a barely-lit LED glows close to its
             own body, a fully driven one throws light much further. The base
             radius is scaled by GLOW_SCALE so the whole effect can be made more
             or less pronounced in one place. */
          const spread = 0.75 + level * 0.6;
          const r = 30 * spread * GLOW_SCALE;
          halo.setAttribute('rx', String(r));
          halo.setAttribute('ry', String(r));
          halo.setAttribute('opacity', String(0.5 + level * 0.5));
        }
        const core = glow.querySelector('[data-role="glow-core"]');
        if (core) {
          const cs = (0.8 + level * 0.5) * GLOW_SCALE;
          core.setAttribute('rx', String(16 * cs));
          core.setAttribute('ry', String(16 * cs));
          core.setAttribute('opacity', String(0.55 + level * 0.45));
        }
      }
      /* The second copy, painted over the body. Kept well below the back layer
         so the lamp still reads as a solid object rather than a coloured blob;
         it only needs enough to show the lens is glowing from within. */
      const front = el.querySelector('[data-role="glow-front"]');
      if (front) {
        front.setAttribute('opacity', on ? String(0.18 + level * 0.34) : '0');
        front.setAttribute('display', on ? 'inline' : 'none');
      }
      const hot = el.querySelector('[data-role="glow-hot"]');
      if (hot) {
        hot.setAttribute('opacity', on ? String(0.3 + level * 0.6) : '0');
        const hs = 0.85 + level * 0.45;
        hot.setAttribute('rx', String(5 * hs));
        hot.setAttribute('ry', String(4.2 * hs));
      }
      const root = el.querySelector('.led-part') || el;
      root.classList.toggle('led-on', on);
      /* No CSS drop-shadow here.

         `drop-shadow` follows the element's SILHOUETTE, and on an SVG group that
         is its rectangular bounding box -- so it painted a soft SQUARE around the
         LED, which is exactly what made the lit state look wrong. The radial
         gradients in the <defs> now carry the light, and they are circular by
         construction, so the part needs no shadow filter at all. */
      root.style.filter = '';
    },
  };

  /* ------------------------------ Resistor ------------------------------ */
  {
    /* The artwork spans 1.455 → 30.2 in raw units along its legs. This mapping
       puts both leg tips on the 20 px grid, at x=2 and x=82, y=11. */
    const RES_T = 'translate(-2.049 1.429) scale(2.7831)';
    catalog['resistor'] = {
      name: 'Resistor',
      category: 'basic',
      w: 88,
      h: 22,
      keywords: 'resistor ohm resistance',
      icon: 'resistor',
      pins: [pin('1', '1', 2, 11, 'pin'), pin('2', '2', 82, 11, 'pin')],
      defaults: { value: 220 },
      props: [
        {
          key: 'value',
          label: 'Resistance',
          type: 'number',
          min: 1,
          max: 10000000,
          step: 1,
          unit: 'Ω',
          standard: 'resistance',
        },
      ],
      draw(part) {
        const bands = resistorColors((part.props && part.props.value) || 220);
        let markup = art('resistor', RES_T);
        bands.forEach((color, i) => {
          markup = repaint(markup, '__B' + (i + 1) + '__', color);
        });
        return markup;
      },
    };
  }

  /* ------------------------------ Capacitor ------------------------------ */
  catalog['capacitor'] = {
    name: 'Capacitor',
    category: 'basic',
    w: 40,
    h: 116,
    keywords: 'capacitor cap farad electrolytic',
    icon: 'capacitor',
    pins: [pin('1', '+', 10, 116, 'pin'), pin('2', '−', 30, 116, 'pin')],
    defaults: { value: 100, voltage: 25 },
    props: [
      {
        key: 'value',
        label: 'Capacitance',
        type: 'number',
        min: 1,
        max: 100000,
        unit: 'µF',
        standard: 'capacitance',
      },
      { key: 'voltage', label: 'Voltage', type: 'number', min: 6, max: 450, unit: 'V' },
    ],
    draw() {
      return art('capacitor', 'translate(0.22 0) scale(2)');
    },
  };

  /* ------------------------------ Pushbutton ------------------------------ */
  catalog['button'] = {
    name: 'Pushbutton',
    category: 'basic',
    w: 50,
    h: 70,
    keywords: 'button switch push tactile',
    icon: 'button',
    /* The two contact rows are 60 px apart, so the part straddles the
       breadboard centre channel exactly like a real tactile switch. */
    pins: [
      pin('1', '1', 4, 4, 'pin'),
      pin('2', '2', 44, 4, 'pin'),
      pin('3', '3', 4, 64, 'pin'),
      pin('4', '4', 44, 64, 'pin'),
    ],
    defaults: {},
    props: [],
    internalEdges(part) {
      return part.props && part.props.pressed
        ? [
            ['1', '2'],
            ['3', '4'],
            ['2', '3'],
          ]
        : [
            ['1', '2'],
            ['3', '4'],
          ];
    },
    draw() {
      return art('button', 'translate(-0.212 -0.439) scale(2 2.087)');
    },
    update(el, part, st) {
      const cap = el.querySelector('[data-role="cap"]');
      if (cap) cap.setAttribute('transform', st.pressed ? 'translate(0 1.2)' : 'translate(0 0)');
      el.classList.toggle('pressed', !!st.pressed);
    },
  };

  /* ------------------------------ Potentiometer ------------------------------ */
  catalog['potentiometer'] = {
    name: 'Potentiometer',
    category: 'basic',
    w: 50,
    h: 66,
    keywords: 'pot potentiometer variable resistor knob',
    icon: 'potentiometer',
    pins: [pin('1', '1', 5, 63, 'pin'), pin('2', 'Wiper', 25, 3, 'pin'), pin('3', '3', 45, 63, 'pin')],
    defaults: { value: 50 },
    props: [{ key: 'value', label: 'Position', type: 'range', min: 0, max: 100, step: 1, unit: '%' }],
    draw() {
      return art('potentiometer', 'scale(0.2)');
    },
    update(el, part) {
      const knob = el.querySelector('[data-role="knob"]');
      const value = part.props && part.props.value != null ? part.props.value : 50;
      if (knob)
        knob.setAttribute('transform', 'rotate(' + (-135 + (value / 100) * 270) + ' 123.56896 163.419)');
    },
  };

  /* ------------------------------ Piezo Buzzer ------------------------------ */
  {
    /* Piezo disc artwork: legs end at raw y=76.004 → y=211 after scaling.
       Shifting x by −3.13 puts both leg tips on the 20 px grid. */
    const PIEZO_T = 'translate(-3.13 0) scale(2.7778)';
    catalog['buzzer'] = {
      name: 'Piezo Buzzer',
      category: 'advanced',
      w: 218,
      h: 212,
      keywords: 'buzzer piezo sound speaker tone',
      icon: 'buzzer',
      pins: [pin('1', '−', 96, 211, 'pin'), pin('2', '+', 116, 211, 'pin')],
      defaults: {},
      props: [],
      draw() {
        return (
          art('piezo', PIEZO_T) +
          '<g data-role="waves" opacity="0" fill="none" stroke="#3b82f6" stroke-width="2.4" stroke-linecap="round">' +
          '<path d="M206 74c12-11 12-34 0-45"/>' +
          '<path d="M216 84c21-17 21-54 0-71"/>' +
          '</g>'
        );
      },
      update(el, part, st) {
        const waves = el.querySelector('[data-role="waves"]');
        if (waves) waves.setAttribute('opacity', st.buzzer ? '1' : '0');
      },
    };
  }

  /* ------------------------------ Photoresistor ------------------------------ */
  catalog['photoresistor'] = {
    name: 'Photoresistor',
    category: 'advanced',
    w: 68,
    h: 32,
    keywords: 'light ldr photoresistor sensor',
    icon: 'ldr',
    pins: [pin('1', '1', 2, 30, 'pin'), pin('2', '2', 62, 30, 'pin')],
    defaults: { light: 60 },
    props: [{ key: 'light', label: 'Light level', type: 'range', min: 0, max: 100, step: 1, unit: '%' }],
    draw() {
      return (
        art('ldr', 'translate(-0.178 0) scale(2.7778)') +
        '<g stroke="#9aa3ae" stroke-width="2.2" stroke-linecap="round">' +
        '<line x1="2" y1="26.5" x2="2" y2="30"/>' +
        '<line x1="62" y1="26.5" x2="62" y2="30"/>' +
        '</g>'
      );
    },
  };

  /* ------------------------------ TMP36 ------------------------------ */
  catalog['tmp36'] = {
    name: 'TMP36 Temp',
    category: 'advanced',
    w: 46,
    h: 88,
    keywords: 'temperature tmp36 sensor analog',
    icon: 'temp',
    pins: [
      pin('VCC', 'VCC', 3, 87, 'power'),
      pin('VOUT', 'VOUT', 23, 87, 'pin'),
      pin('GND', 'GND', 43, 87, 'gnd'),
    ],
    defaults: { temp: 22 },
    props: [{ key: 'temp', label: 'Temperature', type: 'range', min: -10, max: 60, step: 1, unit: '°C' }],
    draw() {
      return art('tmp36', 'scale(2.7778)');
    },
  };

  /* ------------------------------ Servo ------------------------------ */
  catalog['servo'] = {
    name: 'Servo Motor',
    category: 'advanced',
    w: 340,
    h: 100,
    keywords: 'servo motor sg90 angle',
    icon: 'servo',
    pins: [
      pin('S', 'Signal', 80, 70, 'pin'),
      pin('V', '5V', 80, 80, 'power'),
      pin('G', 'GND', 80, 90, 'gnd'),
    ],
    defaults: {},
    props: [],
    draw() {
      return (
        art('servo', 'scale(2.2222)') +
        '<g data-role="horn" transform="rotate(0 222 50)">' +
        '<rect x="217" y="8" width="10" height="44" rx="5" fill="#f6f8fb" stroke="#aeb7c2" stroke-width="1.2"/>' +
        '<circle cx="222" cy="12" r="4.4" fill="#dbe2ea" stroke="#aeb7c2" stroke-width="1"/>' +
        '<circle cx="222" cy="50" r="11" fill="#eef2f7" stroke="#aeb7c2" stroke-width="1.2"/>' +
        '<circle cx="222" cy="50" r="4.6" fill="#c3ccd6"/>' +
        '</g>'
      );
    },
    update(el, part, st) {
      const horn = el.querySelector('[data-role="horn"]');
      if (horn) {
        const angle = st.servoAngle == null ? 90 : st.servoAngle;
        horn.setAttribute('transform', 'rotate(' + (angle - 90) + ' 222 50)');
      }
    },
  };

  /* ------------------------------ 7-segment ------------------------------ */
  catalog['seven-segment'] = {
    name: '7-Segment',
    category: 'advanced',
    w: 102,
    h: 140,
    keywords: 'seven segment display digit led',
    icon: 'seven',
    pins: [
      pin('g', 'g', 10, 9, 'pin'),
      pin('f', 'f', 30, 9, 'pin'),
      pin('com2', 'COM', 50, 9, 'pin'),
      pin('a', 'a', 70, 9, 'pin'),
      pin('b', 'b', 90, 9, 'pin'),
      pin('e', 'e', 10, 129, 'pin'),
      pin('d', 'd', 30, 129, 'pin'),
      pin('com', 'COM', 50, 129, 'pin'),
      pin('c', 'c', 70, 129, 'pin'),
      pin('dp', 'dp', 90, 129, 'pin'),
    ],
    defaults: {},
    props: [],
    internalEdges() {
      return [['com', 'com2']];
    },
    draw() {
      return art('seven', 'translate(0.79 -0.21) scale(2.7778)');
    },
    update(el, part, st) {
      const on = '#f03c2e';
      const off = '#d1c7c7';
      const map = st.segments || [];
      const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
      names.forEach((name, i) => {
        const node = el.querySelector('[data-seg="' + name + '"]');
        if (node) {
          /* Fritzing segment art is a filled polygon, so recolour fill (and
             stroke for any outline variants) instead of only the stroke. */
          node.setAttribute('fill', map[i] ? on : off);
          node.setAttribute('stroke', map[i] ? on : off);
          node.style.filter = map[i] ? 'drop-shadow(0 0 3px rgba(240,60,46,.8))' : '';
        }
      });
    },
  };

  /* ------------------------------ RGB LED ------------------------------ */
  catalog['rgb-led'] = {
    name: 'RGB LED',
    category: 'advanced',
    w: 68,
    h: 126,
    keywords: 'rgb led color led',
    icon: 'rgb',
    pins: [
      pin('R', 'R', 3, 125, 'pin'),
      pin('C', '−', 23, 125, 'pin'),
      pin('G', 'G', 43, 125, 'pin'),
      pin('B', 'B', 63, 125, 'pin'),
    ],
    defaults: {},
    props: [],
    draw() {
      /* Same radial-gradient treatment as the single-colour LED, so the light
         is round and falls off smoothly instead of being a blurred disc plus a
         drop-shadow on the group's rectangular silhouette. The RGB lamp's colour
         changes while it runs, so the stops are filled in by update(). */
      const uid = 'rg' + Math.random().toString(36).slice(2, 9);
      return (
        '<g class="rgb-part">' +
        '<defs>' +
        '<radialGradient id="' +
        uid +
        '-h" cx="50%" cy="50%" r="50%">' +
        '<stop offset="0" stop-opacity="0.5"/>' +
        '<stop offset="0.45" stop-opacity="0.22"/>' +
        '<stop offset="0.75" stop-opacity="0.06"/>' +
        '<stop offset="1" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<radialGradient id="' +
        uid +
        '-c" cx="50%" cy="50%" r="50%">' +
        '<stop offset="0" stop-opacity="1"/>' +
        '<stop offset="0.35" stop-opacity="0.55"/>' +
        '<stop offset="0.65" stop-opacity="0.18"/>' +
        '<stop offset="1" stop-opacity="0"/>' +
        '</radialGradient>' +
        '</defs>' +
        /* Behind the body and again over it -- see the LED above: a glow painted
           only behind opaque artwork shows as a thin rim and reads as no glow at
           all. */
        '<g data-role="glow" opacity="0" display="none">' +
        '<ellipse data-role="glow-halo" cx="33" cy="38" rx="30" ry="28" fill="url(#' +
        uid +
        '-h)" opacity="0.9"/>' +
        '<ellipse data-role="glow-core" cx="33" cy="38" rx="16" ry="15" fill="url(#' +
        uid +
        '-c)" opacity="0.85"/>' +
        '</g>' +
        art('rgb', 'scale(2.7778)') +
        '<g data-role="glow-front" opacity="0" display="none">' +
        '<ellipse data-role="glow-halo" cx="33" cy="38" rx="30" ry="28" fill="url(#' +
        uid +
        '-h)" opacity="0.9"/>' +
        '<ellipse data-role="glow-core" cx="33" cy="38" rx="16" ry="15" fill="url(#' +
        uid +
        '-c)" opacity="0.85"/>' +
        '</g>' +
        '<ellipse data-role="glow-hot" cx="30" cy="32" rx="5" ry="4.2" fill="#ffffff" opacity="0"/>' +
        '</g>'
      );
    },
    update(el, part, st) {
      const rgb = (st && st.rgb) || { r: 0, g: 0, b: 0 };
      const max = Math.max(rgb.r, rgb.g, rgb.b);
      const lit = max > 0.02;
      const tint = lit
        ? 'rgb(' +
          Math.round(40 + rgb.r * 215) +
          ',' +
          Math.round(40 + rgb.g * 215) +
          ',' +
          Math.round(40 + rgb.b * 215) +
          ')'
        : '#e6e9ee';
      el.querySelectorAll('[data-role="rgb-body"]').forEach((node) => node.setAttribute('fill', tint));
      const fill =
        'rgb(' +
        Math.round(rgb.r * 255) +
        ',' +
        Math.round(rgb.g * 255) +
        ',' +
        Math.round(rgb.b * 255) +
        ')';
      const glow = el.querySelector('[data-role="glow"]');
      if (glow) {
        glow.setAttribute('opacity', lit ? String(0.35 + max * 0.65) : '0');
        glow.setAttribute('display', lit ? 'inline' : 'none');
        /* The colour is only known at run time, so the gradient stops are
           recoloured here instead of being baked into the fill. */
        const recolour = (sel, spread) => {
          const node = glow.querySelector(sel);
          if (!node) return;
          node.querySelectorAll('stop').forEach((s) => s.setAttribute('stop-color', fill));
          const base = sel === '[data-role="glow-halo"]' ? { x: 30, y: 28 } : { x: 15, y: 14 };
          node.setAttribute('rx', String(base.x * spread));
          node.setAttribute('ry', String(base.y * spread));
          node.setAttribute('opacity', String(0.45 + max * 0.55));
        };
        recolour('[data-role="glow-halo"]', (0.75 + max * 0.6) * GLOW_SCALE);
        recolour('[data-role="glow-core"]', (0.8 + max * 0.5) * GLOW_SCALE);
      }
      const hot = el.querySelector('[data-role="glow-hot"]');
      if (hot) hot.setAttribute('opacity', lit ? String(0.3 + max * 0.6) : '0');
      const rgbFront = el.querySelector('[data-role="glow-front"]');
      if (rgbFront) {
        rgbFront.setAttribute('opacity', lit ? String(0.18 + max * 0.34) : '0');
        rgbFront.setAttribute('display', lit ? 'inline' : 'none');
      }
      const root = el.querySelector('.rgb-part') || el;
      /* No drop-shadow: it follows the group's rectangular silhouette and put a
         soft square around the part. The radial gradients carry the light. */
      root.style.filter = '';
    },
  };

  /* ------------------------------ LCD ------------------------------ */
  catalog['lcd'] = {
    name: 'LCD 16×2',
    category: 'advanced',
    w: 630,
    h: 284,
    keywords: 'lcd display screen 16x2 liquid crystal',
    icon: 'lcd',
    pins: [
      pin('VSS', 'VSS', 54, 10, 'gnd'),
      pin('VDD', 'VDD', 74, 10, 'power'),
      pin('V0', 'V0', 94, 10, 'pin'),
      pin('RS', 'RS', 114, 10, 'pin'),
      pin('RW', 'RW', 134, 10, 'pin'),
      pin('E', 'E', 154, 10, 'pin'),
      pin('D4', 'D4', 254, 10, 'pin'),
      pin('D5', 'D5', 274, 10, 'pin'),
      pin('D6', 'D6', 294, 10, 'pin'),
      pin('D7', 'D7', 314, 10, 'pin'),
      pin('A', 'A', 334, 10, 'power'),
      pin('K', 'K', 354, 10, 'gnd'),
    ],
    defaults: {},
    props: [],
    draw() {
      const textAttrs =
        'font-family="ui-monospace,Consolas,monospace" font-size="42" fill="#1d3b22" ' +
        'textLength="515" lengthAdjust="spacingAndGlyphs" xml:space="preserve" opacity=".92"';
      return (
        art('lcd', 'translate(0 0.37) scale(2.7778)') +
        '<text data-role="lcd0" x="54" y="125" ' +
        textAttrs +
        '>                </text>' +
        '<text data-role="lcd1" x="54" y="193" ' +
        textAttrs +
        '>                </text>'
      );
    },
    update(el, part, st) {
      const lines = st.lcd || ['', ''];
      const a = el.querySelector('[data-role="lcd0"]');
      const b = el.querySelector('[data-role="lcd1"]');
      if (a) a.textContent = (lines[0] || '').padEnd(16).slice(0, 16);
      if (b) b.textContent = (lines[1] || '').padEnd(16).slice(0, 16);
    },
  };

  /* ------------------------------ Ultrasonic ------------------------------ */
  catalog['ultrasonic'] = {
    name: 'HC-SR04',
    category: 'advanced',
    w: 356,
    h: 186,
    keywords: 'ultrasonic distance hc-sr04 sensor range',
    icon: 'ultrasonic',
    pins: [
      pin('VCC', 'VCC', 144, 181, 'power'),
      pin('TRIG', 'TRIG', 164, 181, 'pin'),
      pin('ECHO', 'ECHO', 184, 181, 'pin'),
      pin('GND', 'GND', 204, 181, 'gnd'),
    ],
    defaults: { distance: 40 },
    props: [{ key: 'distance', label: 'Distance', type: 'range', min: 2, max: 200, step: 1, unit: 'cm' }],
    draw() {
      return art('ultrasonic', 'translate(-0.86 -0.6) scale(0.2)');
    },
  };

  const SCH_INK = '#111827';
  const SCH_MUTED = '#64748b';
  const SCH_FONT = 'font-family="Inter,Segoe UI,sans-serif"';

  function schBox(w, h, label) {
    return (
      '<rect x="4" y="4" width="' +
      (w - 8) +
      '" height="' +
      (h - 8) +
      '" rx="2" fill="#fff" stroke="' +
      SCH_INK +
      '" stroke-width="1.6"/>' +
      (label
        ? '<text x="' +
          w / 2 +
          '" y="' +
          (h / 2 + 4) +
          '" text-anchor="middle" font-size="11" fill="' +
          SCH_INK +
          '" ' +
          SCH_FONT +
          '>' +
          AC.escapeHtml(label) +
          '</text>'
        : '')
    );
  }

  function schText(x, y, text, opts) {
    opts = opts || {};
    return (
      '<text x="' +
      x +
      '" y="' +
      y +
      '" text-anchor="' +
      (opts.anchor || 'middle') +
      '" font-size="' +
      (opts.size || 8) +
      '" fill="' +
      (opts.fill || SCH_MUTED) +
      '" ' +
      SCH_FONT +
      (opts.weight ? ' font-weight="' + opts.weight + '"' : '') +
      '>' +
      AC.escapeHtml(text) +
      '</text>'
    );
  }

  function schLead(x1, y1, x2, y2) {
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
      SCH_INK +
      '" stroke-width="1.6"/>'
    );
  }

  function fmtOhms(value) {
    const n = Number(value);
    if (!isFinite(n) || n <= 0) return '—';
    if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + ' MΩ';
    if (n >= 1e3) return (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + ' kΩ';
    return Math.round(n * 10) / 10 + ' Ω';
  }

  function schPinLabel(pin, box, size) {
    let lx = pin.x,
      ly = pin.y + 4,
      anchor = 'middle';
    const pad = 14;
    if (pin.y <= box.y + pad) {
      ly = pin.y + 10;
    } else if (pin.y >= box.y + box.h - pad) {
      ly = pin.y - 4;
    } else if (pin.x <= box.x + pad) {
      lx = pin.x + 5;
      ly = pin.y + 3;
      anchor = 'start';
    } else if (pin.x >= box.x + box.w - pad) {
      lx = pin.x - 5;
      ly = pin.y + 3;
      anchor = 'end';
    } else {
      /* Pins grouped in the middle (servo headers, for example) are easier
         to read when their labels sit beside the stub. */
      lx = pin.x + 6;
      ly = pin.y + 3;
      anchor = 'start';
    }
    return (
      '<text x="' +
      lx +
      '" y="' +
      ly +
      '" text-anchor="' +
      anchor +
      '" font-size="' +
      (size || 7) +
      '" fill="#475569" font-family="sans-serif">' +
      AC.escapeHtml(pin.label == null ? pin.id : pin.label) +
      '</text>'
    );
  }

  /* IEEE-style schematic module: a sharp rectangle, pin stubs and pin names.
     Used for the board and the larger breakout-style parts. */
  function schModule(part, def, title, subtitle, opts) {
    opts = opts || {};
    const w = def.w,
      h = def.h;
    const pad = opts.pad == null ? 14 : opts.pad;
    const box = { x: pad, y: pad, w: Math.max(4, w - pad * 2), h: Math.max(4, h - pad * 2) };
    const fill = opts.fill || '#ffffff';
    const stroke = opts.stroke || SCH_INK;
    let out =
      '<g class="sch-module">' +
      '<rect x="' +
      box.x +
      '" y="' +
      box.y +
      '" width="' +
      box.w +
      '" height="' +
      box.h +
      '" rx="' +
      (opts.rx == null ? 1 : opts.rx) +
      '" fill="' +
      fill +
      '" stroke="' +
      stroke +
      '" stroke-width="' +
      (opts.sw || 1.8) +
      '"' +
      (opts.dash ? ' stroke-dasharray="' + opts.dash + '"' : '') +
      '/>';
    if (opts.body) out += opts.body;
    def.pins.forEach((pin) => {
      if (pin.kind === 'hole') return;
      const inside = pin.x >= box.x && pin.x <= box.x + box.w && pin.y >= box.y && pin.y <= box.y + box.h;
      if (!inside) {
        const dl = Math.abs(pin.x - box.x),
          dr = Math.abs(pin.x - (box.x + box.w)),
          dt = Math.abs(pin.y - box.y),
          db = Math.abs(pin.y - (box.y + box.h));
        const m = Math.min(dl, dr, dt, db);
        let ex = pin.x,
          ey = pin.y;
        if (m === dl) ex = box.x;
        else if (m === dr) ex = box.x + box.w;
        else if (m === dt) ey = box.y;
        else ey = box.y + box.h;
        out +=
          '<line x1="' +
          pin.x +
          '" y1="' +
          pin.y +
          '" x2="' +
          ex +
          '" y2="' +
          ey +
          '" stroke="' +
          stroke +
          '" stroke-width="1.6"/>';
      }
      out += schPinLabel(pin, box, opts.pinSize);
    });
    if (title) {
      const ty = opts.titleY == null ? h / 2 + 4 : opts.titleY;
      out +=
        '<text x="' +
        w / 2 +
        '" y="' +
        ty +
        '" text-anchor="middle" font-size="' +
        (opts.titleSize || 13) +
        '" font-weight="700" fill="' +
        SCH_INK +
        '" ' +
        SCH_FONT +
        '>' +
        AC.escapeHtml(title) +
        '</text>';
      if (subtitle) {
        out +=
          '<text x="' +
          w / 2 +
          '" y="' +
          (ty + (opts.subGap == null ? 16 : opts.subGap)) +
          '" text-anchor="middle" font-size="' +
          (opts.subSize || 9) +
          '" fill="' +
          SCH_MUTED +
          '" ' +
          SCH_FONT +
          '>' +
          AC.escapeHtml(subtitle) +
          '</text>';
      }
    }
    return out + '</g>';
  }

  AC.schematicDraw = function (part) {
    const def = catalog[part.type];
    if (!def) return '';
    const w = def.w;
    const h = def.h;
    const cx = w / 2;
    const cy = h / 2;
    const props = part.props || {};
    switch (part.type) {
      case 'arduino-uno': {
        const body =
          '<rect x="228" y="150" width="134" height="120" fill="#ffffff" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          schText(295, 204, 'ATmega328P', { size: 12, weight: '700', fill: SCH_INK }) +
          schText(295, 220, 'DIP-28', { size: 8 }) +
          '<circle cx="244" cy="164" r="3.2" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.1"/>';
        return schModule(part, def, 'ARDUINO UNO R3', '5 V logic', {
          pad: 16,
          fill: '#ffffff',
          body: body,
          titleSize: 16,
          subSize: 10,
          subGap: 16,
          titleY: 112,
          rx: 1,
          sw: 1.8,
        });
      }
      case 'breadboard': {
        /* In schematic view the breadboard is a ghost outline so nets stay
           visible while the IEEE symbols sit on top of the same pin grid. */
        const body =
          '<line x1="18" y1="210" x2="' +
          (w - 18) +
          '" y2="210" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="6 5"/>';
        return schModule(part, def, 'BREADBOARD', 'internal nets only', {
          pad: 8,
          fill: '#ffffff',
          stroke: '#94a3b8',
          dash: '7 5',
          sw: 1.6,
          body: body,
          titleSize: 16,
          subSize: 10,
          titleY: 238,
          subGap: 16,
          rx: 2,
        });
      }
      case 'resistor': {
        const v = fmtOhms(props.value != null ? props.value : 220);
        return (
          '<path d="M2 ' +
          cy +
          ' H16 l4 -9 8 18 8 -18 8 18 8 -18 8 18 4 -9 H' +
          (w - 2) +
          '" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.8" stroke-linejoin="miter"/>' +
          schText(cx, cy - 14, v, { size: 9, fill: SCH_INK })
        );
      }
      case 'multimeter': {
        const mode = props.mode || 'voltage';
        const glyph = mode === 'current' ? 'A' : mode === 'resistance' ? 'Ω' : 'V';
        const unit = mode === 'current' ? 'A' : mode === 'resistance' ? 'Ω' : 'V';
        return (
          '<g class="meter-part sch-meter">' +
          schLead(55, 260, 55, 188) +
          schLead(135, 260, 135, 188) +
          '<circle cx="95" cy="118" r="52" fill="#ffffff" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<text x="95" y="128" text-anchor="middle" font-size="28" font-weight="700" fill="' +
          SCH_INK +
          '" ' +
          SCH_FONT +
          '>' +
          glyph +
          '</text>' +
          '<text data-role="meter-value" x="95" y="86" text-anchor="middle" font-size="13" font-weight="700" fill="' +
          SCH_INK +
          '" font-family="ui-monospace,Consolas,monospace">0.00</text>' +
          '<text data-role="meter-unit" x="95" y="154" text-anchor="middle" font-size="10" fill="' +
          SCH_MUTED +
          '" ' +
          SCH_FONT +
          '>' +
          unit +
          '</text>' +
          '<text data-role="meter-mode" x="95" y="172" text-anchor="middle" font-size="8" fill="' +
          SCH_MUTED +
          '" ' +
          SCH_FONT +
          '>' +
          (mode === 'current' ? 'AMMETER' : mode === 'resistance' ? 'OHMMETER' : 'VOLTMETER') +
          '</text>' +
          schText(55, 182, 'COM', { size: 8, fill: SCH_INK }) +
          schText(135, 182, 'VΩA', { size: 8, fill: SCH_INK }) +
          '<g data-role="meter-dial"></g>' +
          '<circle data-role="meter-dial-hit" cx="95" cy="118" r="52" fill="transparent"/>' +
          '</g>'
        );
      }
      case 'led': {
        const c = ledSpec(props.color || 'red');
        return (
          '<g class="led-part">' +
          '<g data-role="glow" opacity="0" display="none">' +
          '<circle data-role="glow-halo" cx="20" cy="52" r="22" fill="' +
          c.glow +
          '" opacity=".45"/>' +
          '</g>' +
          schLead(10, h, 10, 68) +
          schLead(30, h, 30, 68) +
          '<line x1="10" y1="68" x2="30" y2="68" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<path data-role="led-body" d="M10 44 H30 L20 68 Z" fill="' +
          c.tint +
          '" fill-opacity="0.35" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<path d="M32 40 l10 -10 M42 30 h-4 M42 30 v4 M34 52 l10 -10 M44 42 h-4 M44 42 v4" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.3"/>' +
          '<circle data-role="glow-hot" cx="20" cy="54" r="3" fill="#ffffff" opacity="0"/>' +
          schText(cx, 36, c.label, { size: 8, fill: SCH_INK }) +
          '</g>'
        );
      }
      case 'battery-9v': {
        const v = props.voltage != null ? props.voltage : 9;
        return (
          schLead(140, 15, 78, 15) +
          schLead(140, 25, 78, 25) +
          schLead(78, 15, 78, 86) +
          schLead(78, 25, 78, 150) +
          '<line x1="54" y1="86" x2="102" y2="86" stroke="' +
          SCH_INK +
          '" stroke-width="3.4"/>' +
          '<line x1="62" y1="102" x2="94" y2="102" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<line x1="54" y1="118" x2="102" y2="118" stroke="' +
          SCH_INK +
          '" stroke-width="3.4"/>' +
          '<line x1="62" y1="134" x2="94" y2="134" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<line x1="54" y1="150" x2="102" y2="150" stroke="' +
          SCH_INK +
          '" stroke-width="3.4"/>' +
          '<text data-role="battery-label" x="78" y="72" text-anchor="middle" font-size="13" font-weight="700" fill="' +
          SCH_INK +
          '" ' +
          SCH_FONT +
          '>' +
          AC.escapeHtml(v) +
          'V</text>' +
          schText(118, 18, '+', { size: 12, fill: SCH_INK, anchor: 'start' }) +
          schText(118, 40, '−', { size: 12, fill: SCH_INK, anchor: 'start' })
        );
      }
      case 'ac-source': {
        const v = props.voltage != null ? props.voltage : 5;
        const f = props.frequency != null ? props.frequency : 50;
        return (
          schLead(8, 40, 18, 40) +
          schLead(62, 40, 72, 40) +
          '<circle cx="40" cy="40" r="22" fill="#fff" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<path d="M27 40 c4 -11 8 -11 12 0 s8 11 12 0" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          schText(40, 74, v + ' V · ' + f + ' Hz', { size: 8 })
        );
      }
      case 'capacitor': {
        const val = props.value != null ? props.value : 100;
        return (
          schLead(10, h, 10, 62) +
          schLead(30, h, 30, 62) +
          '<line x1="2" y1="50" x2="38" y2="50" stroke="' +
          SCH_INK +
          '" stroke-width="2.4"/>' +
          '<line x1="2" y1="62" x2="38" y2="62" stroke="' +
          SCH_INK +
          '" stroke-width="2.4"/>' +
          schText(4, 44, '+', { size: 11, fill: SCH_INK, anchor: 'start' }) +
          schText(cx, 40, val + ' µF', { size: 8, fill: SCH_INK })
        );
      }
      case 'button':
        return (
          schLead(4, 4, 4, 28) +
          schLead(44, 4, 44, 28) +
          schLead(4, 64, 4, 42) +
          schLead(44, 64, 44, 42) +
          '<line x1="4" y1="28" x2="18" y2="28" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<line x1="32" y1="28" x2="44" y2="28" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<line x1="4" y1="42" x2="18" y2="42" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<line x1="32" y1="42" x2="44" y2="42" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<g data-role="cap">' +
          '<line x1="18" y1="22" x2="32" y2="22" stroke="' +
          SCH_INK +
          '" stroke-width="2"/>' +
          '<line x1="25" y1="16" x2="25" y2="22" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '</g>' +
          schText(25, 56, 'SW', { size: 8, fill: SCH_INK })
        );
      case 'potentiometer': {
        const v = props.value != null ? props.value : 50;
        return (
          schLead(5, 63, 5, 40) +
          schLead(45, 63, 45, 40) +
          '<path d="M5 40 H14 l4 -8 6 16 6 -16 6 16 4 -8 H45" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          schLead(25, 3, 25, 28) +
          '<path d="M21 28 L25 36 L29 28 Z" fill="' +
          SCH_INK +
          '"/>' +
          schText(25, 54, v + '%', { size: 8, fill: SCH_INK })
        );
      }
      case 'buzzer':
        return (
          schLead(96, 211, 96, 156) +
          schLead(116, 211, 116, 156) +
          '<circle cx="106" cy="104" r="48" fill="#fff" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<path d="M90 86 v36 l28 -18 z" fill="' +
          SCH_INK +
          '"/>' +
          '<g data-role="waves" opacity="0" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.8" stroke-linecap="round">' +
          '<path d="M162 88c10-9 10-28 0-37"/><path d="M174 96c17-14 17-43 0-57"/>' +
          '</g>' +
          schText(106, 168, 'BZ', { size: 10, fill: SCH_INK })
        );
      case 'photoresistor': {
        const light = props.light != null ? props.light : 60;
        return (
          schLead(2, 30, 2, 16) +
          schLead(62, 30, 62, 16) +
          '<circle cx="34" cy="16" r="14" fill="#fff" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<path d="M20 16 H26 l3 -6 6 12 6 -12 3 6 H48" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.4"/>' +
          '<path d="M46 2 l-8 8 M50 4 l-8 8" fill="none" stroke="' +
          SCH_INK +
          '" stroke-width="1.2"/>' +
          schText(34, 8, light + '%', { size: 7 })
        );
      }
      case 'rgb-led':
        return (
          '<g class="rgb-part">' +
          '<g data-role="glow" opacity="0" display="none">' +
          '<circle data-role="glow-halo" cx="34" cy="52" r="24" fill="#ffffff" opacity=".45"/>' +
          '</g>' +
          schLead(3, 125, 3, 78) +
          schLead(23, 125, 23, 72) +
          schLead(43, 125, 43, 72) +
          schLead(63, 125, 63, 78) +
          '<line x1="3" y1="78" x2="23" y2="72" stroke="' +
          SCH_INK +
          '" stroke-width="1.5"/>' +
          '<line x1="63" y1="78" x2="43" y2="72" stroke="' +
          SCH_INK +
          '" stroke-width="1.5"/>' +
          '<line x1="10" y1="72" x2="58" y2="72" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<path data-role="rgb-body" d="M14 40 H54 L34 72 Z" fill="#e6e9ee" fill-opacity="0.4" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          schText(20, 58, 'R', { size: 8, fill: '#d33a2c' }) +
          schText(34, 54, 'G', { size: 8, fill: '#2f9e44' }) +
          schText(48, 58, 'B', { size: 8, fill: '#245cff' }) +
          '<circle data-role="glow-hot" cx="34" cy="52" r="3" fill="#ffffff" opacity="0"/>' +
          schText(34, 32, 'RGB', { size: 8, fill: SCH_INK }) +
          '</g>'
        );
      case 'seven-segment': {
        const body =
          '<rect x="24" y="28" width="54" height="84" fill="#ffffff" stroke="' +
          SCH_INK +
          '" stroke-width="1.6"/>' +
          '<text x="51" y="88" text-anchor="middle" font-size="42" font-family="ui-monospace,Consolas,monospace" fill="' +
          SCH_INK +
          '">8</text>';
        return schModule(part, def, '7-SEG', '', {
          body: body,
          pinSize: 6.2,
          titleY: 22,
          titleSize: 9,
          pad: 10,
        });
      }
      case 'lcd': {
        const body =
          '<rect x="40" y="40" width="550" height="196" fill="#ffffff" stroke="' +
          SCH_INK +
          '" stroke-width="1.8"/>' +
          '<text data-role="lcd0" x="58" y="128" xml:space="preserve" font-family="ui-monospace,Consolas,monospace" font-size="36" fill="' +
          SCH_INK +
          '">                </text>' +
          '<text data-role="lcd1" x="58" y="196" xml:space="preserve" font-family="ui-monospace,Consolas,monospace" font-size="36" fill="' +
          SCH_INK +
          '">                </text>';
        return schModule(part, def, 'LCD 16×2', '', {
          body: body,
          pinSize: 6.2,
          titleY: 268,
          titleSize: 12,
          pad: 16,
        });
      }
      case 'servo':
        return schModule(part, def, 'SERVO', 'SG90', {
          titleY: 46,
          subGap: 14,
          titleSize: 13,
          subSize: 9,
          fill: '#ffffff',
          pad: 16,
        });
      case 'tmp36': {
        const temp = props.temp != null ? props.temp : 22;
        return schModule(part, def, 'TMP36', temp + ' °C', {
          pad: 10,
          titleSize: 9,
          subSize: 8,
          titleY: 40,
          subGap: 13,
        });
      }
      case 'ultrasonic': {
        const dist = props.distance != null ? props.distance : 40;
        return schModule(part, def, 'HC-SR04', dist + ' cm', {
          titleY: 90,
          subGap: 16,
          titleSize: 14,
          subSize: 10,
          pad: 16,
        });
      }
      default:
        return schBox(w, h, def.name);
    }
  };

  AC.catalog = catalog;
  AC.catalogOrder = [
    'arduino-uno',
    'breadboard',
    'battery-9v',
    'ac-source',
    'multimeter',
    'led',
    'resistor',
    'capacitor',
    'button',
    'potentiometer',
    'buzzer',
    'rgb-led',
    'seven-segment',
    'lcd',
    'servo',
    'photoresistor',
    'tmp36',
    'ultrasonic',
  ];

  AC.partState = {};
})(typeof window !== 'undefined' ? window : globalThis);
