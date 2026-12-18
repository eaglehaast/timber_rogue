import * as THREE from 'three';
import { planHouse, buildHouse, R, PLINTH } from './house.js';
import { porchStairWidth } from './porch.js';
import { generator } from './random.js';
import { makeFence, YARD, GATES, WICKET } from './fence.js';
import { planGas, buildGas, gasArchOuterPost } from './gas.js';
import { planPower, buildPower } from './power.js';
import { planRoad, buildRoad } from './road.js';
import { buildLand } from './land.js';
import { prepareBirches } from './birch-tree-study.js';
import { GROVE_SETTINGS, planGrove } from './birch-grove.js';
import { prepareGroveFloor } from './birch-floor.js';
import { planRiver, buildRiver } from './river.js';
import { planPier, buildPier } from './pier.js';
import { planBanya, buildBanya } from './banya.js';
import { planOuthouse, buildOuthouse, outhouseBlocks } from './outhouse.js';
import { greenhouseSite, greenhouseBlocks, buildGreenhouse } from './greenhouse.js';
import { planShed, buildShed, onShedFloor, shedBlocks, shedDeck } from './shed.js';
import { planGarage, garageEntrance, buildGarage, garageBlocks, garageCorners, garageIntersects, GARAGE_COLORS, GARAGE_VARIANTS, GAME_GARAGE } from './garage.js';
import { buildGaragePower } from './garage-power.js';
import { planField, buildField } from './field.js';
import { shapeGround, height, normal } from './terrain.js';
import { makeWorld, makeMeadow, makeMeadowInSteps, RINGS } from './world.js';
import { driftClouds } from './sky.js';
import { blow, stepWind } from './wind.js';
import { EYE, forwardOf } from './player.js';
import { PHONE, mode, NO_GRASS } from './device.js';
import { attachGame, MAPLES, mapleYard } from './main.js';
import { createWoodyard, PAVING_HALF, yardPavingContains, yardPavingOutline } from './campfire.js';
import { Smoke } from './smoke.js';
import { fitPavingCenter, fitTreePlots } from './route.js';
import { planPaths } from './paths.js';
import { performanceMonitor as perf } from './performance.js';
import { loadingProgress } from './loading-progress.js';

