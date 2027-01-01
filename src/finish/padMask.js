import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { mulberry32 } from '../site/terrain.js';
import { PAD_MASK } from './shader.js';

/*
 * Working-wear mask for the pad and mats (stage 5, spec 0002), baked once into a small seeded data
 * texture over the pad and read by the pad, mats and ground finishes in src/finish/shader.js:
 *
 *   R  tyre wear along the truck routes
 *   G  wet drilling mud: round the cellar, along the flowline, at the shakers, tanks and sump
 *   B  oil: under the pumps, generators, fuel bund and power house, and older stains
 *   A  contact shade: a dark band round everything that stands on the pad (skids, cabins,
 *      containers, racks, tanks, parked vehicles). This is the phone's contact shadow, and it
 *      darkens the ground under parts on desktop too
 *
 * A data texture, not a canvas: the stage 4 seed check counts the canvas textures in the scene.
 */

const X0 = -64, Z0 = -54, W = 128, D = 108;     // m, the area the mask covers (pad plus its blend)
const RES = 0.25;                               // m per texel

/** Older oil stains on the pad (moved here from src/environment.js, where they were dark discs). */
export const OIL_STAINS = [[-11, 6, 2.2], [-12.5, -1, 1.6], [6, -9, 1.9], [-15, -30, 2.6], [-21, -27, 1.8], [10, 24, 1.4], [-3, 15, 1.2]];

function field(nx, nz) {
  return { nx, nz, r: new Float32Array(nx * nz), g: new Float32Array(nx * nz), b: new Float32Array(nx * nz), a: new Float32Array(nx * nz) };
}

/** Stamp f(x, z) -> 0..1 into `ch` with max(), over the texels within the world box lo..hi. */
function stamp(F, ch, x0, z0, x1, z1, f) {
  const i0 = Math.max(0, Math.floor((x0 - X0) / RES)), i1 = Math.min(F.nx - 1, Math.ceil((x1 - X0) / RES));
  const j0 = Math.max(0, Math.floor((z0 - Z0) / RES)), j1 = Math.min(F.nz - 1, Math.ceil((z1 - Z0) / RES));
  const arr = F[ch];
  for (let j = j0; j <= j1; j++) {
    const z = Z0 + (j + 0.5) * RES;
    for (let i = i0; i <= i1; i++) {
      const v = f(X0 + (i + 0.5) * RES, z);
      const k = j * F.nx + i;
      if (v > arr[k]) arr[k] = v;
    }
  }
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const boxDist = (x, z, cx, cz, hx, hz) => {
  const dx = Math.abs(x - cx) - hx, dz = Math.abs(z - cz) - hz;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
};

/** Small seeded value noise over the mask, for ragged edges. */
function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const N = 64, g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return (x, z, s) => {
    const u = x * s, v = z * s;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const a = g[((j & 63) * N) + (i & 63)], b = g[((j & 63) * N) + ((i + 1) & 63)];
    const c = g[(((j + 1) & 63) * N) + (i & 63)], d = g[(((j + 1) & 63) * N) + ((i + 1) & 63)];
    const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
  };
}

/**
 * Build the mask and bind it to the finish shader.
 * @param {object} o
 *   routes:  truck routes from src/site/vehicles.js ({ samples: Vector3[] } each)
 *   boxes:   world Box3 list of everything on the site (collectBoxes over the obstacle roots)
 */
