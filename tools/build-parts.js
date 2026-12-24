/* Build js/parts-art.js from Fritzing breadboard-view SVGs.
   Run: node tools/build-parts.js */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'assets', 'parts');
const outFile = path.join(root, 'js', 'parts-art.js');

const PARTS = {
  uno: 'arduino_Uno_Rev3_breadboard.svg',
  breadboard: 'halfBreadboard.svg',
  led: 'LED-5mm-red-leg.svg',
  resistor: 'resistor_5bands.svg',
  capacitor: 'electrolytic_capacitor_small_leg.svg',
  button: 'basic_pbutton.svg',
  potentiometer: 'potentiometer_trimmer_6mm_5_breadboard.svg',
  buzzer: 'Buzzer-v15_breadboard.svg',
  piezo: 'piezo_sensor.svg',
  ldr: 'ldr.svg',
  tmp36: 'tmp36.svg',
  servo: 'Dagu_DGServo_9g_Top_view_breadboard.svg',
  seven: '7segment_13.svg',
  rgb: 'led-rgb-4pin-anode-leg.svg',
  lcd: 'lcd-GDM1602K.svg',
  ultrasonic: 'hc-sr04_bf8299a_002.svg',
  battery: 'Battery_block_9V82_polarity.svg',
};

function stripSvg(text) {
  let t = text;
  t = t.replace(/<\?xml[\s\S]*?\?>/g, '');
  t = t.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '');
  t = t.replace(/<metadata[\s\S]*?<\/metadata>/gi, '');
  t = t.replace(/<sodipodi:namedview[\s\S]*?\/?>/gi, '');
  t = t.replace(/<title[\s\S]*?<\/title>/gi, '');
  t = t.replace(/<desc[\s\S]*?<\/desc>/gi, '');
  t = t.replace(/<script[\s\S]*?<\/script>/gi, '');
  t = t.replace(/\s(?:inkscape|sodipodi|gorn):[\w.-]+="[^"]*"/g, '');
  // inner markup of the root <svg>
  const open = t.match(/<svg\b[^>]*>/i);
  if (!open) throw new Error('no svg root');
  const start = open.index + open[0].length;
  const end = t.lastIndexOf('</svg>');
  let inner = t.slice(start, end);
  // collapse whitespace between tags, trim line noise
  inner = inner
    .replace(/>\s+</g, '><')
    .replace(/\r?\n\s*/g, ' ')
    .trim();
  return inner;
}

function prefixIds(text, prefix) {
  const ids = new Set();
  for (const m of text.matchAll(/\bid="([^"]+)"/g)) ids.add(m[1]);
  // longest first so prefixes do not collide
  const sorted = Array.from(ids).sort((a, b) => b.length - a.length);
  for (const id of sorted) {
    const safe = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp('\\bid="' + safe + '"', 'g'), 'id="' + prefix + id + '"');
    text = text.replace(new RegExp('url\\(#' + safe + '\\)', 'g'), 'url(#' + prefix + id + ')');
    text = text.replace(new RegExp('(xlink:href|href)="#' + safe + '"', 'g'), '$1="#' + prefix + id + '"');
    text = text.replace(new RegExp('\\bclip-path="#' + safe + '"', 'g'), 'clip-path="#' + prefix + id + '"');
  }
  return text;
}

/* -------------------------------------------------------------------------
   Post-processing: turn raw Fritzing artwork into interactive, breadboard-ready
   markup. Everything here is purely structural (elements, ids, colours) so the
   generated SVG stays self-contained and can be recoloured at runtime.
   ------------------------------------------------------------------------- */
