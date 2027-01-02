// Stage 7 part B1 elevator door and link tilt hydraulics check: the door and link tilt parts of B1-05
// and B1-06, from the shared pure shape src/sim/hydraulicsShape.js that the view draws, on every tick
// of the contract's runs (inputs.runs) and extra runs (inputs.extra, Live included).
//
// Per cylinder, every tick: barrel and rod lengths, rod left in the barrel, rod on the barrel axis,
// both ends on pins read from the drawn primitives, and the rest rule against the part it drives.
// Each pin is shown to ride the part it joins: its position in that part's own frame (elevator body,
// door, pipe handler, link) stays put through the runs. Per hose: both ends on fittings read from the
// drawn parts, one end on a part that moves against the other, and the hose surface clear of handled
// pipe. The hydraulics are also kept clear of handled pipe (door parts 0.010 m, as B1-01 asks of the
// elevator they ride on; tilt parts 0.03 m, the clearance check limit for the links), of the slips
// (0.010 m, as B1-03 asks of the elevator) and of the link bars (no contact). Pipe sizes are held in
// scripts/lib/stage71-runs.mjs. Fixed obstacles (mast, rotary hose, racked stands) are measured in
// scripts/stage7-clearance.mjs.
//
//   node scripts/stage71-hydraulics.mjs [--only <run name part>]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { fmt, L } from './lib/stage7-harness.mjs';
import { hydraulicsShape, drivenParts, HYDRAULICS_REQUIRED } from '../src/sim/hydraulicsShape.js';
import { elevatorShape, elevatorFrame, linkEnds, LINK_RADIUS } from '../src/sim/elevatorShape.js';
import { slipsShape } from '../src/sim/slipsShape.js';
import { primCover, primBound } from './lib/elevator-gap.mjs';
const slipsBound = (pr) => pr._sb || (pr._sb = primBound(pr));
import { V, handledPipe, segDist, segSeg, golden, finite, runContract, stepKey, lostRuns } from './lib/stage71-runs.mjs';

/* ---------------- limits, held by the check ---------------- */
const LEN_TOL = 0.001, ROD_IN = 0.05, PIN_TOL = 0.005, ROD_MOVE = 0.05, REST_PART = 0.0001, REST_ROD = 0.001;   // B1-05
const FIT_TOL = 0.01, HOSE_CLEAR = 0.005;                                                                    // B1-06
const RIDE_TOL = 0.001;        // m, a pin's drift in the frame of the part it joins (it must ride that part)
const PIPE_CLEAR = { doors: 0.010, tilt: 0.03 };   // B1-01 elevator limit; stage7-clearance LIMIT for the links
const SLIPS_CLEAR = 0.010;     // B1-03 elevator to slips limit
const LINK_CLEAR = 0;          // the door cylinders must not touch the link bars
const FAR = 0.25;              // m, a bound sphere farther than this reports its own gap (a lower bound)

/* ---------------- distances (lower bounds) ---------------- */
const _d = V(), _p = V();
function pointBoxDist(p, bx) {
  _d.subVectors(p, bx.centre);
  let s2 = 0;
  for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_d.dot(bx.axes[i])) - bx.half[i]); s2 += e * e; }
  return Math.sqrt(s2);
}
function boxDepth(p, bx) {
  _d.subVectors(p, bx.centre);
  let m = Infinity;
  for (let i = 0; i < 3; i++) { const d = bx.half[i] - Math.abs(_d.dot(bx.axes[i])); if (d <= 0) return 0; m = Math.min(m, d); }
  return m;
}
const bound = (pr) => pr._b || (pr._b = pr.type === 'rod' ? { c: pr.a.clone().lerp(pr.b, 0.5), r: pr.a.distanceTo(pr.b) / 2 + pr.r } : { c: pr.centre, r: Math.hypot(...pr.half) });
/** Gap from a hydraulics primitive (rod or box) to a capsule a..b of radius r; a capsule holds a flat-ended piece, so this is a lower bound. */
function primCap(pr, a, b, r) {
  const bd = bound(pr);
  const far = segSeg(bd.c, bd.c, a, b) - bd.r - r;
  if (far > FAR) return far;
  if (pr.type === 'rod') return segSeg(pr.a, pr.b, a, b) - pr.r - r;
  let deep = 0;
  for (let i = 0; i <= 20; i++) deep = Math.max(deep, boxDepth(_p.copy(a).lerp(b, i / 20), pr));
  if (deep > 0) return -deep - r;
  return golden((t) => pointBoxDist(_p.copy(a).lerp(b, t), pr), 0, 1, 50) - r;
}
function partCaps(part, caps) {
  let best = Infinity, who = '';
  for (const pr of part.prims) for (const c of caps) { const g = primCap(pr, c.a, c.b, c.r); finite(g, `${part.name} to ${c.name}`); if (g < best) { best = g; who = c.name; } }
  return { gap: finite(best, `${part.name} to ${who || 'nothing'}`), who };
}

