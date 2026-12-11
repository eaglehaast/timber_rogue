import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
const { decodeMaple, plantLimb, mapleRadii, variantsPerRadius, mapleZone } = await import('./src/maple-library.js');
const { trunkData, preparePlain } = await import('./tools/prepare-trunk.mjs');
const { PlainTrunk, TrunkVoxels, readTrunkShape } = await import('./src/trunk.js');
const { growMaple } = await import('./tools/grow-maple.mjs');
const { seed, random } = await import('./src/random.js');
const { prepareCrown } = await import('./src/art-fall.js');
const { Limb } = await import('./src/limbs.js');

function compareLimb(resource, original) {
  assert.deepEqual(resource.weight, original.weight);
  assert.deepEqual(resource.shape.map(cap => [cap.axis.id, cap.a, cap.b, cap.r, cap.soft]),
    original.shape.map(cap => [cap.axis.id, cap.a, cap.b, cap.r, cap.soft]));
  assert.equal(resource.cards.length, original.cards.length);
  for (const [axis, tail] of original.tails) assert.deepEqual(resource.tails.get(resource.parts.find(p => p.axis.id === axis.id).axis), tail);
  original.meshes.forEach(({ geometry }, index) => {
    assert.deepEqual(resource.geometry[index].index.array, geometry.index.array);
    for (const [key, attr] of Object.entries(geometry.attributes))
      assert.deepEqual(resource.geometry[index].attributes[key].array, attr.array);
  });
}

let count = 0;
for (const cm of mapleRadii) {
  for (let variant = 0; variant < variantsPerRadius; variant++) {
    const bytes = gunzipSync(await readFile('assets/maples/' + cm + '-' + variant + '.bin.gz'));
    const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    seed(937 + cm * 11 + variant);
    const shape = readTrunkShape(trunkData(cm / 100, mapleZone, random() * Math.PI * 2));
    assert.deepEqual(preparePlain(shape, mapleZone).stems, maple.plain.stems);
    const { crowns } = growMaple(shape, mapleZone, 12, mapleZone - 0.03);
    crowns.forEach((source, index) => {
      const settings = { zone: mapleZone, cloud: source.cloud, skin: [] };
      const { limb, breaks } = prepareCrown(source, settings);
      const stem = maple.stems[index];
      compareLimb(stem.crown, limb);
      const lows = source.lows.map(low => new Limb(low.parts, low.cards, { ...settings, cloud: low.cloud }).dress());
      [...lows, ...breaks.map(low => low.limb)].forEach((low, slot) => compareLimb(stem.lows[slot].limb, low));
    });
    const source = maple.stems[0].crown;
    const first = plantLimb(source, [], 0), other = plantLimb(source, [], 0);
    assert.equal(first.meshes[0].geometry, other.meshes[0].geometry);
    let disposed = false;
    other.meshes[0].geometry.addEventListener('dispose', () => { disposed = true; });
    const branch = first.parts.find(part => part.axis.level === 1);
    const cut = (branch.from + branch.to) / 2;
    const far = first.split(branch.axis, cut).dress();
    first.dress();
    assert(!disposed && !other.parts.some(part => part.axis === branch.axis && part.to === cut));
    assert(Math.abs(first.weight.mass + far.weight.mass - other.weight.mass) < 1e-7);
    assert.equal(other.cards.length, first.cards.length + far.cards.length);
    const plain = new PlainTrunk(maple.shape, mapleZone, undefined, maple.plain);
    const before = plain.measure();
    const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
    voxels.carve({ origin: new THREE.Vector3(0, 0.705, 0), along: new THREE.Vector3(1, 0, 0),
      side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(0, 1, 0) }, -2, 2, 4);
    assert(voxels.version > 0);
    assert.deepEqual(plain.measure(), before);
    count++;
  }
}
console.log('Форма, вес, сетки, отделение ветки и пропил проверены для образцов:', count);
