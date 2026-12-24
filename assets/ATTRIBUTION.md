# Attribution

Fritzing part illustrations (breadboard view) in `assets/parts/` are from the [Fritzing project](https://github.com/fritzing/fritzing-parts).  
All graphics are licensed under [Creative Commons Attribution-ShareAlike 3.0 Unported (CC BY-SA 3.0)](http://creativecommons.org/licenses/by-sa/3.0/).

Examples:
- `halfBreadboard.svg` — Fritzing breadboard
- `arduino_Uno_Rev3_breadboard.svg` — Arduino Uno R3 (Fritzing)
- `LED-5mm-red-leg.svg`, `resistor_5bands.svg`, `electrolytic_capacitor_small_leg.svg`, `basic_pbutton.svg`, `potentiometer_trimmer_6mm_5_breadboard.svg`, `piezo_sensor.svg`, `ldr.svg`, `tmp36.svg`, `Dagu_DGServo_9g_Top_view_breadboard.svg`, `7segment_56,9.svg`, `led-rgb-4pin-anode-leg.svg`, `lcd-GDM1602K.svg`, `hc-sr04_bf8299a_002.svg`, `Battery_block_9V85_leg.svg`

If you redistribute, you must credit Fritzing and publish under CC BY-SA 3.0.

## Fonts

UI fonts in `assets/fonts/` are SIL Open Font License 1.1:

- Inter (`inter-var.woff2`) — The Inter Project Authors. License: `assets/fonts/Inter-OFL.txt`
- JetBrains Mono (`jetbrains-mono-var.woff2`) — The JetBrains Mono Project Authors. License: `assets/fonts/JetBrainsMono-OFL.txt`

See `assets/fonts/LICENSE` for the bundled-font summary.

## 3D board viewer

The interactive 3D Arduino UNO view (`js/arduino3d.bundle.js`, built from
`tools/arduino3d/`) is rendered with [three.js](https://threejs.org)
r160 (MIT License, Copyright © 2010-2023 three.js authors), including its
`OrbitControls` helper. The board model itself is procedural code written for
CircuitLab, adapted from the `arduino-viewer` prototype.
