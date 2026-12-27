import * as THREE from 'three';
import { MATERIALS } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { box, cyl, cylX, cylZ, beamBetween, updateBeam, Hose, BeamBatch, v3 } from '../geometry.js';
import { elevatorPoint, YAW_WELL } from '../sim/rigState.js';
import { elevatorShape, linkEnds, LINK_RADIUS } from '../sim/elevatorShape.js';
import { mergeStatic } from '../merge.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hoseInletFittings, topDriveInletMount } from '../structure.js';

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
  // pipe handler: rotating-head ring with backup-wrench jaws around the saver sub, the link ears and
  // the link-tilt cylinders. It turns with s.handlerYaw about the well centre; the body does not.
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
  for (const sx of [-1, 1]) {
    // link ear: two forged cheeks with a pin across them; the link's upper eye hangs on the pin between them
    for (const k of [-1, 1]) handlerGroup.add(box(L.handlerEarCheek[0], L.handlerEarCheek[1], L.handlerEarCheek[2], MATERIALS.topDriveDark, sx * L.linkPivotX + k * L.handlerEarCheekX, L.linkPivotLocal + L.handlerEarCheekUp, 0));
    handlerGroup.add(cylX(L.handlerEarPinR, 2 * L.handlerEarCheekX + L.handlerEarCheek[0] + 0.03, MATERIALS.forgedSteel, 12, sx * L.linkPivotX, L.linkPivotLocal, 0));
    handlerGroup.add(box(0.34, 0.12, L.handlerEarCheek[2], MATERIALS.topDriveDark, sx * (L.linkPivotX - 0.2), L.linkPivotLocal + L.handlerEarCheekUp + L.handlerEarCheek[1] / 2 - 0.06, 0));   // web back to the handler ring
    handlerGroup.add(cylZ(0.05, 0.9, MATERIALS.drillCollar, 10, sx * 0.62, 1.55, 0.6));                      // link-tilt cylinder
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
  // built once from the primitive's fixed sizes and moved every frame by the primitive's frame. The
  // meshes sit in world space in this group, which stays at the origin.
  const elevator = new THREE.Group();
  elevator.name = 'Elevator';
  linkGroup.add(elevator);
  // One mesh per rigid group (src/sim/elevatorShape.js: parts sharing a group move as one) and
  // material. Each primitive's geometry is built in its own frame, then put into the group's frame
  // (the group's first primitive) once, so later frames only move the merged mesh.
  const elevatorMeshes = [];      // { mesh, group, ranges: Map(part name -> [start, count]) }
  const ELEV_MAT = { body: MATERIALS.topDriveYellow, door: MATERIALS.topDriveYellow, ear: MATERIALS.topDriveYellow, latch: MATERIALS.topDriveYellow, hinge: MATERIALS.topDriveYellow, eye: MATERIALS.forgedSteel, grip: MATERIALS.drillCollar };
  const SHADOW_OFF = new Set([MATERIALS.drillCollar]);
  const _u = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _m2 = new THREE.Matrix4();
  /** Geometry of one primitive in its own frame, and whether its basis is mirrored. */
  function primMesh(pr) {
    let geom;
    let flip = false;
    if (pr.type === 'box') {
      geom = new THREE.BoxGeometry(2 * pr.half[0], 2 * pr.half[1], 2 * pr.half[2]);
    } else if (pr.type === 'arc') {
      const segs = Math.max(8, Math.ceil((pr.a1 - pr.a0) / (Math.PI / 24)));
      geom = new THREE.TorusGeometry(pr.radius, pr.tube, 12, segs, pr.a1 - pr.a0);
    } else {
      // lathe about local y: local x is v, local z is u. A ring whose u, v, n turn the other way
      // (the right door) is swept over the mirrored angles with v reversed, so the basis stays right handed.
      flip = _c.crossVectors(pr.v, pr.n).dot(pr.u) < 0;
      const pts = pr.profile.map(([r, h]) => new THREE.Vector2(r, h));
      pts.push(pts[0].clone());
      const len = pr.a1 - pr.a0;
      const segs = Math.max(8, Math.ceil(len / (Math.PI / 24)));
      geom = new THREE.LatheGeometry(pts, segs, flip ? -pr.a1 : pr.a0, len);
      // flat shading normals per face so the chamfers and flats read as forged facets
      geom = geom.toNonIndexed();
      geom.computeVertexNormals();
    }
    return { geom, flip };
  }
  /** World matrix of a primitive's frame (into `out`). */
  function primMatrix(pr, flip, out) {
    if (pr.type === 'box') {
      _u.copy(pr.axes[0]); _v.copy(pr.axes[1]); _n.copy(pr.axes[2]);
      if (_c.crossVectors(_u, _v).dot(_n) < 0) _u.negate();   // the box is symmetric: keep the basis right handed
      out.makeBasis(_u, _v, _n);
    } else if (pr.type === 'arc') {
      _u.copy(pr.u).multiplyScalar(Math.cos(pr.a0)).addScaledVector(pr.v, Math.sin(pr.a0));
      _v.copy(pr.v).multiplyScalar(Math.cos(pr.a0)).addScaledVector(pr.u, -Math.sin(pr.a0));
      _n.crossVectors(_u, _v);
      out.makeBasis(_u, _v, _n);
    } else {
      _v.copy(pr.v);
      if (flip) _v.negate();
      out.makeBasis(_v, pr.n, pr.u);
    }
    out.setPosition(pr.centre);
    return out;
  }
  const groupFrames = new Map();   // group -> { pr, flip } of its first primitive
  function primFlip(pr) { return pr.type === 'ring' && _c.crossVectors(pr.v, pr.n).dot(pr.u) < 0; }
  /** Build the elevator meshes once, from the first shape. */
  function buildElevator(shape) {
    const bins = new Map();   // `${group}|${material uuid}` -> { group, mat, items: [{ part, geom }] }
    for (const part of shape.parts) {
      const g = part.group || part.name;
      if (!groupFrames.has(g)) groupFrames.set(g, { pr: part.prims[0], flip: primFlip(part.prims[0]) });
      const gf = groupFrames.get(g);
      const inv = primMatrix(gf.pr, gf.flip, new THREE.Matrix4()).invert();
      for (const pr of part.prims) {
        const { geom, flip } = primMesh(pr);
        geom.applyMatrix4(_m2.multiplyMatrices(inv, primMatrix(pr, flip, new THREE.Matrix4())));
        const mat = pr.finish === 'steel' ? MATERIALS.forgedSteel : (ELEV_MAT[part.kind] || MATERIALS.topDriveDark);
        const key = `${g}|${mat.uuid}`;
        if (!bins.has(key)) bins.set(key, { group: g, mat, items: [] });
        bins.get(key).items.push({ part: part.name, geom: geom.index ? geom.toNonIndexed() : geom });
      }
    }
    for (const { group: g, mat, items } of bins.values()) {
      const geom = mergeGeometries(items.map((it) => { const q = it.geom; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; }));
      const ranges = new Map();
      let at = 0;
      for (const it of items) {
        const n = it.geom.attributes.position.count;
        const r = ranges.get(it.part);
        if (r) r.push([at, n]); else ranges.set(it.part, [[at, n]]);
        at += n;
        it.geom.dispose();
      }
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = `Elevator_${g}_${elevatorMeshes.filter((e) => e.group === g).length}`;
      mesh.userData.elevatorGroup = g;
      mesh.castShadow = !SHADOW_OFF.has(mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = true;
      elevator.add(mesh);
      elevatorMeshes.push({ mesh, group: g, ranges });
    }
  }
  function placeGroups(shape) {
    const firsts = new Map();
    for (const part of shape.parts) { const g = part.group || part.name; if (!firsts.has(g)) firsts.set(g, part.prims[0]); }
    for (const e of elevatorMeshes) {
      primMatrix(firsts.get(e.group), groupFrames.get(e.group).flip, _m);
      _m.decompose(e.mesh.position, e.mesh.quaternion, e.mesh.scale);
    }
  }

  /* ---------------- Drilling line: 10 reeved runs between block and crown ---------------- */
  const lines = new THREE.Group();
  lines.name = 'DrillingLine';
  const runs = [];
  for (const z of sheaveZs) for (const sx of [-1, 1]) {
    const m = beamBetween(v3(sx * 0.62, 20, z), v3(sx * 0.62, 30, z), 0.02, MATERIALS.wireRope);
    m.castShadow = false;
    lines.add(m);
    runs.push({ mesh: m, x: sx * 0.62, z });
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
  const _m = new THREE.Matrix4();
  let lastQ = NaN;
  // inputs of the shared elevator shape, filled from the rig state on every update
  const st = { q: 20, linkTilt: 0, elevator: 0, elevatorUp: [0, 1, 0], handlerYaw: YAW_WELL };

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
    update(q, quillAngle, tilt, elevatorClosed, pose = null) {
      if (q !== lastQ) {
        const dq = Number.isNaN(lastQ) ? 0 : q - lastQ;
        lastQ = q;
        group.position.set(0, q, 0);
        group.updateMatrixWorld(true);
        for (const r of runs) {
          _a.set(r.x, q + sheaveY, r.z);
          _b.set(r.x, crownRopeY, r.z);
          updateBeam(r.mesh, _a, _b, 0.02);
        }
        for (const s of blockSheaves) s.rotation.y += dq / blockSheaveR;
        _w.copy(serviceLoopLocal);
        body.localToWorld(_w);
        serviceLoop.update(mast.serviceLoopAnchor, _w);
      }
      rotating.rotation.y = quillAngle;

      // elevator pose: the shared shape's inputs, from the rig state when given
      st.q = q;
      st.linkTilt = tilt;
      st.elevator = elevatorClosed;
      if (pose && pose.elevatorUp) st.elevatorUp = pose.elevatorUp;
      else {
        elevatorPoint(q, tilt, _E);
        st.elevatorUp = _up.set(0, q + L.linkPivotLocal - _E.y, -_E.z).normalize().toArray();
      }
      if (pose && Number.isFinite(pose.handlerYaw)) st.handlerYaw = pose.handlerYaw;
      handlerGroup.rotation.y = st.handlerYaw;
      const shape = elevatorShape(st);
      if (!elevatorMeshes.length) buildElevator(shape);
      placeGroups(shape);
      // links from the handler's link ears to the elevator's link ears
      for (const { sx, top, bottom } of linkEnds(st, shape.frame)) updateBeam(links[sx < 0 ? 0 : 1], top, bottom, LINK_RADIUS);
    },

    /**
     * Drawn elevator pieces by shape part name (for the drawn-against-shape check): each is
     * { mesh, start, count }, the part's vertex range in a merged mesh.
     */
    elevatorParts() {
      const out = new Map();
      for (const e of elevatorMeshes) {
        for (const [part, rs] of e.ranges) {
          if (!out.has(part)) out.set(part, []);
          for (const [start, count] of rs) out.get(part).push({ mesh: e.mesh, start, count });
        }
      }
      return out;
    },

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
  mergeStatic(linkGroup, { keep: [...links, elevator, ...elevatorMeshes.map((e) => e.mesh)] });
  return api;
}
