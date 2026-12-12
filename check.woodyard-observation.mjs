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

const { createWoodyard, DROP_PAD, FIRE_POS, PAD_AT, PILE_POS, PILE_SIZE } = await import('./src/campfire.js');
const engineering = createWoodyard({
  scene: new THREE.Scene(),
  origin: new THREE.Vector3(10, 0, 9),
  withFence: false,
  withPaving: false,
});
assert.equal(engineering.pad, null);
assert.equal(engineering.paving, null);
assert.equal(requests.some(path => path.includes('timber_yard_paving_01.jpg')), false);
assert.equal(engineering.dropZoneAt(engineering.root.localToWorld(new THREE.Vector3(PAD_AT.x, 0, PAD_AT.z))), 'paving');
assert.deepEqual(engineering.piles[0].pos.toArray(), PILE_POS.toArray());
assert.deepEqual(engineering.campfire.group.position.toArray(), FIRE_POS.toArray());

for (const { yaw, side } of [
  { yaw: 0, side: 1 },
  { yaw: Math.PI / 2, side: 1 },
  { yaw: -Math.PI / 2, side: -1 },
  { yaw: Math.PI, side: -1 },
]) {
  const yard = createWoodyard({ scene: new THREE.Scene(), withFence: false });
  yard.placeByGate(new THREE.Vector3(12, 0, -7), side, yaw);
  const { position, target } = yard.observationPoint();
  const localPosition = yard.root.worldToLocal(position.clone());
  const localTarget = yard.root.worldToLocal(target.clone());
  const expectedPosition = new THREE.Vector3(PAD_AT.x, 0, PAD_AT.z);
  const expectedTarget = new THREE.Vector3(
    side * FIRE_POS.x / 2,
    0,
    (FIRE_POS.z + PILE_POS.z + PILE_SIZE.d / 2) / 2,
  );
  assert.ok(localPosition.distanceTo(expectedPosition) < 1e-9, `player position for yaw=${yaw}, side=${side}`);
  assert.ok(localTarget.distanceTo(expectedTarget) < 1e-9, `look target for yaw=${yaw}, side=${side}`);
  assert.equal(yard.canWalk(position.x, position.z), true, `walkable position for yaw=${yaw}, side=${side}`);
  const clamped = position.clone();
  yard.clampPlayer(clamped);
  assert.ok(clamped.distanceTo(position) < 1e-9, `unobstructed position for yaw=${yaw}, side=${side}`);

  const direction = target.sub(position);
  const facingYaw = Math.atan2(-direction.x, -direction.z);
  const forward = new THREE.Vector3(-Math.sin(facingYaw), 0, -Math.cos(facingYaw));
  assert.ok(forward.dot(direction.setY(0).normalize()) > 0.999999, `facing direction for yaw=${yaw}, side=${side}`);

  const pad = yard.root.localToWorld(new THREE.Vector3(PAD_AT.x, 0, PAD_AT.z));
  assert.equal(yard.dropZoneAt(pad), 'paving', `hidden intake zone for yaw=${yaw}, side=${side}`);
  assert.equal(yard.dropZoneAt(yard.root.localToWorld(new THREE.Vector3(PAD_AT.x + DROP_PAD.x + 0.01, 0, PAD_AT.z))), null);
}

assert.ok(requests.some(path => path.includes('timber_yard_paving_01.jpg')));
console.log('woodyard observation checks ok');
