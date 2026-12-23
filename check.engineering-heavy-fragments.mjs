import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
const { engineeringBench, fallenBranchCutSide, spatialNodes, chooseSpatialNeighbor } = await import('./src/engineering-bench.js');
const { classifyLimbBody } = await import('./src/wood-handling.js');
const { yardTargets } = await import('./src/yard-targets.js');
const { Body } = await import('./src/bodies.js');
const { DENSITY } = await import('./src/maple.js');
const { VOXEL } = await import('./src/trunk.js');

async function setup(treePlots, observe = () => {}) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const study = {
    engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
    onFall() {}, onImpact() {}, onLand() {},
  };
  const game = await attachGame({
    scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0),
    walkable: () => true, treePlots, study,
  });
  await game.regrow(() => 27 / 2 ** 32);
  const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset() {}, obstacles: [] });
  bench.start();
  let now = 0;
  const tick = () => { game.tick(now += 40, .04); observe(game.probe().trees); };
  game.setEngineeringPose(new THREE.Vector3(-1, 0, 0), 0, 0);
  tick();
  const tree = game.probe().round;
  study.fell(new THREE.Vector3(1, 0, 0));
  for (let i = 0; i < 180 && !tree.done; i++) tick();
  assert.ok(tree.done, 'дерево действительно упало');
  tree.root.updateWorldMatrix(true, true);
  return { game, camera, bench, tree, tick };
}

if (process.argv[2] === '--capsules') {
  for (const radius of [.10, .12, .20, .30]) for (let seed = 0; seed < 3; seed++) {
    const bodies = new Set();
    const { tick } = await setup([{ x: 0, z: 0, r: radius, seed }], trees => {
      for (const tree of trees) for (const body of tree.world.bodies) {
        if (!(1 / body.invMass > 0) || bodies.has(body)) continue;
        bodies.add(body);
        assert.ok(body.capsules.length, `клён ${radius}/${seed}: тело древесины без формы столкновений`);
        const wood = classifyLimbBody(body).wood;
        assert.ok(wood.canSaw || wood.canDrag, `клён ${radius}/${seed}: древесину нельзя пилить и перетаскивать`);
      }
    });
    for (let i = 0; i < 100; i++) tick();
    assert.ok(bodies.size, `клён ${radius}/${seed}: нет физических тел древесины`);
    console.log(`Клён ${radius}/${seed}: проверено тел древесины ${bodies.size}`);
  }
}

const wide = { min: -100, max: 100 };
function settle(tree, body, tick) {
  for (let i = 0; i < 800 && !body.asleep && tree.world.bodies.includes(body); i++) tick();
  assert.ok(tree.world.bodies.includes(body) && body.asleep, 'тело сохранилось и остановилось');
  tree.root.updateWorldMatrix(true, true);
}

function chooseSaw(game, camera, tree, body, matches = () => true) {
  const yard = yardTargets((owner, object) => spatialNodes(owner, game.engineeringAccessRange(), object),
    [], game.reachableWood);
  const nodes = spatialNodes(tree, wide, body).filter(matches);
  for (const node of nodes) for (let k = 0; k < 16; k++) {
    const position = node.point.world.clone().add(new THREE.Vector3(
      Math.cos(k * Math.PI / 8), 0, Math.sin(k * Math.PI / 8)));
    position.y = 0;
    const eye = position.clone().add(new THREE.Vector3(0, game.probe().player.eye, 0));
    const direction = node.point.world.clone().sub(eye).normalize();
    game.setEngineeringPose(position, Math.atan2(-direction.x, -direction.z), Math.asin(direction.y));
    game.selectEngineeringSaw();
    yard.reset();
    const target = yard.scan(game.probe(), camera, 1280, 800)
      .find(item => item.body === body && matches(item.node));
    if (target) return target;
  }
  assert.fail('не найдено положение для выбора фрагмента пилой');
}

