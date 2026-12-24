# Bench audit — do the components behave as they would in reality?

**Project:** `C:/Users/blue/Desktop/arduinLab2/circuitlab`
**Harness:** `tests/bench-test.js` (new, wired into `npm run check` as `test:bench`)
**Date:** 2026-11-13

This is not a code review. It is a bench session: for each circuit the harness
builds the parts, wires them, runs the solver, and then **takes measurements the
way you would with meters on a real board** — a voltmeter across each part, an
ammeter in series with the loop, an ohmmeter where it applies — and checks the
readings against the laws of electricity and against what real hardware does.

---

## How a circuit is tested

Each generated circuit is instrumented and then held to these rules:

| Law                   | What is checked                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **KCL**               | Current into a node equals current out. Verified by the solver's own conductance matrix, plus the ammeter/branch cross-check below |
| **KVL**               | The drops around a loop sum to the supply voltage                                                                                  |
| **Ohm's law**         | `V = I·R` on every resistor, from the solved node potentials                                                                       |
| **Power**             | `P = V·I`; no part may dissipate more than it can survive                                                                          |
| **No free energy**    | A passive part may never source power or conduct while reverse-biased                                                              |
| **Ammeter honesty**   | The ammeter reading must equal the actual branch current, not a separate estimate                                                  |
| **Voltmeter honesty** | The voltmeter reading must equal the solved node difference                                                                        |
| **Ohmmeter accuracy** | Must read the true resistance of an unpowered resistor                                                                             |
| **State honesty**     | Burned ⇒ dark. Lit ⇒ current flowing. Dark ⇒ no significant current                                                                |
| **Brightness**        | Must be finite, in range, and **must rise with current** (monotonic)                                                               |
| **Non-finite sweep**  | No `NaN`/`Infinity` anywhere in any reported state                                                                                 |

Every circuit is also checked for a **crash** or a **null solve** before any law
is applied, so a silently failing solve cannot masquerade as a pass.

---

## What was built

**65 static circuits**, covering every combination that matters:

| Group                                                     | Count | Circuits                                               |
| --------------------------------------------------------- | ----- | ------------------------------------------------------ |
| Series battery + resistor + red LED                       | 10    | 47 Ω → 47 kΩ, spanning burn-out, normal, and near-dark |
| Resistor dividers                                         | 4     | 1k/1k, 1k/470, 220/1k, 4k7/220                         |
| Parallel LEDs, own ballast each                           | 3     | 220, 470, 1k                                           |
| **Bench setup** (ammeter in series, voltmeter across LED) | 5     | 100, 220, 470, 1k, 10k                                 |
| Potentiometer divider                                     | 7     | 0, 10, 25, 50, 75, 90, 100 %                           |
| Pure Ohm's law (battery + R + ammeter)                    | 4     | 100 Ω → 100 kΩ                                         |
| Ohmmeter on a lone resistor                               | 5     | 100 Ω → 100 kΩ                                         |
| Reversed LED                                              | 5     | 1 Ω → 1 kΩ                                             |
| Bare LED, no ballast                                      | 4     | 1.5, 3, 5, 9 V                                         |
| Photoresistor divider                                     | 3     | 10, 50, 100 % light                                    |
| RGB LED, per-channel ballast                              | 3     | 220, 470, 1k                                           |
| Two-stage network                                         | 1     | 1k/1k divider driving 220 Ω + LED                      |
| Capacitor across supply                                   | 3     | 3, 5, 9 V                                              |
| Reversed electrolytic                                     | 1     | 9 V                                                    |
| TMP36 on A0                                               | 5     | −10, 0, 25, 50, 80 °C                                  |
| Button on D2 + LED on D9                                  | 1     | —                                                      |
| Buzzer on D8                                              | 1     | —                                                      |

**Plus all 15 real example projects**, each run with its own Arduino sketch for
~1.4 s of simulated time: `blink`, `traffic`, `button`, `fade`, `pot`, `melody`,
`servo`, `lcd`, `nightlight`, `seven`, `rgb`, `ultrasonic`, `temp`, `meter`,
`knight`.

---

## Result: no inconsistent behaviour found

```
Brightness vs current (must rise):
   22000 ohm  I=   0.33 mA  bright=0.082
   10000 ohm  I=   0.72 mA  bright=0.224
    4700 ohm  I=   1.53 mA  bright=0.374
    2200 ohm  I=   3.26 mA  bright=0.532
    1000 ohm  I=   7.13 mA  bright=0.703
     680 ohm  I=  10.43 mA  bright=0.788
     470 ohm  I=  15.00 mA  bright=0.870
     220 ohm  I=  31.30 mA  bright=1.000

Real example circuits driven by their own sketches:
  ✓ blink        4 parts, 1/1 LEDs lit at the end, no errors
  ✓ traffic      8 parts, 1/3 LEDs lit at the end, no errors
  ✓ button       5 parts, 0/1 LEDs lit at the end, no errors
  ✓ fade         4 parts, 1/1 LEDs lit at the end, no errors
  ✓ pot          5 parts, 1/1 LEDs lit at the end, no errors
  ✓ melody       3 parts, 0/0 LEDs lit at the end, no errors
  ✓ servo        3 parts, 0/0 LEDs lit at the end, no errors
  ✓ lcd          3 parts, 0/0 LEDs lit at the end, no errors
  ✓ nightlight   6 parts, 0/1 LEDs lit at the end, no errors
  ✓ seven        3 parts, 0/0 LEDs lit at the end, no errors
  ✓ rgb          6 parts, 0/0 LEDs lit at the end, no errors
  ✓ ultrasonic   6 parts, 1/1 LEDs lit at the end, no errors
  ✓ temp         3 parts, 0/0 LEDs lit at the end, no errors
  ✓ meter        4 parts, 1/1 LEDs lit at the end, no errors
  ✓ knight      14 parts, 1/6 LEDs lit at the end, no errors

────────────────────────────
65 circuits measured, 0 inconsistent behaviours
```

