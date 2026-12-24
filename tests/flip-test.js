/* Flip/orientation regression tests.
   Run with: node tests/flip-test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
ctx.performance = { now: () => Date.now() };
vm.createContext(ctx);
['core', 'parts-art', 'catalog', 'canvas'].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, {
    filename: f + '.js',
  });
});
const AC = ctx.AC;

let pass = 0,
  fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
  }
}
function near(name, got, want) {
  ok(name, Math.abs(got - want) < 1e-6, { got, want });
}

/* --------------------------------------------------------------- pinWorld */
const def = AC.catalog['battery-9v'];
const base = { type: 'battery-9v', x: 100, y: 200, rot: 0 };
const plus = AC.pinDef(base, '+');
const minus = AC.pinDef(base, '-');
ok('catalog battery has asymmetric pins', plus.x !== minus.x, { plus, minus });

const normal = AC.pinWorld(base, '+');
near('normal + pin x', normal.x, base.x + plus.x);
near('normal + pin y', normal.y, base.y + plus.y);

const flippedX = AC.pinWorld({ ...base, flipX: true }, '+');
near('flipX mirrors + pin x around the part width', flippedX.x, base.x + def.w - plus.x);
near('flipX leaves + pin y alone', flippedX.y, base.y + plus.y);

const flippedY = AC.pinWorld({ ...base, flipY: true }, '+');
near('flipY mirrors + pin y around the part height', flippedY.y, base.y + def.h - plus.y);

const rotatedFlipped = AC.pinWorld({ ...base, rot: 90, flipX: true }, '+');
const expectedRot = AC.rotate(def.w - plus.x, plus.y, def.w / 2, def.h / 2, 90);
near('flipX + 90° rotate keeps pin x in sync', rotatedFlipped.x, base.x + expectedRot.x);
near('flipX + 90° rotate keeps pin y in sync', rotatedFlipped.y, base.y + expectedRot.y);

/* ------------------------------------------------------------ transform */
const Canvas = AC.Canvas;
function transform(part) {
  return Canvas.prototype.partTransform.call({}, part);
}
ok('unflipped transform has no scale', !transform(base).includes('scale('), transform(base));
ok(
  'flipX transform scales -1 on x',
  transform({ ...base, flipX: true }).includes('scale(-1 1)'),
  transform({ ...base, flipX: true })
);
ok(
  'flipY transform scales -1 on y',
  transform({ ...base, flipY: true }).includes('scale(1 -1)'),
  transform({ ...base, flipY: true })
);
ok(
  'rotated part still has a rotate transform',
  transform({ ...base, rot: 90 }).includes('rotate(90'),
  transform({ ...base, rot: 90 })
);

/* -------------------------------------------------------- text unmirroring */
const textNodes = [];
for (const [x, y] of [
  [10, 20],
  [30, 40],
]) {
  const attrs = { x: String(x), y: String(y) };
  textNodes.push({
    getAttribute: (k) => attrs[k],
    setAttribute: (k, v) => {
      attrs[k] = v;
    },
    attrs,
  });
}
const fakeArt = { querySelectorAll: () => textNodes };
Canvas.prototype.unmirrorTextForFlip.call({ schematicMode: false }, fakeArt, { ...base, flipX: true }, def);
ok(
  'flipped text gets a counter-mirror',
  textNodes.every((t) => (t.attrs.transform || '').includes('scale(-1 1)')),
  textNodes.map((t) => t.attrs.transform)
);
const schNodes = [
  {
    getAttribute: (k) => (k === 'x' ? '78' : k === 'y' ? '72' : null),
    setAttribute: (k, v) => {
      schNodes[0].attrs[k] = v;
    },
    attrs: {},
  },
];
Canvas.prototype.unmirrorTextForFlip.call(
  { schematicMode: true },
  { querySelectorAll: () => schNodes },
  { ...base, flipX: true },
  def
);
ok(
  'helper unmirrors schematic-style text when used',
  (schNodes[0].attrs.transform || '').includes('scale(-1 1)'),
  schNodes[0].attrs
);

/* --------------------------------------------------------- canvas actions */
function stubCanvas(part) {
  return {
    selection: { kind: 'part', id: part.id },
    project: { parts: [part] },
    opts: {
      onChange: (kind) => {
        stub.lastChange = kind;
      },
    },
    rendered: 0,
    renderParts() {
      this.rendered++;
    },
    renderOverlay() {
      this.rendered++;
    },
    renderWires() {
      this.rendered++;
    },
  };
}
const stub = { lastChange: null };
const p1 = { id: 'p1', type: 'battery-9v', x: 0, y: 0, rot: 0 };
const c1 = stubCanvas(p1);
stub.lastChange = null;
ok('flipSelection toggles flipX', Canvas.prototype.flipSelection.call(c1, 'x') && p1.flipX === true, p1);
ok('flipSelection reports a flip change', stub.lastChange === 'flip', stub.lastChange);
ok('flipSelection re-renders the part', c1.rendered === 3, c1.rendered);
Canvas.prototype.flipSelection.call(c1, 'y');
ok('flipSelection toggles flipY too', p1.flipY === true, p1);
ok(
  'resetOrientation clears rot and flips',
  Canvas.prototype.resetOrientation.call(c1) && p1.rot === 0 && !p1.flipX && !p1.flipY,
  p1
);
ok('resetOrientation is a no-op when already reset', Canvas.prototype.resetOrientation.call(c1) === false);

/* ----------------------------------------------------- live art refresh */
const refreshed = [
  {
    getAttribute: (k) => (k === 'x' ? '12' : k === 'y' ? '20' : null),
    setAttribute: (k, v) => {
      refreshed[0].attrs[k] = v;
    },
    attrs: {},
  },
];
const artStub = { innerHTML: '', querySelectorAll: () => refreshed };
const refreshCanvas = {
  schematicMode: false,
  partEls: new Map([['p2', { querySelector: () => artStub }]]),
  unmirrorTextForFlip: Canvas.prototype.unmirrorTextForFlip,
};
Canvas.prototype.refreshPart.call(refreshCanvas, { ...base, id: 'p2', flipY: true });
ok('refreshPart draws artwork', typeof artStub.innerHTML === 'string');
ok(
  'refreshPart re-unmirrors text after a live-value redraw',
  (refreshed[0].attrs.transform || '').includes('scale(1 -1)'),
  refreshed[0].attrs
);

/* ---------------------------------------------------------------- summary */
console.log('\n────────────────────────────');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