function cut(game, tree, target, tick) {
  const previous = new Set(tree.world.bodies);
  game.setEngineeringCut({ ...target.node.point, tilt: 0 }, tree);
  game.press();
  for (let i = 0; i < 500 && game.probe().saw; i++) tick();
  game.release();
  assert.equal(game.probe().saw, null, 'пропил выполнен до конца');
  return tree.world.bodies.filter(body => !previous.has(body));
}

if (!process.argv[2]) {
execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--voxel'], { stdio: 'inherit' });
execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--detached'], { stdio: 'inherit' });
{
  const { game, camera, bench, tree, tick } = await setup([{ x: 0, z: 0, r: .20 }]);
  const whole = tree.world.bodies.find(body => body.logs?.length && body.limbs?.length);
  const attached = spatialNodes(tree, wide, whole).filter(node =>
    node.station.kind === 'branch' && node.station.axis.level > 0);
  assert.ok(attached.length, 'на лежащем дереве сохранились прикреплённые ветви');
  for (const node of attached) {
    assert.equal(node.station.rows.length, 1, 'у прикреплённой ветви одна точка');
    assert.equal(node.point.s, node.station.first, 'точка находится у основания');
    assert.ok(node.point.radial.distanceTo(fallenBranchCutSide(
      node.station.limb, node.station.axis, node.point.s)) < 1e-8, 'сторона выбирается автоматически');
  }
  const attachedNode = attached[0];
  game.setEngineeringCut({ ...attachedNode.point, tilt: 0 }, tree);
  const attachedRotation = game.probe().saw.q.clone();
  assert.equal(game.probe().saw.fallenBranchCut, true);
  game.clearEngineeringCut();
  game.setEngineeringCut({ ...attachedNode.point, tilt: 45 }, tree);
  assert.deepEqual(game.probe().saw.q, attachedRotation, 'наклон прикреплённой ветви автоматический');
  game.clearEngineeringCut();
  const ground = tree.world.bodies.filter(body => body.limb?.parts.length);
  assert.ok(ground.length, 'при падении без соседей отделились ветви');
  for (const body of ground) {
    assert.equal(body.limb.parts[0].axis.level, 1);
    assert.equal(classifyLimbBody(body).wood.tooHeavy, false);
  }
  const groundFragment = ground.find(body => body.wood.canDrag && spatialNodes(tree, wide, body).length);
  assert.ok(groundFragment, 'отломанная о землю ветвь получила точки');
  settle(tree, groundFragment, tick);
  chooseSaw(game, camera, tree, groundFragment);
  const fine = ground.find(body => body !== groundFragment && tree.world.bodies.includes(body)
    && body.limb.parts[0].to - body.limb.parts[0].from > 1);
  assert.ok(fine && spatialNodes(tree, wide, fine).length === 0, 'тонкая ветвь не получила лишних точек');
  console.log(`Удар о землю: ${groundFragment.wood.mass} кг, пила выбирает ветвь.`);
  bench.landed();
  const node = spatialNodes(tree, game.engineeringAccessRange()).find(n =>
    n.station.body && n.station.axis?.level === 0 && n.station.axis.stem === undefined);
  assert.ok(node, 'на лежащем дереве найдена развилка');
  const old = new Set(tree.world.bodies);
  game.setEngineeringCut({ ...node.point, tilt: 0 }, tree);
  game.press();
  for (let i = 0; i < 400 && game.probe().saw; i++) tick();
  game.release();
  assert.equal(game.probe().saw, null, 'пропил выполнен до конца');
  const body = tree.world.bodies.find(b => !old.has(b) && b.limbs?.length === 3);
  assert.ok(body, 'отдельное тело зарегистрировано в мире дерева');
  settle(tree, body, tick);
  const wood = classifyLimbBody(body).wood;
  assert.ok(!wood.tooHeavy && wood.canDrag && wood.mass > 70, 'тяжёлую развилку можно тащить');
  assert.ok(body.limbs.every(limb => limb.parts[0].cutFrom));
  const yard = yardTargets((owner, object) => spatialNodes(owner, game.engineeringAccessRange(), object),
    [], game.reachableWood);
  let witnessed = false;
  for (const capsule of body.capsules.filter(c => c.r >= .05).filter((_, i) => i % 5 === 0)) {
    const center = capsule.A.clone().add(capsule.B).multiplyScalar(.5).add(tree.root.position);
    for (let k = 0; k < 8; k++) {
      const position = center.clone().add(new THREE.Vector3(Math.cos(k * Math.PI / 4), 0, Math.sin(k * Math.PI / 4)));
      position.y = 0;
      const direction = center.clone().sub(position.clone().add(new THREE.Vector3(0, 1.6, 0))).normalize();
      game.setEngineeringPose(position, Math.atan2(-direction.x, -direction.z), Math.asin(direction.y));
      game.selectEngineeringHands();
      yard.reset();
      const hand = yard.scan(game.probe(), camera, 1280, 800).find(item => item.body === body);
      if (!hand) continue;
      assert.equal(hand.type, 'hand');
      game.handleEngineeringWood(hand);
      assert.strictEqual(game.probe().grasp?.body, body, 'игра разрешает волочение');
      game.handleEngineeringWood(null);
      assert.equal(game.probe().grasp, null, 'игрок отпускает древесину');
      settle(tree, body, tick);
      witnessed = true;
      break;
    }
    if (witnessed) break;
  }
  assert.ok(witnessed, 'найдено положение с реальной доступностью руками');
  const primary = body.limbs[0];
  const selected = chooseSaw(game, camera, tree, body, n => n.station.limb === primary
    && n.station.part === primary.parts[0] && Math.abs(n.point.s - n.station.first - .5) < 1e-6);
  const pieces = cut(game, tree, selected, tick);
  assert.ok(!tree.world.bodies.includes(body), 'исходное тело разделено');
  assert.ok(pieces.length >= 2 && pieces.every(piece => 1 / piece.invMass < wood.mass),
    'обе части легче исходного тела');
  const short = pieces.find(piece => piece.limbs?.length === 1
    && Math.abs(piece.limbs[0].parts[0].to - piece.limbs[0].parts[0].from - .5) < 1e-6);
  assert.ok(short, 'получен самостоятельный короткий фрагмент');
  settle(tree, short, tick);
  const shortWood = classifyLimbBody(short).wood;
  assert.equal(shortWood.tooHeavy, false);
  assert.equal(spatialNodes(tree, wide, short).length, 0,
    'короткий переносимый фрагмент не получает лишних точек');
  console.log(`Ручная разделка: ${wood.mass} кг; короткий фрагмент ${shortWood.mass} кг можно перемещать.`);
}

{
  const { game, camera, tick } = await setup([{ x: 0, z: 0, r: .20 }, { x: 4, z: 0, r: .20 }]);
  const neighbor = game.probe().trees[1];
  neighbor.root.updateWorldMatrix(true, true);
  const fragments = neighbor.world.bodies.filter(body => body.limb?.parts.length);
  assert.ok(fragments.length, 'падающее дерево отделило ветви соседа');
  const body = fragments.find(item => classifyLimbBody(item).wood.mass > 50);
  assert.ok(body, 'среди них есть тяжёлая по массе ветвь');
  settle(neighbor, body, tick);
  const wood = body.wood;
  assert.equal(body.limb.parts[0].axis.level, 1);
  assert.equal(body.limb.parts[0].cutFrom, true);
  assert.equal(wood.tooHeavy, false, 'боковую ветвь игра разрешает тащить');
  assert.equal(wood.canDrag, true);
  const target = chooseSaw(game, camera, neighbor, body);
  const all = spatialNodes(neighbor, wide, body).filter(node => node.station.axis === body.limb.parts[0].axis);
  assert.ok(all.length >= 2, 'у настоящего отделённого фрагмента несколько поперечных точек');
  assert.ok(['up', 'down', 'left', 'right'].some(direction =>
    chooseSpatialNeighbor(target.node, all, direction, camera, 1)), 'между точками можно перемещаться');
  game.setEngineeringCut({ ...target.node.point, tilt: 0 }, neighbor);
  assert.equal(game.probe().saw.fallenBranchCut, false, 'фрагмент не считается прикреплённой ветвью');
  const rotation = game.probe().saw.q.clone();
  game.clearEngineeringCut();
  game.setEngineeringCut({ ...target.node.point, tilt: 45 }, neighbor);
  assert.deepEqual(game.probe().saw.q, rotation, 'наклон самостоятельного фрагмента остаётся штатным');
  const control = {
    bias: 1, pressureTurns: 0, advance: () => 1,
    pressureTurn() { this.pressureTurns++; return .01; },
    move() {},
  };
  game.setEngineeringControl(control);
  game.press();
  for (let i = 0; i < 8; i++) tick();
  game.release();
  assert.equal(control.pressureTurns, 0, 'боковой нажим на самостоятельном фрагменте не применяется');
  assert.ok(game.probe().saw?.depth > 0, 'самостоятельный фрагмент пилится нажимом всей шиной');
  game.clearEngineeringCut();
  game.setEngineeringControl(null);
  console.log(`Удар соседа: ${wood.mass} кг, пила выбирает ветвь.`);
}
}

