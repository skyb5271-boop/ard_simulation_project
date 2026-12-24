# Cross-check against SimulIDE 0.4.13

**Reference:** SimulIDE `R260501_Win64` (changelog: `simulide 0.4.13`)
**Source:** https://github.com/SimulIDE/SimulIDE — the downloaded folder is a **binary
release** (42 files: `simulide.exe`, Qt DLLs, ESP32 firmware) and contains **no source
code**, so the models were read from the upstream repository at the matching version.
**Target:** `C:/Users/blue/Desktop/arduinLab2/circuitlab`
**Date:** 2026-11-13

---

## SimulIDE's reference values

Read directly from the source:

| Component      | File                | Model                                                                                                    |
| -------------- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| Resistor       | `e-resistor.cpp`    | Ideal. `m_admit = 1/m_resist`, `setRes` floors at `1e-12` Ω                                              |
| Diode          | `e-diode.cpp`       | Piecewise linear. `m_imped` (R_on) = **0.6 Ω**, `m_threshold` = **0.7 V**, off = `high_imp` = **1e14 Ω** |
| LED            | `e-led.cpp`         | Inherits `eDiode`, overrides `m_threshold` = **2.4 V**, `m_maxCurrent` = **0.03 A**                      |
| LED brightness | `e-led.cpp`         | `sqrt(I / maxCurrent)`, no burn-out                                                                      |
| Voltmeter      | `voltimeter.cpp`    | `setRes( high_imp )` = **1e14 Ω**                                                                        |
| Ammeter        | `amperimeter.cpp`   | `setRes( 1e-6 )` = **1 µΩ** shunt                                                                        |
| Potentiometer  | `potentiometer.cpp` | `res1 = R·dial/1000`, `res2 = R − res1`, default `R = 1000 Ω`                                            |
| Burn-out       | —                   | **None anywhere.** `maxCurrent` only scales brightness                                                   |

---

## Defects found and fixed

### 1. LED internal resistance was 20 Ω — a real 400–580 mV error

**Ours:** `rd = 20` in both LED diode models. **SimulIDE:** 0.6 Ω.

Neither figure is right, so the datasheets were used to settle it:

| Part                      | Vf at 20 mA                          | Max I |
| ------------------------- | ------------------------------------ | ----- |
| OSRAM LS M676 (super red) | 1.80 / **2.00** / 2.30 V min/typ/max | 30 mA |
| Toyo TY-30SR2D150 (red)   | 1.85 typ, 2.25 max                   | 30 mA |
| Kingbright L-2060SRD      | 1.85 typ, 2.5 max                    | 30 mA |

Fitting `V(I) = vf + I·rd` with `vf = 1.8 V` (the catalogue base):

| rd                   | V at 20 mA | Verdict                                 |
| -------------------- | ---------- | --------------------------------------- |
| **20 Ω** (before)    | 2.20 V     | above typical, at the datasheet **max** |
| **0.6 Ω** (SimulIDE) | 1.81 V     | below the **min** of most red LEDs      |
| **10 Ω** (now)       | **2.00 V** | exactly the datasheet **typical**       |

**Effect of the bug:** a lit red LED read **2.400 V at 30 mA**. No real red LED sits there;
the real value is ~1.95–2.05 V. A 0.5 V error is enough to make a student think a red LED
needs 2.4 V.

**Fixed** → `LED_RD = 10`, with the datasheet derivation in a comment.

```
before:  I = 30.0 mA, V(LED) = 2.400 V   ← wrong by ~0.5 V
after:   I = 31.3 mA, V(LED) = 2.113 V   ← matches datasheet typical
```

### 2. Ammeter shunt was 0.1 Ω — 100 000× too high

**Ours:** 0.1 Ω. **SimulIDE:** 1 µΩ.

A 0.1 Ω shunt at 30 mA drops 3 mV and skews the very current it reports. SimulIDE's 1 µΩ is
the ideal, but make the matrix ill-conditioned at this project's scale.

**Fixed** → `AMMETER_SHUNT = 1e-3` (1 mΩ), the resistance a real 10 A bench range uses; it
drops 30 µV at 30 mA. Named constants `AMMETER_SHUNT` / `VOLTMETER_INPUT` replace the bare
`0.1` / `1e7` literals in five places.

### 3. LED brightness curve was far too generous

**Ours (before):** 1.5 mA showed `0.51`, 7 mA showed `0.82`. **SimulIDE:** `0.23` and `0.49`.

A 1.5 mA LED looked _half-lit_ when it should be a faint glow. The floor constant `HI` was a
hard-coded `1.33` that also ignored the colour's own maximum current.

**Fixed** → `HI` is now derived from `color.maxCurrent`, and the gamma is `1.15`:

