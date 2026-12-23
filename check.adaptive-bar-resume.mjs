import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Рисование и ввод заменены окружением без браузера; дерево, рез и поворот пилы настоящие.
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
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const THREE = await import('three');
const { attachGame } = await import('./src/main.js');
const { engineeringBench } = await import('./src/engineering-bench.js');
const { blow } = await import('./src/wind.js');
blow(.3, 0, .8);
const camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0), walkable: () => true,
  treePlots: [{ x: 0, z: 0, r: .20 }],
  study: { engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
    onFall() {}, onImpact() {}, onLand() {} },
});
const reset = () => game.regrow(() => 27 / 2 ** 32);
await reset();
const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset, obstacles: [] });
let now = 0, restoredTilt;
const setCut = game.setEngineeringCut;
game.setEngineeringCut = target => { setCut(target); restoredTilt = target.tilt; };
const tick = (count = 1) => {
  for (let i = 0; i < count; i++) { game.tick(now += 20, .02); bench.tick(.02); }
};
const key = code => {
  const event = new Event('keydown', { cancelable: true });
  Object.assign(event, { code });
  Object.defineProperty(event, 'target', { value: get('scene') });
  events.dispatchEvent(event);
};

for (const sign of [-1, 1]) for (let side = 0; side < 8; side++) {
  await reset(); bench.start(); get('eng-approach').onclick(); tick(50);
  for (let i = 0; i < side; i++) { key('ArrowRight'); tick(25); }
  const button = get(sign < 0 ? 'eng-minus' : 'eng-plus');
  button.onclick(); button.onclick();
  game.press(); tick(8); game.release();
  const saved = game.probe().saw, depth = saved.depth, rotation = saved.q.clone(), barLength = saved.barLength;
  const version = game.probe().round.voxels.version;
  assert.ok(depth > 0 && barLength > 0);
  const check = () => {
    assert.equal(get('engineering-stand').dataset.phase, 'work');
    assert.equal(game.probe().mode, 'aim');
    assert.strictEqual(game.probe().saw, saved);
    assert.equal(restoredTilt, sign * 45, `точный угол, сторона ${side}`);
    assert.equal(saved.depth, depth);
    assert.equal(saved.barLength, barLength, 'длина шины сохраняется при обходе и возобновлении');
    assert.equal(game.engineeringBar().length, barLength, 'измеритель показывает длину текущего пропила');
    assert.deepEqual(saved.q, rotation);
    assert.equal(game.probe().round.voxels.version, version);
    assert.notEqual(get('eng-message').textContent, 'Участок отделился.');
  };
  // Стрелки: ошибка обработчика раньше вынимала пилу и отбрасывала игрока.
  key('ArrowUp'); tick(25); key('ArrowDown'); tick(25); check();
  get('eng-new').onclick(); get('eng-previous').onclick(); tick(25); check();
  // Кнопка подхода и автоматический подход из шага сцены.
  get('eng-back').onclick(); get('eng-approach').onclick(); tick(50); check();
  get('eng-back').onclick();
  const position = game.probe().player.pos.clone().setLength(1.7);
  game.setEngineeringPose(position, 0, 0); tick(50); check();
}

// Возвращаемая доля должна сохранять реальное ограничение стенками глубокой щели.
await reset(); bench.start(); get('eng-approach').onclick(); tick(50);
game.press(); tick(50); game.release();
const saved = game.probe().saw, before = saved.q.clone(), barLength = saved.barLength;
const moved = game.tiltEngineeringCut(45);
const change = before.invert().multiply(saved.q);
const measured = THREE.MathUtils.radToDeg(2 * Math.atan2(change.x, change.w));
assert.ok(moved >= 0 && moved < 45, 'стенки ограничивают поворот');
assert.ok(Math.abs(moved - measured) < 1e-10, 'сообщённый угол совпадает с поворотом шины');
assert.equal(saved.barLength, barLength, 'наклон вокруг дерева не пересчитывает длину шины');
game.press();
assert.equal(game.tiltEngineeringCut(15), 0, 'во время реза наклон не меняется');
game.release();
for (const tilt of [-46, 46, NaN]) assert.throws(() => setCut({ tilt }), /неподдерживаемый наклон/);
console.log('Возврат к ±45° с восьми сторон, история пропилов и ограничение поворота проверены.');

