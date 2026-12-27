// Driftmas: the ute and trailer stay off the pad, never touch a site truck whenever one is called,
// never slide, clear the roadside furniture and rocks, and leave the trucks running normally after.
import * as THREE from 'three';
import { insidePad } from '../../src/site/terrain.js';

/** Plan outline of a vehicle: [half width, rear z, front z] about its origin. */
const SIZE = { ute: [1.0, -2.75, 2.65], trailer: [1.31, -2.75, 4.3], truck: [1.46, -4.65, 4.65] };
const corners = (o, [w, r, f]) => {
  const s = Math.sin(o.rotation.y), c = Math.cos(o.rotation.y);
  return [[-w, r], [w, r], [w, f], [-w, f]].map(([x, z]) => [o.position.x + c * x + s * z, o.position.z - s * x + c * z]);
};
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
