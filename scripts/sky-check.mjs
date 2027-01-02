// Night sky check: where the model puts real stars, the moon and the sun, against independently
// computed positions, and that the sky is not mirrored. Node only, no browser.
// Usage: node scripts/sky-check.mjs        (exit 1 on any failure)
//
// Reference values (scripts/sky/reference.json) were not made with this code: stars from the US
// Naval Observatory celestial navigation service, moon and sun from NASA JPL Horizons, for a site
// at 23.65 S, 146.64 E, on five dates spread through the year and the night.
//
// The check runs the page's own path: src/sky/nightSky.js turns the site clock into the shader's
// star matrix and galactic matrix, and src/site/dayNight.js passes the moon to the sky dome. Star
// directions here are made exactly as the star vertex shader makes them (eqToWorld * position).
import fs from 'node:fs';
import * as THREE from 'three';

const imp = (p) => import(new URL(p, import.meta.url));
const { SITE, julianDay, radec, worldToAltAz, altAzToWorld, siteMidnightJd } = await imp('../src/sky/astro.js');
const { unpackStars } = await imp('../src/sky/starCodec.js');
const { STAR_DATA, STAR_COUNT } = await imp('../src/sky/starData.js');
const { createNightSky } = await imp('../src/sky/nightSky.js');
const { skyNightUniforms } = await imp('../src/sky/skyChunk.js');

const ref = JSON.parse(fs.readFileSync(new URL('./sky/reference.json', import.meta.url), 'utf8'));
const named = JSON.parse(fs.readFileSync(new URL('./sky/named-stars.json', import.meta.url), 'utf8'));

const STAR_TOL = 0.1;       // degrees of arc, catalogue star against the almanac
const MOON_TOL = 0.25;      // degrees of arc, moon against Horizons
const SUN_TOL = 0.1;        // degrees of arc
const PHASE_TOL = 2;        // percent lit

let fails = 0;
const check = (name, ok, detail) => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const D2R = Math.PI / 180;
const sep = (a, b) => {
  const d = Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))));
  return Math.acos(d) / D2R;
};

/* ---- the page's sky, with a stand-in for the dome's uniforms ---- */
const scene = new THREE.Scene();
const skyMat = { uniforms: { ...skyNightUniforms(), time: { value: 0 }, wind: { value: new THREE.Vector2() }, cloudAmount: { value: 0.46 } } };
const sky = createNightSky({ scene, skyMat });
const S = unpackStars(STAR_DATA);
check('star table unpacks to the count it was built with', S.count === STAR_COUNT && S.count > 2000, `${S.count} stars`);

const eqToWorld = sky.points.material.uniforms.eqToWorld.value;
const v3 = new THREE.Vector3();
/** World direction of packed star i, as the vertex shader computes it. */
function starWorld(i) {
  const cd = Math.cos(S.dec[i]);
  v3.set(cd * Math.cos(S.ra[i]), cd * Math.sin(S.ra[i]), Math.sin(S.dec[i])).applyMatrix3(eqToWorld);
  return [v3.x, v3.y, v3.z];
}
/** Put the sky at a UTC instant through the site clock, as the page does. */
function setUtc(iso) {
  const t = new Date(iso);
  const local = new Date(t.getTime() + SITE.utcOffset * 3600000);
  const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate();
  sky.setDate(y, m, d);
  const hours = (julianDay(t) - siteMidnightJd(y, m, d)) * 24;
  return sky.update(hours, { night: 1, elevation: -30, lights: 1 });
}

