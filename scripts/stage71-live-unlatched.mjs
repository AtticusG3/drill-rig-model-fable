// Stage 7.1 Live pick-up check (fix rounds 2 and 3, code review N2, M-1 and L-1; QA H1, H2 and M1).
//
// Live from the RigFeed simulator, drilling and trip, seeds 7 and 11. Each case runs a plain feed or
// changes the feed at one point of the first pick-up:
//   whole run:  feed at double or triple rate, block reading 0.10 m high, block +/-0.3 m square wave
//               (period 0.8 s), all from the first take on
//   at a phase: the take tick, doors 0.3 closed, doors 0.7 closed, latched, or swinging (plumb 0.3):
//               block 3 m higher for 10 s, 0.2 m lower held, 5 m lower for 10 s, feed stopped 15 s,
//               link lost 12 s (no samples, past the lost limit), mode changed to Drilling, or a
//               reset followed by Live again
// On every tick:
//   - a stand carried by the elevator (attach 'elevator') is latched with the doors at least 0.999
//     closed (the B1-02 threshold);
//   - a stand not yet held stands still where it was taken: pin on the setback deck and top where the
//     take put it, within 1e-6 m;
//   - its slot is empty while it is in hand (no stand taken twice);
//   - every drawn elevator part is at least 0.010 m from handled pipe, the string and any stand; the
//     gripping faces, only while the doors are at least 0.999 closed, may overlap by up to 0.002 m
//     (the B1-01 rule, the same shared shape and distance as the B1-01 and clearance checks); a
//     distance that is not finite fails;
//   - the elevator turns no more than 5 degrees a tick (B1-02), apart from the tick of a reset.
// Over the run (the ledger), from the first take until the feed has made 2 more connections or racked
// 2 more stands than at the event:
//   - takes, holds and returns are counted. A stand is taken at most once a visit of the block to the
//     racking board: no take within 1 s of a return of the same slot, and at most one return a visit;
//   - in drilling, every connection the feed makes after a pick-up has the model's stand in it: each
//     made-up connection follows a hold (no connection with no stand carried), unless the event left
//     Live (mode change) or the stand was never in reach;
//   - the model's setback count ends equal to the feed's, or no further off than main's at the same
//     point (main's offsets in trip are inherited, recorded in MAIN_SETBACK_OFFSET).
// The plain cases must take and hold every stand the feed takes, so a check with no pick-ups fails.
//   node scripts/stage71-live-unlatched.mjs [--quick]    (--quick: seed 7 only)
import * as THREE from 'three';
import { makeRig, DT, fmt, L } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';
import { STAND } from '../src/sim/rigState.js';
import { elevatorShape } from '../src/sim/elevatorShape.js';
import { handledPipe, partPipeGap } from './lib/elevator-gap.mjs';
import { FeedTape, cloneValue, snapshotLiveRig, restoreLiveRig } from './lib/sim-checkpoint.mjs';

const CLOSED = 0.999, TOL = 1e-6, CLEAR = 0.010, GRIP_OVERLAP = 0.002, TURN_MAX = 5;
const QUICK = process.argv.includes('--quick');
const SEEDS = QUICK ? [7] : [7, 11];
const PROGRAMS = ['drilling', 'trip'];
const WHOLE = ['plain', 'rate2', 'rate3', 'offset10', 'wave'];
const EVENTS = ['up3', 'dn0.2hold', 'dn5', 'stop', 'lost', 'mode', 'reset'];
const PHASES = ['take', 'e30', 'e70', 'held', 'swing'];
// main (be17ff7) ends trip seed 7 and 11 with the model's setback this many stands off the feed's
// (measured with this harness: the trip program's own racking offsets, not a pick-up fault)
const MAIN_SETBACK_OFFSET = 3;

