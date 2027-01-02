// Headless smoke test: builds the whole scene with DOM stubs, runs the site life for a few
// simulated minutes (trucks, livestock, tumbleweeds), then runs all start-up checks.
// Usage: npm run smoke
import * as THREE from 'three';
import { installDomStub } from './lib/dom-stub.mjs';
installDomStub();
const imp = (p) => import(new URL(p, import.meta.url));
const { buildMast } = await imp('../src/rig/mast.js');
const { buildSubstructure } = await imp('../src/rig/substructure.js');
const { buildHoistingAssembly } = await imp('../src/rig/topDrive.js');
const { buildDrawworks } = await imp('../src/rig/drawworks.js');
const { buildPipeHandling } = await imp('../src/rig/pipeHandling.js');
const { buildWellControl } = await imp('../src/rig/wellControl.js');
const { buildMudSystem } = await imp('../src/rig/mudSystem.js');
const { buildAuxiliary } = await imp('../src/rig/auxiliary.js');
const { buildThirdParty } = await imp('../src/rig/thirdParty.js');
const { buildDrillString } = await imp('../src/rig/drillString.js');
const { buildFloorEquipment } = await imp('../src/rig/floorEquipment.js');
const { buildEnvironment, makeSkyEnvScene } = await imp('../src/environment.js');
const { ParticleSystem } = await imp('../src/site/particles.js');
const { buildTraffic } = await imp('../src/site/vehicles.js');
const { buildWildlife } = await imp('../src/site/wildlife.js');
const { RigAnimator } = await imp('../src/animations.js');
const { runValidation } = await imp('../src/validation.js');
const { createLabels } = await imp('../src/labels.js');
const { insidePad, nearRoad } = await imp('../src/site/terrain.js');
const { MATERIALS } = await imp('../src/materials.js');
const { findMergedLeftovers } = await imp('./lib/merge-leftovers.mjs');
const { shadowZoomCover } = await imp('./lib/shadow-zoom.mjs');
const { CAMERA_MAX_DISTANCE } = await imp('../src/scene.js');

const scene = new THREE.Scene();
const env = buildEnvironment();
scene.add(env.group);
makeSkyEnvScene();
const mast = buildMast(), sub = buildSubstructure(), hoist = buildHoistingAssembly(mast), drawworks = buildDrawworks(mast);
const bop = buildWellControl(), pipe = buildPipeHandling(), mud = buildMudSystem(hoist, bop), aux = buildAuxiliary(), string = buildDrillString(), floor = buildFloorEquipment();
const thirdParty = buildThirdParty();
const rigGroup = new THREE.Group();
rigGroup.add(mast.group, sub.group, floor.group, hoist.group, hoist.linkGroup, hoist.lines, hoist.serviceLoop.mesh, string.group, drawworks.group, drawworks.fastLine, bop.group);
scene.add(rigGroup, pipe.group, mud.group, aux.group, thirdParty.group);
const particles = new ParticleSystem(900);
const traffic = buildTraffic(particles);
const wildlife = buildWildlife(particles);
scene.add(traffic.group, wildlife.group, particles.points);
createLabels(scene, hoist);
const site = { enabled: true, time: 0 };
const rig = { scene, mast, sub, hoist, drawworks, pipe, mud, bop, aux, string, floor, thirdParty, traffic, wildlife, env, site, obstacleRoots: [rigGroup, pipe.group, mud.group, aux.group, thirdParty.group] };
const animator = new RigAnimator(rig); rig.animator = animator;
animator.setMode('drilling');     // same start-up state as the app

// run 12 simulated minutes of site life at 30 Hz
let lastStatus = '';
const seen = new Set();
let maxLive = 0, wetMax = 0, bad = 0;
const dt = 1 / 30;
let minHerdPad = Infinity;
for (let i = 0; i < 12 * 60 * 30; i++) {
  site.time += dt;
  env.update(dt, site.time);
  thirdParty.update(dt, site.time);
  traffic.update(dt, site.time);
  wildlife.update(dt, site.time);
  particles.update(dt);
  maxLive = Math.max(maxLive, particles.live);
  const st = traffic.state.status.replace(/\(\d+ s\)/, '');
  if (st !== lastStatus) { lastStatus = st; if (!seen.has(st)) { seen.add(st); console.log(`t=${site.time.toFixed(0)}s  ${st}`); } }
  if (i % 30 === 0) {
    for (const h of wildlife.herds) for (const a of h.animals) {
      if (!Number.isFinite(a.x + a.z + a.group.position.y)) bad++;
      if (insidePad(a.x, a.z, 4) || nearRoad(a.x, a.z, 1)) bad++;
    }
    for (const t of Object.values(traffic.trucks)) if (!Number.isFinite(t.group.position.x + t.group.position.z + t.group.rotation.y)) bad++;
  }
}
console.log('trips completed:', traffic.state.trips, '| max live particles:', maxLive, '| bad samples:', bad);
for (const r of Object.values(traffic.routes)) console.log(r.kind, 'route length', r.length.toFixed(0), 'm, stops', r.stops.length);
const results = runValidation(rig);
const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(r.pass ? 'PASS' : 'FAIL', r.name, '—', r.detail);

