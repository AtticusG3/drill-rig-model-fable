/*
 * The country around the pad: Desert Uplands grazing land near Alpha, central western Queensland.
 * Nearly flat red-orange soil with washouts, pale sandy washes, ironstone gravel lag, scalds, a
 * narrow dry creek, and a fictional cattle station in the distance. Sources and the reasons for each
 * choice are in docs/country.md.
 *
 * Axes: +x east, -z north (the access road runs south from the gate). Everything here is pure
 * maths so the terrain height, colours and plant density agree wherever they are asked for.
 */
import { fbm, grainNoise, vnoise, smooth, clamp01 } from './noise.js';
import { STATION, DAM, rectField, stationMask } from './layout.js';

/* ---------------- Creek ---------------- */
/** Centreline of the dry creek: north of the pad, trending south-west to north-east with meanders. */
export function creekZ(x) {
  return -170 - 0.22 * x + 22 * Math.sin(0.0105 * x + 1.3) + 9 * Math.sin(0.029 * x + 0.4) + 3.5 * Math.sin(0.083 * x);
}
function creekSlope(x) {
  return -0.22 + 22 * 0.0105 * Math.cos(0.0105 * x + 1.3) + 9 * 0.029 * Math.cos(0.029 * x + 0.4) + 3.5 * 0.083 * Math.cos(0.083 * x);
}
/** Plan distance from the creek centreline, signed (+ south of it). */
export function creekOffset(x, z) {
  const k = creekSlope(x);
  return (z - creekZ(x)) / Math.sqrt(1 + k * k);
}
/** Bed half width, bank top half width and depth along the creek, in metres. */
export function creekSection(x) {
  const bed = 2.4 + 1.6 * vnoise(x / 45, 3.1, 71);
  const top = bed + 1.6 + 1.4 * vnoise(x / 30, 8.7, 72);
  const depth = 1.5 + 0.8 * vnoise(x / 60, 1.9, 73);
  return { bed, top, depth };
}

/* ---------------- Washouts, scalds, gravel ---------------- */
// Washouts form along the drainage grain and gather towards the creek.
function washoutField(x, z, off = Math.abs(creekOffset(x, z))) {
  const zone = smooth(0.5, 0.64, fbm(x, z, 260, 31, 3));
  const nearCreek = 1 - smooth(60, 230, off);
  const mask = clamp01(zone + nearCreek * 0.7);
  if (mask <= 0) return 0;
  const n = grainNoise(x, z, 150, 33, 3);
  const line = Math.abs(n - 0.5);
  const w = 0.022 + 0.018 * vnoise(x / 40, z / 40, 34);       // ragged width: banks crumble in and out
  return mask * (1 - smooth(w * 0.45, w, line));
}
function scaldField(x, z) {
  const big = fbm(x, z, 120, 43, 3);
  const lace = fbm(x, z, 14, 42, 2);
  // scalds are patches out in the paddocks, not on the graded ground round the gate and pad
  const away = smooth(70, 160, Math.hypot(x - 24, z - 70));
  return smooth(0.64, 0.73, big + (lace - 0.5) * 0.12) * away;
}
function gravelField(x, z) {
  return smooth(0.63, 0.71, fbm(x, z, 75, 51, 3) + (vnoise(x / 6, z / 6, 52) - 0.5) * 0.08);
}

/**
 * Relief added to the base terrain, in metres (negative cuts down). The caller in terrain.js
 * fades it out over the pad, the access road and the stock bore so they stay exactly as they were.
 * Optional `info` reuses precomputed `off`, `wash`, and `creekSec` from `landInfo` or narrow helpers.
 */
export function landRelief(x, z, info) {
  const gentle = (fbm(x, z, 110, 11, 3) - 0.5) * 0.9 + (fbm(x, z, 28, 12, 2) - 0.5) * 0.18;
  const off = info && info.off !== undefined ? info.off : Math.abs(creekOffset(x, z));
  const washVal = info && info.wash !== undefined ? info.wash : washoutField(x, z, off);
  const wash = washVal > 0 ? washVal * (0.55 + 0.45 * vnoise(x / 70, z / 70, 35)) : 0;
  let h = gentle - wash;
  // the station sits on graded, settled ground
  h *= 1 - stationMask(x, z);
  if (off < 14) {
    const s = (info && info.creekSec) || creekSection(x);
    // steep crumbling banks: the cut drops fast just inside the bank top
    const cut = 1 - Math.pow(smooth(s.bed, s.top, off + (vnoise(x / 3, z / 3, 74) - 0.5) * 0.9), 0.6);
    h -= s.depth * cut;
  }
  return h;
}

/**
 * Surface description at a point, every field 0..1: what the ground is made of there and how much
 * grass grows on it. Also exposes `off` and `creekSec` so `landRelief` can reuse them.
 */
