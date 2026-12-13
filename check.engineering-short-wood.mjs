import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

globalThis.location = { search: '?stand=engineering' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }) };
const { VOXEL } = await import('./src/trunk.js');
const { spatialNodes } = await import('./src/engineering-bench.js');

const range = { min: -2, max: 2 };
const stem = {
  center: () => new THREE.Vector3(),
  outline: () => .2,
  contains: (x, y, z) => Math.hypot(x, z) < .2,
};
const tree = {
  base: new THREE.Vector3(), shape: { stems: [stem] }, stumps: [.2], standing: 0,
  stems: [], world: { bodies: [] }, voxels: {}, plain: null,
};
tree.plain = tree.voxels;
const stumpNodes = spatialNodes(tree, range);
assert.ok(stumpNodes.some(node => node.station.kind === 'trunk'), 'короткий пень остаётся доступен');

function logWithRows(count, width = 6) {
  const low = 10, ny = 90, group = new THREE.Group();
  group.position.y = .8;
  group.rotation.z = Math.PI / 2;
  const sums = new Float64Array(ny * 16);
  for (let row = low; row < low + count; row++) sums[row * 16] = width * width;
  return {
    group, ny, n: width, m: width, floor: 0, x0: -width * VOXEL / 2,
    z0: -width * VOXEL / 2, sums, cutRows: new Set(),
    x: i => (i - width / 2 + .5) * VOXEL,
    y: row => (row + .5) * VOXEL,
    z: k => (k - width / 2 + .5) * VOXEL,
    at: (i, row, k) => i >= 0 && i < width && k >= 0 && k < width && row >= low && row < low + count,
  };
}
const shortLog = logWithRows(24), boundaryLog = logWithRows(25), longLog = logWithRows(51);
tree.world.bodies = [shortLog, boundaryLog, longLog].map(voxels => ({ voxels }));
let nodes = spatialNodes(tree, range);
assert.ok(!nodes.some(node => node.station.log === shortLog), 'комель короче 50 см не получает точек');
assert.ok(!nodes.some(node => node.station.log === boundaryLog), 'комель длиной 50 см не получает новых точек');
assert.ok(nodes.some(node => node.station.log === longLog), 'бревно длиннее метра доступно');
assert.ok(nodes.some(node => node.station.kind === 'trunk'), 'пень остаётся доступен рядом с обломками');
assert.equal(tree.world.bodies.length, 3, 'фрагменты остаются в сцене');

const thinLog = logWithRows(51, 4);
tree.world.bodies = [{ voxels: thinLog }];
assert.ok(!spatialNodes(tree, range).some(node => node.station.log === thinLog), 'порог диаметра сохранён');

const axis = makeAxis([new THREE.Vector3(0, .8, 0), new THREE.Vector3(1.2, .8, 0)], () => .08, {});
axis.stem = 0;
function limbWithLength(length) {
  const part = { axis, from: 0, to: length };
  return { parts: [part], group: new THREE.Group(), root: () => 0, kerfs: [],
    shape: [{ axis, from: 0, to: length, r: .08 }] };
}
const shortLimb = limbWithLength(.49), boundaryLimb = limbWithLength(.5), longLimb = limbWithLength(1.2);
tree.world.bodies = [shortLimb, boundaryLimb, longLimb].map(limb => ({ limb }));
nodes = spatialNodes(tree, range);
assert.ok(!nodes.some(node => node.station.limb === shortLimb), 'короткая отделённая ветвь не получает точек');
assert.ok(!nodes.some(node => node.station.limb === boundaryLimb), 'ось длиной 50 см не получает новых точек');
assert.ok(nodes.some(node => node.station.limb === longLimb), 'ось длиннее метра доступна');

shortLog.cutRows.add(15);
shortLimb.kerfs.push({axis,s:.2});
tree.world.bodies = [{voxels: shortLog}, {limb: shortLimb}];
nodes = spatialNodes(tree, range);
assert.ok(nodes.some(node => node.station.log === shortLog && node.row === 15), 'начатый пропил короткого комля доступен');
assert.ok(nodes.some(node => node.station.limb === shortLimb && node.point.s === .2), 'начатый пропил короткой оси доступен');
shortLog.cutRows.clear();
tree.world.bodies = [{ limbs: [longLimb], logs: [shortLog] }];
nodes = spatialNodes(tree, range);
assert.ok(!nodes.some(node => node.station.log === shortLog), 'короткий комель, связанный с деревом, не получает новых точек');
console.log('Короткие фрагменты, порог 50 см, длинная древесина и пень проверены.');
