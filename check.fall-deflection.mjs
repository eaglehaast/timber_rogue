import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';
import { FALL_DEFLECTION_LIMIT, FALL_ROLL_LIMIT } from './src/fall-limits.js';

Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '', maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({}) };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ grid: [1, 1], base: [[0, 0]] }) });
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
const { animateFall, planFall } = await import('./src/art-fall.js');
const { fallPlan } = await import('./src/engineering-drawing.js');
const v = (x, y, z) => new THREE.Vector3(x, y, z);

function trunk(x, z, radius = 0.3) {
  const tree = { base: v(x, 0, z), voxels: { radius }, seed: 4 };
  return { a: v(x, 0, z), b: v(x, 12, z), r: radius, from: 0, to: 12, axis: { level: 0 }, tree };
}

function run(shapes, obstacles = [], branch = null) {
  const root = new THREE.Group(), pivot = new THREE.Group(), upper = new THREE.Group(), crownGroup = new THREE.Group();
  const axis = makeAxis([v(0, 0, 0), v(0, 10, 0)], () => 0.3, {});
  axis.stem = 0;
  root.add(pivot);
  pivot.position.y = 2;
  pivot.add(upper);
  upper.add(crownGroup);
  const crown = { stem: 0, parts: [{ axis, from: 0, to: axis.len }], group: crownGroup };
  const tree = { root, upper, base: v(0, 0, 0), voxels: { radius: 0.3 }, stems: [{ crown, lows: [] }],
    body: 1, seed: 3, com: v(0, 5, 0), weight: 10000 };
  if (branch) {
    branch.group.userData.limb = branch;
    upper.add(branch.group);
  }
  const fall = { pivot, u: v(1, 0, 0), angle: 0, len: 10 };
  const trace = [];
  let minimumBranchHeight = Infinity;
  let impacts = 0;
  const motion = animateFall(tree, fall, {
    floor: () => 0,
    query: () => obstacles,
    supports: () => [...shapes, ...obstacles],
    supportVersion: () => 0,
    moved() {
      const yaw = Math.atan2(-fall.u.z, fall.u.x);
      if (branch) minimumBranchHeight = Math.min(minimumBranchHeight, branch.group.localToWorld(v(0, 5, 4)).y);
      trace.push({ yaw, roll: fall.roll, angle: fall.angle, orientation: pivot.quaternion.clone() });
    },
    hit(count) { impacts = count; },
    effects: { burst() {} },
    breakBranch() { return null; },
  });
  let done = false;
  for (let frame = 0; frame < 500 && !done; frame++) done = motion.step(0.02);
  assert.ok(done, 'падение завершается без зависания');
  for (const pose of trace) {
    assert.ok(Math.abs(pose.yaw) <= Math.PI / 12 + 1e-10, `отклонение ${pose.yaw} выходит за ±15°`);
    assert.ok(Math.abs(pose.roll) <= Math.PI / 4 + 1e-10, `проворот ${pose.roll} выходит за ±45°`);
    const yaw = new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), pose.yaw);
    const tilt = new THREE.Quaternion().setFromAxisAngle(v(0, 0, -1), pose.angle);
    const localRoll = yaw.multiply(tilt).invert().multiply(pose.orientation);
    assert.ok(Math.abs(localRoll.x) < 1e-8 && Math.abs(localRoll.z) < 1e-8,
      'проворот происходит вокруг продольной оси дерева');
    assert.ok(Math.abs(2 * Math.atan2(localRoll.y, localRoll.w) - pose.roll) < 1e-8);
  }
  assert.equal(impacts, 0, 'стволы не создают обломков и не запускают валку соседей');
  return { fall, trace, minimumBranchHeight };
}

const direct = run([trunk(3, 0)]);
assert.ok(Math.abs(direct.fall.u.z) > 0.1, 'при прямом столкновении ствол сдвигается в сторону');
assert.ok(Math.abs(direct.fall.roll) > 0.1, 'ствол действительно проворачивается при столкновении');
const opposite = run([trunk(3, -0.3)]);
assert.ok(opposite.fall.u.z > 0.1 && opposite.fall.roll < -0.1,
  'при ударе с противоположной стороны ствол отклоняется и проворачивается в другую сторону');
