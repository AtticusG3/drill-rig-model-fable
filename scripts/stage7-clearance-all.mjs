// Unified multi-observer clearance runner for Stage 7 (S7-08) and Stage 7.1 (B1-01..B1-06).
// Runs each of the nine 30 Hz contract scenarios once (with prefix-compatible superset runs for
// stage7-clearance and streaming ticks without ticks[] retention), fans every tick out to all five
// clearance observers and the --old reference observers, then runs the two elevator-only extra runs
// and prints a full PASS/FAIL report for every suite.
//
//   node scripts/stage7-clearance-all.mjs [--only <run name part>] [--no-old] [--no-main] [--json <file>] [--steps <file>]
import { runContractMulti } from './lib/stage71-runs.mjs';
import { createClearanceObserver } from './stage7-clearance.mjs';
import { createElevatorObserver } from './stage71-elevator.mjs';
import { createSlipsObserver } from './stage71-slips.mjs';
import { createRoughneckObserver } from './stage71-roughneck.mjs';
import { createHydraulicsObserver } from './stage71-hydraulics.mjs';

const t0 = Date.now();
const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ONLY = argOf('--only');
const OLD = !args.includes('--no-old');
const MEASURE_MAIN = !args.includes('--no-main');
const JSON_OUT = argOf('--json');
const STEPS_OUT = argOf('--steps');
const want = (name) => !ONLY || name.includes(ONLY);

const clearance = createClearanceObserver();
const elevator = createElevatorObserver({ measureMain: MEASURE_MAIN, trackSteps: !!STEPS_OUT });
const slips = await createSlipsObserver({ only: ONLY, old: OLD });
const roughneck = await createRoughneckObserver({ only: ONLY, old: OLD });
const hydraulics = createHydraulicsObserver({ only: ONLY });

const observers = [
  clearance.observer,
  elevator.observer,
  slips.observer,
  roughneck.observer,
  hydraulics.observer,
];
const oldSlipsIdx = slips.oldObserver ? observers.push(slips.oldObserver) - 1 : -1;
const oldRoughneckIdx = roughneck.oldObserver ? observers.push(roughneck.oldObserver) - 1 : -1;

const results = runContractMulti(observers, { want });
const clearanceRecs = results[0];
const elevatorRecs = results[1];
const slipsRecs = results[2];
const roughneckRecs = results[3];
const hydraulicsRecs = results[4];
const oldSlipsRecs = oldSlipsIdx >= 0 ? results[oldSlipsIdx] : [];
const oldRoughneckRecs = oldRoughneckIdx >= 0 ? results[oldRoughneckIdx] : [];

elevator.runExtraRuns(elevatorRecs, { want });

const suites = [
  { title: 'Stage 7 S7-08 clearance', res: clearance.report(clearanceRecs, { print: false, jsonOut: JSON_OUT }) },
  { title: 'Stage 7 B1 elevator', res: elevator.report(elevatorRecs, { print: false, stepsOut: STEPS_OUT }) },
  { title: 'Stage 7 B1 slips', res: await slips.report(slipsRecs, oldSlipsRecs, { print: false }) },
  { title: 'Stage 7 B1 roughneck', res: roughneck.report(roughneckRecs, oldRoughneckRecs, { print: false }) },
  { title: 'Stage 7 B1 hydraulics', res: hydraulics.report(hydraulicsRecs, { print: false }) },
];

let totalFailed = 0;
let totalChecks = 0;
for (const { title, res } of suites) {
  totalFailed += res.failed;
  totalChecks += res.total;
  console.log(`=== ${title} ===`);
  console.log(res.lines.join('\n'));
  console.log(`\n${res.summary}\n`);
}

const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`${totalChecks - totalFailed}/${totalChecks} unified clearance checks passed across ${suites.length} suites in ${elapsed} s`);
process.exit(totalFailed ? 1 : 0);
