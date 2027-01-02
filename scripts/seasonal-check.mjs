// Calendar easter egg check. Runs whatever day modules are in src/site/seasonal/days/ against the
// whole site in Node, with no browser:
//   calendar   the skill's calendar test passes on the port, and Friday the 13th is left out
//              and a day with no egg of its own does not hide one that has
//   ordinary   an ordinary day adds nothing to the scene, and trucks and animals do what they did before the eggs
//   per day    it starts, shows something, finishes, and leaves the scene as it found it
//              it stays within 8 extra draw calls, off the drill floor and clear of the truck routes
//              nothing shows in Live telemetry mode or with site life off, and it comes back after
//              the rig state is identical, tick by tick, with the egg on and off
//              so are the trucks and animals, apart from what the day may direct: a day with onRoad may
//              slow trucks through traffic.state.roadUser, and a day with herd may send animals about
//              with reduced motion on, it holds still, raises no dust and leaves trucks and animals alone
//              a day that moves says so with check.moves, and changes over when the setting changes
//              it throws no error in any of these runs, nor at any hour of the day
//   extras     scripts/seasonal/<id>.mjs, if there is one, checks what is special to that day
// It does not render anything: look at a day in a browser before you merge it.
//   npm run check:eggs            every day
//   npm run check:eggs -- easter  one day
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import * as THREE from 'three';
import { buildRigScene, disposeRigScene } from './lib/rig-scene.mjs';
import { Report } from './lib/stage7-harness.mjs';
import { siteTrace } from './lib/site-trace.mjs';
import { createSeasonal } from '../src/site/seasonal/controller.js';
import { SITE_DAYS } from '../src/site/seasonal/catalogue.js';
import { routeClearance } from '../src/site/vehicles.js';
import { LAYOUT as L } from '../src/layout.js';

const DT = 1 / 30;
const MAX_CALLS = 8;
const ORDINARY = '2026-06-03';
// What the trucks and animals do in the session in scripts/lib/site-trace.mjs. First recorded on main at
// be17ff7, before the eggs; recorded again when the cattle were rebuilt on purpose (they now lie down,
// step on while grazing and keep apart), and again for the rebuilt horses (stride-timed legs). The trucks half of the trace is the same as main's,
// 3939938c30d3acf022a13a2b4fcd91e196ed87cfd2b31f85080fcd5dfb9e9041. If you change the trucks or animals on
// purpose, record the new value from the failure line.
const SITE_TRACE = '714a49859d3159d4976174195d03a55451dde477083ec06f47cf6c50bb26def5';
const root = new URL('../', import.meta.url);
const daysDir = new URL('src/site/seasonal/days/', root);
const files = fs.existsSync(daysDir) ? fs.readdirSync(daysDir).filter((f) => f.endsWith('.js')).sort() : [];
const allDays = await Promise.all(files.map(async (f) => (await import(new URL(f, daysDir))).default));
const only = process.argv[2];
const days = only ? allDays.filter((d) => d.id === only) : allDays;
if (only && !days.length) { console.error(`No day module called ${only}`); process.exit(1); }

const report = new Report('easter egg checks');
const dateOf = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const dayAfter = (d) => new Date(d.getTime() + 864e5);
const eggGroups = (rig) => rig.scene.children.filter((o) => o.name.startsWith('Seasonal:'));
/** Every object in the scene. With `id`, leaves out another day's egg (31 December follows Christmas). */
const uuids = (rig, id) => {
  const out = [];
  for (const c of rig.scene.children) if (!id || !c.name.startsWith('Seasonal:') || c.name === `Seasonal:${id}`) c.traverse((o) => out.push(o.uuid));
  return out.join();
};

let runCount = 0;              // how many sites were made for the day being checked
const runErrors = new Set();   // seasonal errors seen in any run of the day being checked

/** Whether day `id` is running, as the base day or an overlay. */
const running = (rig, id) => rig.seasonal.state.running === id || rig.seasonal.state.overlays.includes(id);

