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

const { attachGame } = await import('./src/main.js');
const { engineeringBench } = await import('./src/engineering-bench.js');
const camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }],
  study: { engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture() },
});
const reset = () => game.regrow(() => 27 / 2 ** 32);
await reset();
const targets = [], setCut = game.setEngineeringCut;
game.setEngineeringCut = target => { targets.push(target); setCut(target); };
const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset, obstacles: [] });
let now = 0;
const tick = (count = 1) => {
  for (let i = 0; i < count; i++) {
    game.tick(now += 20, .02); bench.tick(.02);
    assert.ok(camera.position.y >= .6 - 1e-9, 'камера остаётся над землёй');
  }
};
const key = code => {
  const event = new Event('keydown', { cancelable: true });
  Object.assign(event, { code });
  Object.defineProperty(event, 'target', { value: get('scene') });
  events.dispatchEvent(event);
};
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

bench.start();
const range = game.engineeringAccessRange();
close(range.min, 0); close(range.max, 2);
get('eng-approach').onclick(); tick(50);
const initial = targets.at(-1), initialHeight = initial.y;
close(initialHeight, 1.1);
get('eng-plus').onclick();
game.press(); tick(8); game.release();
const saved = game.probe().saw, depth = saved.depth;
assert.ok(depth > 0);

for (let height = initialHeight - .15; height >= .05 - 1e-8; height -= .15) {
  key('ArrowDown'); tick(25);
  close(targets.at(-1).y, height);
  close(camera.position.y, height + .6);
  assert.equal(get('engineering-stand').dataset.phase, 'work');
}
key('ArrowDown'); tick(25); close(targets.at(-1).y, .05);
for (let height = .2; height <= 2 + 1e-8; height += .15) {
  key('ArrowUp'); tick(25);
  close(targets.at(-1).y, height);
  close(camera.position.y, Math.min(1.7, height + .6));
  if (Math.abs(height - initialHeight) < 1e-8) {
    assert.strictEqual(game.probe().saw, saved);
    close(saved.depth, depth);
    assert.equal(get('eng-angle').textContent, '+30°');
  }
}
key('ArrowUp'); tick(25); close(targets.at(-1).y, 2);
console.log('Высоты 5–200 см, шаг 15 см, камера и возврат к пропилу проверены.');
