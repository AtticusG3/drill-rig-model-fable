import { KIND, NO_FINISH, finish, setFinish } from './shader.js';

/*
 * Which finish each material gets (stage 5, spec 0002).
 *
 * Shared materials in src/materials.js are listed by name. Every other material is given one as
 * it is registered (see setMaterialHook in src/materials.js), from what it looks like: shiny metal
 * is bare steel, matt and dark is rubber or mineral, the rest is paint. Glowing, see-through and
 * custom-shader materials are left alone. Shapes are never touched: other branches reshape the
 * equipment, and the finish follows the material.
 *
 * finish(wear, rust, dirt, kind): see src/finish/shader.js.
 */
const P = KIND.paint;
export const FINISH_BY_NAME = {
  mastSteel: finish(0.35, 0.3, 0.55, P),
  mastSteelDark: finish(0.4, 0.35, 0.6, P),
  subSteel: finish(0.55, 0.6, 0.95, P),
  subSteelLight: finish(0.5, 0.5, 0.9, P),
  galvanised: finish(0.0, 0.25, 0.7, KIND.bare),
  fingerSteel: finish(0.0, 0.3, 0.6, KIND.bare),
  boardPlateSteel: finish(0.45, 0.4, 0.6, P),
  conduitGrey: finish(0.2, 0.2, 0.6, P),
  deckPlate: finish(0.0, 0.3, 0.6, KIND.plate),
  grating: finish(0.0, 0.35, 0.85, KIND.bare),
  safetyYellow: finish(0.6, 0.35, 0.8, P),
  safetyYellowDark: finish(0.55, 0.35, 0.85, P),
  safetyRed: finish(0.45, 0.35, 0.8, P),
  topDriveYellow: finish(0.45, 0.2, 0.6, P),
  topDriveDark: finish(0.4, 0.25, 0.7, P),
  blockYellow: finish(0.5, 0.25, 0.6, P),
  drawworksBlue: finish(0.45, 0.35, 0.8, P),
  drawworksGrey: finish(0.4, 0.35, 0.8, P),
  pumpRed: finish(0.5, 0.45, 0.95, P),
  tankGreen: finish(0.5, 0.55, 0.9, P),
  tankGreenDark: finish(0.55, 0.6, 0.95, P),
  containerWhite: finish(0.35, 0.45, 0.85, P),
  containerBlue: finish(0.4, 0.45, 0.85, P),
  containerRust: finish(0.7, 0.9, 0.9, P),
  cabinWhite: finish(0.3, 0.35, 0.75, P),
  bopDark: finish(0.35, 0.4, 0.8, P),
  bopRed: finish(0.45, 0.45, 0.85, P),
  drillPipe: finish(0.0, 0.15, 0.4, KIND.bare),
  toolJoint: finish(0.0, 0.1, 0.3, KIND.joint),
  drillCollar: finish(0.0, 0.2, 0.45, KIND.bare),
  pipeDarkGreen: finish(0.4, 0.45, 0.8, P),
  hoseBlack: finish(0.0, 0.0, 0.7, KIND.rubber),
  rotaryHose: finish(0.0, 0.0, 0.6, KIND.rubber),
  standpipeSteel: finish(0.0, 0.35, 0.7, KIND.bare),
  forgedSteel: finish(0.0, 0.2, 0.6, KIND.bare),
  cableJacket: finish(0.0, 0.0, 0.6, KIND.rubber),
  wireRope: finish(0.0, 0.0, 0.0, KIND.rope),
  mudBrown: finish(0.0, 0.0, 0.0, KIND.mudFluid),
  motorGrey: finish(0.4, 0.35, 0.85, P),
  motorBlue: finish(0.4, 0.35, 0.85, P),
  rubber: finish(0.0, 0.0, 0.7, KIND.rubber),
  concrete: finish(0.0, 0.0, 0.8, KIND.mineral),
  rigMat: finish(0.0, 0.0, 0.5, KIND.mats),
  gravel: finish(0.0, 0.0, 0.0, KIND.pad),
  fence: finish(0.0, 0.4, 0.6, KIND.bare),
};

const GENERIC = {
  paint: finish(0.35, 0.3, 0.75, P),
  bare: finish(0.0, 0.3, 0.65, KIND.bare),
  rubber: finish(0.0, 0.0, 0.6, KIND.rubber),
  mineral: finish(0.0, 0.0, 0.5, KIND.mineral),
  printed: finish(0.0, 0.0, 0.65, KIND.mineral),
  plate: finish(0.0, 0.3, 0.6, KIND.plate),
};

/** The finish for a material that has no name in the table, or null to leave it alone. */
export function genericFinish(m) {
  if (!m || !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) return null;
  if (m.transparent || m.vertexColors || m.wireframe) return null;
  if (m.onBeforeCompile !== Object.getPrototypeOf(m).onBeforeCompile && !m.userData.finish) return null;
  if (m.emissive && m.emissive.getHex() !== 0) return null;
  if (m.map) {
    if (m.map.userData && m.map.userData.finishKind === 'plate') return GENERIC.plate;
    return GENERIC.printed;
  }
  if (m.metalness >= 0.6) return GENERIC.bare;
  if (m.roughness >= 0.9) return m.color.getHSL({}).l < 0.12 ? GENERIC.rubber : GENERIC.mineral;
  return GENERIC.paint;
}

/**
 * Groups whose parts take a finish from their look when their material has none in the table.
 * Wildlife, the calendar props and the terrain and plants are left as they are.
 */
export const FINISHED_ROOTS = new Set(['Mast', 'Substructure', 'FloorEquipment', 'HoistingAssembly', 'ElevatorLinks', 'Drawworks',
  'BOPStack', 'PipeHandling', 'MudSystem', 'Auxiliary', 'ThirdPartyServices', 'DrillString', 'SiteTraffic', 'RigLights', 'CrewAndClutter']);

/** Give the shared materials in src/materials.js their finishes from the table. */
export function finishSharedMaterials(materials) {
  for (const [k, m] of Object.entries(materials)) if (FINISH_BY_NAME[k]) setFinish(m, FINISH_BY_NAME[k]);
}

/** The finish a part brings to a merged painted mesh built under `root` (src/merge.js). */
export function finishForMerge(m, root) {
  if (m.userData && m.userData.finish) return m.userData.finish;
  return (root && FINISHED_ROOTS.has(root.name) && genericFinish(m)) || NO_FINISH;
}

/**
 * Finish the materials of the meshes left unmerged under `roots` that have no finish yet, by look.
 * Call once after the site is built, before the first frame.
 */
export function finishUnmerged(roots) {
  const seen = new Set();
  for (const root of roots) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || seen.has(m) || (m.userData && m.userData.finish) || m.name === 'MergedPaint') continue;
        seen.add(m);
        const f = genericFinish(m);
        if (f) setFinish(m, f);
      }
    });
  }
}
