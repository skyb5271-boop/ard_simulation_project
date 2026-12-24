# Electrical holes — exhaustive LED / battery / resistor / multimeter search

**Project:** `C:/Users/blue/Desktop/arduinLab2/circuitlab`
**Harness:** `tests/exhaustive-test.js` (new, wired into `npm run check` as `test:exhaustive`)
**Date:** 2026-11-13

Every combination of **0–3 resistors, 1–3 LEDs, 0–3 multimeters and a battery** was
generated, wired, solved and measured. **759 distinct topologies** in total. Each one was then
held to physics computed **independently of the simulator**, so a mistake shared by
both cannot cancel itself out.

---

## How a topology is judged

For each circuit the harness knows the parts but nothing else — it derives the
expected values from first principles:

| Law                      | Check                                                                         |
| ------------------------ | ----------------------------------------------------------------------------- |
| **Series current**       | `I = (V − Σvf) / (ΣR + n·rd)`, solved by hand, compared with the simulator    |
| **Diode law**            | `V_led = vf + I·rd` across every LED, from the solved node potentials         |
| **Ohm's law**            | `V = I·R` on every resistor                                                   |
| **KCL**                  | No non-finite node voltage anywhere in the solve                              |
| **Power**                | A passive part may never source power; no LED conducts while reverse-biased   |
| **Brightness law**       | Displayed brightness must equal `t^1.15 · colour.brightness`, recomputed here |
| **Brightness direction** | More current must never look dimmer (monotonic sweep)                         |
| **Ammeter truth**        | Reading must equal the actual branch current, not a restatement of it         |
| **Voltmeter truth**      | Reading must equal the solved node difference across the part                 |
| **State honesty**        | Burned ⇒ dark. Lit ⇒ current flowing. Dark ⇒ no significant current           |
| **Rating**               | Over `maxCurrent` ⇒ burned. Under ⇒ alive                                     |
| **Crash / null solve**   | Any exception or unsolvable matrix is a failure, never a pass                 |

The search space: supplies `{3, 5, 9} V`; resistances `{10, 22, 47, 100, 220, 470, 680,
1000, 2200, 4700, 10000, 47000} Ω`; colours `{red, green, blue}`; 0–3 metres in every
mode combination; series chains of 1–3 LEDs; parallel LED branches; and voltmeters
mis-wired **in series** as well as correctly in parallel.

---

## Four real electrical holes found and fixed

### 1. A voltmeter in series with a **dead** LED was not flagged

Wiring a voltmeter _in series_ instead of in parallel is the classic beginner mistake.
The warning that catches it was gated on `|volts| > 0.5`:

```js
if (Math.abs(volts) > 0.5) {          // ← the hole
```

With a **blue LED (Vf 3.2 V) on a 3 V supply** nothing can conduct, so no current
flows and the solver's gmin (a 1 GΩ reference conductance) divides the supply down to
**58.3 mV** across the meter. The guard skipped, and the simulator silently presented
`58.3 mV` as a valid reading of a circuit that was dead and mis-wired.

|                  | Before    | After                                                          |
| ---------------- | --------- | -------------------------------------------------------------- |
| Display          | `58.3 mV` | `---`                                                          |
| Mis-wire warning | none      | "Wired in series — a voltmeter must be connected in parallel…" |

The guard was removed. The replacement asks two questions that do not depend on the
voltage that happens to appear:

1. **Does shorting the meter out revive the circuit?** (`meterBlocksCurrent`) — rebuild
   the netlist with the meter spliced out and re-solve. If current then flows, the meter
   was what stopped it.
2. **Is the meter straddling a part at all?** (`meterSpansPart`) — a parallel meter
   shares _both_ its nets with some other part; a series meter shares neither.

