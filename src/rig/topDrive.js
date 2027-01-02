import * as THREE from 'three';
import { MATERIALS } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { box, cyl, cylX, cylZ, beamBetween, updateBeam, Hose, BeamBatch, v3 } from '../geometry.js';
import { elevatorPoint, YAW_WELL } from '../sim/rigState.js';
import { elevatorShape, linkEnds, LINK_RADIUS } from '../sim/elevatorShape.js';
import { mergeStatic } from '../merge.js';
import { ROPE_SEAT, ropeArc } from './mast.js';
import { buildGroupMeshes, placeGroupMeshes, groupParts, RodChain } from './primMeshes.js';
import { hydraulicsShape } from '../sim/hydraulicsShape.js';
import { hoseInletFittings, topDriveInletMount, handlerEarParts } from '../structure.js';

/**
 * Hoisting assembly: integrated travelling block-hook + top drive. The group
 * moves only along Y (position.y = hoist position = quill-bottom elevation),
 * so every child stays coaxial with the wellbore (X = 0, Z = 0).
 *
 * Local Y datum: 0 = quill bottom / saver-sub top.
 *   saver sub -0.5..0 | IBOP + pipe handler 0..0.9 | gearbox 0.9..2.3 |
 *   motor 2.3..4.7 | bail 4.7..5.0 | block becket 5.0 | block 5.0..7.5
 *
 * Elevator links and the elevator are world-space objects positioned from the
 * link-tilt state (they swing outside the vertical-only group).
 */
