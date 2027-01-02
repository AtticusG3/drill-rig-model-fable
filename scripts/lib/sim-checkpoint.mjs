// Deterministic checkpointing and feed-tape sharing for headless Live simulation checks.
// Used by scripts/stage7-handback.mjs and scripts/stage71-live-unlatched.mjs to advance each
// shared (program, seed) prefix once instead of restarting from t=0 for every test case.
import * as THREE from 'three';
import { makeRig, DT } from './stage7-harness.mjs';
import { TelemetryValidator } from '../../src/telemetry/validator.js';
import { LiveDriver } from '../../src/telemetry/liveDriver.js';
import { RigFeed } from './rig-feed.mjs';

/** Deep clone preserving THREE.Vector3, Map, Set, Array, and plain objects. */
export function cloneValue(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof THREE.Vector3) return v.clone();
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = cloneValue(v[i]);
    return out;
  }
  if (v instanceof Map) {
    const out = new Map();
    for (const [k, val] of v.entries()) out.set(k, cloneValue(val));
    return out;
  }
  if (v instanceof Set) {
    const out = new Set();
    for (const val of v.values()) out.add(cloneValue(val));
    return out;
  }
  const out = {};
  for (const k of Object.keys(v)) out[k] = cloneValue(v[k]);
  return out;
}

/** Snapshot a ModeController in Live mode (seq inactive) together with its LiveDriver and TelemetryValidator. */
export function snapshotLiveRig(rig, now = 0) {
  if (rig.seq && rig.seq.active) throw new Error('snapshotLiveRig requires an inactive sequencer (Live mode)');
  const live = rig.live;
  const v = live ? live.validator : null;
  return {
    now,
    state: cloneValue(rig.state),
    ctrl: {
      mode: rig.mode,
      pending: rig.pending,
      refusal: rig.refusal,
      hoistTarget: rig.hoistTarget,
      handingOver: rig.handingOver,
      simSpeed: rig.simSpeed,
      paused: rig.paused,
      liveSpell: cloneValue(rig.liveSpell ?? null),
      keptRpmSet: rig.keptRpmSet,
    },
    live: live ? {
      flags: cloneValue(live.flags),
      snap: cloneValue(live.snap),
      activity: live.activity,
      inSlips: live.inSlips,
      setQ: live.setQ,
      stand: cloneValue(live.stand),
      visit: live.visit,
      speed: live.speed,
      attached: live.attached,
      first: live.first,
    } : null,
    validator: v ? {
      config: cloneValue(v.config),
      ch: cloneValue(v.ch),
      slips: cloneValue(v.slips),
      inferredSlips: v.inferredSlips,
      pumps: v.pumps,
      flags: cloneValue(v.flags),
      lastRx: v.lastRx,
      lastTs: v.lastTs,
      stats: cloneValue(v.stats),
      conflictSince: cloneValue(v.conflictSince),
      unknownKeys: cloneValue(v.unknownKeys),
    } : null,
  };
}

/** Restore an independent ModeController + TelemetryValidator + LiveDriver from a snapshot. */
export function restoreLiveRig(snap) {
  const rig = makeRig();
  const v = new TelemetryValidator();
  const live = new LiveDriver(v);
  rig.live = live;

  const s = rig.state;
  for (const k of Object.keys(s)) delete s[k];
  Object.assign(s, cloneValue(snap.state));

  Object.assign(rig, {
    mode: snap.ctrl.mode,
    pending: snap.ctrl.pending,
    refusal: snap.ctrl.refusal,
    hoistTarget: snap.ctrl.hoistTarget,
    handingOver: snap.ctrl.handingOver,
    simSpeed: snap.ctrl.simSpeed,
    paused: snap.ctrl.paused,
    liveSpell: cloneValue(snap.ctrl.liveSpell),
    keptRpmSet: snap.ctrl.keptRpmSet,
  });

  if (snap.validator) {
    v.config = cloneValue(snap.validator.config);
    v.ch = cloneValue(snap.validator.ch);
    v.slips = cloneValue(snap.validator.slips);
    v.inferredSlips = snap.validator.inferredSlips;
    v.pumps = snap.validator.pumps;
    v.flags = cloneValue(snap.validator.flags);
    v.lastRx = snap.validator.lastRx;
    v.lastTs = snap.validator.lastTs;
    v.stats = cloneValue(snap.validator.stats);
    v.conflictSince = cloneValue(snap.validator.conflictSince);
    v.unknownKeys = cloneValue(snap.validator.unknownKeys);
  }

  if (snap.live) {
    live.flags = cloneValue(snap.live.flags);
    live.snap = cloneValue(snap.live.snap);
    live.activity = snap.live.activity;
    live.inSlips = snap.live.inSlips;
    live.setQ = snap.live.setQ;
    live.stand = cloneValue(snap.live.stand);
    live.visit = snap.live.visit;
    live.speed = snap.live.speed;
    live.attached = snap.live.attached;
    live.first = snap.live.first;
  }

  return { rig, v, live, now: snap.now };
}

/**
 * Lazily recorded deterministic RigFeed stream for a fixed (program, seed) at rate 1 (DT = 1/30 s).
 * Multiple cases sharing (program, seed) read the exact same feed messages and counters without
 * running duplicate RigFeed ModeController simulations.
 */
export class FeedTape {
  constructor(program, seed) {
    this.program = program;
    this.seed = seed;
    this.feed = new RigFeed({ program, seed });
    this.ticks = 0;
    this.now = 0;
    this.next = 0;
    this.samples = new Map();
    this.fc = [];
    this.setback = [];
  }

  /** Ensure the tape is computed through tick index `n` (0-based). */
  ensure(n) {
    while (this.ticks <= n) {
      const idx = this.ticks;
      this.feed.step(DT);
      this.now += DT * 1000;
      if (this.now >= this.next) {
        this.next += 200;
        this.samples.set(idx, this.feed.sample());
      }
      const st = this.feed.state;
      this.fc.push(this.program === 'trip' ? st.standsRacked : st.connections);
      let sb = 0;
      for (let i = 0; i < st.setback.length; i++) if (st.setback[i]) sb++;
      this.setback.push(sb);
      this.ticks++;
    }
  }

  /** Return a fresh copy of the telemetry sample at tick `n` (or null if no sample on tick `n`). */
  sampleAt(n) {
    this.ensure(n);
    const m = this.samples.get(n);
    return m ? { ...m } : null;
  }

  fcAt(n) {
    this.ensure(n);
    return this.fc[n];
  }

  setbackAt(n) {
    this.ensure(n);
    return this.setback[n];
  }
}
