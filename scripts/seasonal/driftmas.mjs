// Driftmas: the ute and trailer stay off the pad, never touch a site truck whenever one is called,
// never slide, clear the roadside furniture and rocks, and leave the trucks running normally after.
import * as THREE from 'three';
import { insidePad } from '../../src/site/terrain.js';
import { hits, colourAt } from '../lib/look.mjs';

/** Plan outline of a vehicle: [half width, rear z, front z] about its origin. */
const SIZE = { ute: [1.0, -2.75, 2.65], trailer: [1.31, -2.75, 4.3], truck: [1.46, -4.65, 4.65] };
const corners = (o, [w, r, f]) => {
  const s = Math.sin(o.rotation.y), c = Math.cos(o.rotation.y);
  return [[-w, r], [w, r], [w, f], [-w, f]].map(([x, z]) => [o.position.x + c * x + s * z, o.position.z - s * x + c * z]);
};
/** Share of a vehicle's pair of glowing lamps, its last child, that comes first when you look straight at them. */
function lampsShowing(vehicle, facing, isLamp) {
  const right = new THREE.Box3();                                      // the lamp on the +X side, in the vehicle's frame
  const v = new THREE.Vector3();
  vehicle.children.at(-1).traverse((o) => { const p = o.geometry?.attributes.position; if (p) for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).x > 0) right.expandByPoint(v); });
  let seen = 0, n = 0;
  for (const s of [-1, 1]) for (let i = 0; i < 24; i++) for (let j = 0; j < 10; j++) {
    const [x, y] = [THREE.MathUtils.lerp(right.min.x, right.max.x, (i + 0.5) / 24), THREE.MathUtils.lerp(right.min.y, right.max.y, (j + 0.5) / 10)];
    const hit = hits(vehicle, [s * x, y, right.min.z + facing * 3], [0, 0, -facing])[0];
    n++;
    if (hit && isLamp(hit)) seen++;
  }
  return seen / n;
}
const LENS = 0xdfe6ea;
const glows = (hit) => hit.object.material.isMeshBasicMaterial;
const percent = (v) => `${(v * 100).toFixed(0)}%`;

/** Gap between two convex outlines (negative when they overlap), by separating axes. */
function gap(a, b) {
  let best = -Infinity;
  for (const poly of [a, b]) for (let i = 0; i < 4; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % 4];
    const l = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / l, nz = -(x1 - x0) / l;
    const pa = a.map(([x, z]) => x * nx + z * nz), pb = b.map(([x, z]) => x * nx + z * nz);
    best = Math.max(best, Math.min(...pb) - Math.max(...pa), Math.min(...pa) - Math.max(...pb));
  }
  return best;
}

