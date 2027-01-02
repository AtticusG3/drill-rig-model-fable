[Docs home](README.md) › The country around the rig

# The country around the rig

> **Type:** Reference · **Audience:** owner, developers and agents · **Last reviewed:** 2027-01-02 · **Owner:** @kevyn

The scene is set on a fictional cattle station near Alpha, in the Desert Uplands of central western Queensland. This page lists what the country is made of, the sizes and colours used, and where each choice came from. The code is in `src/site/country/`.

## Rules the country keeps

- The pad, the access road and gate, both truck routes and the stock bore sit on the same ground as before. The new relief fades to nothing over them, so their heights are unchanged (`reliefWeight` in `src/site/terrain.js`). The horse and cattle paddocks do take the new relief, and the animals follow it.
- Trees, shrubs, mounds, rocks and branches stay off the strip of horse paddock used by the Melbourne Cup race (`onRaceLanes` in `src/site/country/plants.js`).
- Plants and rocks cast shadows only within 60 m of the pad edge, as before (stage 4, S4-08). Far copies use simpler shapes.
- Geometry and foliage textures are made in code (no external downloads). Leafy trees and shrubs split into opaque woody trunks/limbs and instanced alpha-tested leaf-cluster cards using a seeded 256×256 procedural `CanvasTexture` and spherical outward normals. The ground reuses the shared earth texture for grain, adds world-space noise so it does not repeat, and varies roughness across dusty red soil, baked claypan scalds and ironstone gibber lag.
- The station is fictional. It follows the general pattern of a central Queensland homestead and copies no real property, road or rail line.

## Ground

| Ground | Colour (sRGB) | Where |
|---|---|---|
| Red-orange soil | `#ae5c3a`, duller `#915940` | Everywhere, with mottling |
| Dry grass over soil, seen from a distance | straw `#b3976b`, muted olive `#7d804c` | Where the grass cover is thick |
| Scald, bare crusted claypan | `#d8bfa0` | Patches with lacy edges and smoother sun-baked roughness |
| Ironstone gibber lag | `#5c372a` | Patches, with dark rocks and fine pebble speckle |
| Washout bank, crumbling laterite | `#b2552e`, undercut `#7a3a22` | Along washouts |
| Pale sandy wash | `#e0b590` | Washout bottoms |
| Creek bed | `#ab8e74` | The dry creek |
| Creek bank | `#6e4a34` | Steep, shaded bank faces |

The land is nearly flat: under a metre of swell, with washouts up to about a metre deep cut along the drainage grain (south-west to north-east), gathering towards the creek. The creek is narrow, about 5 to 8 m between bank tops and 1.5 to 2.3 m deep, and runs north of the pad from south-west to north-east. There are no domed hills or mesas. The far horizon is a broken tree line, with the low, worn ranges of the Great Dividing Range to the west and the Drummond Range to the east showing over it in places.

## Trees and shrubs

| Plant | Shape in the scene | Height | Where |
|---|---|---|---|
| Silver-leaved ironbark, *Eucalyptus melanophloia* | Near-black furrowed trunk, silvery grey-green open crown | 7 to 16 m | Most common tree, and on gravel |
| Poplar box, *E. populnea* | Grey fibrous box bark, glossy bright green fuller crown | 7 to 14 m | Common; also the station's shade trees |
| Creek gum, *E. camaldulensis* | Smooth white to grey bark, darker base, multi-stemmed, leaning over the bed | 12 to 20 m | A ribbon a few trees deep along the creek |
| Dead tree | Bleached silver-grey, forked, bare limbs | 5 to 13 m | Scattered, about one tree in eight |
| Queensland bottle tree, *Brachychiton rupestris* | Swollen bottle trunk, short crown of narrow leaves | 8 to 14 m | A few, scattered |
| Saplings | Thin dark stems, sage, fresh green or dark bushy (cypress pine like) | 1.2 to 4.5 m | Beside trees and through the woodland |
| Wattle like *Acacia leptostachya* | Rounded dense bush, grey-green, golden flower spikes | 0.8 to 2.2 m | In drifts, along the tracks |
| Tree pear, *Opuntia* | Short woody trunk with flat oval pads | 1 to 2.6 m | Scattered |

