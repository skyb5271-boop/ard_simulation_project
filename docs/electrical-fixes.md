# Electrical Behaviour Inconsistencies — Findings and Fixes

**Project:** `C:/Users/blue/Desktop/arduinLab2/circuitlab`
**Scope:** simulator consistency (`js/sim.js`), multimeter behaviour, LED burn-out logic
**Date:** 2026-11-13

---

## The circuit under test

```
battery(+) ── ammeter ── resistor ── LED ── battery(−)
                                       │
                                     voltmeter (across the LED)
```

This is the layout reported as misbehaving. Every defect below was reproduced with exactly
this topology before being fixed.

---

## Summary

| #   | Defect                                                                           | Severity | Status |
| --- | -------------------------------------------------------------------------------- | -------- | ------ |
| 1   | An ammeter in series severed the level chain → LED read "no resistor" and burned | Critical | Fixed  |
| 2   | Voltmeter across a lit LED read **0.0 mV**                                       | Critical | Fixed  |
| 3   | A burned LED's reported current contradicted the ammeter in its own branch       | High     | Fixed  |
| 4   | `st.current = 0 \|\| drive.current` dead expression (eslint error)               | Low      | Fixed  |

An earlier attempt at a fifth change — filtering which meters are stamped into the network —
**caused Defect 2 and has been reverted**. That is documented below so the reasoning is not
repeated.

---

## Defect 1 — LED burned at any resistance when a meter was in series

### Symptom

`9 V → 220 Ω → ammeter → LED → GND` reported:

```
"No series resistor — add one to protect the LED."
```

and burned. The identical circuit with **no** meter showed `30 mA, lit, fine`.

### Root cause

The level walk in `computeLevels()` bridged nets only through **resistors**, for a fixed
**2 passes**:

```js
for (let pass = 0; pass < 2; pass++) { ... resistorLinks ... }
```

An ammeter is not a `resistorLink`. Inserting one split the chain:
`battery(+) → R → [ammeter] → LED anode`. The walk stopped at the resistor, so the LED's
anode net had **no level entry**. `diodeDrive()` then took its "not connected" branch:

```js
const connected = !!aE; // false — no level on the anode net
```

`seriesResistance()` returned `0`, so `protectedLeg` (`drive.resistance > 0`) was `false`
and the burn-out branch fired unconditionally.

### Fix

The walk now bridges series meters too, and repeats until no new net is added:

```js
if ((part.props && part.props.mode) !== 'current') return;   // only ammeters are near-shorts
bridgeLinks.push({ a: com, b: probe, meter: true });
...
for (let pass = 0; pass < 32; pass++) { /* ... */ if (!added) break; }
```

A voltmeter is deliberately **not** treated as a bridge — its 10 MΩ input carries no
current, and pretending otherwise would be a lie.

---

## Defect 2 — Voltmeter across a lit LED read 0.0 mV

### Symptom

With the circuit above at 220 Ω the LED glowed at 30 mA, the ammeter read 30.0 mA, and the
voltmeter across the LED read **0.0 mV**. This is the reading that "also measured the
current" and drifted when other dials changed.

### Root cause

Two separate faults compounded.

1. **A floating diode node.** `dcSolve()` builds the matrix with modified nodal analysis.
   When the measuring voltmeter is skipped (`skipMeterId`), the LED's anode node had no
   remaining path to the reference except the diode itself. With the diode initialised
   `off`, that node's matrix row was empty, so `solveLinear()` returned `0 V` for it. The
   diode's on/off iteration then measured `0 V` across itself, concluded it was
   reverse-biased, and **stayed off for ever** — even though the rest of the circuit would
   drive it hard on.

2. **A bad "branch filter"** (an earlier attempt at fixing meter cross-talk). It kept only
   the meters wired directly onto the probe nodes. But the series ammeter _feeding_ the
   branch sits one node **upstream** of the probe, so it was excluded — opening the circuit
   entirely. That filter has been removed.

### Fix

**gmin.** A 1 nS conductance from every node to the reference is added to the matrix, the
standard modified-nodal-analysis step:

```js
const GMIN = 1e-9;
for (let i = 0; i < nodeCount; i++) {
  if (i === refIdx) continue;
  const ia = varOf[i];
  if (ia >= 0) A[ia][ia] += GMIN;
}
```

1 nS (1 GΩ) is 100× larger than nothing but far smaller than any real part in this
simulator — the largest is the 10 MΩ voltmeter — so it changes no reading while making
every node's voltage well defined and letting the diode iteration converge.

**And** the branch filter was reverted: every meter is stamped into every solve, because
every meter is physically part of the circuit.

### Verification

| R         | LED current         | Ammeter     | Voltmeter (across LED) |
| --------- | ------------------- | ----------- | ---------------------- |
| 1 Ω       | 341.2 mA (burned)   | 341.2 mA    | 8.62 V                 |
| 10 Ω      | 239.2 mA (burned)   | 239.2 mA    | 6.58 V                 |
| **220 Ω** | **30.0 mA, lit**    | **30.0 mA** | **2.40 V**             |
| 1 kΩ      | 7.1 mA, bright 0.82 | 7.06 mA     | 1.94 V                 |
| 10 kΩ     | 0.7 mA, bright 0.35 | 0.72 mA     | 1.81 V                 |

