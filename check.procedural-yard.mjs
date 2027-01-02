import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style = {};
    this.dataset = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    this.children = [];
  }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  querySelector() { return this.child ??= new Element(); }
  querySelectorAll(selector) { return selector === 'button' ? Array.from({ length: 5 }, () => new Element()) : []; }
  getAttribute() { return ''; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
  decode() { return Promise.resolve(); }
  set src(value) {
    this.imageSource = value;
    this.width = this.height = 64;
    queueMicrotask(() => this.dispatchEvent(new Event('load')));
  }
  get src() { return this.imageSource; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  getContext() {
    return new Proxy({
      getImageData: (_, __, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, key) => target[key] ?? (() => {}) });
  }
}
const elements = new Map(), events = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element(),
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  },
  querySelector: () => new Element(), createElement: () => new Element(), createElementNS: () => new Element(),
});
globalThis.location = { search: '?stand=engineering' };
const { GATES, WICKET, YARD } = await import('./src/fence.js');
globalThis.matchMedia = () => ({ matches: true });
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.localStorage = { getItem: () => null };
globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 1;
globalThis.Image = Element;
globalThis.AudioContext = class {
  state = 'running';
  sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.Path2D = class {
  moveTo() {}
  lineTo() {}
};

const { buildHouse, R, PLINTH } = await import('./src/house.js');
const { porchReach } = await import('./src/porch.js');
const { createWoodyard } = await import('./src/campfire.js');
const { loadMaple, mapleKey } = await import('./src/maple-library.js');
const { crownSiteBounds, loadCrownSample } = await import('./src/crown-study.js');
const { SITE_CUT_HEIGHT } = await import('./src/yard-felling-site.js');
const { buildVillageGround } = await import('./src/village-ground.js');
const { yardNoon } = await import('./src/yard-noon.js');
const {
  buildEngineeringYard, engineeringHousePlan, engineeringYardSeed, engineeringWoodyard,
  engineeringMapleChoices, placeEngineeringHouse, placeEngineeringMaples, engineeringYardAccess, engineeringFellingOptions,
} = await import('./src/engineering-yard-generation.js');

const crownsByKey = new Map();
function crownFor(key) {
  if (!crownsByKey.has(key)) crownsByKey.set(key, loadCrownSample(key).then(crownSiteBounds));
  return crownsByKey.get(key);
}
const floor = () => 0;
const crownResources = plots => Promise.all(plots.map(({ r, seed }) => crownFor(mapleKey(r, seed))));
async function siteFor(seed) {
  const scene = new THREE.Scene(), plan = engineeringHousePlan(seed), house = buildHouse(plan);
  placeEngineeringHouse(seed, house);
  const site = await buildEngineeringYard(seed, plan, house);
  scene.add(house, site.paths.group, ...site.buildings.objects, ...site.utilities.groups);
  const choices = engineeringMapleChoices(seed);
  return { scene, plan, house, site, choices };
}
function dispose(scene) {
  scene.traverse(part => part.geometry?.dispose());
}

function checkStandingWood(trees, obstacles, label) {
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), box = new THREE.Box3();
  for (const { base, resource } of trees) {
    for (const { points } of resource.skeleton.axes) {
      const bounds = new THREE.Box3();
      for (const { p, r } of points) {
        bounds.expandByPoint(p.clone().add(base).addScalar(r));
        bounds.expandByPoint(p.clone().add(base).addScalar(-r));
      }
      const nearby = obstacles.filter(o => o.box.intersectsBox(bounds));
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const length = a.p.distanceTo(b.p);
        ray.origin.copy(a.p).add(base);
        ray.direction.subVectors(b.p, a.p).normalize();
        for (const obstacle of nearby) {
          box.copy(obstacle.box).expandByScalar(Math.max(a.r, b.r));
          assert.ok(!box.containsPoint(ray.origin) && (!ray.intersectBox(box, hit) || hit.distanceTo(ray.origin) > length),
            `${label}: древесина пересекает ${obstacle.root?.name ?? 'границу'}`);
        }
      }
    }
  }
}

