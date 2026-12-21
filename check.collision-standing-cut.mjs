import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style = { setProperty() {} }; this.dataset = {}; this.children = []; this.textContent = '';
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    this.clientWidth = 1280; this.clientHeight = 800;
  }
  get valueAsNumber() { return Number(this.value); }
  set valueAsNumber(value) { this.value = String(value); }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  getAttribute(key) { return this[key]; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
  insertAdjacentHTML() {}
  setPointerCapture() {}
  decode() { return Promise.resolve(); }
  matches() { return false; }
  querySelector() { return this.selected ??= new Element(); }
  querySelectorAll(selector) {
    if (selector === 'button') return Array.from({ length: 5 }, () => new Element());
    if (selector.includes('path') || selector.includes('eng-gap')) return [new Element(), new Element()];
    return [];
  }
  getContext() {
    return new Proxy({
      getImageData: (_, __, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, key) => target[key] ?? (() => {}) });
  }
  set src(value) {
    this._src = value; this.width = this.height = 64;
    queueMicrotask(() => this.dispatchEvent(new Event('load')));
  }
  get src() { return this._src; }
}

const elements = new Map(), events = new EventTarget();
const get = id => {
  if (!elements.has(id)) elements.set(id, new Element());
  return elements.get(id);
};
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.window = globalThis;
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element(), getElementById: get, createElement: () => new Element(), createElementNS: () => new Element(),
});
globalThis.Image = globalThis.Option = Element;
globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const { attachGame } = await import('./src/main.js');
const { engineeringBench } = await import('./src/engineering-bench.js');
const { crownEnvelope, fallPlan } = await import('./src/engineering-drawing.js');
const { pointAt, DENSITY } = await import('./src/maple.js');
const { VOXEL } = await import('./src/trunk.js');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const study = {
  engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() {}, onImpact() {}, onLand() {},
};
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, normal) => normal.set(0, 1, 0),
  walkable: () => true, treePlots: [{ x: 0, z: 0, r: .2 }, { x: 4, z: 0, r: .2 }], study,
});
await game.regrow(() => 27 / 2 ** 32);
game.enter({ x: 0, z: 2 }, 0, false, false);
const [falling, standing] = game.probe().trees;
const initialParts = standing.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)])
  .reduce((count, limb) => count + limb.parts.length, 0);
study.fell(new THREE.Vector3(1, 0, 0));
let now = 0;
for (let i = 0; i < 130; i++) game.tick(now += 40, .04);
assert.ok(falling.done, 'первое дерево упало');
assert.equal(standing.standing, 1, 'повреждённое дерево осталось стоять');
assert.equal(standing.world.bodies.length, 3, 'при столкновении отделились три крупные ветви');
const limbs = standing.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)]);
assert.ok(limbs.reduce((count, limb) => count + limb.parts.length, 0) < initialParts);
assert.ok(limbs.some(limb => limb.weight.mass === 0), 'осталась ветвь без учитываемой массы');
const weighted = limbs.filter(limb => limb.weight.mass > 0);
const expectedMass = weighted.reduce((sum, limb) => sum + limb.weight.mass, 0);
const expectedCenter = weighted.reduce((sum, limb) => sum.addScaledVector(limb.weight.com, limb.weight.mass),
  new THREE.Vector3()).divideScalar(expectedMass);
assert.ok(Math.abs(standing.stems[0].mass - expectedMass) < 1e-8);
assert.ok(standing.stems[0].com.distanceTo(expectedCenter) < 1e-8);
assert.ok(standing.com.toArray().every(Number.isFinite), 'центр массы стоящего дерева конечен');
assert.ok(standing.stems[0].inertia.elements.every(Number.isFinite), 'инерция стоящего ствола конечна');

const bench = engineeringBench({
  game, camera, scene, canvas: get('scene'), reset: () => {}, obstacles: [], spawn: { x: 4, z: 2 },
});
bench.start();
assert.strictEqual(game.probe().round, standing);
get('eng-approach').onclick();
for (let i = 0; i < 50; i++) { game.tick(now += 20, .02); bench.tick(.02); }
assert.equal(get('engineering-stand').dataset.phase, 'work', 'вход в пиление');
assert.equal(game.probe().saw.tree, standing);
const version = standing.voxels.version;
const key = (type, code) => {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { code });
  Object.defineProperty(event, 'target', { value: get('scene') });
  events.dispatchEvent(event);
};
key('keydown', 'Space');
for (let i = 0; i < 8; i++) { game.tick(now += 20, .02); bench.tick(.02); }
key('keyup', 'Space');
assert.ok(standing.voxels.version > version, 'пила удаляет древесину');
assert.ok(game.probe().saw.depth > 0, 'пропил углубился');
get('eng-back').onclick();
assert.equal(get('engineering-stand').dataset.phase, 'survey', 'игрок отошёл');
assert.equal(game.probe().mode, 'free');
assert.equal(game.probe().saw, null);
game.tick(now += 20, .02);
bench.tick(.02);

