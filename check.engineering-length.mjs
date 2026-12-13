import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { makeAxis } = await import('./src/axis.js');
const { woodLengths } = await import('./src/engineering-length.js');
const { classifyLimbBody } = await import('./src/wood-handling.js');

const axis = makeAxis([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 3, 0)],
  () => .1, {});
axis.stem = 0;
const part = { axis, from: .5, to: 2.5, cutFrom: true };
const limb = { parts: [part], root: () => part.from, weight: { mass: 10 } };
const station = { kind: 'branch', axis, part, limb, body: { limb } };
let lengths = woodLengths(station, 1.5);
assert.deepEqual(lengths.map(({ cm, fitsPile }) => [cm, fitsPile]), [[100, true], [100, true]]);
const farBody = classifyLimbBody({ limb: { ...limb, parts: [{ ...part, from: 1.5 }] } });
assert.equal(lengths[1].fitsPile, farBody.wood.fitsPile);
part.from = 1;
lengths = woodLengths(station, 1.5);
assert.deepEqual(lengths.map(({ cm, fitsPile }) => [cm, fitsPile]), [[50, true], [100, true]]);
part.to = 3;
assert.equal(woodLengths(station, 1.49)[1].needsCutting, true);

const n = 6, m = 6, ny = 75, sums = new Float64Array(ny * 16);
const log = {
  n, m, ny, floor: 0, sums,
  at(i, row, k) { return row >= 10 && row <= 69 && i >= 0 && i < n && k >= 0 && k < m; },
};
for (let row = 10; row <= 69; row++) sums[row * 16] = n * m;
const logStation = { kind: 'log', log, body: { voxels: log }, sections: new Map([[35, { center: new THREE.Vector3() }]]) };
lengths = woodLengths(logStation, 35);
assert.deepEqual(lengths.map(({ cm, fitsPile }) => [cm, fitsPile]), [[50, true], [68, true]]);
for (let row = 10; row < 20; row++) sums[row * 16] = 0;
log.at = (i, row, k) => row >= 20 && row <= 69 && i >= 0 && i < n && k >= 0 && k < m;
lengths = woodLengths(logStation, 35);
assert.deepEqual(lengths.map(({ cm, fitsPile }) => [cm, fitsPile]), [[30, false], [68, true]]);
assert.equal(lengths[0].needsCutting, false);
const attachedPart = { axis, from: 1.4, to: 3 };
const attachedLimb = { parts: [attachedPart], root: () => 1.4 };
const attached = { ...logStation, body: { logs: [log], limbs: [attachedLimb] } };
lengths = woodLengths(attached, 35);
assert.deepEqual(lengths.map(({ cm, fitsPile }) => [cm, fitsPile]), [[30, false], [228, false]]);
assert.equal(lengths[1].needsCutting, true);
assert.equal(woodLengths({ kind: 'branch', body: {}, axis: {} }, 0), null);
console.log('Длины: торцы после разделения и критерий поленницы проверены.');