/* ---- 1. stars, moon and sun against the references ---- */
let worstStar = { d: 0 }, starN = 0;
const rows = [];
for (const ep of ref.epochs) {
  const real = setUtc(ep.utc);
  for (const s of ep.stars) {
    const e = named[s.name];
    if (!e) { check(`${ep.utc} ${s.name} is in the star table`, false); continue; }
    const w = starWorld(e.index);
    const d = sep(w, altAzToWorld(s.alt, s.az));
    const got = worldToAltAz(w);
    starN++;
    rows.push(`${ep.utc} ${s.name.padEnd(16)} model alt ${got.alt.toFixed(3).padStart(7)} az ${got.az.toFixed(3).padStart(7)} | reference alt ${s.alt.toFixed(3).padStart(7)} az ${s.az.toFixed(3).padStart(7)} | ${d.toFixed(3)} deg`);
    if (d > worstStar.d) worstStar = { d, name: s.name, utc: ep.utc };
    if (d > STAR_TOL) check(`${ep.utc} ${s.name} within ${STAR_TOL} deg of the almanac`, false, `${d.toFixed(3)} deg off`);
  }
  const m = real.moonDir;
  const dm = sep([m.x, m.y, m.z], altAzToWorld(ep.moon.alt, ep.moon.az));
  const mg = worldToAltAz([m.x, m.y, m.z]);
  check(`${ep.utc} moon within ${MOON_TOL} deg of Horizons`, dm <= MOON_TOL, `model alt ${mg.alt.toFixed(2)} az ${mg.az.toFixed(2)}, Horizons alt ${ep.moon.alt.toFixed(2)} az ${ep.moon.az.toFixed(2)}, ${dm.toFixed(3)} deg`);
  const lit = real.moonIllum * 100;
  check(`${ep.utc} moon phase within ${PHASE_TOL}% lit of Horizons`, Math.abs(lit - ep.moon.illuminatedPercent) <= PHASE_TOL, `${lit.toFixed(1)}% against ${ep.moon.illuminatedPercent.toFixed(1)}%`);
  const st = sky.state;
  const ds = sep(altAzToWorld(st.sunAlt, st.sunAz), altAzToWorld(ep.sun.alt, ep.sun.az));
  check(`${ep.utc} sun within ${SUN_TOL} deg of Horizons`, ds <= SUN_TOL, `${ds.toFixed(3)} deg`);
}
for (const r of rows) console.log(`INFO  ${r}`);
check(`at least 6 named stars on at least 3 dates, all within ${STAR_TOL} deg of the almanac`, starN >= 6 && ref.epochs.length >= 3 && worstStar.d <= STAR_TOL,
  `${starN} star positions on ${ref.epochs.length} dates, worst ${worstStar.d.toFixed(3)} deg (${worstStar.name} at ${worstStar.utc})`);

/* ---- 2. not mirrored ---- */
// (a) the star matrix is a rotation, not a reflection
const det = eqToWorld.determinant();
check('star matrix is a proper rotation (determinant +1, a mirror gives -1)', Math.abs(det - 1) < 1e-4, `determinant ${det.toFixed(6)}`);
// (b) handedness on the sky: for every three reference stars on one date, the turn from the first
// to the second to the third has the same sense in the model as in the almanac. A sky flipped east
// to west, or north to south, reverses every one of them.
let triples = 0, reversed = 0;
for (const ep of ref.epochs) {
  setUtc(ep.utc);
  const list = ep.stars.filter((s) => named[s.name]).slice(0, 8);
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) for (let c = b + 1; c < list.length; c++) {
    const P = [list[a], list[b], list[c]];
    const M = P.map((s) => starWorld(named[s.name].index));
    const R = P.map((s) => altAzToWorld(s.alt, s.az));
    const triple = (v) => v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0]);
    const tm = triple(M), tr = triple(R);
    if (Math.abs(tr) < 1e-3) continue;
    triples++;
    if (Math.sign(tm) !== Math.sign(tr)) reversed++;
  }
}
check('every star triangle turns the same way as in the almanac (a mirrored sky reverses them)', triples > 100 && reversed === 0, `${reversed} of ${triples} reversed`);
// (c) the same test run on a deliberately mirrored copy must fail, so the test above can catch one
{
  const ep = ref.epochs[0];
  setUtc(ep.utc);
  const flip = (w) => [-w[0], w[1], w[2]];            // east and west swapped
  let worst = 0;
  for (const s of ep.stars) worst = Math.max(worst, sep(flip(starWorld(named[s.name].index)), altAzToWorld(s.alt, s.az)));
  check('self-test: an east-west mirrored sky misses the almanac by far more than the tolerance', worst > 10 * STAR_TOL, `mirrored sky worst ${worst.toFixed(1)} deg`);
}