export function buildHoistingAssembly(mast) {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'HoistingAssembly';

  /* ---------------- Rotating group: quill, IBOP, saver sub ---------------- */
  const rotating = new THREE.Group();
  rotating.name = 'RotatingQuill';
  rotating.add(cyl(0.16, 0.16, 0.9, MATERIALS.drillCollar, 20, 0, 0.45, 0));          // main shaft / IBOP body
  rotating.add(cyl(0.19, 0.19, 0.25, MATERIALS.safetyRed, 20, 0, 0.6, 0));           // IBOP actuator collar (red = easy to see turning)
  const saver = cyl(0.085, 0.085, L.saverSubLength, MATERIALS.toolJoint, 20, 0, -L.saverSubLength / 2, 0);
  rotating.add(saver);
  rotating.add(cyl(0.12, 0.12, 0.6, MATERIALS.drillCollar, 16, 0, 4.9, 0));          // wash pipe / swivel stem
  // painted index marks on the quill so rotation is obvious
  for (const a of [0, Math.PI]) {
    const m = box(0.05, 0.85, 0.04, a === 0 ? MATERIALS.safetyYellow : MATERIALS.cabinWhite, Math.cos(a) * 0.16, 0.45, Math.sin(a) * 0.16);
    m.castShadow = false;
    rotating.add(m);
  }
  group.add(rotating);

  /* ---------------- Top drive body (stationary housing) ---------------- */
  const body = new THREE.Group();
  body.name = 'TopDrive';
  body.add(box(1.6, 1.4, 1.2, MATERIALS.topDriveDark, 0, 1.6, 0));                   // gearbox
  body.add(box(1.8, 0.2, 1.4, MATERIALS.topDriveYellow, 0, 2.35, 0));                // gearbox top flange
  body.add(cyl(0.68, 0.68, 2.3, MATERIALS.topDriveYellow, 32, 0, 3.55, 0));         // AC motor
  body.add(cyl(0.72, 0.72, 0.25, MATERIALS.topDriveDark, 32, 0, 2.5, 0));
  body.add(cyl(L.swivelHousingR, L.swivelHousingR, 0.3, MATERIALS.topDriveDark, 24, 0, L.swivelHousingY, 0));   // swivel housing
  body.add(box(0.5, 0.6, 0.5, MATERIALS.topDriveDark, 0.85, 3.8, -0.3));             // cooling blower
  // bail: links the top drive to the block becket
  for (const sx of [-1, 1]) body.add(cyl(0.07, 0.07, 0.5, MATERIALS.drillCollar, 10, sx * 0.3, 4.95 + 0.0, 0));
  body.add(box(0.9, 0.12, 0.3, MATERIALS.topDriveDark, 0, 5.15, 0));
  // pipe handler: rotating-head ring with backup-wrench jaws around the saver sub and the link ears.
  // It turns with s.handlerYaw about the well centre; the body does not. The link tilt cylinders are
  // drawn from the shared hydraulics shape below (src/sim/hydraulicsShape.js).
  const handlerGroup = new THREE.Group();
  handlerGroup.name = 'PipeHandler';
  const handler = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 10, 28), MATERIALS.topDriveYellow);
  handler.rotation.x = Math.PI / 2;
  handler.position.y = 0.75;
  handlerGroup.add(handler);
  for (const sx of [-1, 1]) {
    handlerGroup.add(box(0.14, 0.75, 0.18, MATERIALS.topDriveDark, sx * 0.34, 0.15, 0));     // backup wrench legs
    handlerGroup.add(box(0.14, 0.12, 0.3, MATERIALS.topDriveDark, sx * 0.19, -0.18, 0));     // backup jaws at the saver sub
  }
  // link ears: two forged cheeks each side with a pin across them (the link's upper eye hangs on the
  // pin between them) and a web back to the handler ring, from the shared part list in src/structure.js
  for (const p of handlerEarParts()) {
    if (p.box) handlerGroup.add(box(...p.box, MATERIALS.topDriveDark, ...p.at));
    else handlerGroup.add(cylX(...p.cylX, MATERIALS.forgedSteel, 12, ...p.at));
  }
  group.add(handlerGroup);
  // mud inlet gooseneck on top (rotary hose attaches here)
  const hoseInletLocal = v3(...L.hoseInlet);
  // steel gooseneck pipe from the swivel housing into the inlet, and the bracket that carries the
  // safety cable lug (src/structure.js, the same numbers the clearance check measures)
  const mount = topDriveInletMount();
  const inletSteel = new BeamBatch(MATERIALS.standpipeSteel, 'cyl');
  for (const [a, b, r] of mount.pipe) inletSteel.add(v3(...a), v3(...b), r);
  for (const [a, b, r] of mount.bracket) inletSteel.add(v3(...a), v3(...b), r);
  body.add(inletSteel.build());
  // rotary hose end fittings at the inlet: coupling, hammer union, safety clamp and cable to a lug on
  // the swivel housing (src/structure.js, the same numbers the clearance check measures)
  const inletFit = hoseInletFittings();
  const forged = new BeamBatch(MATERIALS.forgedSteel, 'cyl');
  for (const [a, b, r] of inletFit.steel) forged.add(v3(...a), v3(...b), r);
  body.add(forged.build());
  const cable = new BeamBatch(MATERIALS.wireRope, 'cyl');
  for (const [a, b, r] of inletFit.cable) cable.add(v3(...a), v3(...b), r);
  body.add(cable.build({ castShadow: false }));
  body.add(box(0.06, 0.12, 0.06, MATERIALS.topDriveDark, ...L.hoseInletAnchor));      // cable anchor lug
  const serviceLoopLocal = v3(-0.6, 4.4, -0.9);
  body.add(box(0.3, 0.3, 0.4, MATERIALS.topDriveDark, -0.6, 4.4, -0.75));             // electrical junction box
  // torque reaction arms to the guide dolly (rear, -Z)
  for (const yy of [1.9, 4.0]) body.add(box(1.2, 0.3, 0.6, MATERIALS.topDriveDark, 0, yy, -0.9));
  // guide dolly: open frame (two posts riding the rails + two cross beams) with roller shoes on the rail fronts
  for (const sx of [-1, 1]) body.add(box(0.26, 2.8, 0.18, MATERIALS.topDriveYellow, sx * L.guideRailX, 2.95, L.guideRailZ + 0.3));
  for (const yy of [1.9, 4.0]) body.add(box(3.26, 0.26, 0.18, MATERIALS.topDriveYellow, 0, yy, L.guideRailZ + 0.3));
  for (const sx of [-1, 1]) for (const yy of [1.9, 4.0]) {
    body.add(box(0.42, 0.34, 0.3, MATERIALS.topDriveDark, sx * L.guideRailX, yy, L.guideRailZ + 0.09));
  }
  group.add(body);

  /* ---------------- Integrated travelling block-hook ---------------- */
  const block = new THREE.Group();
  block.name = 'TravellingBlock';
  const blockBottom = 5.0;
  const blockTop = L.blockTopLocal;
  const sheaveY = blockBottom + 1.35;
  const sheaveZs = mast.crownSheaveZs;
  for (const sz of [-1, 1]) block.add(box(1.6, L.blockHeight - 0.2, 0.08, MATERIALS.blockYellow, 0, (blockBottom + blockTop) / 2 + 0.1, sz * 0.86));
  block.add(box(0.4, 0.3, 1.8, MATERIALS.blockYellow, 0, blockTop - 0.15, 0));          // top tie (between the line runs)
  block.add(box(1.2, 0.4, 1.8, MATERIALS.blockYellow, 0, blockBottom + 0.2, 0));        // becket / hook body
  block.add(box(0.5, 0.25, 0.5, MATERIALS.topDriveDark, 0, blockBottom + 0.02, 0));     // becket pin housing
  block.add(cylZ(0.11, 1.9, MATERIALS.galvanised, 12, 0, sheaveY, 0));
  const blockSheaveR = 0.62;
  const blockRopeR = blockSheaveR + ROPE_SEAT;
  const sheaveGeom = new THREE.CylinderGeometry(blockSheaveR, blockSheaveR, 0.16, 28);
  const grooveGeom = new THREE.TorusGeometry(blockSheaveR, 0.05, 8, 28);
  const blockSheaves = [];
  for (const z of sheaveZs) {
    const s = new THREE.Mesh(sheaveGeom, MATERIALS.galvanised);
    s.rotation.x = Math.PI / 2;
    s.position.set(0, sheaveY, z);
    s.castShadow = true;
    block.add(s);
    blockSheaves.push(s);
    const g = new THREE.Mesh(grooveGeom, MATERIALS.topDriveDark);
    g.position.set(0, sheaveY, z);
    block.add(g);
    block.add(ropeArc(v3(0, sheaveY, z), blockRopeR, -Math.PI, 0));      // the line, under the sheave
    // spoke marks so sheave rotation is visible
    const spoke = box(blockSheaveR * 1.8, 0.08, 0.17, MATERIALS.topDriveDark, 0, 0, 0);
    spoke.castShadow = false;
    s.add(spoke);
  }
  group.add(block);

  /* ---------------- Elevator links + elevator (world space) ---------------- */
  const linkGroup = new THREE.Group();
  linkGroup.name = 'ElevatorLinks';
  const links = [0, 1].map((i) => {
    const m = beamBetween(v3(0, 0, 0), v3(0, 1, 0), LINK_RADIUS, MATERIALS.toolJoint);
    m.name = i === 0 ? 'ElevatorLinkLeft' : 'ElevatorLinkRight';
    linkGroup.add(m);
    return m;
  });
  // The elevator is drawn from the shared shape (src/sim/elevatorShape.js): one mesh per primitive,
  // built once from the primitive's fixed sizes and moved when articulation changes. The meshes sit
  // in hoist-local Y (q = 0) inside this group, which translates vertically by q under linkGroup.
  const elevator = new THREE.Group();
  elevator.name = 'Elevator';
  linkGroup.add(elevator);
  // One mesh per rigid group (src/sim/elevatorShape.js: parts sharing a group move as one) and
  // material, built once and then only moved (src/rig/primMeshes.js).
  let elevatorMeshes = [];      // { mesh, group, ranges: Map(part name -> [start, count]) }
  let elevatorBuilt = null;
  const ELEV_MAT = { body: MATERIALS.topDriveYellow, door: MATERIALS.topDriveYellow, ear: MATERIALS.topDriveYellow, latch: MATERIALS.topDriveYellow, hinge: MATERIALS.topDriveYellow, eye: MATERIALS.forgedSteel, grip: MATERIALS.drillCollar };
  const SHADOW_OFF = new Set([MATERIALS.drillCollar]);
  /** Build the elevator meshes once, from the first shape. */
  function buildElevator(shape) {
    elevatorBuilt = buildGroupMeshes(shape, elevator, {
      prefix: 'Elevator',
      matFor: (part, pr) => (pr.finish === 'steel' ? MATERIALS.forgedSteel : (ELEV_MAT[part.kind] || MATERIALS.topDriveDark)),
      castShadow: (mat) => !SHADOW_OFF.has(mat),
    });
    elevatorMeshes = elevatorBuilt.meshes;
    for (const e of elevatorMeshes) e.mesh.userData.elevatorGroup = e.group;
  }
  function placeGroups(shape) { placeGroupMeshes(shape, elevatorBuilt); }

  /* ---------------- Elevator door and link tilt hydraulics (hoist-local Y) ---------------- */
  // From the shared shape (src/sim/hydraulicsShape.js): one mesh per rigid group and material, built
  // once and moved when articulation changes; hoses rewrite vertices only on articulation changes,
  // and the group translates vertically by q under linkGroup.
  const hydraulics = new THREE.Group();
  hydraulics.name = 'Hydraulics';
  linkGroup.add(hydraulics);
  // mid grey barrels: lighter than the navy top drive and the shade under the elevator, darker than
  // the bright machined rods, so barrel, rod and the rod length that changes all read in pictures
  const HYD_MAT = { barrel: MATERIALS.subSteelLight, rod: MATERIALS.drillCollar, mount: MATERIALS.topDriveYellow, bracket: MATERIALS.topDriveYellow };
  let hydBuilt = null, hydHose = null;
  const hydHoseRods = (shape) => shape.parts.filter((p) => p.kind === 'hose').flatMap((p) => p.prims);
  function placeHydraulics(shape) {
    if (!hydBuilt) {
      hydBuilt = buildGroupMeshes(shape, hydraulics, {
        prefix: 'Hydraulics',
        // one material per rigid group: pins, ports and fittings take their part's material, so each
        // group is one draw call (the draw call limits in scripts/stage7-browser-check.mjs)
        matFor: (part) => HYD_MAT[part.kind] || MATERIALS.topDriveDark,
        // the small cylinders, brackets and hoses are left out of the shadow pass (their shadows are a
        // few centimetres across); the barrels still cast
        skip: (part) => part.kind === 'hose',
        castShadow: (mat) => mat === HYD_MAT.barrel,
      });
      const rods = hydHoseRods(shape);
      hydHose = new RodChain(rods.length, rods[0].r, MATERIALS.hoseBlack, 'Hydraulics_hoses');
      hydHose.mesh.castShadow = false;
      hydraulics.add(hydHose.mesh);
    }
    placeGroupMeshes(shape, hydBuilt);
    hydHose.update(hydHoseRods(shape));
  }

  /* ---------------- Drilling line: 10 reeved runs between block and crown ---------------- */
  const lines = new THREE.Group();
  lines.name = 'DrillingLine';
  const runs = [];
  for (const z of sheaveZs) for (const sx of [-1, 1]) {
    const m = beamBetween(v3(sx * blockRopeR, 20, z), v3(sx * blockRopeR, 30, z), 0.02, MATERIALS.wireRope);
    m.castShadow = false;
    lines.add(m);
    runs.push({ mesh: m, side: sx, z });
  }
  const crownRopeY = mast.crownSheaveY;

  /* ---------------- Electrical service loop ---------------- */
  // half the rotary hose's radius, with a matt cable jacket, so the two read apart
  const serviceLoop = new Hose(0.05, MATERIALS.cableJacket, { segments: 32, hoseLength: 22, minSag: 1.2 });
  serviceLoop.mesh.name = 'ServiceLoop';

  /* ---------------- Update from simulation state ---------------- */
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _w = new THREE.Vector3();
  const _E = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _upArr = [0, 1, 0];
  const _m = new THREE.Matrix4();
  let lastQ = NaN;
  const linkBaseY = [0, 0];
  // inputs of the shared elevator shape, filled from the rig state on every update (q stays 0 so
  // shapes are built in hoist-local Y and vertical travel only shifts group/link Y positions)
  const st = { q: 0, linkTilt: 0, elevator: 0, elevatorUp: [0, 1, 0], handlerYaw: YAW_WELL };
  // the articulation values the elevator, links and hydraulics were last drawn for (linkTilt,
  // elevator, handlerYaw, elevatorUp x, y, z); NaN never equals anything, so the first update draws
  const poseKey = [NaN, NaN, NaN, NaN, NaN, NaN];

  const api = {
    group,
    rotating,
    body,
    block,
    lines,
    linkGroup,
    elevator,
    serviceLoop,
    blockSheaves,
    localBlockTop: blockTop,
    localBlockBottom: blockBottom,
    localTopDriveTop: 5.0,
    localQuillBottom: 0,
    hoseInletLocal,

    /**
     * Apply hoist position, quill angle, link tilt and elevator state. `pose` gives the elevator bore
     * (elevatorUp) and the pipe handler turn (handlerYaw), normally the rig state itself. Without
     * it the elevator hangs in line with the links and the handler keeps its last turn.
     */
    update(q, quillAngle, tilt, elevatorClosed, pose = null, dt = 0) {
      const qChanged = q !== lastQ;
      if (qChanged) {
        const dq = Number.isNaN(lastQ) ? 0 : q - lastQ;
        lastQ = q;
        group.position.set(0, q, 0);
        group.updateMatrixWorld(true);
        // the crown sheaves are larger than the block's, so each run leans out a little and touches both
        // grooves where they run the same way it does
        const lean = Math.asin((blockRopeR - mast.crownRopeR) / (crownRopeY - (q + sheaveY)));
        const c = Math.cos(lean), s = Math.sin(lean);
        for (const r of runs) {
          _a.set(r.side * c * blockRopeR, q + sheaveY + s * blockRopeR, r.z);
          _b.set(r.side * c * mast.crownRopeR, crownRopeY + s * mast.crownRopeR, r.z);
          updateBeam(r.mesh, _a, _b, 0.02);
        }
        for (const s of blockSheaves) s.rotation.y += dq / blockSheaveR;
        elevator.position.y = q;
        hydraulics.position.y = q;
      }
      if (qChanged || dt > 0 || serviceLoop.swaying) {
        _w.copy(serviceLoopLocal);
        body.localToWorld(_w);
        serviceLoop.update(mast.serviceLoopAnchor, _w, dt);
      }
      rotating.rotation.y = -quillAngle;      // positive is to the right, clockwise from above

      // elevator pose: the shared shape's inputs, from the rig state when given (evaluated at q = 0)
      st.q = 0;
      st.linkTilt = tilt;
      st.elevator = elevatorClosed;
      if (pose && pose.elevatorUp) st.elevatorUp = pose.elevatorUp;
      else {
        elevatorPoint(0, tilt, _E);
        _up.set(0, L.linkPivotLocal - _E.y, -_E.z).normalize().toArray(_upArr);
        st.elevatorUp = _upArr;
      }
      if (pose && Number.isFinite(pose.handlerYaw)) st.handlerYaw = pose.handlerYaw;
      handlerGroup.rotation.y = st.handlerYaw;
      // the elevator, links and hydraulics shapes depend only on linkTilt, elevator, elevatorUp and
      // handlerYaw (vertical travel q is applied via position.y): rebuild only when articulation changes
      const k = poseKey, u = st.elevatorUp;
      const poseChanged = !(k[0] === st.linkTilt && k[1] === st.elevator && k[2] === st.handlerYaw && k[3] === u[0] && k[4] === u[1] && k[5] === u[2] && elevatorMeshes.length);
      if (poseChanged) {
        k[0] = st.linkTilt; k[1] = st.elevator; k[2] = st.handlerYaw; k[3] = u[0]; k[4] = u[1]; k[5] = u[2];
        const shape = elevatorShape(st);
        if (!elevatorMeshes.length) buildElevator(shape);
        placeGroups(shape);
        // links from the handler's link ears to the elevator's link ears (at q = 0, then shifted by q)
        for (const { sx, top, bottom } of linkEnds(st, shape.frame)) {
          const i = sx < 0 ? 0 : 1;
          updateBeam(links[i], top, bottom, LINK_RADIUS);
          linkBaseY[i] = links[i].position.y;
        }
        placeHydraulics(hydraulicsShape(st));
      }
      if (qChanged || poseChanged) {
        links[0].position.y = linkBaseY[0] + q;
        links[1].position.y = linkBaseY[1] + q;
      }
    },

    /**
     * Drawn elevator pieces by shape part name (for the drawn-against-shape check): each is
     * { mesh, start, count }, the part's vertex range in a merged mesh.
     */
    elevatorParts() {
      return groupParts(elevatorMeshes);
    },

    /** Drawn hydraulics pieces by shape part name, each { mesh, start, count } (hoses: their run of the chain). */
    hydraulicsParts() {
      const out = groupParts(hydBuilt.meshes);
      let at = 0;
      for (const p of hydraulicsShape(st).parts.filter((q) => q.kind === 'hose')) { const n = p.prims.length * hydHose.per; out.set(p.name, [{ mesh: hydHose.mesh, start: at, count: n }]); at += n; }
      return out;
    },
    hydraulics,

    /** World-space hose inlet on the top drive. */
    getHoseInletWorld(out) {
      out.copy(hoseInletLocal);
      return body.localToWorld(out);
    },
  };

  api.update(20, 0, 0, 0, null);
  // Rigid parts merge inside each moving group (quill, top drive, pipe handler, block). The
  // sheaves, links, elevator parts, line runs and service loop move on their own.
  // The body and block are measured by the start-up checks, so they keep their own parts.
  mergeStatic(group, { owners: [rotating, body, handlerGroup, block], keep: blockSheaves });
  mergeStatic(linkGroup, { keep: [...links, elevator, ...elevatorMeshes.map((e) => e.mesh), hydraulics, ...hydBuilt.meshes.map((e) => e.mesh), hydHose.mesh] });
  return api;
}
