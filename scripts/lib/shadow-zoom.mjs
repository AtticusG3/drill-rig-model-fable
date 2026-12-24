// Sun shadow cover at maximum zoom (stage 4 fix round 1). Runs the app's own shadow fit
// (src/sunShadow.js) for cameras at the orbit camera's maximum distance (CAMERA_MAX_DISTANCE in
// src/scene.js) and checks that every pad point and mast point the camera can see is inside the
// fitted sun shadow camera, so the rig and pad keep the shadows that main's fixed window gave them.
// Cameras: several hours (morning, 11:00, afternoon, 17:24 low sun, and the moon at 22:00), the
// default target and panned targets, desktop and phone portrait aspect, with and without the side
// panel's view shift, several azimuths and elevations, and a zoom-out from 300 m to the limit.
// Node only, no browser: used by npm run smoke.
import * as THREE from 'three';

const imp = (p) => import(new URL(p, import.meta.url));
const { createSunShadowFit } = await imp('../../src/sunShadow.js');
const { CAMERA_MAX_DISTANCE, CAMERA_PRESETS } = await imp('../../src/scene.js');
const { sunDirection } = await imp('../../src/site/dayNight.js');
const { LAYOUT } = await imp('../../src/layout.js');

/** The sun as src/scene.js builds it, before the fit (the old fixed window). */
function makeSun(phone) {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.shadow.mapSize.set(phone ? 2048 : 4096, phone ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { near: 10, far: 320, left: -85, right: 85, top: 85, bottom: -85 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.03;
  return sun;
}

const PAD = [];
for (let x = -LAYOUT.siteX / 2; x <= LAYOUT.siteX / 2 + 1e-6; x += 2.5) for (let z = -LAYOUT.siteZ / 2; z <= LAYOUT.siteZ / 2 + 1e-6; z += 2.5) PAD.push(new THREE.Vector3(x, 0, z));
const MAST = [];
for (let y = 0; y <= LAYOUT.mastTopY + 2; y += 5) MAST.push(new THREE.Vector3(0, y, 0));

const _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _v = new THREE.Vector3();
function inShadowCamera(sun, p) {
  _v.copy(p).applyMatrix4(sun.shadow.camera.matrixWorldInverse).applyMatrix4(sun.shadow.camera.projectionMatrix);
  return Math.abs(_v.x) <= 1 && Math.abs(_v.y) <= 1 && _v.z >= -1 && _v.z <= 1;
}

/** One camera: share of the visible pad and mast points inside the fitted shadow camera. */
function coverOne({ hour, target, dist, az, el, aspect, shift, phone }) {
  const sun = makeSun(phone);
  const night = hour >= 19 || hour < 5;
  const dir = sunDirection(hour, new THREE.Vector3());
  if (night) dir.negate();                               // the moon, as src/site/dayNight.js does
  sun.position.copy(dir).multiplyScalar(160);
  const scene = new THREE.Scene();
  scene.add(sun, sun.target);
  scene.updateMatrixWorld(true);
  const fit = createSunShadowFit(sun);
  const cam = new THREE.PerspectiveCamera(45, aspect, 0.5, 2500);
  if (shift) {
    // desktop side panel open: the view is shifted left by half the panel (src/ui.js setLayoutListener)
    const w = 1280, h = Math.round(1280 / aspect);
    cam.setViewOffset(w, h, shift, 0, w, h);
  }
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  cam.position.set(target[0] + Math.cos(e) * Math.cos(a) * dist, target[1] + Math.sin(e) * dist, target[2] + Math.cos(e) * Math.sin(a) * dist);
  cam.lookAt(target[0], target[1], target[2]);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  fit.update(cam);
  sun.shadow.updateMatrices(sun);
  _f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const count = (pts) => {
    let seen = 0, ok = 0;
    for (const p of pts) if (_f.containsPoint(p)) { seen++; if (inShadowCamera(sun, p)) ok++; }
    return { seen, ok };
  };
  return { pad: count(PAD), mast: count(MAST), cut: fit.state.cut, size: [fit.state.sizeX, fit.state.sizeY] };
}

/**
 * Sweep the cameras. Returns every camera that sees some pad or mast but loses cover of any of it.
 * @returns {{ tried: number, seeing: number, lost: object[], zoomOut: object[], presetCuts: object }}
 */
export function shadowZoomCover() {
  const D = CAMERA_MAX_DISTANCE;
  const hours = [8, 11, 14, 17.4, 22];
  const targets = [CAMERA_PRESETS[0].target, [0, 0, 0], [120, 0, 0], [-90, 0, 110], [0, 0, -160]];
  const views = [
    { aspect: 1280 / 720, shift: 0, phone: false },
    { aspect: 1280 / 720, shift: 170, phone: false },
    { aspect: 390 / 844, shift: 0, phone: true },
  ];
  const lost = [];
  let tried = 0, seeing = 0;
  for (const hour of hours) for (const target of targets) for (const v of views) for (const az of [0, 60, 120, 180, 240, 300]) for (const el of [8, 25, 50, 85]) {
    const c = { hour, target, dist: D, az, el, ...v };
    const r = coverOne(c);
    tried++;
    if (r.pad.seen + r.mast.seen === 0) continue;
    seeing++;
    if (r.pad.ok < r.pad.seen || r.mast.ok < r.mast.seen) lost.push({ ...c, pad: `${r.pad.ok}/${r.pad.seen}`, mast: `${r.mast.ok}/${r.mast.seen}` });
  }
  // the reviewer's case: scroll out along the default Overview line at 11:00
  const o = CAMERA_PRESETS[0], dir = new THREE.Vector3().fromArray(o.position).sub(new THREE.Vector3().fromArray(o.target));
  const az0 = THREE.MathUtils.radToDeg(Math.atan2(dir.z, dir.x)), el0 = THREE.MathUtils.radToDeg(Math.asin(dir.y / dir.length()));
  const zoomOut = [];
  for (const dist of [300, 400, 450, 480, 500, D]) {
    const r = coverOne({ hour: 11, target: o.target, dist, az: az0, el: el0, aspect: 1280 / 720, shift: 0, phone: false });
    zoomOut.push({ dist, pad: r.pad.seen ? Math.round((100 * r.pad.ok) / r.pad.seen) : null, mast: `${r.mast.ok}/${r.mast.seen}` });
  }
  return { tried, seeing, lost, zoomOut };
}
