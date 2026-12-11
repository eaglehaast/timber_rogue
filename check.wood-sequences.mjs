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
  createElement: name => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });

const [{ decodeMaple, plantLimb }, { dressBark, dressLimbs }, { DENSITY, loadLeafAtlas }, { createWoodyard }, { classifyLimbBody }] =
  await Promise.all([
    import('./src/maple-library.js'),
    import('./src/bark.js'),
    import('./src/maple.js'),
    import('./src/campfire.js'),
    import('./src/wood-handling.js'),
  ]);
await loadLeafAtlas();

const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const source = maple.stems[0].lows[2].limb;
const bark = dressLimbs(dressBark());

function makeBranch() {
  const limb = plantLimb(source, bark, 0).dress();
  const { mass, com } = limb.weight;
  limb.group.position.copy(com).negate();
  const object = new THREE.Group().add(limb.group);
  object.position.set(4, 0.8, 3);
  const body = { object, limb, harvestMass: mass };
  classifyLimbBody(body);
  body.wood.mass = mass;
  return body;
}

function makeLog() {
  const geometry = new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8);
  const object = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const body = { object, wood: {
    kind: 'log', cm: 80, length: 0.8, radius: 0.04, mass: DENSITY * Math.PI * 0.04 ** 2 * 0.8,
    cutDir: new THREE.Vector3(0, 0, 1), fitsPile: true,
  } };
  let disposed = 0;
  geometry.addEventListener('dispose', () => disposed++);
  return { body, disposed: () => disposed };
}

const scene = new THREE.Scene();
const yard = createWoodyard({ scene, withFence: false });
const firstLog = makeLog(), secondLog = makeLog();
yard.acceptLogIntoWoodpile(firstLog.body, false);
yard.acceptLogIntoWoodpile(secondLog.body, false);
assert.equal(firstLog.body.object.parent, null, 'ожидающее бревно не должно отображаться');
assert.equal(secondLog.body.object.parent, null, 'второе ожидающее бревно не должно отображаться');

const firstBranch = makeBranch(), secondBranch = makeBranch();
const branchMeshes = [firstBranch, secondBranch].map(({ limb }) => ({
  wood: limb.meshes[0],
  leaves: limb.meshes[1],
  woodGeometry: limb.meshes[0].geometry,
  leafGeometry: limb.meshes[1].geometry,
  barkMap: limb.meshes[0].material.map,
  leafMap: limb.meshes[1].material.map,
  cards: limb.cards.length,
  disposed: 0,
}));
for (const entry of branchMeshes) {
  for (const mesh of [entry.wood, entry.leaves]) mesh.geometry.addEventListener('dispose', () => entry.disposed++);
}
const batch = new THREE.Group();
scene.add(batch);
batch.visible = false;
batch.attach(firstBranch.object);
batch.attach(secondBranch.object);
const fuelMass = firstBranch.harvestMass + secondBranch.harvestMass;
const batchBody = {
  object: batch,
  items: [firstBranch, secondBranch].map(body => ({
    object: body.object, limb: body.limb, wood: body.wood, reach: body.wood.length / 2,
  })),
};
yard.sendToCampfire(batchBody);
assert.throws(() => yard.sendToCampfire(batchBody), /древесина уже принята/, 'повторная приёмка партии не дублирует древесину');
assert.equal(batch.parent, null);
assert.equal(firstBranch.object.parent, secondBranch.object.parent, 'ветви ожидают в общей скрытой очереди');
assert.notEqual(firstBranch.object.parent, yard.root, 'ожидающие ветви не должны отображаться');
assert.equal(secondBranch.object.parent.visible, false, 'ожидающие ветви находятся в скрытой группе');

const deposits = [];
const deposit = yard.campfire.deposit.bind(yard.campfire);
yard.campfire.deposit = (...args) => {
  deposits.push(args[2]);
  return deposit(...args);
};

