/*
 * Sag rule of a hanging hose, shared by the view (src/geometry.js Hose) and the clearance check
 * (scripts/stage7-clearance.mjs), so the check measures the hose the view draws. Plain numbers, no
 * meshes. The rotary hose length and minimum sag are in src/layout.js.
 *
 * The hose is a cubic Bezier from `a` to `b`. Its two inner control points sit HANDLE of the way in
 * from each end in plan and hang `sag` below their end, where sag grows as the ends come closer:
 * max(minSag, (length - distance) * SAG_PER_METRE). Model rule, not a catenary.
 */
const SAG_PER_METRE = 0.45;    // m of sag per metre of hose slack, model value
const HANDLE = 0.15;           // fraction of the plan run to each inner control point, model value

/**
 * Inner control points of the hose curve between end points `a` and `b` ({x, y, z} each) for a hose
 * of `length` m with at least `minSag` m of sag. Returns { sag, v1, v2 } with v1, v2 as [x, y, z].
 * Pure: reads its arguments only.
 */
export function hoseSag(a, b, length, minSag) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const sag = Math.max(minSag, (length - dist) * SAG_PER_METRE);
  return {
    sag,
    v1: [a.x + (b.x - a.x) * HANDLE, a.y - sag, a.z + (b.z - a.z) * HANDLE],
    v2: [b.x - (b.x - a.x) * HANDLE, b.y - sag, b.z - (b.z - a.z) * HANDLE],
  };
}
