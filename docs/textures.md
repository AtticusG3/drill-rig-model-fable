[Docs home](README.md) › Textures

# Textures

> **Type:** Reference · **Audience:** developers and agents · **Last reviewed:** 2026-12-28 · **Owner:** @kevyn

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
| `<set>-nr.ktx2` | R, G: normal X and Y (OpenGL convention). B: roughness. A: occlusion | Basis UASTC, RDO, Zstandard |
| `wear-pack.ktx2` | R: grime. G: rust mask. B: chip height. A: rust tone | Basis UASTC, RDO, Zstandard |

The Basis transcoder that ships with three.js (`three/examples/jsm/libs/basis/`) is bundled by Vite. The repo keeps no copy of it.

## Rebuilding

The KTX2 files are built from the sources by `scripts/textures/build_textures.py`. You need Python 3 with Pillow and NumPy, and KTX-Software 4.x. The Linux release tarball runs without root: unpack it and point `KTX_BIN` at `bin/ktx`, with its `lib/` on `LD_LIBRARY_PATH`.

```sh
python3 scripts/textures/build_textures.py --cache <download folder> --out public/textures
```

The script downloads the 2K sources once into the cache folder and writes both tiers. If you change a set's colour, also update `SET_MEANS` in `src/finish/textures.js`, which holds the mean of each set. The shader uses those means to tint each set to the site's colours, and they also fill the flat placeholders shown before the files load.

## Budgets

These are the spec 0002 limits, measured on the built files.

| | Desktop | Phone | Limit |
|---|---|---|---|
| Texture download, with the Basis transcoder (wasm 527 kB, js 58 kB) | 6.52 MB + 0.59 MB = 7.11 MB | 1.69 MB + 0.59 MB = 2.28 MB | 8 MB and 3 MB |

## See also

- [Spec 0002: photoreal picture](specs/0002-photoreal-picture.md): budgets and pass criteria.

## Linked from

<!-- backlinks:start -->
- [Docs home](README.md)
<!-- backlinks:end -->