Trees are open and irregular, clumped in streaks along the drainage grain, thickest along the creek, thin on scalds and in the station's cleared paddocks. Pale fallen branches lie under trees.

## Grass

Separate spinifex and dry tussocks in dry-straw, golden-ochre and muted olive, grouped into natural drifts, fuller where the cover is thick and low and sparse on eroded or stony ground. Scalds, washout bottoms, the creek bed and the station yards have little or none.

## Termite mounds

Irregular red stalagmites: knobbly columns, leaning columns and multi-peaked lumps, with a flared base and a blunt or rounded tip. Each is reshaped by its own position in the vertex shader, so no two are alike. Matte red-brown to orange-brown. Heights are weighted as the owner described: about 78% under 0.3 m, about 19% from 0.3 to 0.9 m, a few up to 1.5 m, and about one in 200 near 2 m. They are scattered unevenly, many in some patches and none across wide stretches.

## The station

Sheds at the hub, about 690 m north-west of the well: a long, low grey machinery shed with open bays, a workshop and a feed shed. Rust-red steel yards beside them. The house and an older house and cottage are set among shade trees and lawn inside a dark two-rail timber house paddock fence, with a round corrugated tank on a stand. A big muddy tan dam sits well away from the houses, with a spoil bank on two sides. Pale two-wheel tracks with a grassy centre strip link the station to the access road and run along the boundary fences. The New Year fireworks go off over the station (`HOMESTEAD` in `src/site/seasonal/days/newyear.js`), so the two must stay together.

## Sources

The owner's statements outrank the web sources.

| Source | Used for |
|---|---|
| The owner, 2026-12-27: termite mounds, wattle, bottle tree, photos of the district | Mound shapes and sizes, wattle species, bottle tree, ground, grass, tree forms, creek, station pattern |
| [Desert Uplands bioregion (DCCEEW)](https://www.dcceew.gov.au/sites/default/files/env/resources/a8015c25-4aa2-4833-ad9c-e98d09e2ab52/files/bioregion-desert-uplands.pdf) | Sandstone ranges and sand plains, eucalypt woodland, grazing land |
| [Desert Uplands plant index (FutureBeef)](https://futurebeef.com.au/wp-content/uploads/2011/09/All-Desert-uplands-region-land-types.pdf) | Ironbark, poplar box, river red gum and ghost gum on Desert Uplands land types |
| [Silver-leaved ironbark (EUCLID)](https://apps.lucidcentral.org/euclid/text/entities/eucalyptus_melanophloia_subsp._melanophloia.htm) | Ironbark to the smallest branches, dark grey to black, tree to 20 m |
| [Poplar box (Wikipedia)](https://en.wikipedia.org/wiki/Eucalyptus_populnea) | Rough grey fibrous bark, height to 20 m |
| [Queensland bottle tree (Wikipedia)](https://en.wikipedia.org/wiki/Brachychiton_rupestris) | Swollen trunk, 10 to 25 m, drought deciduous |
| [Acacia leptostachya (NPQ Townsville)](https://www.npqtownsville.org.au/native-plants-of-the-townsville-region/acacia-leptostachya/) | Rounded dense shrub, often under 2 m, golden spikes 2 to 4 cm, flowers June to August |
| [Velvet tree pear (WeedScan)](https://weedscan.org.au/Weed?id=129) | Tree pear with a woody trunk, 2 to 8 m |
| Starting research brief for this stage | Landform near Alpha (380 to 420 m, the Divide about 10 km west, the Drummond Range about 60 km east) |

## Honest limits

- The wattle flowers all year. In the district it flowers from June to August.
- Grass and plants do not move in the wind.
- Distant trees and the far tree line are simple shapes; at the horizon they read as a band.
- The dam is a draped surface, not a dug hole.

## See also

- [Spec 0002: photoreal picture](specs/0002-photoreal-picture.md): budgets and grading views.
- [Spec 0003: site life and safety](specs/0003-site-life-and-safety.md): wildlife and the station homestead.

## Linked from

<!-- backlinks:start -->
- [Docs home](README.md)
<!-- backlinks:end -->
