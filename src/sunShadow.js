import { createShadowFit } from './shadowFit.js';
import { LAYOUT } from './layout.js';
import { NEAR_SHADOW_MARGIN } from './environment.js';

/**
 * The sun's (or moon's) shadow fit as the app uses it, shared with the headless checks so they test
 * the same settings. Casters are the pad and the near plants and rocks, the same zone that casts
 * shadows in environment.js.
 * @param {THREE.DirectionalLight} sun  with its fixed shadow camera already set up (src/scene.js)
 */
export function createSunShadowFit(sun) {
  return createShadowFit(sun, {
    maxSize: sun.shadow.camera.right - sun.shadow.camera.left,
    zone: {
      minX: -LAYOUT.siteX / 2 - NEAR_SHADOW_MARGIN, maxX: LAYOUT.siteX / 2 + NEAR_SHADOW_MARGIN,
      minZ: -LAYOUT.siteZ / 2 - NEAR_SHADOW_MARGIN, maxZ: LAYOUT.siteZ / 2 + NEAR_SHADOW_MARGIN,
      top: LAYOUT.mastTopY + 8,       // crown, beacon and their shadows on the mast
    },
    casterTop: 100,                   // kites circle up to 99 m
    receiverMin: -2,
    receiverMax: LAYOUT.mastTopY + 8,
    // receivers further away get a shadow too small to see; the fit always reaches the far side of
    // the zone, so zooming out or panning never drops the pad and rig
    viewDistance: 420,
  });
}