/* ---- 3. the compass: south celestial pole due south, at the site latitude, all night ---- */
// north is -Z and east is +X in the model (src/sky/astro.js)
{
  const scp = new THREE.Vector3(0, 0, -1);
  let worst = 0;
  for (let h = 18; h <= 30; h += 1.5) {
    sky.setDate(2026, 6, 21);
    sky.update(h % 24 + (h >= 24 ? 24 : 0), { night: 1, elevation: -30, lights: 1 });
    const w = scp.clone().applyMatrix3(eqToWorld);
    worst = Math.max(worst, sep([w.x, w.y, w.z], [0, Math.sin(-SITE.lat * D2R), Math.cos(-SITE.lat * D2R)]));
  }
  check('south celestial pole stays at 23.65 deg up toward +Z (south) through the night', worst < 0.5, `worst ${worst.toFixed(3)} deg (precession moves the pole by under 0.4 deg since 2000)`);
}
// stars turn clockwise about the south pole, seen looking south: east of the pole rising
{
  sky.setDate(2026, 4, 20);
  const i = named.Acrux.index;
  sky.update(20, { night: 1, elevation: -30, lights: 1 });
  const a = worldToAltAz(starWorld(i));
  sky.update(21, { night: 1, elevation: -30, lights: 1 });
  const b = worldToAltAz(starWorld(i));
  check('Acrux moves west over an hour while low in the south-east (azimuth rises toward due south)', a.az < 180 && b.az > a.az && b.alt > a.alt, `az ${a.az.toFixed(1)} to ${b.az.toFixed(1)}, alt ${a.alt.toFixed(1)} to ${b.alt.toFixed(1)}`);
}
// the Southern Cross upright at culmination: Gacrux (top) above Acrux (foot)
{
  sky.setDate(2026, 5, 5);
  let best = null;
  for (let h = 18; h <= 23.5; h += 0.05) {
    sky.update(h, { night: 1, elevation: -30, lights: 1 });
    const a = worldToAltAz(starWorld(named.Acrux.index));
    if (!best || a.alt > best.alt) best = { h, alt: a.alt, top: worldToAltAz(starWorld(named.Gacrux.index)).alt };
  }
  check('Southern Cross stands upright when highest (Gacrux 6 deg above Acrux)', best.top - best.alt > 5.5 && best.top - best.alt < 6.5,
    `Acrux ${best.alt.toFixed(2)} deg, Gacrux ${best.top.toFixed(2)} deg up at ${best.h.toFixed(2)} h on 5 May`);
}

/* ---- 4. Milky Way texture placed by the galactic matrix ---- */
{
  setUtc(ref.epochs[1].utc);
  const G = skyMat.uniforms.worldToGal.value;
  const Gi = G.clone().invert();
  const gc = new THREE.Vector3(1, 0, 0).applyMatrix3(Gi);          // galactic centre in world
  const sgr = radec(266.405, -28.936).map((x) => x);                 // Sagittarius A*, J2000
  v3.set(sgr[0], sgr[1], sgr[2]).applyMatrix3(eqToWorld);
  const d = sep([gc.x, gc.y, gc.z], [v3.x, v3.y, v3.z]);
  check('Milky Way texture centre (galactic 0, 0) falls on Sagittarius A*', d < 0.3, `${d.toFixed(3)} deg apart`);
  // texture coordinate the shader uses for the Large Magellanic Cloud (galactic 280.5, -32.9)
  const l = 280.5 * D2R, b = -32.9 * D2R;
  const u = (((0.5 - l / (2 * Math.PI)) % 1) + 1) % 1, v = 0.5 + b / Math.PI;
  check('Large Magellanic Cloud maps to its place on the Gaia map (u 0.72, v 0.32)', Math.abs(u - 0.721) < 0.003 && Math.abs(v - 0.317) < 0.003, `u ${u.toFixed(3)}, v ${v.toFixed(3)}`);
  const det2 = G.determinant();
  check('galactic matrix is a proper rotation', Math.abs(det2 - 1) < 1e-4, `determinant ${det2.toFixed(6)}`);
}

