import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async (file) => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { captureFellingAttempt, failedAttemptMatches, restoreFellingAttempt } = await import('./src/felling-rollback.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

function makeTree(voxels) {
  const root = new THREE.Group();
  const upper = new THREE.Group();
  const plain = { group: new THREE.Group() };
  root.add(upper, voxels.group);
  if (voxels.lift) upper.add(voxels.lift);
  return {
    slot: 0, root, upper, plain, voxels, stems: [], cuts: [], stumps: [],
    standing: 1, body: 1, sway: new THREE.Vector3(1, 0, 0), gap: 12, squeeze: true,
    sec: { all: [] }, secVersion: 4, lean: { load: 0.4 }, mass: 100, com: new THREE.Vector3(0, 1, 0),
    weight: 980, spin: 25, top: false, slide: null, fall: null, done: false, said: { warn: true },
    world: {
      bodies: [],
      remove(body) { this.bodies.splice(this.bodies.indexOf(body), 1); },
      add(body) { this.bodies.push(body); },
    },
  };
}

const trunk = new TrunkVoxels(maple.shape, mapleZone, []);
trunk.standing = true;
trunk.remesh();
const tree = makeTree(trunk);
const basis = {
  origin: new THREE.Vector3(0.3, 0.705, 0), along: new THREE.Vector3(-1, 0, 0),
  side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(0, 1, 0),
};
assert.ok(trunk.carve(basis, 0, 0.32, 0.7) > 0);
trunk.breakLoose();
trunk.remesh();
const firstCut = { tree, depth: 0.32 };
tree.cuts.push(firstCut);
const cut = {
  tree, origin: new THREE.Vector3(0.3, 0.745, 0), edge: new THREE.Vector3(0.3, 0.745, 0),
  q: new THREE.Quaternion(), depth: 0, pinched: false, limb: null, log: null,
};
const checkpoint = captureFellingAttempt(tree, cut, 1, true);
const trunkBefore = trunk.snapshot();
const upperParent = tree.upper.parent;
const upperPosition = tree.upper.position.clone();
const firstOrigin = cut.origin.clone();
const neighborBody = { position: new THREE.Vector3(1, 2, 3) };
const neighbor = {
  root: new THREE.Group(), state: { cuts: 2, standing: false },
  world: { bodies: [neighborBody] },
};
neighbor.root.position.set(3, 0, 7);
const neighborPosition = neighbor.root.position.clone();
const neighborState = { ...neighbor.state };

assert.ok(trunk.carve({
  ...basis, origin: new THREE.Vector3(0.3, 0.745, 0),
}, 0, 0.32, 0.7) > 0);
trunk.breakLoose();
trunk.remesh();
tree.said.warn = false;
tree.spin = 99;
tree.standing = 0;
tree.upper.position.x = 2;
cut.origin.x = 9;
cut.depth = 0.31;
cut.pinched = true;
tree.cuts.push(cut);
const looseBody = { object: new THREE.Group() };
tree.root.add(looseBody.object);
tree.world.add(looseBody);
neighbor.root.position.x = 5;
neighbor.state.cuts = 3;
neighborBody.position.set(6, 1, 2);
const neighborPositionBeforeRestore = neighbor.root.position.clone();
const neighborStateBeforeRestore = { ...neighbor.state };
const neighborBodyPositionBeforeRestore = neighborBody.position.clone();

const kit = [{ bar: 70, stuck: true }, { bar: 30, stuck: false }];
assert.equal(failedAttemptMatches(checkpoint, tree, cut, kit, 1), true);
assert.equal(failedAttemptMatches(checkpoint, tree, cut, kit, 0), false);
assert.equal(failedAttemptMatches(checkpoint, tree, { ...cut }, kit, 1), false);
assert.equal(failedAttemptMatches(checkpoint, tree, cut, [{ bar: 70, stuck: true }, { bar: 30, stuck: true }], 1), true);

assert.equal(restoreFellingAttempt(checkpoint, () => assert.fail('Unexpected uncarve')), cut);
assert.deepEqual(trunk.data, trunkBefore.data);
assert.deepEqual(trunk.top, trunkBefore.top);
assert.deepEqual(trunk.sums, trunkBefore.sums);
assert.deepEqual(trunk.gap, trunkBefore.gap);
assert.deepEqual(trunk.gapLow, trunkBefore.gapLow);
assert.deepEqual(trunk.gapHigh, trunkBefore.gapHigh);
assert.deepEqual(trunk.normals, trunkBefore.normals);
assert.equal(trunk.version, trunkBefore.version);
assert.equal(trunk.cutLow, trunkBefore.cutLow);
assert.equal(trunk.cutHigh, trunkBefore.cutHigh);
for (const key of ['removed', 'stamp', 'floods', 'carved', 'body', 'standing', 'band', 'parted']) {
  assert.deepEqual(trunk[key], trunkBefore[key]);
}
assert.deepEqual(trunk.chunks.map(({ state }) => state), trunkBefore.chunks);
assert.deepEqual(tree.cuts, [firstCut]);
assert.deepEqual(tree.said, { warn: true });
assert.equal(tree.spin, 25);
assert.equal(tree.standing, 1);
assert.deepEqual(tree.upper.position, upperPosition);
assert.equal(tree.upper.parent, upperParent);
assert.ok(cut.origin.equals(firstOrigin));
assert.equal(cut.depth, 0);
assert.equal(cut.pinched, false);
assert.deepEqual(tree.world.bodies, []);
assert.equal(looseBody.object.parent, null);
assert.ok(neighbor.root.position.equals(neighborPositionBeforeRestore));
assert.deepEqual(neighbor.state, neighborStateBeforeRestore);
assert.deepEqual(neighbor.world.bodies, [neighborBody]);
assert.ok(neighborBody.position.equals(neighborBodyPositionBeforeRestore));
assert.notDeepEqual(neighbor.root.position, neighborPosition);
assert.notDeepEqual(neighbor.state, neighborState);

const plainTree = makeTree({ group: new THREE.Group() });
plainTree.voxels = plainTree.plain;
plainTree.root.add(plainTree.plain.group);
const plainCheckpoint = captureFellingAttempt(plainTree, {
  tree: plainTree, origin: new THREE.Vector3(), edge: new THREE.Vector3(),
  q: new THREE.Quaternion(), depth: 0, limb: null, log: null,
}, 0, false);
const carved = new TrunkVoxels(maple.shape, mapleZone, []);
plainTree.root.add(carved.group);
plainTree.upper.add(carved.lift);
plainTree.voxels = carved;
let uncarved = 0;
restoreFellingAttempt(plainCheckpoint, (target) => {
  uncarved++;
  target.voxels.group.removeFromParent();
  target.voxels.lift.removeFromParent();
  target.root.add(target.plain.group);
  target.voxels = target.plain;
});
assert.equal(uncarved, 1);
assert.equal(plainTree.voxels, plainTree.plain);
assert.equal(plainTree.plain.group.parent, plainTree.root);
assert.equal(carved.group.parent, null);
assert.equal(carved.lift.parent, null);

console.log('Неудачная попытка пилить восстановлена; предыдущий пропил и соседнее дерево сохранены.');