export function buildPadMask({ routes = {}, boxes = [] } = {}) {
  const nx = Math.round(W / RES), nz = Math.round(D / RES);
  const F = field(nx, nz);
  const nz1 = makeNoise(5101), nz2 = makeNoise(5102);
  const ragged = (x, z) => (nz1(x, z, 0.35) - 0.5) * 1.6 + (nz2(x, z, 1.3) - 0.5) * 0.6;

  /* R: tyre wear, two wheel lines per route and a broad compacted lane */
  for (const route of Object.values(routes)) {
    const s = route.samples || [];
    for (let i = 1; i < s.length; i += 2) {
      const p = s[i], q = s[i - 1];
      if (Math.abs(p.x) > L.siteX / 2 + 4 || Math.abs(p.z) > L.siteZ / 2 + 4) continue;
      const len = Math.hypot(p.x - q.x, p.z - q.z) || 1;
      const nxv = (p.z - q.z) / len, nzv = -(p.x - q.x) / len;
      for (const off of [-0.98, 0.98]) {
        const cx = p.x + nxv * off, cz = p.z + nzv * off;
        stamp(F, 'r', cx - 0.6, cz - 0.6, cx + 0.6, cz + 0.6, (x, z) => 0.9 * (1 - smooth(0.2, 0.55, Math.hypot(x - cx, z - cz))));
      }
      stamp(F, 'r', p.x - 2.6, p.z - 2.6, p.x + 2.6, p.z + 2.6, (x, z) => 0.35 * (1 - smooth(0.8, 2.6, Math.hypot(x - p.x, z - p.z))));
    }
  }
  // a worn apron inside the gate, where every truck turns
  stamp(F, 'r', 14, 30, 36, 46, (x, z) => 0.3 * (1 - smooth(4, 10, Math.hypot(x - 24, z - 40) + ragged(x, z) * 2)));

  /* G: wet mud */
  const tankX = L.mudTankX, tl = L.mudTankLength, tw = L.mudTankWidth;
  const wet = (x, z, d, w) => 1 - smooth(0, w, d + ragged(x, z));
  stamp(F, 'g', -9, -9, 9, 9, (x, z) => wet(x, z, Math.hypot(x, z) - 3.2, 3.0));                         // round the cellar
  // the substructure stands in it: mud run off the floor spreads past the footprint, so it shows from above
  // it reaches a few metres past the mats in tongues and puddles, so it reads beside the rig from the Overview
  stamp(F, 'g', -L.floorX / 2 - 9, -L.floorZ / 2 - 9, L.floorX / 2 + 9, L.floorZ / 2 + 9,
    (x, z) => 0.95 * wet(x, z, boxDist(x, z, 0, 0, L.floorX / 2, L.floorZ / 2) - 1.5 + ragged(x, z) * 2.2, 5.5) * (0.55 + 0.7 * nz1(x, z, 0.5)));
  // carried out on boots and pipe from the V-door along the catwalk, and back to the shakers
  stamp(F, 'g', -3, L.floorZ / 2, 3, L.floorZ / 2 + 14, (x, z) => 0.8 * wet(x, z, Math.abs(x) - 2.4, 2.0) * (1 - smooth(3, 14, z - L.floorZ / 2)));
  stamp(F, 'g', -3, L.shakerTankZ, 4, -L.floorZ / 2, (x, z) => 0.55 * wet(x, z, Math.abs(x - 0.6) - 1.0, 1.8) * (0.4 + 0.8 * nz2(x, z, 0.4)));
  stamp(F, 'g', -2, -15, 3, 1, (x, z) => 0.8 * wet(x, z, boxDist(x, z, 0.6, -7, 0.4, 7), 1.0));          // drips under the flowline
  stamp(F, 'g', tankX - tl / 2 - 4, L.shakerTankZ - tw / 2 - 4, tankX + tl / 2 + 4, L.shakerTankZ + tw / 2 + 4,
    (x, z) => wet(x, z, boxDist(x, z, tankX, L.shakerTankZ, tl / 2, tw / 2) - 1.2, 3.0));                // round the shakers, spreading past the skid
  stamp(F, 'g', tankX + tl / 2 - 1, L.shakerTankZ - 5, tankX + tl / 2 + 7, L.shakerTankZ + 5,
    (x, z) => wet(x, z, boxDist(x, z, tankX + tl / 2 + 2.4, L.shakerTankZ, 2.0, 2.6), 1.6));             // cuttings pile at the shaker end
  for (const z of L.mudTankZs) {
    stamp(F, 'g', tankX - tl / 2 - 3, z - tw / 2 - 3, tankX + tl / 2 + 3, z + tw / 2 + 3,
      (x, zz) => 0.7 * wet(x, zz, boxDist(x, zz, tankX, z, tl / 2, tw / 2) - 0.1, 1.2) * (0.5 + nz2(x, zz, 0.6)));
  }
  stamp(F, 'g', 8, -24, 16, -16, (x, z) => wet(x, z, boxDist(x, z, 12, -20, 2.2, 1.7), 1.6));           // sump

  /* B: oil */
  const pumpX0 = Math.min(...L.mudPumpXs) - 1.9, pumpX1 = Math.max(...L.mudPumpXs) + 1.9;
  // each pump skid is 3.2 x 7.6 m; oil weeps from the fluid end and the crankcase and spreads past the skid
  for (const px of L.mudPumpXs) {
    // spreading a metre or two past the skid, so it shows beside the pump and not only under it
    stamp(F, 'b', px - 7, L.mudPumpZ - 9, px + 7, L.mudPumpZ + 9, (x, z) => 0.95 * (1 - smooth(0.8, 3.4, boxDist(x, z, px, L.mudPumpZ, 1.6, 3.8) + ragged(x, z) * 1.4)));
  }
  stamp(F, 'b', pumpX0 - 2, L.mudPumpZ - 6, pumpX1 + 2, L.mudPumpZ + 6, (x, z) => 0.35 * (1 - smooth(0, 2.5, boxDist(x, z, (pumpX0 + pumpX1) / 2, L.mudPumpZ, (pumpX1 - pumpX0) / 2, 4) + ragged(x, z))));
  // generator containers are 12 x 3 m with the engine at the exhaust (-X) end
  for (const gz of L.generatorZs) {
    stamp(F, 'b', L.generatorX - 11, gz - 6, L.generatorX + 8, gz + 6, (x, z) => 0.85 * (1 - smooth(0.6, 3.2, boxDist(x, z, L.generatorX - 3.5, gz, 3.0, 1.5) + ragged(x, z) * 1.3)));
    // a fuelling and service patch on the open, sunlit side by the engine end, where it is seen
    stamp(F, 'b', L.generatorX - 12, gz - 3, L.generatorX - 4, gz + 3, (x, z) => 0.9 * (1 - smooth(0.4, 1.8, Math.hypot((x - (L.generatorX - 7.8)) * 0.8, z - gz - 0.6) + ragged(x, z) * 0.9)));
  }
  const [fx, , fz] = L.fuelTank;
  stamp(F, 'b', fx - 6, fz - 9, fx + 6, fz + 9, (x, z) => 0.6 * (1 - smooth(-1, 1.5, boxDist(x, z, fx, fz, 3.2, 6.2) + ragged(x, z))));
  stamp(F, 'b', L.powerHouse[0] + 1, L.powerHouse[2] - 9, L.powerHouse[0] + 6, L.powerHouse[2] - 4, (x, z) => 0.6 * (1 - smooth(-0.3, 1.2, boxDist(x, z, L.powerHouse[0] + 3.2, L.powerHouse[2] - 6.5, 1.1, 0.9) + ragged(x, z))));
  for (const [sx, sz, r] of OIL_STAINS) {
    stamp(F, 'b', sx - r - 2, sz - r - 2, sx + r + 2, sz + r + 2, (x, z) => 0.75 * (1 - smooth(r * 0.5, r * 1.15, Math.hypot(x - sx, (z - sz) * 1.15) + ragged(x, z) * 0.6)));
  }

  /* A: contact shade round everything standing on the ground */
  for (const b of boxes) {
    if (b.min.y > 0.7 || b.max.y < 0.05) continue;
    const hx = (b.max.x - b.min.x) / 2, hz = (b.max.z - b.min.z) / 2;
    if (hx * hz < 0.02 || hx > 40 || hz > 40) continue;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const tall = Math.min(1, (b.max.y - Math.max(0, b.min.y)) / 1.5);
    const reach = 0.35 + 0.55 * tall;
    stamp(F, 'a', b.min.x - reach, b.min.z - reach, b.max.x + reach, b.max.z + reach, (x, z) => {
      const d = boxDist(x, z, cx, cz, hx, hz);
      return (0.35 + 0.5 * tall) * (1 - smooth(-0.15, reach, d));
    });
  }

  const px = new Uint8Array(nx * nz * 4);
  for (let k = 0; k < nx * nz; k++) {
    px[k * 4] = Math.round(255 * Math.min(1, F.r[k]));
    px[k * 4 + 1] = Math.round(255 * Math.min(1, F.g[k]));
    px[k * 4 + 2] = Math.round(255 * Math.min(1, F.b[k]));
    px[k * 4 + 3] = Math.round(255 * Math.min(1, F.a[k]));
  }
  const tex = new THREE.DataTexture(px, nx, nz, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = 'finish:padMask';
  tex.needsUpdate = true;
  const old = PAD_MASK.map.value;
  PAD_MASK.map.value = tex;
  PAD_MASK.rect.value.set(X0, Z0, W, D);
  old.dispose();
  return tex;
}