// Distant plant and rock shadows (S4-08): an instance casts a shadow if and only if its
// centre is within 60 m of the pad edge. Pad berms and rig mats keep their shadows.
let shadowFail = 0;
{
  const m4 = new THREE.Matrix4(), p3 = new THREE.Vector3();
  const kinds = { Scrub: 'scrub', TreeTrunks: 'tree trunks', TreeCanopy: 'canopy clumps', Rocks: 'rocks', TermiteMounds: 'termite mounds' };
  const counts = {};
  for (const k of Object.keys(kinds)) counts[k] = { near: 0, far: 0, wrong: 0, meshes: 0 };
  env.group.traverse((o) => {
    const k = o.userData && o.userData.shadowKind;
    if (!o.isInstancedMesh || !counts[k]) return;
    counts[k].meshes++;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      p3.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld);
      const near = insidePad(p3.x, p3.z, 60);
      if (near) counts[k].near++; else counts[k].far++;
      if (near !== o.castShadow) counts[k].wrong++;
    }
  });
  for (const [k, label] of Object.entries(kinds)) {
    const c = counts[k];
    const needBoth = k === 'Scrub' || k === 'Rocks';
    const ok = c.meshes > 0 && c.wrong === 0 && (!needBoth || (c.near > 0 && c.far > 0));
    if (!ok) shadowFail++;
    console.log(ok ? 'PASS' : 'FAIL', `Far shadows: ${label} cast a shadow only within 60 m of the pad edge: ${c.near} within (casting), ${c.far} beyond (not casting), ${c.wrong} wrong`);
  }
  let grassShadow = 0, bermOk = false, matsOk = false;
  env.group.traverse((o) => {
    // the pad windrow is one continuous mesh (src/site/padWindrow.js), not instanced lumps
    if (o.isMesh && o.name === 'PadWindrow' && o.receiveShadow && o.castShadow) bermOk = true;
    if (!o.isInstancedMesh) return;
    if (o.material && o.material.alphaTest > 0 && o.castShadow) grassShadow++;
    if (o.material === MATERIALS.rigMat && o.castShadow) matsOk = true;
  });
  const keepOk = grassShadow === 0 && bermOk && matsOk;
  if (!keepOk) shadowFail++;
  console.log(keepOk ? 'PASS' : 'FAIL', `Far shadows: grass tufts cast none, pad berms and rig mats still cast: grass casting ${grassShadow}, berms ${bermOk ? 'cast' : 'do not cast'}, rig mats ${matsOk ? 'cast' : 'do not cast'}`);
}

// Merged originals (stage 4, M18): every part baked into a merged mesh is gone from the scene,
// not hidden or left in place. Parts hidden on purpose are never merged, so they do not count.
let leftoverFail = 0;
{
  const r = findMergedLeftovers(scene);
  // again with every panel toggle off, so parts hidden on purpose are shown not to count
  const toggled = [mast.bracing, sub.bracing, string.group, mud.group, wildlife.group];
  for (const o of toggled) o.visible = false;
  const t = findMergedLeftovers(scene);
  for (const o of toggled) o.visible = true;
  const ok = r.mergedMeshes > 0 && r.parts > 0 && r.leftovers === 0 && t.leftovers === 0;
  if (!ok) leftoverFail++;
  console.log(ok ? 'PASS' : 'FAIL', `Merged originals removed: ${r.leftovers} merged originals still in the scene (${r.hiddenLeftovers} of them hidden), ${r.parts} merged parts in ${r.mergedMeshes} merged meshes, ${r.meshes} meshes in the scene (${r.hiddenMeshes} hidden); with the panel toggles off ${t.leftovers} (${t.hiddenMeshes} meshes hidden)${r.examples.length ? `; e.g. ${r.examples.join(', ')}` : ''}`);

  // Traffic trucks merged: both water and fuel trucks use MergedStatic and stay under 20 meshes each
  for (const [kind, truck] of Object.entries(traffic.trucks)) {
    let total = 0, merged = 0;
    truck.group.traverse((o) => { if (o.isMesh) { total++; if (o.name === 'MergedStatic') merged++; } });
    const truckOk = merged > 0 && total < 20;
    if (!truckOk) leftoverFail++;
    console.log(truckOk ? 'PASS' : 'FAIL', `Merged traffic (${kind} truck): ${total} meshes (${merged} MergedStatic, limit < 20)`);
  }
}