const POST = {
  breadboard(t) {
    /* Fritzing ships a grey board; Tinkercad's breadboard is near-white. */
    t = t.replace(/(<rect id="rect425"[^>]*?)fill="#D9D9D9"/, '$1fill="#F0EFEA"');
    t = t.replace(/(<path id="path438"[^>]*?)fill="#CCC9C9"/, '$1fill="#E4E2DC"');
    return t;
  },

  seven(t) {
    /* faction-a-on/off pairs -> data-seg, all segments initially off. */
    t = t.replace(/\s+faction-([a-z]+)-on="[^"]*"\s+faction-[a-z]+-off="[^"]*"/g, ' data-seg="$1"');
    t = t.replace(/#EF1818/g, '#D1C7C7');
    return t;
  },

  resistor(t) {
    /* Tan body (Tinkercad look) and five colour-band slots. */
    t = t.replace(
      /(<path id="body"[^>]*?)fill="#7BC6B8"/,
      '$1fill="#DCC8A2" stroke="#a98a5f" stroke-width=".12"'
    );
    const bands = {
      band_1_st: '__B1__',
      band_2_nd: '__B2__',
      band_3: '__B3__',
      band_rd_multiplier: '__B4__',
      gold_band: '__B5__',
    };
    for (const id of Object.keys(bands)) {
      t = t.replace(new RegExp('(id="' + id + '"[^>]*?)fill="#[0-9A-Fa-f]+"'), '$1fill="' + bands[id] + '"');
    }
    return t;
  },

  led(t) {
    t = t.replace(/y2="74\.754"/g, 'y2="57"');
    t = t.replace(/\bid="((?:color_path|color_ellipse)\d+)"/g, 'data-role="led-body" id="$1"');
    return t;
  },

  rgb(t) {
    t = t.replace(/y2="53\.55"/g, 'y2="45"');
    t = t.replace(/\bid="((?:color_path|color_ellipse)\d+)"/g, 'data-role="rgb-body" id="$1"');
    return t;
  },

  capacitor(t) {
    return t.replace(/y2="62\.266"/g, 'y2="58"');
  },

  button(t) {
    return t.replace(/<circle\s+fpush="push"[^>]*\/>/, (m) => {
      const attr = (n) => {
        const r = new RegExp('\\b' + n + '="([^"]*)"').exec(m);
        return r ? r[1] : '';
      };
      return (
        '<g data-role="cap"><circle fill="' +
        attr('fill') +
        '" cx="' +
        attr('cx') +
        '" cy="' +
        attr('cy') +
        '" r="' +
        attr('r') +
        '"/></g>'
      );
    });
  },

  potentiometer(t) {
    /* Wrap the knob disc so it can rotate with the wiper value. */
    return t.replace(
      /(<path\s+id="path27"[\s\S]*?\/>)/,
      '<g data-role="knob" transform="rotate(0 123.56896 163.419)">$1</g>'
    );
  },
};

function toInches(v) {
  if (v == null) return null;
  const m = /^\s*([\d.]+)\s*(in|mm|px|pt|cm)?\s*$/i.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const u = (m[2] || 'px').toLowerCase();
  if (u === 'in') return n;
  if (u === 'mm') return n / 25.4;
  if (u === 'cm') return n / 2.54;
  if (u === 'pt') return n / 72;
  return n / 72; // Fritzing px convention
}

const raw = {};
const meta = {};
for (const [key, file] of Object.entries(PARTS)) {
  const full = path.join(srcDir, file);
  if (!fs.existsSync(full)) {
    console.warn('missing', file);
    continue;
  }
  const text = fs.readFileSync(full, 'utf8');
  const rootM = text.match(/<svg\b[^>]*>/i);
  const attrs = {};
  for (const a of rootM[0].matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
  const vb = (attrs.viewBox || '0 0 100 100').split(/[\s,]+/).map(Number);
  meta[key] = {
    file,
    vb,
    wIn: toInches(attrs.width),
    hIn: toInches(attrs.height),
  };
  let inner = stripSvg(text);
  if (POST[key]) inner = POST[key](inner);
  raw[key] = prefixIds(inner, 'fz-' + key + '-');
  console.log(key.padEnd(12), file.padEnd(48), inner.length);
}

const lines = [];
lines.push('/* CircuitLab — Fritzing breadboard-view artwork (inlined).');
lines.push('   Source: github.com/fritzing/fritzing-parts — CC BY-SA 3.0. See assets/ATTRIBUTION.md. */');
lines.push('(function (global) {');
lines.push("  'use strict';");
lines.push('  const AC = (global.AC = global.AC || {});');
lines.push('  const raw = (AC.fritzing = AC.fritzing || {}).raw = {};');
lines.push('  const meta = (AC.fritzing.meta = {});');
for (const [key, value] of Object.entries(raw)) {
  lines.push(
    '  raw[' +
      JSON.stringify(key) +
      '] = `' +
      value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') +
      '`;'
  );
}
for (const [key, value] of Object.entries(meta)) {
  lines.push('  meta[' + JSON.stringify(key) + '] = ' + JSON.stringify(value) + ';');
}
lines.push("})(typeof window !== 'undefined' ? window : globalThis);");
fs.writeFileSync(outFile, lines.join('\n'));
console.log('\nwrote', outFile, (fs.statSync(outFile).size / 1024).toFixed(1) + 'KB');