yard.tick(0.01);
assert.equal(firstLog.body.object.parent, yard.root, 'первое бревно начинает двигаться первым');
assert.equal(secondLog.body.object.parent, null, 'следующее бревно ждёт окончания первого');
assert.equal(firstBranch.object.parent, yard.root, 'сжигание ветвей не ждёт укладки брёвен');
assert.notEqual(secondBranch.object.parent, yard.root, 'следующая ветвь ждёт окончания предыдущей');
yard.tick(0.24);
assert.equal(firstLog.body.object.parent, yard.root);
assert.equal(secondLog.body.object.parent, null);
assert.ok(yard.root.children.some(child => child.isPoints), 'при касании создаётся облачко древесной пыли');
const contactRotation = firstLog.body.object.quaternion.clone();
yard.tick(0.03);
assert.ok(firstLog.body.object.quaternion.angleTo(contactRotation) > 0.001, 'покачивание начинается после соприкосновения');
assert.equal(secondLog.body.object.parent, null, 'второе бревно ждёт окончания покачивания');
yard.tick(0.14);
const settledPosition = firstLog.body.object.position.clone();
const settledQuaternion = firstLog.body.object.quaternion.clone();
yard.tick(0.01);
assert.equal(secondLog.body.object.parent, yard.root, 'второе бревно начинает укладываться после первого');
assert.equal(firstLog.body.object.position.distanceTo(settledPosition), 0, 'уложенное бревно остаётся неподвижным');
assert.ok(firstLog.body.object.quaternion.angleTo(settledQuaternion) < 1e-12, 'уложенное бревно не поворачивается повторно');
assert.equal(firstBranch.object.parent, yard.root, 'сгорание продолжается независимо от укладки');

yard.tick(0.5);
yard.tick(0.01);
assert.equal(firstBranch.limb.meshes[0].geometry, branchMeshes[0].woodGeometry);
assert.equal(firstBranch.limb.meshes[1].geometry, branchMeshes[0].leafGeometry);
assert.equal(firstBranch.limb.meshes[0].material.map, branchMeshes[0].barkMap, 'кора сохраняет исходную текстуру');
assert.equal(firstBranch.limb.meshes[1].material.map, branchMeshes[0].leafMap, 'листва сохраняет исходную текстуру');
assert.equal(firstBranch.limb.cards.length, branchMeshes[0].cards, 'листва сохраняет исходную форму и число карточек');
assert.equal(firstBranch.limb.meshes[0].material.transparent, false);
assert.equal(firstBranch.limb.meshes[1].material.transparent, false);
assert.equal(deposits.length, 0, 'угли не прибавляются до полного прогорания ветви');

for (let i = 0; i < 160 && deposits.length === 0; i++) yard.tick(0.1);
assert.equal(deposits.length, 1, 'первая ветвь даёт угли после завершения сгорания');
assert.equal(deposits[0], firstBranch.harvestMass, 'объём углей учитывает массу древесины первой ветви');
assert.equal(firstBranch.object.parent, null, 'прогоревшая ветвь удаляется из сцены');
assert.notEqual(secondBranch.object.parent, yard.root, 'вторая ветвь ещё не появилась в костре');
yard.tick(0.01);
assert.equal(secondBranch.object.parent, yard.root, 'вторая ветвь начинается после прогорания первой');
for (let i = 0; i < 160 && deposits.length < 2; i++) yard.tick(0.1);
assert.equal(deposits.length, 2);
assert.equal(deposits[1], secondBranch.harvestMass);
assert.ok(Math.abs(deposits.reduce((sum, mass) => sum + mass, 0) - fuelMass) < 1e-8);

yard.reset();
assert.equal(firstLog.disposed(), 1);
assert.equal(secondLog.disposed(), 1);
assert.equal(firstBranch.object.parent, null);
assert.equal(secondBranch.object.parent, null);
assert.equal(branchMeshes[0].disposed, 2, 'геометрия первой ветви освобождается после сгорания');
assert.equal(branchMeshes[1].disposed, 2, 'геометрия второй ветви освобождается после сгорания');

const pendingLog = makeLog(), pendingBranch = makeBranch();
let pendingGeometryDisposed = 0;
for (const mesh of pendingBranch.limb.meshes)
  mesh.geometry.addEventListener('dispose', () => pendingGeometryDisposed++);
yard.acceptLogIntoWoodpile(pendingLog.body, false);
yard.sendToCampfire(pendingBranch);
yard.reset();
assert.equal(pendingLog.disposed(), 1, 'сброс освобождает ожидающее бревно');
assert.equal(pendingGeometryDisposed, 2, 'сброс освобождает ожидающую ветвь');
assert.equal(pendingBranch.object.parent, null);

console.log('Две независимые очереди соблюдают последовательность; ветви сохраняют сетки, кору и листву; угли учитывают фактическую массу.');
