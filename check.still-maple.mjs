import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeStillLeaves } from './src/still-maple.js';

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
const mesh = mergeStillLeaves([leaves(3), leaves(8)], source);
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
console.log('Дальняя листва клёнов объединена с отдельными точками качания и тенями');
