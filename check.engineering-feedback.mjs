import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const { section } = await import('./src/physics.js');
const { gapSides } = await import('./src/engineering-gap.js');
const { remainingStrength } = await import('./src/engineering-bench.js');
const { drawPlan } = await import('./src/engineering-drawing.js');
const bytes = gunzipSync(await readFile('assets/maples/20-0.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const up = new THREE.Vector3(0, 1, 0);

for (const azimuth of [0, Math.PI / 4, Math.PI / 2]) {
  for (const tilt of [0, Math.PI / 6, -Math.PI / 4]) {
    const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
    voxels.standing = true; voxels.body = 1;
    const outward = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    const side = up.clone().cross(outward);
    const along = outward.clone().negate().multiplyScalar(Math.cos(tilt)).addScaledVector(up, Math.sin(tilt));
    const normal = side.clone().cross(along);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, normal));
    const edge = outward.clone().multiplyScalar(.1).setY(1.005);
    const saw = { edge, q, depth: .1 };
    voxels.carve({ origin: edge, side, along, normal }, -.05, 0, .7);
    const tree = { voxels, sec: section(voxels), lean: {}, upper: new THREE.Group() };
    let samples = gapSides(tree, saw, .7, .05);
    assert.ok(samples.every(Boolean));
    assert.ok(samples.every(sample => Math.abs(sample.change) < 1e-12));
    assert.ok(samples[0].point.clone().sub(edge).dot(side) < 0);
    assert.ok(samples[1].point.clone().sub(edge).dot(side) > 0);
    tree.upper.position.y = .003;
    samples = gapSides(tree, saw, .7, .05);
    assert.ok(samples.every(sample => Math.abs(sample.change - .003) < 1e-12));
    tree.upper.position.y = -.002;
    samples = gapSides(tree, saw, .7, .05);
    assert.ok(samples.every(sample => Math.abs(sample.change + .002) < 1e-12));
    if (azimuth === 0 && tilt === 0) {
      tree.upper.position.y = 0;
      tree.upper.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .03);
      samples = gapSides(tree, saw, .7, .05);
      assert.ok(samples[0].change * samples[1].change < 0, 'наклон раскрывает одну сторону и сжимает другую');
    }
    const onlyLeft = { ...tree, sec: { all: tree.sec.all.filter(f => new THREE.Vector3(f.x, 1, f.z).sub(edge).dot(side) < 0) } };
    assert.equal(gapSides(onlyLeft, saw, .7, .05)[1], null);
    assert.deepEqual(gapSides(tree, { ...saw, limb: {} }, .7, .05), [null, null]);
    assert.deepEqual(gapSides(tree, { ...saw, depth: 0 }, .7, .05), [null, null]);
  }
}

const intact = { intact: [{}] }, cut = { intact: [] };
assert.equal(remainingStrength(null, null), null);
assert.equal(remainingStrength({ load: null }, intact), null);
assert.deepEqual(remainingStrength({ load: 0, balanced: true }, intact), { percent: 100, color: 'green' });
assert.equal(remainingStrength({ load: .599 }, intact).color, 'green');
assert.equal(remainingStrength({ load: .6 }, intact).color, 'ochre');
assert.equal(remainingStrength({ load: .8 }, intact).color, 'red');
assert.equal(remainingStrength({ load: 1 }, intact).percent, 0);
assert.equal(remainingStrength({ load: 1.1 }, intact).percent, 0);
assert.equal(remainingStrength({ load: -.1 }, intact).percent, 100);
assert.equal(remainingStrength({ load: .8 }, cut), null);
assert.throws(() => remainingStrength({ load: NaN }, intact), /неверная нагрузка/);

const paths = [], context = new Proxy({}, { get(target, key) {
  if (key === 'moveTo' || key === 'lineTo') return (...args) => paths.push([key, ...args]);
  return target[key] ?? (() => {});
} });
const house = { kind: 'house', x: 5, z: -11, yaw: -.35, w: 6, d: 9 };
const fence = { kind: 'fence', points: [[-20, 0], [-20, 12.5], [20, 12.5], [20, 0]] };
const mappedTree = { base: new THREE.Vector3(), com: new THREE.Vector3(), shape: { radius: .2 } };
drawPlan(context, mappedTree, { traces: [], spread: 5 }, { dir: new THREE.Vector3(), reach: 13, half: 0 },
  { pos: new THREE.Vector3(), yaw: 0 }, [house, fence], [mappedTree]);
const scale = 66 / 13;
const corner = new THREE.Vector3(-3, 0, -4.5).applyAxisAngle(up, house.yaw).add(new THREE.Vector3(house.x, 0, house.z));
assert.ok(Math.abs(paths[0][1] - (138 + corner.x * scale)) < 1e-10);
assert.ok(Math.abs(paths[0][2] - (81 + corner.z * scale)) < 1e-10);
assert.deepEqual(paths[5], ['moveTo', 138 - 20 * scale, 81]);
assert.deepEqual(paths[6], ['lineTo', 138 - 20 * scale, 81 + 12.5 * scale]);
console.log('Индикация: обе стороны, поворот пилы, отсутствие данных, ветвь и предел опоры проверены.');
