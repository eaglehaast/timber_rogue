import assert from 'node:assert/strict';
import * as THREE from 'three';
import { glueMaple, stillMaterials } from './src/still-maple.js';
import { GUST_GLSL } from './src/wind.js';

const bark = new THREE.MeshLambertMaterial(), leaf = new THREE.MeshLambertMaterial();
leaf.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + GUST_GLSL);
};
const materials = stillMaterials(bark, leaf), geometry = new THREE.BoxGeometry();
const first = glueMaple([geometry, geometry], new THREE.Vector3(1, 0, 2), 4, materials);
const compile = material => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  material.onBeforeCompile(shader);
  assert.equal((shader.vertexShader.match(/uniform vec2 windDir;/g) ?? []).length, 1, 'параметры ветра объявляются один раз');
  assert.equal((shader.vertexShader.match(/vec3 swayTurn\(/g) ?? []).length, 1, 'качание склейки добавляется один раз');
  return shader;
};
const shaders = first.map(mesh => compile(mesh.material));
const keys = first.map(mesh => mesh.material.customProgramCacheKey());
for (let cycle = 0; cycle < 5; cycle++) {
  const meshes = glueMaple([geometry, geometry], new THREE.Vector3(cycle + 3, 0, cycle + 5), cycle + 6, materials);
  meshes.forEach((mesh, index) => {
    compile(mesh.material);
    assert.equal(mesh.material.customProgramCacheKey(), keys[index], 'повторная склейка не меняет программу материала');
    assert.deepEqual(shaders[index].uniforms.swayBase.value.toArray(), [cycle + 3, cycle + 5], 'уже собранная программа получает новое положение дерева');
    assert.equal(shaders[index].uniforms.swayArm.value, cycle + 6, 'уже собранная программа получает новое плечо качания');
  });
}
for (const material of [bark, leaf, materials.bark, materials.leaf]) material.dispose();
geometry.dispose();
console.log('Повторная склейка клёна не дублирует код ветра и обновляет параметры качания');
