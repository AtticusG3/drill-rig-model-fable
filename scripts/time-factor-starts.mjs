// Time factor from hand-set starts (contract S7-10, S7-11). From Idle the hoist is set by hand to a
// range of positions, with the string made up and with it in the slips, and then each built-in program
// is started. Every tick of every step must carry a finite factor above 0. The starts include q 38.2 to
// 38.6 (around slip height plus one stand) and a sweep over the whole hoist travel, so each step is
// met in its shortest and its longest form; the shortest and longest on-screen time seen for each step
// are listed. No browser needed.
import { makeRig, run, fmt, Report, DT } from './lib/stage7-harness.mjs';
import { STEP_LABELS } from '../src/sim/stepLabels.js';

const rep = new Report('time factor start checks');
const keyOf = new Map(Object.entries(STEP_LABELS).map(([k, e]) => [e.text, k]));

/** Trip out stopped after 3 stands: string in the slips, top drive broken out. */
const inSlips = (() => {
  const rig = makeRig();
  rig.setMode('hoisting');
  run(rig, { maxTime: 4000, until: (r, g) => { if (r.racked >= 3 && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  return JSON.stringify(rig.state);
})();

const fine = [];
for (let q = 38.2; q <= 38.6 + 1e-9; q += 0.05) fine.push(+q.toFixed(2));
const sweep = [];
for (let q = 9.4; q <= 39.8 + 1e-9; q += 0.6) sweep.push(+q.toFixed(2));
const QS = [...new Set([...fine, ...sweep, 39.8])];
const MODES = ['hoisting', 'drilling', 'tripIn', 'pipe'];

const bad = [];
const forms = new Map();   // step key -> { min, max } on-screen seconds
let runs = 0;
let steps = 0;
let fineTripOuts = 0;
for (const start of ['madeUp', 'inSlips']) {
  for (const q of QS) {
    for (const mode of MODES) {
      const rig = makeRig();
      if (start === 'inSlips') rig.loadState(JSON.parse(inSlips));
      rig.setMode('idle');
      run(rig, { maxTime: 120 });
      rig.setHoistTarget(q);
      // fix round 1: with the bit below the shoe the manual hoist moves at the open-hole trip speed
      // (0.30 m/s), so allow the whole travel at that speed and require the hand-set position reached
      run(rig, { maxTime: 120, stopWhenIdle: false, until: (r) => Math.abs(r.q - rig.hoistTarget) < 1e-9 });
      if (Math.abs(rig.state.q - rig.hoistTarget) > 1e-9) bad.push(`${start} q ${fmt(q, 2)}: the hand-set hoist position was not reached (q ${fmt(rig.state.q, 3)})`);
      const q0 = rig.state.q;
      rig.setMode(mode);
      if (rig.refusal) continue;
      runs++;
      if (start === 'madeUp' && mode === 'hoisting' && fine.includes(q)) fineTripOuts++;
      // run to the second stand handled after the start (every step of the cycle met at least once)
      const st0 = rig.state;
      const stop = st0.standsRacked + st0.standsBuilt + st0.connections + st0.standsRun + 2;
      let cur = null;
      const close = () => {
        if (!cur) return;
        const k = keyOf.get(cur.label) ?? cur.label;
        const f = forms.get(k) || { min: Infinity, max: 0 };
        f.min = Math.min(f.min, cur.n * DT);
        f.max = Math.max(f.max, cur.n * DT);
        forms.set(k, f);
        steps++;
      };
      run(rig, {
        maxTime: 900,
        onTick: (r, g) => {
          const s = g.state;
          if (!cur || cur.label !== r.label || cur.step !== r.step) { close(); cur = { label: r.label, step: r.step, n: 0 }; }
          cur.n++;
          if (!(Number.isFinite(s.timeFactor) && s.timeFactor > 0) && !cur.bad) cur.bad = bad.push(`${start} q ${fmt(q0, 2)} > ${mode}: "${r.label}" [${r.act}] factor ${s.timeFactor}`);
        },
        until: (r, g) => !!r.halt || g.state.standsRacked + g.state.standsBuilt + g.state.connections + g.state.standsRun >= stop,
      });
      // a cut final step was not seen whole
      cur = null;
    }
  }
}
const uniq = [...new Set(bad)];
rep.check('S7-10', `every tick of every step has a finite factor above 0, after Idle hand-set starts at ${QS.length} hoist positions (q 38.2 to 38.6 in 0.05 steps and 9.4 to 39.8), string made up and in the slips, then each program`,
  runs > 100 && fineTripOuts === fine.length && uniq.length === 0, uniq.length ? `${uniq.length} bad:\n      ${uniq.slice(0, 40).join('\n      ')}` : `${runs} runs, ${steps} steps, ${fineTripOuts} trip outs from q 38.2 to 38.6`);
if (process.argv.includes('--forms')) {
  console.log('\nstep key | shortest s | longest s');
  for (const [k, f] of [...forms.entries()].sort()) console.log(`${k} | ${fmt(f.min, 2)} | ${fmt(f.max, 2)}`);
}
process.exit(rep.print() ? 1 : 0);
