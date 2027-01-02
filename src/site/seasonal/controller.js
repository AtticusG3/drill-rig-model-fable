import * as THREE from 'three';
import { resolve, fromQuery } from './holidays.js';
import { SITE_DAYS } from './catalogue.js';
import { discard } from './kit.js';

const RECHECK_MS = 30000;      // look at the date again this often, so a page left open changes day

/**
 * Runs the calendar easter eggs. The visitor's local date picks the day; the simulator's own clock
 * sets the time of day. One base day runs at a time and an ordinary day adds nothing to the scene.
 *
 * It reads two things from the rig: whether it is in Live telemetry mode, and whether site life is on.
 * An overlay day, such as World Suicide Prevention Day, runs alongside whatever else is on.
 * In Live, or with site life off, the day is stopped and taken out of the scene in the same frame.
 * Day modules are not given the rig state. They do get the live traffic and wildlife objects, so a day
 * that directs either must hand it back in `stop`, and must wrap any function it leaves there for site
 * code to call in ctx.guard(fn, fallback), or a fault in it would stop the simulator.
 * ctx.offices holds the toolpusher's and directional driller's office groups, for Earth Hour's windows.
 * A day that changes how they look must put them back in `stop`.
 *
 * ctx.still is true when the visitor's device asks for reduced motion. The day must then show its prop
 * at rest, or nothing, and leave the trucks and animals alone. Lighting may still follow the clock. If
 * the setting changes, the day is stopped and started again, so `start` is the only place to read it.
 *
 * A day module (one file per day in ./days/) exports by default:
 *   id        the catalogue id
 *   start(ctx) builds into ctx.group and returns { update(dt, t), active, stop() }. `active` is true
 *             while there is something to see. `stop` is only for things outside ctx.group; the
 *             controller takes the group away and frees it.
 *   check     what scripts/seasonal-check.mjs runs: { date, hour, seconds, event, onRoad, herd, moves,
 *             restsHidden }. `moves` is for a day with motion, `restsHidden` for one that shows nothing
 *             when still
 *
 * Preview: ?egg=<id> or ?egg=off, &egg_date=YYYY-MM-DD (with THH:MM if wanted), and
 * &egg_overlay=<id> to add an overlay day to whatever is on.
 */