/* ---------------- frames of the parts the pins join ---------------- */
// Each returns a function from a world point to its coordinates in that part's own frame.
function frames(s) {
  const f = elevatorFrame(s), ev = elevatorShape(s), out = {};
  const inFrame = (o, x, y, z) => (p) => { const d = V().subVectors(p, o); return [d.dot(x), d.dot(y), d.dot(z)]; };
  out.body = inFrame(f.o, f.x, f.y, f.z);
  for (const n of ['doorLeft', 'doorRight']) {
    const pr = ev.parts.find((p) => p.name === n).prims[0];   // the door's ring: its centre and u, v, n turn with the door
    out[n] = inFrame(pr.centre, pr.u, pr.v, pr.n);
  }
  const yaw = s.handlerYaw || 0, hx = V(1, 0, 0).applyAxisAngle(V(0, 1, 0), yaw), hz = V(0, 0, 1).applyAxisAngle(V(0, 1, 0), yaw);
  out.handler = inFrame(V(0, s.q + L.linkPivotLocal, 0), hx, V(0, 1, 0), hz);
  for (const e of linkEnds(s, f)) {
    const ld = V().subVectors(e.bottom, e.top).normalize(), out_ = hx.clone().multiplyScalar(e.sx), w = V().crossVectors(ld, out_).normalize();
    out[e.sx < 0 ? 'linkLeft' : 'linkRight'] = inFrame(e.top, ld, V().crossVectors(w, ld), w);
  }
  out.links = linkEnds(s, f);
  return out;
}
// which frame each pin rides: foot on the body or handler, rod end on the door or link
const FOOT_FRAME = { doors: () => 'body', tilt: () => 'handler' };

/* ---------------- per run record ---------------- */
const newRec = (name, main) => ({ name, main, ticks: 0, fails: [], more: 0, missing: new Set(),
  lenDev: 0, rodLeft: Infinity, rodLeftAt: '', pinMiss: 0, pinAt: '', rodRange: new Map(), restWorst: 0,
  ride: new Map(), rideWorst: 0, rideAt: '', fitMiss: 0, fitAt: '', hoseGap: Infinity, hoseAt: '',
  pipe: { doors: Infinity, tilt: Infinity }, pipeAt: { doors: '', tilt: '' }, slips: Infinity, slipsAt: '', link: Infinity, linkAt: '',
  movedTicks: new Map(), partTravel: new Map(), prev: null, end: null });
const fail = (rec, msg) => { if (rec.fails.length < 12) rec.fails.push(msg); else rec.more++; };
const pinOf = (part) => (part ? part.prims.find((q) => q.joint === 'pin') : null);
const mid = (pr) => pr.a.clone().lerp(pr.b, 0.5);
const firstRod = (part) => part.prims.find((q) => q.type === 'rod' && !q.joint);
// two points that ride the driven part: for a door, its ring centre and a point on its u axis; for a link, its ends
function drivenPoints(part) {
  const pr = part.prims[0];
  if (pr.type === 'rod') return [pr.a.clone(), pr.b.clone()];
  return [pr.centre.clone(), pr.centre.clone().addScaledVector(pr.u, 0.2)];
}

