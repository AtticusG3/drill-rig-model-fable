#!/usr/bin/env python3
"""Build the site's KTX2 texture sets from CC0 photo-scanned sources.

Authoring tool, run by hand; not part of CI. Needs Python 3 with Pillow and NumPy, and the
KTX-Software `ktx` tool (4.x) on PATH or in KTX_BIN. Sources and licences are listed in
SOURCES below and in docs/textures.md.

    python3 scripts/textures/build_textures.py --cache <download folder> [--out public/textures]

For each set it downloads the 2K source maps (once, into --cache), flattens the large-scale
light so the tile repeat is harder to see, packs the maps the site shader reads, and writes a
desktop tier (1024 px) and a phone tier (512 px):

    <set>-albedo.ktx2   sRGB colour, Basis ETC1S
    <set>-nr.ktx2       linear: R,G normal X,Y (OpenGL, green up the texture's v), B roughness,
                        A ambient occlusion or height. Basis UASTC with RDO and Zstandard

The wear set is packed differently: R paint grime, G rust mask, B scratch and chip height,
A rust luminance. See src/finish/textures.js for how each channel is used.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageFilter

UA = {'User-Agent': 'drill-rig-texture-build'}
PH = 'https://dl.polyhaven.org/file/ph-assets/Textures'

# id: poly haven asset id or ambientCG id; maps: role -> url
SOURCES = {
    'gravel': {
        'title': 'Red Laterite Soil Stones', 'site': 'Poly Haven', 'page': 'https://polyhaven.com/a/red_laterite_soil_stones',
        'authors': 'Amal Kumar', 'licence': 'CC0 1.0', 'size_m': 2.0,
        'maps': {
            'color': f'{PH}/jpg/2k/red_laterite_soil_stones/red_laterite_soil_stones_diff_2k.jpg',
            'normal': f'{PH}/jpg/2k/red_laterite_soil_stones/red_laterite_soil_stones_nor_gl_2k.jpg',
            'rough': f'{PH}/jpg/2k/red_laterite_soil_stones/red_laterite_soil_stones_rough_2k.jpg',
            'ao': f'{PH}/jpg/2k/red_laterite_soil_stones/red_laterite_soil_stones_ao_2k.jpg',
        },
    },
    'earth': {
        'title': 'Red Sand', 'site': 'Poly Haven', 'page': 'https://polyhaven.com/a/red_sand',
        'authors': 'Rohit Seervi', 'licence': 'CC0 1.0', 'size_m': 3.0,
        'maps': {
            'color': f'{PH}/jpg/2k/red_sand/red_sand_diff_2k.jpg',
            'normal': f'{PH}/jpg/2k/red_sand/red_sand_nor_gl_2k.jpg',
            'rough': f'{PH}/jpg/2k/red_sand/red_sand_rough_2k.jpg',
            'ao': f'{PH}/jpg/2k/red_sand/red_sand_ao_2k.jpg',
        },
    },
    'timber': {
        'title': 'Plank Flooring 03', 'site': 'Poly Haven', 'page': 'https://polyhaven.com/a/plank_flooring_03',
        'authors': 'Matterfield (photography), Jenelle van Heerden (processing)', 'licence': 'CC0 1.0', 'size_m': 2.25,
        'maps': {
            'color': f'{PH}/jpg/2k/plank_flooring_03/plank_flooring_03_diff_2k.jpg',
            'normal': f'{PH}/jpg/2k/plank_flooring_03/plank_flooring_03_nor_gl_2k.jpg',
            'rough': f'{PH}/jpg/2k/plank_flooring_03/plank_flooring_03_rough_2k.jpg',
            'ao': f'{PH}/jpg/2k/plank_flooring_03/plank_flooring_03_ao_2k.jpg',
        },
    },
    'plate': {
        'title': 'Diamond Plate 009', 'site': 'ambientCG', 'page': 'https://ambientcg.com/a/DiamondPlate009',
        'authors': 'ambientCG', 'licence': 'CC0 1.0', 'size_m': 1.0,
        'zip': 'https://ambientcg.com/get?file=DiamondPlate009_2K-JPG.zip',
        'maps': {
            'color': 'DiamondPlate009_2K-JPG_Color.jpg',
            'normal': 'DiamondPlate009_2K-JPG_NormalGL.jpg',
            'rough': 'DiamondPlate009_2K-JPG_Roughness.jpg',
            'ao': 'DiamondPlate009_2K-JPG_AmbientOcclusion.jpg',
        },
    },
    'paint': {
        'title': 'Green Metal Rust', 'site': 'Poly Haven', 'page': 'https://polyhaven.com/a/green_metal_rust',
        'authors': 'Rob Tuytel', 'licence': 'CC0 1.0', 'size_m': 1.0,
        'maps': {
            'color': f'{PH}/jpg/2k/green_metal_rust/green_metal_rust_diff_2k.jpg',
            'rough': f'{PH}/jpg/2k/green_metal_rust/green_metal_rust_rough_2k.jpg',
            'disp': f'{PH}/png/2k/green_metal_rust/green_metal_rust_disp_2k.png',
        },
    },
    'rust': {
        'title': 'Rust Coarse 01', 'site': 'Poly Haven', 'page': 'https://polyhaven.com/a/rust_coarse_01',
        'authors': 'Dimitrios Savva (photography), Rico Cilliers (processing)', 'licence': 'CC0 1.0', 'size_m': 2.2,
        'maps': {
            'color': f'{PH}/jpg/2k/rust_coarse_01/rust_coarse_01_diff_2k.jpg',
        },
    },
}

TIERS = {'desktop': 1024, 'phone': 512}


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path + '.part', 'wb') as f:
        shutil.copyfileobj(r, f)
    os.replace(path + '.part', path)
    return path


def load_maps(name, spec, cache):
    out = {}
    if 'zip' in spec:
        import zipfile
        z = fetch(spec['zip'], os.path.join(cache, name, 'source.zip'))
        with zipfile.ZipFile(z) as zf:
            for role, member in spec['maps'].items():
                p = os.path.join(cache, name, member)
                if not os.path.exists(p):
                    zf.extract(member, os.path.join(cache, name))
                out[role] = Image.open(p)
    else:
        for role, url in spec['maps'].items():
            p = fetch(url, os.path.join(cache, name, os.path.basename(url)))
            out[role] = Image.open(p)
    return out


def f32(img, mode):
    a = np.asarray(img.convert(mode), dtype=np.float32)
    if img.mode in ('I;16', 'I') and mode == 'F':
        a = np.asarray(img, dtype=np.float32) / 65535.0
    elif mode != 'F':
        a = a / 255.0
    return a


def gray(img):
    if img.mode in ('I;16', 'I;16B', 'I'):
        return np.asarray(img, dtype=np.float32) / 65535.0
    return np.asarray(img.convert('L'), dtype=np.float32) / 255.0


def blur(a, radius):
    """Wrap-around box blur (three passes, close to a Gaussian), so tiling stays seamless."""
    r = int(radius)
    if r < 1:
        return a
    out = a
    for _ in range(3):
        for axis in (0, 1):
            c = np.cumsum(np.concatenate([out.take(range(-r - 1, 0), axis=axis), out, out.take(range(0, r), axis=axis)], axis=axis), axis=axis, dtype=np.float64)
            n = out.shape[axis]
            hi = c.take(range(2 * r + 1, 2 * r + 1 + n), axis=axis)
            lo = c.take(range(0, n), axis=axis)
            out = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return out


def flatten(rgb, radius, amount):
    """Divide out large-scale light and colour drift (keeps the mean), which hides the tile repeat."""
    lum = rgb.mean(axis=2)
    low = blur(lum, radius)
    gain = (lum.mean() / np.maximum(low, 1e-3)) ** amount
    return np.clip(rgb * gain[..., None], 0, 1)


def tileable(rgb):
    """Make a scan that does not tile cleanly seamless: cross-fade it with a half-offset copy of
    itself, weighted so the offset copy covers the original's edges."""
    h, w = rgb.shape[:2]
    y = np.abs(np.linspace(-1, 1, h, dtype=np.float32))
    x = np.abs(np.linspace(-1, 1, w, dtype=np.float32))
    edge = np.clip((np.maximum(y[:, None], x[None, :]) - 0.6) / 0.35, 0, 1)
    wgt = (edge * edge * (3 - 2 * edge))[..., None]
    shifted = np.roll(np.roll(rgb, h // 2, axis=0), w // 2, axis=1)
    return rgb * (1 - wgt) + shifted * wgt


def resize(a, size):
    """Resize a float array (H, W) or (H, W, C) in 0..1 with Lanczos."""
    if a.ndim == 2:
        return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 65535).astype(np.uint16)).resize((size, size), Image.LANCZOS), dtype=np.float32) / 65535
    ch = [resize(a[..., i], size) for i in range(a.shape[2])]
    return np.stack(ch, axis=2)