const sequence = [trunk(2, 0), trunk(4, -1.05), trunk(6, -1.58), trunk(8, -2.1)];
const sequential = run(sequence);
assert.ok(Math.abs(sequential.fall.roll) > Math.PI / 6, 'несколько последовательных контактов проворачивают ствол');
assert.ok(Math.abs(sequential.fall.roll - FALL_ROLL_LIMIT) < 1e-8, 'проворот достигает предела 45° и не растёт дальше');
assert.ok(Math.abs(Math.atan2(-sequential.fall.u.z, sequential.fall.u.x) - FALL_DEFLECTION_LIMIT) < 1e-8,
  'суммарный курс ограничен 15° после нескольких столкновений');

const branchAxis = makeAxis([v(0, 5, 0), v(0, 5, 4)], () => 0.08, { level: 1 });
const branch = { parts: [{ axis: branchAxis, from: 0, to: branchAxis.len }], root: () => 0, group: new THREE.Group() };
branch.shape = [{ a: v(0, 5, 0), b: v(0, 5, 4), r: 0.08, axis: branchAxis, from: 0, to: branchAxis.len }];
const staticPlan = planFall(v(0, 2, 0), v(1, 0, 0), 0.3,
  [[{ p: v(0, 2, 0), r: 0.3 }, { p: v(0, 12, 0), r: 0.3 }]], () => 0, () => [], null,
  [{ ...branch.shape[0], axis: branchAxis }], 0, () => Math.PI / 4);
assert.ok(staticPlan.hit?.groundSupport, 'прогноз при провороте учитывает контакт крупной ветви с землёй');
const rolledBranchFall = run(sequence, [], branch);
const branchEnd = branch.group.localToWorld(v(0, 5, 4));
assert.ok(rolledBranchFall.minimumBranchHeight >= 0.08 - 0.03,
  `крупная ветвь не проходит сквозь землю: минимум ${rolledBranchFall.minimumBranchHeight}, итог ${branchEnd.y}, roll ${rolledBranchFall.fall.roll}, угол ${rolledBranchFall.fall.angle}`);

const dense = [];
for (const x of [2, 3, 4, 5, 6, 7, 8])
  for (const z of [-1, -0.5, 0, 0.5, 1]) dense.push(trunk(x, z, 0.28));
const crowded = run(dense);
assert.ok(crowded.fall.angle > 1, 'в плотной группе разрешается взаимопроникновение и падение продолжается');

let structureHits = 0;
const building = { box: new THREE.Box3(v(7, 0, -3), v(7.5, 10, -1)), onHit() { structureHits++; } };
const buildingFall = run([trunk(2, 0)], [building]);
assert.equal(structureHits, 1, 'после столкновения с деревом постройка получает удар');
assert.ok(Math.abs(buildingFall.fall.u.z) > 0.1, 'ствол успел отклониться до контакта с постройкой');
let missedBuildingHits = 0;
const missedBuilding = { box: new THREE.Box3(v(7, 0, 0.4), v(7.5, 10, 0.9)),
  onHit() { missedBuildingHits++; } };
const missedFall = run([trunk(2, 0)], [missedBuilding]);
assert.equal(missedBuildingHits, 0, 'после отклонения постройка на прежнем пути не получает ложный удар');
assert.ok(missedFall.fall.angle > 1, 'падение не останавливается на прежнем пути');

const forecastTree = {
  standing: 1, body: 1, voxels: { cutHigh: -1 }, lean: null,
  com: v(1, 4, 0), sway: v(0, 0, 0),
};
for (const spread of [0, 2, 5]) {
  const forecast = fallPlan(forecastTree, { height: 10, spread }, null, 0);
  assert.ok(Math.abs(forecast.half - (Math.atan2(spread, 10) + Math.PI / 12)) < 1e-12,
    'прогноз добавляет к размаху кроны 15° в каждую сторону');
}
console.log('Пределы курса и проворота, последовательные столкновения, плотная группа, постройка и прогноз проверены.');
