import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

const requests = [];
class ImageMock {
  addEventListener(name, fn) { this[`on${name}`] = fn; }
  removeEventListener() {}
  set src(value) { requests.push(value); queueMicrotask(() => this.onload?.()); }
}
globalThis.window = globalThis;
globalThis.document = {
  createElementNS: () => new ImageMock(),
  createElement: (name) => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.fetch = async (path) => {
  requests.push(path);
  return { json: async () => JSON.parse(await readFile(path, 'utf8')) };
};

const { planHouse, buildHouse } = await import('./src/house.js');
const plan = planHouse(1, { doorWall: 'right' });
assert.ok(plan.parts.has('chimney'));
const house = buildHouse(plan);
let sprites = 0;
house.traverse(object => { if (object.isSprite) sprites++; });
assert.equal(sprites, 0);
assert.equal(requests.filter(path => path.includes('cloud-below')).length, 0);

const { Smoke } = await import('./src/smoke.js');
assert.equal(requests.filter(path => /cloud-below-\d+\.webp$/.test(path)).length, 20);
assert.equal(requests.filter(path => path.endsWith('cloud-below.json')).length, 1);
const smokingHouse = buildHouse(plan, { Smoke });
let chimneySmoke;
smokingHouse.traverse(object => { if (object instanceof Smoke) chimneySmoke = object; });
assert.ok(chimneySmoke);
assert.equal(chimneySmoke.puffs.length, 30);
const before = chimneySmoke.puffs[0].sprite.position.clone();
chimneySmoke.tick(1);
assert.notDeepEqual(chimneySmoke.puffs[0].sprite.position.toArray(), before.toArray());

const { buildChimney } = await import('./src/roof.js');
const { generator } = await import('./src/random.js');
const shape = { ridge: 5, pitch: 0.6, zEnd: 4 };
const bare = buildChimney(shape, generator(5));
const smoking = buildChimney(shape, generator(5), Smoke);
assert.equal(bare.children.length, 3);
assert.equal(smoking.children.length, 4);
for (let i = 0; i < bare.children.length; i++) {
  assert.deepEqual(bare.children[i].geometry.attributes.position.array, smoking.children[i].geometry.attributes.position.array);
  assert.equal(bare.children[i].material, smoking.children[i].material);
}
assert.ok(smoking.children[3] instanceof THREE.Group);