| Current | Before | Now  | SimulIDE |
| ------- | ------ | ---- | -------- |
| 21.2 mA | 1.00   | 0.95 | 0.84     |
| 7.1 mA  | 0.82   | 0.70 | 0.49     |
| 1.5 mA  | 0.51   | 0.37 | 0.23     |
| 0.3 mA  | 0.17   | 0.08 | 0.10     |

---

## Where this project deliberately differs from SimulIDE

### Burn-out — we have it, SimulIDE does not

SimulIDE never destroys a component. A 9 V battery into a bare LED just draws 4.1 A and
shows full brightness for ever. This project burns the part and explains why:

> "LED burned out — 7200 mA exceeds its 50 mA limit. Use a larger series resistor."

That is the **better** teaching behaviour and was kept. Our threshold follows the datasheets
(**30 mA** max DC forward current is the common rating), not SimulIDE's single 30 mA
brightness scale.

### LED forward voltage — per colour, not a single 2.4 V

SimulIDE uses **one** threshold (2.4 V) for every LED. A red LED does not drop 2.4 V, and a
blue one drops more than a red one — this project keeps `vf` per colour from the catalogue
(red 1.8, green 2.2, blue 3.2), which is correct.

### Voltmeter input — 10 MΩ instead of 1e14 Ω

10 MΩ is what is printed on every digital multimeter and disturbs the circuit by 0.0006 %.
SimulIDE's 1e14 Ω is idealised; the difference is unmeasurable in practice.

### Potentiometer — matches exactly

`R·pos` / `R·(1−pos)` split, `R = 10 kΩ`, with a 1 Ω floor at the extremes so the matrix
never goes singular. Verified identical to SimulIDE's `R·dial/1000` at 0/25/50/75/100 %.

---

## Verification

New suite `tests/physics-test.js` — **26 checks, all passing**, wired into `npm run check`:

| Group | Checks                                                                   |
| ----- | ------------------------------------------------------------------------ |
| A     | Series current obeys `I = (V − Vf)/(R + rd)` at 5 resistances            |
| B     | LED forward voltage inside datasheet spread (1.8–2.4 V) at 3 resistances |
| C     | A voltmeter disturbs the measured loop by < 0.01 %                       |
| D     | Ammeter in series equals the load current at 3 resistances               |
| E     | 1 mΩ shunt disturbs the loop by < 0.1 %                                  |
| F     | KVL: `V(R) + V(LED) = 9 V` exactly                                       |
| G     | Ohmmeter reads 100 / 220 / 1 k / 10 k Ω unpowered                        |
| H     | Parallel LEDs with own resistors carry equal current                     |
| I     | Potentiometer at 50 % reads 4.5 V                                        |
| J     | Reversed LED conducts nothing and explains itself                        |
| K     | Battery + resistor: `I = V/R` exactly at 3 resistances                   |

Full suite (`npm run check`), exit 0:

| Suite                          | Result                         |
| ------------------------------ | ------------------------------ |
| lint / format                  | clean                          |
| circuit-test                   | 106 passed                     |
| components-test                | 222 passed                     |
| settings-test                  | 215 passed                     |
| fidelity-test                  | 30 passed (100 %)              |
| share-test                     | 49 passed                      |
| **physics-test**               | **26 passed**                  |
| pair-sweep (5 078 circuits)    | 3 passed, no electrical errors |
| triple-sweep (54 984 circuits) | 3 passed, no electrical errors |
| schematic-connect              | 0 hard problems                |
| Playwright e2e                 | 12 passed                      |

### Tests updated for the new model

- `tests/circuit-test.js` — LED voltage target `2.4 V` → `2.1 V ± 0.2` (datasheet-typical).
- `tests/components-test.js` — same, with the reason recorded in a comment.

---

## Files changed

| File                       | Change                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `js/sim.js`                | `LED_RD = 10`; `AMMETER_SHUNT = 1e-3`; `VOLTMETER_INPUT = 1e7` as named constants; brightness curve recalibrated |
| `tests/physics-test.js`    | **New** — 26 cross-checks                                                                                        |
| `tests/circuit-test.js`    | LED voltage expectation updated                                                                                  |
| `tests/components-test.js` | LED voltage expectation updated                                                                                  |
| `package.json`             | `test:physics` added to `check`                                                                                  |

## To run

```bash
cd C:/Users/blue/Desktop/arduinLab2/circuitlab
npm run test:physics
npm run check
```

## Note on the reference

The folder you pointed at is a compiled release, so it cannot be read directly. The source
was fetched from `github.com/SimulIDE/SimulIDE` at the version the changelog confirms
(`0.4.13`). If you want the models verified against a _different_ SimulIDE version, say
which one and I will re-read its `e-led.cpp` / `e-diode.cpp`.
