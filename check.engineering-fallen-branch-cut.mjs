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
const { engineeringBench, fallenBranchCutSide, spatialNodes } = await import('./src/engineering-bench.js');
const { mobileSaw } = await import('./src/mobile-saw.js');
const { makeAxis } = await import('./src/axis.js');
const { pointAt } = await import('./src/maple.js');

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const sideCases = [
  { name: 'свободная', height: 1.4, direction: v(1, 0, 0) },
  { name: 'на земле', height: 0.1, direction: v(1, 0, 0) },
  { name: 'опорная', height: 0.45, direction: v(0.7, -0.5, 0) },
  { name: 'направленная вниз', height: 1.1, direction: v(0.2, -0.9, 0) },
];
for (const { name, height, direction } of sideCases) {
  const axis = makeAxis([v(0, 0, 0), direction], () => 0.08, { level: 1 });
  const group = new THREE.Group();
  group.position.y = height;
  group.updateMatrixWorld(true);
  const limb = { group };
  const s = axis.len / 2;
  const radial = fallenBranchCutSide(limb, axis, s);
  const worldSide = radial.clone().transformDirection(group.matrixWorld);
  const tangent = pointAt(axis, s).t;
  assert.ok(Number.isFinite(worldSide.x + worldSide.y + worldSide.z), `${name}: сторона конечна`);
  assert.ok(Math.abs(worldSide.dot(tangent)) < 1e-8, `${name}: шина входит поперёк оси`);
  assert.ok(worldSide.y > 0, `${name}: выбрана верхняя сторона, удалённая от земли`);
}

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
let falls = 0, now = 0;
const study = {
  engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() { falls++; }, onImpact() {}, onLand() {},
};
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, normal) => normal.set(0, 1, 0),
  walkable: () => true, treePlots: [{ x: 0, z: 0, r: 0.2 }], study,
});
await game.regrow(() => 27 / 2 ** 32);
const tree = game.probe().trees[0];
const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset: () => {}, obstacles: [] });
bench.start();
study.fell(v(1, 0, 0));
for (let i = 0; i < 180 && !tree.done; i++) game.tick(now += 40, 0.04);
assert.ok(tree.done, 'дерево повалено обычной механикой');
bench.landed();

const body = tree.world.bodies.find(item => item.limbs?.length && item.logs?.length);
assert.ok(body, 'найдено лежащее дерево с ветвями');
body.park();
tree.root.updateWorldMatrix(true, true);
const branch = spatialNodes(tree, game.engineeringAccessRange()).find(node =>
  node.station.body === body && node.station.kind === 'branch'
  && node.station.axis.level === 1 && node.station.axis.stem === undefined);
assert.ok(branch, 'доступна одна точка пропила у основания ветви');
assert.equal(branch.station.topOnly, true);
const savedSide = fallenBranchCutSide(branch.station.limb, branch.station.axis, branch.point.s);
assert.ok(savedSide.distanceTo(branch.point.radial) < 1e-8, 'точка использует автоматически выбранную сторону');

const stemContinuation = spatialNodes(tree, game.engineeringAccessRange()).find(node =>
  node.station.body === body && node.station.kind === 'branch'
  && node.station.axis.stem !== undefined);
assert.ok(stemContinuation, 'внутри лежащего дерева доступно продолжение оси ствола в кроне');
const control = {
  feed: 1, bias: 1, pressureTurns: 0,
  advance: () => 1,
  pressureTurn(...args) { this.pressureTurns++; return 0.01; },
  move() {},
};
game.setEngineeringControl(control);
game.setEngineeringCut({ ...stemContinuation.point, tilt: 0 }, tree);
assert.equal(game.probe().saw.fallenBranchCut, false, 'продолжение ствола внутри кроны не считается боковой ветвью');
const stemLevelQ = game.probe().saw.q.clone();
game.clearEngineeringCut();
game.setEngineeringCut({ ...stemContinuation.point, tilt: 45 }, tree);
assert.deepEqual(game.probe().saw.q, stemLevelQ, 'наклон продолжения лежащего ствола фиксирован на 0°');
assert.equal(game.tiltEngineeringCut(-30), 0, 'команда наклона не меняет положение шины');
game.press();
for (let i = 0; i < 8; i++) game.tick(now += 20, 0.02);
game.release();
assert.equal(control.pressureTurns, 0, 'у продолжения лежащего ствола нажим всей шиной');
game.clearEngineeringCut();