export default function ({ makeSite, check, eggGroups, DT }) {
  // solid things beside the road: rocks, shrubs, guide posts, the entry board and the speed sign
  const probe = makeSite({ eggs: false }).rig;
  probe.scene.updateMatrixWorld(true);
  const solid = [];
  const m = new THREE.Matrix4();
  probe.env.group.traverse((o) => {
    if (o.isInstancedMesh && (['Rocks', 'Scrub', 'TreeTrunks', 'TermiteMounds'].includes(o.userData.shadowKind) || (o.geometry.type === 'BoxGeometry' && o.count > 20 && o.count < 60))) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); solid.push(new THREE.Box3().copy(o.geometry.boundingBox).applyMatrix4(m)); }
    }
  });
  solid.push(new THREE.Box3(new THREE.Vector3(31.1, 0, 51), new THREE.Vector3(35.7, 4, 53.3)), new THREE.Box3(new THREE.Vector3(16.3, 0, 53.8), new THREE.Vector3(17.3, 3, 54.3)));
  const boxCorners = (b) => [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]];
  const near = solid.filter((b) => b.max.z > 45);

  const notes = [];
  let closest = Infinity, side = Infinity, sideAt = '', onPad = 0, slide = 0, passes = 0, stuck = 0, trucks = 0, slowest = 0;
  // a truck called at any moment of the pass, as the panel buttons allow
  for (let call = 0; call <= 110; call += 5) for (const kind of ['water', 'fuel']) {
    const s = makeSite({ search: '?egg=driftmas', hour: 10 });
    const { rig } = s;
    let started = null, done = null, called = false;
    const prev = new THREE.Vector3();
    let since = 0;                                  // s since this pass began
    s.run(420, (t) => {
      rig.traffic.state.nextAt = 1e9;               // only the truck this case calls
      const on = rig.seasonal.state.active;
      if (on && started === null) started = t;
      if (started !== null && !called && t - started >= call) { called = true; if (rig.traffic.call(kind, rig.site.time)) trucks++; }
      since = on ? since + DT : 0;
      if (!on) { if (started !== null && done === null) done = t; return !(done !== null && called && !rig.traffic.state.active); }
      const g = eggGroups(rig)[0];
      const [ute, trailer] = g.children;
      const a = corners(ute, SIZE.ute), b = corners(trailer, SIZE.trailer);
      const truck = rig.traffic.state.active;
      if (truck) { const c = corners(truck.truck.group, SIZE.truck); const d = Math.min(gap(a, c), gap(b, c)); if (d < 0.3 && !notes.includes(`${kind} at ${call} s`)) notes.push(`${kind} at ${call} s`); closest = Math.min(closest, d); }
      for (const [x, z] of [...a, ...b]) if (insidePad(x, z, 2)) onPad++;
      if (call === 0 && kind === 'water' && Math.round(t / DT) % 3 === 0) {
        for (const o of near) if (Math.abs(o.min.x - ute.position.x) < 12 && Math.abs(o.min.z - ute.position.z) < 16) { const c = boxCorners(o); const d = Math.min(gap(a, c), gap(b, c)); if (d < side) { side = d; sideAt = `at ${o.min.x.toFixed(1)}, ${o.min.z.toFixed(1)}`; } }
      }
      // sideways speed of the trailer axle: a skid would show here
      const dx = trailer.position.x - prev.x, dz = trailer.position.z - prev.z, h = trailer.rotation.y;
      if (since > 1) slide = Math.max(slide, Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) / DT);
      prev.copy(trailer.position);
      return true;
    });
    if (done !== null) { passes++; slowest = Math.max(slowest, done - started); } else stuck++;
    if (rig.traffic.state.active) stuck++;
  }
  check('completes its pass whenever a truck is called, and so does the truck', stuck === 0, `${passes} passes, ${trucks} trucks called, longest pass ${slowest.toFixed(0)} s, ${stuck} stuck`);
  check('never closer than 0.3 m to a site truck', closest > 0.3, `closest ${closest.toFixed(2)} m${notes.length ? `: ${notes.join(', ')}` : ''}`);
  check('at least 0.3 m clear of rocks, shrubs, guide posts and signs', side > 0.3, `closest ${side.toFixed(2)} m ${sideAt}`);
  check('never on the pad', onPad === 0);
  check('no skids: the trailer axle never slides sideways', slide < 0.15, `at most ${slide.toFixed(3)} m/s sideways`);
  // the lamps must stand out from the bodywork: lenses by day, glowing faces after dark
  {
    const lit = {};
    for (const hour of [12, 21]) {
      const { rig, run } = makeSite({ search: '?egg=driftmas', hour });
      rig.dayNight.state.auto = false;
      run(12);
      rig.scene.updateMatrixWorld(true);
      const [ute, trailer] = eggGroups(rig)[0].children;
      lit[hour] = [lampsShowing(ute, 1, hour === 12 ? (hit) => hit.object.name === 'MergedStatic' && colourAt(hit) === LENS : glows), lampsShowing(trailer, -1, glows)];
    }
    check('both headlamps show from the front, by day and lit at 21:00', lit[12][0] > 0.99 && lit[21][0] > 0.99, `${percent(lit[12][0])} of the lamp faces clear of bodywork at 12:00, ${percent(lit[21][0])} at 21:00`);
    check('the tail lamps are lit at 21:00 and not at 12:00', lit[21][1] > 0.99 && lit[12][1] === 0, `${percent(lit[12][1])} at 12:00, ${percent(lit[21][1])} at 21:00`);
  }

  // reduced motion: parked on the verge, in nobody's way, with trucks coming and going
  {
    const { rig, run } = makeSite({ search: '?egg=driftmas', hour: 21, reduced: true });
    rig.dayNight.state.auto = false;
    run(0.1);
    rig.scene.updateMatrixWorld(true);
    const [ute, trailer] = eggGroups(rig)[0].children;
    const a = corners(ute, SIZE.ute), b = corners(trailer, SIZE.trailer);
    let truckGap = Infinity, trips = 0;
    for (const kind of ['water', 'fuel']) {
      rig.traffic.call(kind, rig.site.time);
      run(600, () => {
        const t = rig.traffic.state.active;
        if (!t) return false;
        const c = corners(t.truck.group, SIZE.truck);
        truckGap = Math.min(truckGap, gap(a, c), gap(b, c));
        return true;
      });
      if (!rig.traffic.state.active) trips++;
    }
    const sideGap = Math.min(...solid.map((o) => Math.min(gap(a, boxCorners(o)), gap(b, boxCorners(o)))));
    check('reduced motion: parked at least 1 m clear of the trucks and 0.3 m clear of everything else, off the pad', trips === 2 && truckGap > 1 && sideGap > 0.3 && ![...a, ...b].some(([x, z]) => insidePad(x, z, 2)), `trucks ${truckGap.toFixed(2)} m over ${trips} trips, roadside things ${sideGap.toFixed(2)} m`);
    const straight = Math.abs(ute.rotation.y - trailer.rotation.y);
    check('reduced motion: ute and trailer stand in line with their lamps on after dark', straight < 0.02 && lampsShowing(ute, 1, glows) > 0.99 && lampsShowing(trailer, -1, glows) > 0.99, `${straight.toFixed(3)} rad between them`);
  }

  const s = makeSite({ search: '?egg=driftmas', hour: 10 });
  s.run(12);
  s.rig.animator.setMode('live');
  s.run(0.1);
  check('trucks go back to normal when the day stops', s.rig.traffic.state.roadUser === null);

  // the trucks call into this egg from their own update: a fault there must drop the egg and nothing else
  for (const name of ['clear', 'safeSpeed']) {
    const f = makeSite({ search: '?egg=driftmas', hour: 10 });
    const { rig } = f;
    let armed = false;
    f.run(12);
    // break what the egg reads, so the fault is thrown inside its own function
    const ute = eggGroups(rig)[0].children[0];
    let threw = 0;
    const user = rig.traffic.state.roadUser;
    Object.defineProperty(ute, 'position', { get() { if (armed) { armed = false; throw new Error('test'); } return new THREE.Vector3(0, 0, 100); } });
    armed = true;
    let out;
    try { out = name === 'clear' ? user.clear(new THREE.Vector3(0, 0, 80)) : user.safeSpeed(new THREE.Vector3(0, 0, 80), Math.PI); } catch { threw++; }
    for (let i = 0; i < 90; i++) { try { rig.step(DT); } catch { threw++; } }
    const st = rig.seasonal.state;
    check(`a fault in ${name}() drops the egg and the site runs on`, threw === 0 && out === (name === 'clear' ? true : Infinity) && !!st.error && !st.running && rig.traffic.state.roadUser === null && !eggGroups(rig).length, `${threw} throws, error ${st.error}`);
  }
}
