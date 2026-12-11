import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style = {}; this.dataset = {}; this.children = []; this.textContent = '';
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    this.clientWidth = 1280; this.clientHeight = 800;
  }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  getAttribute(key) { return this[key]; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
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
  body: new Element(), getElementById: get,
  createElement: () => new Element(), createElementNS: () => new Element(),
});
globalThis.Image = globalThis.Option = Element;
globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.AudioContext = class { state = 'running'; };
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const { chooseSpatialNeighbor } = await import('./src/engineering-bench.js');
const camera = new THREE.PerspectiveCamera();
const point = (station, row, side, x, y, z, s = 0) => ({
  station, row, side, point: { world: new THREE.Vector3(x, y, z), y, s },
});
const trunk = (stemIndex = 0) => ({ kind: 'trunk', stemIndex });
const current = point(trunk(), 4, 2, 0, 0, 0);
const up = point(trunk(), 5, 2, 0, .15, 0);
const down = point(trunk(), 3, 2, 0, -.15, 0);
assert.strictEqual(chooseSpatialNeighbor(current, [up, down], 'up', camera), up);
assert.strictEqual(chooseSpatialNeighbor(current, [up, down], 'down', camera), down);

camera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const cameraRight = point(trunk(1), 4, 2, 0, 0, -.15);
assert.strictEqual(chooseSpatialNeighbor(current, [cameraRight], 'right', camera), cameraRight);
camera.quaternion.identity();

const limb = {}, axis = { id: 1 }, part = {};
const branch = (s, x, y) => point({ kind: 'branch', stemIndex: 0, limb, axis, part }, 0, 0, x, y, 0, s);
const branchCurrent = branch(1, 0, 0);
const along = branch(1.15, .1, .1), back = branch(.85, -.1, -.1);
assert.strictEqual(chooseSpatialNeighbor(branchCurrent, [along, back], 'up', camera), along);
assert.strictEqual(chooseSpatialNeighbor(branchCurrent, [along, back], 'right', camera), along);
assert.strictEqual(chooseSpatialNeighbor(branchCurrent, [along, back], 'down', camera), back);
assert.strictEqual(chooseSpatialNeighbor(branchCurrent, [along, back], 'left', camera), back);

const nearBranchAxis = { id: 2 }, branchPart = {};
const branchNode = (s, z) => point({ kind: 'branch', stemIndex: 0, limb, axis: nearBranchAxis, part: branchPart }, 0, 0, 0, .15, z, s);
const trunkUp = point(trunk(), 5, 2, 0, .15, 0);
const fartherBranch = branchNode(1, .12), nearerBranch = branchNode(2, .04);
assert.strictEqual(chooseSpatialNeighbor(current, [trunkUp, fartherBranch, nearerBranch], 'up', camera), nearerBranch);

const adjacentStem = point(trunk(1), 4, 2, .4, 0, 0);
const remoteStem = point(trunk(2), 4, 2, .46, 0, 0);
assert.strictEqual(chooseSpatialNeighbor(current, [adjacentStem, remoteStem], 'right', camera), adjacentStem);
const nearlyAlongView = point({ kind: 'branch', stemIndex: 0, limb, axis, part }, 0, 0, 1e-8, 0, -.15, 1.3);
assert.strictEqual(chooseSpatialNeighbor(current, [nearlyAlongView], 'right', camera), nearlyAlongView);

const { attachGame } = await import('./src/main.js');
const { engineeringBench } = await import('./src/engineering-bench.js');
const cameraForGame = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
const game = await attachGame({
  scene, camera: cameraForGame, ground: () => 0,
  groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }],
  study: { engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture() },
});
await game.regrow(() => 29 / 2 ** 32);
const targets = [], setCut = game.setEngineeringCut;
game.setEngineeringCut = target => { targets.push(target); setCut(target); };
const bench = engineeringBench({ game, camera: cameraForGame, scene, canvas: get('scene'), reset: () => game.regrow(() => 29 / 2 ** 32), obstacles: [] });
let now = 0;
const tick = (count = 1) => {
  for (let i = 0; i < count; i++) { game.tick(now += 20, .02); bench.tick(.02); }
};
const key = code => {
  const event = new Event('keydown', { cancelable: true });
  Object.assign(event, { code });
  Object.defineProperty(event, 'target', { value: get('scene') });
  events.dispatchEvent(event);
};
const cut = () => {
  const version = game.probe().round.voxels.version;
  game.press(); tick(8); game.release();
  assert.ok(game.probe().saw.depth > 0);
  assert.ok(game.probe().round.voxels.version > version);
};

bench.start();
get('eng-approach').onclick();
tick(50);
const firstTarget = targets.at(-1);
assert.equal(firstTarget.kind, 'trunk');
cut();
const firstSaw = game.probe().saw;
get('eng-back').onclick();
get('eng-approach').onclick();
tick(50);
assert.strictEqual(game.probe().saw, firstSaw, 'повторный подход возобновляет повреждённую точку');

const targetCount = targets.length;
key('ArrowUp'); tick(25);
assert.ok(targets.length > targetCount, 'пространственная навигация находит соседнюю точку');
const nextTarget = targets.at(-1);
assert.ok(Math.abs(nextTarget.world.y - firstTarget.world.y) >= .14, 'движение вверх выбирает другой пояс');
assert.ok(nextTarget.world.distanceTo(firstTarget.world) <= .45);
assert.equal(get('engineering-stand').dataset.phase, 'work');
assert.notEqual(get('eng-message').textContent, 'Участок отделился.');
key('KeyE'); tick(1);
assert.equal(get('eng-angle').textContent, '+30°', 'соседний пропил сохраняет отдельный угол');
cut();

const liveTree = game.probe().trees[0];
assert.ok(liveTree.shape.stems.length > 1, 'интеграционный сценарий использует многоствольный клён');
await game.regrow(() => 27 / 2 ** 32);
bench.start();
get('eng-approach').onclick();
tick(50);
const singleTree = game.probe().trees[0];
assert.equal(singleTree.shape.stems.length, 1, 'маршрут к ветви проверяется на одноствольном клёне');
cut();
const branchStartSaw = game.probe().saw;
get('eng-back').onclick();
get('eng-approach').onclick();
tick(50);
assert.strictEqual(game.probe().saw, branchStartSaw);
const branchRoute = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp'];
let reachedBranch = false;
for (let i = 0; i < 40; i++) {
  key(branchRoute[i % branchRoute.length]); tick(25);
  if (targets.at(-1).kind === 'branch') { reachedBranch = true; break; }
}
assert.ok(reachedBranch, 'на одноствольном клёне доступна живая ветвь');
key('ArrowRight'); tick(25);
assert.equal(targets.at(-1).kind, 'trunk', 'обратное направление возвращает с ветви на ствол');

console.log('Пространственная навигация: камера, диагональная ветвь, переходы ствол↔ветвь, многоствольный клён, близкие/удалённые оси и реальные пропилы проверены.');
