# Attribution

This project uses the following third-party assets and references. All are
credited to their original owners and are covered by their own licenses.

## Fritzing part artwork

Breadboard-view part illustrations in `assets/parts/` (and the inlined copies in
`js/parts-art.js`) are from the [Fritzing project](https://github.com/fritzing/fritzing-parts),
licensed under [Creative Commons Attribution-ShareAlike 3.0 Unported (CC BY-SA 3.0)](http://creativecommons.org/licenses/by-sa/3.0/).

Files:

- `7segment_13.svg`
- `7segment_13_an.fzp`
- `7segment_56,9.svg`
- `Battery_block_9V82_polarity.svg`
- `Battery_block_9V85_leg.svg`
- `Buzzer-v15_breadboard.svg`
- `Dagu_DGServo_9g_Top_view_breadboard.svg`
- `LED-5mm-red-leg.svg`
- `arduino_Uno_Rev3_breadboard.svg`
- `basic_pbutton.svg`
- `buzzer-12mm.svg`
- `electrolytic_capacitor_small_leg.svg`
- `halfBreadboard.fzp`
- `halfBreadboard.svg`
- `hc-sr04_bf8299a_002.svg`
- `lcd-GDM1602K.svg`
- `ldr.svg`
- `led-rgb-4pin-anode-leg.svg`
- `piezo_sensor.svg`
- `potentiometer_trimmer_6mm_5_breadboard.svg`
- `resistor_5bands.svg`
- `tmp36.svg`

Some files are modified for this project (for example colours, sizes, polarity
marks and redrawn outlines). Those modifications are also released under
CC BY-SA 3.0.

If you redistribute this project, you must credit Fritzing and keep these
artwork files under CC BY-SA 3.0.

## Fonts

UI fonts in `assets/fonts/` are licensed under the SIL Open Font License 1.1:

- Inter (`inter-var.woff2`) — The Inter Project Authors. License: `assets/fonts/Inter-OFL.txt`
- JetBrains Mono (`jetbrains-mono-var.woff2`) — The JetBrains Mono Project Authors. License: `assets/fonts/JetBrainsMono-OFL.txt`

See `assets/fonts/LICENSE` for the bundled-font summary.

## 3D board viewer

The interactive 3D Arduino UNO view (`js/arduino3d.bundle.js`, built from
`tools/arduino3d/`) is rendered with [three.js](https://threejs.org)
r160 (MIT License, Copyright © 2010-2023 three.js authors), including its
`OrbitControls` and `RoundedBoxGeometry` helpers. The full license text is in
`assets/licenses/three.js-LICENSE.txt`.

The board model itself is procedural code written for this project, adapted from
the `arduino-viewer` prototype.

## References

- SimulIDE 0.4.13 ([github.com/SimulIDE/SimulIDE](https://github.com/SimulIDE/SimulIDE))
  was used as a reference for electrical behaviour and component models. No
  SimulIDE code is bundled in this project.

## Trademarks

Arduino and Arduino UNO are trademarks of Arduino AG. This project is not
affiliated with or endorsed by Arduino.