/** A site with the eggs wired in and a calendar the check can move. */
function makeSite({ date = ORDINARY, search = '', hour = 10, eggs = true, days: modules = allDays, reduced = false } = {}) {
  const rig = buildRigScene();
  rig.dayNight.setTime(hour);
  const calendar = { date: dateOf(date) };
  const visitor = { reduced, puffs: 0, dust: [] };      // the device's reduced motion setting, and [slot, life] of each particle the eggs have raised
  const particles = Object.create(rig.particles, { emit: { value: (...a) => { const slot = rig.particles.cursor; rig.particles.emit(...a); visitor.puffs++; visitor.dust.push([slot, rig.particles.span[slot]]); } } });
  if (eggs) rig.seasonal = createSeasonal({ rig, particles, days: modules, search, now: () => calendar.date, reducedMotion: () => visitor.reduced });
  runCount++;
  const captureError = () => { if (rig.seasonal && rig.seasonal.state.error) runErrors.add(rig.seasonal.state.error); };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    captureError();
    disposeRigScene(rig);
  };
  return {
    rig,
    calendar,
    visitor,
    dispose,
    run(seconds, each) {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        rig.step(DT);
        if (each && each(i * DT) === false) break;
      }
      captureError();
    },
  };
}

/** Most draw calls a group can cost: one per visible part in the picture, one more if it casts a shadow. */
function drawCalls(group) {
  let n = 0;
  const visit = (o) => {
    if (!o.visible) return;
    if ((o.isMesh || o.isPoints || o.isLine) && !(o.isInstancedMesh && o.count === 0)) {
      const parts = Array.isArray(o.material) ? o.material.length : 1;
      n += parts * (o.castShadow ? 2 : 1);
    }
    o.children.forEach(visit);
  };
  visit(group);
  return n;
}

