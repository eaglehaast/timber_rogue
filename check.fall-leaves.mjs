import assert from 'node:assert/strict';
import * as THREE from 'three';

Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '', maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: '' };
globalThis.document = {
  querySelector(selector) {
    if (selector === '#crown-choice') return { value: 'grouped' };
    if (selector === '#crown-count') return { dataset: {}, textContent: '' };
    throw new Error(`Unexpected selector: ${selector}`);
  },
  createElement(name) {
    assert.equal(name, 'canvas');
    return { getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {},
    }) };
  },
};
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
const crownTexture = new THREE.Texture();
THREE.TextureLoader.prototype.loadAsync = async () => crownTexture;
globalThis.fetch = async url => ({
  ok: true,
  json: async () => String(url).endsWith('maple-leaf.json')
    ? { grid: [4, 4] }
    : [{ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], index: [0, 1, 2] }],
});

const { groupedTreeCrown } = await import('./src/crown-study.js');
const { makeFallLeaves } = await import('./src/fall-leaves.js');
const { leafAtlas, loadLeafAtlas } = await import('./src/maple.js');
await loadLeafAtlas();
const crown = await groupedTreeCrown({ fragments: {}, placements: [] });
assert.equal(crown.fallLeavesTexture, crownTexture);

const oldScene = new THREE.Scene(), artScene = new THREE.Scene();
const old = makeFallLeaves(oldScene), art = makeFallLeaves(artScene, crown.fallLeavesTexture);
const oldFirst = oldScene.getObjectByName('maple-first-leaves');
const artFirst = artScene.getObjectByName('maple-first-leaves');
const oldImpact = oldScene.getObjectByName('maple-impact-leaves');
const artImpact = artScene.getObjectByName('maple-impact-leaves');
assert.equal(oldFirst.material.map, leafAtlas.map);
assert.equal(artFirst.material.map, crownTexture);
assert.ok(oldFirst.instanceColor);
assert.equal(artFirst.instanceColor, null);
assert.equal(artFirst.geometry.index.count, oldFirst.geometry.index.count);
assert.equal(artFirst.count, oldFirst.count);
assert.equal(artImpact.count, oldImpact.count);
assert.notDeepEqual(Array.from(artFirst.geometry.attributes.uv.array), Array.from(oldFirst.geometry.attributes.uv.array));

const group = new THREE.Group();
group.position.set(1, 2, 3);
const limbs = [{ group, cards: [{ center: new THREE.Vector3(2, 4, 1) }] }];
const floor = () => 0, base = new THREE.Vector3(), direction = new THREE.Vector3(1, 0, 0);
for (const effect of [old, art]) effect.shed(limbs, base, 27, floor);
assert.deepEqual(Array.from(artFirst.instanceMatrix.array), Array.from(oldFirst.instanceMatrix.array));
for (const effect of [old, art]) effect.burst(limbs, base, direction, 27, floor);
assert.deepEqual(Array.from(artImpact.instanceMatrix.array), Array.from(oldImpact.instanceMatrix.array));
for (const effect of [old, art]) effect.tick(0.5);
assert.deepEqual(Array.from(artFirst.instanceMatrix.array), Array.from(oldFirst.instanceMatrix.array));
assert.deepEqual(Array.from(artImpact.instanceMatrix.array), Array.from(oldImpact.instanceMatrix.array));
for (const effect of [old, art]) effect.clear();
assert.equal(artFirst.visible, false);
assert.equal(artImpact.visible, false);
console.log('Художественная листва использует рисунок кроны без изменений числа частиц и движения старого эффекта.');
