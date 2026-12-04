import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bearingContact, closestBox, sweepBearing, voxelSupports } from './src/fall-contact.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const support = { a: v(-1, 0, 0), b: v(1, 0, 0), r: 0.1, from: 2, to: 4 };
const falling = { a: v(0, 0.19, -1), b: v(0, 0.19, 1), r: 0.1 };
const contact = bearingContact(falling, support, v(0, -1, 0));
assert.ok(contact, 'древесина снизу удерживает падающий ствол');
assert.equal(contact.s, 3, 'запоминается место на оси поддерживающей древесины');
assert.equal(bearingContact(falling, support, v(0, 1, 0)), null, 'движение от опоры не останавливается');
const side = { ...falling, a: v(-1, 0, 0.19), b: v(1, 0, 0.19) };
const sideSupport = support;
assert.equal(bearingContact(side, sideSupport, v(0, -1, 0)), null, 'боковое касание не останавливает падение');
assert.equal(bearingContact({ ...falling, a: v(0, 0.21, -1), b: v(0, 0.21, 1) }, support, v(0, -1, 0)), null, 'нет контакта за пределами радиусов');
assert.equal(bearingContact({ ...falling, a: v(0, 0, -1), b: v(0, 0, 1) }, support, v(0, -1, 0)), null, 'пересечение осей не создаёт неопределённую опору');
const pose = (angle, position, rotation) => {
  position.set(0, 0, 0);
  rotation.setFromAxisAngle(v(0, 0, 1), -angle);
};
const branch = { a: v(1, 0, 0), b: v(2, 0, 0), r: 0.1 };
const bar = { a: v(0.7, -1, -1), b: v(0.7, -1, 1), r: 0.1, from: 0, to: 2 };
const swept = sweepBearing(pose, [branch], [bar], 0, 1.5);
assert.ok(swept, 'падающая ветвь находит опору на дуге');
assert.ok(swept.angle > 0 && swept.angle < 1.5);
assert.equal(swept.support, bar);
assert.equal(sweepBearing(pose, [branch], [], 0, 1.5), null);
const narrow = { a: v(0, 0.0127, 0), b: v(0, 0.0127, 0), r: 0.005 };
const narrowSupport = { a: v(0.0099, 0, 0), b: v(0.0099, 0, 0), r: 0.005, from: 0, to: 1 };
const fallingPose = (angle, position, rotation) => {
  position.set(0, -angle, 0);
  rotation.identity();
};
assert.equal(sweepBearing(fallingPose, [falling], [support], 0, 0.03)?.angle, 0,
  'уже касающаяся опора удерживает при движении к ней');
assert.equal(sweepBearing(fallingPose, [side], [sideSupport], 0, 0.03), null,
  'уже имеющееся боковое касание не мешает проходу');
const narrowHit = sweepBearing(fallingPose, [narrow], [narrowSupport], 0, 0.03);
assert.ok(narrowHit, 'короткий контакт между границами шага не пропущен');
assert.ok(narrowHit.angle > 0 && narrowHit.angle < 0.03);
const grazingSupport = { ...narrowSupport, a: v(0.0099999999999, 0, 0), b: v(0.0099999999999, 0, 0) };
assert.ok(sweepBearing(fallingPose, [narrow], [grazingSupport], 0, 0.03),
  'очень короткое прохождение через опору не теряется при уточнении входа');
const voxelBox = new THREE.Box3(v(0, 0, 0), v(0.02, 0.02, 0.02));
const onLine = v(0, 0, 0), onBox = v(0, 0, 0);
assert.ok(Math.abs(closestBox(v(-1, 0.03, 0.01), v(1, 0.03, 0.01), voxelBox, onLine, onBox) - 0.0001) < 1e-12);
assert.equal(closestBox(v(-1, 0.01, 0.01), v(1, 0.01, 0.01), voxelBox, onLine, onBox), 0);
const trunkTree = { base: v(0, 0, 0), voxels: { x0: 0, z0: 0, floor: 0, n: 1, m: 1, ny: 1, at: () => 1 } };
const trunkSupport = { voxelQuery: true, tree: trunkTree, voxelSize: 0.02 };
assert.equal(voxelSupports(trunkTree, v(0.02, 0.02, 0.02), v(0.02, 0.02, 0.02), 0.02).length, 1,
  'граница запроса включает касающийся кубик');
const aboveVoxel = { a: v(0.01, 0.04, 0.01), b: v(0.01, 0.04, 0.01), r: 0.005 };
const voxelHit = sweepBearing(fallingPose, [aboveVoxel], [trunkSupport], 0, 0.03);
assert.ok(voxelHit?.support.box, 'древесина нижнего ствола удерживает сверху');
assert.equal(voxelHit.support.tree, trunkTree);
const lowerVoxel = { box: voxelBox, tree: trunkTree, voxel: { i: 0, j: 0, k: 0 } };
const aboveSurface = { a: v(0.01, 0.024, 0.01), b: v(0.01, 0.024, 0.01), r: 0.005 };
assert.ok(bearingContact(aboveSurface, lowerVoxel, v(0, -1, 0)), 'открытая грань удерживает дерево');
trunkTree.voxels.ny = 2;
assert.equal(bearingContact(aboveSurface, lowerVoxel, v(0, -1, 0)), null,
  'внутренняя грань между кубиками не становится опорой');
const sliding = { a: v(-0.004, 0.035, 0.01), b: v(-0.004, 0.035, 0.01), r: 0.005 };
assert.equal(sweepBearing(fallingPose, [sliding], [trunkSupport], 0, 0.03), null,
  'швы боковой стороны ствола не удерживают скользящую древесину');
trunkTree.voxels.at = () => 0;
assert.equal(sweepBearing(fallingPose, [aboveVoxel], [trunkSupport], 0, 0.03), null, 'выпиленный кубик не является опорой');
console.log('Контакт с древесной опорой проверен');
