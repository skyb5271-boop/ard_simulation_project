/* Ad-hoc probe harness for the audit in ard_errors.md.
 * Builds a project, runs Sim.states(), prints every LED and multimeter.
 *
 *   node tools/probe.js
 */
'use strict';
const { loadCatalogue } = require('./sweep-common.js');
const AC = loadCatalogue();

let n = 0;
function P(type, props) {
  const def = AC.catalog[type];
  const d = def && def.defaults ? JSON.parse(JSON.stringify(def.defaults)) : {};
  return { id: 'a' + ++n, type, x: n * 900, y: 0, rot: 0, props: Object.assign({}, d, props || {}) };
}
function W(a, ap, b, bp) {
  return { id: 'w' + ++n, a: { part: a.id, pin: ap }, b: { part: b.id, pin: bp } };
}

function run(name, parts, wires) {
  let st;
  try {
    st = new AC.Sim({ parts, wires, code: 'void setup(){} void loop(){}' }).states();
  } catch (e) {
    console.log('\n### ' + name + '\n  CRASH: ' + e.message);
    return { crash: e };
  }
  console.log('\n### ' + name);
  parts.forEach((p) => {
    const s = st[p.id];
    if (!s) return;
    if (p.type === 'led') {
      console.log(
        '  LED    bright=' +
          (s.led != null ? s.led.toFixed(3) : '-') +
          '  I=' +
          (s.current != null ? (s.current * 1000).toFixed(3) + ' mA' : '-') +
          (s.burned ? '  BURNED' : '') +
          (s.warning ? '  warn="' + s.warning + '"' : '')
      );
    } else if (p.type === 'multimeter') {
      const m = s.meter || {};
      console.log(
        '  METER[' +
          p.props.mode +
          '] display=' +
          m.display +
          ' ' +
          (m.unit || '') +
          '  value=' +
          m.value +
          (m.overload ? '  OVERLOAD' : '') +
          (m.seriesMiswire ? '  SERIES-MISWIRE' : '') +
          (m.reversed ? '  reversed' : '') +
          (m.warning ? '  warn="' + m.warning + '"' : '') +
          (m.connected ? '' : '  NOT-CONNECTED')
      );
    } else if (p.type === 'battery-9v') {
      console.log(
        '  BAT    I=' +
          (s.current != null ? (s.current * 1000).toFixed(3) + ' mA' : '-') +
          (!s.current ? ' UNSOLVED' : '') +
          (s.warning ? '  warn="' + s.warning + '"' : '')
      );
    } else if (p.type === 'resistor') {
      console.log(
        '  RES    ' + (p.props && p.props.value) + ' ohm' + (s.warning ? ' warn=' + s.warning : '')
      );
    }
  });
  return st;
}

const P9 = (extra) => P('battery-9v', Object.assign({ voltage: 9 }, extra || {}));

/* ------------------------------------------------ 1 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '1. Baseline: 9V - 220 - LED - back ; voltmeter across LED',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', led, 'C'),
      W(vm, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 2 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  const st = run(
    '2. Same, but voltmeter polarity reversed (COM on anode)',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', led, 'A'),
      W(vm, 'PROBE', led, 'C'),
    ]
  );
}

/* ------------------------------------------------ 3 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    om = P('multimeter', { mode: 'resistance' });
  const st = run(
    '3. Ohmmeter ACROSS the LED in the live circuit (voltmeter position, dial on ohms)',
    [bat, res, led, om],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(om, 'COM', led, 'C'),
      W(om, 'PROBE', led, 'A'),
    ]
  );
  console.log(
    '   -> note: LED current under the ohmmeter solve = ' +
      (st[led.id].current * 1000).toFixed(3) +
      ' mA, bright=' +
      st[led.id].led
  );
}

/* ------------------------------------------------ 4 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' });
  run(
    '4. Ammeter IN SERIES in the loop',
    [bat, res, led, am],
    [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', am, 'COM'), W(am, 'PROBE', bat, '-')]
  );
}

/* ------------------------------------------------ 5 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' });
  const st = run(
    '5. Ammeter ACROSS the LED in the live circuit (shorts the LED)',
    [bat, res, led, am],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(am, 'COM', led, 'C'),
      W(am, 'PROBE', led, 'A'),
    ]
  );
  console.log(
    '   -> LED current with ammeter across it = ' +
      (st[led.id].current * 1000).toFixed(3) +
      ' mA, bright=' +
      st[led.id].led,
    'warn=' + st[led.id].warning
  );
}

/* ------------------------------------------------ 6 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  const st = run(
    '6. Voltmeter IN SERIES in the loop (should break the loop, LED dark)',
    [bat, res, led, vm],
    [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', vm, 'COM'), W(vm, 'PROBE', bat, '-')]
  );
  console.log(
    '   -> LED current=' + (st[led.id].current * 1000).toFixed(6) + ' mA, bright=' + st[led.id].led
  );
}

/* ------------------------------------------------ 7 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    om = P('multimeter', { mode: 'resistance' });
  const st = run(
    '7. Ohmmeter IN SERIES in the loop (voltmeter position, dial on ohms)',
    [bat, res, led, om],
    [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(led, 'C', om, 'COM'), W(om, 'PROBE', bat, '-')]
  );
  console.log(
    '   -> LED current=' + (st[led.id].current * 1000).toFixed(6) + ' mA, bright=' + st[led.id].led
  );
}

/* ------------------------------------------------ 8 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    om = P('multimeter', { mode: 'resistance' });
  run(
    '8. Ohmmeter ACROSS THE RESISTOR in the live circuit',
    [bat, res, led, om],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(om, 'COM', res, '2'),
      W(om, 'PROBE', res, '1'),
    ]
  );
}

/* ------------------------------------------------ 9 */
{
  n = 0;
  const bat = P9(),
    r1 = P('resistor', { value: 220 }),
    r2 = P('resistor', { value: 220 }),
    led1 = P('led', { color: 'red' }),
    led2 = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '9. Two parallel LED branches, voltmeter across one LED',
    [bat, r1, r2, led1, led2, vm],
    [
      W(bat, '+', r1, '1'),
      W(bat, '+', r2, '1'),
      W(r1, '2', led1, 'A'),
      W(r2, '2', led2, 'A'),
      W(led1, 'C', bat, '-'),
      W(led2, 'C', bat, '-'),
      W(vm, 'COM', led1, 'C'),
      W(vm, 'PROBE', led1, 'A'),
    ]
  );
}

