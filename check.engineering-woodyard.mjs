import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

const requests = [];
class ImageMock {
  addEventListener() {}
  removeEventListener() {}
  set src(value) { requests.push(value); }
}
globalThis.document = { createElementNS: () => new ImageMock() };
globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async path => ({ json: async () => JSON.parse(await readFile(path, 'utf8')) });
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });

const { createWoodyard, DROP_PAD, FIRE_POS, PAD_AT, PILE_POS } = await import('./src/campfire.js');
const scene = new THREE.Scene();
const yard = createWoodyard({ scene, origin: new THREE.Vector3(10, 0, 9), withFence: false, withPaving: false });
const at = (x, z) => yard.root.localToWorld(new THREE.Vector3(x, 0, z));
assert.equal(yard.pad, null);
assert.equal(yard.paving, null);
assert.equal(requests.some(path => path.includes('timber_yard_paving_01.jpg')), false);
assert.deepEqual(yard.piles[0].pos.toArray(), PILE_POS.toArray());
assert.deepEqual(yard.campfire.group.position.toArray(), FIRE_POS.toArray());
const observation = yard.observationPoint();
assert.ok(observation.target.distanceTo(new THREE.Vector3(11.6, 0, 6.25)) < 1e-9);
assert.ok(observation.position.distanceTo(new THREE.Vector3(12.80694458792873, 0, 4.175563989497496)) < 1e-9);
assert.equal(yard.dropZoneAt(at(PAD_AT.x, PAD_AT.z)), 'paving');
assert.equal(yard.dropZoneAt(at(PAD_AT.x + DROP_PAD.x, PAD_AT.z)), 'paving');
assert.equal(yard.dropZoneAt(at(PAD_AT.x + DROP_PAD.x + 0.001, PAD_AT.z)), null);
assert.equal(yard.dropZoneAt(at(FIRE_POS.x, FIRE_POS.z)), 'embers');

const body = {
  object: new THREE.Group(),
  wood: { fitsPile: true, radius: 0.1, cutDir: new THREE.Vector3(0, 0, 1), cm: 80 },
};
yard.acceptDroppedBody(body, yard.dropZoneAt(at(PAD_AT.x, PAD_AT.z)));
assert.equal(yard.piles[0].count, 1);

const legacy = createWoodyard({ scene, withFence: false });
assert.ok(legacy.pad && legacy.paving);
assert.equal(requests.filter(path => path.includes('timber_yard_paving_01.jpg')).length, 1);
legacy.placeByGate(new THREE.Vector3(5, 0, 6), -1);
assert.equal(legacy.dropZoneAt(legacy.root.localToWorld(new THREE.Vector3(-PAD_AT.x, 0, PAD_AT.z))), 'paving');
console.log('engineering woodyard checks ok');
