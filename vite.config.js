import { defineConfig } from 'vite';

/**
 * Emit preload hints in the built index.html for the dynamically imported KTX2
 * loader chunk and the Basis transcoder files (JS + WASM), so the browser
 * fetches them in parallel with the entry bundle instead of waiting for JS
 * execution to discover them.
 */
function preloadKtx2Decoder() {
  let base = '/';
  return {
    name: 'preload-ktx2-decoder',
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        const tags = [];
        for (const item of Object.values(ctx.bundle)) {
          if (item.type === 'chunk' && item.facadeModuleId && item.facadeModuleId.endsWith('/src/finish/ktx2.js')) {
            tags.push({
              tag: 'link',
              attrs: { rel: 'modulepreload', crossorigin: true, href: `${base}${item.fileName}` },
              injectTo: 'head',
            });
          } else if (item.type === 'asset' && /basis_transcoder.*\.(js|wasm)$/.test(item.fileName)) {
            tags.push({
              tag: 'link',
              attrs: { rel: 'preload', href: `${base}${item.fileName}`, as: 'fetch', crossorigin: true },
              injectTo: 'head',
            });
          }
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  plugins: [preloadKtx2Decoder()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/') || id.includes('\\node_modules\\three\\')) {
            return 'vendor-three';
          }
        },
      },
    },
  },
});
