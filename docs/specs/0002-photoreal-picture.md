[Docs home](../README.md) › Specs › Spec 0002: photoreal picture

# Spec 0002: photoreal picture

> **Type:** Reference (spec) · **Audience:** owner, developers and agents · **Last reviewed:** 2027-01-02 · **Owner:** @kevyn

**Status: approved.** The owner approved this spec and the start of stage 4 on 2026-12-23. Stages 5 and 6 were approved on 2027-01-02 for the Stitch Loop "Photoreal outback rig" (see [Owner decision, 2027-01-02](#owner-decision-2027-01-02)).

## Problem

The rig is laid out correctly but looks like a model on delivery day. Everything is clean, single-colour and evenly lit. The pad is pale grey against orange earth with little variation, and its edges are ruler-straight. The mats under the rig are near black (mean 40 of 255, against 184 for the pad) and read as a hole. Boxes have razor edges and only weak contact shadows, so they look lightly placed. Hills are smooth domes. At low sun the light on the pad and rig stays cool, and the mast shadow cannot be followed to its tip. At night the light pools have hard edges, the lamps have no glare, and the plain is lit evenly to the horizon.

## Target

A photo of a working land rig in inland Australia, as the [build prompt](../../benchmark-prompt-drillrig.md) describes: red-brown compacted pad, dusty and worn gear, hard sun with long dark shadows, and haze in the distance. At night the rig is an island of cold white light in black country. Scored against reference photos at the fixed views below.

## Owner decisions, 2026-12-23

- **Textures:** CC0 photo-scanned textures, about six tiling PBR sets (pad gravel, red earth, painted steel, rusty steel, diamond plate, mats), compressed to KTX2. Geometry stays in code. Each texture's source and licence is recorded in the repo.
- **Sky:** stays in code, because a fixed sky image cannot follow the day and night cycle.
- **Crew and site clutter:** in scope for stage 5, built in code.
- **Season:** dry and dusty. Wet mud only around the rotary and the mud tanks.
- **Night:** black country around a bright rig.
- **Lens:** a clean image. Glow on the lamps, no grain or flare.

**Added on 2026-12-24.** The agents have creative freedom over scenery, wildlife, roads, sky, sun and moon, foliage, crew, litter, mud and fluids, exhaust, lighting and composition, as long as the drilling works as a real operation does. The pass criteria and budgets below still apply.

## Owner decision, 2027-01-02

- Kevyn has approved stages 5 and 6 to be worked by the Stitch Loop "Photoreal outback rig".
- That loop uses this spec's pass criteria, grading views and budgets as its metrics.
- In-repo `stage-loop` agents should coordinate with open Stitch PRs instead of duplicating them.

## What changes

**Stage 4, lighter graphics (shader engineer).** Merge static parts by material. Update the hose in place. Skip hidden labels. Stop distant plants and rocks casting shadows. Fit the sun's shadow to the camera so a low sun's long shadows are not cut off (cascades or a second coarse map). Seed every generated texture. This frees room for stage 5.

**Stage 5, better picture (shader engineer).** In order of value for cost:

1. Mats: mid brown-grey timber or composite, with seams and mud.
2. Pad: red-brown compacted gravel with traffic wear and stains around pumps and tanks, a raised edge 0.5 to 1 m high, and a dusty, ragged blend into the earth.
3. Contact shadows: screen-space ambient occlusion on desktop. On phones, baked dark cards under skids, cabins, racks and vehicles.
4. Light: warm low sun with cool shade, the AgX or Neutral tone curve, warm bounce from the red ground.
5. Dust and wear: red dust on the lowest metre and on top faces, worn paint edges, a wet dark floor around the rotary, grime streaks on tanks.
6. Night: daylight fill removed, light falls off fast, bloom on lamps, warm cabin windows.
7. Earth and distance: claypans, gibber and spinifex patches, less saturated red, aerial perspective on terrain, eroded hills, a mesa with a caprock and scree.
8. Bevelled or edge-lit box edges. Post-process anti-aliasing (SMAA) once post-processing is on.
9. Crew figures and site clutter: hoses, cables, pallets and small gear.

Stage 5 also adds the KTX2 loader and a phone-size texture tier.

**Stage 6, better motion (animator).** Heavy gear eases in and out. Camera moves ease, never snap and never go below ground. Hoses and cables sway in the wind. Dust trails behind trucks, heat shimmer above exhausts, the windsock moves, and cloud shadows drift.

## Pass criteria

Scored 1 to 5 by the art director from before and after shots. A pass needs 4 or more on each named area, no area lower than before, and all budgets met.

| Id | Area | Pass when |
|---|---|---|
| V1 | Mats | In `day-top`, mean mat brightness is at least 45% of mean pad brightness (now about 20%). Seams show in `day-floor` and `day-pipe` |
| V2 | Pad and edge | Pad colour is red-brown (HSV saturation at least 0.15, now about 0.04). In `day-top`, no straight pad edge runs longer than 10 m. The edge blend is at least 2 m wide |
| V3 | Ground | Three or more ground types read in `day-overview`. No visible tile repeat in `day-gate` |
| V4 | Contact | Every skid, cabin, container, rack and vehicle on the pad has a dark contact band in `day-overview` and `day-offices`, on desktop and phone |
| V5 | Long shadow | In `low-overview` (sun about 8° up), the mast shadow runs unbroken to the crown tip, with no hard cut-off line in view |
| V6 | Wear | Dust on low parts, worn edges, and a wet floor at the rotary in `day-floor`, `day-mud` and `day-pipe`. Nothing looks factory-fresh |
| V7 | Edges | No razor-sharp box edges on cabins, containers or skids in `day-floor` and `day-offices` |
| V8 | Low sun colour | In `low-floor`, the sunlit doghouse wall has red at least 25% above blue (now 6%), and shade is cooler than sun |
| V9 | Night | In `night-overview`, each lit tower makes a pool on the pad at least 3 times brighter than the darkest pad between towers. Lamps bloom, windows glow, and ground off the pad is no brighter than now (about 3% luminance) |
| V10 | Distance | Hills show gullies and banding. Terrain fades to haze by the horizon |
| V11 | Thin parts | No stair-stepping on rails or lattice in still shots at 1280×720 |
| V12 | Panel | The panel covers no part of the rig in any preset (passes now, must hold) |
| V13 | Scale | Crew figures and clutter show in `day-overview`, `day-floor` and `day-mud`. Nobody stands in the path of moving gear |
| M1 | Motion | Sampled positions show eased starts and stops for block, top drive and pipe handler, at 1× and fast sim speed |
| M2 | Camera | Every preset move eases in and out, with no snap and no frame below ground |

## Budgets

Draw calls count the shadow pass and the main pass for one frame at `overview` (turn `renderer.info.autoReset` off for one frame). Now about 3,750 with shadows and 1,900 without.

| | Desktop | Phone |
|---|---|---|
| Draw calls, overview, shadows on | 900 or fewer | 600 or fewer |
| Texture memory, not counting shadow maps | 128 MB or less | 48 MB or less |
| Extra code download | 150 kB gzip or less | same |
| Texture download, with its decoder | 8 MB or less | 3 MB or less (half-size tier) |
| Post-processing | AO at half size, bloom, SMAA | Bloom at half size and SMAA. No screen-space AO |

## Grading views

All nine presets at 11:00, plus `overview` and `floor` at 17:24 (sun about 8° up) and 22:00. Desktop shots are 1280×720 with the panel and labels hidden. Phone shots are 390×844 portrait for `overview` and `floor`, with the panel showing for V12. Day and night cycle off, textures seeded, animation frame held before each shot.

## Out of scope

WebGPU, volumetric clouds, real-time global illumination. Deploying the live site. New rig equipment and simulation changes belong to stage 7, in [spec 0004](0004-drilling-accuracy.md).

## Only a real PC and phone can confirm

Frame rate and heat on a mid-range phone. Shimmer on thin parts while moving. Shader compile stalls when the lights switch on at dusk. Whether the half-size texture tier looks soft. Colour on a real screen. Software rendering shows only whether the picture is correct.

## Honest limits

Even after stage 6, these will show it is real-time graphics:

- No true bounce light. Bounce is faked, so shaded areas under the floor will look too even.
- Many small parts, such as bolts and fittings, are missing, and the crew are simple figures.
- Thin lattice will still crawl a little in motion, most of all on phones.
- Repeated procedural plants and berm shapes.
- Clouds are a painted dome, so their shadows can only be faked.
- No lens character: no motion blur, real depth of field or sensor noise.

From the overview at day or low sun, it can pass as a photo at thumbnail size. Close up on the drill floor, it will look like a well-made sim, not a photo.

## See also

- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md): stage order and gates.
- [Spec 0001: feed hardening](0001-feed-hardening.md): the distant shadow work moved into stage 4.
- [Spec 0003: site life and safety](0003-site-life-and-safety.md): crew, incidents and easter eggs.
- [Spec 0004: drilling accuracy](0004-drilling-accuracy.md): procedures and equipment, built before stage 5.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md)
- [Spec 0003: site life and safety](0003-site-life-and-safety.md)
- [Spec 0004: drilling accuracy](0004-drilling-accuracy.md)
<!-- backlinks:end -->
