import * as THREE from 'three';
import { tiles, soften } from './surface.js';

const [bankMap, bedMap] = tiles(['assets/textures/river-bank.jpg', 'assets/textures/river-bed.jpg']);
// Ступени blend: 0 — галька, 1 — глина дна, 2 — глина откоса.
const original = soften(new THREE.MeshLambertMaterial({ map: bankMap, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
  { contrast: 0.9, saturation: 0.8, scales: [0.13, 0.5], low: [0.92, 0.92, 0.9], high: [1.02, 1.02, 1], cells: [5, 1],
    blend: { map: bedMap, cells: [5, 2], groups: [5, 5], scale: [1, 1] } });

// Один и тот же рисунок проходит от дна через урез до края травы.
function coating(scale, cover, patchRange = [0.39, 0.74]) {
  const material = original.clone();
  const bedPebbleCover = new THREE.Vector2(...cover), bedPatchRange = new THREE.Vector2(...patchRange);
  material.customProgramCacheKey = () => original.customProgramCacheKey() + '-sand-and-pebbles';
  material.onBeforeCompile = shader => {
    original.onBeforeCompile(shader);
    shader.uniforms.bedTileScale = { value: scale };
    shader.uniforms.bedPebbleCover = { value: bedPebbleCover };
    shader.uniforms.bedPatchRange = { value: bedPatchRange };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float bedTileScale;
        uniform vec2 bedPebbleCover;
        uniform vec2 bedPatchRange;`)
      .replace('#include <color_fragment>', `
        vec2 bedPoint = vMapUv;
        float bankPatches = 0.72 * softNoise(bedPoint * vec2(0.46, 0.83) + vec2(15.0, 3.0))
          + 0.28 * softNoise(bedPoint * 1.6 + 9.0);
        float stoneShare = mix(bedPebbleCover.x, bedPebbleCover.y, smoothstep(bedPatchRange.x, bedPatchRange.y, bankPatches));
        // Первые пять плиток существующего листа речного дна — только галька.
        vec3 pebble = softTile(blendMap, bedPoint * bedTileScale, 0.0, 5.0, vec2(5.0, 2.0)).rgb;
        pebble = pebble * vec3(1.30, 1.39, 1.50) + vec3(0.058, 0.057, 0.055);
        float sandTone = 0.68 * softNoise(bedPoint * vec2(0.72, 1.15) + 26.0)
          + 0.32 * softNoise(bedPoint * vec2(2.9, 7.7));
        vec3 sand = mix(vec3(0.31, 0.24, 0.16), vec3(0.55, 0.43, 0.28), sandTone);
        // Прозрачность по краю берём из исходной геометрии берега.
        diffuseColor.rgb = mix(sand, pebble, stoneShare);
        #include <color_fragment>`);
  };
  return material;
}

export const RIVER_BED_MATERIALS = {
  original,
  pebbles: coating(1.25, [0.84, 1]),
  cobbles: coating(0.68, [0.48, 0.98]),
  sand: coating(1.05, [0.01, 0.82], [0.64, 0.8]),
};
