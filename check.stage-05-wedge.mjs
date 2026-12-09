import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const { DENSITY } = await import('./src/maple.js');
const { LogCut } = await import('./src/log-cut.js');
const { section, leaning, torn } = await import('./src/physics.js');
const { Kerf } = await import('./src/limbs.js');
const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const weightFor = (sample, voxels) => 9.81 * (
  sample.stems.reduce((mass, s, i) => mass + ((voxels.body & (1 << i)) ? s.weight.mass : 0), 0)
  + DENSITY * voxels.measure(voxels.body, voxels.middle).volume
);
const trunk = new TrunkVoxels(maple.shape, mapleZone, []);
trunk.standing = true;
trunk.remesh();

const angle = 0.6, length = 0.32;
const first = {
  origin: new THREE.Vector3(0.3, 0.705, 0),
  along: new THREE.Vector3(-1, 0, 0),
  side: new THREE.Vector3(0, 0, 1),
  normal: new THREE.Vector3(0, 1, 0),
};
const second = {
  origin: new THREE.Vector3(0.3, 0.705 + Math.tan(angle) * length, 0),
  along: new THREE.Vector3(-Math.cos(angle), -Math.sin(angle), 0),
  side: new THREE.Vector3(0, 0, 1),
  normal: new THREE.Vector3(-Math.sin(angle), Math.cos(angle), 0),
};
const hash = (array) => createHash('sha256').update(array).digest('hex');
const initialVolume = trunk.measure().volume;
const results = [];

for (const [name, basis, from, to] of [
  ['first', first, 0, length],
  ['second-partial', second, 0, 0.24 / Math.cos(angle)],
  ['second-complete', second, 0.24 / Math.cos(angle), length / Math.cos(angle)],
]) {
  const start = performance.now();
  const volume = trunk.carve(basis, from, to, 0.7);
  const afterCarve = performance.now();
  const pieces = trunk.breakLoose();
  const afterBreak = performance.now();
  trunk.body = trunk.cutStems(3);
  const cutSection = section(trunk);
  assert.equal(trunk.body, 3);
  assert.equal(cutSection.all.length, 65);
  assert.equal(cutSection.intact.length, 15);
  const afterSection = performance.now();
  trunk.remesh();
  const afterRemesh = performance.now();
  results.push({
    name, removedVolume: volume, loosePieces: pieces.length,
    fibres: { all: cutSection.all.length, intact: cutSection.intact.length },
    pieceVoxels: pieces.map((piece) => piece.data.reduce((sum, value) => sum + value, 0)),
    trunkHash: hash(trunk.data),
    pieceHashes: pieces.map((piece) => hash(piece.data)),
    carveMs: afterCarve - start, breakMs: afterBreak - afterCarve,
    sectionMs: afterSection - afterBreak, remeshMs: afterRemesh - afterSection,
  });
  if (name !== 'second-complete') assert.equal(pieces.length, 0);
  else {
    assert.equal(pieces.length, 1);
    const piece = pieces[0], form = piece.form();
    assert.equal(results[2].pieceVoxels[0], 29);
    assert.ok(form.balls.length > 0);
    const removed = results.reduce((sum, result) => sum + result.removedVolume, 0);
    assert.ok(Math.abs(trunk.measure().volume + form.volume + removed - initialVolume) < 1e-10);
    const row = Math.floor(piece.ny / 2);
    const logCut = new LogCut(piece, row);
    const before = piece.measure().volume;
    const basis = {
      origin: logCut.center.clone(), along: new THREE.Vector3(1, 0, 0),
      side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(0, 1, 0),
    };
    const removedFromPiece = logCut.carve(basis, -2, 2, 4);
    assert.ok(removedFromPiece > 0);
    assert.equal(logCut.through, true);
    assert.equal(logCut.carve(basis, -2, 2, 4), 0);
    assert.ok(Math.abs(before - piece.measure().volume - removedFromPiece) < 1e-10);
  }
}
assert.equal(results[0].removedVolume / 0.02 ** 3, 50);
assert.equal(results[1].removedVolume / 0.02 ** 3, 14);
assert.equal(results[2].removedVolume / 0.02 ** 3, 50);
assert.deepEqual(results.map((result) => result.trunkHash), [
  'b1ea2a760962df7655599b23fcc30b643db20441a25e9232504cd71242673851',
  'faa142ee74d96d857e6621cca1a689846a7ae9a5d960df2a20b9d8e6025230a2',
  '6a319ba6246586087bcf38efe401bf6796b419d0df35b4524abf30fa47f04742',
]);
assert.equal(results[2].pieceHashes[0], '02e97d1ad14b81e0afd7e56d99b5d2aac21d34811062a5a4d27277392fc91033');

