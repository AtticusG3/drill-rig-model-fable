import * as THREE from 'three';
import { createScene, CAMERA_PRESETS, IS_TOUCH } from './scene.js';
import { buildEnvironment, makeSkyEnvScene } from './environment.js';
import { buildMast } from './rig/mast.js';
import { buildSubstructure } from './rig/substructure.js';
import { buildHoistingAssembly } from './rig/topDrive.js';
import { buildDrawworks } from './rig/drawworks.js';
import { buildPipeHandling } from './rig/pipeHandling.js';
import { buildWellControl } from './rig/wellControl.js';
import { buildMudSystem } from './rig/mudSystem.js';
import { buildAuxiliary } from './rig/auxiliary.js';
import { buildThirdParty } from './rig/thirdParty.js';
import { buildDrillString } from './rig/drillString.js';
import { buildFloorEquipment } from './rig/floorEquipment.js';
import { ParticleSystem } from './site/particles.js';
import { buildTraffic } from './site/vehicles.js';
import { buildWildlife } from './site/wildlife.js';
import { createDayNight } from './site/dayNight.js';
import { TelemetryValidator } from './telemetry/validator.js';
import { LiveDriver } from './telemetry/liveDriver.js';
import { TelemetryClient } from './telemetry/client.js';
import { createLabels } from './labels.js';
import { RigAnimator } from './animations.js';
import { createUI } from './ui.js';
import { runValidation } from './validation.js';
import { beamBetween } from './geometry.js';
import { MATERIALS } from './materials.js';
import { createShadowFit } from './shadowFit.js';
import { LAYOUT } from './layout.js';
import { NEAR_SHADOW_MARGIN } from './environment.js';

const container = document.getElementById('app');
const { renderer, labelRenderer, scene, camera, controls, cameraRig, sun, hemi, ambient, setEnvironmentFrom, setViewShift, setResolutionScale } = createScene(container);

/* ---------------- Build the site ---------------- */
const env = buildEnvironment();
scene.add(env.group);
const envSky = makeSkyEnvScene();

const mast = buildMast();
const sub = buildSubstructure();
const hoist = buildHoistingAssembly(mast);
const drawworks = buildDrawworks(mast);
const bop = buildWellControl();
const pipe = buildPipeHandling();
const mud = buildMudSystem(hoist, bop);
const aux = buildAuxiliary();
const thirdParty = buildThirdParty();
const string = buildDrillString();
const floor = buildFloorEquipment();

const rigGroup = new THREE.Group();
rigGroup.name = 'Rig';
rigGroup.add(mast.group, sub.group, floor.group, hoist.group, hoist.linkGroup, hoist.lines, hoist.serviceLoop.mesh, string.group, drawworks.group, drawworks.fastLine, bop.group);
scene.add(rigGroup, pipe.group, mud.group, aux.group, thirdParty.group);

// deadline: crown deadline sheave -> deadline anchor on the drill floor (+X)
{
  const dead = beamBetween(mast.deadLineTop, sub.deadlineAnchor, 0.02, MATERIALS.wireRope);
  dead.name = 'Deadline';
  rigGroup.add(dead);
}

/* ---------------- Site life: traffic, wildlife, dust ---------------- */
const particles = new ParticleSystem(900);
const traffic = buildTraffic(particles);
const wildlife = buildWildlife(particles);
scene.add(traffic.group, wildlife.group, particles.points);
const site = { enabled: true, time: 0 };
const dayNight = createDayNight({ scene, renderer, sun, hemi, ambient, skyMat: env.skyMat, envSky, bakeEnvironment: setEnvironmentFrom, particles, wildlife });

/* ---------------- Sun shadow fit ----------------
 * Before every render of the scene, fit the sun's (or moon's) shadow camera to what the view camera
 * sees, so a low sun's long shadows are not cut off and close views get finer shadows. Casters are
 * the pad and the near plants and rocks, the same zone that casts shadows in environment.js. */
