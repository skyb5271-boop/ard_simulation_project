#!/usr/bin/env node
/* Bundles the Three.js Arduino UNO 3D viewer into js/arduino3d.bundle.js.

   Source lives in tools/arduino3d/ (ES modules, three r160 from node_modules).
   The output is a classic IIFE script so index.html and the Electron/file://
   builds can load it without module CORS restrictions. Target chrome108 keeps
   the Windows 7/8 legacy build (Electron 22 / Chromium 108) working. */
'use strict';

const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const entry = path.join(__dirname, 'arduino3d', 'main.js');
const outfile = path.join(ROOT, 'js', 'arduino3d.bundle.js');

esbuild
  .build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'iife',
    target: ['chrome108'],
    minify: true,
    legalComments: 'none',
    banner: {
      js:
        '/*! CircuitLab 3D Arduino Uno viewer — includes three.js r160 ' +
        '(MIT, https://threejs.org) and OrbitControls (MIT). Built by tools/build-arduino3d.js */',
    },
  })
  .then(() => {
    const fs = require('fs');
    const kb = Math.round(fs.statSync(outfile).size / 1024);
    console.log('built js/arduino3d.bundle.js (' + kb + ' KB)');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
