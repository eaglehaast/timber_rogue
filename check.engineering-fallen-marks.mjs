import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

globalThis.location = { search: '?stand=engineering&ui=mobile' };
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
const circles = [];
const context = new Proxy({
  arc(x, y, radius) { circles.push({ x, y, radius }); },
  fill() { circles.at(-1).color = this.fillStyle; },
  clearRect() { circles.length = 0; },
  createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }),
}, { get: (target, key) => target[key] ?? (() => {}) });
const otherContext = new Proxy({
  createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }),
}, { get: (target, key) => target[key] ?? (() => {}) });
const elements = new Map(), listeners = {};
function element(key) {
  if (elements.has(key)) return elements.get(key);
  const result = {
    clientWidth: 400, clientHeight: 540,
    prepend() {}, append() {}, cloneNode() { return element(key + '-copy'); },
    firstElementChild: { style: {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 540 }),
    style: { setProperty() {} }, dataset: {},
    children: [0, 1, 2].map(() => ({ getAttribute() {}, setAttribute() {}, classList: { toggle() {} } })),
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener(type, handler) {
      const previous = this[type];
      this[type] = event => { previous?.(event); handler(event); };
    },
    getContext() { return this.className === 'ms-points' ? context : otherContext; },
    querySelector: element,
    querySelectorAll: selector => selector.startsWith('.eng-gap') ? [element(selector + 1), element(selector + 2)] : [],
    insertAdjacentHTML() {}, setPointerCapture() {}, setAttribute() {}, valueAsNumber: 0,
  };
  elements.set(key, result);
  return result;
}
globalThis.window = { devicePixelRatio: 2 };
let created = 0;
globalThis.document = {
  body: element('body'), getElementById: element,
  createElement: tag => element(`created-${tag}-${created++}`), addEventListener() {},
};
globalThis.addEventListener = (type, handler) => { listeners[type] = handler; };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
const { engineeringBench, spatialNodes } = await import('./src/engineering-bench.js');
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const axis = makeAxis([v(-1.5, 0.4, 0), v(1.5, 0.4, 0)], () => 0.12, {});
axis.stem = 0;
const group = new THREE.Group();
group.updateMatrixWorld(true);
const part = { axis, from: 0, to: axis.len };
const limb = {
  group, parts: [part], kerfs: [], shape: [{ axis, from: 0, to: axis.len, r: 0.12 }],
  root: () => 0, stem: 0,
};
const body = { limbs: [limb], asleep: true };
const tree = {
  slot: 0, body: 1, stumps: [], standing: 0, done: true, world: { bodies: [body] },
  stems: [{ crown: { parts: [], group: new THREE.Group() }, lows: [] }],
  base: v(0, 0, 0), upper: new THREE.Group(), root: new THREE.Group(), com: v(0, 4, 0), sway: v(0, 0, 0),
  shape: { radius: 0.2, stems: [{ center: () => v(0, 0, 0), outline: () => 0.2, radius: 0.2, contains: () => true }] },
  voxels: { solid: () => true, cutHigh: -1, version: 0 }, mass: 200,
};
const camera = new THREE.PerspectiveCamera(50, 400 / 540), scene = new THREE.Scene();
const state = { round: tree, trees: [tree], player: { pos: v(0, 0, 1.2), yaw: 0 }, held: 0 };
const game = {
  probe: () => state, enter() {}, clearEngineeringCut() { state.saw = null; },
  engineeringBarEnd: () => v(0, 0, 0),
  setEngineeringPose(pos, yaw, pitch, eye = 1.6) {
    state.player.pos.copy(pos);
    camera.position.copy(pos).setY(eye);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  },
  engineeringAccessRange: () => ({ min: 0, max: 2, reach: 1 }),
  hasFallenWood: () => false,
  setEngineeringCut(point) {
    state.saw = point.resume ?? { target: point, depth: 0, q: new THREE.Quaternion(), edge: point.world, origin: point.world };
  },
  engineeringStick: { side: 0, ahead: 0, reset() {} },
  engineeringCameraHeight: (_, height) => THREE.MathUtils.clamp(height, 0.6, 1.6),
  engineeringBar: () => ({ length: 0.46, width: 0.05 }),
  setEngineeringControl() {}, press() {}, release() {},
};
const nodes = spatialNodes(tree, game.engineeringAccessRange());
assert.ok(nodes.length >= 3, 'у лежащего ствола есть доступные точки');
const bench = engineeringBench({ game, camera, canvas: element('scene'), scene, obstacles: [] });
bench.start();
element('eng-approach').onclick();
assert.ok(state.saw, 'пила установлена на лежащую древесину');
bench.tick(1);
assert.ok(camera.position.distanceTo(state.saw.target.world) > 1, 'камера дальше длины руки');
assert.ok(state.saw.target.world.clone().project(camera).length() < 1, 'камера направлена на выбранное сечение');
assert.ok(circles.some(circle => circle.radius === 8), 'текущая точка видима');
assert.ok(circles.some(circle => circle.radius === 3), 'соседняя доступная точка видима');
const neighbor = circles.find(circle => circle.radius === 3);
const event = {
  button: 0, pointerType: 'touch', pointerId: 1, preventDefault() {},
  clientX: neighbor.x, clientY: neighbor.y,
};
const initial = state.saw.target.s;
element('scene').pointerdown(event);
element('scene').pointerup({ ...event, type: 'pointerup' });
assert.notEqual(state.saw.target.s, initial, 'касание выбирает нарисованную точку');
const partial = state.saw;
partial.depth = 0.02;
const code = partial.target.s > initial ? 'KeyA' : 'KeyD';
listeners.keydown({ code, target: { matches: () => false }, preventDefault() {} });
assert.equal(state.saw.target.s, initial, 'клавиатура возвращает к соседней точке');
bench.tick(1);
assert.ok(circles.some(circle => circle.radius === 8 && circle.color === '#31423c'),
  'текущая точка отличается от остальных');
