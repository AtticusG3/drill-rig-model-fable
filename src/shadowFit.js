import * as THREE from 'three';

/*
 * Sun shadow fit.
 *
 * One directional light casts every sun (or moon) shadow. Its orthographic shadow camera is refitted
 * before each render of the main scene so that it covers what the view camera can see, plus the
 * casters outside the view whose shadows fall into it (the mast and crown at a low sun), and nothing
 * else. The light itself is not moved: the fit only sets the shadow camera's window and depth range,
 * which are measured in the light's own frame.
 *
 * 1. Receivers: the view frustum, cut at `viewDistance` or at the far side of the shadow zone,
 *    whichever is further, clipped to the height band where shadows can land (`receiverMin` to
 *    `receiverMax`). Its corners are projected into the light's frame. Because the cut always
 *    reaches past the zone, the pad and rig keep their shadows however far the camera zooms out or
 *    pans, with no limit to keep in step with the camera controls.
 * 2. Casters: only parts inside the shadow zone (the pad plus a margin) cast shadows worth drawing,
 *    so the window is limited to the zone's footprint as seen from the light. A long shadow needs no
 *    extra width here: seen from the light, the mast's shadow covers the same small area as the mast.
 * 3. Each side of the window is chosen from a fixed ladder of sizes no larger than `maxSize` (the
 *    old fixed window), so a shadow texel is never larger than before. The size only grows when the
 *    view needs more and only shrinks when the view needs clearly less, so it does not keep changing
 *    while the camera moves. When the view needs more than `maxSize`, the window stays centred on the
 *    rig as far as the view allows.
 * 4. The window is moved in whole shadow texels in the light's frame, so the texel grid stays fixed
 *    on the ground while the camera moves and shadow edges do not crawl.
 * 5. Near and far are set from the highest caster and the lowest receiver under the window, in
 *    10 m steps with the same kind of hysteresis.
 * 6. Depth bias and normal bias keep the same size in metres as the old fixed window at the same
 *    texel size, scaled down with the texel when the window is smaller.
 *
 * Everything is preallocated: update() allocates nothing.
 */

const LADDER_STEPS = 12;
const LADDER_RATIO = Math.pow(2, -0.25);    // four sizes per halving
const SHRINK_HYSTERESIS = 1.2;              // shrink only when the view needs 20% less than the smaller size
const DEPTH_STEP = 10;                      // near and far move in 10 m steps
const DEPTH_SLACK = 3;                      // and only tighten when 3 steps too loose
const XY_MARGIN = 2;                        // metres around the receivers, covers the soft shadow filter
const DEPTH_MARGIN = 5;

// edges of a frustum whose corners are numbered (x > 0) + 2 (y > 0) + 4 (far)
const EDGES = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7];

/**
 * @param {THREE.DirectionalLight} light  the shadow-casting sun or moon
 * @param {object} opts
 * @param {number} opts.maxSize        largest window side in metres (the old fixed window)
 * @param {object} opts.zone           { minX, maxX, minZ, maxZ, top }: where shadow casters stand
 * @param {number} opts.casterTop      highest caster that may fly over the zone (birds), metres
 * @param {number} opts.receiverMin    lowest ground, metres
 * @param {number} opts.receiverMax    highest surface a shadow lands on, metres
 * @param {number} opts.viewDistance   receivers further than this from the camera are ignored, unless
 *                                     they are inside the shadow zone
 */
