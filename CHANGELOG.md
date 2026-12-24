# Changelog

## Unreleased

### Changed

- **Wires are now direct lines, like Tinkercad.** Every leg of a wire is the straight
  line between the two points that define it - a pin and a click, or two clicks - so a
  wire passes through exactly the corners you placed and can run diagonally. Before, the
  router forced a 90° elbow into every pair of points, which meant one click produced two
  bends and the wire never looked like the path it was dragged along. The right-angle
  router is not gone: **Shape → Right angles** in a wire's properties puts a single wire
  back on elbows, with the 8-pixel minimum turn gap, and **Direct lines** returns it. Old
  saved projects open with direct lines.
- **A part body outranks a wire that crosses it.** Straight wires can pass over a part,
  and a click there was selecting the wire instead of the part underneath. The part wins
  now; the wire stays selectable anywhere along its free length.

### Fixed

- **The Arduino Uno was a brighter teal than it should be.** Its baked artwork had drifted
  to the newer `#0F7391` PCB fill, which reads as bright turquoise on screen next to the
  other breadboard parts. The board now uses the original dark petrol blue `#014C77` and the
  matching shadow group, so it looks like it did before. Only the Arduino changed: every
  other part's artwork entry is byte-identical, and the source SVG's PCB fills were
  recoloured too so a rebuild cannot silently bring the bright teal back.
- **The battery's voltage value sat on the orange top band, over the − and + marks.** It
  is now printed on the black body of the cell, below the terminals and above the charge
  bar, so the number and the polarity marks cannot collide.
- **A second Arduino board was electrically dead but reported `0.0 V` as if that were a
  measurement.** The netlist kept only the first Uno in the project (`find` rather than
  `filter`), and the emulated 5 V rail and pin drivers were written for that one board, so
  every additional board's 5 V and GND pins sat at 0 V and its pins never followed the
  sketch. A voltmeter on the second board showed a confident zero with no warning. Every
  board is now powered and driven by the sketch in its own right, so rails read 5 V and
  `digitalWrite` reaches every board. Faults (a pin over its 40 mA limit, a shorted power
  rail) are still diagnosed on the first board only, because the load measurement is taken
  from that board's nets; a fault injected into a later board is not reported. A single
  board behaves exactly as before.
- **Choosing a wire colour was trial and error.** The palette - **A second Arduino board was electrically dead but reported `0.0 V` as if that were a
  measurement.** The netlist kept only the first Uno in the project (`find` rather than
  `filter`), and the emulated 5 V rail and pin drivers were written for that one board, so
  every additional board's 5 V and GND pins sat at 0 V and its pins never followed the
  sketch. A voltmeter on the second board showed a confident zero with no warning. Every
  board is now powered and driven by the sketch in its own right, so rails read 5 V and
  `digitalWrite` reaches every board. Faults (a pin over its 40 mA limit, a shorted power
  rail) are still diagnosed on the first board only, because the load measurement is taken
  from that board's nets; a fault injected into a later board is not reported. A single
  board behaves exactly as before.
- **Choosing a wire colour was trial and error.** The palette was a row of twelve 23 px
  unlabelled dots, so the only way to find out what a dot was, was to click it, look at the
  wire, and try the next one. It is now a grid of named chips (Auto, Red, Black, Blue, Green,
  Yellow, Orange, Purple, Cyan, Brown, White) with a visible custom colour well and a hex
  box that can be typed into. A half-typed hex is ignored rather than snapping the wire to
  black mid-keystroke.
- **Wire thickness can be set from a slider.** Properties for a selected wire now has a
  Thickness control from 0.5x to 2.5x, labelled in words (Thin, Normal, Thick) because a bare
  multiplier says nothing. A wire is drawn as six stacked layers -- shadow, glow, edge, line,
  shine and the end plugs -- so all of them scale from one shared value rather than being set
  individually; otherwise a thick wire would end up a fat line with a hairline highlight and
  undersized ends. Wires saved before this change have no stored thickness and render at
  exactly their old weight.
- **Right-click did not cancel a wire that was being drawn.** The button was ignored outright
  and the browser menu suppressed, so two quick right-clicks left a half-drawn wire live and
  following the pointer, with no obvious way out except Escape or clicking the first pin
  again. Right-click now cancels the connection and discards the corners collected so far.

- **Double-click did nothing on a part's body.** The quick-edit handler looked for
  `data-part`, which is only set on the small pin circles (~7 px across); the part's body
  group carries `data-id`. A double-click in the middle of a resistor therefore found a pin
  or nothing and the popover never opened — the feature only worked when invoked
  programmatically. Both attributes are now accepted. Covered by a test that performs a real
  mouse double-click on the body of a resistor, an LED and a battery.
- **Flaky `visual: examples modal` screenshot test.** The shot raced the entry animation and
  the web-font load: the modal measured 766 px as it became visible and 774 px once fonts
  swapped in, so captures depended on timing and failed intermittently — on builds that did
  not contain the change under test as well. The spec now awaits `document.fonts.ready` and
  polls until the layout has been stable for several frames before every screenshot.

### Changed

- **The 9 V battery has been redrawn.** The old artwork was Fritzing's small block with the
  two leads squeezed onto the right-hand edge, 10 px apart, so the polarity was guesswork and
  the wires appeared to hang off nothing. It is now the PP3 block from the reference battery
  artwork, with enlarged **−** and **+** marks printed on the two snap contacts at the top and
  no dangling leads: a wire lands on the contact it is meant to, and the polarity is readable
  without hovering. The part is 219×411, which puts a real 9 V cell in proportion with the
  590×420 Uno, and its voltage label and charge bar moved onto the new body. The AC source was
  scaled uniformly (to 275×411) in the same change, because it must not be the smaller of the
  two sources. Physics is untouched: the pins carry the same `+` and `−` terminal ids, so
  every existing circuit keeps its connections and only the geometry moves. Artwork credit:
  derived from Fritzing's `Battery_block_9V82.svg` (CC BY-SA 3.0), marks enlarged.

### Fixed

