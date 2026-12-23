import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Body, World } from './src/bodies.js';
import { eligibleFallenTrees, harvestFallenTreeBodies } from './src/fallen-wood-cleanup.js';

function makeBody(root, world, parts = { limb: {} }) {
  const object = new THREE.Group(), geometry = new THREE.BoxGeometry(0.2, 0.4, 0.2);
  object.add(new THREE.Mesh(geometry));
  root.add(object);
  const body = new Body(object, {
    mass: 2,
    inertia: new THREE.Matrix3().identity(),
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    capsules: [{ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.1 }],
  });
  Object.assign(body, parts);
  world.add(body);
  return { body, geometry };
}

const root = new THREE.Group(), stump = new THREE.Group(), pile = new THREE.Group();
root.add(stump, pile);
const world = new World(root, () => 0, () => new THREE.Vector3(0, 1, 0));
const tree = { done: true, fall: { motion: {} }, standing: 0, body: 0, root, world };
const transferred = makeBody(root, world), remaining = makeBody(root, world);
world.remove(transferred.body);
pile.attach(transferred.body.object);

assert.deepEqual(eligibleFallenTrees([tree], null), [tree]);
assert.deepEqual(eligibleFallenTrees([{ ...tree, done: false, fall: { waiting: true } }], null), []);
assert.deepEqual(eligibleFallenTrees([{ ...tree, done: false, fall: { waiting: false } }], null), []);
assert.deepEqual(eligibleFallenTrees([{ ...tree, top: true, done: false, fall: null }], null), []);
assert.deepEqual(eligibleFallenTrees([{ ...tree, world: new World(root, () => 0, () => new THREE.Vector3(0, 1, 0)) }], null), []);
world.remove(remaining.body);
assert.deepEqual(eligibleFallenTrees([tree], { tree, body: remaining.body }), [tree]);
world.add(remaining.body);

let disposed = 0;
remaining.geometry.addEventListener('dispose', () => disposed++);
const harvested = [];
const count = harvestFallenTreeBodies(tree, (sourceTree, body) => {
  assert.equal(sourceTree, tree);
  harvested.push(body);
}, (geometry) => geometry.dispose());

assert.equal(count, 1);
assert.deepEqual(harvested, [remaining.body]);
assert.deepEqual(world.bodies, []);
assert.equal(remaining.body.object.parent, null);
assert.equal(disposed, 1);
assert.equal(stump.parent, root);
assert.equal(pile.children[0], transferred.body.object);
assert.equal(harvestFallenTreeBodies(tree, () => assert.fail('Древесина учтена повторно'), () => {}), 0);
console.log('Уборка: зависшее исключено; ранее переданное не учтено; оставшееся тело удалено один раз, пень сохранён.');

// После падения одного ствола standUp переводит оставшийся в исходное состояние.
// Запоминаем сами объекты до уборки, не используя isWoodBody для проверки результата.
for (const count of [1, 3, 10]) {
  const expected = new Set(), collected = new Set();
  const yard = Array.from({ length: count }, (_, i) => {
    const root = new THREE.Group();
    const world = new World(root, () => 0, () => new THREE.Vector3(0, 1, 0));
    const standing = i === 0 ? 2 : 0;
    const stem = new THREE.Group();
    root.add(stem);
    for (const parts of [{ logs: [{}], limbs: [{}] }, { voxels: {} }, { limb: {} }]) {
      const { body } = makeBody(root, world, parts);
      expected.add(body);
    }
    return { root, world, stem, standing, body: standing, done: !standing, fall: standing ? null : {} };
  });
  const first = yard[0], held = first.world.bodies[0];
  assert.equal(eligibleFallenTrees(yard, null).length, count);
  first.world.remove(held);
  const targets = eligibleFallenTrees(yard, { tree: first, body: held });
  assert.equal(targets.length, count, 'Пропущена древесина у оставшегося ствола');
  first.world.add(held);
  for (const tree of targets) {
    harvestFallenTreeBodies(tree, (_, body) => {
      assert.ok(expected.has(body) && !collected.has(body));
      collected.add(body);
    }, geometry => geometry.dispose());
    assert.equal(tree.world.bodies.length, 0);
    assert.equal(tree.stem.parent, tree.root);
  }
  assert.equal(collected.size, expected.size);
  for (const body of expected) assert.equal(body.object.parent, null);
  assert.equal(eligibleFallenTrees(yard, null).length, 0);
  console.log(count, 'деревьев, убрано тел:', collected.size);
}