/* ------------------------------------------------ 10 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '10. Ammeter in series + voltmeter across LED (both meters live)',
    [bat, res, led, am, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
      W(vm, 'COM', led, 'C'),
      W(vm, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 11 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' }),
    om = P('multimeter', { mode: 'resistance' });
  run(
    '11. Ammeter in series + ohmmeter across the resistor (live)',
    [bat, res, led, am, om],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
      W(om, 'COM', res, '2'),
      W(om, 'PROBE', res, '1'),
    ]
  );
}

/* ------------------------------------------------ 12 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' }),
    om = P('multimeter', { mode: 'resistance' });
  run(
    '12. Ammeter in series + ohmmeter across the LED (live)',
    [bat, res, led, am, om],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
      W(om, 'COM', led, 'C'),
      W(om, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 13 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    om = P('multimeter', { mode: 'resistance' });
  run(
    '13. Ohmmeter across the whole supply branch (COM bat-, PROBE bat+)',
    [bat, res, led, om],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(om, 'COM', bat, '-'),
      W(om, 'PROBE', bat, '+'),
    ]
  );
}

/* ------------------------------------------------ 14 */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '14. Voltmeter across the supply (parallel)',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', bat, '-'),
      W(vm, 'PROBE', bat, '+'),
    ]
  );
}

/* ------------------------------------------------ 15 open */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '15. OPEN: no wire LED cathode -> battery minus ; voltmeter across LED',
    [bat, res, led, vm],
    [W(bat, '+', res, '1'), W(res, '2', led, 'A'), W(vm, 'COM', led, 'C'), W(vm, 'PROBE', led, 'A')]
  );
}

/* ------------------------------------------------ 16 LED reversed */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '16. LED REVERSED (cathode to +), voltmeter across it',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'C'),
      W(led, 'A', bat, '-'),
      W(vm, 'COM', led, 'A'),
      W(vm, 'PROBE', led, 'C'),
    ]
  );
}

/* ------------------------------------------------ 17 LED reversed, ammeter series */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '17. LED REVERSED + ammeter in series + voltmeter across LED',
    [bat, res, led, am, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'C'),
      W(led, 'A', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
      W(vm, 'COM', led, 'A'),
      W(vm, 'PROBE', led, 'C'),
    ]
  );
}

