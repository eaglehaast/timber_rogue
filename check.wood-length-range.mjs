import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });

const { MAX_DRAG_MASS_KG, fitsWoodpile, voxelWoodpile, classifyLimbBody } = await import('./src/wood-handling.js');
const { woodAction } = await import('./src/yard-targets.js');
const { woodLengths } = await import('./src/engineering-length.js');
const { planAutoLogLengths, planAutoLogLayerRanges } = await import('./src/auto-harvest.js');
const { createWoodyard } = await import('./src/campfire.js');

const axis = makeAxis([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 4, 0)], () => 0.1, {});
axis.stem = 0;
const cases = [[49, false], [50, true], [99, true], [100, true], [101, true], [150, true], [151, false]];
for (const [cm, fits] of cases) {
  const length = cm / 100;
  assert.equal(fitsWoodpile(0.1, cm, false), fits, `${cm}: критерий поленницы`);
  assert.equal(voxelWoodpile({ x: 0.2, y: length, z: 0.2 }).fitsPile, fits, `${cm}: комель`);

  const part = { axis, from: 0, to: length };
  const limb = { parts: [part], root: () => 0, weight: { mass: 10 }, shape: [{ axis, from: 0, to: length, r: 0.1 }] };
  const body = classifyLimbBody({ limb });
  assert.equal(body.wood.canSaw, cm > 100);
  if (cm <= 100) assert.ok(body.wood.canDrag);
  assert.equal(body.wood.fitsPile, fits, `${cm}: классификация ствола`);
  assert.equal(body.wood.tooHeavy, false, `${cm}: короткое полено массой 10 кг доступно рукам`);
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
  assert.equal(voxelBody.wood.tooHeavy, false, `${cm}: короткий комель массой 10 кг доступен рукам`);

  for (const mass of [30, 30.1]) {
    const heavyLimb = classifyLimbBody({ limb: { ...limb, weight: { mass } } });
    const heavyVoxel = classifyLimbBody({ ...voxelBody, invMass: 1 / mass });
    assert.equal(heavyLimb.wood.canRoll, cm > 100 && cm <= 150 && mass > 30, `${cm}: перекатывание ствола с допустимым пропилом`);
    assert.equal(heavyVoxel.wood.canRoll, false, `${cm}: без геометрии пропила доступно ручное перемещение`);
    assert.equal(heavyLimb.wood.tooHeavy, false, `${cm}: масса ${mass} кг ниже лимита ${MAX_DRAG_MASS_KG} кг`);
    assert.equal(heavyVoxel.wood.tooHeavy, false, `${cm}: масса ${mass} кг ниже лимита ${MAX_DRAG_MASS_KG} кг`);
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
for (const cm of [120, 151]) {
  const limb = { parts: [{ axis: branchAxis, from: 0, to: cm / 100 }], root: () => 0, weight: { mass: 10 } };
  const wood = classifyLimbBody({ limb }).wood;
  assert.equal(wood.canSaw, false);
  assert.equal(wood.canDrag, true, `${cm}: переноска древесины ветви`);
}

function branchBody(length, radius, mass, stem = false) {
  const axis = makeAxis([new THREE.Vector3(), new THREE.Vector3(0, length, 0)], () => radius, { level: stem ? 0 : 1 });
  if (stem) axis.stem = 0;
  const part = { axis, from: 0, to: length };
  return { limb: {
    parts: [part], root: () => 0, weight: { mass }, kerfs: [],
    shape: [{ axis, from: 0, to: length, r: radius }],
  } };
}

const detachedBranch = classifyLimbBody(branchBody(3, 0.1, 1500)).wood;
assert.equal(detachedBranch.canSaw, false);
assert.equal(detachedBranch.canDrag, true);

const thinThreeMeterBranch = classifyLimbBody(branchBody(3, 0.02, 1500)).wood;
assert.equal(thinThreeMeterBranch.canSaw, false, 'тонкая трёхметровая ветка не имеет геометрически допустимого пропила');
assert.equal(thinThreeMeterBranch.canDrag, true, 'тонкая трёхметровая ветка перетаскивается независимо от массы');
assert.equal(thinThreeMeterBranch.tooHeavy, false);
assert.equal(woodAction(thinThreeMeterBranch), 'Тащить');

const shortThickChunk = classifyLimbBody(branchBody(0.2, 0.1, 1500)).wood;
assert.equal(shortThickChunk.canSaw, false, 'короткий чурбак не получает точки пропила');
assert.equal(shortThickChunk.canDrag, true, 'короткий чурбак перетаскивается независимо от массы');
assert.equal(woodAction(shortThickChunk), 'Тащить');

const cuttableLogAtLimit = classifyLimbBody(branchBody(2, 0.1, MAX_DRAG_MASS_KG, true)).wood;
assert.equal(cuttableLogAtLimit.canSaw, true);
assert.equal(cuttableLogAtLimit.tooHeavy, false, 'ровно 1200 кг остаются доступны рукам');
const cuttableLogAboveLimit = classifyLimbBody(branchBody(2, 0.1, MAX_DRAG_MASS_KG + 0.1, true)).wood;
assert.equal(cuttableLogAboveLimit.canSaw, true);
assert.equal(cuttableLogAboveLimit.tooHeavy, true, 'свыше 1200 кг разделываемый фрагмент требует разделки');
assert.equal(woodAction(cuttableLogAboveLimit), 'Слишком тяжело');
const cuttableLogJustAboveLimit = classifyLimbBody(branchBody(2, 0.1, MAX_DRAG_MASS_KG + 0.01, true)).wood;
assert.equal(cuttableLogJustAboveLimit.tooHeavy, true, 'порог определяется точной массой, а не округлением');

const largeTreeLimb = branchBody(4, 0.1, 1500, true).limb;
const largeFallenTree = classifyLimbBody({
  limbs: [largeTreeLimb], logs: [{}], invMass: 1 / 1500,
}).wood;
assert.equal(largeFallenTree.canSaw, true);
assert.equal(largeFallenTree.tooHeavy, true, 'крупное поваленное дерево может требовать разделки');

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