/** Shared per-(program, seed) FeedTape and phase checkpoints for rate=1 cases. */
const PREFIXES = new Map();
function phaseHit(phase, st, s) {
  if (phase === 'take') return !!st;
  if (phase === 'e30') return !!(st && !st.held && s.elevator > 0.3);
  if (phase === 'e70') return !!(st && !st.held && s.elevator > 0.7);
  if (phase === 'held') return !!(st && st.held);
  if (phase === 'swing') return !!(st && st.plumb > 0.3);
  return false;
}

const pipeKey = (t) => (t ? `${t.top.x},${t.top.y},${t.top.z},${t.axis.x},${t.axis.y},${t.axis.z},${t.len}` : '');
const GAP_CACHE = new Map();
function clearanceForState(s) {
  const closed = s.elevator >= CLOSED;
  const stY = s.stringTopY > L.rotaryTopY ? s.stringTopY : 0;
  if (!s.stand && !s.single && !s.build && stY === 0) return null;
  const eu = s.elevatorUp;
  const key = `${s.q}|${s.linkTilt}|${s.elevator}|${eu[0]},${eu[1]},${eu[2]}|${stY}|${pipeKey(s.stand)}|${pipeKey(s.single)}|${pipeKey(s.build)}`;
  let res = GAP_CACHE.get(key);
  if (res !== undefined) return res;
  const pieces = handledPipe(s, L.rotaryTopY);
  if (!pieces.length) { res = null; }
  else {
    let minGrip = Infinity, minGripPart = '', minGripWho = '';
    let minGap = Infinity, minGapPart = '', minGapWho = '';
    let nonFinitePart = '';
    for (const p of elevatorShape(s).parts) {
      const { gap, who } = partPipeGap(p, pieces);
      if (!Number.isFinite(gap)) { nonFinitePart = p.name; break; }
      if (p.kind === 'grip' && closed) {
        if (gap < minGrip) { minGrip = gap; minGripPart = p.name; minGripWho = who; }
      } else {
        if (gap < minGap) { minGap = gap; minGapPart = p.name; minGapWho = who; }
      }
    }
    res = { minGrip, minGripPart, minGripWho, minGap, minGapPart, minGapWho, nonFinitePart };
  }
  if (GAP_CACHE.size >= 65536) GAP_CACHE.clear();
  GAP_CACHE.set(key, res);
  return res;
}

function applyClearance(s, n, r, fail) {
  const c = clearanceForState(s);
  if (!c) return;
  if (c.nonFinitePart) { fail(`non-finite distance ${c.nonFinitePart}, tick ${n}`); return; }
  if (c.minGrip < r.leastGrip) r.leastGrip = c.minGrip;
  if (c.minGrip < -GRIP_OVERLAP - 1e-9) fail(`${c.minGripPart} into ${c.minGripWho} by ${fmt(-c.minGrip, 4)} m (closed faces may overlap ${GRIP_OVERLAP}), tick ${n}`);
  if (c.minGap < r.leastGap) { r.leastGap = c.minGap; r.leastAt = `${c.minGapPart} to ${c.minGapWho}, tick ${n}, q ${fmt(s.q, 2)}, doors ${fmt(s.elevator, 2)}, "${s.label}"`; }
  if (c.minGap < CLEAR - 1e-9) fail(`${c.minGapPart} ${fmt(c.minGap, 4)} m from ${c.minGapWho} (limit ${CLEAR}), tick ${n}, doors ${fmt(s.elevator, 2)}, "${s.label}"`);
}

