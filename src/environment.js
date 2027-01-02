import * as THREE from 'three';
import { MATERIALS, registerMaterial } from './materials.js';
import { LAYOUT } from './layout.js';
import { box, cyl, BeamBatch, v3 } from './geometry.js';
import { skyNightUniforms, SKY_NIGHT_GLSL, SKY_NIGHT_VERTEX, SKY_NIGHT_VERTEX_MAIN } from './sky/skyChunk.js';
import { mulberry32, terrainHeight, roadCenterX, GATE_X, GATE_Z, ROAD_END_Z, WIND, STOCK_BORE } from './site/terrain.js';
import { buildGround } from './site/country/ground.js';
import { buildTracks } from './site/country/tracks.js';
import { buildPlants } from './site/country/plants.js';
import { buildStation } from './site/country/station.js';
import { buildHorizon } from './site/country/horizon.js';
import { makeSign } from './site/signs.js';
import { mergeStatic } from './merge.js';
import { PAD_BLEND } from './finish/shader.js';
import { buildPadWindrow, skipOldBermDraws } from './site/padWindrow.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();

/**
 * Plants and rocks cast shadows only within this distance of the pad edge. src/site/country/plants.js
 * builds near and far copies of each kind on this line (stage 4, S4-08).
 */
export const NEAR_SHADOW_MARGIN = 60;

/** Direction of the sun (matches the directional light in scene.js). */
export const SUN_DIR = new THREE.Vector3(55, 95, 40).normalize();

/* ------------------------------------------------------------------ */
/*  Sky: gradient + horizon dust haze + sun glow + drifting fbm clouds */
/* ------------------------------------------------------------------ */
let _cloudNoiseTex = null;

function tileHash(ix, iy, seed) {
  let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = tileHash(x0, y0, seed);
  const b = tileHash(x1, y0, seed);
  const c = tileHash(x0, y1, seed);
  const d = tileHash(x1, y1, seed);
  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fy;
}

function tileFbm(u, v, basePeriod, seed) {
  let amp = 0.5;
  let sum = 0;
  let p = basePeriod;
  for (let o = 0; o < 5; o++) {
    sum += amp * tileNoise(u, v, p, seed + o * 31);
    p *= 2;
    amp *= 0.5;
  }
  return sum;
}

function getCloudNoiseTexture() {
  if (_cloudNoiseTex) return _cloudNoiseTex;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const coarse = tileFbm(u, v, 8, 101);
      const fine = tileFbm(u, v, 8, 509);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.min(1, Math.max(0, coarse)) * 255);
      data[idx + 1] = Math.round(Math.min(1, Math.max(0, fine)) * 255);
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _cloudNoiseTex = tex;
  return tex;
}

