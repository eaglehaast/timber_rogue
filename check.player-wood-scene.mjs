import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { Body } from './src/bodies.js';
import { setPlayerWood } from './src/player-wood.js';
import { harvestFallenTreeBodies } from './src/fallen-wood-cleanup.js';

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
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const { attachGame } = await import('./src/main.js');
const engineering = process.argv[2] !== 'other';
const study = {
  engineering, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() {}, onImpact() {}, onLand() {},
};
const game = await attachGame({
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), ground: () => 0,
  groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }],
  study,
});
await game.regrow(() => 29 / 2 ** 32);
const tree = game.probe().trees[0];
const c = { a: new THREE.Vector3(-1, .1, 0), b: new THREE.Vector3(1, .1, 0), r: .1 };
const body = new Body(new THREE.Group(), {
  mass: 1, inertia: new THREE.Matrix3().identity(), position: new THREE.Vector3(8, 0, 0),
  quaternion: new THREE.Quaternion(), capsules: [c],
});
setPlayerWood(body, [c]);
tree.world.add(body);
const walk = () => {
  game.enter({ x: 8, z: -1 }, 0, false, false);
  game.touchWalk(0, -2);
  return game.probe().player.pos.z;
};
const stopped = walk();
if (engineering) assert.ok(stopped < -.4, `игрок упирается в тело, z=${stopped}`);
else assert.ok(stopped > .9, `другая сцена сохраняет прежний ход, z=${stopped}`);
tree.world.remove(body);
assert.ok(walk() > .9, 'после удаления игрок проходит');
if (engineering) {
  study.fell(new THREE.Vector3(1, 0, 0));
  for (let i = 0; i < 180 && !tree.done; i++) game.tick(i * 40, .04);
  assert.ok(tree.done, 'дерево завершило падение');
  const fallen = tree.world.bodies.find(item => item.limbs?.length);
  assert.ok(fallen?.playerWood.length, 'реальная упавшая крона создала препятствия');
  const candidates = fallen.playerWood.map(cap => {
    const point = cap.a.clone().add(cap.b).multiplyScalar(.5)
      .applyQuaternion(fallen.quaternion).add(fallen.position).add(tree.root.position);
    return { point, cap };
  });
  const sample = candidates.find(({ point, cap }) => point.y < 1.7 && point.y + cap.r > 0
    && Math.hypot(point.x - tree.base.x, point.z - tree.base.z) > 3);
  assert.ok(sample, 'найден доступный участок упавшей древесины');
  const { point } = sample;
  game.setEngineeringPose({ x: point.x, z: point.z + 1 }, 0, 0);
  assert.equal(game.canStand(point.x, point.z), false, 'реальная упавшая древесина препятствует');
  harvestFallenTreeBodies(tree, () => {}, () => {});
  assert.equal(game.canStand(point.x, point.z), true, 'уборка реального упавшего дерева убирает препятствия');
}
console.log(`Ход игрока: ${engineering ? 'инженерная' : 'другая'} сцена проверена с подставленным телом`);