// Sun shadow at maximum zoom: with the camera as far out as the orbit controls allow, every pad and
// mast point in view is inside the fitted sun shadow camera, as it was in main's fixed window.
let zoomFail = 0;
{
  const r = shadowZoomCover();
  const ok = r.seeing > 0 && r.lost.length === 0;
  if (!ok) zoomFail++;
  const worst = r.lost.slice(0, 3).map((c) => `${c.hour} h, target ${c.target.join(',')}, azimuth ${c.az}, elevation ${c.el}, ${c.phone ? 'phone' : c.shift ? 'desktop with panel' : 'desktop'}: pad ${c.pad}, mast ${c.mast}`);
  console.log(ok ? 'PASS' : 'FAIL', `Sun shadow at maximum zoom (${CAMERA_MAX_DISTANCE} m): ${r.lost.length} of ${r.seeing} cameras lose pad or mast shadow cover; Overview zoomed out at 11:00, pad covered ${r.zoomOut.map((z) => `${z.dist} m ${z.pad}%`).join(', ')}${worst.length ? `; e.g. ${worst.join(' | ')}` : ''}`);
}
// No oil on the ground: the pad mask's oil channel (B) stays empty, while its tyre wear, mud and
// contact shade are still drawn, so an empty mask cannot pass.
let oilFail = 0;
{
  const { buildPadMask } = await imp('../src/finish/padMask.js');
  const { collectBoxes } = await imp('../src/validation.js');
  const px = buildPadMask({ routes: traffic.routes, boxes: collectBoxes(rig.obstacleRoots) }).image.data;
  const n = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i++) if (px[i] > 0) n[i % 4]++;
  const ok = n[2] === 0 && n[0] > 0 && n[1] > 0 && n[3] > 0;
  if (!ok) oilFail++;
  console.log(ok ? 'PASS' : 'FAIL', `No oil on the ground: ${n[2]} oil texels on the pad (tyre wear ${n[0]}, mud ${n[1]}, contact shade ${n[3]})`);
}
// The same for the finish shader, which draws the ground and the deck. This reads its source, as the
// checks cannot render: it must not read the mask's oil channel, blend in a near-black colour of its
// own, use the grease colour anywhere new, or pool machine grease by height above the floor.
{
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/finish/shader.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const faults = [];
  if (/\bmk\.(b\b|[rgba]*b)/.test(src)) faults.push('reads the oil channel of the pad mask');
  if (/FIN_OIL/.test(src)) faults.push('has an oil colour');
  for (const m of src.matchAll(/mix\(\s*col\s*,\s*vec3\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g)) {
    if (Math.max(+m[1], +m[2], +m[3]) < 0.05) faults.push(`blends in near-black ${m[1]}, ${m[2]}, ${m[3]}`);
  }
  const grease = (src.match(/FIN_GREASE/g) || []).length;
  if (grease !== 5) faults.push(`uses the grease colour ${grease} times, not 5 (its value, wire rope, machine parts, crown, rubbed mast members)`);
  const mach = src.split('\n').filter((l) => /mach\s*>\s*0\.0/.test(l));
  if (mach.length !== 1 || /\bh\b/.test(mach[0])) faults.push('machine grease pools at the foot of the machines');
  if (faults.length) oilFail++;
  console.log(faults.length ? 'FAIL' : 'PASS', `No oil drawn by the finish shader: ${faults.join('; ') || 'none found'}`);
}
process.exit(failed.length || bad || shadowFail || leftoverFail || zoomFail || oilFail ? 1 : 0);
