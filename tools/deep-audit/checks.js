/* Checks for buzzers, HC-SR04 distance sensors and multi-board sketches.
 *
 * These parts have almost no electrical model, so the checks are written as
 * statements about physics that must hold whatever the implementation is:
 *
 *   - a pin carrying `tone()` is driven, so a voltmeter on it cannot read 0 V;
 *   - an instrument with a 1 mOhm shunt is electrically invisible, so putting
 *     one in a tone or echo path cannot silence it;
 *   - every buzzer wired in parallel to one pin is driven by that pin;
 *   - a wire holding ECHO at ground level means there is no echo;
 *   - a powered HC-SR04 draws milliamps, so an ammeter in its supply cannot
 *     read 0 uA;
 *   - every board runs the sketch, so every load on every board works.
 *
 * `report(kind, name, detail)` is called per finding. Kinds are stable strings
 * so the driver can group them.
 */
'use strict';

const stats = {
  circuits: 0,
  buzzerSound: 0,
  buzzerPinVolts: 0,
  buzzerParallel: 0,
  echoPulse: 0,
  echoBlocked: 0,
  echoThroughMeter: 0,
  sensorSupply: 0,
  boards: 0,
  boardLeds: 0,
};

function simFor(AC, c) {
  const sim = new AC.Sim({ parts: c.parts, wires: c.wires, code: c.code || '' });
  if (c.code) {
    const r = new AC.Runner(sim);
    r.start(c.code);
    for (let i = 0; i < 40 && r.running; i += 1) r.tick(16, 10);
  }
  return sim;
}

/* Trigger a sensor and read its echo, exactly as a sketch would. Returns the
   pulse length in microseconds. */
function echoOf(sim, trig, echo, timeout) {
  sim.writeDigital(trig, 0);
  sim.writeDigital(trig, 1); /* rising edge: the sensor arms itself */
  return sim.pulseIn(echo, 1, timeout == null ? 100000 : timeout);
}

function checkBuzzer(AC, c, report) {
  stats.circuits += 1;
  const sim = simFor(AC, c);
  const st = sim.states();
  const n = c.meta.buzzers.length;

  if (c.meta.voltmeter) {
    const v = st[c.meta.voltmeter].meter;
    stats.buzzerPinVolts += 1;
    if (!(Math.abs(v.value) > 1)) {
      report('buzzer-pin-silent', c.name, {
        volts: v.display + ' ' + v.unit,
        expected: 'about 2.5 V mean of a 5 V square wave, or 5 V RMS; never 0',
      });
    }
  }

  const sounding = c.meta.buzzers.filter((id) => st[id].buzzer).length;
  if (c.meta.expect === 'silent') {
    stats.buzzerSound += 1;
    if (sounding) {
      report('buzzer-sounds-without-a-return-path', c.name, {
        sounding,
        expected: 0,
        why:
          c.meta.mode === 'shorted'
            ? 'both legs on one net: no voltage across the piezo'
            : 'one leg is floating',
      });
    }
  } else if (c.meta.expect === 'sound') {
    stats.buzzerSound += 1;
    if (c.meta.seriesMeter && !sounding) {
      const m = st[c.meta.seriesMeter].meter;
      report('buzzer-behind-meter', c.name, {
        sounding: 0,
        meter: m.display + ' ' + m.unit,
        expected: 'the 1 mOhm shunt is electrically invisible: the buzzer still sounds',
      });
    } else if (n > 1) {
      stats.buzzerParallel += 1;
      if (sounding !== n) {
        report('buzzer-parallel', c.name, {
          sounding,
          of: n,
          expected: 'every buzzer wired to the driven pin sounds',
        });
      }
    } else if (!sounding) {
      report('buzzer-silent', c.name, {
        sounding: 0,
        expected: 'a buzzer across the driven pin and ground sounds',
      });
    }
  }
  return st;
}

function checkUltrasonic(AC, c, report) {
  stats.circuits += 1;
  const sim = simFor(AC, c);
  const firstBoard = c.parts.find((p) => p.type === 'arduino-uno');
  const mine = c.meta.sensors.filter((s) => !firstBoard || s.board === firstBoard.id);
  const wantUs = Math.round(c.meta.distance * 58);
  for (const s of mine) {
    const us = echoOf(sim, s.trig, s.echo, 100000);
    if (c.meta.echo === 'shorted') {
      stats.echoBlocked += 1;
      if (us !== 0) {
        report('echo-ignored-a-short', c.name, {
          pulseIn: us + ' us',
          expected: 0,
          why: 'a wire holds the ECHO net at 0 V, so no echo can reach the pin',
        });
      }
    } else if (c.meta.echo === 'meter' || c.meta.echo === 'resistor') {
      stats.echoThroughMeter += 1;
      if (Math.abs(us - wantUs) > Math.max(20, wantUs * 0.02)) {
        report('echo-behind-part', c.name, {
          pulseIn: us + ' us',
          expected: wantUs + ' us',
          why: 'a 1 mOhm ammeter or 1 kOhm resistor passes a TTL edge unchanged',
        });
      }
    } else {
      stats.echoPulse += 1;
      const want = c.meta.powered === false ? 0 : wantUs;
      if (Math.abs(us - want) > Math.max(20, want * 0.02)) {
        report('echo-pulse', c.name, {
          pulseIn: us + ' us',
          expected: want + ' us',
          note: c.meta.powered === false ? 'sensor is not powered' : '58 us per cm',
        });
      }
    }
  }
  return null;
}

