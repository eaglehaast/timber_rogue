import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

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
  const crown = { stem: 0, parts: [{ axis, from: 0, to: axis.len }], group: crownGroup };
  const tree = {
    root, upper, base: v(0, 0, 0), voxels: { radius: 0.3 }, stems: [{ crown, lows: [] }],
    body: 1, seed: 3, com: v(0, 5, 0), weight: 10000,
  };
  const fall = { pivot, u: v(1, 0, 0), angle: 0, len: 10 };
  return { tree, fall };
};

function runFall(shapes, { breakBranch = () => null, supportVersion = () => 0 } = {}) {
  const { tree, fall } = makeTree();
  let impacts = 0;
  const motion = animateFall(tree, fall, {
    floor: () => 0,
    query: () => [],
    supports: () => shapes,
    supportVersion,
    moved() {},
    hit(count) { impacts = count; },
    effects: { burst() {} },
    breakBranch,
  });
  assert.equal(motion.waiting, undefined, 'механика ожидания опоры удалена');
  for (let frame = 0; frame < 160; frame++) if (motion.step(0.04)) {
    return { fall, impacts, frame };
  }
  assert.fail('падение должно завершиться без зависания');
}

const neighbor = { base: v(4, 0, 0), voxels: { radius: 0.3 }, seed: 4 };
const trunkAxis = { level: 0 };
const trunk = { a: v(4, 0, 0), b: v(4, 8, 0), r: 0.3, from: 0, to: 8, axis: trunkAxis, tree: neighbor };
const trunkFall = runFall([trunk]);
assert.ok(Math.abs(trunkFall.fall.u.z) > 0 && Math.abs(trunkFall.fall.u.z) <= Math.sin(Math.PI / 12) + 1e-10,
  `контакт стволов отклоняет падающее дерево: угол=${trunkFall.fall.angle}, направление=${trunkFall.fall.u.toArray()}`);
assert.equal(trunkFall.impacts, 0, 'контакт стволов сам по себе не валит соседнее дерево');

const secondNeighbor = { base: v(4, 0, 1), voxels: { radius: 0.3 }, seed: 5 };
const secondTrunk = {
  a: v(4, 0, 1), b: v(4, 8, 1), r: 0.3, from: 0, to: 8,
  axis: trunkAxis, tree: secondNeighbor,
};
const crowdedFall = runFall([trunk, secondTrunk]);
assert.ok(Math.abs(crowdedFall.fall.u.z) > 0 && Math.abs(crowdedFall.fall.u.z) <= Math.sin(Math.PI / 12) + 1e-10,
  'при нескольких соседних стволах падение меняет направление и завершается');

let structureHits = 0;
const structure = {
  box: new THREE.Box3(v(4, 0, -1), v(4.5, 8, 1)),
  onHit() { structureHits++; },
};
runFall([structure]);
assert.equal(structureHits, 1, 'столкновение с объектом двора сохраняет свой обработчик');

const smallAxis = { level: 1 };
const smallBranch = {
  a: v(4, 4, -1), b: v(4, 4, 1), r: 0.02, from: 0, to: 2,
  axis: smallAxis, limb: {}, tree: neighbor,
};
let weakBranchAttempts = 0;
const crownFall = runFall([smallBranch], {
  breakBranch() { weakBranchAttempts++; return null; },
});
assert.equal(weakBranchAttempts, 0, 'падающее дерево игнорирует тонкую ветвь');
assert.equal(crownFall.impacts, 0, 'проход через слабую ветвь не создаёт обломок');

const thickBranches = [0.35, 0.65, 0.95, 1.25].map(angle => {
  const x = 5 * Math.sin(angle), y = 2 + 5 * Math.cos(angle);
  return {
    a: v(x, y, -0.75), b: v(x, y, 0.75), r: 0.2, from: 0, to: 1.5,
    axis: { level: 1 }, limb: {}, tree: neighbor,
  };
});
let detached = 0, supportRevision = 0;
const cappedFall = runFall(thickBranches, {
  breakBranch() { detached++; supportRevision++; return 0; },
  supportVersion: () => supportRevision,
});
assert.equal(detached, 3, 'за одно падение отделяется не более трёх крупных ветвей');
assert.equal(cappedFall.impacts, 3, 'результат падения учитывает число отделённых ветвей');
console.log('Столкновение стволов, проход через крону, завершение падения и лимит обломков проверены');