export function createShadowFit(light, { maxSize, zone, casterTop, receiverMin, receiverMax, viewDistance }) {
  const sc = light.shadow.camera;
  const base = {
    left: sc.left, right: sc.right, top: sc.top, bottom: sc.bottom, near: sc.near, far: sc.far,
    bias: light.shadow.bias, normalBias: light.shadow.normalBias,
  };
  const baseBiasMetres = base.bias * (base.far - base.near);   // depth bias in metres at the full size

  const sizes = new Float64Array(LADDER_STEPS);
  for (let i = 0; i < LADDER_STEPS; i++) sizes[i] = maxSize * Math.pow(LADDER_RATIO, i);

  const L = new THREE.Vector3();
  const T = new THREE.Vector3();
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const Z = new THREE.Vector3();
  const P = new THREE.Vector3();
  const corners = [];
  for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3());
  const zoneX = [zone.minX, zone.maxX];
  const zoneZ = [zone.minZ, zone.maxZ];

  // light-frame bounds, reused every frame
  const rb = { x0: 0, x1: 0, y0: 0, y1: 0, t0: 0, t1: 0, n: 0 };
  /** The fit in use, exposed for checks and probes. */
  const state = { fitted: false, ix: 0, iy: 0, sizeX: maxSize, sizeY: maxSize, texelX: 0, texelY: 0, near: base.near, far: base.far, cut: viewDistance, updates: 0 };

  function addReceiver(p) {
    P.subVectors(p, L);
    const x = P.dot(X), y = P.dot(Y), t = -P.dot(Z);
    if (x < rb.x0) rb.x0 = x;
    if (x > rb.x1) rb.x1 = x;
    if (y < rb.y0) rb.y0 = y;
    if (y > rb.y1) rb.y1 = y;
    if (t < rb.t0) rb.t0 = t;
    if (t > rb.t1) rb.t1 = t;
    rb.n++;
  }

  function addCrossing(a, b, h) {
    if ((a.y - h) * (b.y - h) >= 0) return;
    P.subVectors(b, a).multiplyScalar((h - a.y) / (b.y - a.y)).add(a);
    // P is reused by addReceiver, so copy the crossing out first
    T.copy(P);
    addReceiver(T);
  }

  function pickSize(need, cur) {
    let fit = 0;
    for (let i = LADDER_STEPS - 1; i >= 0; i--) if (sizes[i] >= need) { fit = i; break; }
    if (sizes[cur] < need) return fit;                       // grow at once
    let loose = 0;
    for (let i = LADDER_STEPS - 1; i >= 0; i--) if (sizes[i] >= need * SHRINK_HYSTERESIS) { loose = i; break; }
    return loose > cur ? loose : cur;                        // shrink only with room to spare
  }

  /** Window [lo, hi] of one side: as close to the rig as the receivers allow, so it moves as little as possible. */
  function place(lo, hi, size, rigCoord, texel, out) {
    const a = lo + size / 2, b = hi - size / 2;
    const c0 = Math.min(Math.max(rigCoord, Math.min(a, b)), Math.max(a, b));
    // whole texels from the rig, so the grid stays put on the ground and turns about the rig as the sun moves
    const c = rigCoord + Math.round((c0 - rigCoord) / texel) * texel;
    out[0] = c - size / 2;
    out[1] = c + size / 2;
  }
  const winX = [0, 0];
  const winY = [0, 0];

  function setCamera(left, right, bottom, top, near, far, k) {
    if (sc.left !== left || sc.right !== right || sc.top !== top || sc.bottom !== bottom || sc.near !== near || sc.far !== far) {
      sc.left = left; sc.right = right; sc.top = top; sc.bottom = bottom; sc.near = near; sc.far = far;
      sc.updateProjectionMatrix();
      state.updates++;
    }
    light.shadow.bias = (baseBiasMetres * k) / (far - near);
    light.shadow.normalBias = base.normalBias * k;
  }

  function useBase() {
    state.fitted = false;
    state.ix = 0; state.iy = 0;
    state.sizeX = base.right - base.left; state.sizeY = base.top - base.bottom;
    state.near = base.near; state.far = base.far;
    state.texelX = state.sizeX / light.shadow.mapSize.x; state.texelY = state.sizeY / light.shadow.mapSize.y;
    setCamera(base.left, base.right, base.bottom, base.top, base.near, base.far, 1);
  }

  /** Depth along the light ray through window point (x, y) where it reaches height h. */
  const depthAt = (x, y, h) => (L.y + x * X.y + y * Y.y - h) / Z.y;

  /** Refit the shadow camera to `camera`. Call before rendering the shadow map. */
  function update(camera) {
    if (!camera.isPerspectiveCamera) return;
    // Skip the shadow pass when the sun/moon is dark (e.g. moonless night) without toggling
    // castShadow, avoiding shader recompilation while saving 100% of shadow-pass work.
    if (light.shadow.map !== null) {
      const active = light.intensity > 0;
      light.shadow.autoUpdate = active;
      if (!active) return;
    }
    L.setFromMatrixPosition(light.matrixWorld);
    T.setFromMatrixPosition(light.target.matrixWorld);
    Z.subVectors(L, T);
    if (Z.lengthSq() < 1e-8) { useBase(); return; }
    Z.normalize();
    X.crossVectors(sc.up, Z);
    if (X.lengthSq() < 1e-6) { useBase(); return; }          // light straight overhead: never happens here
    X.normalize();
    Y.crossVectors(Z, X);

    /* ---- receivers: view frustum cut at viewDistance, inside the receiver height band ---- */
    // Never cut nearer than the far side of the shadow zone, so zooming out or panning away
    // cannot drop the pad and rig from the window however far the camera is allowed to go.
    let cut = viewDistance;
    for (let i = 0; i < 8; i++) {
      P.set(zoneX[i & 1], i & 4 ? receiverMax : receiverMin, zoneZ[(i >> 1) & 1]).applyMatrix4(camera.matrixWorldInverse);
      if (-P.z > cut) cut = -P.z;
    }
    state.cut = cut;
    for (let i = 0; i < 8; i++) {
      corners[i].set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).applyMatrix4(camera.projectionMatrixInverse);
    }
    for (let i = 0; i < 4; i++) {
      const n = corners[i], f = corners[i + 4];
      const a = THREE.MathUtils.clamp((cut + n.z) / (n.z - f.z), 0, 1);
      f.sub(n).multiplyScalar(a).add(n);
    }
    for (let i = 0; i < 8; i++) corners[i].applyMatrix4(camera.matrixWorld);
    rb.x0 = rb.y0 = rb.t0 = Infinity;
    rb.x1 = rb.y1 = rb.t1 = -Infinity;
    rb.n = 0;
    for (let i = 0; i < 8; i++) if (corners[i].y >= receiverMin && corners[i].y <= receiverMax) addReceiver(corners[i]);
    for (let e = 0; e < EDGES.length; e += 2) {
      const a = corners[EDGES[e]], b = corners[EDGES[e + 1]];
      addCrossing(a, b, receiverMin);
      addCrossing(a, b, receiverMax);
    }
    if (rb.n === 0) { useBase(); return; }                   // nothing in view can receive a shadow

    /* ---- casters: the shadow zone as seen from the light ---- */
    let zx0 = Infinity, zx1 = -Infinity, zy0 = Infinity, zy1 = -Infinity, zoneNear = Infinity;
    for (let i = 0; i < 8; i++) {
      P.set(zoneX[i & 1], i & 4 ? zone.top : receiverMin, zoneZ[(i >> 1) & 1]).sub(L);
      const x = P.dot(X), y = P.dot(Y);
      if (x < zx0) zx0 = x;
      if (x > zx1) zx1 = x;
      if (y < zy0) zy0 = y;
      if (y > zy1) zy1 = y;
      // birds may fly over the zone up to casterTop
      P.set(zoneX[i & 1], i & 4 ? casterTop : receiverMin, zoneZ[(i >> 1) & 1]).sub(L);
      const t = -P.dot(Z);
      if (t < zoneNear) zoneNear = t;
    }
    const x0 = Math.max(rb.x0, zx0) - XY_MARGIN, x1 = Math.min(rb.x1, zx1) + XY_MARGIN;
    const y0 = Math.max(rb.y0, zy0) - XY_MARGIN, y1 = Math.min(rb.y1, zy1) + XY_MARGIN;
    if (x1 <= x0 || y1 <= y0) { useBase(); return; }         // looking away from everything that casts

    /* ---- window: ladder size, centred, snapped to whole texels ---- */
    const ix = pickSize(x1 - x0, state.fitted ? state.ix : 0);
    const iy = pickSize(y1 - y0, state.fitted ? state.iy : 0);
    const sx = sizes[ix], sy = sizes[iy];
    const tx = sx / light.shadow.mapSize.x, ty = sy / light.shadow.mapSize.y;
    P.copy(L).negate();                                      // the rig (world origin) in the light's frame
    place(x0, x1, sx, P.dot(X), tx, winX);
    place(y0, y1, sy, P.dot(Y), ty, winY);

    /* ---- depth: highest caster to lowest receiver under the window ---- */
    let needNear = zoneNear, needFar = rb.t1;
    if (Z.y > 0.02) {
      let top = Infinity, bottom = -Infinity;
      for (let i = 0; i < 4; i++) {
        const x = winX[i & 1], y = winY[i >> 1];
        top = Math.min(top, depthAt(x, y, casterTop));
        bottom = Math.max(bottom, depthAt(x, y, receiverMin));
      }
      needNear = Math.max(needNear, top);
      needFar = Math.min(needFar, bottom);
    }
    needNear -= DEPTH_MARGIN;
    needFar = Math.max(needFar + DEPTH_MARGIN, needNear + DEPTH_STEP);
    let near = state.near, far = state.far;
    if (!state.fitted || near > needNear || near < needNear - DEPTH_SLACK * DEPTH_STEP) near = Math.floor(needNear / DEPTH_STEP) * DEPTH_STEP;
    if (!state.fitted || far < needFar || far > needFar + DEPTH_SLACK * DEPTH_STEP) far = Math.ceil(needFar / DEPTH_STEP) * DEPTH_STEP;

    state.fitted = true;
    state.ix = ix; state.iy = iy;
    state.sizeX = sx; state.sizeY = sy;
    state.texelX = tx; state.texelY = ty;
    state.near = near; state.far = far;
    // bias follows the larger texel, relative to the old fixed window on this device
    const k = Math.max(0.3, Math.max(sx, sy) / maxSize);
    setCamera(winX[0], winX[1], winY[0], winY[1], near, far, k);
  }

  return { update, state };
}
