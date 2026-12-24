/* Dev helper: geometry audit of the auto-laid-out schematic. Loads every
   example, measures real text/flag/symbol boxes against each other and
   against the routed wires, and reports collisions.
   Usage: node tools/schematic-audit.js [exampleId] */
/* eslint-disable no-undef */
const fs = require('fs');
const path = require('path');
global.window = global;
const load = (f) =>
  new Function('window', 'globalThis', fs.readFileSync(path.join(__dirname, '..', f), 'utf8'))(
    global,
    global
  );
[
  'js/core.js',
  'js/catalog.js',
  'js/netlist.js',
  'js/examples.js',
  'js/schematic.js',
  'js/schematic-layout.js',
].forEach(load);

/* Rough monospace advance for the schematic fonts, per font-size. */
const adv = (size) => size * 0.6;

function textBoxes(svgMarkup, ox, oy) {
  const out = [];
  const re = /<text\b([^>]*)>([^<]*)<\/text>/g;
  let m;
  while ((m = re.exec(svgMarkup))) {
    const attrs = m[1];
    const size = +(/font-size="([\d.]+)"/.exec(attrs) || [0, 9])[1];
    const x = +(/(?:^|\s)x="(-?[\d.]+)"/.exec(attrs) || [0, 0])[1];
    const y = +(/(?:^|\s)y="(-?[\d.]+)"/.exec(attrs) || [0, 0])[1];
    const anchor = (/text-anchor="(\w+)"/.exec(attrs) || [0, 'middle'])[1];
    const w = m[2].length * adv(size);
    const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    out.push({ text: m[2], x: ox + left, y: oy + y - size, w, h: size * 1.15 });
  }
  return out;
}

function overlap(a, b) {
  const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ix > 1 && iy > 1 ? ix * iy : 0;
}

function onWire(label, wires) {
  const cx = label.x + label.w / 2;
  const cy = label.y + label.h / 2;
  return wires.some((w) => {
    const pts = [];
    const re = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
    let m;
    while ((m = re.exec(w.d))) pts.push([+m[1], +m[2]]);
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1];
      const [x2, y2] = pts[i];
      if (x1 === x2 && Math.abs(cx - x1) < 3 && cy > Math.min(y1, y2) && cy < Math.max(y1, y2)) return true;
      if (y1 === y2 && Math.abs(cy - y1) < 3 && cx > Math.min(x1, x2) && cx < Math.max(x1, x2)) return true;
    }
    return false;
  });
}

function audit(id) {
  const project = AC.createExample(id).project;
  const model = AC.layoutSchematic(project);
  const nParts = model.parts.length;
  const boxes = [];
  model.parts.forEach((mp) => {
    const svg = mp.sym.draw(mp.part);
    boxes.push(...textBoxes(svg, mp.x, mp.y).map((b) => Object.assign(b, { owner: mp.id, kind: 'text' })));
  });
  /* flags from the renderer's own geometry */
  model.labels.forEach((l) => {
    const w = Math.max(26, String(l.text).length * 6 + 12);
    const up = l.dir < 0;
    const rectY = up ? l.y - 14 : l.y;
    boxes.push({
      text: l.text,
      x: l.x - w / 2,
      y: rectY,
      w,
      h: 12,
      owner: 'flag',
      kind: 'flag',
      net: l.netId,
    });
  });

  const problems = [];
  /* text vs symbol body of a different part */
  boxes.forEach((b) => {
    if (b.kind !== 'text') return;
    model.parts.forEach((mp) => {
      if (mp.id === b.owner) return;
      const o = overlap(b, { x: mp.x, y: mp.y, w: mp.w, h: mp.h });
      if (o) problems.push(`text "${b.text}" overlaps symbol ${mp.type} by ${o.toFixed(0)}px²`);
    });
    if (onWire(b, model.wires)) problems.push(`text "${b.text}" sits on a wire`);
  });
  /* flag vs flag */
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const o = overlap(boxes[i], boxes[j]);
      if (o) problems.push(`"${boxes[i].text}" overlaps "${boxes[j].text}" by ${o.toFixed(0)}px²`);
    }
  /* symbol boxes touching or overlapping */
  for (let i = 0; i < model.parts.length; i++)
    for (let j = i + 1; j < model.parts.length; j++) {
      const a = model.parts[i];
      const b = model.parts[j];
      const o = overlap({ x: a.x, y: a.y, w: a.w, h: a.h }, { x: b.x, y: b.y, w: b.w, h: b.h });
      if (o) problems.push(`symbol ${a.type} touches ${b.type}`);
    }

  /* wire centre lines passing through a symbol body */
  model.wires.forEach((w) => {
    const pts = [];
    const re = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
    let m;
    while ((m = re.exec(w.d))) pts.push([+m[1], +m[2]]);
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1];
      const [x2, y2] = pts[i];
      const seg = {
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        w: Math.abs(x2 - x1) || 1,
        h: Math.abs(y2 - y1) || 1,
      };
      model.parts.forEach((mp) => {
        const body = { x: mp.x + 1, y: mp.y + 1, w: mp.w - 2, h: mp.h - 2 };
        if (overlap(seg, body) > 2) problems.push(`wire ${w.kind} crosses through ${mp.type}`);
      });
    }
  });

  return { id, nParts, wires: model.wires.length, problems };
}

const only = process.argv[2];
const ids = (AC.examples || []).map((e) => e.id).filter((id) => !only || id === only);
let total = 0;
ids.forEach((id) => {
  const r = audit(id);
  total += r.problems.length;
  console.log(
    `${r.problems.length ? 'FAIL' : 'ok  '} ${id.padEnd(12)} parts=${String(r.nParts).padStart(2)} wires=${String(r.wires).padStart(3)}`
  );
  const seen = new Set();
  r.problems.forEach((p) => {
    if (seen.has(p)) return;
    seen.add(p);
    console.log('       ' + p);
  });
});

/* "text sits on a wire" is tolerated: value and reference labels carry a paper
   halo and signal buses must pass beneath them, so this class cannot reach
   zero without hiding labels. Everything else is a hard failure. */
const tolerated = (p) => / sits on a wire$/.test(p);
let hard = 0;
ids.forEach((id) => {
  audit(id).problems.forEach((p) => {
    if (!tolerated(p)) hard++;
  });
});

console.log(`\n${total} overlap problem(s) across ${ids.length} example(s)`);
console.log(`${hard} of them are blocking (text-on-wire is tolerated: labels carry a halo)`);
process.exit(hard ? 1 : 0);
