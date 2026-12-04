import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { Kerf } = await import('./src/limbs.js');
const { findResumableCut } = await import('./src/cut-resume.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const axis = maple.stems[1].lows[1].limb.parts[0].axis;
const s = 1.041379013;

const savedCut = {
  origin: new THREE.Vector3(0, 0, 0),
  pinched: false,
  depth: 0.024,
  frame: { normal: new THREE.Vector3(0, 0, 1), along: new THREE.Vector3(0, 1, 0) },
};
const freshCut = {
  origin: new THREE.Vector3(0, 0, 0),
  pinched: false,
  depth: 0,
  frame: savedCut.frame,
};
const cutBasis = cut => cut.frame;
assert.strictEqual(findResumableCut([savedCut], freshCut, cutBasis, 0.98, 0.03), savedCut);
assert.equal(findResumableCut([savedCut], freshCut, cutBasis, 0.98, 0.03).depth, 0.024);
const otherDirection = { ...freshCut, frame: { normal: new THREE.Vector3(1, 0, 0), along: new THREE.Vector3(0, 1, 0) } };
assert.strictEqual(findResumableCut([savedCut], otherDirection, cutBasis, 0.98, 0.03), otherDirection);
assert.strictEqual(findResumableCut([{ ...savedCut, pinched: true }], freshCut, cutBasis, 0.98, 0.03), freshCut);

const preview = Kerf.preview(axis, s);
assert.strictEqual(Kerf.preview(axis, s), preview, 'same hovered section must reuse its preview');
assert.equal(preview.isPreview, true);
assert.equal(preview.wood, undefined, 'hover must not allocate the damage mask');
assert.equal(preview.cut, undefined, 'hover must not allocate the cut mask');
assert.equal(preview.mark, undefined, 'hover must not create slit geometry');

const expected = new Kerf(axis, s);
assert.deepEqual(preview.center, expected.center);
assert.deepEqual(preview.normal, expected.normal);
assert.deepEqual(preview.radii, expected.radii);
assert.deepEqual(preview.outline, expected.outline);
assert.equal(preview.r, expected.r);

preview.materialize();
assert.equal(preview.isPreview, false);
assert.deepEqual(preview.wood, expected.wood);
assert.deepEqual(preview.cut, expected.cut);
assert.equal(preview.left, expected.left);

const basis = {
  origin: preview.center.clone(),
  along: preview.point.n.clone(),
  side: preview.point.b.clone(),
};
const firstVolume = preview.carve(basis, -0.02, 0.03, 0.08);
const expectedVolume = expected.carve(basis, -0.02, 0.03, 0.08);
assert.equal(firstVolume, expectedVolume);
assert.deepEqual(preview.cut, expected.cut);
assert.deepEqual(
  preview.mark.geometry.attributes.position.array,
  expected.mark.geometry.attributes.position.array,
);
assert.deepEqual(preview.mark.geometry.index.array, expected.mark.geometry.index.array);
assert.ok(firstVolume > 0, 'the first cut must remove wood');

assert.notStrictEqual(Kerf.preview(axis, s), preview, 'a committed section must not be reused as a hover preview');
assert.equal(Kerf.preview(axis, s).isPreview, true);

const trunkBasis = {
  origin: new THREE.Vector3(0, 0.705, 0),
  along: new THREE.Vector3(-1, 0, 0),
  side: new THREE.Vector3(0, 0, 1),
  normal: new THREE.Vector3(0, 1, 0),
};
function firstTrunkCut(buildBeforeCut) {
  const trunk = new TrunkVoxels(maple.shape, mapleZone, []);
  trunk.standing = true;
  if (buildBeforeCut) trunk.remesh();
  const volume = trunk.carve(trunkBasis, 0, 0.02, 0.7);
  const pieces = trunk.breakLoose();
  trunk.remesh();
  return { trunk, volume, pieces };
}
const oldTrunkPath = firstTrunkCut(true);
const deferredTrunkPath = firstTrunkCut(false);
assert.ok(oldTrunkPath.volume > 0);
assert.equal(deferredTrunkPath.volume, oldTrunkPath.volume);
assert.deepEqual(deferredTrunkPath.trunk.data, oldTrunkPath.trunk.data);
assert.deepEqual(deferredTrunkPath.pieces.map(({ length }) => length), oldTrunkPath.pieces.map(({ length }) => length));
assert.equal(deferredTrunkPath.trunk.cutLow, oldTrunkPath.trunk.cutLow);
assert.equal(deferredTrunkPath.trunk.cutHigh, oldTrunkPath.trunk.cutHigh);
assert.deepEqual(
  deferredTrunkPath.trunk.group.children[0].geometry.attributes.position.array,
  oldTrunkPath.trunk.group.children[0].geometry.attributes.position.array,
);
assert.deepEqual(
  deferredTrunkPath.trunk.group.children[0].geometry.index.array,
  oldTrunkPath.trunk.group.children[0].geometry.index.array,
);

console.log('cut interface checks ok');