function getPrefix(program, seed) {
  const key = `${program}:${seed}`;
  let entry = PREFIXES.get(key);
  if (entry) return entry;
  const tape = new FeedTape(program, seed);
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  const wanted = program === 'trip' ? ['take', 'e30', 'e70', 'held'] : ['take', 'e30', 'e70', 'held', 'swing'];
  const phases = new Map();
  const r = { program, seed, kase: 'plain', phase: '-', ticks: 0, takes: 0, holds: 0, returns: 0, flicker: 0, conns: 0, connNoStand: 0, leastGap: Infinity, leastAt: '', leastGrip: Infinity, worstTurn: 0, fails: [], applied: null };
  const fail = (m) => { if (r.fails.length < 6) r.fails.push(m); };
  let now = 0, next = 0, started = false;
  let prev = null, prevHeld = false, take = null, lastReturn = { slot: -1, n: -1e9 }, heldSinceConn = false, prevConn = false;
  let prevUp = null, visitReturns = 0;
  for (let n = 0; n < 2400 * 30; n++) {
    now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = tape.sampleAt(n);
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    } else {
      tape.ensure(n);
    }
    rig.update(DT, now);
    r.ticks++;
    const s = rig.state, live = rig.live, st = live ? live.stand : null, t = s.stand;
    if (st && st !== prev) {
      r.takes++;
      if (st.slot === lastReturn.slot && n - lastReturn.n < 30) r.flicker++;
      take = { top: t.top.clone(), axis: t.axis.clone() };
      if (!started) started = true;
    }
    if (!st && prev && !prevHeld && !prev.stabbed && s.setback[prev.slot]) { r.returns++; lastReturn = { slot: prev.slot, n }; visitReturns++; }
    if (st && st.held && !prevHeld) { r.holds++; heldSinceConn = true; }
    if (s.connected && !prevConn && started && program === 'drilling') { r.conns++; if (!heldSinceConn) r.connNoStand++; heldSinceConn = false; }
    prevConn = s.connected;
    if (started) {
      for (const p of wanted) {
        if (!phases.has(p) && phaseHit(p, st, s)) {
          phases.set(p, {
            n, now, next,
            rigSnap: snapshotLiveRig(rig, now),
            r: cloneValue(r),
            prevHeld,
            take: cloneValue(take),
            lastReturn: { ...lastReturn },
            heldSinceConn,
            prevConn,
            prevUp: prevUp ? prevUp.clone() : null,
            visitReturns,
            started,
          });
        }
      }
      if (phases.size === wanted.length) break;
    }
    if (t && st) {
      if (t.attach === 'elevator' && !(t.latched && s.elevator >= CLOSED)) fail(`stand carried by the elevator with the doors ${fmt(s.elevator, 3)} closed, latched ${t.latched}, tick ${n}`);
      if (!st.held && take) {
        const pinY = t.top.y + t.axis.y * STAND, dPin = Math.abs(pinY - L.setbackY), dTop = t.top.distanceTo(take.top) + t.axis.distanceTo(take.axis);
        if (!(dPin <= TOL) || !(dTop <= TOL)) fail(`stand not yet held moved: pin ${fmt(pinY - L.setbackY, 4)} m off the deck, top ${fmt(dTop, 4)} m, tick ${n}, doors ${fmt(s.elevator, 3)}`);
      }
      if (s.setback[t.slot]) fail(`slot ${t.slot} full while its stand is in hand, tick ${n}`);
    }
    if (started) {
      applyClearance(s, n, r, fail);
      const up = new THREE.Vector3().fromArray(s.elevatorUp);
      if (prevUp) {
        const a = prevUp.angleTo(up) * 180 / Math.PI;
        if (a > r.worstTurn) r.worstTurn = a;
        if (a > TURN_MAX + 1e-9) fail(`elevator turned ${fmt(a, 2)} deg in one tick (limit ${TURN_MAX}), tick ${n}`);
      }
      prevUp = up;
    }
    if (st && st.held) visitReturns = 0;
    if (visitReturns > 1) fail(`${visitReturns} returns in one visit of the block, tick ${n}`);
    if (!st && live && live.visit === null) visitReturns = 0;
    prev = st; prevHeld = !!(st && st.held);
  }
  entry = { tape, phases };
  PREFIXES.set(key, entry);
  return entry;
}

