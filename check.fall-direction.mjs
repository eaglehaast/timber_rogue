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
const { leaning, fallDirection, section: cutSection } = await import('./src/physics.js');
const fibre = (x, gap = 0) => ({ x, z: 0, gap });
function section(intactXs) {
  const intact = new Set(intactXs);
  const all = [-0.1, -0.05, 0.05, 0.1].map(x => fibre(x, intact.has(x) ? 0 : 1));
  return { all, intact: all.filter(f => !f.gap) };
}
const direction = (sec, x) => leaning(sec, new THREE.Vector3(x, 0, 0), 0.1).u.x;

const sameSide = section([0.05, 0.1]);
assert.ok(direction(sameSide, 0.3) > 0, 'смещение массы сохраняет направление при сильном наклоне');
assert.ok(direction(sameSide, 0.02) < 0, 'смещение остаточного сечения может изменить слабое направление массы');
assert.ok(direction(section([-0.1, -0.05]), 0.02) > 0, 'смена стороны пропила меняет геометрический вклад');
assert.ok(direction(section([0.1]), 0.03) > 0, 'уменьшение доли недопила ослабляет геометрический вклад');
assert.ok(direction(sameSide, 0.02) < 0, 'повторный расчёт даёт то же направление без случайного шума');
const shared = leaning(sameSide, new THREE.Vector3(0.02, 0, 0), 0.1);
const forecastDirection = fallDirection(shared), startedDirection = fallDirection(shared);
assert.deepEqual(forecastDirection.toArray(), shared.u.toArray());
assert.deepEqual(startedDirection.toArray(), forecastDirection.toArray(), 'прогноз и начало падения получают один вектор');

const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const y = 2, stem = maple.shape.stems[0].center(y);
const away = stem.clone().sub(maple.shape.stems[1].center(y)).setY(0).normalize();
const UP = new THREE.Vector3(0, 1, 0);
function cut(sideSign, depth, angle) {
  const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
  voxels.standing = true;
  const outward = away.clone().multiplyScalar(sideSign);
  const side = UP.clone().cross(outward);
  const along = outward.clone().negate().multiplyScalar(Math.cos(angle)).addScaledVector(UP, Math.sin(angle));
  const normal = side.clone().cross(along);
  const origin = stem.clone().addScaledVector(outward, 0.14).setY(y + 0.005);
  voxels.carve({ origin, along, side, normal }, 0, depth, 0.25);
  voxels.body = voxels.cutStems(3);
  const sec = cutSection(voxels);
  return { sec, lean: leaning(sec, stem.clone().addScaledVector(away, 0.02), voxels.radius) };
}
const shallow = cut(1, 0.1, 0);
const deep = cut(1, 0.24, 0);
const tilted = cut(1, 0.24, 0.5);
const opposite = cut(-1, 0.24, 0);
assert.notEqual(shallow.sec.intact.length, deep.sec.intact.length, 'глубина меняет геометрию недопила');
assert.notDeepEqual(shallow.lean.u.toArray(), deep.lean.u.toArray(), 'глубина меняет результат направления');
assert.notDeepEqual(deep.lean.u.toArray(), tilted.lean.u.toArray(), 'наклон пропила меняет остаточное сечение и направление');
assert.notDeepEqual(deep.lean.u.toArray(), opposite.lean.u.toArray(), 'сторона пропила меняет остаточное сечение и направление');
console.log('Направление падения: масса, сторона, глубина и угол пропила проверены');