export function createSeasonal({ rig, particles, days, search = '', now = () => new Date(), reducedMotion = () => false }) {
  const modules = new Map();
  const loaders = new Map();
  const pending = new Set();
  const entries = Array.isArray(days)
    ? days.map((d) => [d.id, d])
    : days instanceof Map
      ? [...days.entries()]
      : Object.entries(days);
  for (const [id, entry] of entries) {
    if (typeof entry === 'function') loaders.set(id, entry);
    else if (entry) modules.set(id, entry);
  }
  const known = (id) => modules.has(id) || loaders.has(id);
  const preview = fromQuery(search, { theme: 'egg', date: 'egg_date', overlay: 'egg_overlay' });
  // Only days with an egg compete, so one without cannot hide one that has. The list is fixed here: an egg
  // that breaks later leaves its day empty. A previewed id stays in, so ?egg=<id with no egg> shows nothing.
  const candidates = SITE_DAYS.filter((h) => known(h.id) || h.id === preview.force);
  // an overlay previewed by itself: ?egg=<overlay id> shows that and no base day
  const overlayId = (id) => candidates.some((h) => h.id === id && h.kind === 'overlay' && known(id));
  const force = overlayId(preview.force) ? 'off' : preview.force;
  const asked = [...preview.withOverlays, preview.force].filter(overlayId);
  const opened = now().getTime();
  // a previewed date runs on from there, like a real clock
  const today = () => (preview.date ? new Date(preview.date.getTime() + now().getTime() - opened) : now());
  const state = { day: null, overlayDays: [], running: null, overlays: [], active: false, still: reducedMotion(), error: null };
  let checkedAt = -Infinity;
  const runs = new Map();      // id -> { group, handle }
  let time = 0;

  const { wildlife, traffic, dayNight } = rig;
  const offices = [rig.aux.group, rig.thirdParty.dd];      // the toolpusher's office windows are the only glass in the first
  const clock = {
    get hours() { return dayNight.state.time; },
    get daylight() { return dayNight.state.daylight; },
    get lights() { return dayNight.state.lights; },
  };

  function stop(id) {
    if (!runs.has(id)) return;
    const { group, handle } = runs.get(id);
    runs.delete(id);
    if (state.running === id) state.running = null;
    state.overlays = state.overlays.filter((o) => o !== id);
    discard(group);
    try { if (handle && handle.stop) handle.stop(); } catch (e) { fail(id, e); }
  }

  // an egg that breaks is dropped for the session: it must never take the simulator down with it
  function fail(id, e) {
    if (!known(id)) return;      // already dropped and reported
    const msg = e && typeof e === 'object' && 'message' in e ? e.message : String(e);
    state.error = `${id}: ${msg}`;
    console.warn(`Easter egg stopped (${state.error})`);
    modules.delete(id);
    loaders.delete(id);
    pending.delete(id);
    stop(id);
  }

  // Wraps a function that site code outside this controller will call. If it throws, the egg is dropped
  // and the caller gets `fallback`, then and on every later call.
  const guardFor = (id) => (fn, fallback) => (...args) => {
    if (!modules.has(id)) return fallback;
    try { return fn(...args); } catch (e) { fail(id, e); return fallback; }
  };

  function start(id) {
    const group = new THREE.Group();
    group.name = `Seasonal:${id}`;
    const run = { group, handle: null };
    runs.set(id, run);
    try {
      run.handle = modules.get(id).start({ group, clock, particles, wildlife, traffic, offices, still: state.still, guard: guardFor(id) });
      rig.scene.add(group);
      if (overlayId(id)) state.overlays.push(id); else state.running = id;
    } catch (e) { fail(id, e); }
  }

  function load(id) {
    if (pending.has(id) || !loaders.has(id)) return;
    const loader = loaders.get(id);
    const stillAtLoad = state.still;
    pending.add(id);
    let promise;
    try {
      promise = Promise.resolve(loader());
    } catch (e) {
      fail(id, e);
      return;
    }
    promise.then((mod) => {
      pending.delete(id);
      if (!known(id)) return;
      if (!mod || typeof mod.start !== 'function') {
        fail(id, new Error('invalid seasonal module'));
        return;
      }
      modules.set(id, mod);
      loaders.delete(id);
      // Ignore stale completions if Live mode, site life, reduced motion, or the active date changed while loading.
      if (!rig.site.enabled || rig.animator.mode === 'live') return;
      if (reducedMotion() !== stillAtLoad || state.still !== stillAtLoad) return;
      if (runs.has(id)) return;
      const { base, overlays } = resolve(today(), candidates, { force });
      const activeIds = [base ? base.id : null, ...overlays.map((h) => h.id), ...asked];
      if (!activeIds.includes(id)) return;
      if (state.day !== id && !state.overlayDays.includes(id)) return;
      start(id);
    }, (e) => {
      fail(id, e);
    });
  }

  function update(dt) {
    time += dt;
    const ms = now().getTime();
    if (Math.abs(ms - checkedAt) >= RECHECK_MS) {
      checkedAt = ms;
      const { base, overlays } = resolve(today(), candidates, { force });
      state.day = base ? base.id : null;
      state.overlayDays = [...new Set([...overlays.map((h) => h.id), ...asked])];
    }
    const allowed = rig.site.enabled && rig.animator.mode !== 'live';
    const want = allowed ? [state.day, ...state.overlayDays].filter(known) : [];
    const changed = reducedMotion() !== state.still;
    if (changed) state.still = !state.still;
    for (const id of [...runs.keys()]) if (changed || !want.includes(id)) stop(id);
    for (const id of want) {
      if (runs.has(id)) continue;
      if (modules.has(id)) start(id);
      else load(id);
    }
    state.active = false;
    for (const [id, run] of [...runs]) {
      try {
        if (run.handle.update) run.handle.update(dt, time);
        if (run.handle.active) state.active = true;
      } catch (e) { fail(id, e); }
    }
  }

  return { state, update };
}