export function makeSkyMaterial({ sunIntensity = 10, clouds = true, nightSky = true } = {}) {
  const uniforms = {
    zenith: { value: new THREE.Color(0x1f5cb5) },
    horizon: { value: new THREE.Color(0x9cc4e8) },
    haze: { value: new THREE.Color(0xe2cdb4) },
    groundCol: { value: new THREE.Color(0xb8724e) },
    sunDir: { value: SUN_DIR.clone() },
    sunColor: { value: new THREE.Color(0xfff0d6) },
    sunIntensity: { value: sunIntensity },
    time: { value: 0 },
    wind: { value: new THREE.Vector2(WIND.x, WIND.z) },
    cloudAmount: { value: 0.46 },
    sunVis: { value: 1 },
    night: { value: 0 },
    moonDir: { value: new THREE.Vector3(0, -1, 0) },
    glow: { value: 0 },
    glowColor: { value: new THREE.Color(0xff8a3c) },
    cloudTint: { value: new THREE.Color(1, 1, 1) },
  };
  if (clouds) uniforms.cloudNoise = { value: getCloudNoiseTexture() };
  if (nightSky) Object.assign(uniforms, skyNightUniforms());

  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vDir;
      ${nightSky ? SKY_NIGHT_VERTEX : ''}
      void main() {
        vDir = normalize(position);
        ${nightSky ? SKY_NIGHT_VERTEX_MAIN : ''}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 haze; uniform vec3 groundCol;
      uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunIntensity;
      uniform float sunVis; uniform float glow; uniform vec3 glowColor;
      ${clouds ? 'uniform float time; uniform vec2 wind; uniform float cloudAmount; uniform vec3 cloudTint; uniform sampler2D cloudNoise;' : ''}
      ${nightSky ? 'uniform float night; uniform vec3 moonDir;' : ''}
      varying vec3 vDir;
      ${nightSky ? SKY_NIGHT_GLSL : ''}
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(horizon, zenith, pow(h, 0.5));
        col = mix(col, haze, smoothstep(0.11, 0.0, d.y) * 0.78);
        // sunrise / sunset glow toward the sun's azimuth
        float az = pow(max(dot(normalize(d.xz + 1e-5), normalize(sunDir.xz + 1e-5)), 0.0), 2.0);
        col = mix(col, glowColor, glow * az * smoothstep(0.42, 0.0, d.y));
        ${clouds ? `float cover = 0.0;
        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.14) * 1.5 - wind * time * 0.012;
          float n = texture2D(cloudNoise, uv * 0.125).r;
          float c = smoothstep(1.0 - cloudAmount, 1.0 - cloudAmount + 0.26, n);
          float shade = smoothstep(0.25, 0.85, texture2D(cloudNoise, uv * 0.3375 + vec2(0.37, 0.19)).g);
          vec3 cc = mix(vec3(0.74, 0.77, 0.83), vec3(1.0, 0.99, 0.97), shade);
          cover = c * smoothstep(0.015, 0.2, d.y) * 0.92;
          col = mix(col, cc * cloudTint, cover);
        }` : ''}
        float sd = max(dot(d, sunDir), 0.0);
        col += sunColor * sunVis * (pow(sd, 2200.0) * sunIntensity + pow(sd, 90.0) * 0.22 + pow(sd, 10.0) * 0.07);
        ${nightSky ? `// Milky Way and moon (src/sky/skyChunk.js); the stars are a point layer (src/sky/nightSky.js)
        if (night > 0.01) col = nightSky(col, normalize(vWorld - cameraPosition), ${clouds ? 'cover' : '0.0'});` : ''}
        col = mix(col, groundCol, smoothstep(0.0, -0.06, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Small scene used to bake the image-based lighting (sky above, red earth below). */
export function makeSkyEnvScene() {
  const s = new THREE.Scene();
  const m = makeSkyMaterial({ sunIntensity: 3, clouds: false, nightSky: false });
  m.uniforms.groundCol.value.set(0x7d6a5f);
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), m));
  return { scene: s, material: m };
}

/* ------------------------------------------------------------------ */
/*  Access road ribbon                                                  */
/* ------------------------------------------------------------------ */
const ROAD_VISUAL_WIDTH = 13;   // 9 m running surface + soft shoulders that fade into the earth

function makeRoadTexture() {
  const rnd = mulberry32(2106);
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a2603c';
  ctx.fillRect(0, 0, w, h);
  // graded crown is a little darker, wheel paths are polished pale
  ctx.fillStyle = 'rgba(70,36,20,0.25)';
  ctx.fillRect(w * 0.47, 0, w * 0.06, h);
  for (const u of [0.312, 0.458, 0.542, 0.688]) {
    const g = ctx.createLinearGradient((u - 0.045) * w, 0, (u + 0.045) * w, 0);
    g.addColorStop(0, 'rgba(214,170,132,0)');
    g.addColorStop(0.5, 'rgba(214,170,132,0.75)');
    g.addColorStop(1, 'rgba(214,170,132,0)');
    ctx.fillStyle = g;
    ctx.fillRect((u - 0.045) * w, 0, 0.09 * w, h);
  }
  // corrugations and loose stones
  for (let y = 0; y < h; y += 8) {
    ctx.fillStyle = 'rgba(60,30,16,0.045)';
    ctx.fillRect(w * 0.2, y + (y % 16 ? 1 : 0), w * 0.6, 3);
  }
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(60,32,20,0.35)' : 'rgba(230,200,170,0.3)';
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // soft shoulders: alpha ramps to zero at both edges
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const edge = Math.min(u, 1 - u);
      const ragged = 0.02 * Math.sin((y / h) * Math.PI * 6) + 0.012 * Math.sin((y / h) * Math.PI * 14 + x * 0.1);
      const a = THREE.MathUtils.smoothstep(edge + ragged, 0.03, 0.15);
      d[(y * w + x) * 4 + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function buildRoad(g) {
  const z0 = GATE_Z - 1.5;
  const step = 4;
  const n = Math.ceil((ROAD_END_Z - z0) / step);
  const pos = [];
  const uv = [];
  const idx = [];
  let dist = 0;
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const z = z0 + i * step;
    const x = roadCenterX(z);
    const tx = roadCenterX(z + 0.5) - roadCenterX(z - 0.5);
    const len = Math.hypot(tx, 1);
    const nx = 1 / len;          // perpendicular in plan (pointing +X)
    const nz = -tx / len;
    if (prev) dist += Math.hypot(x - prev.x, z - prev.z);
    prev = { x, z };
    for (const s of [-1, 1]) {
      const px = x + (s * nx * ROAD_VISUAL_WIDTH) / 2;
      const pz = z + (s * nz * ROAD_VISUAL_WIDTH) / 2;
      pos.push(px, terrainHeight(px, pz) + 0.07, pz);
      uv.push(s < 0 ? 0 : 1, dist / ROAD_VISUAL_WIDTH);
    }
    if (i < n) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  const mat = registerMaterial(new THREE.MeshStandardMaterial({ map: makeRoadTexture(), roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const road = new THREE.Mesh(geom, mat);
  road.name = 'AccessRoad';
  road.receiveShadow = true;
  road.renderOrder = 1;
  g.add(road);

  // guide posts with red reflectors, both sides
  const postZs = [];
  for (let z = GATE_Z + 16; z < 430; z += 26) postZs.push(z);
  const postGeom = new THREE.BoxGeometry(0.1, 1.0, 0.04);
  const posts = new THREE.InstancedMesh(postGeom, MATERIALS.containerWhite, postZs.length * 2);
  const reflMat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.3, emissive: 0x4a0606 }));
  const refl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.105, 0.12, 0.045), reflMat, postZs.length * 2);
  let k = 0;
  for (const z of postZs) {
    for (const s of [-1, 1]) {
      const x = roadCenterX(z) + s * 5.4;
      const y = terrainHeight(x, z);
      _q.identity();
      _s.set(1, 1, 1);
      posts.setMatrixAt(k, _m.compose(_p.set(x, y + 0.5, z), _q, _s));
      refl.setMatrixAt(k, _m.compose(_p.set(x, y + 0.82, z), _q, _s));
      k++;
    }
  }
  posts.castShadow = true;
  posts.frustumCulled = false;
  refl.frustumCulled = false;
  g.add(posts, refl);

  // cattle grid across the gateway
  const grid = new THREE.Group();
  grid.name = 'CattleGrid';
  for (let i = 0; i < 10; i++) grid.add(box(11.4, 0.07, 0.12, MATERIALS.galvanised, GATE_X, 0.075, GATE_Z + 0.5 + i * 0.32));
  for (const s of [-1, 1]) grid.add(box(0.2, 0.12, 3.3, MATERIALS.subSteel, GATE_X + s * 5.75, 0.08, GATE_Z + 1.95));
  for (const dz of [0.25, 3.65]) grid.add(box(11.7, 0.14, 0.25, MATERIALS.concrete, GATE_X, 0.07, GATE_Z + dz));
  g.add(grid);

  // site entry board and speed sign
  const entry = new THREE.Group();
  entry.name = 'EntrySign';
  const board = makeSign([
    { text: 'RIG 12', size: 76, color: '#ffffff' },
    { text: 'DIRECTIONAL WELL  KW-7H', size: 40 },
    { text: 'ALL VISITORS REPORT TO SITE OFFICE', size: 30 },
    { text: 'PPE MUST BE WORN BEYOND THIS POINT', size: 30, color: '#b11f1f' },
  ], 4.2, 2.4, { band: '#1f4a78' });
  board.position.set(0, 2.5, 0);
  entry.add(board);
  for (const s of [-1, 1]) entry.add(cyl(0.06, 0.06, 3.7, MATERIALS.galvanised, 10, s * 1.8, 1.85, -0.06));
  entry.position.set(GATE_X + 9.4, 0, GATE_Z + 7);
  entry.rotation.y = -0.25;
  g.add(entry);

  const speed = new THREE.Group();
  const disc = makeSign([{ text: '10', size: 150, color: '#111' }], 0.9, 0.9, { width: 256, height: 256, bg: '#ffffff', border: '#c81e1e' });
  disc.position.y = 1.9;
  speed.add(disc, cyl(0.035, 0.035, 2.3, MATERIALS.galvanised, 8, 0, 1.15, -0.05));
  speed.position.set(GATE_X - 7.2, 0, GATE_Z + 9);
  speed.rotation.y = 0.15;
  g.add(speed);
}

/** Fan of dry grass blades on a transparent background (alpha-tested tuft card). */
function makeTuftTexture() {
  const rnd = mulberry32(2107);
  const w = 128;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x0 = w * (0.3 + rnd() * 0.4);
    const lean = (rnd() - 0.5) * 1.5;
    const len = h * (0.45 + rnd() * 0.5);
    const shade = 150 + Math.floor(rnd() * 90);
    ctx.strokeStyle = `rgb(${shade + 10},${shade},${Math.floor(shade * 0.72)})`;
    ctx.lineWidth = 2 + rnd() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x0, h);
    ctx.quadraticCurveTo(x0 + lean * len * 0.25, h - len * 0.6, x0 + lean * len * 0.6, h - len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
/*  Stock bore: windmill, tank and trough for the cattle                */
/* ------------------------------------------------------------------ */
export { STOCK_BORE };

function buildWindmill(g) {
  const grp = new THREE.Group();
  grp.name = 'StockBore';
  const { x, z } = STOCK_BORE;
  const y0 = terrainHeight(x, z);
  grp.position.set(x, y0, z);

  const legs = new BeamBatch(MATERIALS.galvanised, 'cyl');
  const H = 10;
  const corners = (y, hw) => [v3(-hw, y, -hw), v3(hw, y, -hw), v3(hw, y, hw), v3(-hw, y, hw)];
  const base = corners(0, 1.5);
  const top = corners(H, 0.25);
  for (let i = 0; i < 4; i++) legs.add(base[i], top[i], 0.045);
  for (let b = 1; b <= 4; b++) {
    const f0 = (b - 1) / 4;
    const f1 = b / 4;
    const r0 = base.map((p, i) => p.clone().lerp(top[i], f0));
    const r1 = base.map((p, i) => p.clone().lerp(top[i], f1));
    for (let i = 0; i < 4; i++) {
      legs.add(r1[i], r1[(i + 1) % 4], 0.025);
      legs.add(r0[i], r1[(i + 1) % 4], 0.018);
    }
  }
  legs.add(v3(0, 0, 0), v3(0, H, 0), 0.03);   // pump rod
  grp.add(legs.build());

  // head: wheel on the upwind side, tail vane downwind
  const head = new THREE.Group();
  head.position.y = H + 0.35;
  head.rotation.y = Math.atan2(-WIND.x, -WIND.z);   // local +Z faces into the wind
  const wheel = new THREE.Group();
  wheel.position.z = 0.7;
  const bladeMat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0xaab2b8, roughness: 0.45, metalness: 0.75, side: THREE.DoubleSide }));
  const bladeGeom = new THREE.PlaneGeometry(0.42, 1.25);
  for (let i = 0; i < 18; i++) {
    const hold = new THREE.Group();
    hold.rotation.z = (i / 18) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeom, bladeMat);
    blade.position.y = 1.0;
    blade.rotation.y = -0.5;      // pitched so the wind drives the wheel clockwise, seen from upwind
    blade.castShadow = true;
    hold.add(blade);
    wheel.add(hold);
  }
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.025, 6, 40), MATERIALS.galvanised));
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.025, 6, 24), MATERIALS.galvanised));
  head.add(wheel);
  head.add(box(0.3, 0.35, 0.9, MATERIALS.motorGrey, 0, 0, 0.2));
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0), bladeMat);
  tail.rotation.y = Math.PI / 2;
  tail.position.set(0, 0.1, -2.3);
  tail.castShadow = true;
  head.add(tail);
  head.add(box(0.05, 0.05, 2.0, MATERIALS.galvanised, 0, 0, -1.0));
  grp.add(head);

  // corrugated stock tank with water, and a trough
  const waterMat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0x3f6f7a, roughness: 0.08, metalness: 0.3 }));
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.7, 36, 1, true), registerMaterial(new THREE.MeshStandardMaterial({ color: 0xa5adb3, roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide })));
  tank.position.set(6.5, 0.85, 1.5);
  tank.castShadow = true;
  grp.add(tank);
  const water = new THREE.Mesh(new THREE.CircleGeometry(3.15, 36), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(6.5, 1.45, 1.5);
  grp.add(water);
  grp.add(box(6, 0.5, 0.9, MATERIALS.concrete, 7, 0.25, -5));
  const tw = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 0.65), waterMat);
  tw.rotation.x = -Math.PI / 2;
  tw.position.set(7, 0.51, -5);
  grp.add(tw);
  // bare, trampled ground around the water
  const bare = new THREE.Mesh(new THREE.CircleGeometry(15, 28), registerMaterial(new THREE.MeshStandardMaterial({ color: 0x9a5a3a, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  bare.rotation.x = -Math.PI / 2;
  bare.position.set(5, 0.12, -1);
  grp.add(bare);

  g.add(grp);
  return wheel;
}

/* ------------------------------------------------------------------ */
export function buildEnvironment() {
  const g = new THREE.Group();
  g.name = 'Environment';
  const rnd = mulberry32(1234);

  const skyMat = makeSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  g.add(sky);

  /* ---- The country: red earth, washouts, scalds, gravel and the dry creek (src/site/country/) ---- */
  const ground = buildGround();
  g.add(ground);

  /* ---- Compacted gravel pad 110 x 90 with a graded windrow around it ----
   * The pad mesh runs PAD_BLEND (6 m, where the terrain is still flat) past the pad edge each side: its finish (src/finish/shader.js) blends the
   * gravel into the red earth over a ragged band there, in the same colours as the ground. */
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(LAYOUT.siteX + PAD_BLEND * 2, LAYOUT.siteZ + PAD_BLEND * 2), MATERIALS.gravel);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.02;
  pad.receiveShadow = true;
  g.add(pad);

  const hx = LAYOUT.siteX / 2;
  const hz = LAYOUT.siteZ / 2;
  /* the windrow a grader leaves round the pad edge: one continuous bank (src/site/padWindrow.js).
     The old row of lumps drew from rnd(); the same draws are made here, so nothing placed later moves */
  skipOldBermDraws(rnd);
  const berm = buildPadWindrow();
  registerMaterial(berm.material);
  g.add(berm);
  const bermMat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }));   // termite mounds below

  /* ---- Rig mats around the substructure (instanced, slight tone variation) ---- */
  const matGeom = new THREE.BoxGeometry(2.4, 0.2, 8);
  const matCols = [];
  for (let x = -22.8; x <= 22.8; x += 2.45) for (let z = -12; z <= 16; z += 8.1) {
    if (Math.abs(x) < 1.6 && Math.abs(z) < 4.5) continue;   // leave the well cellar open
    matCols.push([x, z]);
  }
  const mats = new THREE.InstancedMesh(matGeom, MATERIALS.rigMat, matCols.length);
  matCols.forEach(([x, z], i) => {
    _q.identity();
    mats.setMatrixAt(i, _m.compose(_p.set(x, 0.1, z), _q, _s.set(1, 1, 1)));
    mats.setColorAt(i, _c.setHSL(0.07, 0.25, 0.18 + rnd() * 0.08));
  });
  mats.receiveShadow = true;
  mats.castShadow = true;
  g.add(mats);

  // concrete cellar slab at well centre
  g.add(box(3.4, 0.3, 3.4, MATERIALS.concrete, 0, 0.15, 0));
  const cellarRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.5, 32), MATERIALS.rubber);
  cellarRing.rotation.x = -Math.PI / 2;
  cellarRing.position.y = 0.31;
  g.add(cellarRing);

  buildRoad(g);

  /* ---- Oil-stained working areas: drawn by the pad finish (src/finish/padMask.js OIL_STAINS) ----
   * The random draws the old stain discs made are kept, so everything placed after them stays put. */
  for (let i = 0; i < 7; i++) rnd();

  /* ---- Drainage trench / containment along the rear pad edge and a sump ---- */
  const trench = new THREE.Mesh(new THREE.PlaneGeometry(LAYOUT.siteX - 4, 1.2), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1 }));
  trench.rotation.x = -Math.PI / 2;
  trench.position.set(0, 0.04, -LAYOUT.siteZ / 2 + 2);
  g.add(trench);
  g.add(box(4, 0.6, 3, MATERIALS.concrete, 12, 0.3, -20));
  const sumpMud = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.6), MATERIALS.mudBrown);
  sumpMud.rotation.x = -Math.PI / 2;
  sumpMud.position.set(12, 0.61, -20);
  g.add(sumpMud);

  // grass tussocks: three crossed alpha-tested blade cards each, coloured green or straw per instance
  const tuftGeom = new THREE.BufferGeometry();
  {
    const p = [];
    const uvs = [];
    const nrm = [];
    const ix = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      const cx = Math.cos(a) * 0.75;
      const cz = Math.sin(a) * 0.75;
      const v = p.length / 3;
      p.push(-cx, 0, -cz, cx, 0, cz, cx, 0.85, cz, -cx, 0.85, -cz);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      for (let n = 0; n < 4; n++) nrm.push(0, 1, 0);
      ix.push(v, v + 1, v + 2, v, v + 2, v + 3, v, v + 2, v + 1, v, v + 3, v + 2);
    }
    tuftGeom.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    tuftGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    tuftGeom.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    tuftGeom.setIndex(ix);
  }
  const grassMat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeTuftTexture(), alphaTest: 0.45, roughness: 1 }));

  /* ---- Trees, shrubs, grass, termite mounds, rocks and fallen branches (src/site/country/plants.js) ---- */
  const plants = buildPlants({ nearMargin: NEAR_SHADOW_MARGIN, grassMaterial: grassMat, grassGeometry: tuftGeom });
  g.add(...plants.meshes);
  const { treeSpots } = plants;

  /* ---- Station tracks, the fictional station, and the far tree line and ranges ---- */
  g.add(buildTracks((x, z) => terrainHeight(x, z) - 0.02));
  g.add(...buildStation());
  g.add(...buildHorizon());

  const wheel = buildWindmill(g);
  // the windmill wheel turns; plants and rocks are named instanced meshes and stay as they are
  mergeStatic(g, { keep: [wheel] });

  function update(dt, t) {
    skyMat.uniforms.time.value = t;
    wheel.rotation.z -= dt * (2.2 + Math.sin(t * 0.3) * 0.7);
  }

  return { group: g, update, treeSpots, skyMat, plantCounts: plants.counts };
}