- **Wires formed T and rotated-T shapes.** Each leg drew its own bend on whichever axis it
  preferred, so two neighbouring legs could run along the same axis in opposite directions:
  the wire climbed to a corner and came straight back down past it. The route is now built as
  a chain — the axis used to arrive at a point forces the axis used to leave it — so no axis
  is ever retraced and every point that was clicked becomes a real corner. Wires stay
  horizontal/vertical throughout. Verified over 4000 randomised routes (no diagonals, no
  reversals, every point visited) and by a mutation test that reintroduces the isolated
  per-leg bend.
- **A wire corner could flip to the opposite side of where it was dragged.** The side of
  the bend was guessed from whichever axis happened to be longer, and geometry cannot tell
  "right then down" from "down then right" — both end at the same point. Each corner now
  records the axis the user was dragging along when they placed it, so the bend stays on
  the side it was drawn and a finished line never re-routes itself.
- **Clicking empty space mid-wire dropped the corner.** With a connection open, an empty
  click started a canvas pan instead of placing a 90° corner, so the wire jumped straight to
  the next pin. An empty click now adds the corner and keeps the wire live.

### Changed

- **A fitted circuit now opens at 50 % instead of up to 125 %.** The old fit let a small
  circuit fill the screen edge to edge, which left no room to see the build as a whole. The
  new value is a CAP on the fit rather than a fixed zoom, so a circuit too large for the
  window still shrinks below 50 % and stays fully visible; manual zoom in and out are
  unchanged and still reach 250 %.
- **The AC voltage source is drawn as a signal generator, shaded as a solid object.**
  Realism here comes from how light behaves on a plastic case rather than from extra detail:
  the case runs light-to-dark down its face with a rim light along the top edge, the front
  panel is recessed behind a bevel, a specular streak glosses the upper-left shoulder, the
  screen sits in its own recess with a warm glow and a glass reflection over it, a cast
  shadow lifts the unit off the board, and the knob is a cylinder lit from the upper left
  with a rim light on its shadow side. The bottom controls are a red (+) and black (−)
  binding post with the knob centred between them, spaced so nothing overlaps. The live peak
  voltage and frequency print on the display ("5 V · 50 Hz") and update as soon as the
  value is edited, without pressing Run. The electrical model, pins and props are untouched
  -- the pins stay exactly at (8, 40) and (72, 40), which a regression test now guards.
- **The fitted view snaps to whole pixels.** At 50 % a part edge landed on a half-pixel
  (x = 462.5, width 296.767), so the browser anti-aliased the Arduino's edges slightly
  differently from run to run. That was invisible but made the main-view screenshot test
  flaky. Rounding the centre shift puts every edge back on a pixel boundary, which makes the
  render deterministic and the screenshot stable.
- **A wire now keeps the path it was drawn along.** Clicking a corner bent the wire twice:
  the click was treated as a point the wire had to reach, and the renderer then invented its
  own elbow for it, so the line bulged away from the corner that was actually placed. Each
  pair of consecutive points now gets exactly one elbow, chosen so the wire arrives on one
  axis and leaves on the other, and the choice is chained from corner to corner so no run is
  ever retraced. A single click costs a single corner.
- **Every corner you click survives to the finished wire.** Clicking a pin to finish a
  connection ran all the corners through a cleanup meant only to discard the stray corner
  left by letting go of a drag past the destination pin. That cleanup deleted any corner
  lying past the end pin along the wire's dominant axis, so on a mostly-sideways run every
  corner below the end pin's row was thrown away and two of three deliberate corners
  vanished. Only a corner created by releasing a drag is provisional now, and only that one
  can be dropped; a corner you clicked is always kept and is always a 90-degree turn.
- **A turn cannot be made again immediately.** Two corners clicked a few pixels apart made a
  cramped staircase -- a run a few pixels long wedged between two bends -- which reads as
  noise rather than a route. A new corner is refused until the wire has moved 10 screen pixels
  away from the last one. The limit is measured on screen rather than in world units, so the
  same gesture is treated the same at every zoom level; a world-unit limit would refuse it
  when zoomed out and allow it when zoomed in. Three overlapping distance guards, all in world
  units, were replaced by this single check.
- **One turn-gap constant, set to 8 screen pixels.** The canvas guard that refuses a
  corner and the renderer that decides whether a bend is worth drawing now read the same
  value, AC.WIRE_MIN_TURN_SCREEN. They were two separate numbers before, and the tighter
  one silently won.
- **The turn gap is now measured on screen, not in world units.** 10 world units is 10 px
  at 100% zoom but only 3 px at 30%, so a wire that looked tidy when it was drawn
  looked cramped after zooming out. The router is now given the minimum converted from
  screen pixels, so two bends keep the same visible distance apart at every zoom.
- **A leg that doubles back on itself is removed.** Straightening a too-short leg could
  leave the wire arriving at a corner and leaving back along the same line, drawing a
  spur. Consecutive collinear legs that run in opposite directions are now merged.
- **The last leg always lands on its pin.** Straightening moves the corner it would have
  drawn, which is fine part-way along a wire but not at the end: the wire would stop
  short of the pin while still counting as connected. Found by fuzzing 6000 routes.
- **The 9V battery keeps its original artwork.** A redraw with a marked + and - panel was
  built and shipped briefly, then reverted at the user's request after eight alternatives
  were previewed in battery-appearance-options.html. The imported Fritzing drawing is the
  appearance the user wants, so draw() and update() are back to the original code, gauge
  track width included. The preview file is kept as a record of the options considered.
- **The AC source is now the same size as the battery** (146x218, was 80x80, roughly a
  third of the battery height). Redrawn at the larger size with the screen, waveform,
  rating readout, knob and colour-coded binding posts laid out on the bigger panel.
- **Wires can be recoloured and resized from the double-click panel**, not just the
  Properties tab: named colour chips plus a thickness slider, both applying live.
- **The router no longer invents cramped bends.** A leg that was only a few units off an
  axis, such as 4.66 across and 29 down, was split into two runs with a corner at each end --
  two 90-degree turns almost on top of each other, which read as a messy kink. The worst
  offender was a saved battery-to-LED circuit with six of them in one wire. A bend is now
  only drawn if it leaves at least 10 units of wire on both sides; a leg too narrow to bend
  is straightened instead. The circuit's own saved corners were all further apart than that,
  so none of them were dropped.