function runCase(program, seed, kase, phase) {
  const rate = { rate2: 2, rate3: 3 }[kase] || 1;
  const whole = WHOLE.includes(kase) && kase !== 'plain';
  let tape = null, feed = null, v, rig, r;
  let now = 0, next = 0, shift = 0, shiftUntil = Infinity, blockUntil = -1, applied = false, started = false, target = null;
  let prev = null, prevHeld = false, take = null, lastReturn = { slot: -1, n: -1e9 }, heldSinceConn = false, prevConn = false;
  let prevUp = null, resetTick = -1, leftLive = false, visitReturns = 0;
  let startN = 0, resumed = false;

  if (rate === 1) {
    const prefix = getPrefix(program, seed);
    tape = prefix.tape;
    const cpPhase = (kase === 'plain' || whole) ? 'take' : phase;
    const cp = prefix.phases.get(cpPhase);
    if (cp) {
      const restored = restoreLiveRig(cp.rigSnap);
      rig = restored.rig;
      v = restored.v;
      now = cp.now;
      next = cp.next;
      r = cloneValue(cp.r);
      r.kase = kase;
      r.phase = phase;
      prevHeld = cp.prevHeld;
      take = cloneValue(cp.take);
      lastReturn = { ...cp.lastReturn };
      heldSinceConn = cp.heldSinceConn;
      prevConn = cp.prevConn;
      prevUp = cp.prevUp ? cp.prevUp.clone() : null;
      visitReturns = cp.visitReturns;
      started = cp.started;
      startN = cp.n;
      resumed = true;
    } else {
      v = new TelemetryValidator();
      rig = makeRig();
      rig.live = new LiveDriver(v);
      rig.setMode('live');
      r = { program, seed, kase, phase, ticks: 0, takes: 0, holds: 0, returns: 0, flicker: 0, conns: 0, connNoStand: 0, leastGap: Infinity, leastAt: '', leastGrip: Infinity, worstTurn: 0, fails: [], applied: null };
    }
  } else {
    feed = new RigFeed({ program, seed });
    v = new TelemetryValidator();
    rig = makeRig();
    rig.live = new LiveDriver(v);
    rig.setMode('live');
    r = { program, seed, kase, phase, ticks: 0, takes: 0, holds: 0, returns: 0, flicker: 0, conns: 0, connNoStand: 0, leastGap: Infinity, leastAt: '', leastGrip: Infinity, worstTurn: 0, fails: [], applied: null };
  }

  const fail = (m) => { if (r.fails.length < 6) r.fails.push(m); };
  let lastN = startN;
  const fc = (n) => (tape ? tape.fcAt(n) : (program === 'trip' ? feed.state.standsRacked : feed.state.connections));

  for (let n = startN; n < 2400 * 30; n++) {
    lastN = n;
    let s, live, st, t;
    if (resumed && n === startN) {
      s = rig.state; live = rig.live; st = live ? live.stand : null; t = s.stand;
    } else {
      if (tape) {
        now += DT * 1000;
        if (now >= next) {
          next += 200;
          const m = tape.sampleAt(n);
          if (now >= shiftUntil) shift = 0;
          if (started && kase === 'offset10') m.blockHeight = +(m.blockHeight + 0.10).toFixed(3);
          if (started && kase === 'wave') m.blockHeight = +(m.blockHeight + (Math.floor(now / 400) % 2 ? 0.3 : -0.3)).toFixed(3);
          if (shift) m.blockHeight = +(m.blockHeight + shift).toFixed(3);
          if (!(now < blockUntil)) { m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
        } else {
          tape.ensure(n);
        }
      } else {
        feed.step(DT * rate); now += DT * 1000;
        if (now >= next) {
          next += 200;
          const m = feed.sample();
          if (now >= shiftUntil) shift = 0;
          if (started && kase === 'offset10') m.blockHeight = +(m.blockHeight + 0.10).toFixed(3);
          if (started && kase === 'wave') m.blockHeight = +(m.blockHeight + (Math.floor(now / 400) % 2 ? 0.3 : -0.3)).toFixed(3);
          if (shift) m.blockHeight = +(m.blockHeight + shift).toFixed(3);
          if (!(now < blockUntil)) { m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
        }
      }
      rig.update(DT, now);
      r.ticks++;
      s = rig.state; live = rig.live; st = live ? live.stand : null; t = s.stand;
      // ledger
      if (st && st !== prev) {
        r.takes++;
        if (st.slot === lastReturn.slot && n - lastReturn.n < 30) r.flicker++;
        take = { top: t.top.clone(), axis: t.axis.clone() };
        if (!started) { started = true; target = null; }
      }
      if (!st && prev && !prevHeld && !prev.stabbed && s.setback[prev.slot]) { r.returns++; lastReturn = { slot: prev.slot, n }; visitReturns++; }
      if (st && st.held && !prevHeld) { r.holds++; heldSinceConn = true; }
      if (s.connected && !prevConn && started && program === 'drilling') { r.conns++; if (!heldSinceConn && !leftLive) r.connNoStand++; heldSinceConn = false; }
      prevConn = s.connected;
    }
    // the event, once, at its phase of the first pick-up
    if (!applied && started && !whole && kase !== 'plain') {
      const hit = phaseHit(phase, st, s);
      if (hit) {
        applied = true; target = fc(n) + 2;
        r.applied = { n, doors: +s.elevator.toFixed(3), held: !!(st && st.held) };
        if (kase === 'up3') { shift = 3; shiftUntil = now + 10000; } else if (kase === 'dn0.2hold') shift = -0.2;
        else if (kase === 'dn5') { shift = -5; shiftUntil = now + 10000; } else if (kase === 'stop') blockUntil = now + 15000;
        else if (kase === 'lost') blockUntil = now + 12000;
        else if (kase === 'mode') { rig.setMode('drilling'); leftLive = true; resetTick = n; }
        else if (kase === 'reset') { rig.reset(); rig.setMode('live'); resetTick = n; }
        // the rest of this tick is measured on the state the event left
        s = rig.state; st = live.stand; t = s.stand;
        if (!st) prevHeld = false;
      }
    }
    if ((whole || kase === 'plain') && started && target === null) { applied = true; target = fc(n) + 2; r.applied = { n }; }
    // per tick: a stand in hand
    if (t && st) {
      if (t.attach === 'elevator' && !(t.latched && s.elevator >= CLOSED)) fail(`stand carried by the elevator with the doors ${fmt(s.elevator, 3)} closed, latched ${t.latched}, tick ${n}`);
      if (!st.held && take) {
        const pinY = t.top.y + t.axis.y * STAND, dPin = Math.abs(pinY - L.setbackY), dTop = t.top.distanceTo(take.top) + t.axis.distanceTo(take.axis);
        if (!(dPin <= TOL) || !(dTop <= TOL)) fail(`stand not yet held moved: pin ${fmt(pinY - L.setbackY, 4)} m off the deck, top ${fmt(dTop, 4)} m, tick ${n}, doors ${fmt(s.elevator, 3)}`);
      }
      if (s.setback[t.slot]) fail(`slot ${t.slot} full while its stand is in hand, tick ${n}`);
    }
    // per tick: elevator to pipe
    if (started) {
      applyClearance(s, n, r, fail);
      const up = new THREE.Vector3().fromArray(s.elevatorUp);
      // a reset and a Live hand-back settle the elevator at once: the ticks the contract exempts
      if (prevUp && n !== resetTick && n !== resetTick + 1) {
        const a = prevUp.angleTo(up) * 180 / Math.PI;
        if (a > r.worstTurn) r.worstTurn = a;
        if (a > TURN_MAX + 1e-9) fail(`elevator turned ${fmt(a, 2)} deg in one tick (limit ${TURN_MAX}), tick ${n}`);
      }
      prevUp = up;
    }
    if (st && st.held) visitReturns = 0;
    if (visitReturns > 1) fail(`${visitReturns} returns in one visit of the block, tick ${n}`);
    if (!st && live && live.visit === null) visitReturns = 0;
    prev = st; prevHeld = !!(st && st.held);
    if (applied && target !== null && fc(n) >= target && !s.stand) break;
    if (leftLive && rig.mode !== 'live' && applied && n > r.applied.n + 30 * 30) break;
  }
  const s = rig.state;
  r.setback = s.setback.filter(Boolean).length; r.feedSetback = tape ? tape.setbackAt(lastN) : feed.state.setback.filter(Boolean).length;
  if (!started) fail('no stand was ever taken');
  else if (!applied) fail('the event never applied');
  else if (!leftLive && fc(lastN) < target) fail(`the feed made ${fc(lastN)} of ${target} connections or stands by the end`);
  if (r.flicker) fail(`${r.flicker} takes within 1 s of a return of the same slot`);
  if (r.connNoStand) fail(`${r.connNoStand} connections made with no stand carried`);
  const off = Math.abs(r.setback - r.feedSetback);
  if (!leftLive && kase !== 'reset' && off > (program === 'trip' ? MAIN_SETBACK_OFFSET : 0)) fail(`setback ${r.setback} in the model, ${r.feedSetback} in the feed`);
  if ((kase === 'plain' || whole) && r.holds < r.takes - (program === 'trip' ? r.returns : 0)) fail(`${r.takes} stands taken, ${r.holds} held`);
  if (kase === 'plain' && r.holds === 0) fail('no stand was held on the plain feed');
  r.ok = !r.fails.length;
  return r;
}

let cases = [];
for (const program of PROGRAMS) for (const seed of SEEDS) {
  for (const k of WHOLE) cases.push([program, seed, k, '-']);
  // in trip the feed racks stands: a stand the model takes at the board is never swung to the well
  // (main takes and puts it back the same way), so there is no swinging phase to change the feed in
  for (const e of EVENTS) for (const p of PHASES) if (!(program === 'trip' && p === 'swing')) cases.push([program, seed, e, p]);
}
// --case program:seed:kind[:phase] runs the cases that match (any part may be *)
const pick = process.argv.indexOf('--case');
if (pick > 0) {
  const want = process.argv[pick + 1].split(':');
  cases = cases.filter((c) => want.every((w, i) => w === '*' || String(c[i]) === w));
}
let failed = 0;
const tot = { takes: 0, holds: 0, returns: 0, conns: 0, connNoStand: 0 };
let least = { gap: Infinity, at: '' }, leastGrip = Infinity, worstTurn = 0;
for (const c of cases) {
  const r = runCase(...c);
  for (const k of Object.keys(tot)) tot[k] += r[k];
  if (r.leastGap < least.gap) least = { gap: r.leastGap, at: `${r.program} ${r.seed} ${r.kase}@${r.phase}: ${r.leastAt}` };
  leastGrip = Math.min(leastGrip, r.leastGrip); worstTurn = Math.max(worstTurn, r.worstTurn);
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  Live ${r.program} seed ${r.seed} ${r.kase}${r.phase === '-' ? '' : '@' + r.phase}: takes ${r.takes}, holds ${r.holds}, returns ${r.returns}${r.program === 'drilling' ? `, connections ${r.conns} (${r.connNoStand} with no stand)` : ''}; least elevator gap ${fmt(r.leastGap, 4)} m, closed faces ${Number.isFinite(r.leastGrip) ? fmt(r.leastGrip, 4) : '-'} m, largest turn ${fmt(r.worstTurn, 2)} deg; setback ${r.setback} (feed ${r.feedSetback}); ${r.ticks} ticks`);
  for (const f of r.fails) console.log(`      ${f}`);
}
console.log(`\ntotals: takes ${tot.takes}, holds ${tot.holds}, returns ${tot.returns}, drilling connections ${tot.conns} (${tot.connNoStand} with no stand)`);
console.log(`least elevator gap to pipe ${fmt(least.gap, 4)} m (limit ${CLEAR}) at ${least.at}; closed gripping faces ${fmt(leastGrip, 4)} m (overlap limit ${GRIP_OVERLAP}); largest turn ${fmt(worstTurn, 2)} deg a tick (limit ${TURN_MAX})`);
console.log(`\n${cases.length - failed}/${cases.length} Live pick-up checks passed`);
process.exit(failed ? 1 : 0);
