import assert from 'node:assert/strict';
import { readFile, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';

// Контур корпуса считывается из тех же картинок, что и при запуске игры.
function pixels(path) {
  const file = readFileSync(path), chunks = [];
  let width, height, offset = 8;
  while (offset < file.length) {
    const length = file.readUInt32BE(offset), type = file.toString('ascii', offset + 4, offset + 8);
    const data = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      assert.deepEqual([...data.subarray(8)], [8, 2, 0, 0, 0], `неподдерживаемая карта ${path}`);
    } else if (type === 'IDAT') chunks.push(data);
    offset += length + 12;
  }
  const packed = inflateSync(Buffer.concat(chunks)), stride = width * 3, rgb = Buffer.alloc(stride * height);
  const paeth = (a, b, c) => {
    const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c);
    return x <= y && x <= z ? a : y <= z ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = packed[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? rgb[y * stride + x - 3] : 0;
      const b = y ? rgb[(y - 1) * stride + x] : 0;
      const c = y && x >= 3 ? rgb[(y - 1) * stride + x - 3] : 0;
      const predictors = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)];
      assert.ok(filter < predictors.length, `неподдерживаемый фильтр ${filter}`);
      rgb[y * stride + x] = packed[y * (stride + 1) + 1 + x] + predictors[filter];
    }
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, pixels: rgba };
}

class Element extends EventTarget {
  constructor() {
    super();
    this.style = { setProperty() {} }; this.dataset = {}; this.children = []; this.textContent = '';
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
    let image;
    return new Proxy({
      drawImage: value => { image = value; },
      getImageData: (_, __, width, height) => ({ data: image?.pixels ?? new Uint8ClampedArray(width * height * 4) }),
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, key) => target[key] ?? (() => {}) });
  }
  set src(value) {
    this._src = value;
    Object.assign(this, /saw-[12]-shape\.png$/.test(value) ? pixels(value) : { width: 64, height: 64 });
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
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await new Promise((resolve, reject) =>
  readFile(new URL(path, import.meta.url), (error, data) => error ? reject(error) : resolve(data))));

const { attachGame } = await import('./src/main.js');
const { VOXEL } = await import('./src/trunk.js');
const { adaptiveTrunkBar } = await import('./src/adaptive-bar.js');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const study = { engineering: false, compareCrowns: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() {}, onImpact() {}, onLand() {} };
const plot = { x: 0, z: 0, r: .20 };
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0),
  walkable: () => true, treePlots: [plot], study,
});
let now = 0;
const cases = [.1, .12, .2, .3].flatMap(radius => [0, Math.PI / 4, Math.PI / 2]
  .map(angle => ({ radius, angle, movedBody: false })));
cases.push({ radius: .2, angle: Math.PI, movedBody: false },
  { radius: .2, angle: 3 * Math.PI / 2, movedBody: false },
  { radius: .2, angle: 0, movedBody: true });