- **A corner dragged out from a pin no longer leaves a 1 px step.** Dragging lands the
  pointer a pixel or so off the pin's exact row, and keeping that offset put a visible jog in
  a run meant to be straight. A corner within a pixel of the axis already in play is snapped
  onto it; a deliberate diagonal corner is left exactly where it was placed.
- **The multimeter is drawn as a real hand-held meter.** It now has a dark rubber boot with
  rounded corners, a yellow body inset into it with a moulded shoulder, a recessed LCD with
  a dark bezel, glass gradient and screen sheen, a rotary knob with grip rings and detent
  ticks, rubber-shrouded COM and VΩA jacks, and coloured probe leads. The reading, unit, mode
  label, dial angle and overload colour still come from the same `data-role` nodes, so the
  measurement path is unchanged.

### Added

- **Zoom and artwork regression tests** (`tests/e2e/zoom-and-artwork.spec.js`): a fitted
  circuit opens at no more than 50 %, manual zoom still goes past it, the AC source prints
  its rating before the circuit is ever run, and the multimeter keeps its reading and swings
  its dial when the mode changes.

- **Clear board button.** A bin icon at the right of the zoom controls removes every part and
  every wire, leaving a genuinely empty canvas. It is also in the hamburger menu under
  "Circuit" and in the Project menu. Unlike "New project", which rebuilds the starter (an
  Uno, a breadboard and the four power jumpers), clearing keeps the project name and the
  code but empties the board, so it suits building a circuit from nothing. The snapshot is
  taken _before_ the parts are removed, so Ctrl+Z restores the whole circuit; the
  confirmation prompt only appears when there is something to lose, and pressing the button
  on an already-empty board does nothing at all. Covered by four end-to-end tests, each
  mutation-tested against a build that clears only the parts, or that loses the undo
  snapshot.

- **Wire routing regression tests** (`tests/e2e/wire-routing.spec.js`): a corner survives a
  drag-then-release, a click-then-empty-click-then-pin route keeps its bend, a completed wire
  stops following the pointer, and a corner keeps its side instead of flipping. Each was
  mutation-tested against a build with the fix reverted.

- **Tinkercad-style component settings: click a part to edit it.** Clicking a part (as
  opposed to dragging it) now opens its compact settings panel, and standard values are a
  dropdown rather than a row of chips: a resistor offers 10 Ω – 1 MΩ, a capacitor 1 µF –
  4700 µF, plus "Custom…" for anything typed by hand. The Properties panel gained the same
  dropdown so the two editors cannot drift apart. Editing still re-solves the circuit at
  once, including while the simulation is running. Dragging a part never opens the panel,
  so re-arranging a circuit stays free of popovers.

- **Quick-edit popover — double-click a part to change it in place.** A resistor value, an
  LED colour, a battery type or a capacitor's capacitance can now be changed without
  selecting the part and hunting for the Properties tab. Double-clicking a part opens a
  small popover right where you clicked, with one-click preset chips — 100 Ω / 220 Ω /
  470 Ω / 1 kΩ / 4.7 kΩ / 10 kΩ for resistors, the ten LED colours as swatches, every cell
  chemistry for batteries — plus a free-entry field. Every change applies at once and the
  circuit re-solves on its own, so the effect is visible immediately; the popover also shows
  the part's live reading. It closes on Escape, on a click outside, or via "All properties…",
  which hands over to the full Properties tab. Parts with nothing quick to offer (the board,
  the breadboard) open that tab instead of silently ignoring the double-click. The Properties
  tab is unchanged and both paths share one `setPartProp()` write function, so they can never
  disagree.

- **Battery types, with the internal resistance shown on screen.** A battery now has a
  **Battery type** property (CR2032, AAA, AA, AA ×2, C, D, PP3, Li-ion 18650, Custom). The
  type sets the nominal voltage and a fresh internal resistance from typical datasheet
  figures — 12 Ω for a CR2032, 0.2 Ω for an AA, 1.5 Ω for a PP3 — which is the number that
  decides whether a source can burn an LED or collapse into a short. That is why the same
  "3 V into two red LEDs" destroys them on AA cells (111 mA per LED) and is safe on a coin
  cell (35 mA). The properties panel now shows the derived **internal resistance** and
  **open-circuit voltage** as readouts, so the figure is visible rather than buried in
  `AC.batteryResistance()`. `AC.fmtResistance()` formats it as `12 Ω` or `350 mΩ`.
- **A `readout` hook for parts.** `def.readout(part)` returns `[{label, value}]` computed
  from the part's own settings, rendered read-only in the properties panel. The battery uses
  it; anything with a derived quantity can use it too.

### Changed

- **LED brightness now matches how a real LED actually looks.** The curve is anchored to the
  part's own ratings — the visibility floor at 0.05 mA, the **rated** current (20 mA) at 90 %
  of full, and the destruction limit at 100 % — with a compressive power law between, instead
  of anchoring full brightness at the destruction limit. Previously a correctly-driven LED at
  its rated 20 mA only reached 0.81 and never looked properly lit, so the most common correct
  circuit in the app was the one that looked dimmest. The per-colour `brightness` factor is
  now applied to the drive current rather than multiplied onto the finished level, which had
  clamped red (1.15) and white (1.25) and thrown away the top half of the curve.

### Fixed

- **A wire keeps the path the user dragged.** `AC.trimWaypoints()` discarded every corner
  outside the box spanned by the two pins, so a wire visibly routed around a part snapped
  back to a path the user never chose. Every waypoint comes from a deliberate click in empty
  space (`addWaypoint` is never called on a pointer move or release), so they are all
  intentional. The function now drops only a corner that runs _past_ the destination along the
  wire's direction of travel — the overshoot it was originally written for — and keeps every
  routing bend.
- **No `cellType` means the old behaviour.** Projects saved before battery types existed have
  no `cellType`; they keep the historical voltage-scaled resistance exactly rather than being
  given a PP3's, which would have silently changed circuits that already worked.
- **The lit-LED glow was a soft square around the part.** It was drawn as a flat-filled
  ellipse behind a `feGaussianBlur`, plus a CSS `drop-shadow` on the whole `.led-part`
  group. A `drop-shadow` follows the element's _silhouette_, and for an SVG group that is
  its rectangular bounding box — so lighting an LED painted a blurry box around it. Both
  the single-colour and RGB lamps now use layered radial gradients (a tight hot core and a
  wide soft halo) whose stops run opacity to zero at the rim, giving a smooth round falloff;
  the drop-shadow is gone.
