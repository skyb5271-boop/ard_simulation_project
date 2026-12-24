/* Probe Fritzing SVGs: physical size + connector element geometry. */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'assets', 'parts');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg'));

for (const file of files) {
  const svg = fs.readFileSync(path.join(dir, file), 'utf8');
  const vb = (svg.match(/viewBox="([^"]+)"/) || [])[1] || '';
  const w = (svg.match(/\swidth="([^"]+)"/) || [])[1] || '';
  const h = (svg.match(/\sheight="([^"]+)"/) || [])[1] || '';
  console.log('\n=== ' + file + '  viewBox=' + vb + '  w=' + w + '  h=' + h);
  const re = /<([a-z]+)\b([^>]*\bid="([^"]*connector[^"]*)"[^>]*)>/gi;
  let m;
  while ((m = re.exec(svg))) {
    const tag = m[1];
    const attrs = m[2];
    const id = m[3];
    const keep = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'd', 'transform'];
    const bits = keep
      .map((k) => {
        const mm = attrs.match(new RegExp('\\b' + k + '="([^"]*)"'));
        return mm ? k + '=' + mm[1] : null;
      })
      .filter(Boolean);
    console.log('  ' + tag + ' #' + id + '  ' + bits.join(' '));
  }
}