assert.equal(engineeringYardSeed(new URLSearchParams('seed=0')), 0);
assert.equal(engineeringYardSeed(new URLSearchParams('seed=4294967295')), 4294967295);
assert.throws(() => engineeringYardSeed(new URLSearchParams('seed=4294967296')), RangeError);
assert.throws(() => engineeringYardSeed(new URLSearchParams('seed=12.5')), RangeError);
assert.equal(engineeringYardSeed(new URLSearchParams(), () => .5), 2 ** 31);

const kinds = new Set(), houses = new Set(), layouts = new Set(), utilityRoutes = new Set(), sizeMixes = new Set();
const [start = 0, count = 128] = process.argv.slice(2).map(Number);
let hardTrees = 0, previousWear;
for (const seed of Array.from({ length: count }, (_, i) => (start + i) >>> 0)) {
  const { scene, plan, house, site, choices } = await siteFor(seed);
  const woodyard = createWoodyard({ scene, ...engineeringWoodyard, withFence: false, withPaving: false });
  const resources = await Promise.all(choices.map(({ r, seed }) => loadMaple(r, seed, true, false)));
  const crowns = await crownResources(choices);
  const plots = placeEngineeringMaples(seed, site, woodyard, choices, resources, crowns);
  const trees = plots.map(({ x, z }, i) => ({ base: new THREE.Vector3(x, 0, z), resource: resources[i] }));
  const label = `Зерно ${seed}`;
  assert.equal(site.paths.group.children.length, 0, `${label}: дорожки не создают отдельную геометрию`);
  assert.ok(site.paths.wear.isDataTexture, `${label}: единая карта вытаптывания`);
  assert.equal(site.paths.wear.image.width, 512, label);
  assert.equal(site.paths.wear.image.height, 320, label);
  assert.ok(site.paths.wear.image.data.some(value => value > 0), `${label}: карта покрывает тропы`);
  if (previousWear) assert.notDeepEqual(site.paths.wear.image.data, previousWear, `${label}: другое зерно меняет карту`);
  previousWear = site.paths.wear.image.data.slice();
  assert.ok(plots.every(p => !site.paths.blocks(p.x, p.z, p.r)), label + " — ствол на тропе");
  assert.ok(site.paths.blocks(0, 12, 0) && site.paths.blocks(-4.8, 12, 0), label + " — подход к воротам и калитке");
  for (const route of site.paths.routes) {
    if (route.destination === 'gate' || route.destination === 'entry') continue;
    assert.ok(site.paths.coverage(route.entry.x, route.entry.z) > 0.5, `${label}: тропа ${route.destination} достигает входа`);
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2);
      for (let n = 1; n < steps; n++) {
        const t = n / steps;
        assert.ok(site.paths.coverage(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > 0.5,
          `${label}: на тропе ${route.destination} нет швов`);
      }
    }
  }
  for (const [i, { x, z }] of site.approaches.slice(0, 4).entries()) {
    assert.ok(site.paths.blocks(x, z, 0.35), `${label}: нет тропы к реальному входу ${i} (${x}, ${z})`);
  }
  for (let z = 5; z <= 12; z += .25) {
    assert.equal(site.paths.coverage(GATES.at, z), 0, label + ' — въезд под травой');
  }
  assert.ok(site.paths.coverage(WICKET.at, 12) > .5, label + ' — тропа у калитки');
  const gateRoute = site.paths.routes.find(({ destination }) => destination === 'gate');
  if (site.buildings.kind !== 'garage') {
    const length = gateRoute.points.slice(1).reduce((sum, point, i) =>
      sum + Math.hypot(point.x - gateRoute.points[i].x, point.z - gateRoute.points[i].z), 0);
    assert.ok(length <= 2.7, `${label}: без гаража въезд заканчивается сразу за воротами`);
    const entryRoute = site.paths.routes.find(({ destination }) => destination === 'entry');
    assert.deepEqual(entryRoute.entry, gateRoute.points[0], `${label}: въезд непрерывно соединён с тропой двора`);
  }
  const door = plan.openings.find(opening => opening.kind === 'door');
  const porch = {
    x: house.position.x + plan.w / 2 + R + porchReach(plan.tambour, PLINTH + door.bottom),
    z: house.position.z + door.at,
  };
  const houseRoute = site.paths.routes.find(({ destination }) => destination === 'house');
  assert.deepEqual(houseRoute.entry, porch, `${label}: подход заканчивается у двери дома`);
  const outbuildingRoute = site.paths.routes.find(({ destination }) => destination === site.buildings.kind);
  assert.deepEqual(outbuildingRoute.entry, site.buildings.path.points.at(-1),
    `${label}: подход заканчивается у входа хозяйственной постройки`);
  for (const box of site.buildingBounds) {
    if (box.max.y <= 0 || box.min.y >= 1.8) continue;
    for (let z = box.min.z; z <= box.max.z; z += 0.2) for (let x = box.min.x; x <= box.max.x; x += 0.2) {
      assert.ok(!site.paths.blocks(x, z), `${label}: тропа не пересекает здание`);
    }
  }
  assert.equal(plots.length, 10, label);
  assert.equal(new Set(plots.map(({ r, seed }) => mapleKey(r, seed))).size, 10, label);
  assert.ok(site.walkable(0, 0) && woodyard.canWalk(0, 0), label);
  if (seed === start) {
    const repeat = await siteFor(seed);
    const repeatedWoodyard = createWoodyard({
      scene: repeat.scene, ...engineeringWoodyard, withFence: false, withPaving: false,
    });
    assert.deepEqual(repeat.plan, plan, 'зерно повторяет архитектуру и отделку');
    assert.deepEqual(repeat.site.buildingBounds, site.buildingBounds, 'зерно повторяет геометрию построек');
    assert.deepEqual(repeat.site.utilities.previewRoutes, site.utilities.previewRoutes, 'зерно повторяет коммуникации');
    assert.deepEqual(repeat.site.paths.wear.image.data, site.paths.wear.image.data, 'зерно повторяет карту вытаптывания');
    const ground = buildVillageGround({ plots: [], vehicle: { x: 1000, z: 1000, length: 0 } }, 200, site.paths.wear);
    const shader = {
      uniforms: {},
      vertexShader: '',
      fragmentShader: '#include <common>\n#include <map_pars_fragment>\n#include <map_fragment>\n#include <color_fragment>\n#include <opaque_fragment>',
    };
    ground.ground.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.yardWear.value, site.paths.wear, 'карта подключена к существующему материалу земли');
    assert.ok(shader.fragmentShader.includes('uniform sampler2D soil, marks, yardWear;'));
    assert.ok(shader.fragmentShader.includes('texture2D(yardWear, wearUv)'));
    const scene = new THREE.Scene(), house = new THREE.Group();
    const logs = new THREE.Group(), seams = new THREE.Group();
    logs.material = [new THREE.MeshLambertMaterial()];
    seams.material = new THREE.MeshLambertMaterial();
    house.add(logs, seams);
    scene.add(ground.ground, ground.grass);
    const noon = await yardNoon(scene, house, ground.ground, site);
    const noonShader = { uniforms: {}, vertexShader: '', fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    ground.ground.material.onBeforeCompile(noonShader);
    assert.equal(noonShader.uniforms.pathMask.value, site.paths.wear, 'полуденная фактура использует ту же карту');
    assert.ok(noonShader.fragmentShader.includes("trailUV=.5+yard/vec2(40.,25.)"), "карта совпадает с направлением осей двора");
    assert.ok(noonShader.fragmentShader.includes('texture2D(pathMask,trailUV).r'));
    assert.ok(!noonShader.fragmentShader.includes('texture2D(yardWear,'), 'нет второго слоя поверх полуденной тропы');
    assert.ok(noonShader.uniforms.wallDepth.value.isCanvasTexture, 'контуры разметки падения сохранены');
    assert.ok(noonShader.fragmentShader.includes('uniform sampler2D wallDepth;'));
    const fan = { dir: new THREE.Vector3(1, 0, 0), reach: 10, half: .25 };
    noon.ink.update({ base: new THREE.Vector3() }, { ...fan, other: fan });
    assert.equal(noonShader.uniforms.inkCount.value, 2);
    noon.ink.update();
    assert.equal(noonShader.uniforms.inkCount.value, 0, 'оба сектора убраны после выхода');
    const beat = noonShader.uniforms.beat.value;
    noon.ink.pulse(500);
    assert.equal(noonShader.uniforms.beat.value, beat, 'нет мерцания при ходьбе');
    ground.ground.geometry.dispose();
    ground.grass.geometry.dispose();
    assert.deepEqual(placeEngineeringMaples(seed, repeat.site, repeatedWoodyard, repeat.choices, resources, crowns), plots,
      'новая сборка участка повторяет делянки и формы деревьев');
    dispose(repeat.scene);
  }
  const access = engineeringYardAccess(site, woodyard, trees);
  assert.ok(access.zones.every(Boolean), `${label}: основные зоны`);
  assert.ok(access.sides.every(sides => sides.some(Boolean)), `${label}: места пиления`);

  const boxes = site.buildingBounds;
  const yardBox = new THREE.Box3().setFromObject(woodyard.root);
  checkStandingWood(trees, [...site.staticBoxes, { box: yardBox }], label);
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.min.x > -19.84 && box.max.x < 19.84 && box.min.z > -12.34 && box.max.z < 12.34, `${label}: здание внутри забора`);
    assert.ok(!yardBox.intersectsBox(box), `${label}: здание не заходит на костёр или поленницу`);
    for (const other of boxes.slice(i + 1)) assert.ok(!box.intersectsBox(other), `${label}: раздельные здания`);
  }
  for (const obstacle of site.utilities.fallObstacles) for (const building of site.buildings.boxes) {
    if (obstacle.root.name === 'garage-power' && building.root === site.buildings.garage?.group) continue;
    assert.ok(!obstacle.box.intersectsBox(building.box), `${label}: ${obstacle.utility} и ${building.root.name}`);
  }
  for (const [i, tree] of plots.entries()) {
    assert.ok(Math.abs(tree.x) < 19 && Math.abs(tree.z) < 11.5 && Math.hypot(tree.x, tree.z) > 2, label);
    for (const other of plots.slice(i + 1)) assert.ok(Math.hypot(tree.x - other.x, tree.z - other.z) >= 3, label);
    if (Math.min(20 - Math.abs(tree.x), 12.5 - Math.abs(tree.z), ...boxes.map(box => box.distanceToPoint(trees[i].base))) < 4)
      hardTrees++;
  }
  kinds.add(site.buildings.kind);
  houses.add(JSON.stringify([plan.w, plan.d, plan.middle !== null, plan.roof, plan.windows.paint]));
  sizeMixes.add(plots.map(tree => tree.r).sort().join());
  layouts.add(JSON.stringify([house.position, ...site.buildings.objects.map(root => root.position), plots]));
  utilityRoutes.add(JSON.stringify(site.utilities.previewRoutes));
  dispose(scene);
}
if (count >= 100) {
  assert.equal(kinds.size, 4);
  assert.ok(houses.size > 12);
  assert.ok(sizeMixes.size > 4);
  assert.equal(layouts.size, count);
  assert.equal(utilityRoutes.size, count);
  assert.ok(hardTrees >= count, 'остались деревья рядом с забором или постройками');
}
console.log(`Процедурный двор: ${count} зёрен, ${kinds.size} вида построек, ${hardTrees} деревьев рядом с препятствиями.`);

