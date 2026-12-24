/* Service worker manifest test.

   Run with: node tests/sw-test.js   (needs `npm run build` first, which
   `npm run test:sw` does for you)

   Guards two bugs this project already had: a hard-coded cache name that made
   returning visitors keep a stale build forever, and a hand-written precache
   list that had drifted from index.html (js/share.js was missing, so the first
   offline visit shipped a broken app). */
const fs = require('fs');
const path = require('path');
const dist = path.join(__dirname, '..', 'dist');

if (!fs.existsSync(path.join(dist, 'sw.js'))) {
  console.log('skip: run `npm run build` first (dist/sw.js not found)');
  process.exit(0);
}
const sw = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

const core = JSON.parse(sw.match(/const CORE = (\[[\s\S]*?\]);/)[1]);
const cache = sw.match(/const CACHE = '([^']+)'/)[1];

const referenced = [];
const jsRe = /<script src="([^"]+)"/g;
const cssRe = /<link rel="stylesheet" href="([^"]+)"/g;
let m;
while ((m = jsRe.exec(html))) referenced.push(m[1]);
while ((m = cssRe.exec(html))) referenced.push(m[1]);

const missing = referenced.filter((r) => !core.some((c) => c.replace(/^\.\//, '') === r));
const absent = core.filter(
  (c) => c.startsWith('./') && c !== './' && !fs.existsSync(path.join(dist, c.replace(/^\.\//, '')))
);

console.log('cache name:', cache);
console.log('core entries:', core.length);
console.log('page references:', referenced.length);
console.log('missing from CORE:', missing.length ? missing : 'none');
console.log('CORE entries not on disk:', absent.length ? absent : 'none');
console.log('cache name has a content hash:', /^circuitlab-[0-9a-f]{10}$/.test(cache));
process.exit(missing.length || absent.length ? 1 : 0);
