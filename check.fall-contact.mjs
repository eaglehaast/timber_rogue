import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collisionContact, closestBox, sweepCollision, voxelSupports } from './src/fall-contact.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const support = { a: v(-1, 0, 0), b: v(1, 0, 0), r: 0.1, from: 2, to: 4 };
const falling = { a: v(0, 0.19, -1), b: v(0, 0.19, 1), r: 0.1, from: 0, to: 2 };
const contact = collisionContact(falling, support, v(0, -1, 0));
assert.ok(contact, 'пересекающиеся ветви дают контакт');
assert.equal(contact.s, 3, 'запоминается место на оси поддерживающей древесины');
assert.equal(contact.movingS, 1, 'запоминается место на движущейся оси');
assert.ok(contact.normal.y > 0.99, 'нормаль показывает направление от опоры к падающей древесине');
assert.equal(collisionContact({ ...falling, a: v(0, 0.21, -1), b: v(0, 0.21, 1) }, support, v(0, -1, 0)), null,
  'контакт за пределами радиусов не регистрируется');
assert.ok(collisionContact({ ...falling, a: v(0, 0, -1), b: v(0, 0, 1) }, support, v(0, -1, 0)),
  'пересечение осей получает нормаль по направлению движения');
const side = { ...falling, a: v(-1, 0, 0.19), b: v(1, 0, 0.19) };
assert.ok(collisionContact(side, support, v(0, -1, 0)), 'боковое столкновение обнаруживается');
assert.ok(collisionContact(falling, support, v(0, 1, 0)), 'контакт не зависит от вертикального направления движения');

const pose = (angle, position, rotation) => {
  position.set(0, 0, 0);
  rotation.setFromAxisAngle(v(0, 0, 1), -angle);
};
const branch = { a: v(1, 0, 0), b: v(2, 0, 0), r: 0.1, kind: 'branch', from: 0, to: 1 };
const bar = { a: v(0.7, -1, -1), b: v(0.7, -1, 1), r: 0.1, from: 0, to: 2 };
const swept = sweepCollision(pose, [branch], [bar], 0, 1.5);
assert.ok(swept, 'падающая ветвь находит контакт на дуге');
assert.ok(swept.angle > 0 && swept.angle < 1.5);
assert.equal(swept.support, bar);
assert.equal(sweepCollision(pose, [branch], [], 0, 1.5), null);
assert.equal(sweepCollision(pose, [branch], [bar], 0, 1.5, () => true), null,
  'обработанный контакт можно исключить из последующих проходов');

const voxelBox = new THREE.Box3(v(0, 0, 0), v(0.02, 0.02, 0.02));
const onLine = v(0, 0, 0), onBox = v(0, 0, 0);
assert.ok(Math.abs(closestBox(v(-1, 0.03, 0.01), v(1, 0.03, 0.01), voxelBox, onLine, onBox) - 0.0001) < 1e-12);
assert.equal(closestBox(v(-1, 0.01, 0.01), v(1, 0.01, 0.01), voxelBox, onLine, onBox), 0);
const trunkTree = { base: v(0, 0, 0), voxels: { x0: 0, z0: 0, floor: 0, n: 1, m: 1, ny: 1, at: () => 1 } };
const trunkSupport = { voxelQuery: true, tree: trunkTree, voxelSize: 0.02 };
assert.equal(voxelSupports(trunkTree, v(0.02, 0.02, 0.02), v(0.02, 0.02, 0.02), 0.02).length, 1,
  'граница запроса включает касающийся кубик');
const aboveVoxel = { a: v(0.01, 0.04, 0.01), b: v(0.01, 0.04, 0.01), r: 0.005 };
const fallingPose = (angle, position, rotation) => {
  position.set(0, -angle, 0);
  rotation.identity();
};
const voxelHit = sweepCollision(fallingPose, [aboveVoxel], [trunkSupport], 0, 0.03);
assert.ok(voxelHit?.support.box, 'движущаяся древесина обнаруживает контакт со стволом');
assert.equal(voxelHit.support.tree, trunkTree);
const lowerVoxel = { box: voxelBox, tree: trunkTree, voxel: { i: 0, j: 0, k: 0 } };
const aboveSurface = { a: v(0.01, 0.024, 0.01), b: v(0.01, 0.024, 0.01), r: 0.005 };
assert.ok(collisionContact(aboveSurface, lowerVoxel, v(0, -1, 0)), 'открытая грань кубика обнаруживает контакт');
trunkTree.voxels.ny = 2;
assert.equal(collisionContact(aboveSurface, lowerVoxel, v(0, -1, 0)), null,
  'внутренняя грань между кубиками не становится столкновением');
const sliding = { a: v(-0.004, 0.035, 0.01), b: v(-0.004, 0.035, 0.01), r: 0.005 };
assert.ok(sweepCollision(fallingPose, [sliding], [trunkSupport], 0, 0.03),
  'боковая сторона ствола обнаруживает столкновение');
trunkTree.voxels.at = () => 0;
assert.equal(sweepCollision(fallingPose, [aboveVoxel], [trunkSupport], 0, 0.03), null, 'выпиленный кубик не является опорой');
console.log('Столкновения падающей древесины проверены');