if (process.argv[2] === '--voxel') {
  const { game, camera, bench, tree, tick } = await setup([{ x: 0, z: 0, r: .30, seed: 0 }]);
  bench.landed();
  const original = tree.world.bodies.find(body => body.logs?.length);
  const log = original.logs[0], ids = [];
  for (let row = 50; row < 75; row++) for (let k = 0; k < log.m; k++) for (let i = 0; i < log.n; i++)
    if (log.at(i, row, k)) ids.push(row * log.n * log.m + k * log.n + i);
  tree.world.remove(original);
  original.object.removeFromParent();
  const part = log.detach(ids), { volume, center, inertia, balls } = part.form();
  const object = new THREE.Group();
  part.group.position.set(0, part.floor * VOXEL, 0).sub(center);
  object.add(part.group);
  tree.root.add(object);
  const body = new Body(object, {
    mass: DENSITY * volume, inertia: inertia.multiplyScalar(DENSITY),
    position: new THREE.Vector3(3, .5, 0),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2),
    capsules: balls.map(({ at, r }) => { const a = at.sub(center); return { a, b: a, r }; }),
  });
  body.voxels = part;
  tree.world.add(body);
  body.park();
  tree.root.updateWorldMatrix(true, true);
  const wood = classifyLimbBody(body).wood;
  assert.ok(!wood.tooHeavy && wood.canDrag && wood.canSaw && wood.cm === 50 && wood.mass > 70);
  assert.match(wood.verdict, /можно тащить/i, 'карточка согласована с возможностью перемещения');
  const target = chooseSaw(game, camera, tree, body);
  game.selectEngineeringHands();
  const yard = yardTargets((owner, object) => spatialNodes(owner, game.engineeringAccessRange(), object),
    [], game.reachableWood);
  const hand = yard.scan(game.probe(), camera, 1280, 800).find(item => item.body === body);
  assert.equal(hand?.type, 'hand', 'доступность рук не зависит от старого ограничения по длине');
  game.handleEngineeringWood(hand);
  assert.strictEqual(game.probe().grasp?.body, body, 'комель действительно захвачен руками');
  game.handleEngineeringWood(null);
  assert.equal(game.probe().grasp, null, 'игрок отпускает комель');
  game.selectEngineeringSaw();
  assert.ok(target.node.row > 0 && target.node.row < part.ny - 1, 'точка внутри древесины');
  const previous = new Set(tree.world.bodies), row = target.node.row;
  const initial = part.sums[row * 16];
  game.setEngineeringCut({ ...target.node.point, tilt: 0 }, tree);
  game.press();
  for (let i = 0; i < 600 && game.probe().saw; i++) tick();
  game.release();
  assert.ok(game.probe().saw && part.sums[row * 16] < initial, 'первый проход удаляет древесину');
  game.clearEngineeringCut();
  const remaining = spatialNodes(tree, wide, body).find(node => node.row === row);
  assert.ok(remaining, 'начатый пропил остаётся доступен');
  game.setEngineeringCut({ ...remaining.point, tilt: 0 }, tree);
  const rotation = game.probe().saw.q.clone();
  game.clearEngineeringCut();
  game.setEngineeringCut({ ...remaining.point, tilt: 45 }, tree);
  assert.deepEqual(game.probe().saw.q, rotation, 'второй проход остаётся на штатных 0°');
  game.press();
  for (let i = 0; i < 600 && game.probe().saw; i++) tick();
  game.release();
  assert.ok(!game.probe().saw, 'второй проход полностью разделяет комель');
  const pieces = tree.world.bodies.filter(piece => !previous.has(piece) && piece.voxels);
  assert.ok(pieces.length >= 2 && pieces.every(piece => 1 / piece.invMass < wood.mass));
  console.log(`Короткий сдвоенный комель из геометрии дерева: ${wood.mass} кг, разделён двумя проходами.`);
}

