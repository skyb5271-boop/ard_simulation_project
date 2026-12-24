/* Entry point for the 3D board bundle. esbuild wraps this into
   js/arduino3d.bundle.js (classic IIFE script) so the viewer works from
   file:// and inside Electron without ES-module/CORS issues. */
import { Arduino3DViewer } from './viewer.js';
import { ARDUINO_UNO_PINS, BOARD } from './arduino-uno.js';

(function (global) {
  const AC = (global.AC = global.AC || {});
  AC.Arduino3D = {
    Viewer: Arduino3DViewer,
    PINS: ARDUINO_UNO_PINS,
    BOARD: BOARD,
  };
})(typeof window !== 'undefined' ? window : globalThis);
