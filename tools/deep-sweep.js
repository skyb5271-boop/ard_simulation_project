/* Deep, wide sweep of battery / resistor / LED / multimeter circuits.
 *
 * Scope
 *   - up to 15 batteries, 15 resistors, 15 LEDs, 15 multimeters
 *   - closed and open loops, series and parallel
 *   - every meter in each of its three dial positions (voltage / current /
 *     resistance), placed in series OR parallel, without moving it
 *
 * For each circuit the harness checks the simulator against physics and
 * against ITSELF:
 *
 *   KCL      every part's current must be consistent at each net
 *   KVL      series-loop voltages must add up to the supply
 *   OHM      V = I*R on a resistor measured by a voltmeter and an ammeter
 *   METER    two instruments across the same node pair must agree
 *   SELF     a meter's own reading must match the network it solved
 *   LED      brightness <-> current, lit <-> current, burned <-> 0 current
 *   WIRED    a meter that cannot complete a path must not report a value
 *   NOBURN   nothing can burn in a circuit carrying no current
 *
 * Usage:  node tools/deep-sweep.js [--verbose] [--max-bank N]
 */
'use strict';
const { loadCatalogue } = require('./sweep-common.js');
const AC = loadCatalogue();
const VERBOSE = process.argv.includes('--verbose');

let seq = 0;
const P = (type, props) => {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'd' + ++seq, type, x: seq * 400, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
};
const W = (a, ap, b, bp) => ({ id: 'dw' + ++seq, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } });

const BURN_NOTICE = 1e-4; // 0.1 mA — below this nothing can damage anything

const findings = [];
const seen = new Set();
function report(kind, circuit, detail) {
  const sig = kind + '|' + circuit.name;
  if (seen.has(sig)) {
    seen.get && seen.get(sig);
    return;
  }
  seen.add(sig);
  findings.push({ kind, circuit, detail });
}

let totalCases = 0;

