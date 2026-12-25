// S7-03 trip tank over several trips without a reset. Three trip out and trip in cycles from reset on
// one rig, then a trip out started with the trip tank low. On every tick the trip tank volume stays
// between 0 and the tank capacity. Per stand the tank falls by the dry volume on a trip out and rises
// by the closed-end volume on a trip in, and the slug settling raises it by its volume, in every cycle.
// Any dump or refill is its own step with q still, and happens before the volume would leave the tank.
// Expected values are held here, not read from the simulator. No browser needed.
import { makeRig, run, spans, fmt, Report, snap } from './lib/stage7-harness.mjs';

const rep = new Report('trip tank cycle checks');
/* ---------------- expected values, held in the test ---------------- */
const CAPACITY = 8.0;           // m3 (contract inputs.tanks)
const DRY = 0.105;              // m3 per stand pulled
const CLOSED = 0.375;           // m3 per stand run
const SETTLE = 0.600;           // m3 slug settling rise
const CYCLES = 3;
const TRANSFER = ['tripTankDump', 'tripTankFill'];

/** Trip tank change between consecutive slips-set readings, less any dump or refill in between. */
function tankReadings(ticks, moveAct) {
  const out = [];
  let moved = false;
  let excluded = 0;
  for (let i = 1; i < ticks.length; i++) {
    const r = ticks[i];
    const p = ticks[i - 1];
    if ([...TRANSFER, 'slugSettle'].includes(r.act)) excluded += r.tt - p.tt;
    if (r.act === moveAct) moved = true;
    if (!out.length && r.act === 'slips' && p.act !== 'slips' && p.slips >= 0.999 && p.ttOn) out.push({ tt: p.tt, excl: excluded, moved: false });
    if (p.act === 'slips' && r.act !== 'slips' && p.slips >= 0.999 && p.ttOn) {
      out.push({ tt: p.tt, excl: excluded, moved });
      moved = false;
    }
  }
  const d = [];
  for (let i = 1; i < out.length; i++) if (out[i].moved) d.push(out[i].tt - out[i - 1].tt - (out[i].excl - out[i - 1].excl));
  return d;
}
const pct = (a, b, p) => Number.isFinite(a) && Math.abs(a - b) <= Math.abs(b) * p;

function checkRun(name, ticks, moveAct, per) {
  const tt = ticks.map((r) => r.tt);
  const lo = Math.min(...tt);
  const hi = Math.max(...tt);
  rep.check('S7-03', `${name}: trip tank between 0 and ${CAPACITY} m3 on every tick`, ticks.length > 100 && lo >= 0 && hi <= CAPACITY, `${ticks.length} ticks, ${fmt(lo)} to ${fmt(hi)} m3`);
  const d = tankReadings(ticks, moveAct).map((x) => (moveAct === 'pulling' ? -x : x));
  rep.check('S7-03', `${name}: each stand changes the tank by ${per} m3 within 5%, cumulative within 2%, at least 9 readings`,
    d.length >= 9 && d.every((x) => pct(x, per, 0.05)) && pct(d.reduce((a, x) => a + x, 0), per * d.length, 0.02), `${d.length} readings: ${d.map((x) => fmt(x, 4)).join(', ')}`);
  const tr = spans(ticks).filter((x) => TRANSFER.includes(x.value));
  const bad = tr.filter((x) => {
    const tk = ticks.slice(Math.max(0, x.i0 - 1), x.i1 + 1);
    const qs = tk.map((r) => r.q);
    return Math.max(...qs) - Math.min(...qs) > 1e-9;
  });
  rep.check('S7-03', `${name}: every dump or refill is its own step with q still`, bad.length === 0, `${tr.length} dump or refill steps, ${bad.length} with q moving`);
  return tr.length;
}

const rig = makeRig();
let transfers = 0;
let dumps = 0;
for (let c = 1; c <= CYCLES; c++) {
  rig.setMode('hoisting');
  const out = run(rig, { maxTime: 4000 });
  rig.setMode('tripIn');
  const inn = run(rig, { maxTime: 4000 });
  transfers += checkRun(`cycle ${c} trip out`, out, 'pulling', DRY);
  transfers += checkRun(`cycle ${c} trip in`, [out[out.length - 1], ...inn], 'running', CLOSED);
  dumps += [...out, ...inn].filter((r, i, a) => r.act === 'tripTankDump' && (i === 0 || a[i - 1].act !== 'tripTankDump')).length;
  const sp = spans(out).find((x) => x.value === 'slugSettle');
  const rise = sp ? out[sp.i1].tt - out[sp.i0 - 1].tt : NaN;
  rep.check('S7-03', `cycle ${c}: slug settling raises the trip tank by ${SETTLE} m3 within 5%`, pct(rise, SETTLE, 0.05), `rise ${fmt(rise, 4)} m3`);
  rep.check('S7-04', `cycle ${c}: trip in reaches bottom and the trip out halts with the setback full`, !!inn.find((r) => r.act === 'tag') && /part of/.test(String(out[out.length - 1].halt)), `refusal ${rig.refusal}`);
}
rep.check('S7-03', `the tank is dumped at least once in ${CYCLES} cycles (without a dump it would overfill)`, dumps >= 1, `${dumps} dumps, ${transfers} transfer steps`);

