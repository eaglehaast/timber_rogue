import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeGroupedBatch } from './src/crown-study.js';
import { blow, stepWind } from './src/wind.js';

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
geometry.setIndex([0]);
const material = new THREE.MeshBasicMaterial();
const depth = new THREE.MeshDepthMaterial();
function source(models, positions) {
  const shape = geometry.clone();
  shape.setAttribute('shootModel', new THREE.InstancedBufferAttribute(new Uint8Array(models), 1));
  const mesh = new THREE.InstancedMesh(shape, material, positions.length);
  positions.forEach(([x, y, z], index) => mesh.setMatrixAt(index, new THREE.Matrix4().makeTranslation(x, y, z)));
  return mesh;
}

const left = new THREE.Group(), right = new THREE.Group();
left.position.set(2, 0, 0);
right.position.set(0, 4, 0);
const first = source([1, 3], [[1, 0, 0], [2, 0, 0]]);
const second = source([2], [[0, 0, 5]]);
left.add(first);
right.add(second);

const root = new THREE.Group(), bend = new THREE.Group(), crown = new THREE.Group();
root.position.set(5, 0, 0);
bend.position.set(0, 2, 0);
bend.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.4);
crown.position.copy(bend.position).negate();
const bent = source([0], [[1, 4, 0]]);
crown.add(bent);
bend.add(crown);
root.add(bend);
for (const group of [left, right, root]) group.updateMatrixWorld(true);

blow(0, 0.1, 0);
stepWind(0);
const batch = makeGroupedBatch([
  { mesh: first },
  { mesh: second },
  { mesh: bent, root, bend, pivot: bend.position, arm: 4 },
], geometry, material, depth);
assert.equal(batch.count, 4);
assert.equal(batch.customDepthMaterial, depth);
assert.equal(batch.castShadow, true);
assert.equal(batch.receiveShadow, true);
assert.deepEqual(Array.from(batch.geometry.getAttribute('shootModel').array), [1, 3, 2, 0]);
assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(12, 15)), [3, 0, 0]);
assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(28, 31)), [4, 0, 0]);
assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(44, 47)), [0, 4, 5]);
assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(60, 63)), [6, 4, 0]);
assert.deepEqual(Array.from(batch.geometry.getAttribute('bendPivot').array.slice(9, 12)), [-1, -2, 0]);
assert.deepEqual(Array.from(batch.geometry.getAttribute('swayBase').array.slice(6, 8)), [5, 0]);
assert.equal(batch.geometry.getAttribute('swayArm').array[3], 4);
assert.equal(batch.geometry.getAttribute('bendWeight').array[3], 1);
assert.ok(Math.abs(Math.hypot(...batch.geometry.getAttribute('bendAxis').array.slice(9, 12)) - 1) < 1e-6);
console.log('Дальние grouped-побеги объединяются с нейтральными матрицами, сгибом и тенями');
