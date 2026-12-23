import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { Body } from './src/bodies.js';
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
const base = tree.shape.stems[0].center(0);
assert.equal(game.canStand(base.x, base.z), false, 'стоящий ствол остаётся препятствием');
const pile = Array.from({length: 10}, (_, i) => {
  const body = new Body(new THREE.Group(), {
    mass: 500, inertia: new THREE.Matrix3().identity(), position: new THREE.Vector3(8, .2 + .36*i, 0),
    quaternion: new THREE.Quaternion(),
    capsules: [{ a: new THREE.Vector3(-1,0,0), b: new THREE.Vector3(1,0,0), r: .2 }],
  });
  tree.world.add(body);
  return body;
});
game.enter({ x: 8, z: -1 }, 0, false, false);
const { player } = game.probe(), eye = player.eye;
for (let i=1; i<=20; i++) {
  game.touchWalk(0, -.1);
  assert.ok(Math.abs(player.pos.z - (i*.1 - 1)) < 1e-6, 'игрок свободно проходит через кучу');
  assert.equal(player.pos.y, 0);
  assert.equal(player.eye, eye);
}
for (const body of pile) tree.world.remove(body);
if (engineering) {
  study.fell(new THREE.Vector3(1, 0, 0));
  for (let i = 0; i < 180 && !tree.done; i++) game.tick(i * 40, .04);
  assert.ok(tree.done, 'дерево завершило падение');
  const fallen = tree.world.bodies.find(item => item.limbs?.length);
  assert.ok(fallen?.capsules.length, 'физическая форма упавшей кроны сохранена');
  const candidates = fallen.capsules.map(cap => {
    const point = cap.a.clone().add(cap.b).multiplyScalar(.5)
      .applyQuaternion(fallen.quaternion).add(fallen.position).add(tree.root.position);
    return { point, cap };
  });
  const sample = candidates.find(({ point, cap }) => point.y < 1.7 && point.y + cap.r > 0
    && Math.hypot(point.x - tree.base.x, point.z - tree.base.z) > 3);
  assert.ok(sample, 'найден доступный участок упавшей древесины');
  const { point } = sample;
  game.setEngineeringPose({ x: point.x, z: point.z + 1 }, 0, 0);
  assert.ok(game.canStand(point.x, point.z), 'через поваленный клён можно пройти');
  game.touchWalk(0, 2);
  assert.ok(Math.abs(player.pos.z - point.z + 1) < 1e-6);
  assert.equal(game.canStand(base.x, base.z), false, 'пень остаётся препятствием');
  harvestFallenTreeBodies(tree, () => {}, () => {});
  assert.equal(game.canStand(point.x, point.z), true, 'после уборки проход остаётся свободным');
}
console.log(`Ход игрока: ${engineering ? 'инженерная' : 'другая'} сцена проверена с подставленным телом`);
