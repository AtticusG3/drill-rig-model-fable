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
//              it throws no error in any of these runs, nor at any hour of the day
//   extras     scripts/seasonal/<id>.mjs, if there is one, checks what is special to that day
// It does not render anything: look at a day in a browser before you merge it.
//   npm run check:eggs            every day
//   npm run check:eggs -- easter  one day
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { buildRigScene } from './lib/rig-scene.mjs';
import { Report } from './lib/stage7-harness.mjs';
import { siteTrace } from './lib/site-trace.mjs';
import { createSeasonal } from '../src/site/seasonal/controller.js';
import { SITE_DAYS } from '../src/site/seasonal/catalogue.js';
import { routeClearance } from '../src/site/vehicles.js';
import { LAYOUT as L } from '../src/layout.js';

const DT = 1 / 30;
const MAX_CALLS = 8;
const ORDINARY = '2026-06-03';
// What the trucks and animals do in the session in scripts/lib/site-trace.mjs, recorded on main at be17ff7,
// before the eggs. If you change the trucks or animals on purpose, record the new value from the failure line.
const SITE_TRACE = '32a0f061c39f6f91f1621c938c5feeb20cee3fab7209d50efc43da334e4b6832';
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

const sites = [];              // every site made for the day being checked, to look for errors in all of them

/** Whether day `id` is running, as the base day or an overlay. */
const running = (rig, id) => rig.seasonal.state.running === id || rig.seasonal.state.overlays.includes(id);

/** A site with the eggs wired in and a calendar the check can move. */
function makeSite({ date = ORDINARY, search = '', hour = 10, eggs = true, days: modules = allDays } = {}) {
  const rig = buildRigScene();
  rig.dayNight.setTime(hour);
  const calendar = { date: dateOf(date) };
  if (eggs) rig.seasonal = createSeasonal({ rig, particles: rig.particles, days: modules, search, now: () => calendar.date });
  sites.push(rig);
  return { rig, calendar, run(seconds, each) { for (let i = 0; i < Math.round(seconds / DT); i++) { rig.step(DT); if (each && each(i * DT) === false) break; } } };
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
}

/** What the trucks and animals do at `hour`, with an egg or without. */
const plainTraces = new Map();
function traceAt(hour, id, unplugRoadUser = false) {
  if (!id && plainTraces.has(hour)) return plainTraces.get(hour);
  const { rig } = makeSite({ hour, search: `?egg=${id || 'off'}` });
  // with the hook unplugged, anything that still changes the trucks was written to them directly
  if (unplugRoadUser) Object.defineProperty(rig.traffic.state, 'roadUser', { get: () => null, set() {} });
  const trace = siteTrace(rig);
  if (!id) plainTraces.set(hour, trace);
  return trace;
}

/* ---------------- calendar ---------------- */
const skill = new URL('.agents/skills/calendar-easter-eggs/scripts/', root);
const cal = spawnSync(process.execPath, [fileURLToPath(new URL('test_holidays.mjs', skill)), fileURLToPath(new URL('src/site/seasonal/holidays.js', root))], { encoding: 'utf8' });
report.check('CAL', "the skill's calendar test passes on the port", cal.status === 0, (cal.stdout + (cal.status ? cal.stderr : '')).trim());
report.check('CAL', 'Friday the 13th is left out of the site catalogue', !SITE_DAYS.some((h) => h.id === 'friday13'), `${new Set(SITE_DAYS.map((h) => h.id)).size} days`);
report.check('CAL', 'every day module is in the catalogue, once', allDays.every((d) => SITE_DAYS.some((h) => h.id === d.id)) && new Set(allDays.map((d) => d.id)).size === allDays.length, allDays.map((d) => d.id).join(', ') || 'no day modules');

// a catalogue day with no egg of its own must not hide one that has, and Halloween itself and the whole
// of Easter are kept even once the other day has one
for (const [date, id, hider] of [['2027-10-31', 'halloween', 'Grandparents Day'], ['2027-03-27', 'easter', 'Earth Hour'], ['2029-04-01', 'easter', "April Fools' Day"], ['2029-03-31', 'easter', 'Earth Hour']]) {
  if (!allDays.some((d) => d.id === id)) continue;       // that egg is not on this branch
  const s = makeSite({ date });
  s.run(1);
  report.check('CAL', `${date} runs ${id}: ${hider} does not hide it, built or not`, s.rig.seasonal.state.running === id, `running ${s.rig.seasonal.state.running}`);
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
  for (const [date, want, why] of cases) { const got = on(at(date)); report.check('PRI', `${date}: ${why}`, got === want, `running ${got}`); }
  for (const [search, want] of [['?egg=towel&egg_overlay=suicide-prevention', 'towel + suicide-prevention'], ['?egg=suicide-prevention', ' + suicide-prevention'], ['?egg_overlay=suicide-prevention', ' + suicide-prevention'], ['?egg=off', '']]) {
    const got = on(at(ORDINARY, search));
    report.check('PRI', `preview ${search}`, got === want, `running ${got || 'nothing'}`);
  }
  const s = at('2026-09-10');
  const both = eggGroups(s.rig).length;
  s.rig.site.enabled = false;
  s.run(1);
  const off = eggGroups(s.rig).length;
  s.rig.site.enabled = true;
  s.run(1);
  s.calendar.date = dateOf('2026-09-11');
  s.run(1);
  report.check('PRI', 'base and overlay are both removed with site life off, and when the day ends', both === 2 && off === 0 && eggGroups(s.rig).length === 0, `${both}, ${off}, ${eggGroups(s.rig).length} in the scene`);
  const broken = at('2026-09-10', '', stand.map((d) => (d.id === 'suicide-prevention' ? { id: d.id, start() { throw new Error('test'); } } : d)));
  report.check('PRI', 'a broken overlay does not take the base day with it', on(broken) === 'ruok', broken.rig.seasonal.state.error);
}

