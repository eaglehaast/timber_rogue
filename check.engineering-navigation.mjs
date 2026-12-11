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

const { chooseSpatialNeighbor, spatialNodes } = await import('./src/engineering-bench.js');
const camera = new THREE.PerspectiveCamera();
const reach = 1;
const choose = (from, candidates, direction) =>
  chooseSpatialNeighbor(from, candidates, direction, camera, reach);
const point = (station, row, side, x, y, z, s = 0) => ({
  station, row, side, point: { world: new THREE.Vector3(x, y, z), y, s },
});
const trunk = (stemIndex = 0) => ({ kind: 'trunk', stemIndex });
const current = point(trunk(), 4, 2, 0, 0, 0);
const up = point(trunk(), 5, 2, 0, .15, 0);
const down = point(trunk(), 3, 2, 0, -.15, 0);
assert.strictEqual(choose(current, [up, down], 'up'), up);
assert.strictEqual(choose(current, [up, down], 'down'), down);
const wideTrunkSide = point(trunk(), 4, 3, .55, 0, 0);
assert.strictEqual(choose(current, [wideTrunkSide], 'right'), wideTrunkSide,
  'соседняя сторона толстого ствола не ограничена межучастковой досягаемостью');

camera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const cameraRight = point(trunk(1), 4, 2, 0, 0, -.15);
assert.strictEqual(choose(current, [cameraRight], 'right'), cameraRight);
camera.quaternion.identity();

const limb = {}, axis = { id: 1 }, part = {};
const branch = (s, x, y) => point({ kind: 'branch', stemIndex: 0, limb, axis, part, attachmentRow: 4 }, 0, 0, x, y, 0, s);
const branchCurrent = branch(1, 0, 0);
const along = branch(1.15, .1, .1), back = branch(.85, -.1, -.1);
assert.strictEqual(choose(branchCurrent, [along, back], 'up'), along);
assert.strictEqual(choose(branchCurrent, [along, back], 'right'), along);
assert.strictEqual(choose(branchCurrent, [along, back], 'down'), back);
assert.strictEqual(choose(branchCurrent, [along, back], 'left'), back);

const nearBranchAxis = { id: 2 }, branchPart = {};
const branchNode = (s, x, y) => point({ kind: 'branch', stemIndex: 0, limb, axis: nearBranchAxis, part: branchPart, attachmentRow: 4 }, 0, 0, x, y, 0, s);
const trunkUp = point(trunk(), 5, 2, 0, .15, 0);
const trunkSide = point(trunk(), 4, 3, .15, 0, 0);
const branchBestFar = branchNode(1, .1, .2);
const branchNearWorse = branchNode(2, .12, .15);
const branchEqualNear = branchNode(3, .05, .1);
assert.strictEqual(choose(current, [trunkSide, branchBestFar], 'right'), branchBestFar,
  'при совпадающем направлении ветвь выигрывает у обхода по окружности');
assert.strictEqual(choose(current, [trunkUp, branchBestFar], 'up'), trunkUp,
  'переход на ветвь не подменяет отдельное движение вверх по стволу');
assert.strictEqual(choose(current, [branchNearWorse, branchBestFar], 'up'), branchBestFar,
  'из ветвей выбирается лучше совпадающая с направлением');
assert.strictEqual(choose(current, [branchBestFar, branchEqualNear], 'up'), branchEqualNear,
  'при равном совпадении выбирается ближайшая ветвь');

const adjacentStem = point(trunk(1), 4, 2, .4, 0, 0);
const remoteStem = point(trunk(2), 4, 2, 1.01, 0, 0);
assert.strictEqual(choose(current, [adjacentStem, remoteStem], 'right'), adjacentStem);
const nearlyAlongView = point({ kind: 'branch', stemIndex: 0, limb, axis, part, attachmentRow: 4 }, 0, 0, 1e-8, 0, -.15, 1.3);
assert.strictEqual(choose(current, [nearlyAlongView], 'right'), nearlyAlongView);

