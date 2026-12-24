#!/usr/bin/env node
/* Builds desktop/icon.ico from assets/icons/icon-512.svg.

   Renders the SVG with Playwright's Chromium at each Windows icon size and
   packs the PNGs into a multi-resolution ICO. Run with:
     node tools/make-icon.js */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const SVG = path.join(ROOT, 'assets', 'icons', 'icon-512.svg');
const OUT = path.join(ROOT, 'desktop', 'icon.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  let offset = 6 + images.length * 16;
  images.forEach((img) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(img.size >= 256 ? 0 : img.size, 0);
    e.writeUInt8(img.size >= 256 ? 0 : img.size, 1);
    e.writeUInt8(0, 2); // palette
    e.writeUInt8(0, 3); // reserved
    e.writeUInt16LE(1, 4); // color planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(img.data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += img.data.length;
    entries.push(e);
  });

  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

async function main() {
  const svg = fs.readFileSync(SVG, 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const images = [];

  for (const size of SIZES) {
    const html =
      '<!DOCTYPE html><html><body style="margin:0;background:transparent">' +
      svg.replace('<svg ', '<svg style="display:block" width="' + size + '" height="' + size + '" ') +
      '</body></html>';
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html);
    const data = await page.screenshot({ omitBackground: true, type: 'png' });
    images.push({ size, data });
  }

  await browser.close();
  fs.writeFileSync(OUT, buildIco(images));
  console.log('wrote ' + path.relative(ROOT, OUT) + ' (' + images.length + ' sizes)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