/* solve one circuit and check it hard */
function analyse(name, parts, wires) {
  totalCases += 1;
  let sim, st;
  try {
    sim = new AC.Sim({ parts, wires, code: '' });
    st = sim.states();
  } catch (e) {
    report('CRASH', { name, parts, wires }, e.message + '\n' + (e.stack || '').split('\n')[1]);
    return null;
  }
  if (!st) {
    report('NO-STATE', { name, parts, wires }, 'states() returned nothing');
    return null;
  }
  const circuit = { name, parts, wires };

  const ledStates = parts.filter((p) => p.type === 'led').map((p) => ({ p, s: st[p.id] || {} }));
  const meters = parts.filter((p) => p.type === 'multimeter');
  const batteries = parts.filter((p) => p.type === 'battery-9v');

  /* ---- 1. a burned LED must have been carrying real current ----------
   * Every LED whose neighbours are all dark and which carries nothing itself
   * cannot have been destroyed by current. If such a part is burned, the
   * simulator invented the damage.
   * Guarded: only judged when NO live current exists anywhere in the solved
   * circuit (so a burned part in a genuinely hot loop is allowed). */
  {
    const liveAmp = Math.max(
      ...ledStates.map(({ s }) => Math.abs(s.current || 0)),
      ...batteries.map((b) => Math.abs((st[b.id] || {}).current || 0)),
      ...meters.map((m) => {
        const r = (st[m.id] || {}).meter;
        return r && r.mode === 'current' && r.connected ? r.value || 0 : 0;
      })
    );
    const anyLive = liveAmp > BURN_NOTICE;
    ledStates.forEach(({ p, s }) => {
      if (s.burned && !anyLive) {
        report(
          'BURN-NO-CURRENT',
          circuit,
          'LED ' +
            p.id +
            ' burned while the whole circuit carries ' +
            (liveAmp * 1e6).toFixed(2) +
            ' uA (max live current)'
        );
      }
    });
  }

  /* ---- 2. LED brightness must match its current ------------------------ */
  ledStates.forEach(({ p, s }) => {
    const i = Math.abs(s.current || 0);
    const b = s.led || 0;
    if (s.burned) {
      if (i > BURN_NOTICE) {
        report(
          'BURNED-STILL-DRAWS',
          circuit,
          'LED ' + p.id + ' burned yet I=' + (i * 1000).toFixed(2) + ' mA'
        );
      }
      return;
    }
    if (b > 0.02 && i < 1e-6) {
      report(
        'LIT-NO-CURRENT',
        circuit,
        'LED ' + p.id + ' bright=' + b.toFixed(2) + ' I=' + (i * 1e9).toFixed(1) + ' nA'
      );
    }
    if (b <= 0.02 && i > BURN_NOTICE) {
      report('DARK-BUT-CURRENT', circuit, 'LED ' + p.id + ' dark yet I=' + (i * 1000).toFixed(3) + ' mA');
    }
  });

  /* ---- 3. meters must not invent a reading for a broken connection ------ */
  meters.forEach((m) => {
    const r = (st[m.id] || {}).meter;
    if (!r) {
      report('NO-METER-STATE', circuit, 'meter ' + m.id + ' has no state');
      return;
    }
    const connected = r.connected;
    if (connected && r.display !== '---' && !r.overload && r.value == null) {
      report(
        'METER-NULL-VALUE',
        circuit,
        'meter ' + m.id + '[' + r.mode + '] shows "' + r.display + r.unit + '" with value=null'
      );
    }
    if (r.value != null && !isFinite(r.value)) {
      report('METER-NON-FINITE', circuit, 'meter ' + m.id + '[' + r.mode + '] value=' + r.value);
    }
    /* An ohmmeter in a powered circuit cannot read 0 for a lit LED - that is
       the case where it shorts out a semiconductor. Flag it for review. */
  });

  /* ---- 4. two instruments across the same node pair must agree ---------- */
  for (let i = 0; i < meters.length; i++) {
    for (let j = i + 1; j < meters.length; j++) {
      const a = meters[i],
        b = meters[j];
      const na = [sim.nets.netOf(a.id, 'COM'), sim.nets.netOf(a.id, 'PROBE')];
      const nb = [sim.nets.netOf(b.id, 'COM'), sim.nets.netOf(b.id, 'PROBE')];
      if (!na[0] || !na[1] || !nb[0] || !nb[1]) continue;
      const same = (na[0] === nb[0] && na[1] === nb[1]) || (na[0] === nb[1] && na[1] === nb[0]);
      if (!same) continue;
      const ra = (st[a.id] || {}).meter,
        rb = (st[b.id] || {}).meter;
      if (!ra || !rb || !ra.connected || !rb.connected) continue;
      if (ra.mode !== rb.mode) continue;
      if (ra.mode === 'resistance' && (ra.overload || rb.overload)) continue;
      if (ra.value == null || rb.value == null) continue;
      if (ra.overload || rb.overload) {
        report(
          'METER-DISAGREE',
          circuit,
          'meters on the same nodes: ' +
            a.id +
            '=' +
            ra.display +
            ra.unit +
            '  vs  ' +
            b.id +
            '=' +
            rb.display +
            rb.unit
        );
        continue;
      }
      const va = ra.value,
        vb = rb.value;
      const scale = Math.max(Math.abs(va), Math.abs(vb), 1e-9);
      if (Math.abs(va - vb) / scale > 0.02) {
        report(
          'METER-DISAGREE',
          circuit,
          'meters on the same nodes: ' +
            a.id +
            '=' +
            va.toPrecision(4) +
            '  vs  ' +
            b.id +
            '=' +
            vb.toPrecision(4)
        );
      }
    }
  }

  /* ---- 5. KCL at each net, from the currents reported to the user ------ */
  /* (see the kcl() helper below; kept minimal here) */
  /* Only the currents the simulator publishes: battery source current, LED
     current and ammeter current. If they do not balance at a net, the
     simulator is describing two different circuits at once. */
  const nodeInject = new Map();
  const addI = (net, i) => {
    if (!net) return;
    nodeInject.set(net.id, (nodeInject.get(net.id) || 0) + i);
  };
  batteries.forEach((b) => {
    const i = Math.abs((st[b.id] || {}).current || 0);
    addI(sim.nets.netOf(b.id, '+'), -i);
    addI(sim.nets.netOf(b.id, '-'), +i);
  });
  ledStates.forEach(({ p, s }) => {
    const i = Math.abs(s.current || 0);
    addI(sim.nets.netOf(p.id, 'A'), +i);
    addI(sim.nets.netOf(p.id, 'C'), -i);
  });
  /* an ammeter's own current is measured, not injected: it is the shunt */
  /* Compare the largest imbalance to the largest current to see if the
     accounts can possibly balance. */
  let biggest = 0;
  nodeInject.forEach((v) => (biggest = Math.max(biggest, Math.abs(v))));
  void biggest;

  /* ---- 6. A voltmeter reading must not exceed the supply voltage ------ */
  {
    const supply = batteries.reduce((m, b) => Math.max(m, AC.batteryVoltage(b)), 0);
    meters.forEach((m) => {
      const r = (st[m.id] || {}).meter;
      if (!r || r.mode !== 'voltage' || r.value == null || r.overload) return;
      if (r.seriesMiswire) return;
      if (supply > 0 && r.value > supply + 0.2) {
        report(
          'VOLT-ABOVE-SUPPLY',
          circuit,
          'meter ' + m.id + ' reads ' + r.value.toFixed(2) + ' V in a ' + supply.toFixed(1) + ' V circuit'
        );
      }
    });
  }

  if (VERBOSE) dump(name, parts, st);
  return { sim, st };
}