const { attachGame } = await import('./src/main.js');
const { engineeringBench } = await import('./src/engineering-bench.js');
const { VOXEL } = await import('./src/trunk.js');
const cameraForGame = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
const game = await attachGame({
  scene, camera: cameraForGame, ground: () => 0,
  groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }],
  study: { engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture() },
});
assert.equal(game.engineeringAccessRange().reach, reach, 'переходы используют игровую дальность пилы');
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
assert.ok(nextTarget.world.distanceTo(firstTarget.world) <= reach);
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
const singleInitialTarget = targets.at(-1);
cut();
const branchResumeSaw = game.probe().saw;
get('eng-back').onclick();
get('eng-approach').onclick();
tick(50);
assert.strictEqual(game.probe().saw, branchResumeSaw);
get('eng-back').onclick();
const oldCutNode = spatialNodes(singleTree, game.engineeringAccessRange(), new Map()).find(node =>
  node.station.kind === 'trunk'
    && node.station.stemIndex === singleInitialTarget.stemIndex
    && Math.abs(node.point.y - singleInitialTarget.y) < 1e-6
    && Math.abs(node.point.azimuth - singleInitialTarget.azimuth) < 1e-6);
assert.ok(oldCutNode, 'частичный пропил оставляет доступную точку для возобновления');
const savedHistory = new Map([[
  `${oldCutNode.station.stemIndex}/trunk/${oldCutNode.row}/${oldCutNode.side}`, [],
]]);
assert.ok(spatialNodes(singleTree, game.engineeringAccessRange(), savedHistory)
  .some(node => node.station.stemIndex === oldCutNode.station.stemIndex
    && node.row === oldCutNode.row && node.side === oldCutNode.side),
'история возобновления сохраняет точку, пока в сечении осталось дерево');
const outward = new THREE.Vector3(Math.cos(singleInitialTarget.azimuth), 0, Math.sin(singleInitialTarget.azimuth));
const cutAlong = outward.clone().negate();
const cutSide = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), outward);
const cutNormal = new THREE.Vector3().crossVectors(cutSide, cutAlong);
const removedVolume = singleTree.voxels.carve({
  origin: singleInitialTarget.world.clone().sub(singleTree.base)
    .add(new THREE.Vector3(0, VOXEL - .001, 0)),
  along: cutAlong, side: cutSide, normal: cutNormal,
}, 0, 2, game.engineeringBar().length);
assert.ok(removedVolume > 0, 'публичная операция геометрии удаляет древесину у старого пропила');
const removedCutNodes = spatialNodes(singleTree, game.engineeringAccessRange(), savedHistory);
assert.ok(!removedCutNodes.some(node =>
  node.station.kind === 'trunk'
    && node.station.stemIndex === singleInitialTarget.stemIndex
    && node.row === oldCutNode.row
    && node.side === oldCutNode.side),
'история пропила не возвращает физически удалённую точку');
await game.regrow(() => 27 / 2 ** 32);
bench.start();
get('eng-approach').onclick();
tick(50);
const branchRoute = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp'];
let branchTransition;
for (let i = 0; i < 40; i++) {
  const previous = targets.at(-1);
  key(branchRoute[i % branchRoute.length]); tick(25);
  const next = targets.at(-1);
  if (next !== previous && next.kind === 'branch') {
    branchTransition = { previous, next };
    break;
  }
}
assert.ok(branchTransition, 'на одноствольном клёне доступна живая ветвь');
assert.equal(branchTransition.previous.kind, 'trunk');
const branchTransitionDistance = branchTransition.previous.world.distanceTo(branchTransition.next.world);
assert.ok(branchTransitionDistance <= reach,
  'реальное соединение ствола с ветвью попадает в игровую дальность');
const branchLimb = branchTransition.next.limb;
const branchAxis = branchTransition.next.axis;
const splitAt = branchTransition.next.s + Math.min(.15, (branchTransition.next.part.to - branchTransition.next.s) / 2);
const detachedPart = branchLimb.split(branchAxis, splitAt).dress();
branchLimb.dress();
assert.ok(detachedPart.parts.length > 0, 'публичная операция отделяет ветвевую часть');
const afterSplitNodes = spatialNodes(game.probe().trees[0], game.engineeringAccessRange(), new Map());
assert.ok(!afterSplitNodes.some(node =>
  node.station.limb === branchLimb && node.station.axis === branchAxis && node.point.s >= splitAt),
'отделённая часть исключена из доступных ветвевых точек');
key('ArrowRight'); tick(25);
assert.equal(targets.at(-1).kind, 'trunk', 'возврат со свежей границы отделения ведёт к стволу');

console.log(`Пространственная навигация: ветка примыкает на ${branchTransitionDistance.toFixed(3)} м; камера, толстый ствол, удалённая древесина, пропилы и актуальность частей после отделения проверены.`);