// Один двор для облёта и игры. Здесь собирается участок и рисуется кадр; main.js ведёт клёны, пилу и игрока.
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.info.autoReset = false;
renderer.setPixelRatio(mode === 'game' ? 1 : Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const FOV = 45, camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
// Ближнего кольца панорамы (луг со стогами в 45 м) на стенде нет: вокруг двора будет своя местность объёмом
// по плану Никиты (2026-11-08). Земля тянется до кольца гор.
const world = await perf.measureAsync('world', () => makeWorld(renderer, scene, [RINGS.far]));
if (mode === 'game') await loadingProgress('Готовим двор…', 4);

// Дом стоит фасадом к улице у забора, за палисадником в 1,5–2,5 м (Никита, 2026-11-08: фасад прямо в линию забора
// не нравится). Боком с крыльцом — к воротам, в ASIDE от их середины. Земля под домом выровнена (terrain.js).
const PALISADE = [1.5, 2.5], ASIDE = 5;
const MEADOW = YARD.w; // ширина участка с вертикальными пучками
const GROUND = 2 * RINGS.far[1]; // плоская земля до кольца панорамы во всех направлениях
const neighborStand = mode === 'fly' && new URLSearchParams(location.search).has('neighbors')
  ? await import('./neighbor-yards.js') : null;
const neighborControls = document.querySelector('#neighbor-controls');
const neighborVisibility = document.querySelector('#neighbor-visible');
const NEIGHBOR_FOV = 60;
let neighborSide = -1;
let house = null, yard = null, layout = null;
let cameraBuildings = [];
let garage = null, garageColor = GAME_GARAGE.color, garageVariant = GAME_GARAGE.variant;
let garageSeed = 1;
if (mode === 'fly') {
  try {
    const saved = localStorage.getItem('garage-finish');
    if (saved === 'original' || Object.hasOwn(GARAGE_COLORS, saved)) garageColor = saved;
    const variant = localStorage.getItem('garage-variant');
    if (Object.hasOwn(GARAGE_VARIANTS, variant)) garageVariant = variant;
  } catch {}
}
const treePlots = MAPLES.map((tree) => ({ ...tree }));
const animated = [];
const label = document.getElementById('seed');
let revision = 0;
let initialBuild = true;
async function rebuild(seed) {
  const current = ++revision;
  const loading = mode === 'game' && initialBuild;
  const plantBirches = await prepareBirches(seed);
  if (current !== revision) return;
  if (game.active && mode === 'fly') toggleWalk();
  if (house) {
    garage?.dispose();
    scene.remove(house, yard);
    for (const part of [house, yard]) part.traverse((o) => o.geometry?.dispose());
  }
  const plan = planHouse(seed, { doorWall: 'right' }), rnd = generator(seed + 13);
  house = perf.measure('house', () => buildHouse(plan, { Smoke }));
  const front = PALISADE[0] + rnd() * (PALISADE[1] - PALISADE[0]);
  const door = 1;
  const at = { x: GATES.at - door * (plan.w / 2 + ASIDE), z: YARD.d / 2 - front - plan.d / 2 };
  // Площадка под дом — всё, что он занимает с крыльцом и свесами крыши.
  const box = new THREE.Box3().setFromObject(house), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  const pad = { x: at.x + mid.x, z: at.z + mid.z, w: size.x, d: size.z };
  const fence = YARD.d / 2, road = planRoad({ seed, fence }), land = planGrove(seed), river = planRiver({ seed, back: -fence }), field = planField(seed, river);
  const neighborSites = neighborStand ? perf.measure('neighbor houses', () => neighborStand.planNeighborYards(seed, river)) : [];
  // Калитка слева от ворот. Оставляем проход от обоих входов; дом и дрова каждый раз по разные стороны.
  const woodPad = {
    x: fitPavingCenter(YARD.w / 2, PAVING_HALF.z, YARD.w / 2, 0.45),
    z: fence - 1.65 - PAVING_HALF.x,
    w: PAVING_HALF.z * 2 + 0.8, d: PAVING_HALF.x * 2 + 0.8,
  };
  const banyaSite = planBanya(seed, river, -door);
  const outhouse = planOuthouse({ seed, yardWidth: YARD.w, street: fence, river });
  const shed = planShed(YARD.w);
  const garageHome = planGarage(YARD.w, { ...at, w: plan.w + 2 * R, d: plan.d + 2 * R });
  const garageSite = { ...garageHome };
  if (mode === 'fly') {
    try {
      const saved = JSON.parse(localStorage.getItem(`garage-placement-v2-${seed}`));
      if (saved && ['x', 'z', 'angle'].every(key => Number.isFinite(saved[key]))) {
        const candidate = { ...garageSite, x: saved.x, z: saved.z, angle: saved.angle };
        if (!garagePlacementProblem(candidate, { pad, woodPad, banya: banyaSite, river, outhouse, shed })) Object.assign(garageSite, candidate);
      }
    } catch {}
  }
  const flatGround = [pad, woodPad, banyaSite.pad, outhouse.pad, shed, greenhouseSite, ...neighborSites.flatMap(site => site.pads)];
  const shape = (trees) => shapeGround(seed, [...flatGround, ...trees], YARD.w, YARD.d,
    { dug: (x, z) => road.dug(x, z) + land.dug(x, z) + river.dug(x, z), calm: river.calm, rows: [...road.rows, ...river.rows] });
  perf.measure('terrain', () => shape(MAPLES));
  // Узлы сети привязаны к нижней ступени крыльца, краю плитняка у поленницы и нижней ступени бани.
  // Стена с дверью — боковая (left/right): её лицо стоит по X (walls.right.at = +w/2), проём отсчитывается
  // вдоль стены по Z (house.js: turn(s,x,h) = (x+wall.at, h, s)). Площадка без тамбура — глубиной 1.1 м,
  // лестница идёт от неё наружу проступями по 0.3 м (porch.js); нижняя ступень — qLow = L+(steps-1)*run.
  const doorOpening = plan.openings.find((o) => o.kind === 'door');
  const [, L] = plan.tambour ? [2.4, 1.8] : [1.8, 1.1]; // LANDINGS из porch.js: глубина площадки от стены
  const top = PLINTH + doorOpening.bottom;
  const steps = Math.max(2, Math.round(top / 0.18));               // STAIR.rise и STAIR.run из porch.js
  const qLow = L + (steps - 1) * 0.3;                              // вынос низа лестницы от лица стены
  // Положение вдоль боковой стены уже хранится в локальном z проёма: мировая точка двери — at.z + door.at.
  const porch = { x: at.x + door * (plan.w / 2 + R + qLow), z: at.z + doorOpening.at };
  const porchApproach = { x: porch.x + door * 1.6, z: porch.z };
  // Плитняк развернут вдоль правого забора; его открытый торец обращён к воротам.
  const padNear = { x: woodPad.x - PAVING_HALF.z, z: woodPad.z };
  const padApproach = { x: padNear.x - 1.2, z: padNear.z };
  const forecourt = { x0: at.x + plan.w / 2, x1: gasArchOuterPost(GATES.at),
    z0: at.z - plan.d / 2, z1: fence };
  const makePaths = (pier) => {
    const pierEntry = pier.entry, pierGuide = pier.start.clone().addScaledVector(pier.along, -2.0);
    return planPaths({
      seed, gate: { x: GATES.at, z: fence - 0.18 }, porch, porchApproach, porchWidth: porchStairWidth(plan.tambour), pad: padNear, padApproach,
      pavingOrigin: woodPad, pavingOutline: yardPavingOutline.map((p) => ({ x: p.x + woodPad.x, z: p.z + woodPad.z })),
      bath: banyaSite.approach, bathApproach: banyaSite.approachGuide, bathWidth: banyaSite.approachWidth,
      pier: { x: pierEntry.x, z: pierEntry.y }, pierApproach: { x: pierGuide.x, z: pierGuide.y },
      pierWidth: pier.width, pierEntrySurface: pier.entrySurface,
      utilityPierStart: { x: woodPad.x, z: woodPad.z - PAVING_HALF.x + 1.2 },
      house: { x: pad.x, z: pad.z, w: pad.w, d: pad.d },
      forecourt,
      outhouse: outhouse.approach, outhouseApproach: outhouse.approachGuide, outhouseWidth: outhouse.approachWidth,
      outhouseStart: { x: woodPad.x, z: woodPad.z - PAVING_HALF.x + 1.2 },
      greenhouseDoor: greenhouseSite.door,
      garageDoor: mode === 'game' ? garageEntrance(garageSite) : undefined,
      shed: shed.approach, shedApproach: shed.approachGuide, shedWidth: shed.approachWidth, shedApron: shed.apron,
    });
  };
  let pier = planPier(river, seed), paths = makePaths(pier);
  const inside = (x, z, c, w, d) => Math.abs(x - c.x) < w / 2 && Math.abs(z - c.z) < d / 2;
  const fitted = fitTreePlots(MAPLES, (x, z, r) => paths.blocks(x, z, r) || greenhouseBlocks(x, z, r)
    || garageBlocks(garageSite, x, z, r + 1.2), (x, z, r) =>
    Math.abs(x) + r >= YARD.w / 2 || z + r >= fence || z - r <= river.brow(x) + 0.5
    || inside(x, z, pad, pad.w + 2 * r, pad.d + 2 * r)
    || inside(x, z, woodPad, woodPad.w + 2 * r, woodPad.d + 2 * r)
    || inside(x, z, banyaSite.pad, banyaSite.pad.w + 2 * r + 3.3, banyaSite.pad.d + 2 * r + 3.3)
    || outhouseBlocks(outhouse, x, z, r) || onShedFloor(shed, x, z, r) || garageBlocks(garageSite, x, z, r + 1.2));
  treePlots.splice(0, treePlots.length, ...fitted);
  if (fitted.some((tree, i) => tree.x !== MAPLES[i].x || tree.z !== MAPLES[i].z)) {
    perf.measure('terrain', () => shape(treePlots));
    pier = planPier(river, seed);
    paths = makePaths(pier);
  }
  at.y = height(at.x, at.z);
  const woodCenter = new THREE.Vector3(woodPad.x, height(woodPad.x, woodPad.z), woodPad.z);
  game.placeWoodyard(woodCenter, door, -Math.PI / 2);
  const gas = planGas(plan, at, { fence, gate: GATES.at });
  const power = planPower(plan, at, gas, { fence, keep: [WICKET, GATES, road.keep] });
  const banya = perf.measure('banya', () => buildBanya(banyaSite, river, power, { plan, at }, { Smoke }));
  house.position.set(at.x, at.y, at.z);
  // Вертикальные пучки растут только во дворе, от улицы до реки.
  const lawn = (x, z) => (Math.abs(x) < YARD.w / 2 && z < fence && z > river.shore(x) ? 1 : 0);
  const grass = (x, z) => {
    if (inside(x, z, pad, pad.w, pad.d) || yardPavingContains(x - woodPad.x, z - woodPad.z)
      || banya.blocks(x, z) || banya.deck(x, z) > -Infinity || pier.deck(x, z) > -Infinity || outhouseBlocks(outhouse, x, z, 0.25)
      || greenhouseBlocks(x, z, 0.1) || treePlots.some((tree) => Math.hypot(x - tree.x, z - tree.z) < 0.8)) return 0;
    return road.grass(x, z) * lawn(x, z) * river.grass(x, z) * paths.grass(x, z) * (1 - field.cover(x, z));
  };
  if (loading) await loadingProgress('Выращиваем траву…', 5);
  const meadowOptions = { trodden: (x, z) => Math.max(road.trodden(x, z), river.trodden(x, z), paths.trodden(x, z)), lush: land.lush,
    exclude: (x, z, radius) => paths.blocks(x, z, radius) || outhouseBlocks(outhouse, x, z, radius)
      || onShedFloor(shed, x, z, radius + 0.1) || greenhouseBlocks(x, z, radius + 0.1) };
  const meadow = loading
    ? await perf.measureAsync('meadow', () => makeMeadowInSteps(grass, MEADOW, GROUND, meadowOptions,
      part => loadingProgress('Выращиваем траву…', 5 + 15 * part)))
    : perf.measure('meadow', () => makeMeadow(grass, MEADOW, GROUND, meadowOptions));
  garage = buildGarage(garageSite, garageVariant);
  garage.setColor(garageColor);
  const garagePower = buildGaragePower(power, garage);
  if (loading) await loadingProgress('Собираем двор…', 20);
  const buildYard = async () => {
    const fenceObject = perf.measure('fence', () => makeFence({ open: river.shore }));
    const parts = [meadow,
    fenceObject,
    ...perf.measure('utilities', () => [buildGas(gas), buildPower(power)]),
    perf.measure('road', () => buildRoad(road)),
    perf.measure('land', () => buildLand(land, plantBirches(GROVE_SETTINGS.depth, GROVE_SETTINGS.treeDensity)).add(
      prepareGroveFloor(seed, meadow.children[0])(NO_GRASS ? { ...GROVE_SETTINGS, grassDensity: 0 } : GROVE_SETTINGS))),
    ...perf.measure('river', () => [buildRiver(river, MEADOW), buildPier(pier)]),
    banya.group, banya.dock, banya.powerLine];
    const outhouseObject = buildOuthouse(outhouse), shedObject = buildShed(shed, seed), greenhouseObject = buildGreenhouse(seed);
    parts.push(outhouseObject, shedObject, greenhouseObject, garage.group, garagePower);
    cameraBuildings = [house, fenceObject, banya.group, banya.dock, outhouseObject, shedObject, greenhouseObject, garage.group];
    if (loading) await loadingProgress('Засеваем поле…', 29);
    parts.push(await perf.measureAsync('field', () => buildField(field, loading
      ? part => loadingProgress('Засеваем поле…', 29 + part * 28) : undefined)));
    if (loading) await loadingProgress('Прокладываем тропы…', 57);
    parts.push(perf.measure('paths', () => paths.build()));
    return new THREE.Group().add(...parts);
  };
  yard = await perf.measureAsync('yard', buildYard);
  const neighborYards = neighborStand && perf.measure('neighbor yards', () => neighborStand.buildNeighborYards(neighborSites, river));
  if (neighborYards) {
    neighborYards.visible = neighborVisibility.checked;
    yard.add(neighborYards);
  }
  if (loading) await loadingProgress('Выращиваем клёны…', 72);
  layout = { at, gas, power, road, pier, pad, woodPad, river, paths, banya, banyaSite, treePlots, forecourt, outhouse, shed, greenhouse: greenhouseSite, garage: garageSite, garageHome, garagePower, neighborYards };
  garageSeed = seed;
  showGaragePlacement();
  scene.add(house, yard);
  animated.length = 0;
  for (const group of [house, yard]) group.traverse(part => { if (part.tick) animated.push(part); });
  blow(rnd() * Math.PI * 2, 0.05 + rnd() * 0.2, rnd() * 9);
  await perf.measureAsync('trees', () => game.regrow(generator(seed + 41), loading
    ? (done, total) => loadingProgress(`Выращиваем клёны · ${done} / ${total}`, 72 + 8 * done / total) : undefined));
  if (current !== revision) return;
  if (neighborStand) showNeighborView(neighborSide);
  else view.target.set(at.x, at.y + 2.5, at.z);
  // Появление в «Игре» — у самих ворот, с внутренней стороны: спиной к улице, лицом во двор.
  // forwardOf(yaw) = (-sin yaw, 0, -cos yaw): yaw = 0 смотрит на −z, т.е. от забора у дороги вглубь участка,
  // чтобы сразу пойти вперёд: по одну руку дом с крыльцом, по другую костёр с поленницей.
  spawnPoint = { x: GATES.at, z: fence - 0.7, yaw: 0 };
  if (game.active) game.enter(spawnPoint, spawnPoint.yaw, PHONE, false);
  label.textContent = `дом ${seed} · ${plan.w} × ${plan.d} м · ${plan.courses} венцов · палисадник ${front.toFixed(1)} м`;
  initialBuild = false;
}

// Камера на сфере вокруг точки над серединой дома: yaw — вокруг, pitch — вверх, dist — расстояние.
const view = { yaw: 0.7, pitch: 0.24, dist: 21, target: new THREE.Vector3() };

function showNeighborView(side) {
  if (game.active) toggleWalk();
  neighborSide = side;
  const x = side * (YARD.w / 2 - 4.7), z = side < 0 ? -4.6 : -4.9;
  const targetZ = side < 0 ? -3.6 : -5.1;
  const yaw = Math.atan2(-side * 15, z - targetZ), pitch = -0.02, dist = 1.6;
  Object.assign(view, { yaw, pitch, dist });
  camera.fov = NEIGHBOR_FOV;
  camera.updateProjectionMatrix();
  view.target.set(x - Math.sin(yaw) * Math.cos(pitch) * dist, ground(x, z) + EYE - Math.sin(pitch) * dist,
    z - Math.cos(yaw) * Math.cos(pitch) * dist);
  for (const button of neighborControls.querySelectorAll('[data-neighbor-side]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.neighborSide) === side));
  }
}
const garageControls = document.querySelector('#garage-controls'), garageSelect = document.querySelector('#garage-color');
function updateGaragePower() {
  yard.remove(layout.garagePower);
  layout.garagePower.traverse(part => part.geometry?.dispose());
  layout.garagePower = buildGaragePower(layout.power, garage);
  yard.add(layout.garagePower);
}
const garageVariants = document.querySelector('#garage-variant'), garageDescription = document.querySelector('#garage-description');
for (const [name, { label }] of Object.entries(GARAGE_VARIANTS)) garageVariants.add(new Option(label, name));
garageVariants.value = garageVariant;
garageDescription.textContent = GARAGE_VARIANTS[garageVariant].description;
garageVariants.addEventListener('change', () => {
  garageVariant = garageVariants.value;
  const previous = garage;
  garage = buildGarage(layout.garage, garageVariant);
  garage.setColor(garageColor);
  yard.remove(previous.group);
  yard.add(garage.group);
  previous.dispose();
  updateGaragePower();
  garageDescription.textContent = GARAGE_VARIANTS[garageVariant].description;
  try { localStorage.setItem('garage-variant', garageVariant); } catch {}
});
garageSelect.add(new Option('Цвет варианта', 'original'));
for (const [name, { label }] of Object.entries(GARAGE_COLORS)) garageSelect.add(new Option(label, name));
garageSelect.value = garageColor;
garageSelect.addEventListener('change', () => {
  garageColor = garageSelect.value;
  garage.setColor(garageColor);
  try { localStorage.setItem('garage-finish', garageColor); } catch {}
});
const garageView = document.querySelector('#garage-view');
const garagePlacement = document.querySelector('#garage-position-panel');
garagePlacement.hidden = mode !== 'fly';
const garageLeft = document.querySelector('#garage-left'), garageStreet = document.querySelector('#garage-street');
const garageAngle = document.querySelector('#garage-angle'), garageStatus = document.querySelector('#garage-position-status');
const placementInputs = [garageLeft, garageStreet, garageAngle];
function showGaragePlacement() {
  const site = layout.garage;
  garageLeft.value = (site.x + YARD.w / 2).toFixed(1);
  garageStreet.value = (YARD.d / 2 - site.z).toFixed(1);
  garageAngle.value = THREE.MathUtils.radToDeg(site.angle).toFixed(0);
  garageStatus.textContent = '';
  showPlacementValues();
}
function showPlacementValues() {
  for (const input of placementInputs) {
    const value = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(input.valueAsNumber);
    document.querySelector(`output[for="${input.id}"]`).value = value + (input === garageAngle ? '°' : ' м');
  }
}
function garagePlacementProblem(site, context) {
  const corners = garageCorners(site, 0.18);
  if (corners.some(point => Math.abs(point.x) > YARD.w / 2 - 0.1 || point.z > YARD.d / 2 - 0.1)) return 'Гараж выходит за забор';
  if (corners.some(point => point.z < context.river.brow(point.x) + 0.6)) return 'Здесь начинается берег реки';
  const buildings = [[context.pad, 'дом'], [context.woodPad, 'площадка с дровами'],
    [context.banya.pad, 'баня'], [context.outhouse.pad, 'туалет'], [context.shed, 'сарай'], [greenhouseSite, 'теплица']];
  for (const [building, name] of buildings) {
    if (garageIntersects(site, building, 0.25)) return `Мешает ${name}`;
  }
  if (context.treePlots?.some(tree => garageBlocks(site, tree.x, tree.z, 2 * tree.r + 0.65))) return 'На этом месте растёт дерево';
  if (context.paths) {
    for (let across = 0; across <= 1; across += 0.1) {
      for (let depth = 0; depth <= 1; depth += 0.1) {
        const localX = (across - 0.5) * site.w, localZ = (depth - 0.5) * site.d;
        const x = site.x + Math.cos(site.angle) * localX + Math.sin(site.angle) * localZ;
        const z = site.z - Math.sin(site.angle) * localX + Math.cos(site.angle) * localZ;
        if (context.paths.blocks(x, z, 0.1)) return 'На этом месте проходит дорожка';
      }
    }
  }
  return '';
}
function moveGarage(site = { ...layout.garage, x: garageLeft.valueAsNumber - YARD.w / 2,
  z: YARD.d / 2 - garageStreet.valueAsNumber, angle: THREE.MathUtils.degToRad(garageAngle.valueAsNumber) }) {
  showPlacementValues();
  if (game.active) {
    garageStatus.textContent = 'Для расстановки переключись в облёт';
    return;
  }
  const problem = garagePlacementProblem(site, { ...layout, banya: layout.banyaSite });
  if (problem) {
    garageStatus.textContent = problem;
    return;
  }
  Object.assign(layout.garage, site);
  garage.place(site);
  updateGaragePower();
  try {
    localStorage.setItem(`garage-placement-v2-${garageSeed}`, JSON.stringify({ x: site.x, z: site.z, angle: site.angle }));
    garageStatus.textContent = 'Положение сохранено';
  } catch {
    garageStatus.textContent = 'Положение изменено. Браузер не разрешил сохранить его';
  }
}
for (const input of placementInputs) input.addEventListener('input', () => moveGarage());
document.querySelector('#garage-align').addEventListener('click', () => {
  moveGarage(layout.garageHome);
  const message = garageStatus.textContent;
  showGaragePlacement();
  garageStatus.textContent = message;
});
garageView.hidden = mode !== 'fly';
garageView.addEventListener('click', () => {
  if (game.active) toggleWalk();
  const site = layout.garage;
  view.target.set(site.x, height(site.x, site.z) + 1.3, site.z);
  Object.assign(view, { yaw: site.angle + 0.38, pitch: 0.26, dist: 11 });
  garageView.blur();
});
// Земля или настил мостков. Пешком за боковой и передний заборы не выйти, в реку тоже.
const deck = (x, z) => Math.max(layout.pier.deck(x, z), layout.banya.deck(x, z), shedDeck(layout.shed, x, z));
const ground = (x, z) => Math.max(height(x, z), deck(x, z));
const groundNormal = (x, z, out) => deck(x, z) >= height(x, z) ? out.set(0, 1, 0) : normal(x, z, out);
function walkable(x, z) {
  const { pad, pier, river, banya, outhouse } = layout;
  if (Math.abs(x) > YARD.w / 2 - 0.4 || z > YARD.d / 2 - 0.4) return false;
  if (Math.abs(x - pad.x) < pad.w / 2 + 0.35 && Math.abs(z - pad.z) < pad.d / 2 + 0.35) return false;
  if (banya.blocks(x, z) || outhouseBlocks(outhouse, x, z, 0.35) || shedBlocks(layout.shed, x, z, 0.35)
    || greenhouseBlocks(x, z, 0.35) || garageBlocks(layout.garage, x, z, 0.35)) return false;
  return pier.deck(x, z) > -Infinity || banya.deck(x, z) > -Infinity || (z >= river.shore(x) && height(x, z) >= river.level(x));
}
const canopy = mapleYard.canopy;
if (canopy !== null && !['stock', 'paper', 'grouped'].includes(canopy))
  throw new Error(`Неизвестный вариант кроны: ${canopy}`);
const crowns = canopy === 'paper' || canopy === 'grouped'
  ? await (await import('./crown-study.js')).mixedYardCrowns(canopy === 'paper' ? 'trial' : 'grouped')
  : null;
const game = await attachGame({ crowns, scene, camera, ground, groundNormal, walkable, createWoodyard, woodyardOptions: { Smoke }, treePlots,
  cameraObstacles: () => cameraBuildings });
// Точка появления — у фактических ворот забора; её задаёт rebuild() после каждого нового участка.
let spawnPoint = null;
const spawn = () => spawnPoint ?? { x: GATES.at, z: YARD.d / 2 - 0.7 };

// В облёте мышь и палец водят камеру. Пешком мышью управляет игра, палец поворачивает взгляд или пилу.
const pointers = new Map();
canvas.addEventListener('pointerdown', (e) => {
  if (game.active && e.pointerType === 'mouse') return;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  canvas.setPointerCapture(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
canvas.addEventListener('pointermove', (e) => {
  const was = pointers.get(e.pointerId);
  if (!was) return;
  const before = [...pointers.values()];
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  const dx = e.clientX - was[0], dy = e.clientY - was[1];
  if (pointers.size === 1) {
    if (game.active) game.look(dx * 0.006, dy * 0.004);
    else {
      view.yaw -= dx * 0.006;
      view.pitch = THREE.MathUtils.clamp(view.pitch + dy * 0.004, -0.05, 1.3);
    }
  } else if (pointers.size === 2) {
    if (game.active) {
      const metres = 6 / canvas.clientHeight;
      game.touchWalk(-dx / 2 * metres, dy / 2 * metres);
      return;
    }
    const span = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    view.dist = THREE.MathUtils.clamp(view.dist * span(before) / Math.max(1, span([...pointers.values()])), 2, 60);
    // Середина пальцев сдвинулась на половину сдвига этого пальца; метров на точку экрана — сколько их видно на расстоянии dist.
    const metres = view.dist / canvas.clientHeight;
    shift(-dx / 2 * metres, dy / 2 * metres);
  }
});
canvas.addEventListener('wheel', (e) => {
  if (!game.active) view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(e.deltaY * 0.001), 2, 60);
  e.preventDefault();
}, { passive: false });
// Стрелки (или WASD) двигают точку, вокруг которой ходит камера: вперёд — куда смотришь, вбок — вбок;
// с Shift — втрое быстрее. Q и E — точку ниже и выше.
const held = new Set();
const MOVE = { speed: 5, fast: 3, keys: { ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] } };
const another = () => {
  const seed = 1 + Math.floor(Math.random() * 1e6);
  if (neighborStand) {
    const url = new URL(location.href);
    url.searchParams.set('seed', seed);
    history.replaceState(history.state, '', url);
  }
  return rebuild(seed);
};
const flight = document.querySelector('#flight'), walkButton = document.querySelector('#walk');
document.querySelector('#regrow').addEventListener('click', () => { game.regrow(); document.querySelector('#help').open = false; });
if (mode === 'fly') {
  flight.hidden = false;
  document.querySelector('#another').addEventListener('click', another);
  walkButton.addEventListener('click', () => { toggleWalk(); walkButton.blur(); });
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea')) return;
    if (walkButton.disabled) return;
    if (e.code === 'KeyF' && !e.repeat) toggleWalk();
    else if (!game.active) {
      if (e.code === 'KeyR' && !e.repeat) another();
      held.add(e.code);
    }
    if (e.code.startsWith('Arrow')) e.preventDefault();
  });
  addEventListener('keyup', e => held.delete(e.code));
  addEventListener('blur', () => held.clear());
}
if (neighborStand) {
  for (const button of neighborControls.querySelectorAll('[data-neighbor-side]')) {
    button.addEventListener('click', () => showNeighborView(Number(button.dataset.neighborSide)));
  }
  neighborVisibility.addEventListener('change', () => { layout.neighborYards.visible = neighborVisibility.checked; });
}
// Из-за забора или с крыши начинаем у клёна. Возвращаясь в облёт, оставляем точку обзора у ног игрока.
function toggleWalk() {
  held.clear();
  pointers.clear();
  if (game.active) {
    const { pos, yaw } = game.leave();
    view.target.copy(pos).setY(pos.y + EYE);
    Object.assign(view, { yaw, pitch: 0.3, dist: 6 });
    camera.fov = neighborStand ? NEIGHBOR_FOV : FOV;
    camera.updateProjectionMatrix();
  } else {
    const point = [view.target, camera.position].find(({ x, z }) => game.canStand(x, z));
    game.enter(point ?? spawn(), point ? view.yaw : (spawnPoint?.yaw ?? 0), PHONE);
  }
  walkButton.textContent = game.active ? 'Облёт' : 'Пешком';
  flight.classList.toggle('walking', game.active);
  document.querySelector('#help').open = false;
  document.querySelector('#help').hidden = !game.active;
}
// Сдвинуть точку на side метров вбок и ahead вперёд.
function shift(side, ahead) {
  // Камера смотрит из (sin yaw, cos yaw) на точку: вперёд — обратно этому направлению.
  const dx = -Math.sin(view.yaw) * ahead + Math.cos(view.yaw) * side, dz = -Math.cos(view.yaw) * ahead - Math.sin(view.yaw) * side;
  view.target.x += dx, view.target.z += dz;
  // Ходим внутри карты: дальше видно, что горы — картинка на кольце.
  const out = Math.hypot(view.target.x, view.target.z) / BOUND;
  if (out > 1) view.target.x /= out, view.target.z /= out;
  view.target.y = Math.max(ground(view.target.x, view.target.z) + 0.2, view.target.y);
}
function pan(dt) {
  let side = 0, ahead = 0;
  for (const code of held) [side, ahead] = [side + (MOVE.keys[code]?.[0] ?? 0), ahead + (MOVE.keys[code]?.[1] ?? 0)];
  const fast = held.has('ShiftLeft') || held.has('ShiftRight');
  const travel = MOVE.speed * (fast ? MOVE.fast : 1) * dt, step = travel / (Math.hypot(side, ahead) || 1);
  view.target.y += (Number(held.has('KeyE')) - Number(held.has('KeyQ'))) * travel;
  shift(side * step, ahead * step);
}
// Камера тоже не дальше BOUND от середины двора: на луче от точки к камере — сколько до этой границы.
const BOUND = 100;
function reach(target, dir) {
  const a = dir.x ** 2 + dir.z ** 2, b = 2 * (target.x * dir.x + target.z * dir.z), c = target.x ** 2 + target.z ** 2 - BOUND ** 2;
  return a < 1e-9 ? Infinity : (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

const clock = new THREE.Clock();
function frame(now) {
  const started = performance.now();
  renderer.info.reset();
  // Живые части дома и двора (дым из трубы, огонёк счётчика) двигаются во времени, траву клонит ветер, облака плывут.
  const dt = Math.min(clock.getDelta(), 0.05);
  stepWind(dt);
  driftClouds(dt);
  for (const part of animated) part.tick(dt);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = renderer.getPixelRatio();
  if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    world.rays.setSize(size.x, size.y);
  }
  const beforeGame = performance.now();
  game.tick(now, dt);
  const afterGame = performance.now();
  if (!game.active) {
    pan(dt);
    const dir = new THREE.Vector3(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch));
    camera.position.copy(view.target).addScaledVector(dir, Math.min(view.dist, reach(view.target, dir)));
    camera.lookAt(view.target);
  }
  const light = world.light(camera);
  renderer.setViewport(0, 0, w, h);
  const beforeRender = performance.now();
  renderer.render(scene, camera);
  const beforeRays = performance.now();
  world.rays.render(camera, light, dt);
  const end = performance.now();
  perf.frame(now, { world: beforeGame - started + beforeRender - afterGame, game: afterGame - beforeGame,
    render: beforeRays - beforeRender, rays: end - beforeRays },
  { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }, !document.hidden);
}
await rebuild(Number(new URLSearchParams(location.search).get('seed')) || 1);
export async function startYard() {
  if (mode === 'game') game.enter(spawn(), spawnPoint?.yaw ?? 0, PHONE, false);
  document.querySelector('#help').hidden = !game.active;
  if (mode === 'game') await loadingProgress('Готовим первый кадр…', 84);
  await perf.measureAsync('compile', () => renderer.compileAsync(scene, camera));
  if (mode === 'game') await loadingProgress('Рисуем двор…', 86);
  perf.measure('first', () => frame(performance.now()));
  walkButton.disabled = false;
  garageControls.hidden = mode !== 'fly' || Boolean(neighborStand);
  if (neighborStand) {
    neighborControls.hidden = false;
    document.querySelector('#keys').textContent = 'Потяни мышью, чтобы осмотреться · WASD — сдвиг';
    document.title = 'Соседи · Timber Rogue';
    canvas.setAttribute('aria-label', 'Соседские участки из нашего двора');
  }
  renderer.setAnimationLoop(frame);
  window.stand = { view, rebuild, renderer, scene, game, get layout() { return layout; } };
}
