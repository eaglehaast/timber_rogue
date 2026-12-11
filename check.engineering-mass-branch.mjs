import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { engineeringMassShadow } from './src/engineering-mass-shadow.js';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }),
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
};
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });
const { decodeMaple, mapleZone, plantLimb } = await import('./src/maple-library.js');
const { PlainTrunk } = await import('./src/trunk.js');
const { DENSITY } = await import('./src/maple.js');
const { combine } = await import('./src/limbs.js');
const bytes = gunzipSync(await readFile('assets/maples/20-0.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const stem = maple.stems[0], crown = plantLimb(stem.crown, [], 0, false);
const lows = stem.lows.filter(low => low.y >= 1.65).map(low => ({
  ...low, limb: plantLimb(low.limb, [], 0, false),
}));
const branch = lows.find(low => low.y <= 2 && low.limb.weight.mass > 10).limb;
const part = branch.parts.find(item => item.axis.level === 1);
const cut = Math.max(branch.root(part.axis), part.from) + .025;
const trunk = new PlainTrunk(maple.shape, mapleZone, undefined, maple.plain).measure(1, 0);
const center = () => {
  const weight = combine([crown, ...lows.map(low => low.limb)].map(limb => limb.weight));
  return weight.com.clone().multiplyScalar(weight.mass).addScaledVector(trunk.center, trunk.volume * DENSITY)
    .divideScalar(weight.mass + trunk.volume * DENSITY);
};
const scene = new THREE.Scene(), shadow = engineeringMassShadow(scene);
const tree = { com: center(), root: new THREE.Group(), upper: new THREE.Group(), base: new THREE.Vector3() };
shadow.update(tree);
const mesh = scene.getObjectByName('engineering-mass-shadow'), before = mesh.position.clone();
tree.saw = { position: new THREE.Vector3(10, 0, 0) };
shadow.update(tree);
assert.deepEqual(mesh.position.toArray(), before.toArray());
const removed = branch.split(part.axis, cut).dress();
branch.dress();
tree.com = center();
shadow.update(tree);
assert.ok(removed.weight.mass > 20);
assert.ok(mesh.position.distanceTo(before) > .01);
console.log(`Отделено ${removed.weight.mass.toFixed(2)} кг; след изменился на ${mesh.position.distanceTo(before).toFixed(4)} м.`);
