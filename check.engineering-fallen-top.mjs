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
  body: new Element(), getElementById: get, querySelector: () => new Element(),
  createElement: () => new Element(), createElementNS: () => new Element(),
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
const { engineeringBench, spatialNodes, chooseSpatialNeighbor } = await import('./src/engineering-bench.js');
const { pointAt } = await import('./src/maple.js');
const { VOXEL } = await import('./src/trunk.js');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const study = { engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() {}, onImpact() {}, onLand() {} };
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0),
  walkable: () => true, treePlots: [{ x: 0, z: 0, r: .20 }], study,
});
let now = 0;
const tick = (count, dt = .04) => { for (let i = 0; i < count; i++) game.tick(now += dt * 1000, dt); };
const nodes = tree => spatialNodes(tree, game.engineeringAccessRange());
const logNodes = (tree, log) => nodes(tree).filter(node => node.station.log === log);
const assertTop = node => {
  const { station, point } = node;
  const group = station.kind === 'log' ? station.log.group : station.limb.group;
  const axis = station.kind === 'log' ? new THREE.Vector3(0, 1, 0) : pointAt(station.axis, point.s).t;
  const up = new THREE.Vector3(0, 1, 0).transformDirection(group.matrixWorld.clone().invert());
  const expected = up.addScaledVector(axis, -up.dot(axis)).normalize();
  assert.ok(point.radial.dot(expected) > .9999, 'точка направлена вверх в поперечном сечении');
  assert.ok(Math.abs(point.radial.dot(axis)) < 1e-6, 'направление пилы поперёк оси');
};

