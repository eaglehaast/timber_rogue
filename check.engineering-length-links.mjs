import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels, VOXEL } = await import('./src/trunk.js');
const { Limb } = await import('./src/limbs.js');
const { woodLengths, formatWoodLength } = await import('./src/engineering-length.js');
const { makeAxis } = await import('./src/axis.js');

const bytes = gunzipSync(await readFile('assets/maples/20-2.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
assert.equal(maple.shape.stems.length, 2);
const limbs = maple.stems.map(({ crown }) =>
  new Limb(crown.parts, [], { skin: [], cloud: crown.cloud, zone: mapleZone, legacyLeaves: false }));
const log = new TrunkVoxels(maple.shape, mapleZone - .6, [], 30);
const station = { kind: 'log', log, body: { logs: [log], limbs } };
const lengths = woodLengths(station, 50);
assert.equal(lengths[0].cm, 100);
assert.equal(lengths[1].fitsPile, false);
assert.deepEqual(lengths[1].ends.map(end => end.stem), [0, 1]);
assert.notEqual(lengths[1].ends[0].cm, lengths[1].ends[1].cm);
assert.equal(formatWoodLength(lengths[1]),
  `1: ${lengths[1].ends[0].cm} · 2: ${lengths[1].ends[1].cm} см`);
assert.deepEqual(woodLengths({ ...station, body: { ...station.body, limbs: [...limbs].reverse() } }, 50), lengths);
const firstStem = limbs[0].parts.find(part => part.axis.stem === 0);
const cutAt = limbs[0].root(firstStem.axis) + 1;
const diagram = woodLengths(station, 50, true);
const atCrown = woodLengths({ kind: 'branch', axis: firstStem.axis, part: firstStem,
  limb: limbs[0], body: station.body }, cutAt, true);
assert.equal(diagram[0].cm + diagram[1].ends[0].cm, atCrown[0].cm + atCrown[1].cm);
const piece = limbs[0].split(firstStem.axis, cutAt);
const afterSplit = woodLengths(station, 50);
assert.ok(afterSplit[1].ends[0].cm < lengths[1].ends[0].cm);
assert.equal(afterSplit[1].ends[1].cm, lengths[1].ends[1].cm);
const piecePart = piece.parts.find(part => part.axis === firstStem.axis);
const pieceStation = { kind: 'branch', axis: firstStem.axis, part: piecePart, limb: piece, body: { limb: piece } };
const pieceLengths = woodLengths(pieceStation, cutAt + .5);
assert.equal(pieceLengths[0].cm, 50);
assert.ok(pieceLengths[1].cm < lengths[1].ends[0].cm);

const broken = limbs.map(limb => ({ parts: limb.parts, root: axis => limb.root(axis) }));
broken[0] = { ...broken[0], root: axis => limbs[0].root(axis) + .5 };
assert.throws(() => woodLengths({ ...station, body: { logs: [log], limbs: broken } }, 50),
  /ось ствола 0 начинается/);
const separated = { ...limbs[0].parts.find(part => part.axis.stem !== undefined), cutFrom: true };
assert.throws(() => woodLengths({ ...station, body: { logs: [log], limbs: [{ parts: [separated] }] } }, 50),
  /ось ствола 0 отделена/);

// В общей группе могут остаться одни боковые ветви: они не продолжают ось комля.
const sideOnly = { ...station, body: { logs: [log], limbs: [{ parts: [{ axis: {} }] }] } };
const standalone = woodLengths(sideOnly, 50);
assert.deepEqual(standalone.map(({ cm }) => cm), [100, 158]);
assert.equal(standalone[1].ends, undefined);

const axis = stem => {
  const result = makeAxis([new THREE.Vector3(stem, 0, 0), new THREE.Vector3(stem, 1.5, 0), new THREE.Vector3(stem, 3, 0)], () => .1, {});
  result.stem = stem;
  return result;
};
const axes = [axis(0), axis(1)];
const rows = new Float64Array(100 * 16);
for (let row = 0; row < 100; row++) rows[row * 16] = 1;
const uneven = {
  n: 2, m: 1, ny: 100, floor: 0, sums: rows,
  x: i => i, z: () => 0,
  shape: { inside: x => x === 0 ? 1 : 2 },
  at: (i, row) => row >= 0 && row < 100 && (i === 0 || row < 51 || row >= 60),
};
const unevenLimbs = axes.map(axis => ({
  parts: [{ axis, from: 2, to: 3 }],
  root: () => 2,
}));
const unevenStation = { kind: 'log', log: uneven, body: { logs: [uneven], limbs: unevenLimbs } };
const unevenLengths = woodLengths(unevenStation, 50);
assert.deepEqual(unevenLengths[1].ends.map(end => end.cm), [198, 180],
  'для каждой оси учитывается её первый занятый слой после пропила');
assert.equal(unevenLengths[0].cm, Math.round(50 * VOXEL * 100));
console.log('Две оси, разные фактические границы и отсутствие связи проверены.');
