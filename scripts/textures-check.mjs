// Finish texture asset and uniform regression check (no browser needed).
// Verifies that unused earth-nr.ktx2 is absent from both loader and public/textures,
// while earthAlbedo and all other active finish textures remain intact.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FINISH_TEXTURES, SET_MEANS } from '../src/finish/textures.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });

check(
  'earthAlbedo uniform exists',
  FINISH_TEXTURES.earthAlbedo && FINISH_TEXTURES.earthAlbedo.value,
  FINISH_TEXTURES.earthAlbedo ? 'present with placeholder DataTexture' : 'missing',
);

check(
  'earthNr uniform is undefined',
  FINISH_TEXTURES.earthNr === undefined && SET_MEANS.earth.nr === undefined,
  `FINISH_TEXTURES.earthNr=${FINISH_TEXTURES.earthNr}, SET_MEANS.earth.nr=${SET_MEANS.earth.nr}`,
);

const expectedUniforms = [
  'gravelAlbedo', 'gravelNr',
  'earthAlbedo',
  'timberAlbedo', 'timberNr',
  'plateAlbedo', 'plateNr',
  'wear', 'noise',
];
const missingUniforms = expectedUniforms.filter((k) => !(FINISH_TEXTURES[k] && FINISH_TEXTURES[k].value));
check(
  'all active finish texture uniforms exist',
  missingUniforms.length === 0,
  missingUniforms.length ? `missing: ${missingUniforms.join(', ')}` : `${expectedUniforms.length} uniforms present`,
);

const expectedFiles = [
  'gravel-albedo.ktx2', 'gravel-nr.ktx2',
  'earth-albedo.ktx2',
  'timber-albedo.ktx2', 'timber-nr.ktx2',
  'plate-albedo.ktx2', 'plate-nr.ktx2',
  'wear-pack.ktx2',
];

for (const tier of ['desktop', 'phone']) {
  const dir = path.join(root, 'public', 'textures', tier);
  const earthNrPath = path.join(dir, 'earth-nr.ktx2');
  check(
    `no ${tier}/earth-nr.ktx2 asset`,
    !fs.existsSync(earthNrPath),
    fs.existsSync(earthNrPath) ? `${earthNrPath} still exists` : 'absent',
  );
  const missingFiles = expectedFiles.filter((f) => !fs.existsSync(path.join(dir, f)));
  check(
    `all active ${tier} KTX2 assets exist`,
    missingFiles.length === 0,
    missingFiles.length ? `missing: ${missingFiles.join(', ')}` : `${expectedFiles.length} files present`,
  );
}

let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name} — ${r.detail}`);
}
console.log(`\n${results.length - failed}/${results.length} texture checks passed`);
process.exit(failed ? 1 : 0);
