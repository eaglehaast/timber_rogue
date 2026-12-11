import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, plantLimb } = await import('./src/maple-library.js');
const { segments, pointAt, loadLeafAtlas } = await import('./src/maple.js');
await loadLeafAtlas();

const compressed = await readFile('assets/maples/12-1.bin.gz');
const bytes = gunzipSync(compressed);
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const source = maple.stems[1].lows[1].limb;
const cutAt = 1.041379013;
assert.equal(source.parts.length, 23);
assert.equal(source.cards.length, 532);

const limb = plantLimb(source, [], 0);
const untouched = plantLimb(source, [], 0);
const originalMass = limb.weight.mass;
const originalWoodMass = woodMass(limb);
const originalLeafMass = leafMass(limb);
const cutPart = limb.parts.find(({ axis, from, to }) => axis.level === 1 && from < cutAt && cutAt < to);
assert.ok(cutPart, `No branch wood interval contains the recorded cut at ${cutAt} m`);
const axis = cutPart.axis;
const cutPoint = pointAt(axis, cutAt);
const sharedGeometry = untouched.meshes[0].geometry;
let sharedDisposed = false;
sharedGeometry.addEventListener('dispose', () => { sharedDisposed = true; });

const detached = limb.split(axis, cutAt).dress();
limb.dress();

const nearCut = limb.parts.find((part) => part.axis === axis && part.cutTo && part.to === cutAt);
const farCut = detached.parts.find((part) => part.axis === axis && part.cutFrom && part.from === cutAt);
assert.ok(nearCut, 'Remaining wood does not end at the recorded cut');
assert.ok(farCut, 'Detached wood does not begin at the recorded cut');
assertCapAt(limb, cutPoint, 1);
assertCapAt(detached, cutPoint, -1);

assert.ok(limb.shape.some((capsule) => capsule.axis === axis && capsule.to < cutAt));
assert.ok(detached.shape.some((capsule) => capsule.axis === axis && capsule.from > cutAt));
assert.ok(limb.shape.filter((capsule) => capsule.axis === axis).every((capsule) => capsule.to < cutAt));
assert.ok(detached.shape.filter((capsule) => capsule.axis === axis).every((capsule) => capsule.from > cutAt));

assert.equal(limb.cards.length + detached.cards.length, source.cards.length);
assert.ok(Math.abs(leafMass(limb) + leafMass(detached) - originalLeafMass) < 1e-9);
assert.ok(Math.abs(woodMass(limb) + woodMass(detached) - originalWoodMass) < 1e-9);
assert.ok(Math.abs(limb.weight.mass + detached.weight.mass - originalMass) < 1e-7);

assert.equal(untouched.parts.length, source.parts.length);
assert.equal(untouched.cards.length, source.cards.length);
assert.equal(untouched.weight.mass, originalMass);
assert.equal(untouched.meshes[0].geometry, sharedGeometry);
assert.equal(sharedDisposed, false);

console.log('Срез совпадает с видимыми торцами, массой, формой столкновений и отделённой древесиной; второй экземпляр не изменён.');

function woodMass(value) {
  let total = 0;
  for (const part of value.parts) segments(part, value.zone, mass => { total += mass; });
  return total;
}

function leafMass(value) {
  return value.cards.reduce((total, card) => total + card.mass, 0);
}

function assertCapAt(value, point, direction) {
  const geometry = value.meshes[0].geometry;
  const group = geometry.groups.find(({ materialIndex }) => materialIndex === 1);
  assert.ok(group, 'Wood mesh has no end-grain material group');
  const index = geometry.index.array;
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;

  for (let offset = group.start; offset < group.start + group.count; offset += 3) {
    const vertices = [index[offset], index[offset + 1], index[offset + 2]];
    const distances = vertices.map((vertex) =>
      new THREE.Vector3().fromBufferAttribute(positions, vertex).sub(point.p).dot(point.t));
    if (!distances.every((distance) => Math.abs(distance) < 2e-5)) continue;
    const facing = vertices.map((vertex) =>
      new THREE.Vector3().fromBufferAttribute(normals, vertex).dot(point.t) * direction);
    if (facing.every((dot) => dot > 0.99)) return;
  }
  assert.fail(`No end-grain triangle faces the expected direction at s=${point.s} m`);
}
