import * as THREE from 'three';
import { MATERIALS } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { box, makeTubular, poseTubular, v3 } from '../geometry.js';
import { SLOT_COUNT, STAND, slotPos } from '../sim/rigState.js';
import { mergeStatic } from '../merge.js';
import { slipsShape } from '../sim/slipsShape.js';
import { roughneckShape } from '../sim/roughneckShape.js';
import { buildGroupMeshes, placeGroupMeshes, groupParts, RodChain } from './primMeshes.js';

const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Drill-floor handling equipment driven by the simulation:
 *  - power slips, their bowl, lift cylinders and hose in the rotary table
 *  - iron roughneck on a floor track (+X side of the rotary)
 *  - setback stands (one mesh per fingerboard slot; a stand being handled
 *    reuses its slot's mesh so it never teleports)
 */
export function buildFloorEquipment() {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'FloorEquipment';

  /* ---------------- Power slips, bowl, lift cylinders and hose ---------------- */
  // Drawn from the shared shape (src/sim/slipsShape.js): one mesh per rigid group and material,
  // built once and then only moved. The hose is the only part whose vertices change.
  const slips = new THREE.Group();
  slips.name = 'PowerSlips';
  // painted yellow segments with bright steel handles and dies, in a pale galvanised bowl (the barrel
  // mounts share its material and mesh), so set slips read as three separate wedges with the bowl
  // wall showing between them (B1-07); mid grey barrels, so the bright rods read as they move
  const SLIPS_MAT = { segment: MATERIALS.topDriveYellow, arm: MATERIALS.topDriveDark, die: MATERIALS.drillCollar, rod: MATERIALS.drillCollar, handle: MATERIALS.drillCollar, barrel: MATERIALS.subSteelLight, bowl: MATERIALS.galvanised, mount: MATERIALS.galvanised };
  const slipsShape0 = slipsShape({ slips: 1 });
  const slipsBuilt = buildGroupMeshes(slipsShape0, slips, { prefix: 'Slips', matFor: (part, pr) => (pr.joint === 'fitting' && part.kind === 'arm' ? MATERIALS.drillCollar : SLIPS_MAT[part.kind] || MATERIALS.topDriveDark), skip: (part) => part.kind === 'hose' });
  const hose0 = slipsShape0.parts.find((p) => p.kind === 'hose');
  const slipsHose = new RodChain(hose0.prims.length, hose0.prims[0].r, MATERIALS.hoseBlack, 'SlipsHose');
  slipsHose.mesh.castShadow = false;
  slipsHose.update(hose0.prims);
  slips.add(slipsHose.mesh);
  group.add(slips);

  /* ---------------- Iron roughneck ---------------- */
  const roughneck = new THREE.Group();
  roughneck.name = 'IronRoughneck';
  // floor track along X at z = 0
  for (const z of [-0.35, 0.35]) group.add(box(L.roughneckParkX + 0.9 - (L.roughneckWorkX - 0.6), 0.08, 0.12, MATERIALS.subSteel, (L.roughneckParkX + 0.9 + L.roughneckWorkX - 0.6) / 2, L.floorY + 0.04, z));
  // the machine from the shared shape (src/sim/roughneckShape.js): one mesh per moving group and
  // material, built once and only moved; the hoses rewrite their vertices each frame
  // grey (jaws, spinner, barrels, bearing, valve) is lighter than the old near-black so their shapes and
  // the bright dies read against each other in the shade under the head
  const RN_MAT = { yellow: MATERIALS.topDriveYellow, grey: MATERIALS.subSteelLight, steel: MATERIALS.drillCollar, roller: MATERIALS.rotaryHose, mark: MATERIALS.safetyRed };
  const rn0 = roughneckShape({ roughneck: 0, roughneckSwing: 0, roughneckGrip: 0, roughneckSpin: 0 });
  const rnBuilt = buildGroupMeshes(rn0, roughneck, { prefix: 'Roughneck', matFor: (part, pr) => RN_MAT[pr.mat || part.mat], skip: (part) => part.kind === 'hose', castShadow: (mat) => mat !== RN_MAT.mark });
  // all three hoses in one chain (one draw call), each hose a run of its rods
  const rnHoseParts = (shape) => shape.parts.filter((q) => q.kind === 'hose');
  const rnHoseRods = (shape) => rnHoseParts(shape).flatMap((q) => q.prims);
  const rnHose = new RodChain(rnHoseRods(rn0).length, rnHoseParts(rn0)[0].prims[0].r, MATERIALS.hoseBlack, 'Roughneck_hoses');
  rnHose.mesh.castShadow = false;
  rnHose.update(rnHoseRods(rn0));
  roughneck.add(rnHose.mesh);
  group.add(roughneck);

  /* ---------------- Setback stands (one per fingerboard slot) ---------------- */
  const setback = new THREE.Group();
  setback.name = 'Setback';
  const stands = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const t = makeTubular(STAND, { jointSpacing: L.pipeJointLength, od: L.pipeOD, tjOD: L.toolJointOD });
    const p = slotPos(i);
    poseTubular(t, v3(p.x, L.setbackY + STAND, p.z), DOWN, i * 0.7);
    setback.add(t);
    stands.push(t);
  }
  // setback drip pan / timbers where stands stand on the floor
  const xs = L.setbackXs.map(Math.abs);
  const zs = L.setbackZs;
  const padX0 = Math.min(...xs) - 0.2;
  const padX1 = Math.max(...xs) + 0.2;
  const padZ0 = Math.min(...zs) - 0.25;
  const padZ1 = Math.max(...zs) + 0.25;
  for (const sx of [-1, 1]) group.add(box(padX1 - padX0, 0.05, padZ1 - padZ0, MATERIALS.rigMat, sx * (padX0 + padX1) / 2, L.floorY + 0.025, (padZ0 + padZ1) / 2));
  group.add(setback);

  // The slips and the roughneck move on their own; the track and the drip pans merge.
  mergeStatic(group, { owners: [], keep: [slips, roughneck] });

  const _top = new THREE.Vector3();
  // The shapes are rebuilt only when a value they read changes (slips: s.slips; roughneck: roughneck,
  // roughneckSwing, roughneckGrip, roughneckSpin), so a still frame makes no garbage. The key is the
  // exact values, so a reset, mode switch or loaded state that changes any of them redraws at once.
  let slipsKey = null;
  const rnKey = [null, null, null, null];
  return {
    group,
    slips,
    roughneck,
    setback,
    stands,
    /** Drawn slips pieces by shape part name, each { mesh, start, count } (hose: the whole mesh). */
    slipsParts() {
      const out = groupParts(slipsBuilt.meshes);
      out.set('hose', [{ mesh: slipsHose.mesh, start: 0, count: slipsHose.mesh.geometry.attributes.position.count }]);
      return out;
    },
    /** Drawn roughneck pieces by shape part name, each { mesh, start, count } (hoses: the whole mesh). */
    roughneckParts() {
      const out = groupParts(rnBuilt.meshes);
      let at = 0;
      for (const q of rnHoseParts(rn0)) { const n = q.prims.length * rnHose.per; out.set(q.name, [{ mesh: rnHose.mesh, start: at, count: n }]); at += n; }
      return out;
    },
    update(s) {
      // slips: the shared shape, set = wedged round the pipe in the bowl, pulled = slid up the taper
      const sk = s.slips;
      if (sk !== slipsKey) {
        slipsKey = sk;
        const shape = slipsShape(s);
        placeGroupMeshes(shape, slipsBuilt);
        slipsHose.update(shape.parts.find((p) => p.kind === 'hose').prims);
      }
      const r = rnKey;
      if (s.roughneck !== r[0] || s.roughneckSwing !== r[1] || s.roughneckGrip !== r[2] || s.roughneckSpin !== r[3]) {
        r[0] = s.roughneck; r[1] = s.roughneckSwing; r[2] = s.roughneckGrip; r[3] = s.roughneckSpin;
        const rn = roughneckShape(s);
        placeGroupMeshes(rn, rnBuilt);
        rnHose.update(rnHoseRods(rn));
      }
      // setback stands
      for (let i = 0; i < SLOT_COUNT; i++) {
        const m = stands[i];
        if (s.stand && s.stand.slot === i) {
          m.visible = true;
          poseTubular(m, s.stand.top, s.stand.axis, s.stand.spin);
        } else if (s.setback[i]) {
          m.visible = true;
          const p = slotPos(i);
          poseTubular(m, _top.set(p.x, L.setbackY + STAND, p.z), DOWN, i * 0.7);
        } else {
          m.visible = false;
        }
      }
    },
  };
}