const saved = circles.find(circle => circle.radius === 5 && circle.color === '#d2783a');
assert.ok(saved, 'незавершённый пропил отмечен отдельным цветом');
const mouse = { ...event, pointerType: 'mouse', pointerId: 2, clientX: saved.x, clientY: saved.y };
element('scene').pointerdown(mouse);
element('scene').pointerup({ ...mouse, type: 'pointerup' });
assert.equal(state.saw, partial, 'мышь возвращает пилу в незавершённый пропил');
bench.tick(1);
const gesture = { ...event, pointerId: 3, clientX: 200, clientY: 270 };
element('scene').pointerdown(gesture);
element('scene').pointermove({ ...gesture, clientX: gesture.clientX + (partial.target.s > initial ? -80 : 80) });
element('scene').pointerup({ ...gesture, type: 'pointerup' });
assert.equal(state.saw.target.s, initial, 'жест перемещает пилу между точками');
element('.ms-out').onclick();
assert.equal(state.saw, null, 'кнопка отхода освобождает пилу');

const logGroup = new THREE.Group();
logGroup.rotation.z = Math.PI / 2;
logGroup.position.set(1.5, 0.4, 0);
logGroup.updateMatrixWorld(true);
const log = {
  group: logGroup, n: 10, m: 10, ny: 150, x0: -0.1, z0: -0.1, floor: 0,
  sums: new Float64Array(150 * 16),
  x: i => -0.1 + (i + 0.5) * 0.02,
  y: row => (row + 0.5) * 0.02,
  z: k => -0.1 + (k + 0.5) * 0.02,
  at: (i, row, k) => i >= 0 && i < 10 && row >= 0 && row < 150 && k >= 0 && k < 10,
};
for (let row = 0; row < log.ny; row++) log.sums[row * 16] = 100;
tree.world.bodies = [{ voxels: log, asleep: true }];
assert.ok(spatialNodes(tree, game.engineeringAccessRange()).filter(node => node.station.log === log).length >= 3,
  'у лежащего комля есть доступные точки');
bench.start();
element('eng-approach').onclick();
assert.equal(state.saw.target.log, log, 'пила установлена на комель');
bench.tick(1);
assert.ok(circles.some(circle => circle.radius === 8), 'текущая точка комля видима');
assert.ok(circles.some(circle => circle.radius === 3), 'соседняя точка комля видима');
element('.ms-out').onclick();

