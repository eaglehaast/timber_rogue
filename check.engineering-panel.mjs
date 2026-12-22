import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const { section } = await import('./src/physics.js');
const { gapSides } = await import('./src/engineering-gap.js');
const { showGapArrows, remainingStrength } = await import('./src/engineering-bench.js');
const { drawPlan } = await import('./src/engineering-drawing.js');
const bytes = gunzipSync(await readFile('assets/maples/20-0.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
voxels.standing = true; voxels.body = 1;
const side = new THREE.Vector3(0, 0, -1), along = new THREE.Vector3(-1, 0, 0);
const normal = side.clone().cross(along);
const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, normal));
const edge = new THREE.Vector3(.1, 1.005, 0);
voxels.carve({ origin: edge, side, along, normal }, -.05, 0, .7);
const tree = { voxels, sec: section(voxels), lean: {}, upper: new THREE.Group() };
const saw = { edge, q, depth: .1 };
tree.upper.position.y = -.002;
assert.equal(showGapArrows('work', saw), true);
assert.ok(gapSides(tree, saw, .7, .05).every(sample => sample && sample.change < -.001));
assert.equal(showGapArrows('work', { ...saw, depth: 0 }), false);
assert.equal(showGapArrows('work', { ...saw, limb: {} }), false);
assert.equal(showGapArrows('survey', saw), false);
assert.equal(showGapArrows('work', null), false);

const strengthAt=lean=>remainingStrength({lean,sec:{intact:[{}]},stems:[{}],standing:1,voxels:{cutHigh:0}});
assert.ok(Math.abs(strengthAt({ load: .6 }).percent - 40) < 1e-10);
assert.ok(Math.abs(strengthAt({ load: .8 }).percent - 20) < 1e-10);
assert.ok(strengthAt({ load: .3, balanced: true }).percent < 100);
assert.ok(strengthAt({ load: .3 }).percent > strengthAt({ load: .8 }).percent);

function mapDirection(dir) {
  const arcs = [], labels = [];
  const context = new Proxy({}, { get(target, key) {
    if (key === 'arc') return (...args) => arcs.push(args);
    if (key === 'fillText') return label => labels.push(label);
    return target[key] ?? (() => {});
  } });
  const mappedTree = { base: new THREE.Vector3(), shape: { radius: .2 } };
  drawPlan(context, mappedTree, { spread: 5 }, { dir, reach: 13, half: .3 },
    { pos: new THREE.Vector3(1, 0, 0), yaw: 0 }, [], [mappedTree]);
  assert.deepEqual(labels, ['2 м']);
  return arcs[0];
}
assert.ok(Math.abs(mapDirection(new THREE.Vector3(1, 0, 0))[3] + .3) < 1e-10);
assert.ok(Math.abs(mapDirection(new THREE.Vector3(0, 0, 1))[3] - (Math.PI / 2 - .3)) < 1e-10);
console.log('Панель: условия стрелок, измеренная щель и запас прочности проверены.');
