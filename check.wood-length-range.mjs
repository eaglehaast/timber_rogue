import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });

const { fitsWoodpile, voxelWoodpile, classifyLimbBody } = await import('./src/wood-handling.js');
const { woodLengths } = await import('./src/engineering-length.js');
const { planAutoLogLengths, planAutoLogLayerRanges } = await import('./src/auto-harvest.js');
const { createWoodyard } = await import('./src/campfire.js');

const axis = makeAxis([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 4, 0)], () => 0.1, {});
axis.stem = 0;
const cases = [[49, false], [50, true], [100, true], [150, true], [151, false]];
for (const [cm, fits] of cases) {
  const length = cm / 100;
  assert.equal(fitsWoodpile(0.1, cm, false), fits, `${cm}: критерий поленницы`);
  assert.equal(voxelWoodpile({ x: 0.2, y: length, z: 0.2 }).fitsPile, fits, `${cm}: комель`);

  const part = { axis, from: 0, to: length };
  const limb = { parts: [part], root: () => 0, weight: { mass: 10 } };
  const body = classifyLimbBody({ limb });
  assert.equal(body.wood.fitsPile, fits, `${cm}: классификация ствола`);
  assert.equal(body.wood.tooHeavy, cm > 150, `${cm}: ручная переноска`);
  const indicatorPart = { ...part, to: length + 0.5 };
  const indicatorLimb = { ...limb, parts: [indicatorPart] };
  const station = { kind: 'branch', axis, part: indicatorPart, limb: indicatorLimb, body: { limb: indicatorLimb } };
  const indicator = woodLengths(station, length)[0];
  assert.equal(indicator.cm, cm);
  assert.equal(indicator.fitsPile, fits, `${cm}: индикация`);
  assert.equal(indicator.needsCutting, cm > 150, `${cm}: индикация разделки`);

  const voxelBody = {
    object: new THREE.Mesh(new THREE.BoxGeometry(0.2, length, 0.2)),
    invMass: 1 / 10,
  };
  classifyLimbBody(voxelBody);
  assert.equal(voxelBody.wood.fitsPile, fits, `${cm}: классификация комля`);
  assert.equal(voxelBody.wood.tooHeavy, cm > 150, `${cm}: переноска комля`);

  for (const mass of [30, 30.1]) {
    const heavyLimb = classifyLimbBody({ limb: { ...limb, weight: { mass } } });
    const heavyVoxel = classifyLimbBody({ ...voxelBody, invMass: 1 / mass });
    assert.equal(heavyLimb.wood.canRoll, cm <= 150 && mass > 30, `${cm}: перекатывание ствола`);
    assert.equal(heavyVoxel.wood.canRoll, cm <= 150 && mass > 30, `${cm}: перекатывание комля`);
  }

  const lengths = planAutoLogLengths(length);
  const ranges = planAutoLogLayerRanges(0, cm, 0.01);
  assert.ok(Math.abs(lengths.reduce((sum, item) => sum + item, 0) - length) < 1e-10);
  assert.equal(ranges.reduce((sum, [a, b]) => sum + b - a, 0), cm);
  if (cm >= 50) {
    assert.ok(lengths.every(item => item >= 0.5 && item <= 1.5), `${cm}: автоматическая разделка оси`);
    assert.ok(ranges.every(([a, b]) => b - a >= 50 && b - a <= 150), `${cm}: автоматическая разделка комля`);
  } else {
    assert.equal(fitsWoodpile(0.1, Math.round(lengths[0] * 100), false), false);
    assert.equal(voxelWoodpile({ x: 0.2, y: (ranges[0][1] - ranges[0][0]) / 100, z: 0.2 }).fitsPile, false);
  }
}

assert.deepEqual(planAutoLogLengths(1.6), [0.8, 0.8]);
assert.deepEqual(planAutoLogLayerRanges(0, 160, 0.01), [[0, 80], [80, 160]]);

const branchAxis = makeAxis([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0)], () => 0.1, { level: 1 });
for (const [cm, drag] of [[120, false], [151, true]]) {
  const limb = { parts: [{ axis: branchAxis, from: 0, to: cm / 100 }], weight: { mass: 10 } };
  assert.equal(classifyLimbBody({ limb }).wood.canDrag, drag, `${cm}: переноска древесины ветви`);
}

const yard = createWoodyard({ scene: new THREE.Scene(), withFence: false });
const object = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.5, 0.2));
const body = classifyLimbBody({ object, invMass: 1 / 10 });
yard.acceptDroppedBody(body, 'paving');
assert.equal(yard.piles[0].count, 1, 'полено 150 см принято в поленницу');
yard.tick(2, 2);
assert.equal(object.scale.y, 1, 'длина полена при укладке не меняется');
assert.equal(object.parent, yard.root, 'полено осталось в поленнице после укладки');
yard.root.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(object);
assert.ok(Math.abs((bounds.max.z - bounds.min.z) - 1.5) < 1e-6);
assert.ok(Math.abs((bounds.max.z + bounds.min.z) / 2 - yard.piles[0].pos.z) < 1e-6);
console.log('Границы длины, переноска, индикация, автоматическая разделка и приёмка проверены.');
