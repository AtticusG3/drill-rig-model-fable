[Docs home](README.md) › Textures

# Textures

> **Type:** Reference · **Audience:** developers and agents · **Last reviewed:** 2027-01-01 · **Owner:** @kevyn

The site uses six photo-scanned texture sets, all under the CC0 1.0 public domain dedication. Rig geometry stays in code. The textures give the pad, the red earth, the rig mats and the deck plate their surfaces, and the wear pack gives every painted part its chips, rust and grime.

## Sets

| Set | Used for | Source | Authors | Licence | Tile |
|---|---|---|---|---|---|
| `gravel` | Pad gravel | [Red Laterite Soil Stones](https://polyhaven.com/a/red_laterite_soil_stones), Poly Haven | Amal Kumar | CC0 1.0 | 2 m and 2.9 m, blended |
| `earth` | Red earth at the pad edge | [Red Sand](https://polyhaven.com/a/red_sand), Poly Haven | Rohit Seervi | CC0 1.0 | 3 m and 4.3 m, blended |
| `timber` | Rig mats | [Plank Flooring 03](https://polyhaven.com/a/plank_flooring_03), Poly Haven | Matterfield (photography), Jenelle van Heerden (processing) | CC0 1.0 | 2.25 m |
| `plate` | Drill floor and walkway deck plate | [Diamond Plate 009](https://ambientcg.com/a/DiamondPlate009), ambientCG | ambientCG | CC0 1.0 | 1 m |
| `wear` (paint part) | Painted steel: grime, rust spots, chip height | [Green Metal Rust](https://polyhaven.com/a/green_metal_rust), Poly Haven | Rob Tuytel | CC0 1.0 | 1 m |
| `wear` (rust part) | Rusty steel: rust tone | [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01), Poly Haven | Dimitrios Savva (photography), Rico Cilliers (processing) | CC0 1.0 | 1 m |

Licence terms: [Poly Haven licence](https://polyhaven.com/license), [ambientCG licence](https://docs.ambientcg.com/license/). Both are CC0 1.0. Credit is not required, but it is given here anyway. `public/textures/sources.json` holds the same list in a form a script can read.

No texture comes from Google imagery, and none carries a logo, a real company name or text.

## Files

`public/textures/desktop/` holds 1024 px textures and `public/textures/phone/` holds 512 px textures. Phones (coarse pointer) load the phone tier.

| File | Contents | Encoding |
|---|---|---|
| `<set>-albedo.ktx2` | sRGB colour, with large-scale light flattened so the repeat is harder to see | Basis ETC1S |
| `<set>-nr.ktx2` | R, G: normal X and Y (OpenGL convention). B: roughness. A: occlusion. Omitted for `earth`, which ships only `earth-albedo.ktx2` | Basis UASTC, RDO, Zstandard |
| `wear-pack.ktx2` | R: grime. G: rust mask. B: chip height. A: rust tone | Basis UASTC, RDO, Zstandard |

The Basis transcoder that ships with three.js (`three/examples/jsm/libs/basis/`) is bundled by Vite. The repo keeps no copy of it.

## Rebuilding

The KTX2 files are built from the sources by `scripts/textures/build_textures.py`. You need Python 3 with Pillow and NumPy, and KTX-Software 4.x. The Linux release tarball runs without root: unpack it and point `KTX_BIN` at `bin/ktx`, with its `lib/` on `LD_LIBRARY_PATH`.

```sh
python3 scripts/textures/build_textures.py --cache <download folder> --out public/textures
```

The script downloads the 2K sources once into the cache folder and writes both tiers. If you change a set's colour, also update `SET_MEANS` in `src/finish/textures.js`, which holds the mean of each set. The shader uses those means to tint each set to the site's colours, and they also fill the flat placeholders shown before the files load.

## Dirt and fluids

The textures carry no dirt themselves. `src/finish/shader.js` adds it in one shader patch shared by every finished material, and `src/finish/padMask.js` bakes where the pad is worn or stained into a small seeded data texture.

The patterns come from a 256 x 256 seeded value-noise table made in code (`src/finish/textures.js`, nothing to download), read with one filtered fetch where the first version hashed eight corners. The pad and its edge bank compile as their own shader program, and the other parts leave the pad's code out; terms are skipped outside the zones where they show. Anisotropic filtering is 4 on the colour sets, 2 on the normal sets and 1 on the wear pack (2, 1 and 1 on phones). Phones also get a lighter variant: one sample where desktops blend two, one noise octave where desktops use two, and no worn edges or crisp floor-kit rust.

| Layer | Where | Look |
|---|---|---|
| Red dust | A band up to about 1.7 m on everything that stands on the ground, with a top edge that wanders over metres. Lighter on top faces. A thin coat everywhere else | Matt, lighter than dark paint |
| Faded paint | Patches a few metres across, strongest on faces turned to the sky | Chalky, warm |
| Worn paint | Box edges and knocks | Chips to steel or rust, rubbed lighter edges |
| Rust | Spots, thin streaks and broad runs down vertical faces | Matt orange-brown |
| Drilling mud | The drill floor round the rotary, down the substructure, on the mats round it and a few metres past them, along the catwalk and flowline, at the shakers and past their skid, mud tanks and sump | Red clay slurry, a deep saturated red-brown with a darker, wetter core and a pale dried rim, satin. On the drill floor a satin coat of fresh red clay with a ragged edge and small sharp splash spots |
| Drill floor wear | Worn paths from both stairs, the V-door and the driller's side to the rotary, and round it, with patches of dark grime on the deck between them | Raised lugs of the deck plate rubbed to bare steel (the whole plate once a pixel covers several lugs), dried mud trodden along the paths; brown-black grime worked into the plate off them |
| Floor grease | Rotary housing, drawworks drum ends, bearings and skid, iron roughneck carriage and track, the leg boots, and the deck round them and round the foot of each mast leg | Black and glossy, low down on the machines only |
| Floor kit rust | Painted boxes and skids at least 0.3 m across standing on the drill floor | Crisp rust at the foot, out of chipped edges and corners, and narrow tears down the faces. Handrails, posts and small parts are left out |
| Oil | Under the pumps and generators and a metre or two past their skids, a service patch at each generator's engine end, the fuel bund, power house and drawworks, plus older stains | A warm black satin core in a ring of soaked, dark chocolate dust |
| Grease | Wire rope, top drive rails, crown and block sheaves, tool joint threads | Dark, glossy |
| Mast | The white mast paint over its whole height, heavier on the lower bays and patchy bay by bay; runs under the crown sheaves and the top bays below the crown; both guide rails; members round the well centre lane and the V-door face below the racking board; the bottom two metres of each leg | A dusty warm grey film and narrow grime runs from the nodes, rust runs below every ring joint, red dust on top of every horizontal member, black grease and rust on the top bays, grease runs and a greasy band down the rails, black grime where the block and pipe rub, red mud splashed up the foot of the legs. Only light, unsaturated paint takes the film, so the yellow top drive, racking board rails and signs stay clean |

## Budgets

These are the spec 0002 limits, measured on the built files.

| | Desktop | Phone | Limit |
|---|---|---|---|
| Texture download, with the Basis transcoder (wasm 527 kB, js 58 kB) | 5.15 MB + 0.59 MB = 5.74 MB | 1.32 MB + 0.59 MB = 1.91 MB | 8 MB and 3 MB |

## See also

- [Spec 0002: photoreal picture](specs/0002-photoreal-picture.md): budgets and pass criteria.

## Linked from

<!-- backlinks:start -->
- [Docs home](README.md)
<!-- backlinks:end -->