const shadowFit = createShadowFit(sun, {
  maxSize: sun.shadow.camera.right - sun.shadow.camera.left,
  zone: {
    minX: -LAYOUT.siteX / 2 - NEAR_SHADOW_MARGIN, maxX: LAYOUT.siteX / 2 + NEAR_SHADOW_MARGIN,
    minZ: -LAYOUT.siteZ / 2 - NEAR_SHADOW_MARGIN, maxZ: LAYOUT.siteZ / 2 + NEAR_SHADOW_MARGIN,
    top: LAYOUT.mastTopY + 8,       // crown, beacon and their shadows on the mast
  },
  casterTop: 100,                   // kites circle up to 99 m
  receiverMin: -2,
  receiverMax: LAYOUT.mastTopY + 8,
  viewDistance: 420,                // receivers further away get a shadow too small to see
});
scene.onBeforeRender = (r, s, cam) => shadowFit.update(cam);

/* ---------------- Live telemetry ---------------- */
const validator = new TelemetryValidator();
const live = { validator, driver: new LiveDriver(validator), client: new TelemetryClient(validator) };

const labels = createLabels(scene, hoist);
const rig = {
  scene, mast, sub, hoist, drawworks, pipe, mud, bop, aux, string, floor, thirdParty, traffic, wildlife, env, site, dayNight, live,
  obstacleRoots: [rigGroup, pipe.group, mud.group, aux.group, thirdParty.group],
};
const animator = new RigAnimator(rig);
rig.animator = animator;
animator.live = live.driver;
animator.setMode('drilling');     // start drilling ahead; Idle and the other modes are in the panel
const ui = createUI({ animator, rig, cameraRig, labels, renderer });

// keyboard camera presets
window.addEventListener('keydown', (e) => {
  const idx = parseInt(e.key, 10) - 1;
  if (idx >= 0 && idx < CAMERA_PRESETS.length && !e.ctrlKey && !e.metaKey) {
    cameraRig.flyTo(CAMERA_PRESETS[idx]);
    ui.setCameraPreset(CAMERA_PRESETS[idx].id);
  }
});

function stepSite(sdt) {
  site.time += sdt;
  env.update(sdt, site.time);
  thirdParty.update(sdt, site.time);
  traffic.state.enabled = site.enabled;
  traffic.update(sdt, site.time);
  if (site.enabled) wildlife.update(sdt, site.time);
  particles.update(sdt);
  dayNight.update(sdt);
}
site.step = stepSite;

ui.setLayoutListener(setViewShift);

/* ---------------- Adaptive quality (touch devices) ----------------
 * If the frame rate stays low, step the render resolution down, and as a last
 * resort turn shadows off. One-way: it never steps back up mid-session. */
const QUALITY_STEPS = [1, 0.85, 0.7];
const quality = { level: 0, fps: 60, since: 0, shadowsOff: false };
function adaptQuality(dt, now) {
  if (!IS_TOUCH || dt <= 0 || document.hidden) return;
  quality.fps += (1 / dt - quality.fps) * Math.min(1, dt * 1.5);
  if (now < 6000 || now - quality.since < 3500) return;
  if (quality.fps < 24) {
    quality.since = now;
    if (quality.level < QUALITY_STEPS.length - 1) {
      quality.level++;
      setResolutionScale(QUALITY_STEPS[quality.level]);
    } else if (!quality.shadowsOff) {
      quality.shadowsOff = true;
      ui.setShadows(false);
    }
  }
}

/* ---------------- Render loop ---------------- */
const clock = new THREE.Clock();
let validated = false;
function frame() {
  requestAnimationFrame(frame);
  const dt = clock.getDelta();
  animator.update(dt);

  // ambient site life runs on its own clock, independent of the rig sim speed
  stepSite(Math.min(dt, 0.1));
  particles.setViewport(renderer.domElement.height / renderer.getPixelRatio(), camera.fov);

  cameraRig.update(dt);
  controls.update();
  renderer.render(scene, camera);
  // hidden labels cost nothing: the main render has already updated the matrices
  if (labels.visible) labelRenderer.render(scene, camera);
  ui.update(dt, performance.now());
  adaptQuality(dt, performance.now());
  if (!validated) {
    validated = true;
    const results = runValidation(rig);
    const passed = results.filter((r) => r.pass).length;
    ui.validationLine.textContent = `${passed}/${results.length} start-up checks passed — details in the browser console (F12).`;
    ui.validationLine.className = `status-line ${passed === results.length ? 'ok' : 'warn'}`;
    document.getElementById('loading').classList.add('hidden');
  }
}
frame();

// expose for console inspection / scripted testing
window.rig = rig;
window.rigApp = { cameraRig, presets: CAMERA_PRESETS, ui, renderer, camera, controls, particles, quality, shadowFit };