const { attachGame } = await import('./src/main.js');
const { pointAzimuth, trunkSurfacePoint } = await import('./src/engineering-geometry.js');
const { blow, wind } = await import('./src/wind.js');
const liveSeed = 0; // У тонкого клёна рядом с препятствием есть доступное направление валки.
const { scene, site, choices } = await siteFor(liveSeed);
const camera = new THREE.PerspectiveCamera();
const liveResources = await Promise.all(choices.map(({ r, seed }) => loadMaple(r, seed, true, false)));
const contacts = [];
for (const obstacle of site.staticBoxes) obstacle.onHit = p => contacts.push([obstacle.root?.name, p.toArray()]);
let liveDirection;
let placed = 0, planted;
const game = await attachGame({
  scene, camera, ground: floor, groundNormal: (x, z, out) => out.set(0, 1, 0), walkable: site.walkable,
  createWoodyard, woodyardOptions: engineeringWoodyard, treePlots: choices,
  placeTrees(woodyard, plots, resources, crowns) {
    placed++;
    planted = placeEngineeringMaples(liveSeed, site, woodyard, plots, resources, crowns);
    return planted;
  },
  crowns: { prepare: (resource, key) => crownFor(key), update() {} },
  study: {
    engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
    query: box => site.staticBoxes.filter(o => o.box.intersectsBox(box)),
    onFall(direction) { liveDirection = direction.clone(); }, onImpact() {}, onLand() {},
  },
});
blow(.3, 0, .8);
wind.time = 0;
const layout = () => game.probe().trees.map(tree => ({
  base: tree.base.toArray(), seed: tree.seed, com: tree.com.toArray(), bark: tree.bark[0].map.offset.toArray(),
}));
await game.regrow();
const original = layout();
const liveTrees = game.probe().trees.map((tree, i) => ({ base: tree.base.clone(), resource: liveResources[i], r: planted[i].r }));
const options = engineeringFellingOptions(site, game.probe().woodyard, liveTrees, await crownResources(choices));
assert.equal(placed, 1);
let fell = 0, clock = 0;
for (const [i, plot] of planted.entries()) {
  const tree = game.probe().trees[i];
  const cuts = options[i];
  if (cuts === null) continue;
  assert.ok(cuts.length, 'у тонкого клёна около препятствия есть достижимый пропил');
  for (const cut of cuts) {
    const azimuth = pointAzimuth(cut.side), p = trunkSurfacePoint(tree.shape.stems[0], SITE_CUT_HEIGHT, azimuth);
    const stand = { x: plot.x + p.x + Math.cos(azimuth) * .65, z: plot.z + p.z + Math.sin(azimuth) * .65 };
    if (!game.canStand(stand.x, stand.z)) continue;
    game.enter(stand, -azimuth + Math.PI / 2, false, false);
    game.setEngineeringCut({ stemIndex: 0, y: SITE_CUT_HEIGHT, azimuth, tilt: 0 }, tree);
    game.press();
    for (let frame = 0; frame < 360 && !tree.fall && !tree.done; frame++) game.tick(clock += 30, .03);
    game.release();
    assert.ok(tree.fall || tree.done, 'клён действительно идёт после доступного пропила');
    game.leave();
    for (let frame = 0; frame < 400 && !tree.done; frame++) game.tick(clock += 30, .03);
    assert.ok(tree.done, 'падение завершилось');
    assert.equal(contacts.length, 0, `${plot.r}/${plot.seed} at ${plot.x},${plot.z}: ${cut.direction.toArray()} -> ${liveDirection.toArray()}; ${JSON.stringify(contacts)}`);
    fell++;
    await game.regrow();
    assert.deepEqual(layout(), original, 'сброс восстанавливает позиции, формы и центры массы');
    assert.ok(game.probe().trees.every(t => !t.fall && !t.cuts.length));
    break;
  }
}
assert.ok(fell > 0, 'проверен хотя бы один тонкий клён рядом с препятствием');
assert.equal(fell, options.filter(Boolean).length, 'каждому выбранному клёну доступен настоящий пропил');
assert.equal(placed, 1, 'сброс не запускает повторный выбор участка');
console.log(`Сброс и настоящая валка: зерно ${liveSeed}, ${fell} тонких клёнов возле препятствий.`);
