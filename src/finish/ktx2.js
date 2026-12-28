import { LoadingManager } from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import transcoderJs from 'three/examples/jsm/libs/basis/basis_transcoder.js?url';
import transcoderWasm from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';

/*
 * KTX2 loader for the site textures (stage 5). Loaded on demand by src/finish/textures.js, so the
 * Node checks never import it. The Basis transcoder that ships with three.js is bundled by Vite;
 * a URL modifier points the loader at the bundled files, so no copy of them is kept in the repo.
 */
export function makeKtx2Loader(renderer, workers) {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.endsWith('basis_transcoder.js')) return transcoderJs;
    if (url.endsWith('basis_transcoder.wasm')) return transcoderWasm;
    return url;
  });
  return new KTX2Loader(manager).setTranscoderPath('').setWorkerLimit(workers).detectSupport(renderer);
}
