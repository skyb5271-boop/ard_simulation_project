/* Gate for tools/pair-sweep.js: the two-part sweep must stay clean, and its own
 * baselines must pass before that "clean" means anything. */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
let out = '';
try {
  out = execFileSync(process.execPath, [path.join(root, 'tools', 'pair-sweep.js')], {
    cwd: root,
    encoding: 'utf8',
  });
} catch (e) {
  console.error('pair sweep failed to run');
  console.error(e.stdout || e.message);
  process.exit(1);
}

const reportPath = path.join(root, 'test-results', 'pair-sweep.json');
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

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

console.log('\nP. exhaustive two-part sweep');
ok('the sweep built a meaningful number of circuits', report.cases > 4000, report.cases);
ok(
  'the sweep can detect faults (its baselines pass)',
  report.baselinesPassed === true,
  report.baselineFailures
);
ok('no electrical errors in any two-part circuit', report.errors === 0, report.byKind);

console.log(
  '\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500'
);
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
