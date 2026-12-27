import * as THREE from 'three';
import { resolve, fromQuery } from './holidays.js';
import { SITE_DAYS } from './catalogue.js';
import { discard } from './kit.js';

const RECHECK_MS = 30000;      // look at the date again this often, so a page left open changes day

/**
 * Runs the calendar easter eggs. The visitor's local date picks the day; the simulator's own clock
 * sets the time of day. Only one day runs at a time and an ordinary day adds nothing to the scene.
 *
 * It reads two things from the rig: whether it is in Live telemetry mode, and whether site life is on.
 * In Live, or with site life off, the day is stopped and taken out of the scene in the same frame.
 * Day modules are never given the rig state, so they cannot write to it.
 *
 * A day module (one file per day in ./days/) exports by default:
 *   id        the catalogue id
 *   start(ctx) builds into ctx.group and returns { update(dt, t), active, stop() }. `active` is true
 *             while there is something to see. `stop` is only for things outside ctx.group; the
 *             controller takes the group away and frees it.
 *   check     what scripts/seasonal-check.mjs runs: { date, hour, seconds, event, onRoad }
 *
 * Preview: ?egg=<id> or ?egg=off, and &egg_date=YYYY-MM-DD (with THH:MM if wanted).
 */
export function createSeasonal({ rig, particles, days, search = '', now = () => new Date() }) {
  const modules = new Map(days.map((d) => [d.id, d]));
  const preview = fromQuery(search, { theme: 'egg', date: 'egg_date', overlay: 'egg_overlay' });
  // Only days with an egg compete, so one without cannot hide one that has. The list is fixed here: an egg
  // that breaks later leaves its day empty. A previewed id stays in, so ?egg=<id with no egg> shows nothing.
  const candidates = SITE_DAYS.filter((h) => modules.has(h.id) || h.id === preview.force);
  const opened = now().getTime();
  // a previewed date runs on from there, like a real clock
  const today = () => (preview.date ? new Date(preview.date.getTime() + now().getTime() - opened) : now());
  const state = { day: null, running: null, active: false, error: null };
  let checkedAt = -Infinity;
  let run = null;              // { id, group, handle }
  let time = 0;

  const { wildlife, traffic, dayNight } = rig;
  const clock = {
    get hours() { return dayNight.state.time; },
    get daylight() { return dayNight.state.daylight; },
    get lights() { return dayNight.state.lights; },
  };

  function stop() {
    if (!run) return;
    const { group, handle } = run;
    run = null;
    state.running = null;
    state.active = false;
    discard(group);
    if (handle && handle.stop) handle.stop();
  }

  // an egg that breaks is dropped for the session: it must never take the simulator down with it
  function fail(id, e) {
    state.error = `${id}: ${e.message}`;
    console.warn(`Easter egg stopped (${state.error})`);
    modules.delete(id);
    try { stop(); } catch { /* already out of the scene and reported */ }
  }

  function start(id) {
    const group = new THREE.Group();
    group.name = `Seasonal:${id}`;
    run = { id, group, handle: null };
    try {
      run.handle = modules.get(id).start({ group, clock, particles, wildlife, traffic });
      rig.scene.add(group);
      state.running = id;
    } catch (e) { fail(id, e); }
  }

  function update(dt) {
    time += dt;
    const ms = now().getTime();
    if (Math.abs(ms - checkedAt) >= RECHECK_MS) {
      checkedAt = ms;
      const { base } = resolve(today(), candidates, { force: preview.force });
      state.day = base ? base.id : null;
    }
    const want = rig.site.enabled && rig.animator.mode !== 'live' && modules.has(state.day) ? state.day : null;
    if (run && run.id !== want) stop();
    if (want && !run) start(want);
    if (!run) return;
    try {
      if (run.handle.update) run.handle.update(dt, time);
      state.active = !!run.handle.active;
    } catch (e) { fail(run.id, e); }
  }

  return { state, update };
}