const pressureBeforeBranch = control.pressureTurns;
game.setEngineeringCut({ ...branch.point, tilt: 0 }, tree);
const levelBranchQ = game.probe().saw.q.clone();
game.clearEngineeringCut();
for (const tilt of [-45, 45]) {
  game.setEngineeringCut({ ...branch.point, tilt }, tree);
  assert.deepEqual(game.probe().saw.q, levelBranchQ, `наклон ${tilt}° не наследуется боковой ветвью`);
  assert.equal(game.probe().saw.fallenBranchCut, true);
  game.clearEngineeringCut();
}
game.setEngineeringCut({ ...branch.point, tilt: 45 }, tree);
const saw = game.probe().saw;
assert.equal(saw.fallenBranchCut, true, 'операция отмечена как разделка ветви лежащего дерева');
const branchRotation = saw.q.clone();
const cutNormal = v(0, 0, 1).applyQuaternion(saw.q);
const branchTangent = pointAt(branch.station.axis, branch.point.s).t;
assert.ok(Math.abs(cutNormal.dot(branchTangent)) > 0.999, 'ветвь режется поперёк оси');
game.press();
for (let i = 0; i < 12; i++) game.tick(now += 20, 0.02);
game.release();
const depth = saw.depth, rotation = saw.q.clone();
assert.ok(depth > 0, 'обычное удержание кнопки начинает пропил');
assert.equal(control.pressureTurns, pressureBeforeBranch, 'ручной боковой нажим не меняет направление пропила ветви');
assert.deepEqual(saw.q, branchRotation, 'боковой нажим не поворачивает шину ветви');
assert.equal(saw.pinched, undefined);
assert.equal(saw.branchStopped, undefined);
assert.equal(saw.narrow, undefined);
game.clearEngineeringCut();
game.setEngineeringCut({ ...branch.point, tilt: 0, resume: saw }, tree);
assert.strictEqual(game.probe().saw, saw, 'возобновляется тот же пропил');
assert.equal(saw.depth, depth);
assert.deepEqual(saw.q, rotation, 'выбранная сторона не меняется после отхода');

game.press();
for (let i = 0; i < 600 && game.probe().saw; i++) {
  game.tick(now += 40, 0.04);
  assert.equal(saw.pinched, undefined);
  assert.equal(saw.branchStopped, undefined);
  assert.equal(saw.narrow, undefined);
}
game.release();
assert.equal(game.probe().saw, null, 'обычное удержание полностью отделяет ветвь');
assert.equal(falls, 1, 'разделка не запускает повторную валку');

const controls = new Map();
const node = selector => {
  if (!controls.has(selector)) controls.set(selector, new Element());
  return controls.get(selector);
};
const mobileStand = new Element();
mobileStand.querySelector = selector => node(selector);
const stops = node('.ms-stops'), angles = node('.ms-angles');
stops.children = angles.children = Array.from({ length: 3 }, () => new Element());
node('.ms-track input').value = '0';
node('.ms-pitch input').value = '0';
node('.ms-speed').value = '2';
node('.ms-map').querySelector = () => node('.ms-map canvas');
node('.ms-chain').getContext = () => new Proxy({
  roundRect() {}, scale() {},
}, { get: (target, key) => target[key] ?? (() => {}) });
let tiltChanges = 0;
const mobile = mobileSaw(mobileStand, {
  begin: () => true, release() {}, withdraw() {}, changeTilt() { tiltChanges++; },
});
const bias = node('.ms-track input'), pitch = node('.ms-pitch input'), speed = node('.ms-speed');
bias.valueAsNumber = 1;
bias.oninput();
mobile.start();
speed.valueAsNumber = 3;
speed.oninput();
mobile.fallenWoodCut(true);
assert.equal(bias.disabled, true, 'регулятор нажима заблокирован для боковой ветви');
assert.equal(pitch.disabled, true, 'регулятор наклона заблокирован для боковой ветви');
assert.notEqual(speed.disabled, true, 'скорость пиления остаётся доступной');
assert.equal(node('.ms-track').getAttribute('aria-disabled'), 'true');
assert.equal(node('.ms-pitch').getAttribute('aria-disabled'), 'true');
assert.equal(mobile.control.bias, 0, 'для ветви задан равномерный нажим');
assert.equal(mobile.control.feed, 0.8, 'выбранная скорость сохраняется при разделке ветви');
bias.valueAsNumber = -1;
bias.oninput();
pitch.valueAsNumber = -45;
pitch.oninput();
assert.equal(mobile.control.bias, 0, 'попытка изменить нажим не действует');
assert.equal(tiltChanges, 0, 'попытка изменить наклон не действует');
const trigger = node('.ms-trigger');
trigger.onpointerdown({
  button: 0, pointerId: 7, clientX: 10, clientY: 10,
  preventDefault() {},
});
trigger.onpointermove({ pointerId: 7, clientX: 40, clientY: 10 });
assert.equal(mobile.control.bias, 0, 'боковой жест не меняет нажим ветви');
mobile.fallenWoodCut(false);
assert.equal(mobile.control.bias, 1, 'после ветви восстанавливается сохранённый нажим');
assert.equal(bias.valueAsNumber, 1);
mobile.stop();

game.setEngineeringControl(null);
console.log('Наклон и нажим боковой ветви, продолжение ствола, настройки и полный пропил проверены.');
