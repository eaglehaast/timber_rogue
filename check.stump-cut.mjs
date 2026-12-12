import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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
let sounds = 0;
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start: () => sounds++ }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const THREE = await import('three');
const { attachGame } = await import('./src/main.js');
const { hitLog } = await import('./src/log-cut.js');
const { rayHit } = await import('./src/bodies.js');
const { harvestFallenTreeBodies } = await import('./src/fallen-wood-cleanup.js');
const { disposeOwnedGeometry } = await import('./src/shared-geometry.js');
let falls = 0;
const study = {
  engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() { falls++; }, onImpact() {}, onLand() {},
};
const game = await attachGame({
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), ground: () => 0,
  groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }], study,
});
await game.regrow(() => 27 / 2 ** 32);
game.enter({ x: 0, z: 2 }, 0, false, false);
let now = 0;
const tick = (count, dt = .02) => {
  for (let i = 0; i < count; i++) game.tick(now += dt * 1000, dt);
};
game.setEngineeringCut({ stemIndex: 0, y: .705, azimuth: Math.PI / 2, tilt: 0 });
game.press();
tick(180);
game.release();
assert.equal(falls, 1);
tick(250);
const tree = game.probe().round;
assert.ok(tree.done, 'дерево должно завершить первое падение');
const firstFall = tree.fall, firstSounds = sounds;
const before = new Set(tree.world.bodies);
game.setEngineeringCut({ stemIndex: 0, y: .35, azimuth: Math.PI / 2, tilt: 0 });
game.press();
tick(180);
game.release();
assert.equal(falls, 1, 'пропил пня не запускает повторное падение');
assert.equal(sounds, firstSounds, 'пропил пня не запускает звук падения');
assert.equal(tree.fall, firstFall);
assert.ok(tree.done);
const fragment = tree.world.bodies.find(body => !before.has(body) && body.voxels);
assert.ok(fragment, 'кусок пня стал отдельным телом');
assert.ok(fragment.invMass > 0 && fragment.capsules.length, 'кусок участвует в физике');
assert.ok(tree.stumps[0] < .4, 'граница препятствия опустилась вместе с пнём');
game.clearEngineeringCut();
const target = fragment.object.getWorldPosition(new THREE.Vector3());
const position = target.clone().add(new THREE.Vector3(0, 0, .65)).setY(0);
const direction = target.clone().sub(position.clone().setY(1.7)).normalize();
game.setEngineeringPose(position, Math.atan2(-direction.x, -direction.z), Math.asin(direction.y));
const eye = position.clone().setY(1.7);
assert.ok(hitLog(fragment.voxels, eye, direction, 3), 'пилу можно навести на отделённый кусок');
assert.ok(rayHit(fragment, eye.clone().sub(tree.root.position), direction, 3.6), 'руки могут достать кусок');
game.press();
assert.equal(game.probe().saw?.log, fragment.voxels, 'пила выбирает отделённый кусок');
game.release();
game.press();
tick(180);
game.release();
assert.ok(!tree.world.bodies.includes(fragment), 'последующий пропил разделил самостоятельный кусок');
const smaller = tree.world.bodies.find(body => !before.has(body) && body.voxels);
assert.ok(smaller, 'после разделки остаётся самостоятельная древесина');
game.clearEngineeringCut();
const smallerTarget = smaller.object.getWorldPosition(new THREE.Vector3());
const smallerPosition = smallerTarget.clone().add(new THREE.Vector3(0, 0, .65)).setY(0);
const smallerDirection = smallerTarget.clone().sub(smallerPosition.clone().setY(1.7)).normalize();
game.setEngineeringPose(smallerPosition, Math.atan2(-smallerDirection.x, -smallerDirection.z), Math.asin(smallerDirection.y));
game.selectEngineeringHands();
game.press();
assert.equal(game.probe().grasp?.body, smaller, 'кусок можно взять руками');
game.press();
assert.equal(game.probe().grasp, null, 'кусок можно отпустить');
assert.ok(tree.world.bodies.includes(smaller));
const bodies = tree.world.bodies.length;
assert.equal(harvestFallenTreeBodies(tree, () => {}, disposeOwnedGeometry), bodies);
assert.equal(tree.world.bodies.length, 0);
assert.ok(tree.done && tree.fall === firstFall, 'уборка древесины не возвращает дерево в стоящее состояние');
game.setEngineeringCut({ stemIndex: 0, y: .18, azimuth: Math.PI / 2, tilt: 0 });
game.press();
tick(180);
game.release();
assert.ok(tree.world.bodies.some(body => body.voxels), 'после уборки пень всё ещё можно распилить');
assert.equal(tree.fall, firstFall);
assert.equal(falls, 1);
assert.equal(sounds, firstSounds + 1, 'только последующая разделка отпила дала обычный звук');
game.leave();

const secondStudy = {
  engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() { falls++; }, onImpact() {}, onLand() {},
};
const twinGame = await attachGame({
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), ground: () => 0,
  groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .12 }], study: secondStudy,
});
await twinGame.regrow(() => 1 / 2 ** 32);
twinGame.enter({ x: 0, z: 2 }, 0, false, false);
const twin = twinGame.probe().round;
assert.equal(twin.stems.length, 2);
const height = 1.9;
const away = twin.shape.stems[0].center(height).sub(twin.shape.stems[1].center(height)).setY(0).normalize();
twinGame.setEngineeringCut({ stemIndex: 0, y: height, azimuth: Math.atan2(away.z, away.x), tilt: 0 });
twinGame.press();
for (let i = 0; i < 180; i++) twinGame.tick(now += 20, .02);
twinGame.release();
assert.equal(falls, 2, 'первый ствол двойного дерева должен упасть');
for (let i = 0; i < 250; i++) twinGame.tick(now += 20, .02);
assert.ok(!twin.top && twin.standing === 2, 'второй ствол остаётся стоять');
const twinBodies = new Set(twin.world.bodies);
twinGame.setEngineeringCut({ stemIndex: 0, y: 1.84, azimuth: Math.atan2(away.z, away.x), tilt: 0 });
twinGame.press();
for (let i = 0; i < 180; i++) {
  twinGame.tick(now += 20, .02);
  if (falls > 2 || twin.world.bodies.some(body => !twinBodies.has(body) && body.voxels)) break;
}
twinGame.release();
assert.equal(falls, 2, 'пропил пня не валит повторно ни один ствол');
assert.equal(twin.standing, 2);
assert.ok(twin.world.bodies.some(body => !twinBodies.has(body) && body.voxels), 'кусок пня двойного дерева отделился');
twinGame.clearEngineeringCut();
const otherSide = away.clone().negate();
twinGame.setEngineeringCut({ stemIndex: 1, y: height, azimuth: Math.atan2(otherSide.z, otherSide.x), tilt: 0 });
twinGame.press();
for (let i = 0; i < 180 && falls === 2; i++) twinGame.tick(now += 20, .02);
twinGame.release();
assert.equal(falls, 3, 'после пропила пня второй ствол можно повалить');
twinGame.leave();
console.log('Падение, пропил пня, разделка и переноска проверены; второй ствол остаётся стоять.');