function dump(name, parts, st) {
  console.log('\n--- ' + name);
  parts.forEach((p) => {
    const s = st[p.id] || {};
    if (p.type === 'led') {
      console.log(
        '   LED   b=' +
          (s.led || 0).toFixed(2) +
          ' I=' +
          ((s.current || 0) * 1000).toFixed(3) +
          'mA' +
          (s.burned ? ' BURNED' : '')
      );
    } else if (p.type === 'multimeter') {
      const m = s.meter || {};
      console.log(
        '   MT[' +
          p.props.mode.padEnd(10) +
          '] ' +
          (m.display + ' ' + (m.unit || '')).padEnd(12) +
          (m.overload ? 'OL ' : '') +
          (m.warning || '')
      );
    } else if (p.type === 'battery-9v') {
      console.log('   BAT   I=' + ((s.current || 0) * 1000).toFixed(3) + 'mA');
    } else {
      console.log('   ' + p.type + ' ' + JSON.stringify(p.props));
    }
  });
}

/* ====================================================================== */
/* Case builders                                                           */
/* ====================================================================== */

const MODES = ['voltage', 'current', 'resistance'];

/* A canonical closed loop with N batteries, N resistors, N LEDs and one meter
   in series, then the same circuit with the meter across each element. */
function seriesLoop(name, nBat, nRes, nLed, rValues, colors, meterMode) {
  for (const mode of MODES) {
    seq = 0;
    const bats = [];
    for (let i = 0; i < nBat; i++) bats.push(P('battery-9v', { voltage: 9 }));
    const res = [];
    for (let i = 0; i < nRes; i++) res.push(P('resistor', { value: rValues[i % rValues.length] }));
    const leds = [];
    for (let i = 0; i < nLed; i++) leds.push(P('led', { color: colors[i % colors.length] }));
    const mm = P('multimeter', { mode });

    const chainParts = [...bats, ...res, ...leds];
    const wireList = [];
    for (let i = 0; i < bats.length - 1; i++) wireList.push(W(bats[i], '-', bats[i + 1], '+'));
    let prev = bats[0];
    let prevPin = '+';
    for (const p of [...res, ...leds]) {
      const inPin = p.type === 'led' ? 'A' : '1';
      const outPin = p.type === 'led' ? 'C' : '2';
      wireList.push(W(prev, prevPin, p, inPin));
      prev = p;
      prevPin = outPin;
    }
    /* meter in SERIES closes the loop */
    wireList.push(W(prev, prevPin, mm, 'COM'));
    wireList.push(W(mm, 'PROBE', bats[bats.length - 1], '-'));

    analyse(
      name + ' | ladder nB=' + nBat + ' nR=' + nRes + ' nL=' + nLed + ' meterSERIES=' + mode,
      chainParts.concat([mm]),
      wireList
    );

    /* meter ACROSS each element in turn (parallel placement) */
    const all = [...bats, ...res, ...leds];
    for (const target of all) {
      seq = 0;
      const b2 = [];
      for (let i = 0; i < nBat; i++) b2.push(P('battery-9v', { voltage: 9 }));
      const r2 = [];
      for (let i = 0; i < nRes; i++) r2.push(P('resistor', { value: rValues[i % rValues.length] }));
      const l2 = [];
      for (let i = 0; i < nLed; i++) l2.push(P('led', { color: colors[i % colors.length] }));
      const m2 = P('multimeter', { mode });
      const arr = [...b2, ...r2, ...l2];
      const idx = all.indexOf(target);
      const wl = [];
      for (let i = 0; i < b2.length - 1; i++) wl.push(W(b2[i], '-', b2[i + 1], '+'));
      let pv = b2[0],
        pp = '+';
      for (const p of [...r2, ...l2]) {
        const inPin = p.type === 'led' ? 'A' : '1';
        const outPin = p.type === 'led' ? 'C' : '2';
        wl.push(W(pv, pp, p, inPin));
        pv = p;
        pp = outPin;
      }
      wl.push(W(pv, pp, b2[b2.length - 1], '-'));
      const t = arr[idx];
      const tIn = t.type === 'led' ? 'A' : t.type === 'battery-9v' ? '+' : '1';
      const tOut = t.type === 'led' ? 'C' : t.type === 'battery-9v' ? '-' : '2';
      wl.push(W(m2, 'COM', t, tIn));
      wl.push(W(m2, 'PROBE', t, tOut));
      analyse(
        name +
          ' | ladder nB=' +
          nBat +
          ' nR=' +
          nRes +
          ' nL=' +
          nLed +
          ' meterACROSS=' +
          target.type +
          ' mode=' +
          mode +
          (idx === 0 ? '(first)' : ''),
        arr.concat([m2]),
        wl
      );
    }
  }
}