/** Where every part of an egg is and what shape it has: changes when anything in it moves. */
function pose(group) {
  const out = [];
  group.traverse((o) => {
    const { geometry: g, material: m } = o;
    out.push(o.visible, ...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
    if (g) out.push(g.attributes.position.version);
    if (o.isInstancedMesh) out.push(o.count, o.instanceMatrix.version);
    if (m && m.uniforms) for (const [k, u] of Object.entries(m.uniforms)) if (k !== 'uScale') out.push(JSON.stringify(u.value));
  });
  return out.join();
}

/** How every part of an egg is lit: constant while the site clock is held, unless something flickers. */
function glow(group) {
  const out = [];
  group.traverse((o) => { for (const m of [].concat(o.material || [])) out.push(m.uuid, m.color?.getHex(), m.color?.r, m.emissive?.getHex(), m.emissiveIntensity, m.opacity); });
  return out.join();
}

/** World boxes of the visible parts of a group, one per part that was baked into a merged mesh. */
function partBoxes(group) {
  const out = [];
  group.updateWorldMatrix(true, true);
  group.traverseVisible((o) => {
    if (!o.isMesh || o.userData.ignoreClearance) return;
    const merged = o.userData.mergedParts;
    if (merged) merged.boxes.forEach((b, i) => out.push(b.clone().applyMatrix4(new THREE.Matrix4().fromArray(merged.matrices, i * 16)).applyMatrix4(o.matrixWorld)));
    else out.push(new THREE.Box3().setFromObject(o));
  });
  return out;
}

/** Hash of the full rig state on every tick of a run that changes mode, so any write shows up. */
function rigTrace({ search, hour }) {
  const site = makeSite({ search, hour, eggs: search !== undefined });
  try {
    const { rig } = site;
    const hash = crypto.createHash('sha256');
    let ticks = 0;
    let shown = 0;
    const modes = new Set();
    rig.animator.onTick = () => {
      const a = rig.animator;
      hash.update(JSON.stringify([a.mode, a.pending, a.refusal, a.hoistTarget, a.simSpeed, a.paused, a.state]));
      modes.add(a.mode);
      ticks++;
    };
    const each = () => { if (rig.seasonal && rig.seasonal.state.active) shown++; };
    for (const [mode, seconds] of [['drilling', 100], ['hoisting', 150], ['tripIn', 60], ['idle', 20]]) {
      rig.animator.setMode(mode);
      site.run(seconds, each);
    }
    return { hash: hash.digest('hex'), ticks, shown, modes: [...modes] };
  } finally {
    site.dispose();
  }
}

/** What the trucks and animals do at `hour`, with an egg or without. */
const plainTraces = new Map();
function traceAt(hour, id, unplugRoadUser = false, reduced = false) {
  if (!id && plainTraces.has(hour)) return plainTraces.get(hour);
  const site = makeSite({ hour, search: `?egg=${id || 'off'}`, reduced });
  try {
    const { rig } = site;
    // with the hook unplugged, anything that still changes the trucks was written to them directly
    if (unplugRoadUser) Object.defineProperty(rig.traffic.state, 'roadUser', { get: () => null, set() {} });
    const trace = siteTrace(rig);
    if (!id) plainTraces.set(hour, trace);
    return trace;
  } finally {
    site.dispose();
  }
}

/* ---------------- calendar ---------------- */
const repoRoot = path.resolve(import.meta.dirname, '..');
const cal = spawnSync(process.execPath, [path.join(repoRoot, '.agents/skills/calendar-easter-eggs/scripts/test_holidays.mjs'), path.join(repoRoot, 'src/site/seasonal/holidays.js')], { encoding: 'utf8' });
report.check('CAL', "the skill's calendar test passes on the port", cal.status === 0, (cal.stdout + (cal.status ? cal.stderr : '')).trim());
report.check('CAL', 'Friday the 13th is left out of the site catalogue', !SITE_DAYS.some((h) => h.id === 'friday13'), `${new Set(SITE_DAYS.map((h) => h.id)).size} days`);
report.check('CAL', 'every day module is in the catalogue, once', allDays.every((d) => SITE_DAYS.some((h) => h.id === d.id)) && new Set(allDays.map((d) => d.id)).size === allDays.length, allDays.map((d) => d.id).join(', ') || 'no day modules');
report.check('CAL', 'every day filename stem matches its exported id', files.every((f, i) => f.slice(0, -3) === allDays[i].id), `${files.length} day files`);

// a catalogue day with no egg of its own must not hide one that has, and Halloween itself and the whole
// of Easter are kept even once the other day has one
for (const [date, id, hider] of [['2027-10-31', 'halloween', 'Grandparents Day'], ['2027-03-27', 'easter', 'Earth Hour'], ['2029-04-01', 'easter', "April Fools' Day"], ['2029-03-31', 'easter', 'Earth Hour']]) {
  if (!allDays.some((d) => d.id === id)) continue;       // that egg is not on this branch
  const s = makeSite({ date });
  try {
    s.run(1);
    report.check('CAL', `${date} runs ${id}: ${hider} does not hide it, built or not`, s.rig.seasonal.state.running === id, `running ${s.rig.seasonal.state.running}`);
  } finally {
    s.dispose();
  }
}

/* ---------------- priority and overlays, with stand-in eggs for every day so the order cannot depend on what is built ---------------- */
{
  const stand = [...new Set(SITE_DAYS.map((h) => h.id))].filter((id) => id !== 'remembrance-minute').map((id) => ({ id, start: ({ group }) => { group.add(new THREE.Object3D()); return { active: true }; } }));
  const at = (date, search = '', eggs = stand) => {
    const s = makeSite({ date, search, days: eggs });
    s.run(1);
    return s;
  };
  const on = (s) => [s.rig.seasonal.state.running, ...s.rig.seasonal.state.overlays].join(' + ');
  const cases = [
    ['2027-10-31', 'halloween', 'Halloween keeps 31 October from Grandparents Day'], ['2026-10-25', 'grandparents', 'Grandparents Day keeps the other Sundays'],
    ['2027-03-26', 'easter', 'Good Friday'], ['2027-03-27', 'easter', 'Easter Saturday beats Earth Hour'], ['2029-04-01', 'easter', "Easter Sunday beats April Fools' Day"], ['2027-03-29', 'easter', 'Easter Monday'],
    ['2038-04-25', 'anzac', 'Anzac Day still beats Easter Sunday'], ['2026-03-28', 'earth-hour', 'Earth Hour outside Easter'], ['2026-04-01', 'aprilfools', "April Fools' Day outside Easter"],
    ['2026-09-10', 'ruok + suicide-prevention', 'an overlay runs alongside a base day'], ['2025-09-10', ' + suicide-prevention', 'and by itself'],
  ];
  for (const [date, want, why] of cases) {
    const s = at(date);
    try { const got = on(s); report.check('PRI', `${date}: ${why}`, got === want, `running ${got}`); } finally { s.dispose(); }
  }
  for (const [search, want] of [['?egg=towel&egg_overlay=suicide-prevention', 'towel + suicide-prevention'], ['?egg=suicide-prevention', ' + suicide-prevention'], ['?egg_overlay=suicide-prevention', ' + suicide-prevention'], ['?egg=off', '']]) {
    const s = at(ORDINARY, search);
    try { const got = on(s); report.check('PRI', `preview ${search}`, got === want, `running ${got || 'nothing'}`); } finally { s.dispose(); }
  }
  const s = at('2026-09-10');
  try {
    const both = eggGroups(s.rig).length;
    s.rig.site.enabled = false;
    s.run(1);
    const off = eggGroups(s.rig).length;
    s.rig.site.enabled = true;
    s.run(1);
    s.calendar.date = dateOf('2026-09-11');
    s.run(1);
    report.check('PRI', 'base and overlay are both removed with site life off, and when the day ends', both === 2 && off === 0 && eggGroups(s.rig).length === 0, `${both}, ${off}, ${eggGroups(s.rig).length} in the scene`);
  } finally {
    s.dispose();
  }
  const broken = at('2026-09-10', '', stand.map((d) => (d.id === 'suicide-prevention' ? { id: d.id, start() { throw new Error('test'); } } : d)));
  try {
    report.check('PRI', 'a broken overlay does not take the base day with it', on(broken) === 'ruok', broken.rig.seasonal.state.error);
  } finally {
    broken.dispose();
  }
}

/* ---------------- lazy loading, caching, stale completions, and import failure ---------------- */
{
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };
  const makeStub = (id, starts) => ({
    id,
    start({ group, still }) {
      starts.push({ id, still });
      group.add(new THREE.Object3D());
      return { active: true };
    },
  });

  // Ordinary day invokes zero loaders
  const calls = [];
  const lazyAll = Object.fromEntries(
    [...new Set(SITE_DAYS.map((h) => h.id))].map((id) => [id, () => { calls.push(id); return Promise.resolve(makeStub(id, [])); }]),
  );
  const ord = makeSite({ date: ORDINARY, days: lazyAll });
  try {
    ord.run(1);
    await flush();
    report.check('LAZY', 'ordinary day invokes zero lazy loaders', calls.length === 0 && !ord.rig.seasonal.state.running, `${calls.length} loaders called`);
  } finally {
    ord.dispose();
  }

  // Matched base day + overlay load once, cache across stop/start
  const loaded = [];
  const starts = [];
  const cachedMap = {
    easter: () => { loaded.push('easter'); return Promise.resolve(makeStub('easter', starts)); },
    'suicide-prevention': () => { loaded.push('suicide-prevention'); return Promise.resolve(makeStub('suicide-prevention', starts)); },
    halloween: () => { loaded.push('halloween'); return Promise.resolve(makeStub('halloween', starts)); },
  };
  const hit = makeSite({ date: ORDINARY, search: '?egg=easter&egg_overlay=suicide-prevention', days: cachedMap });
  try {
    hit.run(DT);
    await flush();
    hit.run(DT);
    const firstRun = hit.rig.seasonal.state.running === 'easter' && hit.rig.seasonal.state.overlays.includes('suicide-prevention');
    hit.rig.site.enabled = false;
    hit.run(DT);
    hit.rig.site.enabled = true;
    hit.run(DT);
    const cachedRun = hit.rig.seasonal.state.running === 'easter' && hit.rig.seasonal.state.overlays.includes('suicide-prevention');
    report.check('LAZY', 'loads only matched base/overlay chunks once and caches across restarts', firstRun && cachedRun && loaded.length === 2 && !loaded.includes('halloween'), `loaded: ${loaded.join(', ')}`);
  } finally {
    hit.dispose();
  }

  // Stale completions ignored for Live mode, site life off, reduced motion change, and date change
  for (const [label, mutate, afterFrameStarts] of [
    ['Live mode', (s) => s.rig.animator.setMode('live'), false],
    ['site life off', (s) => { s.rig.site.enabled = false; }, false],
    ['reduced motion change', (s) => { s.visitor.reduced = true; }, true],
    ['active date change', (s) => { s.calendar.date = dateOf(ORDINARY); }, false],
  ]) {
    const def = deferred();
    const sStarts = [];
    const s = makeSite({ date: '2026-04-05', days: { easter: () => def.promise } });
    try {
      s.run(DT);
      mutate(s);
      def.resolve(makeStub('easter', sStarts));
      await flush();
      const staleIgnored = !running(s.rig, 'easter') && eggGroups(s.rig).length === 0 && sStarts.length === 0;
      let recovered = true;
      if (afterFrameStarts) {
        s.run(DT);
        recovered = running(s.rig, 'easter') && sStarts.length === 1 && sStarts[0].still === true;
      }
      report.check('LAZY', `stale completion ignored when ${label} changes while loading`, staleIgnored && recovered, `starts immediately: ${sStarts.length}`);
    } finally {
      s.dispose();
    }
  }

  // Dynamic import failure routes through fail() and does not disrupt simulator or retry
  let failCalls = 0;
  const brokenSite = makeSite({ date: ORDINARY, search: '?egg=easter', days: { easter: () => { failCalls++; return Promise.reject(new Error('chunk 404')); } } });
  try {
    brokenSite.run(DT);
    await flush();
    brokenSite.run(1);
    report.check('LAZY', 'dynamic import failure routes through fail() without retry', failCalls === 1 && brokenSite.rig.seasonal.state.error === 'easter: chunk 404' && !running(brokenSite.rig, 'easter'), `${failCalls} attempt(s), error=${brokenSite.rig.seasonal.state.error}`);
  } finally {
    brokenSite.dispose();
  }
}