/* ---------------- ordinary day and preview ---------------- */
{
  const s = makeSite();
  const before = uuids(s.rig);
  s.run(30);
  report.check('ORD', `an ordinary day (${ORDINARY}) adds nothing to the scene`, uuids(s.rig) === before && !s.rig.seasonal.state.running && !s.rig.seasonal.state.error);
  const trace = siteTrace(makeSite().rig);
  report.check('ORD', 'trucks and animals run an ordinary day exactly as they did before the eggs', trace.hash === SITE_TRACE && trace.trips > 0, `${trace.ticks} ticks, ${trace.trips} truck trips, ${trace.hash}`);
}

/* ---------------- each day ---------------- */
for (const day of days) {
  const { date, hour, seconds, event = false, onRoad = false, herd = false } = day.check;
  const id = day.id;
  sites.length = 0;

  // start, show, finish, clean up, on its own date with no preview
  const s = makeSite({ date, hour });
  const { rig } = s;
  const before = uuids(rig);
  let first = null, ended = null, calls = 0, clear = Infinity, floorHits = 0;
  s.run(seconds, (t) => {
    const st = rig.seasonal.state;
    if (st.active && first === null) first = t;
    if (!st.active && first !== null && ended === null) ended = t;
    const g = eggGroups(rig)[0];
    if (!g) return;
    calls = Math.max(calls, drawCalls(g));
    if (Math.round(t / DT) % 60 === 0) {
      const boxes = partBoxes(g);
      for (const b of boxes) if (b.max.x > -L.floorX / 2 && b.min.x < L.floorX / 2 && b.max.z > -L.floorZ / 2 && b.min.z < L.floorZ / 2) floorHits++;
      if (!onRoad) for (const r of Object.values(rig.traffic.routes)) clear = Math.min(clear, routeClearance(r, boxes).min);
    }
  });
  const err = rig.seasonal.state.error;
  report.check(id, `starts on ${date} at ${hour}:00 site time and shows something`, first !== null && !err, err || `first seen after ${first === null ? 'never' : first.toFixed(1)} s`);
  if (event) report.check(id, 'finishes by itself and waits for its next turn', ended !== null, ended === null ? `still going after ${seconds} s` : `finished after ${ended.toFixed(1)} s`);
  let night = 0;
  {
    const p = makeSite({ search: `?egg=${id}`, date, hour: 20 });
    p.run((first === null ? 1 : first) + 2);
    for (const g of eggGroups(p.rig)) night = Math.max(night, drawCalls(g));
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

  // Live telemetry mode and the site life switch
  for (const [name, off, on] of [
    ['Live telemetry mode', (r) => r.animator.setMode('live'), (r) => r.animator.setMode('idle')],
    ['site life switched off', (r) => { r.site.enabled = false; }, (r) => { r.site.enabled = true; }],
  ]) {
    const p = makeSite({ search: `?egg=${id}`, hour });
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
  }

  // preview switch
  const offSite = makeSite({ date, hour, search: '?egg=off' });
  offSite.run(3);
  const dated = makeSite({ search: `?egg_date=${date}`, hour });
  dated.run(3);
  report.check(id, `?egg=off hides it on its own date, ?egg_date=${date} shows it on any other`, !running(offSite.rig, id) && running(dated.rig, id));

  // the rig cannot tell
  const a = rigTrace({ hour });
  const b = rigTrace({ hour, search: `?egg=${id}` });
  report.check(id, 'rig state is identical on every tick with the egg on and off', a.hash === b.hash && a.ticks === b.ticks && b.shown > 0 && a.modes.length > 2, `${a.ticks} ticks through ${a.modes.join(', ')}; egg in view for ${(b.shown * DT).toFixed(0)} s; ${a.hash.slice(0, 12)} / ${b.hash.slice(0, 12)}`);

  // nor can the trucks and animals
  const plain = traceAt(hour);
  const egg = traceAt(hour, id, onRoad);
  report.check(id, onRoad ? 'changes the trucks only through traffic.state.roadUser' : 'leaves the trucks exactly as they were', egg.trucks === plain.trucks && plain.trips > 0, `${egg.ticks} ticks, ${plain.trips} truck trips without the egg, ${egg.trips} with it`);
  if (!herd) report.check(id, 'leaves the animals exactly as they were', egg.animals === plain.animals);

  // a fault drops the egg without stopping the site, so ask every run above, and one through a whole day
  const round = makeSite({ search: `?egg=${id}` });
  for (let h = 0; h < 24; h += 0.5) { round.rig.dayNight.setTime(h); round.run(1); }
  const errors = [...new Set(sites.map((r) => r.seasonal && r.seasonal.state.error).filter(Boolean))];
  report.check(id, 'throws no error in any run, nor at any hour', !errors.length && running(round.rig, id), errors.join('; ') || `${sites.length} runs`);

  // what is special to this day
  const extra = new URL(`scripts/seasonal/${id}.mjs`, root);
  if (fs.existsSync(extra)) await (await import(extra)).default({ makeSite, eggGroups, partBoxes, DT, check: (name, pass, detail) => report.check(id, name, pass, detail) });
}

process.exit(report.print() ? 1 : 0);