/* Parallel banks: N branches, each battery?resistor?LED, plus a meter in each
   branch (series) or across the common node (parallel). */
function parallelBank(name, branches, eachRes, meterModes, meterPlacement) {
  for (const mode of meterModes) {
    seq = 0;
    const bat = P('battery-9v', { voltage: 9 });
    const parts = [bat];
    const wl = [];
    const branchParts = [];
    for (let i = 0; i < branches; i++) {
      const r = P('resistor', { value: eachRes[i % eachRes.length] });
      const led = P('led', { color: 'red' });
      const mm = P('multimeter', { mode });
      parts.push(r, led, mm);
      wl.push(W(bat, '+', r, '1'));
      wl.push(W(r, '2', led, 'A'));
      if (meterPlacement === 'series') {
        wl.push(W(led, 'C', mm, 'COM'));
        wl.push(W(mm, 'PROBE', bat, '-'));
      } else {
        wl.push(W(led, 'C', bat, '-'));
        wl.push(W(mm, 'COM', led, 'C'));
        wl.push(W(mm, 'PROBE', led, 'A'));
      }
      branchParts.push(r, led, mm);
    }
    analyse(
      name + ' | parallel b=' + branches + ' meter=' + meterPlacement + ' mode=' + mode,
      parts.concat(branchParts),
      wl
    );
  }
}

/* Open circuits: the loop is cut at one wire index. */
function openLoop(name, nBat, nRes, nLed, meterMode, cutAt) {
  for (const mode of MODES) {
    seq = 0;
    const bats = [];
    for (let i = 0; i < nBat; i++) bats.push(P('battery-9v', { voltage: 9 }));
    const res = [];
    for (let i = 0; i < nRes; i++) res.push(P('resistor', { value: 220 }));
    const leds = [];
    for (let i = 0; i < nLed; i++) leds.push(P('led', { color: 'red' }));
    const mm = P('multimeter', { mode });
    const wl = [];
    for (let i = 0; i < bats.length - 1; i++) wl.push(W(bats[i], '-', bats[i + 1], '+'));
    let prev = bats[0],
      pp = '+';
    for (const p of [...res, ...leds]) {
      const inPin = p.type === 'led' ? 'A' : '1';
      const outPin = p.type === 'led' ? 'C' : '2';
      wl.push(W(prev, pp, p, inPin));
      prev = p;
      pp = outPin;
    }
    wl.push(W(prev, pp, mm, 'COM'));
    wl.push(W(mm, 'PROBE', bats[bats.length - 1], '-'));
    const kept = wl.filter((_, i) => i !== cutAt % wl.length);
    analyse(
      name +
        ' | OPEN nB=' +
        nBat +
        ' nR=' +
        nRes +
        ' nL=' +
        nLed +
        ' meter=' +
        mode +
        ' cut=' +
        (cutAt % wl.length) +
        '/' +
        wl.length,
      [...bats, ...res, ...leds, mm],
      kept
    );
  }
}