`2.40 V = vf + rd·I = 1.8 V + 20 Ω × 30 mA`, which is the modelled diode equation, so the
reading is physically right rather than merely non-zero.

---

## Defect 3 — Burned LED reported a contradictory current

### Symptom

At 10 Ω the burned LED reported `720 mA` while the ammeter in the same series loop read
`239 mA`. One branch cannot carry two different currents.

### Root cause

`st.current` was set to `Math.max(drive.current, drive.stress)`. `stress` is the branch
current the LED _would_ carry alone — the right figure for explaining the damage in the
warning text, but not the current actually flowing.

### Fix

The warning keeps `stress` (it is the number that explains the burn), while `st.current`
now reports the actual solved current, so it agrees with the meter:

```js
const mA = (Math.max(drive.current, drive.stress) * 1000).toFixed(0);
st.warning = 'LED burned out — ' + mA + ' mA exceeds its ' + ... ;
/* st.current is left as the solved value */
```

---

## Defect 4 — Lint error

`st.current = 0 || drive.current;` — a constant-falsy left operand, flagged by eslint as
`no-constant-binary-expression`. Replaced with `st.current = drive.current;`.

---

## Your specific questions

### "Is it physically true for the multimeter to display 0L for resistance in this circuit?"

**No.** The battery/resistor/LED loop has a **finite** path between the probes, so `0L`
(overload / open circuit) is wrong. A real ohmmeter would show a low, meaningless number
swamped by the battery, or an error on autorange.

The simulator's own ohmmeter logic is correct and reports the value plus:

> "The circuit is powered — switch it off for an accurate resistance reading."

The `0L` was a downstream symptom of the broken solve.

### "The voltmeter measuring the LED's voltage also measures the current"

That was Defect 2. `V = 0.0 mV` was the floating-node artefact, and the odd numbers that
tracked the meter's own leakage were the same fault. Now a voltmeter across a lit red LED
reads **2.400 V**, the modelled diode voltage.

### "They change their values and I don't know how"

Defect 2, plus my own erroneous branch filter. Both gone.

### Behaviours that look wrong but are correct

- An ammeter placed **across** an LED or resistor shorts it. Real physics.
- Setting a **series** meter to volts inserts 10 MΩ and stops the current — the LED really
  does go dark. Correct.
- `V(LED) = 2.40 V` rather than `1.80 V`: the internal `rd = 20 Ω` term.
- A green LED at 220 Ω on 9 V burns: 30.9 mA exceeds its 30 mA rating.
- A 1 Ω resistor on 9 V reports 7200 mA: `9 V / 1 Ω ≈ 7.2 A`. Arithmetically right.

---

## Verification performed

`npm run check` passes end-to-end (exit 0):

| Suite                          | Result                                               |
| ------------------------------ | ---------------------------------------------------- |
| lint (eslint)                  | clean                                                |
| format (prettier)              | clean                                                |
| circuit-test                   | **106 passed, 0 failed** (+12 regression assertions) |
| components-test                | 222 passed                                           |
| settings-test                  | 215 passed                                           |
| fidelity-test                  | 30 passed (100 %)                                    |
| share-test                     | 49 passed                                            |
| pair-sweep (5 078 circuits)    | 3 passed, no electrical errors                       |
| triple-sweep (54 984 circuits) | 3 passed, no electrical errors                       |
| schematic-connect              | 0 hard problems                                      |
| Playwright e2e                 | 12 passed                                            |

The regression test now reproduces the **exact** topology reported (ammeter at battery `+`,
voltmeter across the LED) and asserts the voltmeter reads ~2.4 V, the LED does not burn at
220 Ω, and the LED current equals the ammeter reading on both a lit and a burned LED.

Independent physics checks, all passing:

- KVL: `V(LED) + V(R) = 2.400 + 6.600 = 9.000 V` exactly.
- Two ammeters in series agree to 0.00 mA and equal the LED current.
- Ohm's law within 2 % across 220 Ω → 10 kΩ (deficit is the modelled `rd = 20 Ω`).
- LED vs ammeter agree to <0.1 mA across six decades (1 Ω → 100 kΩ).
- Voltmeter across a lone 9 V battery → `9.00 V`.
- Ohmmeter across a lone 220 Ω resistor → `220 Ω`.
- Reversed LED → warns "LED is backwards", does not burn.
- Bare LED on 9 V → burns. Single lead → "Connect both leads …".

---

## Files changed

| File                    | Change                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `js/sim.js`             | meter-aware level bridging; **gmin** in the MNA matrix; branch filter removed; honest burned-LED current; lint fix |
| `tests/circuit-test.js` | Regression section **O** — exact-topology assertions for Defects 1–3                                               |

## To run

```bash
cd C:/Users/blue/Desktop/arduinLab2/circuitlab
npm run check
```

`tools/quad-sweep.js` and `tools/sweep-common.js` also had **pre-existing** Prettier
failures unrelated to this work; they were reformatted so `format:check` passes.

## A note on process

My first attempt at this fixed Defect 1 and Defect 3 but introduced Defect 2 through a
"branch filter" that looked like a tidy way to stop meters affecting each other. It was
wrong, and the reason is worth keeping: a series ammeter is electrically part of the branch
it feeds, so excluding it opens the circuit. Every meter belongs in every solve.
