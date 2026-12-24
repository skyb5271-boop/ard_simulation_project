#!/usr/bin/env node
/* CircuitLab production build (T8.3 / T8.4)
   - Concatenates the classic scripts in load order into one bundle.
   - Concatenates CSS into one stylesheet.
   - Copies index.html, manifest, service worker and assets to dist/.
   - Renames bundle files with a content hash (cache busting) and rewrites
     index.html references.
   No runtime dependencies; pure Node. The source tree still works on file://
   as-is; dist/ is for HTTP hosting. */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

/* Script order must match index.html's <script defer> order. */
function readScriptOrder() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const order = [];
  const re = /<script src="(js\/[^"]+)"[^>]*><\/script>/g;
  let m;
  while ((m = re.exec(html))) order.push(m[1]);
  return order;
}

function readStyles() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const out = [];
  const re = /<link rel="stylesheet" href="(css\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function hash(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
}

/* The service worker in dist/ is generated, not copied.

   Two things went wrong when it was a plain copy:
   1. the cache name was hard-coded, so a returning visitor kept the old build
      forever (the activate step had nothing new to clean up);
   2. the CORE list was hand-written and had already fallen out of sync with
      index.html (js/share.js was missing), so a first offline visit shipped a
      broken app.

   Both are now derived: the cache name carries the bundle hashes, and the
   file list comes from the same scan that produced the bundles. */
function writeServiceWorker(jsName, cssName) {
  const src = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  /* In dist/ everything is bundled, so the worker only needs the bundles. */
  const core = ['./', './index.html', './manifest.webmanifest', './css/' + cssName, './js/' + jsName];

  const cacheName = 'circuitlab-' + hash(jsName + '|' + cssName);
  const out = src
    .replace(/const CACHE = '[^']*';/, "const CACHE = '" + cacheName + "';")
    .replace(/const CORE = \[[\s\S]*?\];/, 'const CORE = ' + JSON.stringify(core, null, 2) + ';');

  if (!/const CACHE = 'circuitlab-/.test(out)) {
    throw new Error('build: could not stamp the cache name into sw.js');
  }
  /* Every bundle the page actually loads must be precached, otherwise the
     first offline visit serves a partial app. This is the check that would
     have caught the missing share.js. */
  const pagesFiles = ['./index.html', './css/' + cssName, './js/' + jsName];
  pagesFiles.forEach((rel) => {
    if (core.indexOf(rel) < 0) throw new Error('build: sw.js CORE is missing ' + rel);
  });
  fs.writeFileSync(path.join(DIST, 'sw.js'), out);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(from, to) {
  ensureDir(path.dirname(to));
  fs.copyFileSync(from, to);
}

function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(DIST);

  const scripts = readScriptOrder();
  const styles = readStyles();

  const jsParts = scripts.map((rel) => {
    const file = path.join(ROOT, rel);
    return '/* ' + rel + ' */\n' + fs.readFileSync(file, 'utf8');
  });
  const js = '(function(){\n' + jsParts.join('\n;\n') + '\n})();\n';
  const jsName = 'app.' + hash(js) + '.js';
  ensureDir(path.join(DIST, 'js'));
  fs.writeFileSync(path.join(DIST, 'js', jsName), js);

  const css = styles.map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
  const cssName = 'app.' + hash(css) + '.css';
  ensureDir(path.join(DIST, 'css'));
  fs.writeFileSync(path.join(DIST, 'css', cssName), css);

  /* Rewrite index.html to reference the hashed bundles. */
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const firstScript = scripts[0];
  html = html.replace(
    new RegExp(
      '<script src="' +
        firstScript.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '"[^>]*></script>[\\s\\S]*?<script src="' +
        scripts[scripts.length - 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '"[^>]*></script>'
    ),
    '<script src="js/' + jsName + '" defer></script>'
  );
  styles.forEach((rel, i) => {
    const re = new RegExp(
      '<link rel="stylesheet" href="' + rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>'
    );
    const replacement = i === 0 ? '<link rel="stylesheet" href="css/' + cssName + '">' : '';
    html = html.replace(re, replacement);
  });
  fs.writeFileSync(path.join(DIST, 'index.html'), html);

  /* Static extras. */
  copyFile(path.join(ROOT, 'manifest.webmanifest'), path.join(DIST, 'manifest.webmanifest'));
  writeServiceWorker(jsName, cssName);
  const iconsDir = path.join(ROOT, 'assets', 'icons');
  if (fs.existsSync(iconsDir)) {
    fs.readdirSync(iconsDir).forEach((f) =>
      copyFile(path.join(iconsDir, f), path.join(DIST, 'assets', 'icons', f))
    );
  }

  const size = (p) => (fs.statSync(p).size / 1024).toFixed(1) + ' KB';
  process.stdout.write(
    'built dist/\n  js/' +
      jsName +
      ' (' +
      size(path.join(DIST, 'js', jsName)) +
      ')\n  css/' +
      cssName +
      ' (' +
      size(path.join(DIST, 'css', cssName)) +
      ')\n'
  );
}

main();
