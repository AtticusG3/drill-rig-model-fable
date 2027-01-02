// Shared headless DOM and 2D Canvas stub for Node verification scripts.
// Install before dynamic `await import(...)` of scene/view modules that touch document or window.

/**
 * Attach minimal `globalThis.document` and `globalThis.window` stubs when missing
 * (or unconditionally when `overwrite` is true).
 */
export function installDomStub({ innerWidth = 1600, innerHeight = 900, overwrite = false } = {}) {
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'getImageData' || k === 'createImageData') {
        return (x, y, w, h) => ({ data: new Uint8ClampedArray((w ?? x) * (h ?? y) * 4) });
      }
      if (k === 'createLinearGradient' || k === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      if (k === 'measureText') return () => ({ width: 10 });
      return k in t ? t[k] : () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });

  function makeEl(tag) {
    return {
      tagName: tag,
      style: {},
      className: '',
      textContent: '',
      innerHTML: '',
      children: [],
      width: 0,
      height: 0,
      getContext() { return ctx; },
      appendChild(c) { this.children.push(c); return c; },
      append(...c) { this.children.push(...c); },
      addEventListener() {},
      setAttribute() {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    };
  }

  if (overwrite || !globalThis.document) {
    globalThis.document = {
      createElement: makeEl,
      createElementNS: (ns, tag) => makeEl(tag),
      getElementById: makeEl,
      body: makeEl('body'),
      createTextNode: (text) => ({ text }),
    };
  }

  if (overwrite || !globalThis.window) {
    globalThis.window = {
      innerWidth,
      innerHeight,
      devicePixelRatio: 1,
      addEventListener() {},
    };
  }

  return { document: globalThis.document, window: globalThis.window };
}
