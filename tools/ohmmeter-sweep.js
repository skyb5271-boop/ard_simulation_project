/* Ohmmeter-in-a-live-circuit sweep.
 *
 * A bench ohmmeter is only meaningful on an UNPOWERED circuit. When one is left
 * in resistance mode and clipped into a circuit that a battery is driving, this
 * harness asks what the simulator does to that circuit:
 *
 *   - does the reading become a lie about the network that is being solved?
 *   - does some other part's current change because a dial moved?
 *   - does an LED get destroyed by a current that only the ohmmeter creates?
 *
 * Every case has a matched control with the same wiring and no ohmmeter, so the
 * difference is attributable to the ohmmeter alone.
 *
 *   node tools/ohmmeter-sweep.js
 */
'use strict';
const { loadCatalogue } = require('./sweep-common.js');
const AC = loadCatalogue();

let seq = 0;
const P = (type, props) => {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'h' + ++seq, type, x: seq * 400, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
};
const W = (a, ap, b, bp) => ({ id: 'hw' + ++seq, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });
const run = (parts, wires) => new AC.Sim({ parts, wires, code: '' }).states();

const findings = [];
const add = (kind, name, detail) => findings.push({ kind, name, detail });

/* ------------------------------------------------------------------ */
/* 1. A working loop, with an ohmmeter clipped across each element in  */
/*    turn. Only the ohmmeter changes; the wiring of the loop does not. */
/* ------------------------------------------------------------------ */
const RVALS = [0.5, 10, 47, 100, 220, 470, 1000, 10000];
const LEDS = 1;