// trip out started with the trip tank nearly empty: it is refilled before it would run dry
{
  const low = makeRig();
  const plain = JSON.parse(JSON.stringify(low.state));
  plain.tripTankVolume = 0.3;      // without a refill the trip out would take it below 0
  low.loadState(plain);
  low.setMode('hoisting');
  const t = run(low, { maxTime: 4000 });
  const fills = spans(t).filter((x) => x.value === 'tripTankFill').length;
  checkRun('trip out from a low trip tank', t, 'pulling', DRY);
  rep.check('S7-03', 'trip out from a low trip tank refills it before it would run dry', fills >= 1, `${fills} refills`);
}

/* ---------------- pill tank over several trips (fix round 1) ---------------- */
// Each trip out pumps one slug from the pill tank. Without a reset a new slug is mixed before the next
// one is pumped, so the pill tank stays between 0 and its capacity on every tick and every slug takes
// the slug volume out of it. Expected values are held here (contract inputs.tanks).
const PILL_CAP = 3.0;           // m3 pill tank
const SLUG = 3.0;               // m3 per slug
function checkPill(name, ticks, minSlugs) {
  const p = ticks.map((r) => r.pill);
  const lo = Math.min(...p);
  const hi = Math.max(...p);
  rep.check('S7-02', `${name}: pill tank between 0 and ${PILL_CAP} m3 on every tick`, ticks.length > 100 && lo >= -1e-9 && hi <= PILL_CAP + 1e-9, `${ticks.length} ticks, ${fmt(lo)} to ${fmt(hi)} m3`);
  const sl = spans(ticks).filter((x) => x.value === 'slug' && x.i0 > 0);
  const falls = sl.map((x) => ticks[x.i0 - 1].pill - ticks[x.i1].pill);
  rep.check('S7-02', `${name}: each slug takes ${SLUG} m3 from the pill tank within 5% (at least ${minSlugs})`, falls.length >= minSlugs && falls.every((f) => pct(f, SLUG, 0.05)),
    `${falls.length} slugs: ${falls.map((f) => fmt(f)).join(', ')}`);
  return falls.length;
}
{
  // three trip out and trip in cycles on one rig without a reset
  const rig2 = makeRig();
  const all = [];
  for (let c = 1; c <= CYCLES; c++) {
    rig2.setMode('hoisting');
    run(rig2, { maxTime: 4000, ticks: all });
    rig2.setMode('tripIn');
    run(rig2, { maxTime: 4000, ticks: all });
  }
  checkPill(`${CYCLES} trip out and trip in cycles without a reset`, all, CYCLES);
}
{
  // a trip out stopped part way through the slug, then restarted: once by a stop request (the program
  // runs on to its next safe point), once from a state saved part way through the slug
  const rig3 = makeRig();
  const t1 = [];
  let saved = null;
  rig3.setMode('hoisting');
  run(rig3, { maxTime: 4000, ticks: t1, until: (r, g) => {
    const n = t1.filter((x) => x.act === 'slug').length;
    if (n === 90 && !saved) saved = JSON.parse(JSON.stringify(g.state));
    if (n >= 90 && !g.seq.stopRequested) g.seq.requestStop();
    return false;
  } });
  rep.check('S7-02', 'stop requested part way through the slug: state saved with the slug part pumped, the trip out then stops at a safe point', !!saved && !rig3.busy && saved.pillTankVolume > 0 && saved.pillTankVolume < PILL_CAP,
    `pill tank ${fmt(saved?.pillTankVolume)} m3 when saved, busy ${rig3.busy}`);
  rig3.setMode('hoisting');
  run(rig3, { maxTime: 4000, ticks: t1 });
  rig3.setMode('tripIn');
  run(rig3, { maxTime: 4000, ticks: t1 });
  rig3.setMode('hoisting');
  run(rig3, { maxTime: 4000, ticks: t1 });
  checkPill('trip out stopped during the slug, restarted, then trip in and trip out again', t1, 2);
  if (saved) {
    const rig4 = makeRig();
    rig4.loadState(saved);
    const t2 = [snap(rig4, 0)];
    rig4.setMode('hoisting');
    run(rig4, { maxTime: 4000, ticks: t2 });
    rig4.setMode('tripIn');
    run(rig4, { maxTime: 4000, ticks: t2 });
    rig4.setMode('hoisting');
    run(rig4, { maxTime: 4000, ticks: t2 });
    checkPill('trip out restarted from a state saved part way through the slug, then trip in and trip out', t2, 2);
  }
}

process.exit(rep.print() ? 1 : 0);