const varied = new TrunkVoxels(maple.shape, mapleZone, []);
let state = 0x12345678;
const random = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 0x100000000;
};
const volumes = [];
for (let i = 0; i < 36; i++) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    (random() - 0.5) * 0.7, random() * Math.PI * 2, (random() - 0.5) * 0.7,
  ));
  const basis = {
    origin: new THREE.Vector3((random() - 0.5) * 0.4, 0.45 + random() * 0.6, (random() - 0.5) * 0.4),
    along: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    side: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    normal: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
  };
  volumes.push(varied.carve(basis, -random() * 0.1, random() * 0.25, 0.1 + random() * 0.6));
}
const variedHash = createHash('sha256')
  .update(varied.data).update(varied.gap).update(varied.gapLow).update(varied.gapHigh).update(varied.normals)
  .update(JSON.stringify(volumes)).digest('hex');
assert.equal(variedHash, 'a6b85f37eed3684b44e2baa6b574fea11b53a465396248ee68af9d4abca3eb8f');

const fork = new TrunkVoxels(maple.shape, mapleZone, []);
fork.standing = true;
const intact = fork.data.slice();
const y = 2;
const stem = maple.shape.stems[0].center(y);
const away = stem.clone().sub(maple.shape.stems[1].center(y)).setY(0).normalize();
const crosscut = {
  origin: stem.clone().addScaledVector(away, 0.14).setY(y + 0.005),
  along: away.clone().negate(), side: new THREE.Vector3(-away.z, 0, away.x),
  normal: new THREE.Vector3(0, 1, 0),
};
fork.carve(crosscut, 0, 0.16, 0.25);
fork.body = fork.cutStems(3);
assert.equal(fork.body, 1);
const sec = section(fork);
const lean = leaning(sec, stem.clone().addScaledVector(away, 0.3), weightFor(maple, fork));
assert.ok(lean.load >= 1);
assert.ok(sec.intact.length > 0);
const tear = torn(sec, lean);
assert.ok(tear.split > 0 && tear.fibres.length > 0);
const tongue = new Set(tear.fibres.map(({ col }) => col));
fork.splinter(tongue, tear.split);
const beforeSeparation = fork.measure().volume;
const upper = fork.splitTop(fork.middle * 0.02, tongue, tear.split, true);
assert.ok(Math.abs(beforeSeparation - fork.measure().volume - upper.measure().volume) < 1e-10);
for (let id = 0; id < fork.data.length; id++) {
  if (fork.owner[id] === 2) assert.equal(fork.data[id], intact[id], `Second stem changed at ${id}`);
}
assert.ok(upper.measure().volume > 0);

const axis = maple.stems[1].lows[1].limb.parts[0].axis;
const kerf = new Kerf(axis, 1.041379013);
const branchVolumes = [];
for (let i = 0; i < 36; i++) {
  const az = random() * Math.PI * 2, c = Math.cos(az), s = Math.sin(az);
  const origin = kerf.center.clone().addScaledVector(kerf.point.n, (random() - 0.5) * 0.2)
    .addScaledVector(kerf.point.b, (random() - 0.5) * 0.2);
  const along = kerf.point.n.clone().multiplyScalar(c).addScaledVector(kerf.point.b, s);
  const side = kerf.point.n.clone().multiplyScalar(-s).addScaledVector(kerf.point.b, c);
  branchVolumes.push(kerf.carve({ origin, along, side }, -random() * 0.1, random() * 0.1, random() * 0.2));
}
const branchHash = createHash('sha256').update(kerf.cut).update(JSON.stringify(branchVolumes))
  .update(kerf.mark.geometry.attributes.position.array).update(kerf.mark.geometry.index.array).digest('hex');