def to_png(a, path):
    u8 = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(u8, 'RGBA' if u8.shape[2] == 4 else 'RGB').save(path)


def ktx(args):
    exe = os.environ.get('KTX_BIN', 'ktx')
    subprocess.run([exe, 'create', *args], check=True)


def encode(png, out, kind):
    if kind == 'srgb':
        ktx(['--format', 'R8G8B8A8_SRGB', '--encode', 'basis-lz', '--clevel', '2', '--qlevel', '160', '--generate-mipmap', png, out])
    else:
        ktx(['--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', '2.0', '--zstd', '19', '--generate-mipmap', png, out])


def build_surface(m):
    """Albedo RGB and a normal, roughness and occlusion pack for ground and plate sets."""
    col = f32(m['color'], 'RGB')
    col = flatten(col, col.shape[0] / 6, 0.85)
    nrm = f32(m['normal'], 'RGB')
    rough = gray(m['rough'])
    ao = gray(m['ao']) if 'ao' in m else np.ones_like(rough)
    alb = np.dstack([col, np.ones_like(rough)])
    nr = np.dstack([nrm[..., 0], nrm[..., 1], rough, ao])
    return alb, nr


def build_wear(paint, rust):
    """Wear pack from the painted steel scan: grime, rust mask, chip height, and rust luminance."""
    col = f32(paint['color'], 'RGB')
    r, g, b = col[..., 0], col[..., 1], col[..., 2]
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    # rust shows where red rises above green, measured against the paint's own median hue so the
    # few rusty pixels of the scan map to 0..1; a wide blur then spreads each spot into a patch
    d = r - g
    d0, d1 = np.percentile(d, 90), np.percentile(d, 99.7)
    rust_mask = np.clip((d - d0) / max(d1 - d0, 1e-3), 0, 1)
    rust_mask = np.clip(blur(rust_mask, 2) * 0.6 + blur(rust_mask, 10) * 4.0, 0, 1)
    grime = np.clip(0.5 + (lum - blur(lum, col.shape[0] / 8)) * 2.2, 0, 1)
    disp = gray(paint['disp'])
    height = np.clip(0.5 + (disp - blur(disp, col.shape[0] / 10)) * 3.0, 0, 1)
    rc = tileable(f32(rust['color'], 'RGB'))
    rc = flatten(rc, rc.shape[0] / 5, 0.9)
    rl = 0.2126 * rc[..., 0] + 0.7152 * rc[..., 1] + 0.0722 * rc[..., 2]
    rl = np.clip(0.5 + (rl - rl.mean()) * 1.8, 0, 1)
    rl = np.asarray(Image.fromarray((rl * 65535).astype(np.uint16)).resize(grime.shape[::-1], Image.LANCZOS), dtype=np.float32) / 65535
    return np.dstack([grime, rust_mask, height, rl]), np.dstack([rc, np.ones(rc.shape[:2], np.float32)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--out', default='public/textures')
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    only = set(filter(None, a.only.split(',')))
    tmp = os.path.join(a.cache, 'png')
    os.makedirs(tmp, exist_ok=True)
    maps = {k: load_maps(k, v, a.cache) for k, v in SOURCES.items() if not only or k in only or (k in ('paint', 'rust') and 'wear' in only)}
    outputs = {}
    for name in ['gravel', 'earth', 'timber', 'plate']:
        if name not in maps:
            continue
        alb, nr = build_surface(maps[name])
        outputs[name] = {'albedo': (alb, 'srgb'), 'nr': (nr, 'linear')}
    if 'paint' in maps and 'rust' in maps:
        wear, _ = build_wear(maps['paint'], maps['rust'])
        outputs['wear'] = {'pack': (wear, 'linear')}
    for tier, size in TIERS.items():
        d = os.path.join(a.out, tier)
        os.makedirs(d, exist_ok=True)
        for name, layers in outputs.items():
            for layer, (arr, kind) in layers.items():
                png = os.path.join(tmp, f'{tier}-{name}-{layer}.png')
                to_png(resize(arr, size), png)
                out = os.path.join(d, f'{name}-{layer}.ktx2')
                encode(png, out, kind)
                print(f'{out} {os.path.getsize(out)} bytes', flush=True)
    with open(os.path.join(a.out, 'sources.json'), 'w') as f:
        json.dump({k: {kk: vv for kk, vv in v.items() if kk != 'maps' and kk != 'zip'} for k, v in SOURCES.items()}, f, indent=1)
        f.write('\n')


if __name__ == '__main__':
    sys.exit(main())