const tiltedAxis = makeAxis([v(0, 0.2, 0), v(0.9, 3.06, 0)], () => 0.12, {});
tiltedAxis.stem = 0;
const tiltedPart = { axis: tiltedAxis, from: 0, to: tiltedAxis.len };
const tiltedLimb = {
  group, parts: [tiltedPart], kerfs: [], shape: [{ axis: tiltedAxis, from: 0, to: tiltedAxis.len, r: 0.12 }],
  root: () => 0, stem: 0,
};
tree.world.bodies = [{ limbs: [tiltedLimb], asleep: true }];
state.player.pos.set(0, 0, 1.2);
const tiltedNodes = spatialNodes(tree, game.engineeringAccessRange());
assert.ok(tiltedNodes.some((node, index) => tiltedNodes.slice(index + 1)
  .some(other => Math.abs(node.point.world.y - other.point.world.y) > 0.46)),
'у наклонённого ствола есть точки с большим перепадом высоты');
bench.start();
element('eng-approach').onclick();
bench.tick(1);
assert.ok(circles.some(circle => circle.radius === 3), 'точки наклонённого ствола не скрыты по высоте');
element('.ms-out').onclick();

const parentAxis = makeAxis([v(-1, 0.4, 0), v(1, 0.4, 0)], () => 0.02, {});
parentAxis.stem = 0;
const parentPart = { axis: parentAxis, from: 0, to: parentAxis.len };
const parentLimb = { group, parts: [parentPart], kerfs: [], shape: [], root: () => 0, stem: 0 };
const sideAxis = makeAxis([v(0, 0.4, 0), v(1.5, 0.4, 0)], () => 0.12,
  { parent: parentAxis, attach: 1, level: 1 });
const sidePart = { axis: sideAxis, from: 0, to: sideAxis.len, cutFrom: true };
const sideLimb = { group, parts: [sidePart], kerfs: [], shape: [], root: () => 0, stem: 0 };
const attachedBody = { limbs: [parentLimb, sideLimb], asleep: true };
tree.world.bodies = [attachedBody];
const sideNodes = spatialNodes(tree, game.engineeringAccessRange())
  .filter(node => node.station.axis === sideAxis);
assert.equal(sideNodes.length, 1, 'у прикреплённой боковой ветви остаётся одна точка');
assert.equal(sideNodes[0].point.s, 0, 'точка прикреплённой ветви расположена у основания');
bench.start();
element('eng-approach').onclick();
assert.equal(state.saw.target.axis, sideAxis, 'пила установлена на боковую ветвь');
bench.tick(1);
assert.ok(circles.some(circle => circle.radius === 8), 'точка боковой ветви видима');
assert.equal(element('.ms-track input').disabled, true, 'нажим прикреплённой ветви отключён');
assert.equal(element('.ms-pitch input').disabled, true, 'наклон прикреплённой ветви отключён');
element('.ms-out').onclick();

tree.world.bodies = [{ limb: sideLimb, asleep: true }];
const detachedNodes = spatialNodes(tree, game.engineeringAccessRange())
  .filter(node => node.station.axis === sideAxis);
assert.deepEqual(detachedNodes.map(node => node.point.s), [.5, 1],
  'самостоятельная ветвь имеет поперечные точки на расстоянии от торцов');
bench.start();
element('eng-approach').onclick();
assert.equal(state.saw.target.axis, sideAxis, 'пила установлена на самостоятельную ветвь');
bench.tick(1);
assert.equal(element('.ms-track input').disabled, false, 'нажим самостоятельной древесины доступен');
assert.equal(element('.ms-pitch input').disabled, false, 'наклон самостоятельной древесины доступен');
assert.ok(circles.some(circle => circle.radius === 8), 'текущая точка самостоятельной ветви видима');
const detachedNeighbor = circles.find(circle => circle.radius === 3);
assert.ok(detachedNeighbor, 'соседняя точка самостоятельной ветви видима');
const before = state.saw.target.s;
const touch = { ...event, pointerId: 4, clientX: detachedNeighbor.x, clientY: detachedNeighbor.y };
element('scene').pointerdown(touch);
element('scene').pointerup({ ...touch, type: 'pointerup' });
assert.notEqual(state.saw.target.s, before, 'касание выбирает другую точку самостоятельной ветви');
console.log('Отметки, выбор, навигация и отход для лежащей древесины проверены.');
