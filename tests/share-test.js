/* Share-link codec tests: compact/expand round-trips, base64url payloads and
   malformed input. Run with: node tests/share-test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
ctx.performance = { now: () => Date.now() };
/* Minimal base64/btoa/atob so the codec can be exercised in Node. */
ctx.btoa = (bin) => Buffer.from(bin, 'binary').toString('base64');
ctx.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
ctx.TextEncoder = TextEncoder;
ctx.TextDecoder = TextDecoder;
ctx.Blob = Blob;
ctx.Response = Response;
ctx.CompressionStream = CompressionStream;
ctx.DecompressionStream = DecompressionStream;
vm.createContext(ctx);
['core', 'lexer', 'parser', 'runtime', 'catalog', 'netlist', 'sim', 'runner', 'examples', 'share'].forEach(
  (f) => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, {
      filename: f + '.js',
    });
  }
);
const AC = ctx.AC;

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    console.log('  \u2717 ' + name + (extra !== undefined ? '  \u2192 ' + JSON.stringify(extra) : ''));
  }
}

(async () => {
  console.log('\nS. share links');

  const Share = AC.Share;
  ok('share module exported', !!Share && typeof Share.encode === 'function');

  /* --- round trip on every built-in example ---------------------------- */
  for (const ex of AC.examples) {
    const project = ex.build();
    const { hash, url } = await Share.encode(project);
    const back = await Share.decode(hash);
    const partsOk = back && back.parts.length === project.parts.length;
    const wiresOk = back && back.wires.length === project.wires.length;
    const codeOk = back && back.code === project.code;
    const typesOk = back && back.parts.every((p) => !!AC.catalog[p.type]);
    ok(
      'round trip: ' + ex.id + ' (' + project.parts.length + ' parts, ' + project.wires.length + ' wires)',
      partsOk && wiresOk && codeOk && typesOk,
      { partsOk, wiresOk, codeOk, typesOk }
    );
    ok('  link length for ' + ex.id + ' is under 8 kB', url.length <= Share.MAX_URL, { len: url.length });
  }

  /* --- fidelity of details --------------------------------------------- */
  {
    const project = AC.createExample('blink').project;
    const { hash } = await Share.encode(project);
    const back = await Share.decode(hash);
    ok(
      'part positions survive the round trip',
      back.parts[0].x === project.parts[0].x && back.parts[0].y === project.parts[0].y
    );
    ok(
      'part props survive (resistor value)',
      back.parts.some((p) => p.type === 'resistor' && p.props.value === 220)
    );
    const w0 = project.wires[0];
    const bw = back.wires.find((w) => w.a.part === w0.a.part && w.a.pin === w0.a.pin);
    ok('wire endpoints survive', !!bw && bw.b.part === w0.b.part && bw.b.pin === w0.b.pin);
  }

  {
    /* Colours and waypoints on wires are optional extras. */
    const project = AC.createExample('blink').project;
    project.wires[0].color = '#ff8800';
    const { hash } = await Share.encode(project);
    const back = await Share.decode(hash);
    ok('wire colour survives', back.wires[0].color === '#ff8800', back.wires[0].color);
  }

  {
    const project = AC.createExample('blink').project;
    project.name = 'My <b>circuit</b> & friends';
    project.description = 'Ünïcodé — 日本語 description';
    project.tags = ['school', 'demo'];
    const { hash } = await Share.encode(project);
    const back = await Share.decode(hash);
    ok('name survives', back.name === project.name, back.name);
    ok('unicode description survives', back.description === project.description, back.description);
    ok('tags survive', back.tags.length === 2 && back.tags[0] === 'school');
  }

  /* --- compaction ------------------------------------------------------ */
  {
    const project = AC.createExample('blink').project;
    const res = project.parts.find((p) => p.type === 'resistor');
    res.props.value = 1000;
    const packed = Share.compact(project);
    ok(
      'compact drops defaulted props',
      !Object.prototype.hasOwnProperty.call(packed.p.find((p) => p.t === 'led').p || {}, 'color')
    );
    ok('compact keeps overridden props', packed.p.find((p) => p.t === 'resistor').p.value === 1000);
    const back = Share.expand(packed);
    ok('expand restores overrides', back.parts.find((p) => p.type === 'resistor').props.value === 1000);
    ok(
      'expand restores defaults for omitted props',
      typeof back.parts.find((p) => p.type === 'led').props.color === 'string'
    );
  }

  /* --- hostile input --------------------------------------------------- */
  ok('decode(null) is null', (await Share.decode(null)) === null);
  ok('decode of a random hash is null', (await Share.decode('#/p/zzzz!!')) === null);
  ok('decode of unrelated hash is null', (await Share.decode('#stuff')) === null);
  ok('decode of empty payload is null', (await Share.decode('#/p/')) === null);
  {
    /* Valid base64 that is not a circuit. */
    const junk = ctx.btoa(JSON.stringify({ hello: 'world' }));
    ok('decode of non-circuit JSON is null', (await Share.decode('#/p/' + junk)) === null);
  }
  {
    /* Truncated payload must not throw. */
    const { hash } = await Share.encode(AC.createExample('blink').project);
    const cut = hash.slice(0, hash.length - 12);
    const back = await Share.decode(cut);
    ok(
      'truncated payload returns null instead of throwing',
      back === null,
      back && back.parts && back.parts.length
    );
  }
  {
    /* A payload referencing an unknown part type drops that part, not everything. */
    const packed = {
      n: 'x',
      p: [
        { i: 'a', t: 'led' },
        { i: 'b', t: 'not-a-part' },
      ],
      w: [],
    };
    const back = Share.expand(packed);
    ok('expand skips unknown part types', back.parts.length === 1 && back.parts[0].type === 'led');
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
