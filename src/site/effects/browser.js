import { createRigEffects } from './index.js';

/*
 * Browser entry for the rig effects: reads the visitor's reduced motion setting and the touch screen
 * test, adds the effects to the scene and returns them. src/main.js calls this once and steps
 * `rig.effects.update(dt)` with the site life.
 */
const reduce = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const touch = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;

export function buildRigEffects(rig, particles) {
  const fx = createRigEffects(rig, { particles, reducedMotion: () => !!(reduce && reduce.matches), phone: touch });
  rig.scene.add(fx.group);
  return fx;
}