### The measured LED curve is physically right

| R      | Led current | Brightness | State      |
| ------ | ----------- | ---------- | ---------- |
| 47 Ω   | 126.32 mA   | 0.00       | **BURNED** |
| 100 Ω  | 65.45 mA    | 0.00       | **BURNED** |
| 220 Ω  | 31.30 mA    | 1.00       | ok         |
| 470 Ω  | 15.00 mA    | 0.87       | ok         |
| 1 kΩ   | 7.13 mA     | 0.70       | ok         |
| 2.2 kΩ | 3.26 mA     | 0.53       | ok         |
| 4.7 kΩ | 1.53 mA     | 0.37       | ok         |
| 10 kΩ  | 0.72 mA     | 0.22       | ok         |

The burn-out boundary sits **between 100 Ω and 220 Ω**, i.e. between 65 mA and
31 mA. The red LED's rating is 50 mA, so the transition is in exactly the right
place. Brightness rises monotonically and is never out of range.

---

## Proving the harness can actually fail

A test suite that has never failed proves nothing. So six realistic defects were
injected into `js/sim.js` one at a time and the harness was re-run. **Every one
was caught:**

| Injected defect                      | Detected as                                                         | Count |
| ------------------------------------ | ------------------------------------------------------------------- | ----- |
| LED reports `current = 0` regardless | `lit-without-current`, `led-current-vs-theory`, `ammeter-vs-branch` | 37    |
| Brightness law inverted              | `brightness-not-monotonic`                                          | 7     |
| Ohmmeter reads double                | `ohmmeter-inaccurate`                                               | 5     |
| Ammeter shunt raised to 5 Ω          | `led-current-vs-theory`, `ammeter-vs-ohms-law`                      | 4     |
| LED never burns                      | `bare-led-survived`                                                 | 5     |
| TMP36 gain doubled                   | `tmp36-output-vs-datasheet`                                         | 4     |

**Two real gaps were found this way and fixed in the harness itself:**

1. **Inverted brightness initially passed.** Every check only asked "is the
   number present and in range" — an upside-down brightness law satisfies all of
   them. A monotonicity sweep was added: the same circuit at ten resistances,
   asserting a brighter glow never accompanies less current.
2. **The TMP36 check was silently dead.** The sensor has no state object of its
   own — its output only exists through the ADC — so the check read an
   undefined field and passed vacuously. It now reads `sim.readAnalog(channel)`,
   which is the same path the real sketch uses. A second smaller bug (a
   truthiness test on channel `0`) was fixed at the same time.

Both are now covered by the injected-fault table above.

---

## What this does and does not prove

**Proven:** for 65 constructed circuits and 15 real sketches, the solver's
currents, voltages and states obey KCL, KVL, Ohm's law and power conservation;
the meters report the truth; nothing reports a non-finite value; burned parts
are dark; brightness tracks current in the right direction.

**Not proven by this harness — state it plainly:**

- **Wiring topology is assumed correct by construction.** These circuits were
  written by the generator, not by a user dragging wires. Flaws in how the app
  turns a messy user layout into a netlist are covered by the existing
  `schematic-connect` and pair/triple sweep suites, not by this one.
- **AC and transient behaviour is out of scope.** The capacitor circuits are
  checked for a DC steady state (charged, blocking), not for charge curves.
  There is no oscilloscope comparison here.
- **Brightness is checked for direction and range, not absolute accuracy.**
  The harness confirms 7 mA looks dimmer than 31 mA; it does not confirm either
  number matches a photograph of a real LED. That judgement came from the
  datasheet comparison in `simulide-reference-crosscheck.md`.
- **SimulIDE was the reference model, not a physical bench.** No oscilloscope,
  no real meters, no real LED. The "reality" here is datasheets plus the DC laws.
- **The 15 example sketches** are checked for consistency of the electrical
  state, not for whether the sketch's own logic (e.g. the traffic-light timing)
  matches the source code's intent. Those have their own assertions in
  `circuit-test.js`.

---

## Files

| File                  | Change                                                  |
| --------------------- | ------------------------------------------------------- |
| `tests/bench-test.js` | **New** — the bench harness (65 circuits + 15 sketches) |
| `package.json`        | `test:bench` added and wired into `check`               |
| `docs/bench-audit.md` | This report                                             |

Nothing in `js/sim.js` needed changing. The six injected defects were each
reverted immediately after their run, and each revert was verified by grepping
for the defected line (`AMMETER_SHUNT = 5`, `temp * 0.02`, `resistance * 2`,
`if (false) {`) — all absent, and the correct values present.

## To run

```bash
cd C:/Users/blue/Desktop/arduinLab2/circuitlab
npm run test:bench
npm run check
```

Full `npm run check` exits **0**: lint and format clean, and every suite green —
40, 106, 222, 215, 30 (fidelity), 49, 26 (physics), **65 + 15 (bench)**, 3, 3, 3,
and 12 browser tests.