for (const tilt of [0, .22]) {
  await game.regrow(() => 27 / 2 ** 32);
  const tree = game.probe().trees[0];
  const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset: () => {}, obstacles: [] });
  bench.start();
  study.fell(new THREE.Vector3(1, 0, 0));
  for (let i = 0; i < 180 && !tree.done; i++) tick(1);
  assert.ok(tree.done);
  bench.landed();
  const body = tree.world.bodies.find(item => item.logs?.length && item.limbs?.length);
  body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt));
  body.place(); body.park(); tree.root.updateWorldMatrix(true, true);
  const log = body.logs[0], initial = logNodes(tree, log);
  assert.ok(initial.length >= 3);
  assert.ok(initial.every(node => node.side === 0));
  initial.forEach(assertTop);
  for (let i = 1; i < initial.length; i++)
    assert.ok(Math.abs(initial[i].point.s - initial[i - 1].point.s - .5) < 1e-8);
  const direction = ['up', 'down', 'left', 'right'].find(d =>
    chooseSpatialNeighbor(initial[0], initial, d, camera, 1)?.row === initial[1].row);
  assert.ok(direction, 'между соседними точками можно перемещаться');
  const main = nodes(tree).filter(node => node.station.body === body
    && node.station.kind === 'branch' && node.station.axis.stem !== undefined);
  assert.ok(main.length);
  main.forEach(assertTop);
  assert.ok(main.every(node => node.side === 0));
  const firstAxis = main.filter(node => node.station.axis === main[0].station.axis);
  for (let i = 1; i < firstAxis.length; i++)
    assert.ok(Math.abs(firstAxis[i].point.s - firstAxis[i - 1].point.s - .5) < 1e-8);
  const all = nodes(tree), directions = ['up', 'down', 'left', 'right'];
  assert.ok(initial.some(node => directions.some(d =>
    chooseSpatialNeighbor(node, all, d, camera, 1)?.station.axis === main[0].station.axis)),
  'с комля доступен переход на продолжение ствола');
  assert.ok(firstAxis.some(node => directions.some(d =>
    chooseSpatialNeighbor(node, all, d, camera, 1)?.station.log === log)),
  'с продолжения ствола доступен переход на комель');
  const lateral = nodes(tree).filter(node => node.station.body === body
    && node.station.kind === 'branch' && node.station.axis.stem === undefined);
  assert.ok(lateral.some(node => node.side !== 0), 'боковые ветви сохраняют окружность');

  const cut = (node, frames) => {
    game.setEngineeringCut({ ...node.point, tilt: 0 });
    const saw = game.probe().saw;
    const axis = node.station.kind === 'log' ? new THREE.Vector3(0, 1, 0)
      : pointAt(node.station.axis, node.point.s).t;
    assert.ok(saw.kerf.normal.dot(axis) > .9999);
    game.press(); tick(frames); game.release();
    return saw;
  };
  const partial = cut(initial[0], 3);
  assert.ok(partial.depth > 0);
  const partialRow = partial.kerf.row;
  const countRow = (wood, row) => wood.data.subarray(row * wood.n * wood.m, (row + 1) * wood.n * wood.m)
    .reduce((sum, value) => sum + value, 0);
  const partialWood = countRow(log, partialRow);
  game.clearEngineeringCut();
  const first = initial.at(-2);
  cut(first, 200);
  assert.equal(game.probe().saw, null, 'первый сквозной пропил выполнен');
  const piece = tree.world.bodies.find(item => item.voxels && item.voxels !== log);
  assert.ok(piece);
  const movedRow = partialRow + log.floor - piece.voxels.floor;
  const resumed = logNodes(tree, piece.voxels).find(node => node.row === movedRow);
  assert.ok(resumed, 'начатый пропил доступен после разделения');
  assert.equal(countRow(piece.voxels, movedRow), partialWood, 'древесина в начатом пропиле сохранена');
  cut(resumed, 3);
  assert.ok(game.probe().saw.depth > 0, 'начатый пропил можно продолжить');
  assert.ok(countRow(piece.voxels, movedRow) < partialWood, 'продолжение углубляет пропил');
  const before = tree.world.bodies.length;
  game.press(); tick(200); game.release();
  assert.equal(game.probe().saw, null, 'второй сквозной пропил выполнен');
  assert.ok(tree.world.bodies.length > before);
  let shortFragments = 0;
  for (const fragment of tree.world.bodies.filter(item => item.voxels)) {
    const wood = fragment.voxels, actual = logNodes(tree, wood);
    for (const node of actual) {
      assert.ok(Array.from({ length: wood.n * wood.m }, (_, i) =>
        wood.at(i % wood.n, node.row, Math.floor(i / wood.n))).some(Boolean));
      assertTop(node);
    }
    const occupied = [];
    for (let row = 0; row < wood.ny; row++)
      if ([0, 4, 8, 12].some(offset => wood.sums[row * 16 + offset] > 0)) occupied.push(row);
    if ((occupied.at(-1) - occupied[0] + 1) * VOXEL < .5) {
      shortFragments++;
      assert.equal(actual.length, 0, 'короткий обломок остаётся без точек');
    }
  }
  assert.ok(shortFragments, 'короткий обломок не удалён');

  const stemNodes = spatialNodes(tree, { min: -100, max: 100 }).filter(node =>
    node.station.body && node.station.axis === firstAxis[0].station.axis);
  assert.ok(stemNodes.length >= 3);
  const stemPartial = cut(stemNodes[0], 3), stemKerf = stemPartial.kerf;
  assert.ok(stemPartial.depth > 0);
  game.clearEngineeringCut();
  cut(stemNodes[2], 200);
  assert.equal(game.probe().saw, null, 'продолжение ствола перепилено');
  const restoredStem = spatialNodes(tree, { min: -100, max: 100 }).find(node => node.station.limb?.kerfs.includes(stemKerf)
    && Math.abs(node.point.s - stemKerf.s) < 1e-8);
  assert.ok(restoredStem, 'начатый пропил продолжения ствола доступен после разделения');
  cut(restoredStem, 3);
  assert.strictEqual(game.probe().saw.kerf, stemKerf);
  assert.ok(game.probe().saw.depth > 0);
  game.clearEngineeringCut();
}
console.log('Горизонтальный и наклонённый стволы: верхние точки, разделения и продолжение пропила проверены.');
