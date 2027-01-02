import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { mulberry32 } from './site/terrain.js';

const NOOP = () => {};

/** Seeded 64x64 RGBA noise texture so GTAO Poisson denoise is deterministic across reloads (S4-09). */
function makeSeededNoiseTexture(size = 64, seed = 5201) {
  const rnd = mulberry32(seed);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rnd() * 256);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.name = 'GTAOPass.seededPdNoise';
  tex.needsUpdate = true;
  return tex;
}

/**
 * Use RGBA8 render targets for SMAA edge/weight buffers (values are in [0, 1]).
 * Halves SMAA render-target VRAM on desktop and phone with identical edge quality.
 */
function useByteSmaaTargets(smaaPass, width, height) {
  const opts = { depthBuffer: false, type: THREE.UnsignedByteType };
  const edgesRT = new THREE.WebGLRenderTarget(width, height, opts);
  edgesRT.texture.name = 'SMAAPass.edges';
  const weightsRT = new THREE.WebGLRenderTarget(width, height, opts);
  weightsRT.texture.name = 'SMAAPass.weights';
  smaaPass.edgesRT.dispose();
  smaaPass.weightsRT.dispose();
  smaaPass.edgesRT = edgesRT;
  smaaPass.weightsRT = weightsRT;
  smaaPass.uniformsWeights.tDiffuse.value = edgesRT.texture;
  smaaPass.uniformsBlend.tDiffuse.value = weightsRT.texture;
}

/**
 * Tiered built-in Three.js post-processing pipeline (Spec 0002 items 3, 6, 8):
 *   Desktop: RenderPass -> half-res GTAOPass -> night-gated UnrealBloomPass -> OutputPass -> SMAAPass
 *   Phone:   RenderPass -> half-res night-gated UnrealBloomPass -> OutputPass -> SMAAPass
 */
export function createPostProcessing({ renderer, scene, camera, isTouch = false, dayNight = null }) {
  const size = renderer.getSize(new THREE.Vector2());
  const pixelRatio = renderer.getPixelRatio();
  const effW = Math.max(1, Math.round(size.width * pixelRatio));
  const effH = Math.max(1, Math.round(size.height * pixelRatio));

  const renderTarget = new THREE.WebGLRenderTarget(effW, effH, { type: THREE.HalfFloatType });
  renderTarget.texture.name = 'EffectComposer.rt1';
  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(size.width, size.height);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  let gtaoPass = null;
  if (!isTouch) {
    const halfW = Math.max(1, Math.round(effW * 0.5));
    const halfH = Math.max(1, Math.round(effH * 0.5));
    gtaoPass = new GTAOPass(scene, camera, halfW, halfH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.85;
    gtaoPass.updateGtaoMaterial({
      radius: 0.75,
      distanceExponent: 1.8,
      thickness: 1.2,
      scale: 1.15,
      samples: 12,
      distanceFallOff: 1.0,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      radiusExponent: 2,
      rings: 2,
      samples: 12,
    });

    // Replace unseeded SimplexNoise texture with a seeded DataTexture for deterministic renders
    const seededNoise = makeSeededNoiseTexture(64, 5201);
    gtaoPass.pdNoiseTexture.dispose();
    gtaoPass.pdNoiseTexture = seededNoise;
    gtaoPass.pdMaterial.uniforms.tNoise.value = seededNoise;

    // Keep GTAO at half resolution whenever EffectComposer resizes
    const origGtaoSetSize = gtaoPass.setSize.bind(gtaoPass);
    gtaoPass.setSize = (w, h) => {
      origGtaoSetSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
    };

    // Skip redundant shadow map pass and world-matrix traversal during normal/depth GBuffer render
    const origRenderOverride = gtaoPass.renderOverride.bind(gtaoPass);
    gtaoPass.renderOverride = (r, overrideMaterial, target, clearColor, clearAlpha) => {
      const prevShadowAuto = r.shadowMap.autoUpdate;
      const prevShadowNeeds = r.shadowMap.needsUpdate;
      const prevMatrixAuto = scene.matrixWorldAutoUpdate;
      const prevOnBefore = scene.onBeforeRender;
      r.shadowMap.autoUpdate = false;
      r.shadowMap.needsUpdate = false;
      scene.matrixWorldAutoUpdate = false;
      scene.onBeforeRender = NOOP;
      try {
        origRenderOverride(r, overrideMaterial, target, clearColor, clearAlpha);
      } finally {
        r.shadowMap.autoUpdate = prevShadowAuto;
        r.shadowMap.needsUpdate = prevShadowNeeds;
        scene.matrixWorldAutoUpdate = prevMatrixAuto;
        scene.onBeforeRender = prevOnBefore;
      }
    };

    composer.addPass(gtaoPass);
  }

  // UnrealBloomPass internally allocates its bright/mip buffers at half resolution (width/2, height/2).
  // Threshold > 1.0 ensures daytime sunlit highlights never bloom; enabled is gated on night lights.
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(effW, effH), 0, 0.38, 1.25);
  bloomPass.enabled = false;
  composer.addPass(bloomPass);

  // OutputPass syncs automatically with renderer.toneMapping, toneMappingExposure, and outputColorSpace
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // SMAA post-process anti-aliasing runs after OutputPass in display space
  const smaaPass = new SMAAPass(effW, effH);
  useByteSmaaTargets(smaaPass, effW, effH);
  composer.addPass(smaaPass);

  function render(dt) {
    const lights = dayNight ? dayNight.state.lights : 0;
    if (lights > 0.01) {
      bloomPass.enabled = true;
      bloomPass.strength = 0.32 * lights;
    } else {
      bloomPass.enabled = false;
      bloomPass.strength = 0;
    }
    composer.render(dt);
  }

  function setSize(width, height, nextPixelRatio = renderer.getPixelRatio()) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    composer.setPixelRatio(nextPixelRatio);
    composer.setSize(w, h);
  }

  function dispose() {
    composer.dispose();
    if (gtaoPass) {
      gtaoPass.dispose();
      gtaoPass.gtaoMaterial.dispose();
      gtaoPass.blendMaterial.dispose();
      gtaoPass.depthTexture.dispose();
    }
    bloomPass.dispose();
    outputPass.dispose();
    smaaPass.edgesRT.dispose();
    smaaPass.weightsRT.dispose();
    smaaPass.areaTexture.dispose();
    smaaPass.searchTexture.dispose();
    smaaPass.materialEdges.dispose();
    smaaPass.materialWeights.dispose();
    smaaPass.materialBlend.dispose();
    smaaPass.fsQuad.dispose();
  }

  return {
    composer,
    render,
    setSize,
    dispose,
    passes: { renderPass, gtaoPass, bloomPass, outputPass, smaaPass },
  };
}