cases.unshift(...['KeyE', 'KeyQ'].map(roll => ({ radius: .1, angle: 0, roll })));
for (const { radius, angle, movedBody, roll } of cases) {
  plot.r = radius;
  await game.regrow(() => 29 / 2 ** 32);
  const center = game.probe().trees[0].shape.stems[0].center(1.45);
  const x = center.x + .9 * Math.sin(angle), z = center.z + .9 * Math.cos(angle);
  game.enter({ x, z }, angle, false, false);
  game.probe().player.pitch = -.3;
  game.tick(now += 20, .02);
  const model = scene.getObjectByName('saw');
  assert.ok(model.userData.rim.length > 50, 'контур корпуса загружен из исходной карты');
  if (movedBody) for (const point of model.userData.rim) point.x -= model.userData.bar / 2 + .1;
  game.press();
  const cut = game.probe().saw;
  assert.ok(cut && !cut.kerf, `ствол доступен, направление ${angle}`);
  if (roll) {
    const pivot = cut.edge.clone(), length = cut.barLength;
    for (let i = 0; i < 119; i++)
      events.dispatchEvent(Object.assign(new Event('keydown'), { code: roll, repeat: true }));
    game.tick(now += 20, .02);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.q);
    assert.ok(Math.abs(n.y - Math.cos(59.5 * Math.PI / 180)) < 1e-8);
    assert.ok(Math.abs(pivot.sub(cut.edge).dot(n)) < 1e-8, 'поворот сохраняет плоскость через точку входа');
    assert.equal(cut.barLength, length);
  }
  const { tree } = cut, voxels = tree.voxels, side = new THREE.Vector3(1, 0, 0).applyQuaternion(cut.q);
  const base = adaptiveTrunkBar(tree.shape, null, cut.pivot.y, tree.plain.height, Math.PI / 3, VOXEL);
  if (movedBody) assert.ok(cut.barLength > base, 'при сдвиге корпуса шина удлинилась');
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(cut.q);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.q);
  const before = voxels.version;
  game.press();
  const origin = cut.edge.clone();
  let cells = 0, missed = 0, behind = 0;
  const halfT = VOXEL / 2 * (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z));
  for (let j = 0; j < voxels.ny; j++) for (let k = 0; k < voxels.m; k++) for (let i = 0; i < voxels.n; i++) {
    if (!voxels.at(i, j, k)) continue;
    const p = new THREE.Vector3(voxels.x(i), voxels.y(j), voxels.z(k)).sub(origin);
    if (Math.abs(p.dot(normal)) >= halfT) continue;
    cells++;
    if (Math.abs(p.dot(side)) > cut.barLength / 2) missed++;
    if (p.dot(along) < -VOXEL) behind++;
  }
  assert.ok(cells > 0);
  assert.equal(missed, 0, `дерево за шиной: направление ${angle}`);
  assert.equal(behind, 0, `дерево перед кромкой: направление ${angle}`);
  for (let frame = 0; frame < 8 && game.probe().saw === cut; frame++) game.tick(now += 20, .02);
  assert.ok(cut.depth > 0, `игровой проход начался: направление ${angle}`);
  assert.ok(tree.voxels.version > before, `цепь удаляет древесину: направление ${angle}`);
  const residual = () => {
    let left = 0, accessible = 0, past = 0;
    for (let j = 0; j < voxels.ny; j++) for (let k = 0; k < voxels.m; k++) for (let i = 0; i < voxels.n; i++) {
      if (!tree.voxels.at(i, j, k)) continue;
      const p = new THREE.Vector3(voxels.x(i), voxels.y(j), voxels.z(k)).sub(origin);
      if (Math.abs(p.dot(normal)) >= halfT) continue;
      left++;
      if (Math.abs(p.dot(side)) <= cut.barLength / 2) accessible++;
      if (p.dot(along) <= cut.depth - VOXEL) past++;
    }
    return { left, accessible, past };
  };
  const partial = residual();
  assert.ok(partial.left > 0, 'намеренный неполный пропил оставляет древесину');
  assert.equal(partial.past, 0, 'за пройденной кромкой нет нетронутых клеток');
  let stopped = 0, previousDepth = cut.depth;
  for (let frame = 0; frame < 600 && game.probe().saw === cut && stopped < 20; frame++) {
    game.tick(now += 20, .02);
    stopped = cut.depth > previousDepth + 1e-8 ? 0 : stopped + 1;
    previousDepth = cut.depth;
  }
  game.release();
  const { left, accessible, past } = residual();
  console.log(`Клён ${Math.round(radius * 100)}-2, направление ${Math.round(THREE.MathUtils.radToDeg(angle))}°${movedBody ? ' (проверочный сдвиг корпуса)' : ''}: шина ${Math.round(cut.barLength * 100)} см (без сдвига ${Math.round(base * 100)} см), клеток ${cells}, за цепью ${missed}, перед началом ${behind}, глубина ${(cut.depth * 100).toFixed(1)} см, остаток ${left}, под цепью ${accessible}, позади кромки ${past}, падение ${Boolean(tree.fall)}, режим ${game.probe().mode}, упор ${Boolean(cut.blocked)}, зажата ${Boolean(cut.pinched)}, сузилась ${Boolean(cut.narrow)}, цепь остановлена щелью ${Boolean(cut.chewed)}.`);
  game.leave();
}