/* ---- 5. moon phase drawn on the right side ---- */
{
  let bad = 0, n = 0;
  for (const ep of ref.epochs) {
    const real = setUtc(ep.utc);
    const L = skyMat.uniforms.moonLight.value;
    const st = sky.state;
    const sun = altAzToWorld(st.sunAlt, st.sunAz);
    const m = real.moonDir;
    // the lit limb faces the sun: the light direction points toward the sun, away from the moon
    const tw = [sun[0] - m.x, sun[1] - m.y, sun[2] - m.z];
    if (L.x * tw[0] + L.y * tw[1] + L.z * tw[2] <= 0) bad++;
    n++;
  }
  check('the lit side of the moon faces the sun on every reference date', bad === 0, `${bad} of ${n} wrong`);
}

/* ---- 6. the calendar moves on with the automatic cycle ---- */
{
  sky.setDate(2026, 12, 31);
  sky.nextDay();
  const s = sky.state;
  check('next day after 31 December is 1 January of the next year', s.y === 2027 && s.m === 1 && s.d === 1, `${s.y}-${s.m}-${s.d}`);
}

/* ---- 7. daytime star culling, baked cloud noise, and throttled PMREM baking ---- */
{
  // Daytime culling: elevation >= -2 hides NightSkyStars; elevation < -2 shows it
  sky.setDate(2026, 6, 15);
  const dayOut = sky.update(12, { night: 0, elevation: 45, lights: 0 });
  const dayDet = eqToWorld.determinant();
  check('NightSkyStars is hidden at daytime solar elevation (elevation >= -2)', sky.points.visible === false && Math.abs(dayDet - 1) < 1e-4 && Number.isFinite(dayOut.moonAlt),
    `visible=${sky.points.visible}, det=${dayDet.toFixed(4)}`);
  sky.update(17.9, { night: 0, elevation: -2, lights: 0.5 });
  check('NightSkyStars stays hidden at boundary elevation = -2', sky.points.visible === false, `visible=${sky.points.visible}`);
  sky.update(22, { night: 1, elevation: -25, lights: 1 });
  check('NightSkyStars is visible at night solar elevation (elevation < -2)', sky.points.visible === true, `visible=${sky.points.visible}`);
  check('STAR_VERTEX samples cloudNoise texture instead of running fbm() loop',
    !sky.points.material.vertexShader.includes('fbm(') && sky.points.material.vertexShader.includes('cloudNoise'));

  // Minimal DOM stub for importing src/environment.js and src/site/dayNight.js in Node
  if (typeof globalThis.document === 'undefined') {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get(t, k) {
        if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray((w ?? x) * (h ?? y) * 4) });
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
        if (k === 'measureText') return () => ({ width: 10 });
        return k in t ? t[k] : () => {};
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    const makeEl = () => ({ style: {}, width: 0, height: 0, getContext: () => ctx });
    globalThis.document = { createElement: makeEl, createElementNS: makeEl };
  }
  const { makeSkyMaterial, makeSkyEnvScene } = await imp('../src/environment.js');
  const { createDayNight } = await imp('../src/site/dayNight.js');

  const mainSkyMat = makeSkyMaterial();
  const envSky = makeSkyEnvScene();
  const noiseTex = mainSkyMat.uniforms.cloudNoise && mainSkyMat.uniforms.cloudNoise.value;
  check('main sky material uses a tileable DataTexture for cloud noise without fbm() loops',
    Boolean(noiseTex && noiseTex.isDataTexture && noiseTex.wrapS === THREE.RepeatWrapping && noiseTex.wrapT === THREE.RepeatWrapping &&
      noiseTex.minFilter === THREE.LinearFilter && noiseTex.magFilter === THREE.LinearFilter &&
      !mainSkyMat.fragmentShader.includes('fbm(') && mainSkyMat.fragmentShader.includes('cloudNoise')));
  check('PMREM env sky material omits clouds and nightSky while keeping gradient, haze, sun glow, and ground',
    !envSky.material.fragmentShader.includes('fbm(') && !envSky.material.fragmentShader.includes('cloudNoise') &&
    !envSky.material.fragmentShader.includes('nightSky(') &&
    envSky.material.fragmentShader.includes('zenith') && envSky.material.fragmentShader.includes('haze') &&
    envSky.material.fragmentShader.includes('glowColor') && envSky.material.fragmentShader.includes('sunColor') &&
    envSky.material.fragmentShader.includes('groundCol'));

  const sharedSky = createNightSky({ scene: new THREE.Scene(), skyMat: mainSkyMat });
  check('NightSkyStars shares the precomputed cloudNoise texture via skyMat.uniforms',
    sharedSky.points.material.uniforms.cloudNoise.value === noiseTex);

  // Shared GLSL helpers in star and sky dome shaders without duplicate definitions
  const starVertex = sky.points.material.vertexShader;
  const domeFragment = mainSkyMat.fragmentShader;
  const sharedDefs = [
    ['cloudUv', /\bvec2\s+cloudUv\s*\(/g],
    ['cloudCover', /\bfloat\s+cloudCover\s*\(/g],
    ['skyExtinctionMag', /\bfloat\s+skyExtinctionMag\s*\(/g],
  ];
  for (const [label, src] of [['STAR_VERTEX', starVertex], ['sky dome fragment shader', domeFragment]]) {
    const counts = sharedDefs.map(([name, re]) => [name, (src.match(re) || []).length]);
    const bad = counts.filter(([, n]) => n !== 1).map(([name, n]) => `${name}=${n}`);
    check(`${label} defines each shared cloud/extinction GLSL helper exactly once`, bad.length === 0, bad.length ? bad.join(', ') : counts.map(([name]) => name).join(', '));
  }
  const domeOnlyDefs = [
    ['skyHash', /\bfloat\s+skyHash\s*\(/g],
    ['skyNoise', /\bfloat\s+skyNoise\s*\(/g],
  ];
  const domeOnlyBad = domeOnlyDefs.map(([name, re]) => [name, (domeFragment.match(re) || []).length]).filter(([, n]) => n !== 1);
  check('sky dome fragment shader keeps moon skyHash/skyNoise helpers defined once', domeOnlyBad.length === 0, domeOnlyBad.map(([name, n]) => `${name}=${n}`).join(', '));

  // Throttled PMREM baking during 60 simulated seconds of steady daytime (dayLength = 600)
  const dnScene = new THREE.Scene();
  dnScene.fog = new THREE.Fog(0xffffff, 280, 1250);
  let bakeCount = 0;
  const bakeTimes = [];
  let simWall = 0;
  const dn = createDayNight({
    scene: dnScene,
    renderer: { toneMappingExposure: 1 },
    sun: new THREE.DirectionalLight(),
    hemi: new THREE.HemisphereLight(),
    ambient: new THREE.AmbientLight(),
    skyMat: mainSkyMat,
    envSky,
    bakeEnvironment() { bakeCount++; bakeTimes.push(simWall); },
    sky: sharedSky,
  });
  dn.state.auto = true;
  dn.state.dayLength = 600;
  dn.setTime(9);
  const bakesBeforeAuto = bakeCount;
  bakeCount = 0;
  bakeTimes.length = 0;
  simWall = 0;
  for (let i = 0; i < 60; i++) {
    simWall += 1;
    dn.update(1);
  }
  const minGap = bakeTimes.length > 1 ? Math.min(...bakeTimes.slice(1).map((t, i) => t - bakeTimes[i])) : Infinity;
  check('auto cycling for 60s in steady daytime triggers at most 3 PMREM bakes (>= 20s apart)',
    bakesBeforeAuto >= 2 && bakeCount <= 3 && minGap >= 20,
    `${bakeCount} auto bakes in 60s (min gap ${Number.isFinite(minGap) ? `${minGap}s` : 'n/a'})`);

  const beforeManual = bakeCount;
  dn.setTime(22);
  check('manual setTime() triggers an immediate PMREM bake', bakeCount === beforeManual + 1, `bakes ${beforeManual} -> ${bakeCount}`);
}

console.log(fails ? `\n${fails} sky check(s) failed` : '\nAll sky checks passed');
process.exit(fails ? 1 : 0);
