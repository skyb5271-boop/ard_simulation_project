#!/usr/bin/env bash
# Mutation test for the deep audit.
#
# A clean audit proves nothing on its own: a checker that agrees with the code
# will always pass. Each mutation below makes the simulator physically wrong in a
# specific, known way. If the audit does not report that specific kind of defect,
# the audit is blind and its clean result is worthless.
set -u
cd "$(dirname "$0")/../.."
SIM=js/sim.js
CAT=js/catalog.js
BK=.tmp/mut-backup
mkdir -p "$BK"

restore() {
  [ -f "$BK/sim.js" ] && cp "$BK/sim.js" "$SIM"
  [ -f "$BK/catalog.js" ] && cp "$BK/catalog.js" "$CAT"
}
trap restore EXIT

cp "$SIM" "$BK/sim.js"
cp "$CAT" "$BK/catalog.js"

run_case() {
  local name="$1" file="$2" from="$3" to="$4" expect="$5"
  cp "$BK/sim.js" "$SIM"
  cp "$BK/catalog.js" "$CAT"
  node -e '
    const fs = require("fs");
    const [file, from, to] = process.argv.slice(1);
    let s = fs.readFileSync(file, "utf8");
    if (!s.includes(from)) { console.error("MUTATION TARGET NOT FOUND"); process.exit(2); }
    fs.writeFileSync(file, s.replace(from, to));
  ' "$file" "$from" "$to" || { echo "$name: TARGET MISSING"; return; }

  local out
  out=$(node tools/mega-audit/run.js 2>&1)
  local total
  total=$(echo "$out" | grep -oE '^findings: [0-9]+' | grep -oE '[0-9]+')
  local hit
  hit=$(echo "$out" | grep -cE "^\[$expect\]")
  if [ "$hit" -ge 1 ]; then
    echo "$name: CAUGHT (findings $total, [$expect] present)"
  else
    echo "$name: **MISSED** (findings $total, no [$expect]) -- audit is blind here"
  fi
}

echo "mutation test of the deep audit"
echo
# Changing the shunt alone is a different but self-consistent instrument, so it
# is NOT a defect. Break the agreement between the burden and the divisor.
run_case "ammeter burden != divisor"  "$SIM" "addResistor(comNet, probeNet, AMMETER_SHUNT);" "addResistor(comNet, probeNet, AMMETER_SHUNT * 3);" "meter-current"
run_case "voltmeter input too low"    "$SIM" "const VOLTMETER_INPUT = 1e7;" "const VOLTMETER_INPUT = 1e3;" "meter-voltage"
run_case "ohmmeter divisor mismatch"  "$SIM" "const current = OHMETER_ISRC;" "const current = OHMETER_ISRC * 1.2;" "ohmmeter-value"
run_case "LED dynamic resistance x10" "$SIM" "const LED_RD = 10;" "const LED_RD = 100;" "led-current"
run_case "battery has no internal R"  "$CAT" "AC.batteryResistance = function (part) {" "AC.batteryResistance = function (part) { return 0.01;" "battery-current"
run_case "capacitor time constant x2" "$SIM" "const farads = Math.max(1e-12, Number(cap.props && cap.props.value) * 1e-6);" "const farads = Math.max(1e-12, Number(cap.props && cap.props.value) * 2e-6);" "cap-charging"
run_case "ammeter reads half"         "$SIM" "        let signed = (vProbe - vCom) / AMMETER_SHUNT;" "        let signed = (vProbe - vCom) / AMMETER_SHUNT / 2;" "meter-current"

restore
echo
echo "restored"
