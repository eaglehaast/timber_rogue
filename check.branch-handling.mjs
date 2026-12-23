import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

class ImageMock {
  addEventListener(name, fn) { this[`on${name}`] = fn; }
  removeEventListener() {}
  set src(value) { this._src = value; queueMicrotask(() => this.onload?.()); }
  get src() { return this._src; }
}
globalThis.window = globalThis;
globalThis.location = { search: '' };
globalThis.document = {
  createElementNS: () => new ImageMock(),
  createElement: (name) => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });

const [{ AUTO_BREAK_MIN_LENGTH, Limb, detachedAxisLength }, { Body }, { decodeMaple, plantLimb }, { classifyLimbBody, dragBranch }, { createWoodyard }] =
  await Promise.all([
    import('./src/limbs.js'),
    import('./src/bodies.js'),
    import('./src/maple-library.js'),
    import('./src/wood-handling.js'),
    import('./src/campfire.js'),
  ]);
await (await import('./src/maple.js')).loadLeafAtlas();

const mainAxis = {}, childAxis = {};
const boundary = { parts: [
  { axis: mainAxis, from: 0.4, to: 2.4 },
  { axis: childAxis, from: 0.2, to: 1.69 },
] };
assert.equal(detachedAxisLength(boundary, mainAxis, 0.9), AUTO_BREAK_MIN_LENGTH);
assert.ok(detachedAxisLength(boundary, mainAxis, 0.9) >= AUTO_BREAK_MIN_LENGTH, '1.5 м ровно допустимы');
assert.ok(detachedAxisLength(boundary, mainAxis, 0.900001) < AUTO_BREAK_MIN_LENGTH, 'короче 1.5 м не отделяется');
assert.equal(detachedAxisLength(boundary, mainAxis, 0.3), 2, 'точка до начала части не укорачивает её');
assert.equal(detachedAxisLength(boundary, childAxis, 0.2), 1.49, 'дочернюю ось измеряем отдельно от длинной основной оси');
const secondFracture = { parts: [{ axis: mainAxis, from: 1.4, to: 2.9 }] };
assert.equal(detachedAxisLength(secondFracture, mainAxis, 1.4), AUTO_BREAK_MIN_LENGTH, 'повторная поломка измеряет оставшуюся часть');
assert.ok(detachedAxisLength(secondFracture, mainAxis, 1.400001) < AUTO_BREAK_MIN_LENGTH);

const candidatesAxis = {
  level: 1,
  parent: null,
  points: [
    { s: 0.01, r: 0.1, t: new THREE.Vector3(1, 0, 0) },
    { s: 0, r: 0.1, t: new THREE.Vector3(1, 0, 0) },
  ],
};
const candidates = new Limb([{ axis: candidatesAxis, from: 0, to: AUTO_BREAK_MIN_LENGTH }], [], {
  skin: null, cloud: new THREE.Vector3(), zone: 0,
});
candidates.root = () => 0;
candidates.forces = () => ({ F: new THREE.Vector3(1e8, 0, 0), M: new THREE.Vector3() });
assert.equal(
  candidates.weakest([{ axis: candidatesAxis, s: AUTO_BREAK_MIN_LENGTH }], () => new THREE.Vector3(), AUTO_BREAK_MIN_LENGTH).s,
  0,
  'поиск исключает короткое сечение и допускает ровно 1,5 м',
);

candidates.parts[0].cutFrom = true;
assert.equal(
  candidates.weakest([{ axis: candidatesAxis, s: AUTO_BREAK_MIN_LENGTH }], () => new THREE.Vector3(), AUTO_BREAK_MIN_LENGTH),
  null,
  'повторный излом по свободному торцу создал бы пустой обломок',
);

const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const source = maple.stems[0].lows[2].limb;
const shortPart = source.parts.find(({ axis, from, to }) =>
  axis.level >= 1 && to - from >= 0.35 && to - from < AUTO_BREAK_MIN_LENGTH);
assert.ok(shortPart, 'В образце нет короткой ветви для проверки ручного распила');

const original = plantLimb(source, new THREE.MeshBasicMaterial(), 0);
const cutAt = shortPart.from + (shortPart.to - shortPart.from) * 0.35;
const branch = original.split(shortPart.axis, cutAt);
assert.ok(branch.cards.length > 0, 'Короткая ветвь после ручного распила должна сохранять свои листья');
assert.ok(branch.parts.length > 1, 'Образец должен включать боковые веточки для проверки поленницы');
branch.dress();
original.dress();
assert.equal(branch.cards.length + original.cards.length, source.cards.length, 'распил сохраняет все листья на одной из частей');

const { mass, com, inertia } = branch.weight;
branch.group.position.copy(com).negate();
const object = new THREE.Group().add(branch.group);
const body = new Body(object, {
  mass,
  inertia,
  position: com.clone(),
  quaternion: new THREE.Quaternion(),
  capsules: branch.shape.map(({ a, b, r, soft }) => ({
    a: a.clone().sub(com), b: b.clone().sub(com), r, soft,
  })),
});
body.limb = branch;
classifyLimbBody(body);

const leafMesh = branch.meshes[1];
const leafCards = branch.cards.length;
const leafVertices = leafMesh.geometry.attributes.position.count;
const world = { root: { position: new THREE.Vector3() }, height: () => 0 };
dragBranch(body, world, new THREE.Vector3(1, 0, 1), new THREE.Vector3(0, 0, 1), 0.1);
body.object.updateMatrixWorld(true);

assert.ok(leafCards > 0);
assert.equal(branch.cards.length, leafCards, 'переноска не удаляет листья с ветви');
assert.equal(leafMesh.geometry.attributes.position.count, leafVertices, 'переноска сохраняет сетку листвы');
assert.equal(leafMesh.visible, true);
assert.equal(leafMesh.parent, branch.group, 'листва остаётся дочерней сеткой той же ветви');

const yard = createWoodyard({ scene: new THREE.Scene(), withFence: false });
body.wood = { fitsPile: true, radius: 0.03, cutDir: new THREE.Vector3(0, 0, 1), cm: 80 };
yard.acceptLogIntoWoodpile(body);
assert.ok(branch.parts.length > 1, 'укладка в поленницу сохраняет боковые веточки');
assert.equal(branch.cards.length, leafCards, 'укладка в поленницу сохраняет листву');
assert.equal(leafMesh.parent, branch.group, 'листва остаётся на той же ветви после укладки');

console.log('Минимум 1,5 м соблюдён; короткая отпиленная ветвь сохраняет структуру и листву при переноске и укладке.');
