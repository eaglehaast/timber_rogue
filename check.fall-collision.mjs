import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

// Временная совместимость с Node 20: Map.groupBy появился в Node 21.
Map.groupBy ??= (items, keyFn) => {
  const result = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(item);
  }
  return result;
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '', maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({}) };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ grid: [1, 1], base: [[0, 0]] }) });
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
const { animateFall, prepareCrown, FALL_BRANCH_MIN_RADIUS } = await import('./src/art-fall.js');
const { section, loadLeafAtlas } = await import('./src/maple.js');
await loadLeafAtlas();
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const trunkSkeleton = makeAxis([v(0, 0, 0), v(0, 8, 0)], () => 0.12, {});
trunkSkeleton.stem = 0;
const branchSpecs = [
  { y: 1, length: 6, radius: 0.07, direction: v(1, 0, 0) },
  { y: 2.2, length: 5, radius: 0.06, direction: v(-1, 0, 0) },
  { y: 3.4, length: 4, radius: 0.05, direction: v(0, 0, 1) },
  { y: 4.6, length: 3, radius: 0.08, direction: v(0, 0, -1) },
  { y: 5.8, length: 7, radius: 0.04, direction: v(1, 0, 0) },
];
const crownParts = [{ axis: trunkSkeleton, from: 0, to: trunkSkeleton.len }];
for (const spec of branchSpecs) {
  const start = v(0, spec.y, 0);
  const axis = makeAxis([start, start.clone().addScaledVector(spec.direction, spec.length)],
    () => spec.radius, { parent: trunkSkeleton, attach: spec.y, level: 1 });
  crownParts.push({ axis, from: 0, to: axis.len });
}
const preparedCrown = prepareCrown({
  parts: crownParts,
  cards: [],
}, { skin: new THREE.MeshBasicMaterial(), cloud: new THREE.MeshBasicMaterial(), zone: 0 });
assert.equal(preparedCrown.breaks.length, 3, 'подготовка допускает не более трёх достаточно толстых ветвей');
assert.ok(preparedCrown.breaks.every(({ limb }) => {
  const part = limb.parts[0];
  return section(part.axis, part.from).r >= FALL_BRANCH_MIN_RADIUS;
}), 'ветви тоньше 10 см не готовятся к отделению');

const makeTree = () => {
  const root = new THREE.Group(), pivot = new THREE.Group(), upper = new THREE.Group(), crownGroup = new THREE.Group();
  const axis = makeAxis([v(0, 0, 0), v(0, 10, 0)], () => 0.3, {});
  axis.stem = 0;
  pivot.position.y = 2;
  root.add(pivot);
  pivot.add(upper);
  upper.add(crownGroup);
  const crown = { stem: 0, cards: [{ center: v(-2, 5, -2) }, { center: v(2, 9, 2) }], parts: [{ axis, from: 0, to: axis.len }], group: crownGroup };
  const tree = {
    root, upper, base: v(0, 0, 0), voxels: { radius: 0.3 }, stems: [{ crown, lows: [] }],
    body: 1, seed: 3, com: v(0, 5, 0), weight: 10000,
  };
  const fall = { pivot, u: v(1, 0, 0), angle: 0, len: 10 };
  return { tree, fall };
};

function neighbour(x, z) {
  const { tree } = makeTree();
  tree.base.set(x, 0, z);
  tree.root.position.copy(tree.base);
  tree.standing = 1;
  return tree;
}

function runFall(neighbours, obstacles = []) {
  const { tree, fall } = makeTree();
  const angles = [], touched = new Set();
  const motion = animateFall(tree, fall, {
    floor: () => 0, query: () => obstacles, neighbours,
    shake(other) {
      assert.ok(!touched.has(other), 'один толчок за проход');
      touched.add(other);
    },
    hit(count) { assert.equal(count, 0); },
    effects: { burst() {} },
    breakBranch() { assert.fail('пересечение крон не запускает расчёт излома от удара о землю'); },
  });
  const heading = fall.u.clone();
  for (let frame = 0; frame < 160; frame++) {
    const done = motion.step(0.04);
    angles.push(fall.angle);
    assert.ok(heading.equals(fall.u), 'курс не меняется рывками в полёте');
    if (done) return { heading, angles, touched };
  }
  assert.fail('падение не завершилось');
}

const clear = runFall([]);
const brush = runFall([neighbour(5, 2.5), neighbour(6, -2), neighbour(-4, 0)]);
assert.equal(brush.touched.size, 2);
assert.deepEqual(brush.angles, clear.angles, 'кроны не задерживают падение');
assert.ok(brush.heading.equals(v(1, 0, 0)), 'касание кроны не меняет курс');
const direct = runFall([neighbour(5, 0)]);
assert.ok(Math.abs(direct.heading.z) * 5 > 0.6, 'стволы разошлись');
assert.ok(direct.heading.angleTo(clear.heading) <= THREE.MathUtils.degToRad(15));
assert.equal(direct.angles.length, clear.angles.length);
const crowded = runFall([neighbour(5, 0), neighbour(7, -1), neighbour(8, 1)]);
assert.ok(crowded.heading.angleTo(clear.heading) <= THREE.MathUtils.degToRad(15));
assert.equal(crowded.angles.length, clear.angles.length);

let structureHits = 0;
const structure = {
  box: new THREE.Box3(v(4, 0, -1), v(4.5, 8, 1)),
  onHit() { structureHits++; },
};
runFall([], [structure]);
assert.equal(structureHits, 1, 'столкновение с объектом двора сохраняет свой обработчик');

console.log('Падение без задержек, отклонение у ствола и столкновение с постройкой проверены.');