async function removeCrown(seed, stemIndex) {
  await game.regrow(() => seed / 2 ** 32);
  game.enter({ x: 0, z: 2 }, 0, false, false);
  const tree = game.probe().trees[0], stem = tree.stems[stemIndex];
  const limbs = [stem.crown, ...stem.lows.map(low => low.limb)];
  for (const limb of limbs) {
    if (limb.weight.mass === 0) continue;
    const axis = limb.parts[0].axis, s = limb.root(axis), point = pointAt(axis, s), radial = point.n.clone();
    game.setEngineeringCut({
      kind: 'branch', limb, axis, s, radial, tilt: 0,
      contact: point.p.clone().addScaledVector(radial, point.r),
    }, tree);
    game.press();
    for (let frame = 0; frame < 500 && game.probe().saw; frame++) game.tick(now += 20, .02);
    assert.equal(game.probe().saw, null, 'ветвь отделена');
  }
  assert.ok(limbs.every(limb => limb.weight.mass === 0), 'у ствола не осталось массы кроны');
  assert.equal(stem.mass, 0);
  assert.equal(stem.com, null, 'у отсутствующей массы нет центра');
  assert.equal(stem.inertia, null, 'у отсутствующей массы нет момента инерции');
  assert.ok(tree.com.toArray().every(Number.isFinite), 'центр дерева определён по оставшейся древесине');
  assert.ok(Number.isFinite(tree.spin), 'инерция дерева конечна');
  return tree;
}

function assertTreeMass(tree) {
  const zoneMass = tree.zoneStats.count * DENSITY * VOXEL ** 3;
  const otherStems = tree.stems.filter((other, index) => other.mass > 0 && (tree.body & (1 << index)));
  const expected = new THREE.Vector3(tree.zoneStats.x, tree.zoneStats.y, tree.zoneStats.z)
    .multiplyScalar(DENSITY * VOXEL ** 3);
  for (const other of otherStems) expected.addScaledVector(other.com, other.mass);
  expected.divideScalar(zoneMass + otherStems.reduce((sum, other) => sum + other.mass, 0));
  assert.ok(tree.com.distanceTo(expected) < 1e-8, 'центр рассчитан по комлю и остальным стволам');
}

const bare = await removeCrown(27, 0);
assertTreeMass(bare);
game.setEngineeringCut({ stemIndex: 0, y: 1.105, azimuth: 0, tilt: 0 }, bare);
game.press();
for (let frame = 0; frame < 8; frame++) game.tick(now += 20, .02);
game.release();
assert.ok(game.probe().saw.depth > 0, 'ствол без кроны можно пилить');
game.clearEngineeringCut();
assert.equal(game.probe().mode, 'free');
await game.regrow(() => 29 / 2 ** 32);
game.enter({ x: 0, z: 2 }, 0, false, false);
const fork = game.probe().trees[0];
assert.equal(fork.stems.length, 2);
Object.assign(fork.stems[0], { mass: 0, com: null, inertia: null });
const plan = fallPlan(fork, crownEnvelope(fork), { stemIndex: 0, stemMask: 1, depth: 0 }, 1.1);
assert.ok(plan.dir.toArray().every(Number.isFinite));
assert.ok(plan.other.dir.toArray().every(Number.isFinite));
const expectedDirection = fork.voxels.measure(1).center.add(fork.sway)
  .sub(fork.shape.stems[0].center(1.1)).setY(0).normalize();
assert.ok(plan.dir.distanceTo(expectedDirection) < 1e-8, 'направление определяется по массе древесины');
game.setEngineeringCut({ stemIndex: 0, y: .705, azimuth: 0, tilt: 0 }, fork);
game.press();
for (let frame = 0; frame < 8; frame++) game.tick(now += 20, .02);
game.release();
assert.ok(fork.com.toArray().every(Number.isFinite));
assert.ok(Number.isFinite(fork.spin));
assert.equal(fork.body, 3, 'общая опора объединяет оба стоящих ствола');
assert.ok(fork.stems[1].mass > 0, 'масса второй кроны участвует в расчёте');
assertTreeMass(fork);
await game.regrow(() => 29 / 2 ** 32);
game.enter({ x: 0, z: 2 }, 0, false, false);
const invalid = game.probe().trees[0];
invalid.stems[0].mass = NaN;
game.setEngineeringCut({ stemIndex: 0, y: .705, azimuth: 0, tilt: 0 }, invalid);
game.press();
assert.throws(() => game.tick(now += 20, .02), /некорректная масса ствола NaN/,
  'нечисловая масса не пропускается как нулевая');
console.log('Столкновение, пиление, отход и дерево без массы кроны проверены.');