for (const rv of RVALS) {
  for (const across of ['resistor', 'led', 'battery']) {
    /* control: the loop alone */
    seq = 0;
    const b0 = P('battery-9v', { voltage: 9 });
    const r0 = P('resistor', { value: rv });
    const l0 = P('led', { color: 'red' });
    const loop0 = [W(b0, '+', r0, '1'), W(r0, '2', l0, 'A'), W(l0, 'C', b0, '-')];
    const ctl = run([b0, r0, l0], loop0);

    /* with an ohmmeter across one element */
    seq = 0;
    const b1 = P('battery-9v', { voltage: 9 });
    const r1 = P('resistor', { value: rv });
    const l1 = P('led', { color: 'red' });
    const om = P('multimeter', { mode: 'resistance' });
    const loop1 = [W(b1, '+', r1, '1'), W(r1, '2', l1, 'A'), W(l1, 'C', b1, '-')];
    const tgt = across === 'resistor' ? r1 : across === 'led' ? l1 : b1;
    const tIn = tgt.type === 'led' ? 'A' : tgt.type === 'battery-9v' ? '+' : '1';
    const tOut = tgt.type === 'led' ? 'C' : tgt.type === 'battery-9v' ? '-' : '2';
    loop1.push(W(om, 'COM', tgt, tIn), W(om, 'PROBE', tgt, tOut));
    const test = run([b1, r1, l1, om], loop1);

    const ctlI = Math.abs(ctl[l0.id].current || 0);
    const testI = Math.abs(test[l1.id].current || 0);
    const ctlBurned = !!ctl[l0.id].burned;
    const testBurned = !!test[l1.id].burned;
    const m = test[om.id].meter || {};
    const tag = 'R=' + rv + ' ohm, ohmmeter across the ' + across;

    if (testBurned && !ctlBurned) {
      add(
        'OHM-DESTROYS-LED',
        tag,
        'the LED is healthy (I=' +
          (ctlI * 1000).toFixed(2) +
          ' mA) until the ohmmeter is clipped on; then it is ' +
          'destroyed with a claimed ' +
          (test[l1.id].warning || '').replace(/^.*?— /, '')
      );
    }
    if (!ctlBurned && !testBurned && Math.abs(testI - ctlI) / Math.max(ctlI, 1e-9) > 0.02) {
      add(
        'OHM-CHANGES-CIRCUIT',
        tag,
        'the LED current moves from ' +
          (ctlI * 1000).toFixed(3) +
          ' mA to ' +
          (testI * 1000).toFixed(3) +
          ' mA (' +
          (((testI - ctlI) / Math.max(ctlI, 1e-9)) * 100).toFixed(0) +
          ' %) because a dial moved'
      );
    }
    /* The ohmmeter's own reading must not be reported as if the circuit were
       unpowered when it is being driven. */
    if (ctlI > 1e-4 && m.display && m.display !== '---' && !m.overload && !m.warning) {
      add(
        'OHM-SILENT-IN-LIVE-CIRCUIT',
        tag,
        'reading ' + m.display + m.unit + ' with no powered-circuit warning'
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* 2. Two instruments in a fixed circuit; only the second's dial moves */
/* ------------------------------------------------------------------ */
for (const where of ['led', 'resistor', 'battery']) {
  for (const dial of ['voltage', 'current', 'resistance']) {
    seq = 0;
    const b = P('battery-9v', { voltage: 9 });
    const r = P('resistor', { value: 220 });
    const l = P('led', { color: 'red' });
    const m1 = P('multimeter', { mode: 'current' });
    const m2 = P('multimeter', { mode: dial });
    const wl = [W(b, '+', r, '1'), W(r, '2', l, 'A'), W(l, 'C', m1, 'COM'), W(m1, 'PROBE', b, '-')];
    const tgt = where === 'led' ? l : where === 'resistor' ? r : b;
    const tIn = tgt.type === 'led' ? 'A' : tgt.type === 'battery-9v' ? '+' : '1';
    const tOut = tgt.type === 'led' ? 'C' : tgt.type === 'battery-9v' ? '-' : '2';
    wl.push(W(m2, 'COM', tgt, tIn), W(m2, 'PROBE', tgt, tOut));
    const st = run([b, r, l, m1, m2], wl);
    const series = st[m1.id].meter || {};
    const other = st[m2.id].meter || {};
    add(
      'DIAL-LOG',
      'ammeter in series + 2nd meter across the ' + where + ', 2nd dial = ' + dial,
      'series ammeter=' +
        (series.display + ' ' + (series.unit || '')).trim() +
        '  other=' +
        (other.display + ' ' + (other.unit || '')).trim() +
        '  LED I=' +
        ((st[l.id].current || 0) * 1000).toFixed(2) +
        ' mA' +
        (st[l.id].burned ? ' BURNED' : '')
    );
  }
}

/* ------------------------------------------------------------------ */
/* 3. Every meter mode in series and in parallel, in an open loop and */
/*    a closed loop, for 1..15 of each element.                        */
/* ------------------------------------------------------------------ */
const MODES = ['voltage', 'current', 'resistance'];
const COUNT = [1, 2, 3, 5, 8, 12, 15];

function ladder(nB, nR, nL, rv, mode, placement, openCuts) {
  seq = 0;
  const bats = [];
  for (let i = 0; i < nB; i++) bats.push(P('battery-9v', { voltage: 9 }));
  const rs = [];
  for (let i = 0; i < nR; i++) rs.push(P('resistor', { value: rv }));
  const ls = [];
  for (let i = 0; i < nL; i++) ls.push(P('led', { color: 'red' }));
  const mm = P('multimeter', { mode });
  const wl = [];
  for (let i = 0; i < bats.length - 1; i++) wl.push(W(bats[i], '-', bats[i + 1], '+'));
  let pv = bats[0],
    pp = '+';
  for (const p of [...rs, ...ls]) {
    const ip = p.type === 'led' ? 'A' : '1';
    const op = p.type === 'led' ? 'C' : '2';
    wl.push(W(pv, pp, p, ip));
    pv = p;
    pp = op;
  }
  if (placement === 'series') {
    wl.push(W(pv, pp, mm, 'COM'));
    wl.push(W(mm, 'PROBE', bats[bats.length - 1], '-'));
  } else {
    wl.push(W(pv, pp, bats[bats.length - 1], '-'));
    const tgt = ls.length ? ls[ls.length - 1] : rs.length ? rs[rs.length - 1] : bats[0];
    const tIn = tgt.type === 'led' ? 'A' : tgt.type === 'battery-9v' ? '+' : '1';
    const tOut = tgt.type === 'led' ? 'C' : tgt.type === 'battery-9v' ? '-' : '2';
    wl.push(W(mm, 'COM', tgt, tIn), W(mm, 'PROBE', tgt, tOut));
  }
  const parts = [...bats, ...rs, ...ls, mm];
  const tag = 'nB=' + nB + ' nR=' + nR + ' nL=' + nL + ' R=' + rv + ' meter=' + mode + '/' + placement;
  if (openCuts == null) {
    const st = run(parts, wl);
    const m = st[mm.id].meter || {};
    const live = Math.max(0, ...ls.map((l) => Math.abs(st[l.id].current || 0)));
    if (live > 1e-4 && m.mode === 'resistance' && !m.warning) {
      add(
        'OHM-SILENT-IN-LIVE-CIRCUIT',
        tag,
        m.display + m.unit + ' with ' + (live * 1000).toFixed(2) + ' mA flowing'
      );
    }
    if (m.mode === 'voltage' && m.seriesMiswire && m.value != null) {
      add(
        'VOLTMETER-SERIES-HIDDEN-VALUE',
        tag,
        'display is "---" but value=' + m.value.toFixed(3) + ' V is still reported'
      );
    }
    return;
  }
  /* open variant: cut the last wire(s) */
  const kept = wl.filter((_, i) => !openCuts.includes(i % wl.length));
  const st = run(parts, kept);
  parts.forEach((p) => {
    if (p.type !== 'led') return;
    const s = st[p.id] || {};
    const anyLive = Math.max(0, ...ls.map((l) => Math.abs(st[l.id].current || 0)));
    if (s.burned && anyLive < 1e-4) {
      add(
        'BURN-IN-DEAD-CIRCUIT',
        tag + ' cut=' + openCuts.join(','),
        'LED ' + p.id + ' burned with no current in the circuit (' + (anyLive * 1e6).toFixed(2) + ' uA)'
      );
    }
  });
}

for (const nB of COUNT) {
  for (const nR of [0, 1, 3, 15]) {
    for (const nL of [0, 1, 3, 15]) {
      for (const mode of MODES) {
        if (nR + nL === 0) continue;
        ladder(nB, nR, nL, 220, mode, 'series');
        ladder(nB, nR, nL, 220, mode, 'parallel');
      }
    }
  }
}

/* open versions */
for (const nB of [1, 2, 15]) {
  for (const nR of [1, 15]) {
    for (const nL of [1, 15]) {
      for (const mode of MODES) {
        for (const cut of [[0], [1], [2], [3], [0, 1]]) ladder(nB, nR, nL, 220, mode, 'series', cut);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
const byKind = {};
findings.forEach((f) => (byKind[f.kind] = (byKind[f.kind] || 0) + 1));

/* Importable without running the report, so a test can assert on the findings. */
if (require.main !== module) {
  module.exports = { findings, byKind };
  return;
}

console.log('\n' + '='.repeat(74));
console.log('ohmmeter-sweep: ' + findings.length + ' findings');
Object.keys(byKind)
  .sort()
  .forEach((k) => console.log('  ' + k.padEnd(30) + byKind[k]));
console.log('='.repeat(74));
if (process.argv.includes('--all'))
  findings.forEach((f) => console.log('\n[' + f.kind + '] ' + f.name + '\n   ' + f.detail));
else {
  const shown = new Set();
  findings.forEach((f) => {
    if (f.kind === 'DIAL-LOG') {
      if (shown.has(f.kind)) return;
      shown.add(f.kind);
    }
    if (shown.size > 40) return;
    console.log('\n[' + f.kind + '] ' + f.name + '\n   ' + f.detail);
  });
}
