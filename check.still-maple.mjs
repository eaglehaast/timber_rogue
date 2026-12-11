import assert from 'node:assert/strict';
import * as THREE from 'three';
import { glueMaple, mergeStillLeaves } from './src/still-maple.js';
import { GUST_GLSL } from './src/wind.js';

function leaves(x) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 0, 1, 1, 0, 0, 2, 0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  geometry.setAttribute('pivot', new THREE.Float32BufferAttribute([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1], 4));
  geometry.setIndex([0, 1, 2]);
  return { geometry, base: new THREE.Vector3(x, 2, -x), arm: 5 + x };
}

const source = new THREE.MeshLambertMaterial();
source.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + GUST_GLSL);
};
const entries = [leaves(3), leaves(8)];
const mesh = mergeStillLeaves(entries, source);
assert.equal(mesh.geometry.attributes.position.count, 6);
assert.deepEqual(Array.from(mesh.geometry.attributes.position.array.slice(0, 9)), [3, 3, -3, 4, 3, -3, 3, 4, -3]);
assert.deepEqual(Array.from(mesh.geometry.attributes.pivot.array.slice(0, 12)), [3, 3, -3, 1, 3, 3, -3, 1, 3, 3, -3, 1]);
assert.deepEqual(Array.from(mesh.geometry.attributes.swayBase.array), [3, -3, 3, -3, 3, -3, 8, -8, 8, -8, 8, -8]);
assert.deepEqual(Array.from(mesh.geometry.attributes.swayArm.array), [8, 8, 8, 13, 13, 13]);
assert.deepEqual(Array.from(mesh.geometry.index.array), [0, 1, 2, 3, 4, 5]);
assert.equal(mesh.castShadow, false);
assert.equal(mesh.receiveShadow, true);
assert.match(mesh.material.customProgramCacheKey(), /-still-merged$/);
assert.throws(() => mergeStillLeaves([], source), /at least one|хотя бы один/);

const compile = material => {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  material.onBeforeCompile(shader);
  assert.equal((shader.vertexShader.match(/uniform vec2 windDir;/g) ?? []).length, 1, 'параметры ветра объявляются один раз');
  assert.equal((shader.vertexShader.match(/vec3 swayTurn\(/g) ?? []).length, 1, 'качание склейки добавляется один раз');
  return shader;
};
compile(mesh.material);
const bark = new THREE.MeshLambertMaterial();
const barkGeometry = entries[0].geometry;
for (let cycle = 0; cycle < 5; cycle++) {
  const tree = glueMaple(barkGeometry, new THREE.Vector3(cycle + 3, 0, cycle + 5), cycle + 6, bark);
  const shader = compile(tree.material);
  assert.match(tree.material.customProgramCacheKey(), /-still$/);
  assert.deepEqual(shader.uniforms.swayBase.value.toArray(), [cycle + 3, cycle + 5]);
  assert.equal(shader.uniforms.swayArm.value, cycle + 6);
}

for (const entry of entries) entry.geometry.dispose();
for (const material of [source, bark, mesh.material]) material.dispose();
mesh.geometry.dispose();
console.log('Дальняя листва клёнов объединена; кора сохраняет качание без дублирования шейдера');