// Тот же игровой шаг, что у курка на телефоне. Измеряем путь кромки, а не только индикатор.
const {advanceFeed,pressureTurn}=await import('./src/mobile-saw.js');
async function mobileCut(feed,bias,hz) {
  await reset(); bench.start(); get('eng-approach').onclick(); tick(50);
  const control={feed,bias,speed:0,advance:dt=>advanceFeed(control,dt),pressureTurn,move(){}};
  game.setEngineeringControl(control);
  const cut=game.probe().saw;
  game.press();
  for(let i=0;i<hz/2;i++){
    const previous=cut.depth;
    game.tick(now+=1000/hz,1/hz);
    assert.ok(cut.depth>previous && cut.depth-previous<=.2/hz+1e-10);
  }
  const depth=cut.depth, angle=cut.pressureAngle??0;
  const wood=game.probe().round.voxels;
  const version=wood.version;
  assert.ok(version>0);
  control.feed=0;
  tick(10);
  assert.equal(cut.depth,depth);
  assert.equal(wood.version,version);
  assert.equal(cut.pressureAngle??0,angle);
  if(bias){
    control.feed=.6;
    control.bias=0;
    tick(25);
    assert.ok(Math.abs(cut.pressureAngle)<1e-10, 'возврат на всю шину выравнивает кромку');
  }
  game.release();
  game.setEngineeringControl(null);
  return {depth,angle,version};
}
const slow=await mobileCut(.3,0,60);
const mid=await mobileCut(.6,0,60);
const fast=await mobileCut(1,0,60);
assert.ok(slow.depth<mid.depth && mid.depth<fast.depth);
assert.ok(slow.version<mid.version && mid.version<fast.version);
for(const hz of [30,120]){
  const other=await mobileCut(.6,0,hz);
  assert.ok(Math.abs(mid.depth-other.depth)<1e-9);
  assert.equal(mid.version,other.version);
}
assert.equal(mid.angle,0);
assert.ok((await mobileCut(.6,-1,60)).angle<0);
assert.ok((await mobileCut(.6,1,60)).angle>0);
console.log('Глубина за 0,5 с на трёх скоростях, мм:',[slow,mid,fast].map(c=>(c.depth*1000).toFixed(2)));

const { VOXEL } = await import('./src/trunk.js');
const { section } = await import('./src/physics.js');
const { pointAt, girth } = await import('./src/maple.js');
for (const tilt of [-45, 0, 45]) for (const azimuth of [0, Math.PI / 4, Math.PI]) {
  await game.regrow(() => 29 / 2 ** 32);
  bench.start();
  const tree = game.probe().trees[0], y = .05;
  game.setEngineeringCut({ stemIndex: 1, y, azimuth, tilt }, tree);
  const cut = game.probe().saw, grid = tree.voxels;
  const origin = cut.edge.clone();
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(cut.q);
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(cut.q);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.q);
  const half = VOXEL / 2 * (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z));
  const count = () => {
    let remaining = 0, missed = 0, behind = 0;
    for (let j = 0; j < grid.ny; j++) for (let k = 0; k < grid.m; k++) for (let i = 0; i < grid.n; i++) {
      if (!tree.voxels.at(i, j, k)) continue;
      const p = new THREE.Vector3(grid.x(i), grid.y(j), grid.z(k)).sub(origin);
      if (Math.abs(p.dot(normal)) >= half) continue;
      remaining++;
      if (Math.abs(p.dot(side)) > cut.barLength / 2) missed++;
      if (p.dot(along) < cut.depth - VOXEL) behind++;
    }
    return { remaining, missed, behind };
  };
  game.press();
  for (let i = 0; i < 5 && game.probe().saw === cut; i++) game.tick(now += 20, .02);
  const partial = count();
  assert.ok(cut.depth > 0 && partial.remaining > 0, 'частичный проход комля сохраняет древесину');
  assert.equal(partial.missed, 0, `кромка покрывает комель, ${tilt}°, ${azimuth}`);
  assert.equal(partial.behind, 0, `за пройденной кромкой нет древесины, ${tilt}°, ${azimuth}`);
  let stopped = 0, depth = cut.depth;
  for (let i = 0; i < 600 && game.probe().saw === cut && stopped < 20; i++) {
    game.tick(now += 20, .02);
    stopped = cut.depth > depth + 1e-8 ? 0 : stopped + 1;
    depth = cut.depth;
  }
  game.release();
  const final = count();
  const intact = !tree.fall ? section(tree.voxels).intact : [];
  const below = intact.filter(f => origin.y - ((f.x - origin.x) * normal.x + (f.z - origin.z) * normal.z) / normal.y < 0);
  if (tilt === 45) {
    assert.equal(final.remaining, 0, 'внутри древесины плоскость пропила пуста');
    assert.ok(intact.length && below.length, 'часть целых колонок находится за выходом плоскости ниже земли');
  }
  console.log(`20-2, наклон ${tilt}°, азимут ${Math.round(THREE.MathUtils.radToDeg(azimuth))}°: глубина ${(cut.depth * 100).toFixed(1)} см, остаток в плоскости ${final.remaining}, вне цепи ${final.missed}, позади кромки ${final.behind}, целых колонок ${intact.length}, из них пересечение плоскости ниже земли ${below.length}, падение ${Boolean(tree.fall)}, зажата ${Boolean(cut.pinched)}, режим ${game.probe().mode}.`);
}