function checkBoards(AC, c, report) {
  stats.circuits += 1;
  const sim = simFor(AC, c);
  const st = sim.states();
  if (c.meta.load === 'led') {
    const want = (5 - 1.8) / (220 + 10);
    for (const id of c.meta.leds) {
      stats.boardLeds += 1;
      const led = st[id];
      if (!led || !(led.current > want * 0.9)) {
        report('board-load-dead', c.name, {
          current: led ? led.current : null,
          expected: want.toFixed(6),
        });
      }
    }
  }
  return st;
}

/* A powered sensor's supply current, measured with an ammeter in the VCC line,
   and the share it takes from the board's 5 V rail. */
function checkSensorSupply(AC, harness) {
  const { part, wire } = harness;
  const found = [];
  {
    const u = part('arduino-uno');
    const s = part('ultrasonic', { distance: 40 });
    const am = part('multimeter', { mode: 'current' });
    const sim = new AC.Sim({
      parts: [u, s, am],
      wires: [
        wire(u, '5V', am, 'PROBE'),
        wire(am, 'COM', s, 'VCC'),
        wire(u, 'GND', s, 'GND'),
        wire(u, 'D9', s, 'TRIG'),
        wire(u, 'D10', s, 'ECHO'),
      ],
      code: '',
    });
    for (let i = 0; i < 10; i += 1) sim.update(50);
    const st = sim.states();
    stats.sensorSupply += 1;
    const m = st[am.id].meter;
    if (!(Math.abs(m.value) > 0.001)) {
      found.push({
        kind: 'sensor-supply-current',
        name: 'ammeter in the VCC line of one powered HC-SR04',
        detail: {
          reading: m.display + ' ' + m.unit,
          expected: 'about 15 mA: an HC-SR04 draws 10-20 mA while powered',
        },
      });
    }
  }
  {
    const u = part('arduino-uno');
    const parts = [u];
    const wires = [];
    for (let i = 0; i < 8; i += 1) {
      const s = part('ultrasonic', { distance: 40 });
      parts.push(s);
      wires.push(wire(u, '5V', s, 'VCC'), wire(u, 'GND', s, 'GND'));
    }
    const sim = new AC.Sim({ parts, wires, code: '' });
    const rail = sim.railCurrent('5V');
    if (!(rail > 0.03)) {
      found.push({
        kind: 'sensor-rail-budget',
        name: 'eight HC-SR04 sensors on the 5 V rail',
        detail: {
          railCurrent: rail,
          expected: '0.08-0.16 A; the board budget shows the rail as free',
        },
      });
    }
  }
  return found;
}

module.exports = { checkBuzzer, checkUltrasonic, checkBoards, checkSensorSupply, echoOf, stats };

/* A meter whose two probes rest on the SAME net cannot read a voltage across
   that net: the wires make the two points one point. A nonzero reading there
   is arithmetic, not electricity. Any crash in a mixed circuit is a finding
   too, because the user's board would go blank. */
function checkMixed(AC, c, report) {
  stats.circuits += 1;
  let sim;
  try {
    sim = new AC.Sim({ parts: c.parts, wires: c.wires, code: c.code || '' });
    for (let i = 0; i < 20; i += 1) sim.update(100);
    sim.states();
  } catch (e) {
    report('mixed-crash', c.name, String((e && e.message) || e));
    return;
  }
  let st;
  try {
    st = sim.states();
  } catch (e) {
    report('mixed-crash', c.name, String((e && e.message) || e));
    return;
  }
  c.parts.forEach((p) => {
    if (p.type !== 'multimeter') return;
    const a = sim.nets.netOf(p.id, 'PROBE');
    const b = sim.nets.netOf(p.id, 'COM');
    const m = st[p.id] && st[p.id].meter;
    if (!a || !b || !m || m.display === '---' || m.overload) return;
    if (a !== b) return;
    if (p.props.mode !== 'voltage') return;
    if (Math.abs(m.value) > 1e-6) {
      report('meter-across-one-net', c.name, {
        probes: 'both leads on one net',
        reading: m.display + ' ' + m.unit,
        expected: 0,
      });
    }
  });
}

module.exports.checkMixed = checkMixed;