- **A lit LED was barely distinguishable from an unlit one.** The glow group was painted
  _before_ the lamp's artwork, so the opaque body covered all but a thin rim of it — the
  light was there but almost entirely hidden. The glow is now painted on both sides of the
  body: behind it, so light spills onto the board around the part, and again over it at low
  opacity, so the epoxy lens reads as glowing from within. At full brightness the halo
  reaches about 1.5× the body size in every direction — clearly visible without becoming a
  bloom. Halo radius, core radius and hot spot all scale with drive current, so a dim LED
  reads as a dim lamp rather than a small bright one. `GLOW_SCALE` in `js/catalog.js`
  multiplies the whole effect (set to 2), so the reach can be changed in one place.

### Fixed (electronics audit, `circuitlab-electronics-audit.md`)

Every finding was traced to the design error behind it and fixed there, not at the symptom. `tests/audit-regression-test.js` asserts the violated property on several variations of each scenario.

- **A burned LED is now an open circuit (#1, N1).** The solver kept a destroyed LED in the matrix, so a "dead" LED carried 654 mA and neighbours stayed lit. Burned parts now leave the solve, and `states()` re-solves after each burn (the part closest to failure goes first, as on a bench), so currents, brightness and every meter are computed on the circuit as it now is.
- **Burn damage is history, not derived state (#2).** `rebuild()` used to wipe `burned` along with the net caches, so any dial click or property edit "repaired" the circuit. Damage now survives `rebuild()` and ends only on `reset()` (a new run), replacing the part (its colour changes) or deleting it, or an explicit `sim.repair(id)`. The Arduino `damagedPins` record follows the same rule.
- **"Wired in series" is decided from the wiring (#3, N4).** It used a counterfactual about the whole circuit ("would the supply deliver current if this meter were a wire?"), which blamed meters across a chain of parts, across dead LED branches, and meters whose neighbour was the real obstruction. A voltmeter is now in series only if no passive route joins its two probe nets; it is not flagged on a circuit that was already open elsewhere.
- **No more numerical leakage into readings (#4, N5).** The per-node 1 nS `gmin` is replaced by leakage across each diode junction plus one weak reference per floating sub-network, with scaled pivoting in the linear solver. A floating LED reads 0.0 mV (was 87 mV); a 1 MΩ resistor reads 1.00 MΩ (was 999 kΩ).
- **An ohmmeter deactivates a supply instead of deleting it (#5).** Supplies become shorts with their internal resistance kept, so a powered loop reads the same as the loop with the battery replaced by a wire.
- **Batteries have internal resistance (N2).** `AC.batteryResistance()` (1.5 Ω fresh, rising steeply as the charge falls) makes terminal voltage a function of load current, a short circuit large but finite, and a flat battery unable to light an LED. The battery reports an overload above 500 mA.
- **"Protected LED" means a resistor in the LED's own loop (#6)** (a cut test), not "a resistor exists somewhere".
- **Meters (#7, #8).** Readings carry a minus sign when the leads are swapped (`value` stays a magnitude; `signedValue` and `reversed` are new); currents below 1 mA use a µA range; every display rounds before choosing its unit, so no more `1000Ω` or `1000.0 mV`; an ammeter across a supply says so.

### Fixed (extended audit, `errors.md`)

- **"Wired in series" is decided per meter, not from the whole board (#3 / E3).** The final gate also required the _global_ supply current to be near zero, so a live branch anywhere on the board hid the warning and the same miswiring read as a valid 7.20 V measurement. A second meter could also be accepted as "the part being measured". The question is now answered from the meter's own wiring, ignoring other meters and refusing a detour through an unrelated supply rail.
- **Every resistance-mode meter is a source in every solve (#4 / E4).** Its 1 V test source used to be stamped only for its own reading, so an ohmmeter and a voltmeter in the same circuit described different worlds (1000 Ω vs 0.0 mV). All resistance-mode meters are now stamped in all solves, each through a small output resistance that is subtracted from its own reading, so a series ammeter reads ~1 mA and a parallel voltmeter reads ~1 V.
- **The ohmmeter "circuit is powered" warning needs a connected supply (E6).** It used to fire whenever any battery existed in the project, even one with no wires at all. It now requires both supply terminals to be wired and at least one reachable from a probe.
- **"No series resistor" warns, it does not destroy (E2).** Burnout used to be topological: with no resistor anywhere in the project, merely driving an LED destroyed it, so two red LEDs at 3.7 V / 5 mA or five at 9.1 V / 2 mA were destroyed. Destruction is now current-driven — only a current above the part's rating burns — while the no-resistor warning stays. A bare red LED on 9 V (~600 mA) still burns.
- **A series voltmeter above 10 V is still flagged (E9).** The warning used to disappear when the meter read more than 10 V, because the reading itself was used as the "no current" proxy.
- **Parallel batteries combine physically, order-independently (E10).** Two batteries on the same nets used to be reduced to whichever was placed first, so the same schematic gave different currents in a different order and a reversed battery was never reported. Each battery now gets its own internal node and resistance, so a fresh + flat pair shares the load, a 9 V + 3 V pair overloads both, and a reversed battery is reported as a fault.

### Fixed

- **The More and Theme topbar menus now actually appear.** A late `overflow: hidden` on `.topbar` — added so the bar can never widen the document — also clipped everything hanging below it, so both dropdowns opened into a ~3 px sliver at the bar's edge and looked dead (the three-dot button "did nothing and showed nothing"). The bar now clips horizontally only (`overflow-x: clip; overflow-y: visible`), which keeps the no-widening guarantee while letting the menus show. `tests/e2e/topbar-menus.spec.js` asserts each opened menu is a real hit target under the cursor, not merely `display: block` — the check the old `isVisible()`-based coverage missed.

### Changed (behaviour that the above deliberately changes)

- A fixed wiring no longer revives a burned LED on its own: change the LED, delete it, or press Run.
- Battery terminal voltage under load is lower than the nominal by `I × r_int` (about 47 mV at 31 mA). Open-circuit EMF at 100 % is unchanged; at 0 % it is now 65 % of nominal (was 79 %).
- Test oracles that assumed an ideal battery and a burned LED that still conducts were updated to the corrected physics.

### Changed

- **The Arduino board now uses the richer artwork palette.** The PCB is a deep navy (`#014C77`) instead of the older teal (`#0F7391`), with added board shading, a grey component family and a green power-LED glow, so the board reads much closer to a photograph of the real thing. Only the `uno` artwork string changed — the other 15 part drawings are byte-identical, and all the lighting, highlight and shadow tiers are untouched.
- **Schematic wiring is now drawn the way a schematic is read.** Several separate defects made the sheet hard to follow, and each one is fixed and measured:
  - **Every pin now has a visible stub**, so a wire joins the symbol at an obvious short lead instead of appearing to touch the outline at a random point. Verified on all 15 symbol types.
  - **Wires take direct L-shaped routes instead of global trunks.** Two-terminal nets used to be routed onto a shared trunk along the bottom of the sheet and then tapped back up, which sent wires on detours around parts; they now run pin to pin by the shortest right-angled path.
  - **Each net gets its own horizontal lane.** Every two-terminal net used to pick the same free row, so up to six different LCD signals were drawn along one identical line and read as a single connection. Each net now reserves its own row (and its own column for vertical legs); no two different nets draw the same wire any more.
  - **Parts are laid out in signal order, not alphabetically.** Ordering ran left to right from the board along the nets, so an LED no longer appears before the resistor feeding it with the wire doubling back across both symbols.
  - Symbol and pin text no longer collides with drawings or other symbols:
  - Pin names are now printed in a clear band **inside** each symbol body and never sit under a lead, a wire or the box border. The Arduino board grew a readable size with its header names (D13…D2, 5V…A5) printed just inside the header rows, and its pin text no longer runs through the leads.
  - Modules that used to show generic names (TMP36, Servo, HC-SR04, 7-segment, LCD, meter) now label their **real pins**, so a wire at `VOUT` says `VOUT`.
  - Values (220 Ω, 35 %, 24 °C…) sit below the body with a paper halo so a routed wire behind them never makes them unreadable.
  - **GND / 5V flags became real rail symbols**: a stub plus a ground or supply glyph with the name beside it, instead of a filled banner that could cover a neighbouring part. Duplicate rails are dropped when the parts are packed close together, and two flags on one small part no longer land on top of each other.
  - Symbols no longer touch: boxes have a minimum gap, and the potentiometer’s wiper, the pushbutton glyph and the multimeter readout were redrawn so nothing overlaps.

### Added

- **An exhaustive two-part sweep over the simulator** (`tools/pair-sweep.js`, run by `npm run test:pairs` as part of `npm run check`). It builds every ordered pair of part types joined by every electrically distinct pair of terminals — 5,078 circuits — plus a second wire wherever two parts have two terminals each, and inspects each one for a crash, a non-finite value anywhere in the reported state, an LED lit with no current or drawing current while dark, a brightness outside 0–1, and a supply short or reversed polarity that goes unreported.
  - Parts are reduced to one representative terminal per electrical role rather than every pin, because the Uno has 31 pins and the breadboard 420: the full terminal set is 510 terminals and 260,100 single-wire pairs before the second-wire cases are even counted. Set `FULL_PINS=1` to sweep the literal pin set instead.
  - **The sweep guards itself before reporting anything.** A sweep that finds nothing is worthless unless it can be shown to notice a fault, so it first runs probes whose answer is known: a resistor-limited LED must light without burning, a bare LED must burn, and a larger resistor must lower the current. If any fail, the report says the sweep is blind rather than claiming a clean circuit. Verified by injecting three separate defects and confirming each is caught.
  - It found the battery-straight-onto-an-LED defect below.
- **An exhaustive three-part sweep** (`tools/triple-sweep.js`, `npm run test:triples`). This is the space where real electrical defects live, because three parts is the smallest circuit that can work: a supply, a series resistance and a load. **54,984 circuits**, no electrical errors.
  - Wiring is enumerated by role pattern rather than by raw terminal combinations — the single-wire terminal space alone is 117,649 triples before a real circuit's third wire. Each type triple containing a supply is built in the shapes circuits actually take: all three in a line, two in parallel driven through the third, and each part fed from the supply's own terminals.
  - Triples with no power source (680 of them) are skipped, because a circuit with nothing to drive it cannot exercise the current, brightness or burnout logic.
  - **Held to a stricter standard than the two-part sweep**: it must demonstrate normal operation, not just detect damage. Its baselines assert that a 220 Ω-limited LED lights at full brightness without burning, a 10 kΩ resistor dims it, and a 10 Ω resistor burns it. Verified by injecting `led: 0`, `current: 0` and `burned: false` — each is caught by the baselines _and_ by the sweep body itself.
  - Spot-checked against physics across six decades of series resistance: 10 Ω burns (720 mA), 220 Ω is full brightness (30 mA), 1 kΩ is 0.82 (7.1 mA), 10 kΩ is 0.35 (0.7 mA), 100 kΩ is off (0.1 mA).

- **The breadboard view now looks lit rather than flat.** Parts cast a soft contact shadow onto the board and carry a gentle highlight along the top edge, from a light in the upper left, so the assembly reads as solid objects sitting on a surface — matching the photoreal reference. The schematic view is deliberately left flat, where shading would only add noise.
  - **Shadows are tiered by part size**, because one blur cannot suit every component: offsets tuned for a 44 px LED are a hairline on a 190 px multimeter and would swamp a 630 px LCD. The Uno and breadboard get the deepest falloff, large and upright modules (LCD, multimeter, buzzer, servo, HC-SR04, 9 V battery, AC source, 7-segment display, RGB LED) a middle tier, and the small components a light contact shadow.
  - The highlight is a low-opacity white gradient over each part rather than a recolour, so the artwork's own colours are preserved and printed labels stay fully legible.
  - The gradient uses only white stops, never black: the exported SVG is blended without the page stylesheet, so a dark stop would darken whatever is behind it instead of shading the part. `tests/e2e/export.spec.js` guards this and the tier assignment.
- **Offline installs update properly.** `dist/sw.js` is now generated by the build: its cache name carries the bundle hash, so a returning visitor actually receives a new build, and its precache list is derived from what the page loads. The hand-written copy had already drifted (it never cached `js/share.js`), so a first offline visit could serve an app with a missing script. `npm run test:sw` guards both.
- **Phone support.** The app now has real touch-sized controls and a layout that fits a 375–412px screen:
  - Every primary control is at least 44×44px on touch devices (`pointer: coarse`), so buttons can actually be hit with a thumb. Before this, 25 controls were 28–32px.
  - The floating Parts/Code cluster and the zoom controls used to overlap each other and the status bar on a phone; zoom now sits bottom-left and the cluster lifts clear of the bar.
  - Undo and Redo were only reachable with a keyboard. They are now in the ☰ menu, which matters on the narrowest phones where the top-bar pair is hidden.
  - The code editor had no visible focus ring at all; it now draws an inset ring so keyboard users can see where they are.
- **Image export.** _Menu → Export image (SVG / PNG)_ writes the current view as a standalone file with the chrome stripped and the frame cropped to the drawing. The SVG inlines its fonts so it opens correctly in Figma, Illustrator, Inkscape or a document; the PNG is rasterised at 2× from the same SVG. Schematic mode exports the sheet, otherwise the breadboard.
- **Net highlighting.** Selecting a wire dims every wire and part that is not on the same electrical net, so a shared ground or a signal path can be traced at a glance. Deselecting restores the board.
- **Tidy parts onto the board** (menu and command palette) pulls every part onto its nearest breadboard hole. It is idempotent and reports how many parts moved.
- **Share links.** _Menu → Copy share link_ packs the open circuit into the URL after the `#`, so a link reopens the exact parts, wires, values, sketch and name in a browser with no saved data. The payload is deflate-compressed when the browser supports it (a 3-part, 12-wire example links in under 700 characters). Nothing is uploaded, so it works on any static host and from `file://`.
- **Embed mode** (`?embed=1`, plus `&run=0` to skip autostart). The page becomes a read-only viewer sized for an iframe: chrome hidden, canvas fills the frame, parts cannot be added, moved or wired, but zooming still works. A small “read-only view” badge marks the state.
- **Simulator scope panel in Help** — an honest two-column list of what the simulator does and does not model.
- `attachInterrupt()` / `detachInterrupt()` now work: pins are sampled each frame and RISING / FALLING / CHANGE handlers run between `loop()` iterations.
- `shiftOut()` and `shiftIn()` are implemented (MSBFIRST / LSBFIRST), and the missing `MSBFIRST`, `LSBFIRST`, `INTERNAL`, `DEFAULT`, `EXTERNAL` and `NOT_A_PIN` constants were added.
- `npm run check` runs the whole gate (lint, format, unit, fidelity, share, schematic audit, e2e) in one command.
- `tools/schematic-audit.js` — a dev check that loads every example and measures real text, flag and symbol boxes against each other and against the routed wires, reporting any collision (`node tools/schematic-audit.js`). Text sitting on a wire is tolerated (labels carry a paper halo); every other class fails the run, which currently has **zero** blocking collisions.
- `tests/schematic-connect-test.js` — checks every example for dangling wire ends, diagonal segments and wires crossing a symbol body. The first two are hard failures; body crossings are a budget that may only go down (currently 18, in multi-branch circuits), because routing those properly needs a grid router rather than the channel allocator used today.
- `tests/fidelity-test.js` — a “real Arduino says X, we say Y” harness with 30 documented behaviours (currently 30/30).
- `tests/share-test.js` — round-trips every built-in example through the share codec, including hostile and truncated input.

### Fixed

- **A battery wired straight to an LED reported nothing at all.** 9 V across a bare LED, or an LED straight from an Arduino pin with no resistor — the most common beginner mistake there is — showed zero current and no warning, so the simulator quietly approved a circuit that destroys the part. The cause: the LED's model needed a voltage level on _both_ of its pins, but nothing drives an LED's cathode, so the whole branch was treated as disconnected instead of as a return to 0 V. It now burns with an explanation, which is what happens on a real bench.
- **An LED went dark as soon as you put a meter in series with it, while the meter kept reading a healthy current.** Reported from a battery → resistor → LED → ammeter loop: the LED showed nothing but the ammeter displayed 24 mA. The two were computed differently. The drawn brightness came from the chain of logic levels, and an ammeter's 0.1 Ω shunt is not a level, so the chain stopped dead at the meter and the LED was told it had no supply. The reading came from the circuit solver, which does include the meter, so it was right. Both now come from one solve, so the light and every meter on the board agree. A side effect of the same fix: an ammeter no longer makes the LED's current read as zero anywhere else, and **two meters can now be used at once** — previously only the one being read was wired into the circuit.
- **A voltmeter wired in series no longer presents a number.** The warning was already there, but the display still showed a confident `5.80 V`. A real 10 MΩ meter does show roughly the supply in that position, so the figure was not wrong — it was just indistinguishable from a real measurement. The display now reads `---` and the explanation is given, because a voltmeter in series reads the supply through its own resistance, not the drop across anything.
- **LED brightness and burnout now agree with the circuit, and the resistor value is no longer ignored.** Verified against a sweep of series resistors on a 9 V white-LED loop: 1000 Ω → 5.7 mA (dim), 220 Ω → 24 mA (bright), 100 Ω → 58 mA (burned), 10 Ω → 193 mA (burned). The white LED's 30 mA limit is crossed exactly where it should be, so an LED no longer appears to burn before reaching its own threshold.
- **Kirchhoff's voltage law now holds across a meter's readings**: across the battery 9.00 V, across the resistor 5.32 V, across the LED 3.68 V — 5.32 + 3.68 = 9.00.
- **Two LEDs in parallel on one resistor are both treated as being at risk.** The red die clamps the shared node at 1.8 V, so the blue one is genuinely reverse-biased and carries no current — but its die is still connected to a supply that would destroy it. It is now reported as burned rather than quietly fine, with the per-colour milliamps in the warning.
- **One Undo often did nothing, and dragging buried the undo stack.** Two separate defects in the history code:
  - Every circuit change committed a history entry twice, because `onCircuitChange` guarded its commit with `if (reason !== 'move' || true)` — always true. Dragging a part therefore pushed an entry for every animation frame, and adding a part pushed two. One press of Undo stepped onto a snapshot of the same board, so it looked like undo had stopped working.
  - Snapshots included the project's `updatedAt` timestamp, which changes on every commit. Two snapshots of an identical circuit therefore never compared equal, so even a no-op commit added a redundant history step. The timestamp is now excluded from the comparison.
  - Drags now report `move-end` once when the gesture finishes and commit a single entry for the whole drag, and undo/redo of a drag was verified to restore the original position exactly.
- **Undo could not take you back to an empty board.** A project with no parts was rejected as invalid when restoring a snapshot, so undoing the very first part you placed silently did nothing: the history arrow stepped back, but the part stayed on the canvas. This affected the most common undo there is — placing a part on a blank schematic and undoing it. An empty board is now a legitimate project, and `tests/e2e/mobile.spec.js` covers it.
- **Tapping a wire on a phone selected a nearby pin instead.** The pin snap radius at phone zoom swallowed taps aimed at a wire; a press that lands on a wire now selects that wire.
- `Serial.println(3.14159, 2)` printed `11`: the second argument was treated as a base for every value. It is now a decimal-place count unless it is one of 10 / 16 / 8 / 2.
- `sprintf()` produced nothing; the full printf subset (flags, width, precision, `%d %i %u %o %x %X %c %s %f %%`, length modifiers) now works.
- The simulator had no `warn()` method, so any runtime path that wanted to report an ignored API threw a `TypeError` instead.
- A bare function name used as a value (e.g. `attachInterrupt(2, onChange, FALLING)`) failed with “‘onChange’ was not declared in this scope”.
- Opening a project file or share link now enforces size limits (400 parts, 2000 wires) and reports why it refused, instead of stalling on hostile input.
- The 7-segment symbol’s `8` glyph collided with its own pin names; it is now smaller and sits clear of the band.

## 1.1.2

### Fixed

- **Switching views no longer auto-zooms.** Toggling between breadboard and schematic used to re-frame the circuit every time. The view (zoom and pan) is now remembered per mode and restored when you switch back; only the first visit to a mode frames it, and the Fit button still works on demand.
- **Grabbing a part near its pins drags it instead of starting a wire.** A press now starts a wire only when it lands on a pin dot, so picking up a part by its body (even close to a leg) works reliably. Release-to-connect still prefers the exact pin under the cursor.

### Changed

- **LED brightness now tracks current realistically.** Brightness follows a logarithmic current→perceived-brightness curve: ~0.3 mA is barely visible, 3 mA dim, 7 mA mid, 15–20 mA clearly bright, and it keeps rising to full just before the per-colour burn limit. PWM fades are smooth across the whole duty range instead of snapping to full at a small current.
- **Properties panel shows live readings.** Selecting a part while the sketch runs now shows what it is actually doing — Current and Brightness for LEDs/RGB, Voltage, meter readings, and board warnings — refreshed as the simulation runs.

## 1.1.1

### Added

- **LED overcurrent protection by real part ratings**: an LED now burns out when the current through it exceeds its colour's continuous forward-current limit, not only when it has no series resistor at all. Red/orange/yellow AlGaInP parts tolerate ~50 mA, green/cyan/pink ~30 mA, and blue/purple/white InGaN ~25 mA. The warning names the measured current and the limit, so "a small resistor" no longer silently protects an LED that is really being overdriven. RGB channels follow the same per-colour rule.
- **Richer LED colour customisation**: alongside the ten preset swatches, the LED panel gains a rainbow **hue slider**, a **hex code field**, and a live readout of the derived forward voltage, wavelength and maximum current. Custom colours map their hue to a wavelength family (and therefore V<sub>f</sub> and current limit) the way a real part would.
- **Battery state of charge and voltage presets**: the 9 V battery gains a **Charge** slider (terminal voltage sags along an alkaline discharge curve, so a flat battery still reads a plausible voltage but cannot drive a load) plus quick-pick voltage presets. The battery artwork shows a colour-coded charge bar.
- **Multimeter mis-wiring warnings**: a voltmeter wired in series now warns that it must be in parallel (it otherwise reads the supply while the circuit is dead); an ammeter placed across the supply explains that it belongs in series. Reading a battery directly is still a normal, warning-free measurement.
- **Arduino Uno I/O pin protection**: an output pin now burns out when it has to source or sink more than the ATmega328P's **40 mA absolute maximum** — a bare LED with no series resistor, a pin shorted to ground or to a rail, or a too-small load resistor. A damaged pin stops driving its net (so the load goes dark) and the board raises an error naming the pin and the measured current. Fixing the wiring and rebuilding clears the fault. This matches real hardware, where an overdriven pin is destroyed along with the LED.
- **Chip-total and 5 V rail budgets**: two further realistic limits sit above the per-pin one. The sum of current across every I/O pin is checked against the ATmega328P's **200 mA** VCC/GND limit (so a dozen LEDs that are each individually fine can still overload the chip), and everything powered from the board's **5 V** pin is checked against the ~500 mA the regulator/USB can supply (a servo or two will brown the board out). Both report the total drawn.
- **Live power budget in the circuit inspector**: a new "Power budget" section shows the current drawn against both limits — I/O pins total (out of 200 mA) and the 5 V rail (out of 500 mA) — with green/amber/red bars, read from the running sketch so PWM duty and pin modes are reflected.

## 1.1.0

### Added

- **Auto-laid-out schematic view**: schematic mode now builds a real schematic from the netlist — tidy IEEE-style symbols with consistent pin anchors (`js/schematic.js`), a flow layout that arranges parts without overlaps (`js/schematic-layout.js`), orthogonal net routing on dedicated channels so wires never stack, junction dots where three or more wires meet, and labelled **GND / 5V** power flags instead of long criss-crossing rails. Click a symbol to select its part; the view auto-fits the sheet.
- Project settings: name, description, board, baud, tags, and clock fields, plus board/baud chips in the statusbar (T5.4)
- Settings export/import (validated JSON wrapper or bare object) and reset, with a round-trip test (T5.5)
- Command palette (`Ctrl/⌘ K`) with fuzzy search and grouped commands; `Ctrl/⌘ ,` opens Settings (T6.1)
- Multi-project library backed by IndexedDB: save with auto-generated thumbnails, open, duplicate, delete, plus a one-time migration of the current project (T6.2)
- Serial plotter: comma/space/named-value parsing, ring buffer, auto-scaling canvas, legend, pause/clear, CSV export (T6.3)
- Circuit inspector: grouped BOM, netlist with reference designators, and warnings (floating parts, LED without series resistor); BOM/JSON export (T6.4)
- Wiring UX: right-click context menu (rotate/duplicate/copy/delete parts; flip/colour/delete wires), copy/paste with `Ctrl/⌘ C`/`V` (T6.5)
- First-run onboarding tour with a spotlight overlay, replayable from Help (T6.6)
- Internationalization foundation (English + French) with a Language selector; other strings fall back to English (T6.7)
- Example thumbnails: auto-generated SVG previews on each examples-modal card (T6.8)
- Performance mode setting that trims smoke, glows, and shadows (T7.4)
- PWA: web app manifest, maskable icons, and an offline service worker for HTTP(S) hosting (T8.1)
- Production build (`npm run build`) emitting hashed, cache-busted bundles into `dist/` (T8.3, T8.4)

### Changed

- Palette search is debounced and part thumbnails are cached per type (T7.1)
- Editor highlighting coalesces into one animation frame and skips unchanged text (T7.2)
- Panel groups use CSS containment / content-visibility (T7.3)
- CSP adds `object-src 'none'` and `base-uri 'self'`; server-header guidance for the rest (T8.2)
- Side-panel action buttons moved to a `toolbar` beside the tablist; splitters expose `aria-valuenow` (T9.3)

### Documentation

- `docs/artwork.md` (artwork loading strategy), `docs/deploy.md` (hosting, headers, caching), `docs/a11y.md` (audit + limitations), `docs/qa.md` (manual QA matrix)

### Testing

- New unit blocks for settings export/import, command palette, projects, plotter, inspector, i18n, thumbnails, and the schematic layout engine; new Playwright specs for command palette, projects, plotter, inspector, wiring, tour, i18n, thumbnails, schematic view, visual regression, and accessibility (axe)

## Unreleased

### Fixed

- Theme QA fixes: dark/light contrast for the mobile solid button, badges, and light `kbd`/gutter hints; no horizontal overflow at 390 px (T3.6)

### Changed

- Workbench treatment for the breadboard canvas: radial vignette, soft part shadows (elevated while dragging), and a lower-contrast dot grid; schematic mode stays flat and crisp (T2.4)
- Unified control heights (`--control-sm` 28px, `--control-md` 32px, `--control-lg` 38px) across topbar, palette search, properties, and serial (T2.2)

### Added

- Topbar overflow: a settings gear next to the More menu, and at ≤1230 px the Examples and Save buttons move into the More menu so the topbar never overflows (T2.3)
- Settings dialog shell: a native modal opened from a topbar settings gear with a vertical section nav (Appearance, Editor, Simulation, Canvas, Panels, Storage, About), keyboard navigation, focus trapping, and Reset to defaults/Done actions (T5.1)
- Mobile drawer backdrop with focus handling: tapping outside closes the drawer, focus is trapped inside it (Tab/Shift+Tab), the rest of the app is `inert`, and focus returns to the toggle on close (T4.5)
- Accessible side-panel tabs: `aria-controls`/`aria-labelledby` wiring, roving `tabindex`, and Arrow/Home/End navigation with a visible focus ring (T4.4)
- Layout presets (Build/Code/Debug/Focus) in the menu, with `Ctrl+B`/`Ctrl+J` to toggle panels, `Ctrl+Shift+F` for focus mode, and the last layout persisted (T4.3)
- Resizable panels: drag the splitter (pointer capture), resize with Arrow/Home/End (8/24 px steps), or double-click to reset; the stage keeps at least 320 px and `paletteWidth`/`sideWidth` persist across reloads (T4.2)
- Resizable panel splitters at the palette and side panel edges: variable-driven grid tracks (`--palette-w`/`--side-w`), `role="separator"` handles with a hover/focus accent line, hidden alongside their panel and in the rail/drawer range (T4.1)
- High-contrast theme: `contrast` option in the theme menu, near-black chrome, white text (≥7:1), 3px focus rings, thicker borders, and no shadows/gradients (T3.4)
- Independent editor theme: `settings.editorTheme` (`auto`/`light`/`dark`), `.editor-dark` token set, and higher-contrast light comments (T3.5)
- Theme toggle in the topbar: system/light/dark menu with tooltip, live OS updates, and persisted `settings.theme` (T3.3)
- Dark theme chrome audit: paper canvas, tokenized chrome colors, dark editor syntax (T3.2)
- Theme infrastructure: no-flash boot script, `color-scheme`, dark tokens, live system-theme updates (T3.1)
- Density mode via `data-density` (`comfortable` default, `compact`); setting key persisted, UI control in T5.2 (T2.5)
- Design tokens for spacing, radius, panel/stage surfaces, selection, and focus ring (T2.1)
- Native `<dialog>` for Examples and Help, with showModal fallback (T1.5)
- Global `prefers-reduced-motion` support; burn/fault overlays stay readable without motion (T1.7)
- ARIA live regions for toasts, status, save state, and throttled serial output (T1.4)
- Keyboard Enter/Space activation for palette parts, with `aria-label` on each item (T1.6)
- Dynamic viewport height (`100dvh`) and safe-area padding on chrome and drawers (T1.3)
- Self-hosted Inter and JetBrains Mono variable fonts (`assets/fonts/`, OFL) (T1.2)
- Global `:focus-visible` ring and higher-contrast `--faint` (`#64748b`) (T1.1)
- Settings schema v2 (`circuitlab:v2`) with one-time migration from `circuitlab:v1` (T5.3)
- `package.json` scripts for tests, lint, format, and serve (T0.2)
- ESLint flat config and Prettier config, with a documented format baseline (T0.2)
- EditorConfig, gitignore, MIT license for code, contributing guide (T0.3)
- GitHub Actions CI running the three Node test suites (T0.5)
- Playwright smoke test (`npm run test:e2e`); CI job documented as a follow-up (T0.6)
- Deferred classic scripts and a baseline CSP meta tag (T0.4)
