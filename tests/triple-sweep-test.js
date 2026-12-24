/* Gate for tools/triple-sweep.js. The sweep is only meaningful if it can show
 * normal operation as well as damage, so its baselines are asserted here too. */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
let out = '';
try {
  out = execFileSync(process.execPath, [path.join(root, 'tools', 'triple-sweep.js')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 600000,
  });
} catch (e) {
  console.error('triple sweep failed to run');
  console.error(e.stdout || e.message);
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(path.join(root, 'test-results', 'triple-sweep.json'), 'utf8'));

let pass = 0;
let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + name);
  } else {
    fail++;
    console.log('  \u2717 ' + name + (extra === undefined ? '' : '  \u2192 ' + JSON.stringify(extra)));
  }
};

console.log('\nQ. exhaustive three-part sweep');
ok('the sweep built a large number of circuits', report.cases > 20000, report.cases);
ok(
  'the sweep can detect faults and show normal operation',
  report.baselinesPassed === true,
  report.baselineFailures
);
ok('no electrical errors in any three-part circuit', report.errors === 0, report.byKind);

console.log(
  '\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500'
);
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