for (const tilt of [-45, 0, 45]) {
  await game.regrow(() => 29 / 2 ** 32);
  bench.start();
  const tree = game.probe().trees[0];
  const limb = tree.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)])
    .find(item => item.parts.some(part => part.axis.level === 1 && part.to - part.from > .8));
  assert.ok(limb, 'найдена настоящая ветвь клёна 20-2');
  const part = limb.parts.find(item => item.axis.level === 1 && item.to - item.from > .8);
  const s = part.from + (part.to - part.from) / 2, point = pointAt(part.axis, s), radial = point.n.clone();
  game.setEngineeringCut({ kind: 'branch', limb, axis: part.axis, s, radial, tilt,
    contact: point.p.clone().addScaledVector(radial, girth(part.axis, point, 0)) }, tree);
  const cut = game.probe().saw, kerf = cut.kerf, origin = cut.edge.clone();
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(cut.q);
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(cut.q);
  const [ex, ey] = kerf.flat(origin), [sx, sy] = kerf.flat(side, true), [ax, ay] = kerf.flat(along, true);
  let initial = 0;
  for (let j = 0; j < kerf.N; j++) for (let i = 0; i < kerf.N; i++) {
    const x = kerf.x(i), y = kerf.x(j);
    if (!kerf.inside(x, y)) continue;
    const dx = x - ex, dy = y - ey;
    assert.ok(Math.abs(dx * sx + dy * sy) <= cut.barLength / 2 + 1e-9, 'клетка ветви под цепью');
    assert.ok(dx * ax + dy * ay >= -1e-9, 'клетка ветви впереди кромки');
    initial++;
  }
  game.press();
  for (let i = 0; i < 5 && game.probe().saw === cut; i++) game.tick(now += 20, .02);
  assert.ok(cut.depth > 0 && kerf.left > 0 && kerf.left < initial, 'частичный проход ветви сохранил древесину');
  for (let i = 0; i < 600 && game.probe().saw === cut; i++) game.tick(now += 20, .02);
  game.release();
  const leftovers = [];
  for (let j = 0; j < kerf.N; j++) for (let i = 0; i < kerf.N; i++) {
    const id = j * kerf.N + i;
    if (!kerf.wood[id] || kerf.cut[id]) continue;
    const dx = kerf.x(i) - ex, dy = kerf.x(j) - ey;
    leftovers.push({ w: dx * sx + dy * sy, s: dx * ax + dy * ay, depth: cut.depth });
  }
  assert.equal(kerf.left, leftovers.length);
  assert.ok(leftovers.every(p => Math.abs(p.w) <= cut.barLength / 2 && p.s >= p.depth - 1e-8),
    'остаток находится под цепью и впереди кромки');
  assert.equal(game.probe().saw, null, 'ветвь отделилась');
  console.log(`Ветвь 20-2, наклон ${tilt}°: шина ${Math.round(cut.barLength * 100)} см, ${initial} клеток, остаток ${kerf.left}, глубина ${(cut.depth * 100).toFixed(1)} см, ${kerf.through ? 'полный пропил' : 'физическое разрушение недопила'}.`);
}