/* ------------------------------------------------ 18 two batteries series */
{
  n = 0;
  const b1 = P9(),
    b2 = P9(),
    res = P('resistor', { value: 470 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '18. Two 9V in series (18 V) - 470 - LED ; voltmeter across LED',
    [b1, b2, res, led, vm],
    [
      W(b1, '-', b2, '+'),
      W(b1, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', b2, '-'),
      W(vm, 'COM', led, 'C'),
      W(vm, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 19 two batteries parallel */
{
  n = 0;
  const b1 = P9(),
    b2 = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' });
  run(
    '19. Two 9V in PARALLEL - 220 - LED',
    [b1, b2, res, led],
    [
      W(b1, '+', b2, '+'),
      W(b1, '-', b2, '-'),
      W(b1, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', b1, '-'),
    ]
  );
}

/* ------------------------------------------------ 20 two batteries opposing */
{
  n = 0;
  const b1 = P9(),
    b2 = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '20. Two 9V OPPOSING (net 0 V) - 220 - LED ; voltmeter across LED',
    [b1, b2, res, led, vm],
    [
      W(b1, '+', b2, '+'),
      W(b1, '-', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', b2, '-'),
      W(vm, 'COM', led, 'C'),
      W(vm, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 21 LED-only no resistor */
{
  n = 0;
  const bat = P9(),
    led = P('led', { color: 'red' }),
    am = P('multimeter', { mode: 'current' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '21. Bare LED on 9V - ammeter in series, voltmeter across LED',
    [bat, led, am, vm],
    [
      W(bat, '+', led, 'A'),
      W(led, 'C', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
      W(vm, 'COM', led, 'C'),
      W(vm, 'PROBE', led, 'A'),
    ]
  );
}

/* ------------------------------------------------ 22 saturated LED with ohmmeter series */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    om = P('multimeter', { mode: 'resistance' }),
    am = P('multimeter', { mode: 'current' });
  run(
    '22. Ohmmeter in series (voltmeter position) + ammeter in series - what does each read?',
    [bat, res, led, om, am],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', om, 'COM'),
      W(om, 'PROBE', am, 'COM'),
      W(am, 'PROBE', bat, '-'),
    ]
  );
}

/* ------------------------------------------------ 23 ammeter across battery */
{
  n = 0;
  const bat = P9(),
    am = P('multimeter', { mode: 'current' });
  run(
    '23. Ammeter straight across a 9V battery',
    [bat, am],
    [W(am, 'COM', bat, '-'), W(am, 'PROBE', bat, '+')]
  );
}

/* ------------------------------------------------ 24 ammeter series with no load */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    am = P('multimeter', { mode: 'current' });
  run(
    '24. Battery - 220 - ammeter, loop closed through ammeter only (no LED)',
    [bat, res, am],
    [W(bat, '+', res, '1'), W(res, '2', am, 'COM'), W(am, 'PROBE', bat, '-')]
  );
}

/* ------------------------------------------------ 25 two meters one ammeter each series */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    am1 = P('multimeter', { mode: 'current' }),
    am2 = P('multimeter', { mode: 'current' });
  run(
    '25. Two ammeters in series in the same loop',
    [bat, res, led, am1, am2],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', am1, 'COM'),
      W(am1, 'PROBE', am2, 'COM'),
      W(am2, 'PROBE', bat, '-'),
    ]
  );
}

/* ------------------------------------------------ 26 voltmeter across resistor */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '26. Voltmeter across the RESISTOR (expect ~7.1 V)',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', res, '2'),
      W(vm, 'PROBE', res, '1'),
    ]
  );
}

/* ------------------------------------------------ 27 voltmeter across resistor at 10k */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 10000 }),
    led = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '27. Voltmeter across a 10k resistor + LED (10 MOhm should not load it)',
    [bat, res, led, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', led, 'A'),
      W(led, 'C', bat, '-'),
      W(vm, 'COM', res, '2'),
      W(vm, 'PROBE', res, '1'),
    ]
  );
}

/* ------------------------------------------------ 28 series chain 5 LEDs + resistor */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 100 }),
    leds = [
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
    ];
  run(
    '28. 9V - 100 - 5 red LEDs in series (total vf 9 V, should be dim/off)',
    [bat, res, ...leds],
    [
      W(bat, '+', res, '1'),
      W(res, '2', leds[0], 'A'),
      W(leds[0], 'C', leds[1], 'A'),
      W(leds[1], 'C', leds[2], 'A'),
      W(leds[2], 'C', leds[3], 'A'),
      W(leds[3], 'C', leds[4], 'A'),
      W(leds[4], 'C', bat, '-'),
    ]
  );
}

/* ------------------------------------------------ 29 four red LEDs series 9V */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 470 }),
    leds = [
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
      P('led', { color: 'red' }),
    ];
  run(
    '29. 9V - 470 - 4 red LEDs in series (4 vf = 7.2 V, expect ~small current)',
    [bat, res, ...leds],
    [
      W(bat, '+', res, '1'),
      W(res, '2', leds[0], 'A'),
      W(leds[0], 'C', leds[1], 'A'),
      W(leds[1], 'C', leds[2], 'A'),
      W(leds[2], 'C', leds[3], 'A'),
      W(leds[3], 'C', bat, '-'),
    ]
  );
}

/* ------------------------------------------------ 30 LED parallel no individual resistors */
{
  n = 0;
  const bat = P9(),
    res = P('resistor', { value: 220 }),
    l1 = P('led', { color: 'red' }),
    l2 = P('led', { color: 'red' }),
    vm = P('multimeter', { mode: 'voltage' });
  run(
    '30. One 220 with two red LEDs in parallel across the LED node (2x current, possible burn)',
    [bat, res, l1, l2, vm],
    [
      W(bat, '+', res, '1'),
      W(res, '2', l1, 'A'),
      W(res, '2', l2, 'A'),
      W(l1, 'C', bat, '-'),
      W(l2, 'C', bat, '-'),
      W(vm, 'COM', l1, 'C'),
      W(vm, 'PROBE', l1, 'A'),
    ]
  );
}