/* ---------------- ordinary day and preview ---------------- */
{
  const s = makeSite();
  try {
    const before = uuids(s.rig);
    s.run(30);
    report.check('ORD', `an ordinary day (${ORDINARY}) adds nothing to the scene`, uuids(s.rig) === before && !s.rig.seasonal.state.running && !s.rig.seasonal.state.error);
  } finally {
    s.dispose();
  }
  const ordTraceSite = makeSite();
  try {
    const trace = siteTrace(ordTraceSite.rig);
    report.check('ORD', 'trucks and animals run an ordinary day exactly as they did before the eggs', trace.hash === SITE_TRACE && trace.trips > 0, `${trace.ticks} ticks, ${trace.trips} truck trips, ${trace.hash}`);
  } finally {
    ordTraceSite.dispose();
  }
}

/* ---------------- each day ---------------- */
for (const day of days) {
  const { date, hour, seconds, event = false, onRoad = false, herd = false, moves = false, restsHidden = false } = day.check;
  const id = day.id;
  runCount = 0;
  runErrors.clear();

  // start, show, finish, clean up, on its own date with no preview
  let first = null, ended = null, calls = 0, clear = Infinity, floorHits = 0, puffs = 0;
  const poses = new Set();
  {
    const s = makeSite({ date, hour });
    try {
      const { rig } = s;
      const before = uuids(rig);
      s.run(seconds, (t) => {
        const st = rig.seasonal.state;
        if (st.active && first === null) first = t;
        if (!st.active && first !== null && ended === null) ended = t;
        const g = eggGroups(rig)[0];
        if (!g) return;
        calls = Math.max(calls, drawCalls(g));
        if (poses.size < 3) poses.add(pose(g));
        if (Math.round(t / DT) % 60 === 0) {
          const boxes = partBoxes(g);
          for (const b of boxes) if (b.max.x > -L.floorX / 2 && b.min.x < L.floorX / 2 && b.max.z > -L.floorZ / 2 && b.min.z < L.floorZ / 2) floorHits++;
          if (!onRoad) for (const r of Object.values(rig.traffic.routes)) clear = Math.min(clear, routeClearance(r, boxes).min);
        }
      });
      puffs = s.visitor.puffs;
      const err = rig.seasonal.state.error;
      report.check(id, `starts on ${date} at ${hour}:00 site time and shows something`, first !== null && !err, err || `first seen after ${first === null ? 'never' : first.toFixed(1)} s`);
      if (event) report.check(id, 'finishes by itself and waits for its next turn', ended !== null, ended === null ? `still going after ${seconds} s` : `finished after ${ended.toFixed(1)} s`);
      let night = 0;
      {
        const p = makeSite({ search: `?egg=${id}`, date, hour: 20 });
        try {
          p.run((first === null ? 1 : first) + 2);
          for (const g of eggGroups(p.rig)) night = Math.max(night, drawCalls(g));
        } finally {
          p.dispose();
        }
      }
      report.check(id, `at most ${MAX_CALLS} extra draw calls at ${hour}:00 and 20:00, shadow pass included`, calls <= MAX_CALLS && night <= MAX_CALLS, `${calls} by day, ${night} at 20:00`);
      report.check(id, onRoad ? 'off the drill floor (road user: see its own check for traffic)' : 'off the drill floor and at least 0.3 m clear of both truck routes', floorHits === 0 && clear > 0.3, clear === Infinity ? 'nothing in reach of the trucks' : `closest ${clear.toFixed(2)} m`);

      // the day ends on a page that is still open
      let freed = 0, owned = 0;
      for (const g of eggGroups(rig)) g.traverse((o) => { if (o.geometry) { owned++; o.geometry.addEventListener('dispose', () => freed++); } });
      const entry = SITE_DAYS.find((h) => h.id === id);
      const inDay = (d) => entry.rule(d.getFullYear() - 1).concat(entry.rule(d.getFullYear())).some(([a, b]) => { const n = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); return n >= a && n <= b; });
      while (inDay(s.calendar.date)) s.calendar.date = dayAfter(s.calendar.date);
      s.run(1);
      report.check(id, 'cleans up when the day ends', uuids(rig, id) === before && !running(rig, id) && freed >= owned, `${freed} of ${owned} geometries freed, scene back to what it was`);
    } finally {
      s.dispose();
    }
  }

  // Live telemetry mode and the site life switch
  for (const [name, off, on] of [
    ['Live telemetry mode', (r) => r.animator.setMode('live'), (r) => r.animator.setMode('idle')],
    ['site life switched off', (r) => { r.site.enabled = false; }, (r) => { r.site.enabled = true; }],
  ]) {
    const p = makeSite({ search: `?egg=${id}`, hour });
    try {
      const clean = uuids(p.rig);
      p.run(first === null ? 1 : first + 2);
      const was = running(p.rig, id);
      off(p.rig);
      let seen = 0;
      p.run(Math.min(seconds, 90), () => { if (eggGroups(p.rig).length || running(p.rig, id)) seen++; });
      const same = uuids(p.rig) === clean;
      const really = name.startsWith('Live') ? p.rig.animator.mode === 'live' : !p.rig.site.enabled;
      on(p.rig);
      p.run(5);
      report.check(id, `nothing shows with ${name}, and it comes back after`, was && really && seen === 0 && same && running(p.rig, id), `${seen} frames with something showing`);
    } finally {
      p.dispose();
    }
  }

  // preview switch
  let offRunning = false, datedRunning = false;
  {
    const offSite = makeSite({ date, hour, search: '?egg=off' });
    try { offSite.run(3); offRunning = running(offSite.rig, id); } finally { offSite.dispose(); }
  }
  {
    const dated = makeSite({ search: `?egg_date=${date}`, hour });
    try { dated.run(3); datedRunning = running(dated.rig, id); } finally { dated.dispose(); }
  }
  report.check(id, `?egg=off hides it on its own date, ?egg_date=${date} shows it on any other`, !offRunning && datedRunning);

  // the rig cannot tell
  const a = rigTrace({ hour });
  const b = rigTrace({ hour, search: `?egg=${id}` });
  report.check(id, 'rig state is identical on every tick with the egg on and off', a.hash === b.hash && a.ticks === b.ticks && b.shown > 0 && a.modes.length > 2, `${a.ticks} ticks through ${a.modes.join(', ')}; egg in view for ${(b.shown * DT).toFixed(0)} s; ${a.hash.slice(0, 12)} / ${b.hash.slice(0, 12)}`);

  // nor can the trucks and animals
  const plain = traceAt(hour);
  const egg = traceAt(hour, id, onRoad);
  report.check(id, onRoad ? 'changes the trucks only through traffic.state.roadUser' : 'leaves the trucks exactly as they were', egg.trucks === plain.trucks && plain.trips > 0, `${egg.ticks} ticks, ${plain.trips} truck trips without the egg, ${egg.trips} with it`);
  if (!herd) report.check(id, 'leaves the animals exactly as they were', egg.animals === plain.animals);

  // reduced motion: nothing moves, flickers or raises dust while the site clock is held
  const moved = poses.size > 1 || puffs > 0 || egg.animals !== plain.animals;
  report.check(id, moves ? 'moves without reduced motion' : 'has nothing that moves (if it should, set check.moves)', moved === moves, `${poses.size > 1 ? 'parts move' : 'parts still'}, ${puffs} puffs of dust, animals ${egg.animals === plain.animals ? 'as usual' : 'directed'}`);
  {
    const q = makeSite({ search: `?egg=${id}`, hour, reduced: true });
    try {
      q.rig.dayNight.state.auto = false;
      const seen = new Set();
      let shown = 0, most = 0, hits = 0, near = Infinity;
      q.run(seconds, () => {
        const g = eggGroups(q.rig)[0];
        seen.add(pose(g) + glow(g));
        if (q.rig.seasonal.state.active) shown++;
        most = Math.max(most, drawCalls(g));
        return seen.size < 3;
      });
      const boxes = partBoxes(eggGroups(q.rig)[0]);
      for (const b of boxes) if (b.max.x > -L.floorX / 2 && b.min.x < L.floorX / 2 && b.max.z > -L.floorZ / 2 && b.min.z < L.floorZ / 2) hits++;
      for (const r of Object.values(q.rig.traffic.routes)) near = Math.min(near, routeClearance(r, boxes).min);
      report.check(id, 'reduced motion: nothing moves or flickers', seen.size === 1 && q.visitor.puffs === 0, `${seen.size === 1 ? 'one pose' : 'more than one pose'} in ${seconds} s, ${q.visitor.puffs} puffs of dust`);
      report.check(id, restsHidden ? 'reduced motion: shows nothing' : 'reduced motion: the prop still shows, clear of the drill floor and truck routes', restsHidden ? shown === 0 && most === 0 : shown > 0 && most > 0 && most <= MAX_CALLS && hits === 0 && near > 0.3, `${most} draw calls`);
    } finally {
      q.dispose();
    }
  }
  if (moves) {
    const calm = traceAt(hour, id, false, true);
    report.check(id, 'reduced motion: trucks and animals do exactly what they do without the egg', calm.trucks === plain.trucks && calm.animals === plain.animals);

    // the setting changes while the page is open, part way through the action, then changes back
    const q = makeSite({ search: `?egg=${id}`, hour });
    try {
      const clean = uuids(q.rig, 'none');
      const horses = q.rig.wildlife.herds;
      q.rig.dayNight.state.auto = false;
      q.run(first + 8);
      const old = eggGroups(q.rig)[0];
      let kept = 0;
      old.traverse((o) => { if (o.geometry) { kept++; o.geometry.addEventListener('dispose', () => kept--); } });
      // the egg's own dust still in the air: a slot reused by a truck or an animal has another life span
      const inAir = () => q.visitor.dust.filter(([i, life]) => q.rig.particles.span[i] === life && q.rig.particles.life[i] > 0).length;
      const dust = inAir();
      q.visitor.reduced = true;
      q.run(DT);
      const now = eggGroups(q.rig);
      const [start, qPuffs] = [pose(now[0]) + glow(now[0]), q.visitor.puffs];
      const rested = now.length === 1 && now[0] !== old && !old.parent && kept === 0 && !q.rig.traffic.state.roadUser && horses.every((h) => !h.held);
      const left = inAir();
      const settled = left === 0 && (!onRoad || dust > 0);
      q.run(10);
      const held = pose(now[0]) + glow(now[0]) === start && eggGroups(q.rig)[0] === now[0] && q.visitor.puffs === qPuffs;
      q.visitor.reduced = false;
      const after = new Set();
      q.run(first + 8, () => { after.add(pose(eggGroups(q.rig)[0])); if (horses.some((h) => h.held)) after.add('horses'); return after.size < 3; });
      q.rig.site.enabled = false;
      q.run(DT);
      report.check(id, 'reduced motion: turning it on and off while the page is open works at once and leaves nothing behind', rested && settled && held && after.size > 1 && uuids(q.rig, 'none') === clean, `${rested ? 'old egg gone' : 'old egg left behind'}, its dust ${dust} puffs before and ${left} after, ${held ? 'still' : 'moving'} while on, ${after.size > 1 ? 'moves' : 'still'} after`);
    } finally {
      q.dispose();
    }
  }

  // a fault drops the egg without stopping the site, so ask every run above, and one through a whole day
  let roundRunning = false;
  {
    const round = makeSite({ search: `?egg=${id}` });
    try {
      for (let h = 0; h < 24; h += 0.5) { round.rig.dayNight.setTime(h); round.run(1); }
      roundRunning = running(round.rig, id);
    } finally {
      round.dispose();
    }
  }
  const errors = [...runErrors];
  report.check(id, 'throws no error in any run, nor at any hour', !errors.length && roundRunning, errors.join('; ') || `${runCount} runs`);

  // what is special to this day
  const extra = new URL(`scripts/seasonal/${id}.mjs`, root);
  if (fs.existsSync(extra)) {
    const extraSites = [];
    const extraMakeSite = (opts) => {
      const site = makeSite(opts);
      extraSites.push(site);
      return site;
    };
    try {
      await (await import(extra)).default({ makeSite: extraMakeSite, eggGroups, partBoxes, DT, check: (name, pass, detail) => report.check(id, name, pass, detail) });
    } finally {
      for (const site of extraSites) site.dispose();
      extraSites.length = 0;
    }
  }
}

process.exit(report.print() ? 1 : 0);