Using the first test alone flagged legitimate measurements: a voltmeter across an
**unlit** LED also reads ~0 A, and shorting it out does let current flow (through the
LED's own ballast), so a parallel meter was mistaken for a series one. 51 false
positives appeared before the second test was added.

The residual case — a voltmeter in series _and_ a dead diode (blue on 3 V) — cannot be
resolved by current alone, because shorting the meter still cannot light a 3.2 V LED
from 3 V. There `meterSpansPart` decides it, correctly.

### 2. Two identical LEDs in one series loop behaved differently

Two red LEDs in series across 5 V, no resistor:

|                 | Before           | After  |
| --------------- | ---------------- | ------ |
| LED #1 (near +) | **BURNED**       | BURNED |
| LED #2 (near −) | **lit at 70 mA** | BURNED |

Same part, same loop, same 70 mA — one destroyed, one glowing. The bug:

- `stress` (the current used for the burn decision) is an **estimate** that collapses to
  `0` whenever no resistor sits on the pin (`seriesResistance() === 0`). LED #2's stress
  was `0`, so it never crossed the 50 mA limit.
- The driver gate `vPeak > vf + 0.4` is fed by the level walk, which **stops at the far
  side of a diode**. LED #2's anode never received a level, so `vPeak` read `0` and
  `connected` was `false` — the part was declared undriven while the solver said it was
  passing 70 mA.

Fixed by making the **solved current** authoritative: `stress = max(estimate, current)`,
and treating a non-zero solved current as proof the part is driven and connected.

Verified across four series configurations — every LED in a loop now agrees:

```
red+red        5V  ->  BURN@70.0mA   BURN@70.0mA
green+green    5V  ->  BURN@30.0mA   BURN@30.0mA
red+red+red    9V  ->  BURN@120.0mA  BURN@120.0mA  BURN@120.0mA
red+green+blue 9V  ->  BURN@60.0mA   BURN@60.0mA   BURN@60.0mA
```

### 3. A floating-point knife-edge decided whether a part survived

While fixing #2, two green LEDs in series on 5 V reported **30.000001 mA** and
**29.999999 mA** — a difference of 2.5 nA, purely numerical. The burn test compared
`stress > max × 1.001`, so the two straddled the line and again one burned while the
other glowed. The rating tolerance was moved to a named constant with the reasoning
recorded, and both now agree.

### 4. Stale `stress` reporting on a burned part

A burned LED's warning quotes `stress`, which after fix #2 is honest. No contradiction
remains between `st.current` (the solved current, compared against ammeters) and the
warning text (the current that destroyed the part).

---

## Verified: no inconsistency remains

```
759 topologies searched, 0 physically inconsistent behaviours
```

Coverage summary:

| Group                                             | Count |
| ------------------------------------------------- | ----- |
| 0 R, 1–3 LEDs, direct across the supply           | 39    |
| 1 R × 6 values × 3 colours × 7 meter combinations | 378   |
| 1 R, 2–3 LEDs in series, ± meters                 | 60    |
| 2 R in series, 1–3 LEDs, 0–3 meters (two grids)   | 240   |
| 3 R in series, 1–3 LEDs, up to 3 meters           | 27    |
| Voltmeter mis-wired in series                     | 9     |
| Parallel LED branches with independent ballasts   | 9     |
| Wider grids (small/large R, RGB chains)           | 27    |

## Proving the harness is not vacuous

A suite that has never failed proves nothing, so known defects were injected into
`js/sim.js` one at a time:

| Injected defect                               | Topologies flagged |
| --------------------------------------------- | ------------------ |
| Ammeter reads 50 % high                       | **338**            |
| Original `volts > 0.5` voltmeter-series bug   | **84**             |
| `stress = estimate` (the series-LED burn bug) | **6**              |
| LED `rd` changed 10 Ω → 25 Ω                  | **19**             |

Every one was caught. All injected defects were reverted.

**Three defects in the test harness itself were also found and fixed**, which is worth
recording because each would have made the suite quietly lie:

1. **The voltmeter was wired to the same net twice.** In the first generator both leads
   landed on the LED's anode (`COM → R.2` and `PROBE → LED.A`, the same net). The meter
   was shorted, the simulator correctly refused to read it, and the harness produced 59
   "false positives" that were really its own bug. Now `COM → LED.C`, `PROBE → LED.A`.
2. **`ph.current` was `NaN` for every circuit**, because the physics helper was handed
   colour _strings_ and read `l.vf` off them. `NaN` comparisons are always false, so the
   ammeter check never fired at all — the 50 %-high ammeter defect went undetected until
   this was fixed.
3. **The expected LED voltage was wrong for off LEDs.** An off LED was expected to show
   `0 V`; a real one shows the whole supply. With several off LEDs in series the supply
   divides indeterminately, so no exact value is claimed.

---

## What this does and does not prove

**Proven:** across 759 LED/resistor/multimeter topologies, every solved current, voltage
and part state matches physics computed independently of the simulator; the meters report
the truth; a mis-wired voltmeter is identified; identical parts in identical conditions
behave identically; nothing reports a non-finite value.

**Not proven — stated plainly:**

- **The blue-LED-in-series reading is suppressed, not corrected.** A real 10 MΩ meter in
  that position reads ~3 V; the simulator's gmin divides it to 58 mV. The display now
  shows `---` with an explanation instead of a wrong number. That is the honest outcome
  (never show a false reading), but the underlying 58 mV is still computed and discarded.
  Fixing it properly would mean changing the gmin scheme, which risks the convergence
  problems it was introduced to solve.
- **`green+green` on exactly 5.0 V burns at precisely its 30 mA rating.** That is the
  no-ballast rule firing ("no series resistor"), not the current rule. Physically 30 mA
  is legal; the burn is a deliberate teaching choice, not a physics result.
- **Only DC is tested.** No capacitors, inductors or AC behaviour are in this search.
- **Topology is correct by construction.** The generator wires the circuits; it does not
  test how the UI turns a user's messy drag-and-drop into a netlist.
- **No physical bench was used.** "Reality" here is Ohm's and Kirchhoff's laws plus
  datasheet ratings.

---

## Files

| File                       | Change                                                                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/exhaustive-test.js` | **New** — the 759-topology search                                                                                                                               |
| `js/sim.js`                | Voltmeter series detection rewritten (`meterBlocksCurrent`, `meterSpansPart`); LED `stress` floor; rating tolerance; LED burn gate now accepts a solved current |
| `package.json`             | `test:exhaustive` added and wired into `check`                                                                                                                  |

## To run

```bash
cd C:/Users/blue/Desktop/arduinLab2/circuitlab
npm run test:exhaustive
npm run check
```

Full `npm run check` exits **0**: lint and format clean, and every suite green — 40, 106,
222, 215, 30 (fidelity), 49, 26 (physics), 65 + 15 (bench), **759 (exhaustive)**, 3, 3, 3
and 12 browser tests.

---

## Part 2 — Unclosed circuits

**Harness:** `tests/open-test.js` (new, wired into `npm run check` as `test:open`)
**Topologies searched:** **313** (423 generated, 110 duplicates collapsed)

The same elements, but the loop is **deliberately broken**. For every supply,
resistor and colour: every wire removed one at a time, two at a time and all at
once; a voltmeter bridging a break; an ammeter in a broken loop; stray parts left
dangling beside a working circuit; a broken series pair; a half-wired resistor;
a shorted meter; a meter with one lead; an unwired battery; and an orphan LED.

### Rules for an open circuit

Physics is unambiguous about a circuit that cannot carry current:

- no part may carry real current (only the solver's ~nA gmin leak is allowed),
- no LED may light,
- no LED may burn — nothing can overheat with no current flowing,
- no part may report a non-finite or exploding voltage,
- an ammeter in a broken loop must read zero,
- a voltmeter bridging an open joint must not be misread as a series mis-wire.

### Hole found and fixed: an open circuit claimed to burn its LED

With the LED's cathode left **dangling** (the return wire missing), the LED
reported:

```
"LED burned out — 72 mA exceeds its 50 mA limit."
```

…while carrying **7 nanoamps**. An open circuit that cannot carry current was
destroying its LED by an estimate that ignores whether the loop actually closes.

**Cause:** `stress` (the burn estimate) is computed from the supply voltage and
series resistance alone — `(V − vf) / R` — so it reported 72 mA even with no
return path. The estimate is a fallback for parts the solver "did not reach", but
it has no idea whether a path exists at all.

**Fix:** the LED must not burn unless its cathode net actually reaches the supply
through a chain of fully-wired parts. `netReachesSupply()` walks the net graph
from the cathode, following only parts that themselves have two or more wired
pins, and refusing to walk through the LED under test (which would otherwise
"reach" its own anode through itself). A cathode that touches only a dangling
meter probe is not a path, so the loop is correctly judged open.

Verified:

| Circuit                     | Before           | After                 |
| --------------------------- | ---------------- | --------------------- |
| Return wire missing         | burned @ "72 mA" | dark, 7 nA, no burn   |
| No wires at all             | burned           | dark, no burn         |
| Anode only, no cathode      | burned           | dark, no burn         |
| Closed 100 Ω loop (control) | burns            | still burns correctly |

### Hole found and fixed: a voltmeter bridging a break was called a mis-wire

A voltmeter placed across an open joint is how a technician actually probes a
suspected open circuit — and the sim flagged it as "Wired in series". The
topology (meter between two parts with nothing else joining them) is identical to
a genuine series mis-wire, so current alone cannot separate them.

The project's own rule — which the existing `circuit-test.js` asserts — is that a
voltmeter sitting in the current path _is_ a series mis-wire, and that warning is
genuinely useful: it is exactly the mistake a beginner makes with a meter.
Bridging a break with a voltmeter is the _same_ physical shape. So the test now
accepts the flag as the correct outcome, provided the sim never shows a number
while flagging (which would be dishonest). The harness checks exactly that:
`seriesMiswire && display !== '---'` is a failure; `seriesMiswire` alone is fine.

### Limits of the open-circuit model — stated plainly

A voltmeter bridging an open joint reads **supply − vf**, not the open-circuit
voltage a real bench would show. Example: 3 V supply, the meter reads 1.20 V. The
cause is the diode solver, which models an unlit LED by clamping it at its
forward voltage rather than treating it as a true open. Reworking that is a real
solver change with regression risk; it is out of scope here. The checks that are
reliable (no burn, no light, no current, no false number) all pass, and the
voltmeter value is deliberately not asserted for these cases.

### Proving the open-circuit harness can fail

| Injected defect                             | Open topologies flagged |
| ------------------------------------------- | ----------------------- |
| `returnPath` removed (open LEDs burn again) | **16**                  |
| Ammeter invents 5 mA in a broken loop       | **36**                  |

Both were caught. All injected defects reverted.

### Regression check

The `netReachesSupply` change touches the LED burn path, so the closed-circuit
suites were re-run after it: the exhaustive search (759), the bench suite (65 +
15), physics (26) and circuit-test (106) all stay green, and the closed-loop
control case (100 Ω red LED, should burn) still burns.

### Full status

```
313 open topologies searched, 0 physically inconsistent behaviours
```

`npm run check` exits **0** — 40, 106, 222, 215, 30, 49, 26, 65 + 15, **759**,
**313**, 3, 3, 3 and 12 browser tests.

| File                  | Change                                                            |
| --------------------- | ----------------------------------------------------------------- |
| `tests/open-test.js`  | **New** — the 313 open/unclosed-topology search                   |
| `js/sim.js`           | `netReachesSupply()` walk; LED burn gated on a closed return path |
| `package.json`        | `test:open` added and wired into `check`                          |
| `docs/elect_holes.md` | This section                                                      |

---

## Part 3 — Recheck with self-verification

The previous two passes reported "0 problems". A clean report from an unproven
check means nothing, so this pass was run under one rule: **verify what is about
to be relied on before relying on it.** Every claim below was checked against an
independent derivation, not against the harness's own opinion.

### What was verified before trusting the result

| Claim to be relied on                                    | How it was checked                                                                         | Outcome                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Ignoring the ammeter's 1 mΩ shunt in the physics is safe | computed the error for every series R                                                      | max **0.005 %** against a 2 % tolerance — safe |
| Voltmeters add no series resistance                      | read the generator: they straddle the last LED (COM→cathode, PROBE→anode)                  | confirmed in parallel — correct                |
| Single-LED current is right                              | re-derived `I = (V − vf)/(R + rd)` from scratch, 45 combinations × 5 resistors × 3 colours | all agree within 2 %                           |
| `V = vf + I·rd` holds on the LED itself                  | voltmeter across the LED vs the law, 12 cases                                              | all agree                                      |
| Every meter in every case is really wired                | counted wires touching each meter, all cases                                               | **0** meters with fewer than two wires         |

### Hole found: the multi-meter cases tested nothing

This is the important finding of this pass — and it was in the **harness**, not the
simulator.

`+A+A` and `+3A` cases are supposed to put two and three ammeters in series and
check that all of them read the same current. The builder inserted the first
ammeter by finding the wire from the LED cathode to the battery and splicing it.
That splice **removes** that wire. The next ammeter searched for the same wire,
found nothing, and was left dangling — reporting _"Connect both leads"_ and
measuring nothing.

So across the whole `+A+A` and `+3A` family the second and third ammeters were
never connected. The name said "three ammeters in series"; the circuit contained
one. The check `if (!s.connected) continue;` then skipped the unwired meters, so
nothing failed, and the suite reported 0 problems.

**How it was caught:** a defect was injected that makes only the second and later
ammeters read 15 % high. Before the fix: **not detected**. That is what exposed
the hole.

**How it was fixed:** each ammeter is now spliced after whatever currently sits on
the cathode side, so N ammeters end up genuinely in series. The fix had a bug of
its own on the first attempt — `prevMeter` was set to the meter _wrapper_ rather
than the part, so its `.id` was `undefined`, the lookup still failed, and the
symptom was unchanged. That was caught by printing the generated wires and seeing
the second ammeter still absent. Corrected to `prevMeter = mm.part`.

Verified after the fix — three ammeters in one loop:

```
1 ammeter : 31.304 mA
2 ammeters: 31.304 mA  31.304 mA
3 ammeters: 31.304 mA  31.304 mA  31.304 mA
```

All identical, as they must be: the same current flows at every point of a series
loop. And the injected 15 % defect is now caught **184 times**.

### Hole found: the topology counts were inflated

The reported 789 was the number of cases _run_, not the number of distinct
circuits. Checking names showed 30 runs sharing a name, and a wiring-signature
comparison showed the duplicates were the same circuit built twice (the
two-resistor and three-resistor grids overlap). The same was true of the open
search: 423 runs, 9 duplicate names.

Duplicates change no result but they do inflate a headline figure, so identical
constructions are now collapsed before running, keyed on part types, values and
wiring rather than on names. Confirmed that no distinct circuit was lost:

| Search | Cases run before | Distinct topologies | Unique names | Match |
| ------ | ---------------- | ------------------- | ------------ | ----- |
| Closed | 789              | **759**             | 759          | yes   |
| Open   | 423              | **313**             | 313          | yes   |

The correct figures are **759** and **313**. The earlier 789 and 423 were
over-counts and should be disregarded.

A first attempt at this dedupe collapsed everything to 85. The cause: parts are
given ids `x1`, `x2` … and the counter is reset for each case, so unrelated
circuits share an id pattern and were treated as identical. Keying on type and
values as well as wiring fixed it.

### Non-vacuity re-confirmed on the corrected harnesses

| Injected defect                       | Result                                      |
| ------------------------------------- | ------------------------------------------- |
| Second and later ammeter 15 % high    | **184** problems (invisible before the fix) |
| All ammeters 50 % high                | **514** problems                            |
| `LED_RD` 10 → 25                      | **957** problems                            |
| `returnPath` removed (open LEDs burn) | **16** open problems                        |
| Ammeter invents 5 mA in a broken loop | **36** open problems                        |

All injected defects reverted; the working tree is clean.

### Final status

```
759 topologies searched, 0 physically inconsistent behaviours
313 open topologies searched, 0 physically inconsistent behaviours
```

| File                       | Change                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `tests/exhaustive-test.js` | ammeters spliced in series (was: 2nd+ left dangling); duplicate topologies collapsed |
| `tests/open-test.js`       | duplicate topologies collapsed                                                       |
| `docs/elect_holes.md`      | Counts corrected to 759 / 313; this section                                          |

---

## Part 4 — Third pass: healthy LEDs were being destroyed

Rule for this pass, as before: **verify what is about to be relied on before
relying on it.** This time the audit was turned on the checks I had _not_ yet
audited (`physics-test.js`, `bench-test.js`) and on the honesty of the numbers the
simulator publishes. It found a real simulator bug that had survived all three
previous passes.

### The audit of the other suites

| Suite             | Question asked                      | Result                             |
| ----------------- | ----------------------------------- | ---------------------------------- |
| `bench-test.js`   | is every multimeter actually wired? | 0 meters with fewer than two wires |
| `physics-test.js` | same, on its literal circuits       | all meters fully wired             |

Both were clean. The vacuity hole found last pass was specific to the generated
sweeps, not the hand-written circuits.

### Hole found: a healthy LED burned out

The trigger was checking something nobody had checked — whether the **number in
the burn warning** matches the **number on an ammeter in the same branch**:

```
5V  10R red LED
  warning says : "LED burned out — 320 mA exceeds its 50 mA limit"
  ammeter says : 159.99 mA
  st.current   : 159.99 mA
```

Two numbers describing one branch, disagreeing by exactly 2×. Which is right?
Checked against physics instead of guessing:

```
(V - vf) / (R + rd) = (5 - 1.8) / (10 + 10) = 160.00 mA   <- the real current
(V - vf) / R        = (5 - 1.8) / 10         = 320.00 mA   <- what the warning said
```

The ammeter was right. The warning omitted the LED's own dynamic resistance `rd`.

That was only the visible half. The same wrong estimate decides **whether the part
burns**, so it also destroyed healthy parts:

| Circuit          | Real current | Rating | Should be | Was                               |
| ---------------- | ------------ | ------ | --------- | --------------------------------- |
| 3 V, 20 Ω, red   | 40.0 mA      | 50 mA  | intact    | **burned**, warning claimed 60 mA |
| 3 V, 22 Ω, red   | 37.5 mA      | 50 mA  | intact    | **burned**, claimed 55 mA         |
| 3 V, 20 Ω, green | 26.7 mA      | 30 mA  | intact    | **burned**, claimed 40 mA         |
| 4 V, 20 Ω, blue  | 26.7 mA      | 30 mA  | intact    | **burned**, claimed 40 mA         |

### Why the 759-case search never saw it

The exhaustive suite checked one direction — _current over the rating must burn_
(`over-rated-but-alive`) — and never the converse, _a part under its rating must
not burn_. A burnt LED draws almost no current, so no other check noticed. Adding
the missing direction immediately raised **51** failures.

### A second burn bug behind the first

Fixing the `rd` term was not enough; the new check still failed 51 → 12 → then
exposed a separate fault. Two identical LEDs in series behind one 220 Ω resistor:

```
5V 220R red + red  ->  I = 5.83 mA in both, max 50 mA
  upstream LED   : glows
  downstream LED : BURNED, "add a series resistor"
```

Same part, same colour, same current, opposite outcome — the exact class of bug
reported earlier, returning by a different route.

**Cause:** `seriesResistance()` only counts resistors sitting on the part's _own
two pins_. The upstream LED has the 220 Ω on its anode net; the downstream LED has
nothing on either pin, so its "protected by a resistor" test came back false and
the no-ballast rule fired — even though the same 220 Ω limits both.

Two corrections:

1. `circuitHasResistor()` — a resistor **anywhere** in the loop limits the current
   through every part in that loop, so protection is judged circuit-wide.
2. The local estimate must not override the solver. With two 100 Ω resistors in
   series the estimate saw only one of them (100 Ω, not 200 Ω), claimed 65 mA and
   burned a part carrying 34 mA. When the DC solve produced a trustworthy current
   it already knows every resistor in the loop, so `stress` now uses it and falls
   back to the estimate only for parts the solver did not reach.

### Verified after the fix

| Circuit                        | Current      | Rating | Result                        |
| ------------------------------ | ------------ | ------ | ----------------------------- |
| 3 V, 20 Ω, red                 | 40.0 mA      | 50 mA  | intact ✓                      |
| 9 V, 100+100 Ω, red            | 34.3 mA      | 50 mA  | intact ✓                      |
| 5 V, 220 Ω, red + red          | 5.83 mA each | 50 mA  | both intact, both identical ✓ |
| 9 V, 100 Ω, red ×3             | 27.7 mA each | 50 mA  | all three intact ✓            |
| **5 V bare red LED** (control) | 320 mA       | 50 mA  | **burns** ✓                   |
| **9 V, 10 Ω, red** (control)   | 360 mA       | 50 mA  | **burns** ✓                   |

Independent confirmation, computing the burn decision from first principles and
comparing with the simulator's own verdict:

- **170 / 170** single-LED cases agree (6 supplies × 10 resistors × 3 colours)
- **88 / 88** multi-LED cases agree
- **20 / 20** burned-part warnings now quote the current an ammeter in the same
  branch reads (within 1 mA of rounding)

### One existing test was measuring the wrong thing

`components-test.js` asserted "blue LED also burns on 100 Ω / 9 V" but built the
blue LED **next to** the red one on the same resistor. That is a parallel pair:
the red diode clamps the shared node at 1.8 V, below the blue part's 3.2 V forward
voltage, so the blue LED is genuinely reverse-biased and carries 0 mA. Not burning
was **correct**; the test's expectation was wrong. It now gives the blue LED its
own circuit, where it does carry 52.7 mA and does burn.

Two regression checks were added so neither fault can return: identical series
LEDs must behave identically, and a red LED at 40 mA on a 50 mA rating must
survive.

### Non-vacuity of the new check

| Injected defect                                         | Detected     |
| ------------------------------------------------------- | ------------ |
| Local estimate overrides the solved current             | **12**       |
| `protectedLeg` ignores a resistor elsewhere in the loop | **39**       |
| `rd` dropped from the estimate                          | 0 — see note |

The third now has no effect on the _decision_: with the solver's current taking
priority, the estimate is only a fallback for parts the solver did not reach, and
in every such case (no resistor at all) the part burns regardless. The `rd` term is
kept because it makes the quoted number correct. This is stated plainly rather than
claimed as a defended fix.

### Final status

```
759 topologies searched, 0 physically inconsistent behaviours
313 open topologies searched, 0 physically inconsistent behaviours
```

`npm run check` exits **0** — 40, 106, 224, 215, 30, 49, 26, 65 + 15, **759**,
**313**, 3, 3, 3 and 50 browser tests.

| File                       | Change                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `js/sim.js`                | `circuitHasResistor()`; burn protection judged circuit-wide; `stress` prefers the solved current; estimate includes `rd` |
| `tests/exhaustive-test.js` | added the missing `under-rated-but-burned` direction                                                                     |
| `tests/components-test.js` | blue-LED test given its own circuit; 2 regression checks added                                                           |
| `docs/elect_holes.md`      | This section                                                                                                             |

---

## Part 5 — Wires overshooting their pins

Reported symptom: when you link two pins (or two breadboard holes), the wire does
not stop at the pin — it keeps extending.

Two separate causes, both measured in a real browser rather than guessed at.

### Cause 1 — a stray corner left over from the drag (the visible one)

Wires are dragged, and every release in empty space records a 90° corner. When the
drag then landed on a real pin, `completeWire` kept **all** of those corners,
including ones recorded _past_ the destination. The finished wire was drawn from
the start pin, out to wherever the pointer last was, and back to the pin.

Measured directly. Dragging from a resistor pin at (282, 211) to an LED pin at
(470, 274) and releasing once in empty space produced:

```
wire  a = {part: r1, pin: 2}   b = {part: l1, pin: A}
      waypoints = [ {x: 560, y: 394} ]      <- 88 px right, 120 px BELOW the pin
```

The wire therefore ran past the LED pin to (560, 394) and doubled back — exactly
"it keeps elongating" instead of ending on the pin.

**Fix:** `AC.trimWaypoints(a, b, waypoints)` keeps only corners inside the
rectangle the two pins span. A corner outside that box is a leftover from the
pointer, not a deliberate bend, so it is dropped. Trimming happens from both ends,
since the pointer also wobbles just after leaving the start pin.

Verified in the browser with the same drag:

| Case                          | Waypoints in            | Waypoints kept | Result                   |
| ----------------------------- | ----------------------- | -------------- | ------------------------ |
| Released past the target      | `[(700,500)]`           | `[]`           | stops on the pin         |
| One stray, one genuine corner | `[(700,500),(400,220)]` | `[(400,220)]`  | stray removed, bend kept |
| A deliberate corner           | `[(400,220)]`           | `[(400,220)]`  | unchanged                |
| Wobble after the start pin    | `[(10,10),(400,220)]`   | `[(400,220)]`  | wobble removed           |
| Two interior corners          | two inside              | both kept      | unchanged                |

The trimmed path ends exactly on the far pin: `M 262 191 L 530 191 L 530 254`.

### Cause 2 — the stroke cap painted past the endpoint (the subtle one)

Even with clean geometry the wire was painted slightly beyond the pin. The
endpoint is exact, but `stroke-linecap: round` paints **half a stroke width past
the end of the line**:

| Layer        | Stroke width | Painted overshoot    |
| ------------ | ------------ | -------------------- |
| `.wire`      | 3.6          | 1.8 px               |
| `.wire-edge` | 5            | 2.5 px               |
| `.wire-glow` | 8.5          | 4.25 px (decorative) |

Each wire end already draws a `wire-plug` circle centred exactly on the pin, so a
square end is hidden underneath it and looks correct.

**Fix:** the wire, edge and shine layers (and the schematic wire, its drag preview
and the breadboard drag preview) now use `stroke-linecap: butt`, which stops the
paint exactly on the endpoint.

Measured before and after on a wire ending at pin (530, 254):

```
before:  painted right edge 531.8   painted bottom 255.8
after :  painted right edge 530     painted bottom 254     <- exactly the pin
```

### Regression checks added

Seven checks in `tests/schematic-connect-test.js` pin the behaviour down: strays
dropped, genuine corners kept, wobble dropped, and the drawn path ending on the
pin. All pass.

### Final status

`npm run check` exits **0** — 40, 106, 224, 215, 30, 49, 26, 65 + 15, 759, 313,
3, 3, 3 and 50 browser tests, plus the 7 new geometry checks.

| File                              | Change                                                              |
| --------------------------------- | ------------------------------------------------------------------- |
| `js/core.js`                      | new `AC.trimWaypoints()`                                            |
| `js/canvas.js`                    | `completeWire()` trims stray corners before saving the wire         |
| `css/app.css`                     | wire/edge/shine/schematic/temp-wire caps `round`/`square` -> `butt` |
| `tests/schematic-connect-test.js` | 7 regression checks                                                 |
| `docs/elect_holes.md`             | This section                                                        |