if (process.argv[2] === '--detached') {
  const { game, camera, bench, tree, tick } = await setup([{ x: 0, z: 0, r: .20 }]);
  bench.landed();
  const whole = tree.world.bodies.find(body => body.logs?.length && body.limbs?.length);
  const branch = spatialNodes(tree, game.engineeringAccessRange(), whole).find(node =>
    node.station.axis?.level === 1 && node.station.part.to - node.station.first > 4);
  assert.ok(branch, 'найдена настоящая прикреплённая ветвь');
  assert.deepEqual(branch.station.rows, [branch.station.first]);
  const control = {
    bias: 1, pressureTurns: 0, advance: () => 1,
    pressureTurn() { this.pressureTurns++; return .01; },
    move() {},
  };
  game.setEngineeringControl(control);
  game.setEngineeringCut({ ...branch.point, tilt: 0 }, tree);
  const attachedRotation = game.probe().saw.q.clone();
  game.clearEngineeringCut();
  game.setEngineeringCut({ ...branch.point, tilt: 45 }, tree);
  assert.equal(game.probe().saw.fallenBranchCut, true);
  assert.deepEqual(game.probe().saw.q, attachedRotation);
  const before = new Set(tree.world.bodies);
  game.press();
  for (let i = 0; i < 600 && game.probe().saw; i++) tick();
  game.release();
  assert.equal(game.probe().saw, null, 'прикреплённая ветвь действительно отпилена');
  assert.equal(control.pressureTurns, 0, 'нажим прикреплённой ветви не применяется');
  const body = tree.world.bodies.find(item => !before.has(item) && item.limb?.parts[0]?.axis === branch.station.axis);
  assert.ok(body && body.limb.parts[0].cutFrom, 'получен самостоятельный фрагмент той же ветви');
  settle(tree, body, tick);
  const target = chooseSaw(game, camera, tree, body);
  const points = spatialNodes(tree, wide, body).filter(node => node.station.axis === branch.station.axis);
  assert.ok(points.length >= 2 && points.every(node => node.point.s > node.station.first),
    'на отделённой ветви появились поперечные точки');
  assert.ok(['up', 'down', 'left', 'right'].some(direction =>
    chooseSpatialNeighbor(target.node, points, direction, camera, 1)));
  game.setEngineeringCut({ ...target.node.point, tilt: 0 }, tree);
  assert.equal(game.probe().saw.fallenBranchCut, false);
  const detachedRotation = game.probe().saw.q.clone();
  game.clearEngineeringCut();
  game.setEngineeringCut({ ...target.node.point, tilt: 45 }, tree);
  assert.deepEqual(game.probe().saw.q, detachedRotation, 'наклон самостоятельного фрагмента фиксирован');
  game.press();
  for (let i = 0; i < 8; i++) tick();
  game.release();
  assert.equal(control.pressureTurns, 0, 'боковой нажим на отделённой ветви не применяется');
  assert.ok(game.probe().saw?.depth > 0, 'отделённая ветвь пилится нажимом всей шиной');
  game.clearEngineeringCut();
  game.setEngineeringControl(null);
  console.log('Реальная ветвь: одна точка до отделения, поперечные точки и обычное управление после него.');
}
