// Pass gate for a plan stage. Everything counts as failed until a grader's evidence says otherwise.
// Usage: node scripts/stage-gate.mjs <stage>
// Exit: 0 pass, 1 not passed, 2 stop and report to the owner.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const n = process.argv[2];
if (!/^\d+$/.test(n || '')) {
  console.error('Usage: node scripts/stage-gate.mjs <stage>');
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    console.error(`GATE FAIL stage ${n}: cannot read ${path} (${e.message})`);
    process.exit(1);
  }
};

const contract = readJson(`docs/plans/contracts/stage-${n}.json`);
const dir = resolve('.stage', n);
const resultsPath = resolve(dir, 'results.json');
const results = readJson(resultsPath);
const criteria = contract.criteria || [];
const maxRounds = contract.maxFixRounds;
const problems = [];

if (contract.stage !== Number(n) || results.stage !== Number(n)) problems.push('stage number does not match');
if (!criteria.length) problems.push('contract has no criteria');
if (new Set(criteria.map((c) => c.id)).size !== criteria.length) problems.push('contract has duplicate ids');
if (!Number.isInteger(maxRounds) || maxRounds < 0) problems.push('contract has no valid maxFixRounds');
if (!Number.isInteger(results.round) || results.round < 0) problems.push('round must be a whole number from 0');
if (results.round > maxRounds) problems.push('too many fix rounds');
if (results.commit !== git('rev-parse', 'HEAD')) problems.push('results are for a different commit');
if (git('status', '--porcelain')) problems.push('working tree has uncommitted changes');

const isEvidence = (file) => {
  const path = resolve(dir, String(file));
  if (!path.startsWith(dir + sep) || path === resultsPath) return false;
  try {
    const s = statSync(path);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
};

const reasonToFail = (c) => {
  const r = results.criteria?.[c.id];
  if (!r) return 'not graded';
  if (r.pass !== true) return 'failed';
  if (r.by !== c.grader) return `graded by ${r.by}, needs ${c.grader}`;
  if (!Array.isArray(r.evidence) || !r.evidence.length || !r.evidence.every(isEvidence)) return 'evidence missing or empty';
  return '';
};

for (const c of criteria) {
  const why = reasonToFail(c);
  console.log(`${why ? 'FAIL' : 'PASS'} ${c.id} ${c.text}${why ? ` (${why})` : ''}`);
  if (why) problems.push(c.id);
}

if (!problems.length) {
  console.log(`GATE PASS stage ${n}`);
  process.exit(0);
}
console.log(`GATE FAIL stage ${n}: ${problems.join(', ')}`);
if (results.round >= maxRounds) {
  console.log('STOP: fix rounds used up. Report to the owner.');
  process.exit(2);
}
process.exit(1);