export function createHydraulicsObserver({ only = null } = {}) {
  const len0 = new Map();

  function measure(rec, rig, label) {
  const s = rig.state;
  rec.ticks++;
  for (const k of ['q', 'linkTilt', 'elevator', 'handlerYaw']) if (!Number.isFinite(s[k])) { fail(rec, `non-finite ${k} at "${label}"`); return; }
  const where = `q ${fmt(s.q, 3)} tilt ${fmt(s.linkTilt, 3)} elevator ${fmt(s.elevator, 3)} yaw ${fmt(s.handlerYaw, 2)}, step ${stepKey(rig) || '-'} "${label}"`;
  const shape = hydraulicsShape(s), by = new Map(shape.parts.map((p) => [p.name, p]));
  const F = frames(s), driven = drivenParts(s);
  // parts every tool must have
  for (const [tool, kinds] of Object.entries(HYDRAULICS_REQUIRED)) {
    for (const k of kinds) if (!shape.parts.some((p) => p.tool === tool && p.kind === k)) rec.missing.add(`${tool} ${k}`);
    if (!shape.cylinders.some((c) => c.tool === tool)) rec.missing.add(`${tool} cylinder`);
  }
  const next = new Map();
  for (const c of shape.cylinders) {
    const barrel = by.get(c.barrel), rodP = by.get(c.rod), foot = pinOf(by.get(c.foot)), end = pinOf(by.get(c.end)), drv = driven.get(c.drives);
    if (!barrel || !rodP || !foot || !end || !drv) { rec.missing.add(`${c.name} barrel, rod, pins or driven part`); continue; }
    const b = firstRod(barrel), r = firstRod(rodP);
    const lb = b.a.distanceTo(b.b), lr = r.a.distanceTo(r.b);
    if (!len0.has(c.name)) len0.set(c.name, [lr, lb]);
    const [l0r, l0b] = len0.get(c.name);
    const dev = Math.max(Math.abs(lr - l0r), Math.abs(lb - l0b));
    if (!(dev <= rec.lenDev)) rec.lenDev = Number.isFinite(dev) ? dev : Infinity;
    if (!(dev <= LEN_TOL)) fail(rec, `B1-05 ${c.name} length changed by ${fmt(dev, 5)} m at ${where}`);
    const ax = V().subVectors(b.b, b.a).normalize();
    const left = V().subVectors(b.b, r.a).dot(ax), above = V().subVectors(r.a, b.a).dot(ax);
    const line = (p) => segDist(p, b.a.clone().addScaledVector(ax, -10), b.b.clone().addScaledVector(ax, 10));
    const off = Math.max(line(r.a), line(r.b));
    if (!(left >= rec.rodLeft)) { rec.rodLeft = Number.isFinite(left) ? left : -Infinity; rec.rodLeftAt = `${c.name}, ${where}`; }
    if (!(left >= ROD_IN) || !(above >= 0) || !(off <= LEN_TOL)) fail(rec, `B1-05 ${c.name}: ${fmt(left, 4)} m of rod in the barrel, ${fmt(above, 4)} m above the barrel foot, ${fmt(off, 4)} m off its axis at ${where}`);
    // ends on the pins read from the drawn parts they join
    const miss = Math.max(b.a.distanceTo(mid(foot)), r.b.distanceTo(mid(end)));
    if (!(miss <= rec.pinMiss)) { rec.pinMiss = Number.isFinite(miss) ? miss : Infinity; rec.pinAt = `${c.name}, ${where}`; }
    if (!(miss <= PIN_TOL)) fail(rec, `B1-05 ${c.name} end ${fmt(miss, 4)} m from its pin at ${where}`);
    // each pin rides its part: its coordinates in that part's frame stay where they first were
    for (const [pin, fr] of [[mid(foot), FOOT_FRAME[c.tool]()], [mid(end), c.drives]]) {
      const key = `${c.name}@${fr}`, loc = F[fr](pin);
      if (!rec.ride.has(key)) rec.ride.set(key, loc);
      const l0 = rec.ride.get(key), drift = Math.hypot(loc[0] - l0[0], loc[1] - l0[1], loc[2] - l0[2]);
      if (!(drift <= rec.rideWorst)) { rec.rideWorst = Number.isFinite(drift) ? drift : Infinity; rec.rideAt = `${key}, ${where}`; }
      if (!(drift <= RIDE_TOL)) fail(rec, `B1-05 ${c.name} pin drifts ${fmt(drift, 4)} m in the frame of ${fr} at ${where}`);
    }
    // stroke and the rest rule
    const stroke = b.a.distanceTo(r.b);
    const rg = rec.rodRange.get(c.name) || [Infinity, -Infinity];
    rec.rodRange.set(c.name, [Math.min(rg[0], stroke), Math.max(rg[1], stroke)]);
    const pts = drivenPoints(drv), p = rec.prev && rec.prev.get(c.name);
    // how far the driven part moves against the foot pin: the range of its two points' distances from it
    { const fp = mid(foot), rg2 = rec.partTravel.get(c.name) || [[Infinity, -Infinity], [Infinity, -Infinity]];
      pts.forEach((q, i) => { const d = q.distanceTo(fp); rg2[i] = [Math.min(rg2[i][0], d), Math.max(rg2[i][1], d)]; });
      rec.partTravel.set(c.name, rg2); }
    if (p) {
      const partMove = Math.max(pts[0].distanceTo(p.pts[0]), pts[1].distanceTo(p.pts[1]));
      const rodMove = Math.max(r.a.distanceTo(p.a), r.b.distanceTo(p.b));
      if (partMove >= REST_PART) rec.movedTicks.set(c.name, (rec.movedTicks.get(c.name) || 0) + 1);
      if (partMove < REST_PART) { rec.restWorst = Math.max(rec.restWorst, rodMove); if (!(rodMove < REST_ROD)) fail(rec, `B1-05 ${c.name} rod moved ${fmt(rodMove, 4)} m with ${c.drives} still at ${where}`); }
    }
    next.set(c.name, { pts, a: r.a.clone(), b: r.b.clone() });
  }
  rec.prev = next;
  // B1-06: hose ends on fittings read from the drawn parts, one end on a part that moves against the other
  const fits = [];
  for (const part of shape.parts) for (const q of part.prims) if (q.joint === 'fitting') fits.push({ c: q.centre, group: part.group, part: part.name });
  const hoses = shape.parts.filter((q) => q.kind === 'hose');
  for (const tool of Object.keys(HYDRAULICS_REQUIRED)) if (!hoses.some((h) => h.tool === tool)) rec.missing.add(`${tool} hose`);
  for (const h of hoses) {
    const ends = [h.prims[0].a, h.prims[h.prims.length - 1].b];
    const near = ends.map((e) => { let best = null; for (const f of fits) { const d = f.c.distanceTo(e); if (!best || d < best.d) best = { d, f }; } return best; });
    const m = Math.max(...near.map((x) => (x ? x.d : Infinity)));
    if (!(m <= rec.fitMiss)) { rec.fitMiss = Number.isFinite(m) ? m : Infinity; rec.fitAt = `${h.name}, ${where}`; }
    const moving = near.every(Boolean) && near[0].f.group !== near[1].f.group;
    if (!(m <= FIT_TOL) || !moving) fail(rec, `B1-06 ${h.name} end ${fmt(m, 4)} m from its fitting${moving ? '' : ', both ends on one rigid part'} at ${where}`);
  }
  // clearances: handled pipe, the slips and the link bars
  const pipe = handledPipe(s).map((pc) => ({ name: pc.name, a: pc.a, b: pc.b, r: pc.r }));
  for (const part of shape.parts) {
    if (pipe.length) {
      const g = partCaps(part, pipe), lim = part.kind === 'hose' ? HOSE_CLEAR : PIPE_CLEAR[part.tool];
      if (part.kind === 'hose' && g.gap < rec.hoseGap) { rec.hoseGap = g.gap; rec.hoseAt = `${part.name} to ${g.who}, ${where}`; }
      if (g.gap < rec.pipe[part.tool]) { rec.pipe[part.tool] = g.gap; rec.pipeAt[part.tool] = `${part.name} to ${g.who}, ${where}`; }
      if (!(g.gap >= lim)) fail(rec, `${part.kind === 'hose' ? 'B1-06' : 'clearance'} ${part.name} ${fmt(g.gap, 4)} m from ${g.who} (limit ${lim}) at ${where}`);
    }
    if (part.tool === 'doors') {
      const lk = partCaps(part, F.links.map((e) => ({ name: `link ${e.sx < 0 ? 'left' : 'right'}`, a: e.top, b: e.bottom, r: LINK_RADIUS })));
      if (lk.gap < rec.link) { rec.link = lk.gap; rec.linkAt = `${part.name} to ${lk.who}, ${where}`; }
      if (!(lk.gap > LINK_CLEAR)) fail(rec, `clearance ${part.name} touches ${lk.who} (${fmt(lk.gap, 4)} m) at ${where}`);
    }
  }
  // the slips: each slips primitive first by its bound sphere, then, near it, by its cover (spheres
  // and capsules holding its whole surface, so a lower bound)
  const sl = slipsShape(s).parts;
  for (const part of shape.parts) {
    let best = Infinity, who = '';
    for (const sp of sl) for (const pr of sp.prims) {
      const sb = slipsBound(pr);
      for (const hp of part.prims) {
        const hb = bound(hp), far = hb.c.distanceTo(sb.c) - hb.r - sb.r;
        if (far > FAR) { finite(far, `${part.name} to slips ${sp.name}`); if (far < best) { best = far; who = `slips ${sp.name}`; } continue; }
        for (const c of primCover(pr, 0.01)) { const g = finite(primCap(hp, c.a, c.b, c.r), `${part.name} to slips ${sp.name}`); if (g < best) { best = g; who = `slips ${sp.name}`; } }
      }
    }
    finite(best, `${part.name} to the slips`);
    if (best < rec.slips) { rec.slips = best; rec.slipsAt = `${part.name} to ${who}, ${where}`; }
    if (!(best >= SLIPS_CLEAR)) fail(rec, `clearance ${part.name} ${fmt(best, 4)} m from ${who} (limit ${SLIPS_CLEAR}) at ${where}`);
  }
}
  const observer = {
    id: 'hydraulics',
    newRec,
    onTick: (rec, rig, label) => measure(rec, rig, label),
    onRestart: (rec) => { rec.prev = null; },
  };

  function report(recs, { print = true } = {}) {
    const lines = [];
    let failed = 0, n = 0;
    const row = (ok, text, more = []) => { n++; if (!ok) failed++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${text}`); for (const m of more) lines.push(`      ${m}`); };
    const r4 = (a) => fmt(a, 4);
    const travelMain = new Map(), partMain = new Map();
    for (const rec of recs) {
      if (rec.main) for (const [nm, [lo, hi]] of rec.rodRange) travelMain.set(nm, Math.max(travelMain.get(nm) || 0, hi - lo));
      if (rec.main) for (const [nm, rg2] of rec.partTravel) partMain.set(nm, Math.max(partMain.get(nm) || 0, ...rg2.map(([lo, hi]) => hi - lo)));
      const probs = [...rec.fails];
      if (rec.more) probs.push(`and ${rec.more} more`);
      if (rec.missing.size) probs.unshift(`missing parts: ${[...rec.missing].join(', ')}`);
      if (!rec.end || !rec.end.ok) probs.push(`did not reach its end state (${rec.end ? rec.end.text : 'not run'})`);
      if (!rec.ticks) probs.push('no ticks');
      const strokes = [...rec.rodRange].map(([k, [lo, hi]]) => `${k} ${r4(hi - lo)}`).join(', ');
      row(!probs.length, `B1-05/06 ${rec.main ? 'built-in' : 'extra'} run "${rec.name}": ${rec.ticks} ticks, end ${rec.end ? rec.end.text : '-'}`, [
        `cylinders: length change ${fmt(rec.lenDev, 6)} m (limit ${LEN_TOL}), least rod in barrel ${r4(rec.rodLeft)} m (limit ${ROD_IN}; ${rec.rodLeftAt || '-'}), worst pin miss ${r4(rec.pinMiss)} m (limit ${PIN_TOL}), worst pin drift in its part's frame ${fmt(rec.rideWorst, 6)} m (limit ${RIDE_TOL}; ${rec.rideAt || '-'}), rod move with its part still ${fmt(rec.restWorst, 6)} m (limit ${REST_ROD})`,
        `rod travel this run: ${strokes || 'none'}`,
        `hoses: worst fitting miss ${r4(rec.fitMiss)} m (limit ${FIT_TOL}), least gap to handled pipe ${r4(rec.hoseGap)} m (limit ${HOSE_CLEAR}; ${rec.hoseAt || 'no pipe'})`,
        `clearance: door hydraulics to handled pipe ${r4(rec.pipe.doors)} m (limit ${PIPE_CLEAR.doors}; ${rec.pipeAt.doors || 'no pipe'}), tilt hydraulics ${r4(rec.pipe.tilt)} m (limit ${PIPE_CLEAR.tilt}; ${rec.pipeAt.tilt || 'no pipe'}), to slips ${r4(rec.slips)} m (limit ${SLIPS_CLEAR}; ${rec.slipsAt || 'never near'}), door hydraulics to the link bars ${r4(rec.link)} m (no contact; ${rec.linkAt || '-'})`,
        ...probs]);
    }
    const cylNames = [...new Set(recs.flatMap((r) => [...r.rodRange.keys()]))];
    // with --only, the rule applies to each rod whose driven part travelled at least ROD_MOVE in the
    // selected built-in runs (that run should move the rod); a full run applies it to every rod
    const due = (c) => !only || (partMain.get(c) || 0) >= ROD_MOVE;   // part travel: against the cylinder's foot pin
    const still = cylNames.filter((c) => due(c) && !((travelMain.get(c) || 0) >= ROD_MOVE));
    const needTools = Object.keys(HYDRAULICS_REQUIRED).filter((t) => !cylNames.some((c) => c.startsWith(t === 'doors' ? 'door' : 'tilt')));
    row(cylNames.length > 0 && !needTools.length && !still.length && (!only || !recs.some((r) => r.main) || cylNames.some(due)), `B1-05 each door and link tilt rod moves at least ${ROD_MOVE} m in inputs.runs${only ? ` (with --only: each rod whose driven part moved ${ROD_MOVE} m or more against the cylinder foot in the built-in runs measured)` : ''}: ${cylNames.map((c) => `${c} ${r4(travelMain.get(c) || 0)}${only ? ` (part ${r4(partMain.get(c) || 0)})` : ''}`).join(', ') || 'no cylinders'} m${still.length ? `; never moved enough: ${still.join(', ')}` : ''}${needTools.length ? `; no cylinder for ${needTools.join(', ')}` : ''}`);
    if (!only) { const lost = lostRuns(recs); row(!lost.length, `every run in inputs.runs and inputs.extra measured: ${recs.length} runs${lost.length ? `; missing ${lost.join(', ')}` : ''}`); }
    const summary = `${n - failed}/${n} Stage 7 B1 door and link tilt hydraulics checks passed`;
    if (print) {
      console.log(lines.join('\n'));
      console.log(`\n${summary}`);
    }
    return { failed, total: n, lines, summary };
  }

  return { observer, report };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const ONLY = argOf('--only');
  const want = (name) => !ONLY || name.includes(ONLY);
  const { observer, report } = createHydraulicsObserver({ only: ONLY });
  const recs = runContract({ want, ...observer });
  const { failed } = report(recs);
  process.exit(failed ? 1 : 0);
}