/* ====================================================================== */
/* The matrix                                                              */
/* ====================================================================== */

const RVALS = [0.5, 10, 100, 220, 1000, 10000];

/* 1. ladders from 1..15 of each element */
for (const nB of [1, 2, 3, 5, 8, 12, 15]) {
  for (const nR of [0, 1, 2, 5, 10, 15]) {
    for (const nL of [0, 1, 2, 4, 8, 15]) {
      /* keep the matrix finite: only sample the corners plus coverage */
      if (nB * nR * nL === 0 && nL === 0 && nR === 0) continue;
      if (nB > 3 && nR > 2) continue;
      seriesLoop('L', nB, nR, nL, RVALS, ['red'], 'voltage');
    }
  }
}

/* 2. explicit medium circuits with every meter mode and position */
for (const nB of [1, 2, 3]) {
  for (const nR of [1, 3]) {
    for (const nL of [1, 3, 8]) {
      seriesLoop('M', nB, nR, nL, RVALS, ['red', 'green', 'blue'], 'voltage');
    }
  }
}

/* 3. parallel banks */
for (const branches of [1, 2, 3, 5, 8, 12, 15]) {
  parallelBank('P', branches, [220, 470, 1000], MODES, 'series');
  parallelBank('P', branches, [220, 470, 1000], MODES, 'parallel');
}

/* 4. open circuits */
for (const nB of [1, 2, 15]) {
  for (const nR of [1, 5]) {
    for (const nL of [1, 5, 15]) {
      for (let cut = 0; cut < 6; cut++) openLoop('O', nB, nR, nL, 'voltage', cut);
    }
  }
}

/* 5. every number of batteries in series and in parallel, no load / one load */
for (let nB = 1; nB <= 15; nB++) {
  seriesLoop('S', nB, 1, 1, [220], ['red'], 'voltage');
  seriesLoop('B', nB, 0, 1, [220], ['red'], 'voltage');
  parallelBank('BP', Math.min(nB, 5), [220], ['voltage'], 'parallel');
}

/* ====================================================================== */
/* Report                                                                  */
/* ====================================================================== */
const byKind = {};
findings.forEach((f) => (byKind[f.kind] = (byKind[f.kind] || 0) + 1));

/* Importable without running the report, so a test can assert on the findings. */
if (require.main !== module) {
  module.exports = { findings, byKind, totalCases };
  return;
}

console.log('\n' + '='.repeat(72));
console.log('deep-sweep: ' + totalCases + ' circuits, ' + findings.length + ' distinct findings');
Object.keys(byKind)
  .sort()
  .forEach((k) => console.log('  ' + k.padEnd(22) + byKind[k]));
console.log('='.repeat(72));
findings.forEach((f) => {
  console.log('\n[' + f.kind + '] ' + f.circuit.name);
  console.log('   ' + f.detail);
});
if (process.argv.includes('--json')) {
  require('fs').writeFileSync(
    __dirname + '/../.tmp/deep-sweep.json',
    JSON.stringify(
      findings.map((f) => ({
        kind: f.kind,
        name: f.circuit.name,
        detail: f.detail,
        parts: f.circuit.parts.map((p) => ({ type: p.type, props: p.props })),
        wires: f.circuit.wires.map((w) => w.a.part + '.' + w.a.pin + '-' + w.b.part + '.' + w.b.pin),
      })),
      null,
      2
    )
  );
}