assert.equal(branchHash, 'fbe97351c082de2ffb36ce4d2ff85823b53b9ca36294e09c6b95323887fbe5c1');

for (const [along, side] of [
  [new THREE.Vector3(), new THREE.Vector3()],
  [kerf.point.n, kerf.point.n],
  [kerf.point.n, kerf.point.n.clone().addScaledVector(kerf.point.b, 1e-12)],
  [kerf.point.b, new THREE.Vector3()],
]) {
  const cut = new Kerf(axis, 1.041379013);
  const origin = cut.center.clone();
  const [ex, ey] = cut.flat(origin), [ax, ay] = cut.flat(along, true), [sx, sy] = cut.flat(side, true);
  const expected = cut.cut.slice();
  for (let j = 0; j < cut.N; j++) for (let i = 0; i < cut.N; i++) {
    const vx = cut.x(i) - ex, vy = cut.x(j) - ey, d = vx * ax + vy * ay;
    if (d >= -0.02 && d <= 0.03 && Math.abs(vx * sx + vy * sy) <= 0.04) expected[j * cut.N + i] = 1;
  }
  cut.carve({ origin, along, side }, -0.02, 0.03, 0.08);
  assert.deepEqual(cut.cut, expected);
}

const thickBytes = gunzipSync(await readFile('assets/maples/30-0.bin.gz'));
const thickMaple = decodeMaple(thickBytes.buffer.slice(thickBytes.byteOffset, thickBytes.byteOffset + thickBytes.byteLength));
const thick = new TrunkVoxels(thickMaple.shape, mapleZone, []);
thick.standing = true;
const thickStem = thickMaple.shape.stems[0].center(y);
const thickAway = thickStem.clone().sub(thickMaple.shape.stems[1].center(y)).setY(0).normalize();
thick.carve({
  origin: thickStem.clone().addScaledVector(thickAway, 0.28).setY(y + 0.005),
  along: thickAway.clone().negate(), side: new THREE.Vector3(-thickAway.z, 0, thickAway.x),
  normal: new THREE.Vector3(0, 1, 0),
}, 0, 0.36, 0.6);
thick.body = thick.cutStems(3);
assert.equal(thick.body, 1);
const thickSection = section(thick);
const thickLean = leaning(thickSection, thickStem.clone().addScaledVector(thickAway, -0.5), weightFor(thickMaple, thick));
const thickTear = torn(thickSection, thickLean);
assert.ok(thickLean.load >= 1 && thickTear.split > 0.05 && thickTear.fibres.length > 0);
const thickTongue = new Set(thickTear.fibres.map(({ col }) => col));
const beforeSplinter = thick.measure().volume;
thick.splinter(thickTongue, thickTear.split);
const afterSplinter = thick.measure().volume;
assert.ok(afterSplinter < beforeSplinter);
const thickUpper = thick.splitTop(thick.middle * 0.02, thickTongue, thickTear.split, true);
assert.ok(Math.abs(afterSplinter - thick.measure().volume - thickUpper.measure().volume) < 1e-10);
const endTriangles = (value) => value.chunks.flatMap(({ mesh }) => mesh.geometry.groups)
  .filter(({ materialIndex }) => materialIndex === 1).reduce((sum, group) => sum + group.count / 3, 0);
assert.ok(endTriangles(thick) > 0 && endTriangles(thickUpper) > 0);
console.log(JSON.stringify({
  sample: '12-1', initialVolume, results, variedHash, branchHash,
  fork: { body: fork.body, intactFibres: sec.intact.length, tearFibres: tear.fibres.length, split: tear.split },
  thickSplinter: { load: thickLean.load, split: thickTear.split, removedVolume: beforeSplinter - afterSplinter },
}, null, 2));