export function landInfo(x, z) {
  const off = Math.abs(creekOffset(x, z));
  const wash = washoutField(x, z, off);
  const scald = scaldField(x, z) * (1 - wash);
  const gravel = gravelField(x, z) * (1 - scald) * (1 - wash);
  let creekBed = 0;
  let creekBank = 0;
  let creekSec = null;
  if (off < 20) {
    creekSec = creekSection(x);
    creekBed = 1 - smooth(creekSec.bed * 0.7, creekSec.bed + 0.8, off);
    creekBank = (1 - smooth(creekSec.top, creekSec.top + 5, off)) * (1 - creekBed);
  }
  const creekNear = 1 - smooth(10, 45, off);
  // station ground: lawn round the houses, bare yards and shed apron, dam water and spoil
  let lawn = 0;
  let bare = 0;
  if (Math.abs(x - STATION.x) < 260 && Math.abs(z - STATION.z) < 260) {
    lawn = Math.max(rectField(x, z, STATION, -34, 30, -40, 4, 6), rectField(x, z, STATION, 58, 96, -30, 6, 6) * 0.8);
    bare = Math.max(rectField(x, z, STATION, -40, 50, 70, 150, 10), rectField(x, z, STATION, -20, 60, 30, 70, 8) * 0.85);
  }
  const dam = rectField(x, z, DAM, -DAM.hx - 14, DAM.hx + 14, -DAM.hz - 14, DAM.hz + 14, 4);
  const open = (1 - scald * 0.9) * (1 - wash * 0.85) * (1 - gravel * 0.55) * (1 - creekBed) * (1 - bare) * (1 - dam);
  const cover = clamp01((0.3 + 0.75 * fbm(x, z, 85, 61, 3) + creekNear * 0.25 + creekBank * 0.3) * open);
  const green = clamp01(fbm(x, z, 55, 62, 3) * 1.15 - 0.25 + creekNear * 0.45 + wash * 0.15);
  return { wash, scald, gravel, creekBed, creekBank, creekNear, cover, green, lawn, bare, dam, off, creekSec };
}

/** Narrow land query for woodland placement (trees and shrubs). */
export function landWoodland(x, z, off = Math.abs(creekOffset(x, z))) {
  let creekBed = 0;
  let creekSec = null;
  if (off < 20) {
    creekSec = creekSection(x);
    creekBed = 1 - smooth(creekSec.bed * 0.7, creekSec.bed + 0.8, off);
  }
  const creekNear = 1 - smooth(10, 45, off);
  const wash = washoutField(x, z, off);
  const scald = scaldField(x, z) * (1 - wash);
  return { off, wash, scald, creekBed, creekNear, creekSec };
}

/** Lazy gravel query given precomputed wash and scald (matches landInfo.gravel). */
export function landGravel(x, z, wash, scald) {
  return gravelField(x, z) * (1 - scald) * (1 - wash);
}

/** Lazy gravel query given only precomputed wash (for termite mounds after acceptance). */
export function landGravelFromWash(x, z, wash) {
  const scald = scaldField(x, z) * (1 - wash);
  return gravelField(x, z) * (1 - scald) * (1 - wash);
}

/** Narrow land query for termite mound placement: checks creekBed before evaluating washoutField. */
export function landMound(x, z) {
  const off = Math.abs(creekOffset(x, z));
  let creekBed = 0;
  let creekSec = null;
  if (off < 20) {
    creekSec = creekSection(x);
    creekBed = 1 - smooth(creekSec.bed * 0.7, creekSec.bed + 0.8, off);
    if (creekBed > 0.1) return { off, creekBed, wash: 0, creekSec };
  }
  const wash = washoutField(x, z, off);
  return { off, creekBed, wash, creekSec };
}

/** Narrow land query for rock placement: gravel, wash, and creekBed only. */
export function landRock(x, z, off = Math.abs(creekOffset(x, z))) {
  let creekBed = 0;
  let creekSec = null;
  if (off < 20) {
    creekSec = creekSection(x);
    creekBed = 1 - smooth(creekSec.bed * 0.7, creekSec.bed + 0.8, off);
  }
  const wash = washoutField(x, z, off);
  const scald = scaldField(x, z) * (1 - wash);
  const gravel = gravelField(x, z) * (1 - scald) * (1 - wash);
  return { gravel, wash, creekBed, off, creekSec };
}

/** Narrow land query for grass cover: skips lawn and green (compute green lazily via landGreen). */
export function landGrass(x, z, off = Math.abs(creekOffset(x, z))) {
  let creekBed = 0;
  let creekBank = 0;
  let creekSec = null;
  if (off < 20) {
    creekSec = creekSection(x);
    creekBed = 1 - smooth(creekSec.bed * 0.7, creekSec.bed + 0.8, off);
    creekBank = (1 - smooth(creekSec.top, creekSec.top + 5, off)) * (1 - creekBed);
  }
  const creekNear = 1 - smooth(10, 45, off);
  let bare = 0;
  if (Math.abs(x - STATION.x) < 260 && Math.abs(z - STATION.z) < 260) {
    bare = Math.max(rectField(x, z, STATION, -40, 50, 70, 150, 10), rectField(x, z, STATION, -20, 60, 30, 70, 8) * 0.85);
  }
  const dam = rectField(x, z, DAM, -DAM.hx - 14, DAM.hx + 14, -DAM.hz - 14, DAM.hz + 14, 4);
  const wash = washoutField(x, z, off);
  let cover = 0;
  if (creekBed < 1 && bare < 1 && dam < 1) {
    const scald = scaldField(x, z) * (1 - wash);
    const gravel = gravelField(x, z) * (1 - scald) * (1 - wash);
    const open = (1 - scald * 0.9) * (1 - wash * 0.85) * (1 - gravel * 0.55) * (1 - creekBed) * (1 - bare) * (1 - dam);
    cover = clamp01((0.3 + 0.75 * fbm(x, z, 85, 61, 3) + creekNear * 0.25 + creekBank * 0.3) * open);
  }
  return { cover, creekBank, creekNear, wash, off, creekSec };
}

/** Lazy grass greenness query (matches landInfo.green). */
export function landGreen(x, z, creekNear, wash) {
  return clamp01(fbm(x, z, 55, 62, 3) * 1.15 - 0.25 + creekNear * 0.45 + wash * 0.15);
}

/** Low frequency soil tint 0..1: red-orange to a duller taupe red-brown (as seen from the air). */
export function soilTint(x, z) {
  return fbm(x, z, 210, 21, 3);
}
