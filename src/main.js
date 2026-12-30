import { recall, keep } from './preferences.js';
import { makeCutGuide } from './cut-guide.js';
import { blocksStandingTrunk, trunkSurfacePoint } from './engineering-geometry.js';
import { findResumableCut } from './cut-resume.js';
import { showAction } from './hud-layout.js';
import * as THREE from 'three';
import { TrunkVoxels, PlainTrunk, VOXEL, trackMeasure, dressWood } from './trunk.js';
import { hitLog, LogCut, logStem, logTipLimbs } from './log-cut.js';
import { section, sectionSummary, leaning, fallDirection, kerfGap, torn, slope, FRICTION, SLIDING } from './physics.js';
import { EYE, MOUSE, FOV_MIN, FOV_MAX, PITCH_LIMIT, fieldOfView, makePlayer, forwardOf, turnHead, walkInput, walkSpeed, stepEyes, eyeCamera, bindStick } from './player.js';
import { mode as screenMode, PHONE } from './device.js';
import { makeSaw, dressSaw, lamp, runChain, PACKS, BAR_W } from './saw.js';
import { adaptiveLogBar, adaptiveOutlineBar, adaptiveTrunkBar, trunkBarOffset, trunkBarBounds } from './adaptive-bar.js';
import { Arms } from './arms.js';
import { Chips } from './chips.js';
import { loadMaple, mapleKey, mapleRadii, variantsPerRadius, plantLimb, mapleZone as ZONE_H } from './maple-library.js';
import { disposeOwnedGeometry } from './shared-geometry.js';
import { DENSITY, loadLeafAtlas, pointAt, section as branchSection } from './maple.js';
import { animateFall, coarseCapsules, loadBearingCapsules, FALL_BRANCH_MIN_RADIUS } from './art-fall.js';
import { makeFallLeaves } from './fall-leaves.js';
import { AUTO_BREAK_MIN_LENGTH, Kerf, combine, detachedAxisLength } from './limbs.js';
import { Body, World, Grip, rayHit } from './bodies.js';
import { eligibleFallenTrees as findEligibleFallenTrees, harvestFallenTreeBodies } from './fallen-wood-cleanup.js';
import { canStock, autoHarvestDiscardBudget, occupiedAutoLogLayerRanges, partitionAutoHarvestWithBudget, planAutoLogLayerRanges } from './auto-harvest.js';
import { enterFirstPerson } from './stand-view.js';
import { forkWindow } from './engineering-fork.js';
import { dressBark, dressLimbs } from './bark.js';
import { watch, note, beat, pauseWatch, tell } from './watch.js';
import { generator } from './random.js';
import { wind, gust } from './wind.js';
import { classifyLimbBody, dragBranch, haulSpeed, HOLD_DROP_LOW, PICK_RANGE } from './wood-handling.js';
import { advanceLadderClimb, buildLadder, findLadderPlacement, LADDER_ATTACH_HEIGHT, ladderClimbPosition } from './ladder.js';
import { createWinch, findWinchTarget } from './winch.js';
import { glueMaple, mergeStillLeaves } from './still-maple.js';
import { captureFellingAttempt, failedAttemptMatches, restoreFellingAttempt } from './felling-rollback.js';
import { mapleYardOptions } from './maple-yard-options.js';
import { createFallObserver, playerSquashed } from './fall-observer.js';
import { makeFallView } from './fall-view.js';
import { isFallenSideBranch } from './engineering-bench.js';

let woodyard = null;
let stillLeaves = null, stillLeavesDirty = false;
let fellingAttempt = null;
// Где игрок появляется при выборе «Игра» — задаёт house-view.js: у ворот, с внутренней стороны двора.
let spawnPoint = null;

// r — радиус ствола выше корневых наплывов. Параметры стендов и явных опытов сохраняют прежние значения.
export const mapleYard = mapleYardOptions(location.search, screenMode);
const mixedPlanting = mapleYard.planting === 'library';
export const MAPLES = maplePlots(mapleYard.maples);
function maplePlots(count) {
  const three = [{ r: 0.1, x: -15, z: -3 }, { r: 0.3, x: 0, z: -3 }, { r: 0.2, x: 15, z: -3 }];
  if (count === null) return three;
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error(`?maples= ждёт целое от 1 до 60, пришло «${count}»`);
  const rnd = generator(4021), plots = [...three];
  // Ряды через 3 м между дорожкой у дома (z ≈ 0) и рекой (z ≈ −9), в рядах через 3,4 м, со сдвигом.
  for (const z of [-3, -6, -9, 0]) {
    for (let x = -16.5; x <= 16.5 && plots.length < n; x += 3.4) {
      const at = { r: 0.1 + 0.2 * rnd(), x: x + (rnd() - 0.5) * 1.2, z: z + (rnd() - 0.5) * 1.2 };
      if (plots.every((p) => Math.hypot(p.x - at.x, p.z - at.z) > 2.4)) plots.push(at);
    }
  }
  if (plots.length < n) throw new Error(`?maples=${n}: поместилось только ${plots.length}`);
  return plots.slice(0,n).map((plot,slot) => mixedPlanting ? {...plot,r:mapleRadii[slot % mapleRadii.length]/100} : plot);
}
// Сколько стоят клёны (мс) — для стенда и замеров: форма ствола, его нетронутая сетка, рост кроны;
// carve — кубики стволов, которые начали пилить, carved — у скольких деревьев они сейчас есть.
export const mapleCost = { shape: 0, plain: 0, grow: 0, trees: 0, carve: 0, carved: 0 };
let plots = MAPLES, fallStand, fallLeaves, yardCrowns, placeTreePlots;
const TREE_H = 12;
const BODY_RADIUS = 0.35;
const REACH = 1.0;        // докуда достаёт пила от лица до коры
const MAX_ENTRY = 2.0;    // выше этого пилу к стволу не приставить
const LOOK = 3;           // м — дальше этого ветку под прицелом не ищем
const SAW_SPEED = 0.2;    // метров глубины в секунду
const WARN = 6;           // мм: щель над шиной сузилась до этого — предупреждаем, что сейчас зажмёт
const CHEW = 3;           // мм: цепь встаёт, пилу ещё можно вынуть
const BIND = 1;           // мм: шину зажало в пропиле
const STRAIN = 0.5;       // недопил ветки держит такую долю своей прочности — щель уже сужается или раскрывается
const RESULT_SHOWN = 4000; // мс: столько итог раунда висит на экране
const CLEANUP_SYNC_INTERVAL = 100; // мс: обновление кнопки после ручного разделения дерева
const OPEN = 14;          // мм: шире — щель раскрывается
const LEAN = THREE.MathUtils.degToRad(0.4); // настолько наклонился ствол — это уже заметно
const MAX_TILT = THREE.MathUtils.degToRad(60);
const MAX_TURN = THREE.MathUtils.degToRad(30);
const SNAP_DIST = 0.03;   // прицел прилипает к начатому пропилу, если почти совпал с ним
const SNAP_COS = Math.cos(THREE.MathUtils.degToRad(10));
const CRUSH_DEPTH = 0.1;  // м — в инженерной сцене неглубокие опоры остаются целыми
// Точная настройка пилы: шаг стрелками и замедление мыши с зажатым Shift.
const STEP = THREE.MathUtils.degToRad(0.5);
const PLAY = VOXEL / 4;    // настолько шина болтается в щели: цепь шире шины
// Оси пилы, вокруг которых она поворачивается: в плоскости полотна, наклон носом и крен.
const TURN = new THREE.Vector3(0, 0, 1), TILT = new THREE.Vector3(1, 0, 0), ROLL = new THREE.Vector3(0, 1, 0);
// Пила, что режет ветку снизу верхней кромкой шины, — та же пила, повёрнутая на пол-оборота вокруг шины:
// ход пропила вверх, а в руках она стоит как обычно.
const FLIP = new THREE.Quaternion().setFromAxisAngle(TILT, Math.PI);
const UP = new THREE.Vector3(0, 1, 0);
const FINE = 0.2;
// Летающая камера для осмотра: медленная, чтобы можно было влезть в щель, и не дальше FLY_R от ствола.
const FLY_SPEED = 0.5, FLY_R = 4, FLY_NEAR = 0.005, NEAR = 0.05;
// Ракурсы — где камера и где пила в руках; переключаются клавишей K. hold — где пила в руках:
// столько вперёд от глаз, ниже и левее, так мотор справа от взгляда. У ствола «глаза» смотрят, куда смотрел;
// «к пиле» опускает взгляд на low над пилой и смотрит между лампой и пропилом; «из-за плеча» — камера
// на back позади этого места, выше и со стороны шины (руки не заслоняют лампу), а на ходу — на back позади головы.
const SHOTS = [
  { name: 'глаза', hold: [0.8, 0.6, 0.2] },
  { name: 'к пиле', hold: [0.6, 0.28, 0.1], low: 0.45 },
  { name: 'из-за плеча', hold: [0.6, 0.35, 0.1], back: 0.8 },
];
const SWAP = 0.4; // с: столько камера переезжает из одного ракурса в другой
const G = 9.8;

const canvas = document.getElementById('scene');
const hudEl = document.getElementById('hud');
const hintEl = document.getElementById('hint');
const depthEl = document.getElementById('depth');
const depthFillEl = document.getElementById('depthFill');
const resultEl = document.getElementById('result');
const cleanupButton = document.getElementById('cleanup-fallen');
const logEl = document.getElementById('log');
const gapEl = document.getElementById('gap');
const kitEl = document.getElementById('kit');
const heldSawEl = document.getElementById('held-saw');
let heldSawMotion;
if (screenMode === 'engineering') {
  // На ходу газ недоступен. У реза руки сменяет трёхмерная пила.
  const sawImage = new Image();
  sawImage.alt = '';
  sawImage.style.objectFit = 'fill';
  sawImage.src = 'assets/hud/yard-saw.webp';
  await sawImage.decode();
  heldSawEl.replaceChildren(sawImage);
} else {
  const { makeHeldSaw } = await import('./held-saw.js');
  heldSawMotion = await makeHeldSaw(heldSawEl);
}
const stickEl = document.getElementById('stick');
const stick = bindStick(stickEl);
const touchSaw = document.getElementById('touch-saw');
const winchControl = document.getElementById('winch-control');

let scene, camera, ground, groundNormal, walkable, winch;
let fallObserver = null, fallView = null, restoreFallCamera = false, fallCameraLayers = 0;
let playing = false, touch = false;
let resultTimer, cleanupSyncAt = 0;
let sawPointer = null;
// Угол обзора по вертикали. Широкий угол у ствола растягивает картинку и укачивает,
// поэтому по умолчанию он умеренный, а клавиши − и = его меняют.
let fov = fieldOfView();
const aimPlane = makeCutGuide();
// Инвентарь: две пилы, руки и приставная лестница. Пила — вещь: она в руках, на поясе или осталась
// в дереве (left — её копия там, tree — у какого дерева). Зажатую в пропиле (stuck) не вынуть;
// свободную — в пне упавшего дерева или на земле — забираешь, подойдя (TAKE) и нажав её цифру.
const kit = [
  { name: 'Длинная пила', bar: 0.7, pack: recall('pack-long', PACKS) },
  { name: 'Короткая пила', bar: 0.3, pack: recall('pack-short', [...PACKS].reverse()) },
  { name: 'Руки' },
  { name: 'Приставная лестница', ladder: true },
  { name: 'Лебёдка', winch: true },
];
const TAKE = 2; // м — с такого расстояния от глаз дотягиваешься до брошенной пилы
let held = 0;   // что в руках: номер в kit
const ladderModel = buildLadder();
let ladderState = null, ladderPreview = null, climbing = null;
// Руки тянут с силой человека: HAND — сколько тянет, не надрываясь (Н): чурку 27 кг (32 × 45 см) несёшь,
// вдвое длиннее — волочишь за конец, втрое — уже не сдвинуть (Никита, 2026-11-01). TWIST — сколько запястья держат
// поворотом (Н·м). GRAB — докуда дотягиваешься от ног вбок (до земли — нагнувшись), HOLD — на каком расстоянии
// от глаз держишь по взгляду, SLIP — растянуло дальше — выскользнуло, LIFT — столько секунд рука тянет, а кусок
// к ней не идёт: не поднять. grasp — что держишь: дерево, хват, поворот куска к взгляду, вес и нагрузка.
const HAND = 500, TWIST = 40, GRAB = 1.2, HOLD = 0.6, SLIP = 0.8, LIFT = 0.8;
let grasp = null;
const sawModel = makeSaw(kit[0].pack, kit[0].bar);
const chips = new Chips();
const arms = new Arms();
// Пила и прицел видны только из игровой камеры.
const TOOLS = 1;
aimPlane.layers.set(TOOLS);
for (const tool of [sawModel, arms.group]) tool.traverse((part) => part.layers.set(TOOLS));
aimPlane.visible = sawModel.visible = arms.group.visible = false;
sawModel.name = 'saw';

const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
// Куда смотришь — с наклоном взгляда.
const lookOf = () => new THREE.Vector3(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
const yawOf = (v) => Math.atan2(-v.x, -v.z);

const player = makePlayer();
// Осмотр с летающей камерой: игрок и пила замирают, камера летает сама по себе.
let fly = null;
const keys = new Set();
// free — ходьба; aim — пила приставлена; cut — пиление.
let mode = 'free';
let saw = null;
const limbCuts = new WeakMap();
let under = false;   // ветку пилить снизу вверх, верхней кромкой шины (U)
const SEAT_HOLD_MS = 160; // короткое касание оставляет время выставить угол
let cutAfter = 0;
let engineeringControl = null;
let trigger = false; // курок пилы — левая кнопка мыши — нажат
let engineeringEnabled = false;
let engineeringCutComplete = false;
// Деревья делянки и то, с которым сейчас имеем дело: у которого пила, а без пилы — ближайшее.
// Координаты пропилов, пилы в стволе и всего, что считает физика, — от основания своего дерева (round.base).
const trees = [];
let round = null;
const local = (p) => p.clone().sub(round.base);
// Глаза игрока в мире: player.pos — где он стоит на земле, player.eye — высота глаз над ней.
const eyeOf = () => new THREE.Vector3(player.pos.x, player.pos.y + player.eye, player.pos.z);
// Длина шины фиксируется на точке пропила. Комплект пилы остаётся тем же, меняются только полотно и цепь.
const barL = (cut = saw) => cut?.barLength ?? sawModel.userData.bar;
function showBarLength(length) {
  if (!Number.isFinite(length) || length <= 0)
    throw new Error(`showBarLength: неверная длина шины ${length}`);
  const pack = kit[held].pack;
  if (sawModel.userData.bar !== length || sawModel.userData.pack !== pack)
    dressSaw(sawModel, pack, length);
}
function lockBarLength(cut) {
  if (cut.barLength === undefined) {
    if (cut.log) cut.barLength = adaptiveLogBar(cut.kerf, VOXEL);
    else if (cut.limb) cut.barLength = adaptiveOutlineBar(cut.kerf.outline);
    else {
      const height = cut.tree.plain.height;
      const maxTilt = engineeringEnabled ? THREE.MathUtils.degToRad(45) : MAX_TILT;
      cut.barLength = adaptiveTrunkBar(cut.tree.shape, cut.stemIndex ?? null, cut.edge.y,
        height, maxTilt, VOXEL);
    }
  }
  showBarLength(cut.barLength);
  return cut.barLength;
}

// Выше зоны пиления — клён (maple.js): скелет из осей, стволы ниже зоны идут по форме кубиков (trunkShape)
// и выше продолжают её же сечением; кора чуть заходит в кубики, чтобы на стыке не было щели.
// Крона каждого ствола и каждая его нижняя ветвь — ветки (limbs.js), от них можно отпиливать.
// Крона качается на своём сгибе bend — над осью ствола у верха зоны. Торец ветки — те же кольца, что на срезе,
// стенки раскола — те же рваные волокна, что у отщепа.
function plantTree(resource, bark, legacyLeaves) {
  const { shape, skeleton } = resource;
  const wood = bark[1];
  const skin = [dressLimbs(bark[0]), new THREE.MeshLambertMaterial({ map: wood.map }), new THREE.MeshLambertMaterial({ map: wood.userData.fibres })];
  const stems = resource.stems.map((c, i) => {
    const bend = new THREE.Group();
    bend.position.copy(shape.stems[i].center(ZONE_H)).setY(ZONE_H - 0.03);
    const crown = plantLimb(c.crown, skin, i, legacyLeaves);
    const branches = engineeringEnabled ? c.lows.filter(low => low.y >= 1.65) : c.lows;
    const lows = branches.map(low => ({ ...low, limb: plantLimb(low.limb, skin, i, legacyLeaves) }));
    for (const low of lows) if (low.crownBranch) crown.group.add(low.limb.group);
    crown.group.position.copy(bend.position).negate();
    for (const { at, r } of c.knots) {
      const knot = new THREE.Object3D();
      knot.name = 'trunk';
      knot.userData.r = r;
      knot.position.copy(at);
      crown.group.add(knot);
    }
    bend.add(crown.group);
    bend.updateMatrixWorld(true);
    return { bend, crown, lows, ...(branches === c.lows ? c.weight : heft({ crown, lows })) };
  });
  return { skeleton, stems, skin, legacyLeaves, stillGeometry: resource.still };
}

// Вес ствола над зоной — кроны и нижних ветвей; у ветви без массы нет центра тяжести.
function heft(stem) {
  const weights = [stem.crown, ...stem.lows.map((l) => l.limb)].map((limb) => limb.weight);
  for (const { mass } of weights) {
    if (!Number.isFinite(mass) || mass < 0) throw new Error(`heft: некорректная масса ветви ${mass}`);
  }
  const weighted = weights.filter(({ mass }) => mass > 0);
  return weighted.length ? combine(weighted) : { mass: 0, com: null, inertia: null };
}

// Все ветки дерева: кроны, нижние ветви и отпиленные куски.
const bodyLimbs = body => body.limbs ?? (body.limb ? [body.limb] : []);
const limbsOf = (tree) => [...new Set([
  ...tree.stems.flatMap((s) => [s.crown, ...s.lows.map((l) => l.limb)]),
  ...tree.world.bodies.flatMap(bodyLimbs),
  // На время захвата тело покидает физический мир, но остаётся частью кроны.
  ...(grasp?.tree === tree ? bodyLimbs(grasp.body) : []),
].filter(limb => !limb.harvested))];

// Ствол i уже лежит: его свалили, а на пне стоит другой, или дерево легло целиком.
const fallen = (tree, i) => !(tree.standing & (1 << i)) || (tree.done && Boolean(tree.body & (1 << i)));

// Новый набор клёнов. Зерно двора задаёт первый набор, R при игре — следующий.
let planting = 0;
async function regrow(rnd = Math.random, progress, intro) {
  const request = ++planting;
  clearTimeout(resultTimer);
  resultEl.hidden = cleanupButton.hidden = true;
  const seeds = plots.map((plot,slot) => plot.seed ?? (mixedPlanting ? Math.floor(slot/mapleRadii.length)%variantsPerRadius : (rnd() * 2 ** 32) >>> 0));
  const legacyLeaves = plots.map((_, slot) => !fallStand?.artisticCrown?.(slot));
  if (legacyLeaves.some(Boolean)) await loadLeafAtlas();
  const model = intro?.models(plots.length);
  const resources = await Promise.all(plots.map(async (plot, slot) => {
    const resource = await loadMaple(plot.r, seeds[slot], !legacyLeaves[slot], legacyLeaves[slot],
      model && (part => model(slot, .9 * part)));
    model?.(slot, 1);
    return resource;
  }));
  let crownSamples;
  if (yardCrowns) {
    let ready = 0;
    intro?.foliage(0, plots.length);
    crownSamples = await Promise.all(resources.map(async (resource, slot) => {
      const sample = await yardCrowns.prepare(resource, mapleKey(plots[slot].r, seeds[slot]));
      intro?.foliage(++ready, plots.length);
      return sample;
    }));
  }
  if (request !== planting) return;
  if (placeTreePlots) {
    plots = placeTreePlots(woodyard, plots, resources, crownSamples);
    placeTreePlots = null;
  }
  fallObserver?.clear();
  fellingAttempt = null;
  if (yardCrowns) yardCrowns.update([],0,null,{far:new Map()});

  releaseSaw();
  if (grasp) letGo();
  winch?.clear();
  ladderState = ladderPreview = climbing = null;
  ladderModel.visible = false;
  for (const item of kit) {
    item.left?.removeFromParent();
    Object.assign(item, { left: null, tree: null, kerf: null, body: null, cut: null, stuck: false });
  }
  for (const tree of trees) {
    if (tree.still) unglue(tree);
    tree.root.removeFromParent();
    tree.root.traverse((object) => disposeOwnedGeometry(object.geometry));
    for (const material of [...tree.bark, ...tree.skin]) material.dispose();
    tree.bark[0].map.dispose();
  }
  clearStillLeaves();
  saw = null;
  mode = 'free';
  under = false;
  noted.until = 0;
  aimPlane.visible = false;
  releaseSaw();
  chips.clear();
  fallLeaves.clear();
  if (woodyard) {
    woodyard.reset();
  }
  for (let slot = 0; slot < plots.length; slot++) {
    newRound(slot, seeds[slot], resources[slot], legacyLeaves[slot]);
    if (progress) await progress(slot + 1, plots.length);
  }
  if (yardCrowns) updateYardCrowns();
  round = nearest();
  arm(0);
  clearTimeout(resultTimer);
  resultEl.hidden = true;
  syncCleanupButton();
  logEl.replaceChildren();
}

// Вырастить заново дерево на месте slot делянки. treeSeed — зерно, из которого оно растёт
// (по нему его можно вырастить заново из отчёта).
function newRound(slot, treeSeed, resource, legacyLeaves) {
  const { x, z, finishSeed } = plots[slot];

  const t0 = performance.now();
  const finish = finishSeed === undefined ? undefined : generator(finishSeed);
  const { shape } = resource, bark = [dressBark(finish), dressWood(finish)];
  const t1 = performance.now();
  const plain = new PlainTrunk(shape, ZONE_H, bark[0], resource.plain);
  const t2 = performance.now();
  const tree = plantTree(resource, bark, legacyLeaves);
  mapleCost.shape += t1 - t0;
  mapleCost.plain += t2 - t1;
  mapleCost.grow += performance.now() - t2;
  mapleCost.trees++;

  const root = new THREE.Group();
  root.name = 'maple';
  root.position.set(x, ground(x, z), z);
  // Кроны сначала стоят на месте, а над пропилом их потом переносят с сохранением положения (attach).
  root.add(plain.group, ...tree.stems.flatMap((s) => [s.bend, ...s.lows.filter(l => !l.crownBranch).map(l => l.limb.group)]));
  scene.add(root);
  // Отпилы — твёрдые тела у этого дерева: лежат на земле, на пне, на ветках и друг на друге.
  const world = new World(root, ground, groundNormal);
  for (const s of tree.stems) for (const limb of [s.crown, ...s.lows.map((l) => l.limb)]) limb.set = world.fix(limb.group, { capsules: limb.shape });

  round = trees[slot] = {
    slot, base: root.position, root, shape, bark, plain, voxels: plain, world, ...tree,
    seed: treeSeed, shedStems: 0,
    time: 0,
    stumps: [], // на какой высоте спилен ствол (по номеру ствола)
    cuts: [],
  };
  // Ствол для тел — тот, что сейчас у дерева: нетронутый или кубики, когда его начали пилить.
  const tree0 = round;
  world.fix(root, {
    solids: [{ box: plain.box, get version() { return tree0.voxels.version; }, press: (p, r, reach) => tree0.voxels.press(p, r, reach) }],
  });
  if (engineeringEnabled && shape.stems.length === 2) round.forkWindow = forkWindow([bark[0]], shape.stems, root.position);
  standUp((1 << tree.stems.length) - 1);
  root.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  // Склейка нетронутого клёна (still-maple.js): кора остаётся на дереве, дальняя листва входит в общую сетку.
  const limbs = limbsOf(round);
  round.dressing = new Map(limbs.map((l) => [l, l.meshes[0]]));
  if (!engineeringEnabled && tree.legacyLeaves) {
    round.stillLeafSource = limbs[0].meshes[1].material;
    round.spread = Math.max(...limbs.map((l) => {
      const { center, radius } = l.meshes[1].geometry.boundingSphere ?? (l.meshes[1].geometry.computeBoundingSphere(), l.meshes[1].geometry.boundingSphere);
      return Math.hypot(center.x, center.z) + radius;
    }));
  }
  round.still = null;
  if (!engineeringEnabled && tree.legacyLeaves && !fallStand?.compareCrowns && !yardCrowns) glue(round);

}

// Кубики ствола дерева tree: заводятся, когда его впервые пилят, вместо нетронутой сетки коры.
// До тех пор tree.voxels — PlainTrunk: прицел, лебёдка, лестница и тела спрашивают его так же, как кубики.
function carveable(tree) {
  if (tree.voxels instanceof TrunkVoxels) return tree.voxels;
  if (tree.voxels !== tree.plain) throw new Error(`carveable: у дерева ${tree.slot} ствол ни кубики, ни нетронутый`);
  const t0 = performance.now();
  const voxels = new TrunkVoxels(tree.shape, ZONE_H, tree.bark);
  Object.assign(voxels, { standing: true, body: tree.body });
  // Первый видимый меш строится после первого carve в update; пустая сетка здесь сразу заменится.
  tree.plain.group.removeFromParent();
  tree.root.add(voxels.group);
  tree.upper.add(voxels.lift);
  tree.voxels = voxels;
  weigh();
  section(voxels);
  mapleCost.carved++;
  mapleCost.carve += performance.now() - t0;
  return voxels;
}

// Кубики, которых пила так и не тронула (version 0), снова меняем на нетронутую сетку: дерево отошло из-под пилы.
function uncarve(tree) {
  const voxels = tree.voxels;
  voxels.group.removeFromParent();
  voxels.lift.removeFromParent();
  for (const o of [voxels.group, voxels.lift]) o.traverse((m) => m.geometry?.dispose());
  tree.root.add(tree.plain.group);
  tree.voxels = tree.plain;
  mapleCost.carved--;
}

// Нетронутый клён издали рисуется склейкой (still-maple.js): кора всех веток — одной сеткой на дерево,
// листва — общей сеткой. Подошёл игрок ближе, чем ветки достают, плюс STILL_NEAR — возвращаем ветви для пиления.
const STILL_NEAR = 4; // м
function glue(tree) {
  const limbs = limbsOf(tree);
  tree.still = glueMaple(tree.stillGeometry[0], tree.base, tree.com.y - ZONE_H, tree.skin[0]);
  tree.root.add(tree.still);
  for (const limb of limbs) for (const mesh of limb.meshes) mesh.visible = false;
  if (!yardCrowns) stillLeavesDirty = true;
}

function unglue(tree) {
  tree.still.removeFromParent();
  tree.still.material.dispose();
  tree.still = null;
  for (const limb of limbsOf(tree)) for (const mesh of limb.meshes) mesh.visible = true;
  if (!yardCrowns) stillLeavesDirty = true;
}

// Клён таков, каким вырос: ствол не пилен, все ветки на месте, целые и без пропилов.
function untouched(tree) {
  if (tree.voxels !== tree.plain || tree.standing !== (1 << tree.stems.length) - 1 || tree.fall || tree.top) return false;
  const limbs = limbsOf(tree);
  return limbs.length === tree.dressing.size && limbs.every((l) => tree.dressing.get(l) === l.meshes[0] && !l.kerfs.length);
}

function regroup(tree) {
  const near = nearTree(tree);
  if (tree.still && (near || !untouched(tree))) unglue(tree);
  else if (!tree.still && !near && untouched(tree)) glue(tree);
}

function nearTree(tree) {
  return Boolean(tree.shake) || Math.hypot(player.pos.x - tree.base.x, player.pos.z - tree.base.z) < tree.spread + STILL_NEAR;
}

function clearStillLeaves() {
  stillLeaves?.removeFromParent();
  if (stillLeaves) {
    stillLeaves.geometry.dispose();
    stillLeaves.material.dispose();
  }
  stillLeaves = null;
  stillLeavesDirty = false;
}

function updateStillLeaves() {
  if (!stillLeavesDirty) return;
  clearStillLeaves();
  const entries = trees.filter((tree) => tree.still).map((tree) => ({
    geometry: tree.stillGeometry[1], base: tree.base, arm: tree.com.y - ZONE_H,
  }));
  if (entries.length) {
    stillLeaves = mergeStillLeaves(entries, trees.find((tree) => tree.still)?.stillLeafSource);
    scene.add(stillLeaves);
  }
}

// Стоят стволы standing (маска по номерам): их ещё не валили, и пилить можно заново. Верх над пропилом
// со всем, что на нём, — upper.
function standUp(standing) {
  const upper = new THREE.Group();
  round.root.add(upper);
  if (round.voxels instanceof TrunkVoxels) upper.add(round.voxels.lift);
  Object.assign(round, {
    upper, standing, body: 0,
    sway: new THREE.Vector3(), gap: null,
    sec: null, secVersion: -1, lean: null, // срез и что по нему делает дерево (leaning)
    top: false, slide: null, fall: null, done: false,
    said: {},
  });
  hold(standing);
}

// Нижние ветви и волчки подпиленного ствола, что растут выше пропила, клонятся и падают с верхом,
// а ниже — остаются на пне.
function lift() {
  const y = round.voxels.middle * VOXEL;
  round.stems.forEach((s, i) => {
    if (!(round.standing & (1 << i))) return;
    for (const l of s.lows) if (!l.crownBranch) (round.body & (1 << i) && l.y > y ? round.upper : round.root).attach(l.limb.group);
  });
}

// Недопил держит стволы mask — тело, которое клонится и падает: их кроны и кубики над пропилом.
// Ниже развилки подпилен один ствол — держит оба, выше — только его. Остальные стоят на месте.
function hold(mask) {
  const { stems, upper } = round;
  round.body = round.voxels.body = mask;
  stems.forEach((s, i) => {
    if (round.standing & (1 << i)) (mask & (1 << i) ? upper : round.root).attach(s.bend);
  });
  weigh();
  round.voxels.remesh();
}

// Вес тела — древесина кубиков над пропилом (пень не падает), скелета и листвы.
// Момент инерции вокруг вертикали через сгибы: у каждой кроны свой вокруг её центра тяжести плюс m·d².
function weigh() {
  const { voxels, stems, body } = round;
  const zoneFrom = voxels.cutHigh >= 0 ? voxels.middle : 0;
  if (voxels instanceof TrunkVoxels) {
    if (round.zoneMeasure?.voxels !== voxels)
      round.zoneMeasure = trackMeasure(voxels, body, zoneFrom, updateWeightFromZone);
    else round.zoneMeasure.reset(body, zoneFrom);
    round.zoneStats = round.zoneMeasure.value;
  } else {
    const zone = voxels.measure(body, zoneFrom);
    const count = zone.volume / VOXEL ** 3;
    round.zoneStats = { count, x: zone.center.x * count, y: zone.center.y * count, z: zone.center.z * count };
    round.zoneMeasure = null;
  }
  round.zoneFrom = zoneFrom;
  updateWeightFromZone();
  round.weightVersion = voxels.version;
}

function updateWeightFromZone() {
  const { stems, body, zoneStats } = round;
  const own = stems.filter((s, i) => body & (1 << i));
  for (const s of own) {
    if (!Number.isFinite(s.mass) || s.mass < 0)
      throw new Error(`updateWeightFromZone: некорректная масса ствола ${s.mass}, дерево ${round.slot}`);
  }
  const weightedStems = own.filter((s) => s.mass !== 0);
  const zoneMass = DENSITY * zoneStats.count * VOXEL ** 3;
  round.mass = own.reduce((m, s) => m + s.mass, zoneMass);
  if (!(round.mass > 0) || !Number.isFinite(round.mass))
    throw new Error(`updateWeightFromZone: некорректная масса ${round.mass}, дерево ${round.slot}, стволы ${body}`);
  const weighted = new THREE.Vector3(zoneStats.x, zoneStats.y, zoneStats.z).multiplyScalar(DENSITY * VOXEL ** 3);
  round.com = weightedStems.reduce((c, s) => c.addScaledVector(s.com, s.mass), weighted).divideScalar(round.mass);
  if (!Number.isFinite(round.com.x) || !Number.isFinite(round.com.y) || !Number.isFinite(round.com.z))
    throw new Error(`updateWeightFromZone: некорректный центр массы дерева ${round.slot}: ${round.com.toArray()}`);
  round.weight = round.mass * G;
  const at = own.reduce((p, s) => p.add(s.bend.position), new THREE.Vector3()).divideScalar(own.length);
  round.spin = weightedStems.reduce((m, s) => {
    const d = s.com.clone().sub(at);
    return m + s.inertia.elements[4] + s.mass * (d.x * d.x + d.z * d.z);
  }, 0);
  if (!Number.isFinite(round.spin))
    throw new Error(`updateWeightFromZone: некорректная инерция ${round.spin}, дерево ${round.slot}`);
}

// Поворот пилы, которую держат горизонтально и смотрят по yaw. В осях пилы x — вдоль шины (side),
// y — куда шина идёт в древесину (along), z — перпендикуляр к полотну (normal).
function facing(yaw) {
  const along = forwardOf(yaw);
  const side = new THREE.Vector3(-along.z, 0, along.x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, side.clone().cross(along)));
}

// Пропил: точка входа на коре (origin), где сейчас режущая кромка шины (edge), поворот пилы q
// и сколько кромка прошла по древесине (depth). Кромка — середина края шины, которым она режет.
function basis(cut) {
  const axis = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(cut.q);
  return { origin: cut.edge, stemMask: cut.stemMask, side: axis(1, 0, 0), along: axis(0, 1, 0), normal: axis(0, 0, 1) };
}

// Высота плоскости пропила над точкой (x, z) волокна f.
function planeY({ origin, normal }, f) {
  return origin.y - ((f.x - origin.x) * normal.x + (f.z - origin.z) * normal.z) / normal.y;
}

// Сколько пройти по линии at(t), пока не войдёшь в ствол, и сколько — пока не выйдешь из него.
// Ствол не цилиндр, поэтому идём шагами в кубик, а где перешагнули кору — делим шаг пополам до 1 мм.
// Не дошли до ствола за limit — null, дальше limit не смотрим.
function throughTrunk(at, limit, stemMask) {
  const inside = (t) => {
    const p = at(t);
    return round.voxels.under(p) && (!stemMask || Boolean(round.shape.inside(p.x,p.y,p.z) & stemMask));
  };
  const cross = (t, into) => {
    while (inside(t) !== into) if ((t += VOXEL) > limit + VOXEL) return Infinity;
    let lo = Math.max(0, t - VOXEL);
    while (t - lo > VOXEL / 10) {
      const mid = (lo + t) / 2;
      if (inside(mid) === into) t = mid;
      else lo = mid;
    }
    return t;
  };
  const enter = cross(0, true);
  return enter <= limit ? { enter, exit: Math.min(cross(enter, false), limit) } : null;
}

// То же для всей кромки шины: она прямая, а ствол круглый и не по центру, поэтому в кору первой
// упирается та точка кромки, что к ней ближе, и выходит из коры последней та, за которой древесины больше.
function acrossBar(origin, along, side, limit, stemMask, length = barL()) {
  let enter = Infinity, exit = 0;
  for (let w = -length / 2; w <= length / 2; w += 2 * VOXEL) {
    const from = origin.clone().addScaledVector(side, w);
    const hit = throughTrunk((t) => from.clone().addScaledVector(along, t), limit, stemMask);
    if (!hit) continue;
    enter = Math.min(enter, hit.enter);
    exit = Math.max(exit, hit.exit);
  }
  return enter < Infinity ? { enter, exit } : null;
}

// Ствол как древесина для пилы (у ветки то же умеет её пропил, Kerf). pass — луч from + dir·t: где он
// входит в кору и где выходит; band — то же для всей кромки шины.
const TRUNK = {
  pass: (from, dir, limit) => throughTrunk((t) => from.clone().addScaledVector(dir, t), limit),
  band: (origin, along, side, limit, halfBar, stemMask) => acrossBar(origin, along, side, limit, stemMask, 2 * halfBar),
};
const woodOf = (cut) => cut.kerf ?? TRUNK;

// Корпус пилы толще щели: в древесину он не входит, а упирается в неё краем силуэта (обвод, rim из saw.js).
// Сколько кромке пропила cut ({ edge, q, under }) пройти по ходу пилы, пока корпус не коснётся древесины
// wood, — не дальше limit. Меньше нуля — корпус уже в древесине. Режет верхней кромкой (under) — силуэт
// повёрнут вокруг шины (FLIP).
function bodyRoom(cut, limit, wood = TRUNK) {
  if (engineeringEnabled) return limit;
  const { origin, side, along, normal } = basis(cut), flip = cut.under ? -1 : 1;
  let room = limit;
  for (const p of sawModel.userData.rim) {
    const x = p.x + (barL(cut) - sawModel.userData.bar) / 2;
    const from = origin.clone().addScaledVector(side, x).addScaledVector(along, flip * p.y - BAR_W / 2).addScaledVector(normal, flip * p.z);
    const hit = wood.pass(from, along, Math.max(0, room));
    // throughTrunk отдаёт точку уже в древесине, а за десятую долю кубика до неё — ещё снаружи.
    if (hit) room = Math.min(room, hit.enter - VOXEL / 10);
    if (room < 0) break;
  }
  return room;
}

// Сколько древесины впереди кромки по ходу пилы — до коры на той стороне ствола или ветки.
function ahead(cut) {
  const { origin, along, side } = basis(cut);
  return Math.max(0, woodOf(cut).band(origin, along, side, 2 * REACH, barL(cut) / 2, cut.stemMask)?.exit ?? 0);
}

// Высота, на которой пила войдёт в кору, если кора по горизонтали в bark от игрока.
function entryHeight(bark) {
  const max = climbing ? ZONE_H - VOXEL : MAX_ENTRY;
  return THREE.MathUtils.clamp(local(eyeOf()).y + Math.tan(player.pitch) * bark, 0.05, max);
}

// Расстояние по горизонтали до коры там, куда упирается взгляд.
function distanceToBark(forward) {
  const at = (t) => local(player.pos).addScaledVector(forward, t).setY(entryHeight(t));
  return throughTrunk(at, REACH)?.enter ?? null;
}

// Куда встанет пила, если приставить её сейчас: точка на коре под прицелом, полотно горизонтально.
// Если рядом начатый пропил того же направления, пила встаёт в него.
function sawCandidate(forward) {
  const bark = distanceToBark(forward);
  if (bark === null || bark > REACH) return null;
  // Кромка встаёт туда, где она коснулась коры, — на высоте точки под прицелом. Точка под прицелом
  // касается коры на bark; если никакая другая точка кромки не касается раньше, касание — она.
  const from = local(player.pos).setY(entryHeight(bark));
  const side = new THREE.Vector3(-forward.z, 0, forward.x);
  const q = facing(player.yaw);
  const baseLength = adaptiveTrunkBar(round.shape, null, from.y, round.plain.height, MAX_TILT, VOXEL);
  from.addScaledVector(side, trunkBarOffset(round.shape, null, from.y, round.plain.height, MAX_TILT, VOXEL, from, side));
  showBarLength(baseLength);
  // При сдвиге к корпусу удлиняем шину на обе стороны: противоположный конец не теряет древесину.
  const lengthAt = (shift) => Math.ceil((baseLength + 2 * shift - 1e-9) * 100) / 100;
  const clear = (shift) => {
    const edge = from.clone().addScaledVector(side, shift), barLength = lengthAt(shift);
    return bodyRoom({ edge, q, barLength }, 2 * REACH) >= 2 * REACH;
  };
  let shift = 0;
  if (!clear(0)) {
    const { mid, reach } = round.shape;
    const farSide = (mid.x - from.x) * side.x + (mid.z - from.z) * side.z
      + Math.abs(side.x) * reach.x + Math.abs(side.z) * reach.z;
    const rim = Math.min(...sawModel.userData.rim.map(p => p.x - sawModel.userData.bar / 2));
    let lo = 0, hi = Math.max(0, (farSide - baseLength / 2 - rim + VOXEL) / 2);
    if (!clear(hi)) throw new Error(`sawCandidate: корпус не прошёл за границей ствола, сдвиг ${hi}`);
    for (let k = 0; k < 10; k++) {
      const mid = (lo + hi) / 2;
      if (clear(mid)) hi = mid;
      else lo = mid;
    }
    shift = hi;
  }
  const barLength = lengthAt(shift);
  from.addScaledVector(side, shift);
  showBarLength(barLength);
  const touch = Math.min(acrossBar(from, forward, side, bark, 0, barLength)?.enter ?? bark,
    bodyRoom({ edge: from, q, barLength }, bark));
  const origin = from.addScaledVector(forward, touch);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  origin.addScaledVector(forward, trunkBarBounds(round.shape, null, origin.y, round.plain.height, VOXEL, origin, forward, normal)?.first ?? 0);
  const fresh = { tree: round, origin, edge: origin.clone(), q, depth: 0, barLength, pivot: origin.clone(), shift };
  const cut = findResumableCut(round.cuts, fresh, basis, SNAP_COS, SNAP_DIST);
  lockBarLength(cut);
  return cut;
}

// Ищем первый поперечный рез под прицелом среди ветвей и отпилов всех деревьев.
// Лежащий комель и его отпилы могут находиться далеко от своего пня.
function crosscutCandidate(eye, look, forward) {
  let best = null;
  for (const tree of trees) {
    for (const limb of limbsOf(tree)) {
      if (tree.top && !tree.done && limb.stem !== undefined) continue;
      limb.group.updateWorldMatrix(true, false);
      const inverse = new THREE.Matrix4().copy(limb.group.matrixWorld).invert();
      const standing = limb.stem !== undefined && !fallen(tree, limb.stem);
      const hit = limb.hit(eye.clone().applyMatrix4(inverse), look.clone().transformDirection(inverse), best?.t ?? LOOK, standing);
      if (hit) best = { tree, limb, ...hit };
    }
    const from = eye.clone().sub(tree.root.position);
    for (const body of tree.world.bodies) {
      if (from.distanceToSquared(body.position) > (body.reach + (best?.t ?? LOOK)) ** 2) continue;
      const logs = body.voxels ? [body.voxels] : body.logs;
      if (!logs) continue;
      for (const log of logs) {
        const hit = hitLog(log, eye, look, best?.t ?? LOOK);
        if (hit) best = { tree, log, ...hit };
      }
    }
  }
  if (!best) return null;
  const { tree, limb, axis, s, t, log } = best;
  const at = eye.clone().addScaledVector(look, t);
  const kerf = log ? LogCut.at(log, best.row, SNAP_DIST, best.stem)
    : limb.kerfs.find((k) => k.axis === axis && Math.abs(k.s - s) < SNAP_DIST) ?? Kerf.preview(axis, s);
  const fresh = mount({ tree, limb, log, kerf }, eye, forward);
  const reach = at.y < player.pos.y + 0.8 ? REACH + barL(fresh) / 2 : REACH;
  if (Math.hypot(at.x - player.pos.x, at.z - player.pos.z) > reach || at.y - player.pos.y > MAX_ENTRY) return null;
  const previous = limb ? limbCuts.get(kerf) : null;
  const cut = previous ? findResumableCut(previous, fresh, basis, SNAP_COS, SNAP_DIST) : fresh;
  lockBarLength(cut);
  cut.aimDistance = t;
  return cut;
}

// Пила в пропиле kerf ветки limb: плоскость пропила — поперёк ветки, шина режет её сверху вниз, мотором
// к глазам eye, а под U — снизу вверх, верхней кромкой. Ветку, что торчит почти отвесно, — как ствол:
// по взгляду forward от тебя (под U — к себе), мотор справа.
function mount({ tree, limb, log, kerf, radial }, eye, forward) {
  // Дальше — в осях ветки: шина режет по along, мотор — с конца side.
  const group = (limb ?? log).group;
  group.updateWorldMatrix(true, false);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const inPlane = (v) => v.transformDirection(inverse).addScaledVector(kerf.normal, -v.dot(kerf.normal));
  const normal = kerf.normal.clone();
  let along = radial ? radial.clone().negate() : inPlane(new THREE.Vector3(0, -1, 0));
  const steep = along.length() < 0.3;
  if (steep) along = inPlane(forward.clone());
  along.normalize();
  if (under) along.negate();
  const side = along.clone().cross(normal);
  const toward = steep ? new THREE.Vector3(-forward.z, 0, forward.x).transformDirection(inverse) : eye.clone().applyMatrix4(inverse).sub(kerf.center);
  if (side.dot(toward) < 0) {
    side.negate();
    normal.negate();
  }
  const barLength = log ? adaptiveLogBar(kerf, VOXEL) : adaptiveOutlineBar(kerf.outline);
  showBarLength(barLength);
  // Ветка — посередине шины; толстую, что шире шины, шина берёт с ближнего края: он в 2 см от мотора.
  const w = Math.min(0, barLength / 2 - 0.02 - (log ? kerf.extent(side) : kerf.r));
  const edge = kerf.center.clone().addScaledVector(side, -w).addScaledVector(along, -kerf.r);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, normal));
  const cut = { tree, limb, log, kerf, origin: edge.clone(), edge, q, depth: 0, under, barLength };
  if (!log) {
    cut.contact = edge.clone();
    positionBranchCut(cut);
  }
  rest(cut);
  return cut;
}

// Куда встанет пила, если приставить её сейчас: на ствол или на ветку — что ближе к глазам под прицелом.
function sawAt(forward) {
  const eye = eyeOf(), look = lookOf();
  const crosscut = crosscutCandidate(eye, look, forward);
  if (crosscut && (!canSaw() || !hitLog(round.voxels, eye, look, crosscut.aimDistance))) return crosscut;
  return (canSaw() ? sawCandidate(forward) : null) ?? crosscut;
}

// Где середина шины (она на полширины позади кромки) и как пила повёрнута — в осях пропила.
// shift — сдвиг от кромки по ходу.
function pose(cut, shift = -BAR_W / 2) {
  const b = basis(cut);
  return { position: b.origin.clone().addScaledVector(b.along, shift), quaternion: cut.under ? cut.q.clone().multiply(FLIP) : cut.q.clone() };
}

// То же в мире. Пропил ствола — в осях дерева, ветки — в осях ветки: пила ходит с ней, когда её качает.
function place(cut, shift) {
  const at = pose(cut, shift);
  const group = (cut.limb ?? cut.log)?.group;
  if (!group) {
    at.position.add(round.base);
    return at;
  }
  group.updateWorldMatrix(true, false);
  const m = group.matrixWorld;
  at.position.applyMatrix4(m);
  at.quaternion.premultiply(new THREE.Quaternion().setFromRotationMatrix(m));
  return at;
}

// Кромка пропила и куда идёт пила — в мире.
function inWorld(cut) {
  const { origin, along, side } = basis(cut);
  const group = (cut.limb ?? cut.log)?.group;
  if (!group) return { origin: origin.clone().add(round.base), along, side };
  group.updateWorldMatrix(true, false);
  const m = group.matrixWorld;
  return { origin: origin.clone().applyMatrix4(m), along: along.transformDirection(m), side: side.transformDirection(m) };
}

function cutProgress(voxels, cut, step, oldDepth, event) {
  const standing = round.standing & ~(round.done ? round.body : 0);
  const body = voxels.cutStems(standing);
  if (body && body !== round.body) {
    hold(body);
    lift();
  }
  const loose = voxels.breakLoose();
  if (loose.length) {
    const pieces = loose.map(part => dropPiece(part));
    for (let i = 0; i < round.stems.length; i++) {
      if (standing & (1 << i)) continue;
      let highest = -1;
      const layer = voxels.n * voxels.m;
      for (let col = 0; col < layer; col++) {
        for (let j = voxels.top[col]; j > highest; j--) {
          const id = j * layer + col;
          if (voxels.data[id] && (!voxels.owner || voxels.owner[id] & (1 << i))) {
            highest = j;
            break;
          }
        }
      }
      const height = (highest + 1) * VOXEL;
      if (!(height < round.stumps[i])) continue;
      // Сдвигаем только отделившуюся верхушку пня. Верх идёт чуть быстрее
      // основания, дальше движение определяют трение, опора и тяжесть.
      const top = pieces.find(({ voxels: part }) =>
        (part.floor + part.ny) * VOXEL >= round.stumps[i]);
      if (top) {
        const forward = basis(cut).along.setY(0).normalize();
        top.velocity.copy(forward).multiplyScalar(1.9); // м/с
        top.spin.crossVectors(UP, forward).multiplyScalar(1.3); // рад/с
      }
      round.stumps[i] = height;
    }
  }
  if (!body) return null;
  round.weightVersion = voxels.version;
  const stats = sectionSummary(voxels);
  if (!stats.allCount) return null;
  const g = gust(round.base);
  round.sway.copy(wind.dir).multiplyScalar(g * wind.max);
  const y = (voxels.middle + 0.5) * VOXEL;
  const winchOffset = winch?.tree === round
    ? winch.offset(round.root.localToWorld(new THREE.Vector3(
      stats.intactCount ? stats.intactX / stats.intactCount : 0,
      y,
      stats.intactCount ? stats.intactZ / stats.intactCount : 0,
    )), round.weight)
    : new THREE.Vector3();
  const center = round.com.clone().add(round.sway).add(winchOffset);
  const lean = leaning({ summary: stats }, center, round.weight, false);
  const slide = !stats.intactCount && slope({ summary: stats }).tilt > Math.atan(FRICTION);
  if (!slide && (lean.balanced || lean.load < 1)) return null;
  const sec = section(voxels);
  const detailed = leaning(sec, center, round.weight);
  round.sec = sec;
  round.secVersion = voxels.version;
  round.lean = detailed;
  round.supportInput = { section: sec, center: center.clone(), weight: round.weight };
  poseUpper(sec, detailed);
  const consumed = THREE.MathUtils.clamp(step + event.s, 0, step);
  cut.edge.addScaledVector(basis(cut).along, consumed - step);
  cut.depth = oldDepth + consumed;
  return { sec, lean: detailed, slide: slide && slope(sec), hinge: stats.intactCount > 0 };
}

// Цепь выпиливает полосу, останавливаясь на первом критическом состоянии ствола.
function bite(from, step, oldDepth, chipTime = 0) {
  const cut = saw;
  const voxels = cut.kerf ? null : carveable(round);
  let critical = null, volume;
  if (voxels) {
    const plane = basis(cut);
    volume = voxels.carveSweep(plane, from, 0, barL(cut), (event) => {
      if (engineeringEnabled) {
        voxels.cutPlanes ??= new Map();
        for (const id of event.ids) voxels.cutPlanes.set(id, plane.normal);
      }
      critical = cutProgress(voxels, cut, step, oldDepth, event);
      return critical ? false : true;
    }).volume;
    voxels.remesh();
  } else volume = cut.kerf.carve(basis(cut), from, 0, barL(cut));
  if (volume) spray(cut, volume, chipTime);
  return critical;
}

// Щепки вылетают там, где цепь выходит из древесины, и летят по её ходу: по режущей кромке цепь бежит
// к мотору, а у пилы, перевёрнутой под U, — к носу. Где выходит: луч с конца кромки (со стороны хода цепи,
// чуть впереди кромки, где ещё не выпилено) упирается в кору. Если конец кромки сам в древесине, шина там
// сидит в щели, и цепь выносит щепки из её устья — на коре позади кромки.
function spray(cut, volume, chipTime) {
  const { origin, along, side } = basis(cut), run = cut.under ? -1 : 1, wood = woodOf(cut), length = barL(cut);
  const end = origin.clone().addScaledVector(along, VOXEL).addScaledVector(side, (run * length) / 2);
  const hit = wood.pass(end, side.clone().multiplyScalar(-run), length);
  if (!hit) return;
  const enter = Math.max(0, hit.enter);
  const back = enter ? 0 : (wood.pass(end, along.clone().negate(), REACH)?.exit ?? 0);
  const w = inWorld(cut);
  const at = w.origin.addScaledVector(w.along, VOXEL - back).addScaledVector(w.side, run * (length / 2 - enter));
  chips.spray(at, w.side.multiplyScalar(run), volume, chipTime);
}

// Зажатую пилу бросаем в стволе: там остаётся её копия, а руки свободны. Когда дерево легло,
// пропил разжимается и пилу можно забрать из пня (land).
function leaveSaw() {
  if (failedAttemptMatches(fellingAttempt, round, saw, kit, held)) {
    const checkpoint = fellingAttempt;
    fellingAttempt = null;
    saw = restoreFellingAttempt(checkpoint, uncarve);
    round = checkpoint.tree;
    held = checkpoint.held;
    under = checkpoint.under;
    mode = 'aim';
    cutAfter = 0;
    trigger = false;
    unsay('warn');
    unsay('chew');
    unsay('pinch');
    unsay('narrow');
    unsay('rollback');
    say('rollback', 'Неудачный пропил отменён — попробуй другое действие');
    return true;
  }
  fellingAttempt = null;
  const left = sawModel.clone();
  runChain(left, false, true, 0);
  left.traverse((part) => part.layers.set(0));
  const at = pose(saw);
  left.position.copy(at.position);
  left.quaternion.copy(at.quaternion);
  (saw.kerf?.mark ?? round.root).add(left);
  Object.assign(kit[held], { left, tree: round, kerf: saw.kerf ?? null, cut: saw, stuck: true });
  arm(kit.length - 1);
  unsay('pinch');
  unsay('narrow');
  // Обе пилы зажаты — пилить нечем: раунд проигран. Разожмёт их только само дерево, если упадёт.
  if (sawless()) showResult('ПИЛЫ ЗАСТРЯЛИ', ['Обе пилы зажаты в пропилах — раунд проигран']);
  return false;
}

const sawless = () => kit.every((item) => !item.bar || item.stuck);

// Взять в руки вещь i из инвентаря.
function arm(i) {
  if (kit[i]?.ladder && ladderState) {
    notice('Сначала спустись и убери лестницу руками');
    return;
  }
  held = i;
  const { bar, pack } = kit[i];
  if (bar) heldSawMotion?.setLength(Math.round(bar * 100));
  if ((bar || kit[i].ladder || kit[i].winch) && grasp) letGo();
  if (bar) dressSaw(sawModel, pack, bar);
  showKit();
}

// Достать вещь i: брошенную пилу — если она свободна и до неё дотягиваешься. Пилу, что приставлена
// к стволу, при этом убираешь, а зажатую оставляешь в пропиле.
function take(i) {
  const item = kit[i];
  if (!item || i === held) return;
  if (item.ladder && ladderState) {
    notice('Лестница приставлена — спустись и убери её руками');
    return;
  }
  if (item.left) {
    if (item.stuck) return notice(`${item.name} зажата в пропиле — её не вынуть`);
    const far = item.left.getWorldPosition(new THREE.Vector3()).distanceTo(eyeOf());
    if (far > TAKE) return notice(`${item.name} лежит в ${Math.round(far)} м — подойди`);
    if (item.body) {
      item.tree.world.remove(item.body);
      item.body.object.removeFromParent();
    } else item.left.removeFromParent();
    Object.assign(item, { left: null, tree: null, kerf: null, body: null, cut: null });
  }
  if (saw) stepBack();
  else releaseSaw();
  arm(i);
}

// Подсказка на пару секунд: почему не вышло то, что нажал.
let noted = { text: '', until: 0 };
const notice = (text) => { noted = { text, until: performance.now() + 2500 }; };
cleanupButton.addEventListener('click', cleanAllFallenTrees);

// Ячейки инвентаря: что в руках, где брошенные пилы.
const kitCells = [...kitEl.querySelectorAll('button')];
const kitLabels = kitCells.map(button => button.getAttribute('aria-label'));
const kitStatus = kitCells.map(button => button.querySelector('.tool-status'));
kitCells.forEach((button, i) => button.addEventListener('click', () => {
  if (playing && !fly) take(i);
  button.blur();
}));
winchControl.addEventListener('click', () => {
  tensionWinch();
  winchControl.blur();
});
function showKit() {
  kit.forEach((item, i) => {
    const where = item.left ? (item.stuck ? 'зажата' : `лежит, ${Math.round(item.left.getWorldPosition(new THREE.Vector3()).distanceTo(eyeOf()))} м`)
      : item.ladder && ladderState ? 'у дерева'
      : item.winch && winch?.staked ? 'на колу'
      : item.winch && winch?.tree ? 'привязана'
      : !item.bar && grasp ? `${Math.round(grasp.mass)} кг` : '';
    if (kitStatus[i].textContent !== where) kitStatus[i].textContent = where;
    const label = where ? [kitLabels[i], where].join(', ') : kitLabels[i];
    if (kitCells[i].getAttribute('aria-label') !== label) kitCells[i].setAttribute('aria-label', label);
    kitCells[i].classList.toggle('away', Boolean(item.left));
    if (kitCells[i].getAttribute('aria-pressed') !== String(i === held)) kitCells[i].setAttribute('aria-pressed', i === held);
  });
}

function ladderNearby() {
  return ladderState && Math.hypot(player.pos.x - ladderState.base.x, player.pos.z - ladderState.base.z) < 1.4
    && Math.abs(player.pos.y - ladderState.base.y) < 0.6;
}

function ladderTargeted() {
  if (!ladderState || climbing) return false;
  ladderModel.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster(eyeOf(), lookOf(), 0, PICK_RANGE);
  return ray.intersectObject(ladderModel, true).length > 0;
}

function placeLadder() {
  const placement = ladderPreview ?? ladderPlacementPreview();
  if (!placement) {
    notice('Подойди к стоящему дереву, чтобы примерить лестницу');
    return false;
  }
  ladderState = placement;
  poseLadder(placement.base, placement.right, placement.up);
  arm(2);
  return true;
}

function pickUpLadder() {
  if (held !== 2 || !ladderTargeted()) return false;
  ladderState = null;
  arm(3);
  return true;
}

function updateClimbPosition() {
  player.pos.copy(ladderClimbPosition(ladderState, climbing.progress));
}

function leaveLadder() {
  if (!climbing) return;
  if (climbing.progress > 0.12) {
    notice('Спустись по лестнице до земли, чтобы сойти');
    return;
  }
  player.pos.copy(ladderState.base).addScaledVector(ladderState.forward, -0.55);
  player.pos.y = ground(player.pos.x, player.pos.z);
  climbing = null;
}

function mountLadder() {
  if (!ladderNearby() || climbing || saw || grasp || mode !== 'free') return false;
  if (ladderState.tree.fall || ladderState.tree.top || !ladderState.tree.standing) {
    notice('К дереву, которое уже падает или спилено, не подняться');
    return false;
  }
  if (ladderState.stem !== undefined
    && Number.isFinite(ladderState.tree.stumps?.[ladderState.stem])
    && ladderState.tree.stumps[ladderState.stem] >= LADDER_ATTACH_HEIGHT) {
    notice('Уровень спила выше верхней точки лестницы');
    return false;
  }
  climbing = { progress: 0 };
  player.yaw = yawOf(ladderState.forward);
  updateClimbPosition();
  return true;
}

function climb(input, dt) {
  if (!climbing) return false;
  if (ladderState.tree.fall || ladderState.tree.top || !ladderState.tree.standing) {
    climbing.progress = 0;
    leaveLadder();
    return false;
  }
  if (ladderState.stem !== undefined
    && Number.isFinite(ladderState.tree.stumps?.[ladderState.stem])
    && ladderState.tree.stumps[ladderState.stem] >= LADDER_ATTACH_HEIGHT) {
    climbing.progress = 0;
    leaveLadder();
    notice('Спил выше верхней точки лестницы');
    return false;
  }
  const next = advanceLadderClimb(ladderState, climbing.progress, input.ahead, dt);
  if (next.leaveAtBottom) {
    climbing.progress = next.progress;
    leaveLadder();
    return false;
  }
  climbing.progress = next.progress;
  updateClimbPosition();
  return true;
}

function ladderPlacementPreview() {
  if (!kit[held]?.ladder || ladderState || climbing) return null;
  return findLadderPlacement(trees, player.pos, forwardOf(player.yaw), ground);
}

function winchTarget() {
  return findWinchTarget(trees, eyeOf(), lookOf());
}

function winchNearby() {
  return winch?.staked && player.pos.distanceTo(winch.position) < 1.8;
}

function winchTreeNearby() {
  return winch?.tree && Math.hypot(player.pos.x - winch.tree.base.x, player.pos.z - winch.tree.base.z) < 2;
}

function winchAction() {
  if (!playing || fly || !winch) return;
  if (!winch.tree) {
    const target = winchTarget();
    if (!target) {
      notice('Наведи прицел на стоящий ствол в пределах досягаемости');
      return;
    }
    if (winch.tie(target.tree, target.point)) notice('Трос привязан · отойди от ствола и вбей кол');
    return;
  }
  if (winchTreeNearby()) {
    winch.untie();
    notice('Трос отвязан от дерева');
    return;
  }
  if (winch.staked) return notice('Лебёдка уже на колу · подойди к ней и забери руками');
  if (climbing) return notice('Спустись с лестницы, чтобы вбить кол');
  const distance = Math.hypot(player.pos.x - winch.tree.base.x, player.pos.z - winch.tree.base.z);
  if (distance > 9) return notice('Подойди поближе к привязанному дереву, чтобы вбить кол');
  const away = new THREE.Vector3(player.pos.x - winch.tree.base.x, 0, player.pos.z - winch.tree.base.z).normalize();
  const peg = player.pos.clone().addScaledVector(away, 0.45);
  if (!canStand(peg.x, peg.z)) return notice('Здесь нельзя вбить кол · выбери свободное место');
  peg.y = ground(peg.x, peg.z);
  if (winch.plant(peg)) notice('Лебёдка установлена · натягивай отдельной кнопкой');
}

function tensionWinch() {
  if (!playing || fly || !winch?.tree || !winch.staked) return;
  if (winch.ratchet()) notice(`Натяжение лебёдки: ${Math.round((winch.tension / winch.maxTension) * 100)}%`);
  else notice('Лебёдка натянута до предела');
}

function winchActionLabel() {
  if (!winch.tree) return 'Привязать трос';
  if (winchTreeNearby()) return 'Отвязать трос';
  if (winch.staked) return 'Лебёдка на колу';
  if (climbing) return 'Спустись для установки';
  return 'Вбить кол';
}

function showWinchControl() {
  const show = playing && !fly && winch?.tree && winch.staked;
  winchControl.hidden = !show;
  if (show) {
    const label = `Натянуть лебёдку · ${Math.round((winch.tension / winch.maxTension) * 100)}%`;
    winchControl.textContent = label;
    winchControl.setAttribute('aria-label', label);
  }
}

function poseLadder(position, right, up) {
  const normal = right.clone().cross(up).normalize();
  ladderModel.position.copy(position);
  ladderModel.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal));
}

function carryLadder() {
  if (ladderState) {
    ladderPreview = null;
    ladderModel.visible = true;
    return;
  }
  ladderModel.visible = playing && !fly && Boolean(kit[held].ladder);
  if (!ladderModel.visible) {
    ladderPreview = null;
    return;
  }
  ladderPreview = ladderPlacementPreview();
  if (ladderPreview) {
    poseLadder(ladderPreview.base, ladderPreview.right, ladderPreview.up);
    return;
  }
  const forward = forwardOf(player.yaw), right = new THREE.Vector3(-forward.z, 0, forward.x);
  const base = player.pos.clone().addScaledVector(forward, 0.85)
    .addScaledVector(right, 0.5).addScaledVector(UP, 0.05);
  poseLadder(base, right.negate(), UP);
}

// Руками берёшь то, во что упирается взгляд (до PICK_RANGE от глаз): отпил, кусок пня, ветку.
// Взятый кусок плавно парит в воздухе перед игроком (как на стенде хоздвора), а на плитке или углях распределяется в поленницу или костёр.
function reachable(eye, look) {
  let best = null;
  for (const tree of trees) {
    const from = eye.clone().sub(tree.root.position);
    for (const body of tree.world.bodies) {
      if (kit.some((item) => item.body === body)) continue;
      if (from.distanceToSquared(body.position) > (PICK_RANGE + body.reach) ** 2) continue;
      const hit = rayHit(body, from, look, best?.t ?? PICK_RANGE);
      if (hit) best = { tree, body, ...hit };
    }
  }
  if (!best) return null;
  if (!best.body.wood) classifyLimbBody(best.body);
  return best;
}

function reachableWood(body, at) {
  const eye = eyeOf();
  const got = reachable(eye, at.clone().sub(eye).normalize());
  return got?.body === body ? got : null;
}

function grab(got = reachable(eyeOf(), lookOf())) {
  if (!got) return;
  const { tree, body } = got;
  if (body.wood.tooHeavy) {
    notice(body.wood.verdict || 'Бревно тяжёлое — распили на части!');
    return;
  }
  const idx = tree.world.bodies.indexOf(body);
  if (idx !== -1) tree.world.remove(body);
  const yawOffset = new THREE.Euler().setFromQuaternion(body.quaternion, 'YXZ').y - player.yaw;
  const worldPos = body.position.clone().add(tree.root.position);
  grasp = {
    tree,
    body,
    toPile: canStock(body),
    yawOffset,
    rollAngle: 0,
    prevWorldPos: worldPos.clone(),
    mass: body.wood.mass,
    worldPos,
  };
  syncCleanupButton();
}

function regrip() {
  if (grasp) letGo();
}

function endsOf(body, c) {
  const u = c.B.clone().sub(c.A).normalize(), along = (p) => p.clone().sub(c.A).dot(u);
  let low = 0, high = along(c.B);
  for (const d of body.capsules) {
    const s = [d.A, d.B].map(along);
    if ([d.A, d.B].some((p, i) => p.clone().sub(c.A).addScaledVector(u, -s[i]).length() > c.r)) continue;
    low = Math.min(low, ...s);
    high = Math.max(high, ...s);
  }
  return [c.A.clone().addScaledVector(u, low), c.A.clone().addScaledVector(u, high)];
}

// Отпустить: над плитняком или углями хоздвора кусок уходит в поленницу или в костёр, иначе падает обратно на землю.
function letGo(why) {
  if (!grasp) return;
  const { tree, body } = grasp;
  const worldPos = body.position.clone().add(tree.root.position);
  const { toPile } = grasp;
  grasp = null;
  if (woodyard?.pad) woodyard.pad.mat.color.setHex(0xffffff);
  const zone = !why && woodyard ? woodyard.dropZoneAt(worldPos) : null;
  if (zone === 'paving' && toPile && !body.wood.fitsPile) {
    const batch = createBurnBatch();
    removeHarvestSource(tree, body, batch, autoHarvestDiscardBudget(1/body.invMass));
    body.object.removeFromParent();
    body.object.traverse(child => { if (child.isMesh) disposeOwnedGeometry(child.geometry); });
    finishBurnBatch(batch);
  } else if (zone) {
    for (const limb of bodyLimbs(body)) captureHarvestFoliage(tree, limb);
    woodyard.acceptDroppedBody(body, zone);
  } else {
    tree.world.add(body);
    body.velocity.set(0, 0, 0);
    body.spin.set(0, 0, 0);
    body.fixedPose = false;
    body.wake();
  }
  if (why) notice(why);
  syncCleanupButton();
}

// Лёгкие и средние куски плавно парят в воздухе перед игроком, а тяжёлые брёвна катятся по земле перед игроком как колесо.
function carry(dt) {
  const { tree, body, yawOffset } = grasp;
  const lerpFactor = 1 - Math.exp(-18 * dt);

  if (body.wood.canDrag) {
    dragBranch(body, tree.world, player.pos, forwardOf(player.yaw), dt);
    grasp.worldPos.copy(body.position).add(tree.root.position);
    return;
  }
  if (body.wood?.canRoll) {
    const forward = forwardOf(player.yaw);
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const r = Math.max(0.08, body.wood.radius || 0.14);
    const targetWorld = player.pos.clone().addScaledVector(forward, body.wood.holdDist);
    targetWorld.y = ground(targetWorld.x, targetWorld.z) + r;

    const targetLocal = targetWorld.clone().sub(tree.root.position);
    body.position.lerp(targetLocal, lerpFactor);
    grasp.worldPos.copy(body.position).add(tree.root.position);

    const moveVec = grasp.worldPos.clone().sub(grasp.prevWorldPos);
    const signedDist = moveVec.dot(forward);
    grasp.rollAngle -= signedDist / r;
    grasp.prevWorldPos.copy(grasp.worldPos);

    // Ось бревна (cutDir) ставим поперёк хода (вдоль right) и крутим вокруг right на угол качения rollAngle
    const alignAcross = new THREE.Quaternion().setFromUnitVectors(body.wood.cutDir, right);
    const wheelSpin = new THREE.Quaternion().setFromAxisAngle(right, grasp.rollAngle);
    const targetQuat = wheelSpin.multiply(alignAcross);
    body.quaternion.slerp(targetQuat, lerpFactor);
    body.place();
    return;
  }

  const holdDist = body.wood?.holdDist ?? 1.7;
  const targetWorld = eyeOf().addScaledVector(lookOf(), holdDist);
  targetWorld.y += HOLD_DROP_LOW;
  const minHeight = ground(targetWorld.x, targetWorld.z) + Math.max(0.18, (body.wood?.radius ?? 0.08) + 0.08);
  if (targetWorld.y < minHeight) targetWorld.y = minHeight;

  const targetLocal = targetWorld.clone().sub(tree.root.position);
  body.position.lerp(targetLocal, lerpFactor);
  const targetQuat = new THREE.Quaternion().setFromAxisAngle(UP, player.yaw + yawOffset);
  body.quaternion.slerp(targetQuat, lerpFactor);
  body.place();
  grasp.worldPos.copy(body.position).add(tree.root.position);
}

// Пила выпала из разошедшегося пропила ствола: она — твёрдое тело, как отпил, падает и ложится на землю.
// Корпус с мотором — шар по обводу корпуса, шина — капсула; вес: корпус с аккумулятором 3,5 кг, шина с цепью
// 1,4 кг на метр. Центр тяжести — между ними по весу, момент инерции — от шара и стержня.
const MOTOR = 3.5, BAR_KG = 1.4;
function fallSaw(item) {
  const { left, bar } = item;
  const rim = left.userData.rim; // в копии пилы точки обвода — простые { x, y }
  const xs = rim.map((p) => p.x), ys = rim.map((p) => p.y);
  const motor = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, 0);
  const r = (Math.max(...ys) - Math.min(...ys)) / 2;
  const mBar = BAR_KG * bar, mass = MOTOR + mBar;
  const com = motor.clone().multiplyScalar(MOTOR / mass);
  const d = motor.clone().sub(com);
  // Шина — стержень вдоль x с серединой в начале осей пилы, корпус — шар в motor.
  const sphere = 0.4 * MOTOR * r * r, rod = (mBar * bar * bar) / 12;
  const xy = -(MOTOR * d.x * d.y + mBar * com.x * com.y);
  const inertia = new THREE.Matrix3().set(
    sphere + MOTOR * d.y ** 2 + mBar * com.y ** 2, xy, 0,
    xy, sphere + MOTOR * d.x ** 2 + rod + mBar * com.x ** 2, 0,
    0, 0, sphere + MOTOR * d.lengthSq() + rod + mBar * com.lengthSq());
  const tree = item.tree;
  tree.root.updateMatrixWorld();
  const inTree = left.matrixWorld.clone().premultiply(tree.root.matrixWorld.clone().invert());
  const at = new THREE.Vector3(), q = new THREE.Quaternion();
  inTree.decompose(at, q, new THREE.Vector3());
  const object = new THREE.Group();
  tree.root.add(object);
  object.add(left);
  left.position.copy(com).negate();
  left.quaternion.identity();
  item.body = new Body(object, {
    mass, inertia, position: at.add(com.clone().applyQuaternion(q)), quaternion: q,
    capsules: [
      { a: new THREE.Vector3(-bar / 2, 0, 0).sub(com), b: new THREE.Vector3(bar / 2, 0, 0).sub(com), r: 0.02 },
      { a: d, b: d.clone(), r },
    ],
  });
  tree.world.add(item.body);
  Object.assign(item, { kerf: null, stuck: false });
}

// В каком стволе пропил cut (у двойного дерева их два): ближайший к нему на его высоте.
function stemOf(cut) {
  const { stems } = round.shape;
  const off = (stem) => stem.center(cut.origin.y).setY(0).distanceTo(cut.origin.clone().setY(0));
  return stems.indexOf(stems.reduce((a, b) => (off(b) < off(a) ? b : a)));
}

// Пилу держат горизонтально перед собой, шиной поперёк взгляда. У ствола она встаёт туда,
// где пойдёт пропил, и переходит туда плавно: руки доворачивают пилу, а не она прыгает.
function moveSaw(cut, shake, dt) {
  const target = place(cut);
  target.position.add(shake);
  const k = 1 - Math.exp(-15 * dt);
  sawModel.position.lerp(target.position, k);
  sawModel.quaternion.slerp(target.quaternion, k);
}

// Фраза о том, что происходит с деревом. Каждое состояние объявляется один раз, пока не сменится.
function say(key, text) {
  if (round.said[key]) return;
  round.said[key] = true;
  const line = document.createElement('div');
  line.textContent = text;
  logEl.append(line);
  setTimeout(() => line.remove(), 6000);
}

const unsay = (key) => { round.said[key] = false; };

// Треск волокон: редкие щелчки шума, затухающие за треть секунды.
let audio = null;
function crack(power) {
  audio ??= new AudioContext();
  const len = Math.floor(audio.sampleRate * 0.35);
  const buffer = audio.createBuffer(1, len, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() < 0.08 ? (Math.random() * 2 - 1) * Math.exp(-i / (audio.sampleRate * 0.08)) : 0;
  }
  const source = audio.createBufferSource();
  source.buffer = buffer;
  const gain = audio.createGain();
  gain.gain.value = 0.25 * power;
  source.connect(gain).connect(audio.destination);
  source.start();
}

// Первые листья принадлежат подпиленному стволу. Если недопил поддаётся несколько раз
// или к одному пню приросли два ствола, каждый осыпает свою крону один раз.
function crackTrunk(power) {
  const stems = round.body & ~round.shedStems;
  if (stems) {
    const cutY = round.voxels.middle * VOXEL;
    const sources = round.stems.flatMap((stem, i) => stems & (1 << i)
      ? [stem.crown, ...stem.lows.filter(l => l.y > cutY).map(l => l.limb)] : []);
    fallLeaves.shed(sources, round.base, round.seed ^ stems, ground);
    round.shedStems |= stems;
  }
  crack(power);
}

function poseUpper(sec, lean) {
  const y = (round.voxels.middle + 0.5) * VOXEL;
  const q = new THREE.Quaternion().setFromAxisAngle(UP.clone().cross(lean.u).normalize(), lean.tilt);
  const at = lean.u.clone().multiplyScalar(lean.p).setY(y);
  round.upper.quaternion.copy(q);
  round.upper.position.copy(at).negate().applyQuaternion(q).add(at);
  round.upper.position.y -= sec.sink;
}

// Стоящее дерево: качает ветром, а когда в нём есть пропил — обновляем сечение и устойчивость.
function stand(dt) {
  round.time += dt;
  const g = gust(round.base);
  round.sway.copy(wind.dir).multiplyScalar(g * wind.max);
  // Крона качается вокруг сгиба: смещение веса делим на высоту над сгибом.
  const sway = new THREE.Quaternion().setFromAxisAngle(
    UP.clone().cross(wind.dir), (g * wind.max) / (round.com.y - ZONE_H),
  );
  const shake = round.shake;
  if (shake) {
    shake.age += dt;
    const t = shake.age;
    if (t >= 4) round.shake = null;
    else {
      const tilt = 0.085 * shake.strength * Math.sin(5.5 * t) * Math.exp(-1.1 * t) * (1 - t / 4);
      sway.premultiply(new THREE.Quaternion().setFromAxisAngle(shake.axis, tilt));
    }
  }
  round.stems.forEach((s, i) => {
    if (round.standing & (1 << i)) s.bend.quaternion.copy(sway);
  });
  const v = round.voxels;
  if (v.cutHigh < 0) return;
  if (round.secVersion !== v.version) {
    const body = v.cutStems(round.standing);
    if (!body) {
      round.sec = null;
      round.secVersion = v.version;
      return;
    }
    if (body !== round.body) hold(body);
    else if (round.weightVersion !== v.version) weigh();
    round.sec = section(v);
    lift();
    round.secVersion = v.version;
  }
  const { sec } = round;
  if (!sec || !sec.all.length) return;
  const y = (v.middle + 0.5) * VOXEL;
  const winchOffset = winch?.tree === round
    ? winch.offset(round.root.localToWorld(new THREE.Vector3(sec.x0, y, sec.z0)), round.weight)
    : new THREE.Vector3();
  const center = round.com.clone().add(round.sway).add(winchOffset);
  const input = round.supportInput;
  if (!input || input.section !== sec || !input.center.equals(center) || input.weight !== round.weight) {
    round.lean = leaning(sec, center, round.weight);
    round.supportInput = { section: sec, center: center.clone(), weight: round.weight };
  }
  const lean = round.lean;

  // Верх над пропилом наклонён на lean.tilt вокруг оси недопила: щель видно раскрытой позади оси
  // и сомкнутой там, где верх сел на пропил. Перерезанный насквозь верх ещё и осел на щель.
  poseUpper(sec, lean);

  if (g > 0.8) say('gust', 'Порыв ветра качнул крону');
  else if (g < 0.4) unsay('gust');
  if (lean.tilt > LEAN) say('lean', lean.front ? 'Ствол садится на пропил' : 'Ствол начал клониться — щель раскрывается');
  else if (lean.tilt < LEAN / 2) unsay('lean');

  if (!sec.intact.length) {
    const s = slope(sec);
    if (s.tilt > Math.atan(FRICTION)) return startSlide(s);
  }
  if (!lean.balanced && lean.load >= 1) return startFall(lean, sec.intact.length > 0);

  if (!sec.intact.length) say('free', 'Ствол перерезан насквозь, но стоит: вес пока над пнём');
  else if (lean.load > 0.8) {
    if (!round.said.creak) crackTrunk(0.3);
    say('creak', 'Недопил потрескивает — ещё немного');
  } else if (lean.load < 0.6) unsay('creak');

  // Щель под шиной — самое узкое место там, где шина в древесине.
  round.gap = null;
  if (saw?.tree !== round || saw.kerf || saw.depth < 0.05) return;
  const b = basis(saw);
  for (let w = -barL(saw) / 2; w <= barL(saw) / 2; w += VOXEL) {
    const p = b.origin.clone().addScaledVector(b.side, w);
    if (!v.shape.contains(p.x, p.y, p.z)) continue;
    const mm = kerfGap(sec, lean, p) * 1000;
    if (round.gap === null || mm < round.gap) round.gap = mm;
  }
  if (round.gap === null) return;
  round.squeeze = round.gap < WARN;
  if (mode !== 'cut') return;
  if (engineeringEnabled) return;
  // Зажим всегда по порядку: предупреждение, потом цепь встаёт и пилу можно вынуть, потом шину зажимает.
  if (round.gap < WARN && !round.said.warn) {
    say('warn', 'Дурак, щас зажмёт!');
  } else if (round.gap < CHEW && !saw.chewed) {
    if (!round.said.warn) throw new Error(`stand: цепь встала (щель ${round.gap} мм) без предупреждения`);
    saw.chewed = true;
    releaseSaw();
    say('chew', 'Пилу зажёвывает, цепь встала. Вынь её (S) или нажми снова');
  } else if (round.gap < BIND) {
    if (!saw.chewed) throw new Error(`stand: шину зажало (щель ${round.gap} мм), а цепь до этого не вставала`);
    saw.pinched = true;
    releaseSaw();
    say('pinch', 'Шину зажало: щель сомкнулась, цепь встала. Пилу не вынуть');
  } else if (round.gap > OPEN) say('open', 'Щель раскрывается — ствол уходит от пилы');
}

// Верх отделился от пня (недопил рвётся на высоте h) и дальше движется с upper: его комель толкает
// отпилы, что попались на пути. Что на пне после этого ни на чём не держится — кусок между пропилами,
// обрывок коры, — отваливается. Порванные волокна недопила (tongue) отщепляются вверх на split.
function separate(h, tongue = new Set(), split = 0) {
  round.stems.forEach((_, i) => { if (round.body & (1 << i)) round.stumps[i] = round.voxels.cutLow * VOXEL; });
  const log = round.voxels.splitTop(h, tongue, split, true);
  round.upper.add(log.group);
  log.group.userData.log = log;
  log.set = round.world.fix(round.upper, { solids: [log] });
  round.voxels.breakLoose().forEach(part => dropPiece(part));
  round.shake = null;
  round.top = true;
}

// Верх перерезан по косой круче, чем держит трение, — он съезжает по срезу.
function startSlide(s) {
  fellingAttempt = null;
  separate(round.voxels.middle * VOXEL);
  round.slide = { ...s, s: 0, v: 0 };
  dropSaw();
  crackTrunk(0.6);
  say('slide', 'Косой рез — ствол поехал вниз по срезу!');
}

// Съехав на радиус ствола, верх сходит с пня и валится туда, куда клонился.
function slideTop(dt) {
  const sl = round.slide;
  sl.v += G * (Math.sin(sl.tilt) - SLIDING * Math.cos(sl.tilt)) * dt;
  sl.s += sl.v * dt;
  round.upper.position.copy(sl.dir).multiplyScalar(sl.s * Math.cos(sl.tilt)).setY(-sl.s * Math.sin(sl.tilt));
  if (sl.s * Math.cos(sl.tilt) < round.voxels.radius) return;
  round.slide = null;
  const center = round.supportInput.center.clone().sub(round.com)
    .add(round.com.clone().applyQuaternion(round.upper.quaternion)).add(round.upper.position);
  round.lean = leaning(round.sec, center, round.weight);
  startFall(round.lean, false);
}

// Кроны могут пройти друг сквозь друга. Сосед получает один толчок за падение.
function shakeCrown(tree, point, direction, strength, canSnap) {
  if (tree.still) unglue(tree);
  tree.shake = { age: 0, axis: UP.clone().cross(direction).normalize(), strength };
  const crowns = tree.stems.filter((_, i) => tree.standing & (1 << i)).map(s => s.crown);
  fallLeaves.scatter(point, direction, tree.seed, ground);
  fallLeaves.shed(crowns, tree.base, tree.seed, ground);
  crack(0.25 * strength);
  // Для сильного удара берём одну из уже выделенных боковых ветвей рядом с касанием.
  if (!canSnap || strength < 0.78 || tree.voxels.cutHigh >= 0) return false;
  let nearest = null, distance = 3.5;
  for (const stem of tree.stems) for (const { crownBranch, limb } of stem.lows) {
    if (!crownBranch || !crowns.includes(stem.crown) || limb.kerfs.length) continue;
    const part = limb.parts[0];
    if (!part || part.to - part.from < AUTO_BREAK_MIN_LENGTH + 0.3) continue;
    const tip = limb.group.localToWorld(pointAt(part.axis, part.to).p.clone());
    const d = tip.distanceTo(point);
    if (d < distance) { nearest = { limb, part }; distance = d; }
  }
  if (!nearest) return false;
  const previous = round;
  round = tree;
  try {
    const [piece] = sever(nearest.limb, nearest.part.axis, nearest.part.from + 0.3);
    piece.fallBranch = true;
  } finally {
    round = previous;
  }
  return true;
}

// Дерево пошло туда, куда клонилось (lean.u). Недопил (если цел — hinge) рвётся: его волокна позади
// переднего края отщепляются вверх и остаются рваным следом на пне. Дальше падение ведёт animateFall.
function startFall(lean, hinge) {
  const direction = fallDirection(lean);
  fellingAttempt = null;
  const began = fallStand && performance.now();
  const { sec } = round;
  const h = round.voxels.middle * VOXEL;
  if (!round.top) {
    const { fibres, split } = torn(sec, lean);
    const tongue = new Set(fibres.map((f) => f.col));
    if (split) {
      round.voxels.splinter(tongue, split);
      round.voxels.remesh();
    }
    separate(h, tongue, split);
  }
  const pivot = new THREE.Group();
  pivot.position.copy(lean.u).multiplyScalar(lean.p).setY(h);
  round.root.add(pivot);
  pivot.attach(round.upper);
  round.fall = { pivot, u: direction, angle: 0, len: TREE_H - h };
  const fallingTree = round;
  round.fall.motion = animateFall(round, round.fall, {
    floor: ground, query: fallStand?.query, effects: fallLeaves,
    neighbours: trees.filter(other => other !== fallingTree && !other.top && other.standing),
    shake: shakeCrown,
    hit(count) { fallStand?.onImpact(count); crack(0.85); },
    breakBranch: breakBranchOnImpact,
  });
  fallStand?.onFall(round.fall.u.clone(), performance.now() - began);
  if (playing) fallObserver?.start(fallingTree);
  dropSaw();
  crackTrunk(1);
  say('go', hinge ? 'Хруст! Недопил лопнул — дерево пошло' : 'Дерево пошло!');
}

// Дерево пошло — пилу от него убираешь. Пила у другого дерева так и остаётся в руках.
function dropSaw() {
  if (saw?.tree !== round) return;
  cutAfter = 0;
  mode = 'free';
  saw = null;
}

// Отпиленный кусок — твёрдое тело: вес и момент инерции — по его кубикам, форма — вписанные в него шары.
// Он не летит сам, а падает оттуда, где его отрезало: с пня, из подпила, со спинки.
function dropPiece(part, frame = new THREE.Matrix4(), previous = null, group = null) {
  const { volume, center, inertia, balls } = part.form();
  const object = new THREE.Group();
  part.group.position.set(0, part.floor * VOXEL, 0).sub(center);
  object.add(part.group);
  round.root.add(object);
  const body = new Body(object, {
    mass: DENSITY * volume,
    inertia: inertia.multiplyScalar(DENSITY),
    position: center.clone().applyMatrix4(frame),
    quaternion: new THREE.Quaternion().setFromRotationMatrix(frame),
    capsules: balls.map(({ at, r }) => {
      const a = at.sub(center);
      return { a, b: a, r };
    }),
  });
  if (previous) {
    body.spin.copy(previous.spin);
    body.velocity.copy(previous.velocity).add(previous.spin.clone().cross(body.position.clone().sub(previous.position)));
    if (group) startSettling(body, group);
  }
  body.voxels = part;
  round.world.add(body);
  return body;
}

function weighLog(log) {
  const { volume, center, inertia, balls } = log.form();
  log.heft = { mass: DENSITY * volume, com: center, inertia: inertia.multiplyScalar(DENSITY), balls };
}

// После сквозного реза нижний кусок комля свободен, верхний по-прежнему связан с кроной, если она есть.
function splitLog(log, row, stem) {
  const body = round.world.bodies.find(b => b.voxels === log || b.logs?.includes(log));
  if (!body) throw new Error('splitLog: комель отсутствует в мире текущего дерева');
  releaseSaw();
  dropSaw();
  const group = body.fixedPose || body.fallBranch || body.lockOnSleep ? body.settlingGroup ?? new Set() : null;
  const frame = round.world.frame(log.group, new THREE.Matrix4())
    .multiply(new THREE.Matrix4().makeTranslation(0, -log.floor * VOXEL, 0));
  const layer = log.n * log.m, ids = [];
  // На развилке основание и второй ствол остаются вместе. Переносим только
  // продолжение выбранного ствола, сохраняя исходные координаты сетки.
  const fork = stem !== undefined;
  if (fork) {
    for (let id = (row + 1) * layer; id < log.data.length; id++) {
      if (log.data[id] && logStem(log, Math.floor(id / layer), id % log.n, Math.floor(id % layer / log.n)) === stem)
        ids.push(id);
    }
  } else {
    for (let id = 0; id < row * layer; id++) if (log.data[id]) ids.push(id);
  }
  const above = log.data.subarray((row + 1) * layer).some(Boolean);
  const cuts = log.cutRows.get(row);
  cuts.delete(stem);
  if (!cuts.size) log.cutRows.delete(row);
  log.crosscut = null;
  if (ids.length && (fork || above || body.logs)) {
    const piece = log.detach(ids);
    for (const [j, stems] of log.cutRows) {
      const local = j + log.floor - piece.floor;
      if (local < 0 || local >= piece.ny || (fork && !stems.has(stem))) continue;
      (piece.cutRows ??= new Map()).set(local, fork ? new Set([stem]) : stems);
      if (fork) stems.delete(stem);
      if (!fork || !stems.size) log.cutRows.delete(j);
    }
    log.removed.length = 0;
    const moved = fork ? logTipLimbs(log, row, stem, body.limbs ?? [], round.stems) : [];
    if (moved.length) {
      const upper = new THREE.Group();
      frame.decompose(upper.position, upper.quaternion, upper.scale);
      round.root.add(upper);
      upper.add(piece.group);
      piece.group.userData.log = piece;
      for (const limb of moved) if (limb.group.parent === body.upper) upper.attach(limb.group);
      const bend = round.stems[stem].bend;
      if (bend.parent === body.upper) upper.attach(bend);
      body.limbs = body.limbs.filter(limb => !moved.includes(limb));
      weighLog(piece);
      const tip = lyingBody(upper, moved, [piece], Boolean(group));
      tip.spin.copy(body.spin);
      tip.velocity.copy(body.velocity).add(body.spin.clone().cross(tip.position.clone().sub(body.position)));
      if (group) startSettling(tip, group);
    } else dropPiece(piece, frame, body, group);
  }
  if (body.logs && !(fork && !body.limbs.length && body.logs.length === 1)) {
    if (fork || above) {
      weighLog(log);
    } else {
      body.logs.splice(body.logs.indexOf(log), 1);
      log.group.removeFromParent();
    }
    const kept = relay(body, group);
    if (kept && !group) kept.velocity.add(body.spin.clone().cross(kept.position.clone().sub(body.position)));
  } else {
    round.world.remove(body);
    body.object.removeFromParent();
    if (fork || above || ids.length) dropPiece(log, frame, body, group);
  }
}

// Ветка разошлась по пропилу kerf — его допилили или недопил не выдержал (и его, может быть, раскололо
// вдоль: chair): что за ним — отдельное тело. Пила из него свободна, а ту, что в нём зажало и бросили, забираешь.
function part(limb, kerf, chair = null) {
  for (const item of kit) {
    if (item.kerf !== kerf) continue;
    fallSaw(item);
    unsay('freed');
    say('freed', `Ствол разошёлся по пропилу — ${item.name.toLowerCase()} выпала`);
  }
  limb.kerfs.splice(limb.kerfs.indexOf(kerf), 1);
  kerf.mark.removeFromParent();
  kerf.mark.geometry.dispose();
  sever(limb, kerf.axis, kerf.s, chair);
  if (saw?.kerf === kerf) {
    if (saw.fallenWoodCut) {
      saw.separated = true;
      engineeringCutComplete = true;
    }
    releaseSaw();
    mode = 'free';
    saw = null;
  }
}

// Недопил ветки под нагрузкой (strain у Kerf). Не держит — сминается там, где сжат: щель там смыкается
// и останавливает рез, если давит на шину. Или рвётся — ветка расходится по пропилу, и что на ней лежало, оседает;
// толстый растянутый недопил при этом раскалывает ветку вдоль (Kerf.tongue).
// Пока держит, но на пределе, тому, кто пилит, видно, к чему идёт. true — ветку разорвало.
function bear(limb, kerf, loads, g, minTailLength) {
  const { F, M } = limb.forces(kerf.axis, kerf.s, loads, g);
  for (;;) {
    const { ratio, closing, pulled, d } = kerf.strain(F, M);
    const pressingBlade = saw?.kerf === kerf && closing.length && kerf.onBlade(closing, basis(saw), barL(saw), BAR_W);
    if (ratio < 1) {
      if (saw?.kerf === kerf) saw.narrow = ratio > STRAIN && Boolean(pressingBlade);
      if (ratio > STRAIN && saw?.kerf === kerf && mode === 'cut') {
        if (pressingBlade) say('tight', 'Щель сужается — зажимает шину');
        else if (!closing.length) say('tear', 'Щель раскрывается — недопил вот-вот не выдержит');
      }
      return false;
    }
    unsay('tight');
    unsay('tear');
    if (!closing.length) {
      if (detachedAxisLength(limb, kerf.axis, kerf.s) < minTailLength) return false;
      const chair = kerf.tongue(pulled, d);
      part(limb, kerf, chair);
      crack(chair ? 0.8 : 0.6);
      say('broke', chair
        ? `Недопил не выдержал — его растянутые волокна раскололи ветку вдоль на ${Math.round((chair.to - chair.from) * 100)} см`
        : 'Недопил не выдержал — ветку переломило по пропилу');
      return true;
    }
    kerf.close(closing);
    if (pressingBlade) stopCrosscut();
  }
}

function stopCrosscut() {
  if (engineeringEnabled || saw.fallenBranchCut) return;
  releaseSaw();
  if (saw.kerf.axis.level === 0 && saw.kerf.r >= 0.055) {
    if (!saw.pinched) {
      saw.pinched = true;
      crack(0.3);
      say('pinch', 'Вес ствола зажал шину в пропиле');
    }
  } else {
    saw.kerf.stoppedFrom ??= basis(saw).along;
    saw.branchStopped = true;
  }
}

// Тело, в котором ветка limb: отпил или лежащее дерево. У стоящего дерева ветки не тела.
const bodyOf = (limb) => round.world.bodies.find((b) => b.limb === limb || b.limbs?.includes(limb));

// Что давит на ветку limb: касания тела, в котором она, и вес. Ветку стоящего дерева тянет только вес.
function pressing(limb) {
  const body = bodyOf(limb);
  return [body ? loadsOn(body, limb) : [], gravityIn(limb, body)];
}

// Ветку limb перепилило или сломало на оси axis в точке s (chair — раскол вдоль, Limb.split): всё, что дальше, —
// отдельное тело и падает. Отпиленный кусок распадается на два тела, лежащее дерево ложится заново без
// отпавшего. Со стоящего дерева ушёл вес — оно клонится иначе.
function sever(limb, axis, s, chair) {
  const frame = round.world.frame(limb.group, new THREE.Matrix4());
  const piece = limb.split(axis, s, chair).dress();
  limb.dress();
  const body = bodyOf(limb);
  const isHeld = Boolean(body && grasp?.body === body);
  const simple = Boolean(body?.fixedPose || body?.fallBranch || body?.lockOnSleep);
  const group = simple ? body.settlingGroup ?? new Set() : null;
  const moved = (body?.limbs ?? []).filter(other => {
    if (other === limb) return false;
    let parent = other.group.parent;
    while (parent && parent !== limb.group) parent = parent.parent;
    if (!parent) return false;
    for (let a = other.parts[0].axis; a.parent; a = a.parent)
      if (a.parent === axis) return a.attach > s;
    return false;
  });
  let upper;
  if (moved.length) {
    upper = new THREE.Group();
    frame.decompose(upper.position, upper.quaternion, upper.scale);
    round.root.add(upper);
    upper.add(piece.group);
    upper.updateWorldMatrix(true, true);
    for (const other of moved) piece.group.attach(other.group);
    body.limbs = body.limbs.filter(other => !moved.includes(other));
  }
  let remaining;
  if (body?.limbs) remaining = relay(body, group);
  else if (body) {
    round.world.remove(body);
    body.object.removeFromParent();
    remaining = limbBody(limb, frame, simple);
    if (group) {
      remaining.spin.copy(body.spin);
      remaining.velocity.copy(body.velocity).add(body.spin.clone().cross(remaining.position.clone().sub(body.position)));
      startSettling(remaining, group);
    }
  } else {
    round.world.refit(limb.set, limb.shape);
    const stem = round.stems[limb.stem];
    Object.assign(stem, heft(stem));
    if (!round.top) weigh();
  }
  const pieceBody = moved.length ? lyingBody(upper, [piece, ...moved], [], simple) : limbBody(piece, frame, simple);
  if (moved.length || group) {
    pieceBody.spin.copy(body.spin);
    pieceBody.velocity.copy(body.velocity).add(body.spin.clone().cross(pieceBody.position.clone().sub(body.position)));
  }
  if (group) startSettling(pieceBody, group);
  if (isHeld) regrip();
  return remaining ? [remaining, pieceBody] : [pieceBody];
}

function breakBranchOnImpact({ tree, limb, axis, s, point, force, energy }) {
  const previous = round;
  round = tree;
  try {
    const part = limb.parts.find(piece => piece.axis === axis);
    if (!part) throw new Error('breakBranchOnImpact: ось отсутствует в ветви');
    const cut = Math.max(part.from, limb.root(axis));
    if (cut >= part.to || branchSection(axis, cut).r < FALL_BRANCH_MIN_RADIUS) return null;
    const contact = Math.max(s, Math.min(part.to, limb.root(axis) + 0.01));
    if (contact > part.to) return null;
    const compliance = limb.yielding(axis, contact);
    if (!(compliance > 0)) return null;
    const [existing, gravity] = pressing(limb);
    const inverse = limb.group.getWorldQuaternion(new THREE.Quaternion()).invert();
    const direction = force.clone().applyQuaternion(inverse).normalize();
    const application = limb.group.worldToLocal(point.clone());
    const ratio = magnitude => {
      const load = { axis, s: contact, f: direction.clone().multiplyScalar(magnitude), p: application };
      return limb.weakest([...existing, load], gravity, 0)?.ratio ?? 0;
    };
    let low = 0, high = 1;
    if (ratio(0) < 1) {
      let fractured = false;
      for (let attempt = 0; attempt < 64; attempt++) {
        if (ratio(high) >= 1) { fractured = true; break; }
        low = high;
        high *= 2;
      }
      if (!fractured) throw new Error(`breakBranchOnImpact: не удалось ограничить силу излома для оси ${axis.level}`);
      for (let attempt = 0; attempt < 40; attempt++) {
        const middle = (low + high) / 2;
        if (ratio(middle) >= 1) high = middle;
        else low = middle;
      }
    } else high = 0;
    const work = 0.5 * high ** 2 * compliance;
    if (!Number.isFinite(work)) throw new Error(`breakBranchOnImpact: некорректная работа излома ${work}`);
    if (energy < work) return null;
    sever(limb, axis, cut, null);
    return work;
  } finally {
    round = previous;
  }
}

// Отпиленная ветка — твёрдое тело: вес и инерция — по её древесине и листьям, форма — её капсулы.
// Падает оттуда, где была: frame — где ветка была в осях дерева.
function limbBody(limb, frame, simple = false) {
  const { mass, com, inertia } = limb.weight;
  const object = new THREE.Group();
  limb.group.position.copy(com).negate();
  limb.group.quaternion.identity();
  object.add(limb.group);
  round.root.add(object);
  const body = new Body(object, {
    mass, inertia, position: com.clone().applyMatrix4(frame), quaternion: new THREE.Quaternion().setFromRotationMatrix(frame),
    capsules: (simple && !engineeringEnabled ? coarseCapsules(limb) : limb.shape)
      .map((c) => ({ a: c.a.clone().sub(com), b: c.b.clone().sub(com), r: c.r, soft: simple && engineeringEnabled ? null : c.soft, src: { limb, capsule: c } })),
  });
  body.limb = limb;
  body.fallBranch = simple;
  round.world.add(body);
  return body;
}

// Дерево легло — дальше оно твёрдое тело, как отпил: ветки и комель упавшего верха (upper) ложатся на землю,
// на пень и друг на друга, а на чём оно легло, то его и держит. Что не держит, ломается (snapLimbs).
function lay(simple) {
  const limbs = [], logs = [];
  round.upper.traverse((o) => {
    if (o.userData.limb) limbs.push(o.userData.limb);
    if (o.userData.log) logs.push(o.userData.log);
  });
  for (const x of [...limbs, ...logs]) round.world.unfix(x.set);
  for (const log of logs) {
    if (simple) {
      const { volume, center } = log.measure(), mass = DENSITY * volume;
      const r2 = log.radius ** 2, side = mass * (3 * r2 + (log.ny * VOXEL) ** 2) / 12;
      log.heft = { mass, com: center, inertia: new THREE.Matrix3().set(side, 0, 0, 0, mass * r2 / 2, 0, 0, 0, side) };
    } else {
      const { volume, center, inertia } = log.form();
      log.heft = { mass: DENSITY * volume, com: center, inertia: inertia.multiplyScalar(DENSITY) };
    }
  }
  lyingBody(round.upper, limbs, logs, simple);
}

// Лежащее дерево — одно тело: вес, инерция и форма — по тому, где сейчас его ветки и комель. Комель из кубиков —
// капсулы по оси ствола радиусом в ствол, от торца (поджаты на радиус) до зоны, где начинаются капсулы ветки.
function lyingBody(upper, limbs, logs, simple = false) {
  const at = (o) => round.world.frame(o, new THREE.Matrix4());
  const turned = (inertia, m) => {
    const r = new THREE.Matrix3().setFromMatrix4(m);
    return r.clone().multiply(inertia).multiply(r.transpose());
  };
  const placed = limbs.map((limb) => ({ limb, m: at(limb.group), ...limb.weight })).filter((l) => l.mass > 0);
  if (!placed.length && !logs.length) {
    upper.removeFromParent();
    return null;
  }
  const m = at(upper);
  const { mass, com, inertia } = combine([
    ...placed.map((l) => ({ mass: l.mass, com: l.com.clone().applyMatrix4(l.m), inertia: turned(l.inertia, l.m) })),
    ...logs.map(({ heft: h }) => ({ mass: h.mass, com: h.com.clone().applyMatrix4(m), inertia: turned(h.inertia, m) })),
  ]);
  const capsules = placed.flatMap(({ limb, m: lm }) => (simple
    ? engineeringEnabled ? loadBearingCapsules(limb) : coarseCapsules(limb)
    : limb.shape).map((c) => ({
    a: c.a.clone().applyMatrix4(lm).sub(com), b: c.b.clone().applyMatrix4(lm).sub(com), r: c.r, soft: simple && engineeringEnabled ? null : c.soft, src: { limb, capsule: c },
  })));
  for (const log of logs) {
    if (log.heft.balls) {
      for (const { at, r } of log.heft.balls) {
        const p = at.clone().applyMatrix4(m).sub(com);
        capsules.push({ a: p, b: p, r, src: { log } });
      }
      continue;
    }
    for (const { limb } of placed) {
      const trunk = limb.parts.find((p) => p.axis.stem !== undefined)?.axis;
      const run = trunk?.points.filter((q) => q.p.y >= log.box.low.y + q.r && q.p.y <= ZONE_H) ?? [];
      for (let i = 4; i < run.length + 3; i += 4) {
        const p = run[i - 4], q = run[Math.min(i, run.length - 1)];
        if (p === q) break;
        capsules.push({ a: p.p.clone().applyMatrix4(m).sub(com), b: q.p.clone().applyMatrix4(m).sub(com), r: (p.r + q.r) / 2, src: { log } });
      }
    }
  }
  const object = new THREE.Group();
  object.position.copy(com);
  round.root.add(object);
  object.updateMatrixWorld();
  object.attach(upper);
  const body = new Body(object, { mass, inertia, position: com, quaternion: new THREE.Quaternion(), capsules });
  Object.assign(body, { upper, limbs: placed.map((l) => l.limb), logs });
  if (simple && engineeringEnabled) body.fallBranch = true;
  if (simple) {
    body.fixedPose = true;
    body.park();
  }
  round.world.add(body);
  return body;
}

// От лежащего дерева отпало что-то: тело то же, но с тем, что осталось, и движется оно, как двигалось.
function startSettling(body, group) {
  body.fixedPose = false;
  body.lockOnSleep = true;
  body.settlingGroup = group;
  group.add(body);
  body.wake();
}

function relay(old, group) {
  round.world.remove(old);
  round.root.attach(old.upper);
  old.object.removeFromParent();
  const simple = Boolean(old.fixedPose || old.fallBranch || old.lockOnSleep);
  const body = lyingBody(old.upper, old.limbs, old.logs, simple);
  if (!body) return null;
  body.velocity.copy(old.velocity);
  body.spin.copy(old.spin);
  if (group) {
    body.velocity.add(old.spin.clone().cross(body.position.clone().sub(old.position)));
    startSettling(body, group);
  }
  return body;
}

function eligibleFallenTrees() {
  if (!woodyard) return [];
  return findEligibleFallenTrees(trees, grasp);
}

function syncCleanupButton() {
  cleanupButton.hidden = eligibleFallenTrees().length === 0;
}

function cleanAllFallenTrees() {
  const targets = eligibleFallenTrees();
  if (!targets.length) {
    syncCleanupButton();
    return;
  }
  autoCleanFallenTrees(targets);
}

function cleanFallenTree(tree) {
  if (!eligibleFallenTrees().includes(tree)) {
    clearTimeout(resultTimer);
    resultEl.hidden = true;
    syncCleanupButton();
    return;
  }
  autoCleanFallenTrees([tree]);
}

function unfixHarvestSet(tree, set) {
  if (set && tree.world.sets.includes(set)) tree.world.unfix(set);
}

function captureHarvestFoliage(tree, limb) {
  const capture = yardCrowns?.capture ?? (fallStand?.artisticCrown?.(tree.slot) || fallStand?.compareCrowns
    ? fallStand.captureCrown : null);
  if (capture) limb.harvestFoliage = capture(limb);
  limb.harvested = true;
}

function createBurnBatch() {
  const object = new THREE.Group();
  scene.add(object);
  object.visible = false;
  return { object, items: [], mass: 0 };
}

function sendHarvestedBody(body, batch, forceFire) {
  if (!body.wood) classifyLimbBody(body);
  if (!Number.isFinite(body.harvestMass) || body.harvestMass <= 0)
    throw new Error(`sendHarvestedBody: некорректная масса ${body.harvestMass}`);
  if (!forceFire && body.wood.fitsPile) {
    woodyard.acceptLogIntoWoodpile(body, false);
    return;
  }
  batch.object.attach(body.object);
  batch.mass += body.harvestMass;
  batch.items.push({
    object: body.object,
    limb: body.limb,
    reach: body.reach,
    wood: { ...body.wood, mass: body.harvestMass },
  });
}

function harvestedLimbBody(tree, limb, frame) {
  const { mass, com } = limb.weight;
  const object = new THREE.Group();
  limb.group.position.copy(com).negate();
  limb.group.quaternion.identity();
  object.add(limb.group);
  object.position.copy(com).applyMatrix4(frame);
  object.quaternion.setFromRotationMatrix(frame);
  tree.root.add(object);
  const body = { object, limb, harvestMass: mass };
  classifyLimbBody(body);
  return body;
}

function harvestedVoxelBody(tree, part, frame) {
  const { volume, center } = part.measure();
  if (!(volume > 0)) throw new Error('harvestedVoxelBody: отделён пустой объём древесины');
  const mass = DENSITY * volume, object = new THREE.Group();
  part.group.position.set(0, part.floor * VOXEL, 0).sub(center);
  object.add(part.group);
  object.position.copy(center).applyMatrix4(frame);
  object.quaternion.setFromRotationMatrix(frame);
  tree.root.add(object);
  const body = { object, invMass: 1 / mass, harvestMass: mass };
  classifyLimbBody(body);
  return body;
}

function harvestLimb(tree, limb, frame, batch, discard) {
  unfixHarvestSet(tree, limb.set);
  const { logs, branches } = partitionAutoHarvestWithBudget(limb, discard);
  for (const branch of branches) {
    captureHarvestFoliage(tree, branch);
    sendHarvestedBody(harvestedLimbBody(tree, branch, frame), batch, true);
  }
  for (const log of logs) {
    captureHarvestFoliage(tree, log);
    sendHarvestedBody(harvestedLimbBody(tree, log, frame), batch, false);
  }
}

function harvestLog(tree, log, batch) {
  unfixHarvestSet(tree, log.set);
  const frame = tree.world.frame(log.group, new THREE.Matrix4())
    .multiply(new THREE.Matrix4().makeTranslation(0, -log.floor * VOXEL, 0));
  const layer = log.n * log.m;
  for (const [first, end] of occupiedAutoLogLayerRanges(log.data, layer)) {
    for (const [start, stop] of planAutoLogLayerRanges(first, end, VOXEL)) {
      const ids = [];
      for (let id = start * layer; id < stop * layer; id++) if (log.data[id]) ids.push(id);
      if (!ids.length) throw new Error(`harvestLog: пустой фрагмент слоёв ${start}–${stop}`);
      sendHarvestedBody(harvestedVoxelBody(tree, log.detach(ids), frame), batch, false);
    }
  }
  if (log.data.some(Boolean)) throw new Error('harvestLog: после разделения осталась древесина');
}

function removeHarvestSource(tree, body, batch, discard) {
  const limbs = new Set([...(body.limbs ?? []), ...(body.limb ? [body.limb] : [])]);
  for (const limb of limbs) {
    const frame = tree.world.frame(limb.group, new THREE.Matrix4());
    harvestLimb(tree, limb, frame, batch, discard);
  }
  const logs = new Set([...(body.logs ?? []), ...(body.voxels ? [body.voxels] : [])]);
  for (const log of logs) harvestLog(tree, log, batch);
}

function finishBurnBatch(batch) {
  if (batch.mass) {
    const queuedMass = batch.items.reduce((sum, item) => sum + item.wood.mass, 0);
    if (Math.abs(queuedMass - batch.mass) > Math.max(1e-6, batch.mass * 1e-7))
      throw new Error(`autoCleanFallenTrees: масса очереди ${queuedMass} не совпадает с массой партии ${batch.mass}`);
    woodyard.sendToCampfire({
      object: batch.object,
      items: batch.items,
      wood: { kind: 'branch', mass: batch.mass, title: 'Ветки и остатки кроны' },
    }, 'Ветки и остатки кроны отправлены в костёр');
  } else batch.object.removeFromParent();
}

function autoCleanFallenTrees(targets) {
  const eligible = eligibleFallenTrees();
  if (!Array.isArray(targets) || targets.some((tree) => !eligible.includes(tree)))
    throw new Error('autoCleanFallenTrees: переданы деревья, не готовые к уборке');
  const candidates = [...new Set(targets)];
  if (!candidates.length) throw new Error('autoCleanFallenTrees: нет готовых поваленных деревьев');
  if (!woodyard) throw new Error('autoCleanFallenTrees: в сцене не подключён хоздвор');
  if (saw?.tree && candidates.includes(saw.tree)) stepBack();
  if (grasp && candidates.includes(grasp.tree)) {
    const { tree, body } = grasp;
    grasp = null;
    tree.world.add(body);
    body.velocity.set(0, 0, 0);
    body.spin.set(0, 0, 0);
    body.wake();
  }
  const previous = round, batch = createBurnBatch();
  try {
    for (const tree of candidates) {
      round = tree;
      const limbs = tree.world.bodies.flatMap(body => [...new Set([...(body.limbs ?? []), ...(body.limb ? [body.limb] : [])])]);
      const limbMass = limbs.reduce((sum, limb) => sum + limb.weigh().mass, 0);
      const discard = limbs.length ? autoHarvestDiscardBudget(limbMass) : null;
      harvestFallenTreeBodies(tree, (sourceTree, body) => removeHarvestSource(sourceTree, body, batch, discard), disposeOwnedGeometry);
    }
  } finally {
    round = previous;
  }
  finishBurnBatch(batch);
  const { position, target } = woodyard.observationPoint();
  player.pos.copy(position);
  player.pos.y = ground(position.x, position.z);
  const direction = target.sub(player.pos);
  player.yaw = Math.atan2(-direction.x, -direction.z);
  player.pitch = 0;
  enterFirstPerson(enter, look, { x: position.x, z: position.z }, player.yaw, touch, !engineeringEnabled && !touch, false);
  fallStand?.onPlayerResume?.();
  resultEl.hidden = true;
  clearTimeout(resultTimer);
  frame(0);
  syncCleanupButton();
  notice(`Убрано поваленных деревьев: ${candidates.length}`);
}

// Нагрузки на ветку limb от касаний тела body — в осях ветки: { axis, s, f, p } — сила f, точка p на её линии
// и где по оси она приложена (s — у точки капсулы, ближайшей к линии силы).
function loadsOn(body, limb) {
  limb.group.updateWorldMatrix(true, false);
  const toLimb = limb.group.matrixWorld.clone().invert().multiply(body.object.matrixWorld);
  const turn = new THREE.Matrix3().setFromMatrix4(toLimb);
  const loads = [];
  for (const c of body.capsules) {
    if (c.src?.limb !== limb || c.force.lengthSq() < 1) continue;
    const f = c.force.clone().applyMatrix3(turn);
    const p = c.force.clone().cross(c.torque).divideScalar(c.force.lengthSq()).applyMatrix4(toLimb);
    const { a, b, axis, from, to } = c.src.capsule;
    loads.push({ axis, s: THREE.MathUtils.lerp(from, to, nearestOn(a, b, p, f)), f, p });
  }
  return loads;
}

// Где на отрезке a–b (доля его длины) ближайшая точка к прямой через p по d.
function nearestOn(a, b, p, d) {
  const u = b.clone().sub(a), w = a.clone().sub(p);
  const uu = u.dot(u), ud = u.dot(d), dd = d.dot(d), uw = u.dot(w), dw = d.dot(w);
  const den = uu * dd - ud * ud;
  return den > 1e-12 ? THREE.MathUtils.clamp((ud * dw - dd * uw) / den, 0, 1) : 0;
}

// Ускорение свободного падения в осях ветки — в точке p (в осях ветки). Если ветка в теле body, из него вычитаем
// ускорение тела в этой точке (принцип д'Аламбера): тело, которое дёргает рука или останавливает земля, давит
// на свои сечения и силой инерции. Иначе рука, разгоняя лёгкий кусок, ломала бы его, как будто держит его стена.
function gravityIn(limb, body) {
  limb.group.updateWorldMatrix(true, false);
  const toLimb = limb.group.matrixWorld.clone().invert(), turn = new THREE.Matrix3().setFromMatrix4(toLimb);
  const g = new THREE.Vector3(0, -G, 0).applyMatrix3(turn);
  if (!body) return () => g;
  const a = body.accel.clone().applyMatrix3(turn), alpha = body.turnAccel.clone().applyMatrix3(turn);
  const w = body.spin.clone().applyMatrix3(turn), com = body.object.getWorldPosition(new THREE.Vector3()).applyMatrix4(toLimb);
  const r = new THREE.Vector3(), out = new THREE.Vector3();
  return (p) => {
    r.copy(p).sub(com);
    return out.copy(g).sub(a).sub(r.clone().crossVectors(alpha, r)).sub(r.clone().crossVectors(w, r.clone().crossVectors(w, r)));
  };
}

// Ветка не держит то, что на неё давит, — ломается в самом нагруженном сечении или по пропилу (bear). У лежащего
// дерева и отпилов, пока они движутся: улёгшееся тело уже на чём-то держится. По перелому за кадр: после
// него тело ложится иначе.
function snapLimbs() {
  for (const body of round.world.bodies) {
    if (body.asleep || body.fallBranch) continue;
    for (const limb of body.limbs ?? (body.limb ? [body.limb] : [])) {
      const loads = loadsOn(body, limb), g = gravityIn(limb, body);
      if (limb.kerfs.some((kerf) => bear(limb, kerf, loads, g, AUTO_BREAK_MIN_LENGTH))) return;
      const worst = loads.length ? limb.weakest(loads, g, AUTO_BREAK_MIN_LENGTH) : null;
      if (!worst || worst.ratio < 1) continue;
      sever(limb, worst.axis, worst.s);
      crack(0.5);
      say('snap', 'Хрусть — ветку под деревом сломало');
      return;
    }
  }
}

// Ветви упавшего дерева, что ушли в землю, сломались там, где в неё упёрлись: что дальше — пропало под
// деревом. Ствол и вторые лидеры не ломаются: на них дерево и легло.
function crush(limb, deepOnly = false) {
  const frame = round.world.frame(limb.group, new THREE.Matrix4());
  const at = new THREE.Vector3();
  for (const { axis } of [...limb.parts]) {
    const part = limb.parts.find((p) => p.axis === axis);
    if (!part || axis.level === 0) continue;
    const buried = (p, depth = 0) => at.copy(p.p).applyMatrix4(frame).y - round.world.floor(at) < p.r - depth;
    const points = deepOnly
      ? [pointAt(axis, part.from), ...axis.points.filter((p) => p.s > part.from && p.s < part.to), pointAt(axis, part.to)]
      : axis.points.filter((p) => p.s >= part.from && p.s <= part.to);
    if (deepOnly && !points.some((p) => buried(p, CRUSH_DEPTH))) continue;
    const q = points.find((p) => buried(p));
    if (q) limb.split(axis, q.s).kerfs.forEach((k) => k.mark.geometry.dispose());
  }
  limb.dress();
}

function land(simple = false) {
  round.done = true;
  if (!simple) fallStand?.onImpact(null);
  if (!simple || engineeringEnabled) {
    const lying = [];
    round.upper.traverse((o) => { if (o.userData.limb) lying.push(o.userData.limb); });
    lying.forEach((limb) => crush(limb, simple));
  }
  lay(simple);
  fallStand?.onLand();
  fallObserver?.land(round, performance.now());
  // Ствол лёг — его пропилы в пне разжались: брошенные в них пилы свободны.
  const freed = kit.filter((item) => item.tree === round && item.stuck && !item.kerf && fallen(round, stemOf(item.cut)));
  freed.forEach((item) => { item.stuck = false; });
  // Пришибло, если стоял там, куда лёг ствол: впереди оси по линии падения и не дальше метра вбок.
  const { u: f, pivot, len } = round.fall;
  const at = local(player.pos);
  const dx = at.x - pivot.position.x;
  const dz = at.z - pivot.position.z;
  const along = dx * f.x + dz * f.z;
  const squashed = playerSquashed(screenMode, playing, along, len, dx * f.z - dz * f.x);

  const saws = freed.length ? [`Пропил разжался — ${freed.length > 1 ? 'пилы в пне свободны' : 'пила в пне свободна'}, забери`] : [];
  // У двойного дерева мог упасть один ствол: второй стоит на пне, его валят заново.
  const rest = round.standing & ~round.body;
  const notes = [...saws, ...(rest ? ['Второй ствол ещё стоит'] : [])];
  if (squashed) showResult('ПРИШИБЛО', ['Не стой на линии падения', ...notes]);
  else showResult('ДЕРЕВО ЛЕГЛО', notes);
  if (rest) {
    round.voxels.restand();
    standUp(rest);
  }
  syncCleanupButton();
}

// Пилить можно стоящее дерево и всё, что осталось, когда оно легло: пень, отщеп, спинку. Раунд кончается только по R.
const canSaw = () => !round.top || round.done;

function showResult(title, notes) {
  say('result', `${title} ${notes.join('. ')}`);
  if (!playing) return;
  clearTimeout(resultTimer);
  resultEl.innerHTML = `${title}${notes.map((n) => `<small>${n}</small>`).join('')}<small>R — новые клёны</small>`;
  resultEl.hidden = false;
  // Итог висит недолго и остаётся в журнале: дальше можно кромсать пень, пока не нажмёшь R.
  resultTimer = setTimeout(() => { resultEl.hidden = true; }, RESULT_SHOWN);
}

// Ближайшее к игроку дерево по горизонтали.
function nearest() {
  const away = (t) => Math.hypot(t.base.x - player.pos.x, t.base.z - player.pos.z);
  return trees.reduce((a, b) => (away(a) <= away(b) ? a : b));
}

// Земля под игроком задаёт высоту, на которой его тело может встретить стоящий ствол, пень или костёр.
function canStand(x, z) {
  if (!walkable(x, z)) return false;
  if (woodyard && !woodyard.canWalk(x, z)) return false;
  const floor = ground(x, z);
  for (const { base, shape, stumps } of trees) {
    if (blocksStandingTrunk(shape, x - base.x, z - base.z, floor - base.y, player.eye, BODY_RADIUS, ZONE_H, stumps)) return false;
  }
  return true;
}

function movePlayer(dx, dz) {
  if (engineeringEnabled && Math.hypot(dx, dz) > 0.2) {
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.2);
    for (let i = 0; i < steps; i++) movePlayer(dx / steps, dz / steps);
    return;
  }
  const { x, z } = player.pos;
  // У стены, ствола или кромки воды можно скользить вдоль препятствия.
  if (canStand(x + dx, z + dz)) player.pos.set(x + dx, 0, z + dz);
  else if (dx && canStand(x + dx, z)) player.pos.x += dx;
  else if (dz && canStand(x, z + dz)) player.pos.z += dz;
  // Поленница и костёр — твёрдые границы: если шаг всё же ввёл тело в рамку, общая проверка хоздвора
  // выталкивает наружу кратчайшей стороной (campfire.js: clampPlayer, она же blocksYard в canStand).
  if (woodyard) woodyard.clampPlayer(player.pos);
  player.pos.y = ground(player.pos.x, player.pos.z);
}

function stepBack() {
  releaseSaw();
  if (saw.pinched) leaveSaw();
  saw.chewed = false;
  unsay('chew');
  dropSaw();
}

function trunkCut(tree,stemIndex,y,azimuth,tilt) {
  const stem = tree.shape.stems[stemIndex];
  if (!stem) throw new Error(`setEngineeringCut: нет ствола с индексом ${stemIndex}`);
  const outward = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
  const point = trunkSurfacePoint(stem, y, azimuth);
  const edge = new THREE.Vector3(point.x, point.y, point.z);
  const side = new THREE.Vector3().crossVectors(UP, outward);
  // Положительный угол на панели означает вход сверху вниз.
  const radians = THREE.MathUtils.degToRad(-tilt);
  const along = outward.clone().negate().multiplyScalar(Math.cos(radians)).addScaledVector(UP, Math.sin(radians));
  const normal = new THREE.Vector3().crossVectors(side, along);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, normal));
  // Выше развилки длинная шина может пройти через оба ствола. Выбран только один.
  const stemMask = y >= tree.shape.fork ? 1 << stemIndex : 0;
  const cut = { tree, stemIndex, stemMask, contact: edge.clone(), origin: edge.clone(), edge: edge.clone(), q, depth: 0, under: false };
  lockBarLength(cut);
  positionTrunkCut(cut);
  return cut;
}

function positionBranchCut(cut) {
  const { kerf, contact } = cut;
  cut.edge.copy(contact);
  const { side, along } = basis(cut);
  const [ex, ey] = kerf.flat(contact), [sx, sy] = kerf.flat(side, true), [ax, ay] = kerf.flat(along, true);
  let low = 0, high = 0, first = 0;
  for (const [x, y] of kerf.outline) {
    const dx = x - ex, dy = y - ey, w = dx * sx + dy * sy;
    low = Math.min(low, w);
    high = Math.max(high, w);
    first = Math.min(first, dx * ax + dy * ay);
  }
  cut.edge.addScaledVector(side, (low + high) / 2).addScaledVector(along, first);
  cut.origin.copy(cut.edge);
}

function positionTrunkCut(cut) {
  const { tree, stemIndex, contact } = cut;
  cut.edge.copy(contact);
  const { side, along, normal } = basis(cut), y = contact.y, height = tree.plain.height;
  const maxTilt = engineeringEnabled ? THREE.MathUtils.degToRad(45) : MAX_TILT;
  cut.edge.addScaledVector(side, trunkBarOffset(tree.shape, stemIndex, y, height, maxTilt, VOXEL, cut.edge, side));
  cut.edge.addScaledVector(along, trunkBarBounds(tree.shape, stemIndex, y, height, VOXEL, cut.edge, along, normal)?.first ?? 0);
  cut.origin.copy(cut.edge);
}

// Тонкая опора теряет целый ряд волокон за долю секунды. Плавно уменьшаем
// подачу по радиусу ствола и нагрузке на недопил, не меняя момент разрушения.
function trunkFeed(cut) {
  if (!engineeringEnabled || cut.stemIndex === undefined || cut.kerf || !(round.standing & (1 << cut.stemIndex))) return 1;
  const radius = round.shape.stems[cut.stemIndex].radius;
  const slim = 1 - THREE.MathUtils.smoothstep(radius, .07, .18);
  const stress = round.body & (1 << cut.stemIndex) ? round.lean?.load ?? 0 : 0;
  const settled = THREE.MathUtils.smoothstep(cut.depth, VOXEL, 4 * VOXEL);
  const load = THREE.MathUtils.smoothstep(stress, .2, .72);
  return 1 - slim * (.52 + .39 * load - .31 * settled);
}

function update(dt) {
  if (!saw && !engineeringCutComplete) round = climbing?.tree ?? nearest();
  const forward = forwardOf(player.yaw);
  const right = new THREE.Vector3(-forward.z, 0, forward.x);

  const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
  // Ходить можно, только пока пила не приставлена к стволу и камера не летает.
  const input = walkInput(keys, stick);
  const move = new THREE.Vector3();
  if (!climbing && mode === 'free' && !fly && input.ahead > 0 && !saw && !grasp) mountLadder();
  if (climbing && !fly) {
    if (!saw) climb(input, dt);
  } else if (mode === 'free' && !fly) move.addScaledVector(forward, input.ahead).addScaledVector(right, input.side);
  const moving = move.lengthSq() > 0;
  const speed = moving ? move.length() * walkSpeed(player, keys) * haulSpeed(grasp?.body.wood) : 0;
  if (moving) {
    const step = move.normalize().multiplyScalar(speed * dt);
    movePlayer(step.x, step.z);
  }
  stepEyes(player, right, speed, dt);
  carryLadder();
  // Шаг назад от приставленной пилы — уходишь от пропила. Зажатая пила остаётся в стволе, руки свободны.
  if (!engineeringEnabled && saw && !fly && input.ahead < -0.2) stepBack();

  const candidate = mode === 'free' && !fly && kit[held].bar && !(engineeringEnabled && !saw) ? sawAt(forward) : null;
  if (cutAfter && performance.now() >= cutAfter && mode === 'aim' && trigger) startCut();
  showKit();

  if (mode === 'cut' && !saw.fallenBranchCut && saw.limb && saw.kerf.closed.length
    && saw.kerf.onBlade(saw.kerf.closed, basis(saw), barL(saw), BAR_W)) stopCrosscut();
  const feed = engineeringControl ? (mode === 'cut' ? engineeringControl.advance(dt) : 0) : 1;
  if (mode === 'cut' && feed) {
    const cut = saw, { kerf, limb } = cut;
    if (!kerf && !round.cuts.includes(cut)) round.cuts.push(cut);
    if (limb && !limb.kerfs.includes(kerf)) {
      limb.kerfs.push(kerf);
      limb.group.add(kerf.mark);
    }
    // Цепь режет кромкой: выпиливаем полосу, которую кромка прошла за кадр. Дальше, чем пускает корпус, не идёт.
    const rate = SAW_SPEED * feed * (saw.narrow ? 0.4 : 1) * trunkFeed(cut);
    const reach = Math.min(rate * dt, ahead(saw));
    let step = Math.max(0, Math.min(reach, bodyRoom(saw, reach, woodOf(saw))));
    // Нажим изменяет направление внутри прежней плоскости. Один проход bite
    // обрабатывает и поворот, и подачу, включая первое критическое сечение.
    const orientation = engineeringControl ? Math.sign(inWorld(cut).side.dot(right)) : 0;
    if (!cut.fallenWoodCut && engineeringControl && step && (engineeringControl.bias || cut.pressureAngle)) {
      const current = cut.pressureAngle ?? 0;
      const side = engineeringControl.bias * orientation;
      const delta = engineeringControl.pressureTurn(current, side, step, barL(cut), VOXEL);
      if (delta) {
        const q = cut.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(TURN, delta));
        const room = bodyRoom({ ...cut, q }, step, woodOf(cut));
        if (room >= step && (kerf || aimable(q))) {
          cut.q.copy(q);
          cut.pressureAngle = current + delta;
          step = Math.min(step, ahead(cut));
        }
      }
    }
    saw.blocked = !engineeringEnabled && step < reach;
    if (saw.blocked) say('body', 'Пила упёрлась корпусом в древесину. Смени сторону реза или поверни пилу');
    else unsay('body');
    const oldDepth = cut.depth;
    cut.edge.addScaledVector(basis(cut).along, step);
    cut.depth += step;
    // Весь ряд кубиков может исчезнуть за один кадр. Распределяем выход
    // его щепок на время прохода ряда, не откладывая расчёт прочности.
    const chipTime = engineeringControl ? (kerf?.cell ?? VOXEL) / rate : 0;
    const critical = bite(-step - VOXEL, step, oldDepth, chipTime);
    engineeringControl?.move(dt, feed, cut.fallenWoodCut ? 0 : orientation * (cut.pressureAngle ?? 0), step);
    if (critical?.slide) startSlide(critical.slide);
    else if (critical) startFall(critical.lean, critical.hinge);
    else if (cut.log) {
      if (kerf.through) {
        splitLog(cut.log, kerf.row, kerf.stem);
        if (cut.fallenWoodCut) {
          cut.separated = true;
          engineeringCutComplete = true;
        }
        crack(0.3);
      }
    } else if (limb) {
      if (kerf.through) {
        part(limb, kerf);
        crack(0.3);
      } else if (!cut.fallenBranchCut && (!engineeringEnabled || !bodyOf(limb))) bear(limb, kerf, ...pressing(limb), 0);
    } else round.voxels.remesh();
  }
  if (saw?.loose) rest(saw);
  if (grasp) carry(dt);
  updateTrees(dt);
  showWinchControl();
  hudEl.classList.toggle('winch-aim', Boolean(kit[held].winch && !winch.tree && !fly));
  winch?.showTarget(kit[held].winch && !winch.tree && !fly ? winchTarget() : null);

  const shown = saw ?? candidate;
  if (touch && !engineeringEnabled) {
    touchSaw.hidden = Boolean(fly);
    const reverse = canReverseCut();
    const isTrigger = Boolean(kit[held].bar) && !reverse;
    let label = reverse ? 'С другой стороны' : isTrigger ? (shown ? 'Пилить' : 'Газ') : (grasp ? 'Бросить' : 'Взять');
    if (kit[held].winch) label = winchActionLabel();
    else if (held === 2 && winchNearby()) label = 'Забрать лебёдку';
    else if (kit[held].ladder) label = ladderPreview ? 'Поставить лестницу' : 'Примерить лестницу';
    else if (!kit[held].bar && climbing) label = 'Спуститься';
    else if (!kit[held].bar && ladderNearby()) label = ladderTargeted() ? 'Убрать лестницу' : 'Подняться';
    showAction(touchSaw, label, isTrigger, trigger);
  }
  aimPlane.visible = !engineeringEnabled && !fly && Boolean(shown) && mode !== 'cut';
  if (aimPlane.visible) {
    const r = shown.kerf?.r ?? shown.tree.shape.radius;
    const plane = place(shown, r);
    aimPlane.position.copy(plane.position);
    aimPlane.quaternion.copy(plane.quaternion);
    aimPlane.scale.set(barL(shown), (shown.under ? -2 : 2) * r, 1);
  }

  if (saw?.limb) saw.warningTime = saw.narrow || saw.branchStopped ? (saw.warningTime ?? 0) + dt : 0;
  const message = hint();
  if (hintEl.textContent !== message) hintEl.textContent = message;
  depthEl.style.visibility = saw ? 'visible' : 'hidden';
  if (saw) {
    const span=saw.depth+ahead(saw);
    saw.depthPercent=span ? 100*saw.depth/span : 0;
    depthFillEl.style.width=`${saw.depthPercent}%`;
  }

  gapEl.hidden = round.gap === null || round.top;
  if (!gapEl.hidden) {
    const mm = round.gap;
    gapEl.textContent = `Щель ${mm.toFixed(0)} мм${mm < 9 ? ' — сужается' : mm > 11 ? ' — расширяется' : ''}`;
  }
  if (shown) {
    // При первом наведении шина сразу совпадает с разметкой, в том числе у лежащей ветки.
    const preview = engineeringControl?.preview;
    // На оседающем теле камера и пила должны следовать за одной и той же точкой в одном кадре.
    if (preview || !sawModel.visible || !saw || saw.fallenWoodCut) {
      const at = preview ? place(trunkCut(round,preview.stemIndex,preview.y,preview.azimuth,preview.tilt),-.06) : place(shown);
      sawModel.position.copy(at.position);
      sawModel.quaternion.copy(at.quaternion);
    } else {
      const shake = new THREE.Vector3();
      if (mode === 'cut' && feed) shake.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(engineeringControl ? .0015 * feed : .006);
      moveSaw(saw, shake, dt);
    }
  }
  lamp(sawModel, !!saw && (saw.branchStopped || saw.narrow || saw.pinched || round.squeeze));
  runChain(sawModel, trigger, Boolean(!feed || saw?.branchStopped || saw?.pinched || (saw?.chewed && mode === 'aim')), dt, feed);

  if (fly) flyCamera(dt, shift);
  else frame(dt);

  updateSawVisibility(shown);
  // При переноске предметов в режиме рук предмет парит перед игроком (без прыгающих 3D-рук в кадре)
  arms.group.visible = false;
  if (woodyard?.pad) {
    if (grasp) {
      const zone = woodyard.dropZoneAt(grasp.worldPos);
      woodyard.pad.mat.color.setHex(zone === 'paving' ? 0xc2d8b8 : 0xe8e2d4);
    } else {
      woodyard.pad.mat.color.setHex(0xffffff);
    }
  }
}

// Наведение показывает модель, но ещё не создаёт пропил и не ограничивает ходьбу.
function updateSawVisibility(target = saw) {
  sawModel.visible = playing && !fly && Boolean(target) && Boolean(kit[held].bar);
  const hidden = !playing || Boolean(fly || target) || !kit[held].bar;
  if (hidden && !heldSawEl.hidden) heldSawMotion?.stop();
  heldSawEl.hidden = hidden;
  if (!hidden) heldSawMotion?.setThrottle(trigger);
}

// Все деревья продолжают падать, а куски — двигаться, когда игрок переключается в облёт.
function updateTrees(dt) {
  chips.step(dt, ground);
  woodyard?.tick(dt);
  const here = round;
  for (const tree of trees) {
    round = tree;
    round.gap = null;
    round.squeeze = false;
    if (tree !== here && tree.voxels instanceof TrunkVoxels && tree.voxels.version === 0) uncarve(tree);
    if (!engineeringEnabled && !fallStand?.compareCrowns && !yardCrowns) regroup(tree);
    if (!round.top) stand(dt);
    else if (round.slide) slideTop(dt);
    if (round.fall && !round.done) {
      if (round.fall.motion.step(dt)) land(true);
    }
    // Уложенные анимацией сучья уже в покое. Обычные отпилы и пропилы по-прежнему
    // чувствуют движение своих опор, в том числе пока их дерево ещё стоит.
    if (tree.world.bodies.some(b => !b.asleep || !(b.fixedPose || b.fallBranch))) {
      tree.world.step(dt);
      snapLimbs();
    }
  }
  round = here;
  fallLeaves.tick(dt);
  updateStillLeaves();
}

// Камера по ракурсу shot. Сменился ракурс, или пилу приставили, или отошли — камера не прыгает,
// а за SWAP секунд переезжает из того места, где была.
let shot = screenMode === 'game' ? 0 : SHOTS.findIndex((s) => s.name === recall('shot', SHOTS.map((s) => s.name)));
const swap = { kind: '', t: 1, position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
function frame(dt) {
  if (engineeringEnabled) { eyeCamera(camera, player); return; }
  const { low, back } = SHOTS[shot];
  const kind = `${shot} ${!!saw}`;
  if (kind !== swap.kind) {
    swap.kind = kind;
    swap.t = 0;
    swap.position.copy(camera.position);
    swap.quaternion.copy(camera.quaternion);
  }
  eyeCamera(camera, player);
  if (saw && (low || back)) {
    // Смотрим между лампой и пропилом: в кадре и шина в древесине, и корпус с лампой.
    const lit = sawModel.getObjectByName('lamp').getWorldPosition(new THREE.Vector3());
    const b = inWorld(saw);
    const focus = b.origin.add(lit).multiplyScalar(0.5);
    if (low) camera.position.y = Math.min(player.pos.y + player.eye, focus.y + low);
    else camera.position.copy(focus).addScaledVector(b.along, -back).addScaledVector(b.side, -back / 3).addScaledVector(UP, back / 2);
    camera.lookAt(focus);
  } else if (back) {
    camera.translateZ(back);
  }
  if (swap.t < 1) {
    swap.t = Math.min(1, swap.t + dt / SWAP);
    const k = THREE.MathUtils.smoothstep(swap.t, 0, 1);
    camera.position.lerpVectors(swap.position, camera.position, k);
    camera.quaternion.slerpQuaternions(swap.quaternion, camera.quaternion, k);
  }
}

// Летающая камера: куда смотришь, туда и летишь; Space — вверх, C — вниз, Shift — ещё медленнее.
function flyCamera(dt, shift) {
  const look = new THREE.Vector3(-Math.sin(fly.yaw) * Math.cos(fly.pitch), Math.sin(fly.pitch), -Math.cos(fly.yaw) * Math.cos(fly.pitch));
  const right = new THREE.Vector3(-look.z, 0, look.x).normalize();
  const move = new THREE.Vector3();
  if (keys.has('KeyW')) move.add(look);
  if (keys.has('KeyS')) move.sub(look);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (keys.has('Space')) move.y += 1;
  if (keys.has('KeyC')) move.y -= 1;
  if (move.lengthSq()) fly.pos.addScaledVector(move.normalize(), FLY_SPEED * (shift ? FINE : 1) * dt);
  const off = local(fly.pos).setY(0);
  if (off.length() > FLY_R) fly.pos.sub(off).addScaledVector(off, FLY_R / off.length());
  fly.pos.y = THREE.MathUtils.clamp(fly.pos.y, ground(fly.pos.x, fly.pos.z) + 0.02, round.base.y + ZONE_H + 1);
  camera.position.copy(fly.pos);
  camera.rotation.set(fly.pitch, fly.yaw, 0);
}

function setFlying(on) {
  fly = on ? { pos: camera.position.clone(), yaw: player.yaw, pitch: player.pitch } : null;
  if (on) releaseSaw();
  camera.near = on ? FLY_NEAR : NEAR;
  camera.updateProjectionMatrix();
}

// Повернуть пилу вокруг её оси axis (TURN, TILT или ROLL) на angle. Пила поворачивается вокруг
// кромки. В плоскости полотна — свободно: конец шины, что идёт в древесину, выбирает бегущая цепь.
// Пропил ветки всегда поперёк неё: у ветки пилу крутят только в плоскости полотна.
// Из плоскости шина упирается в стенки щели: едва вошла — крути как хочешь, вошла целиком — чуть-чуть.
// На ходу из плоскости не повернуть: иначе бегущая цепь шаг за шагом расширяет щель под новый угол
// и закручивает пропил винтом. Зажатую шину не повернуть никак.
// Возвращает выполненную долю поворота: стенки могут остановить его на промежуточном шаге.
function steer(axis, angle) {
  if (saw.fallenWoodCut || saw.pinched || ((mode === 'cut' || saw.kerf) && axis !== TURN)) return 0;
  // Шагами, чтобы конец шины за шаг сдвигался не больше чем на полкубика: так цепь не оставит
  // недопиленных клиньев, а шина не проскочит сквозь стенку щели.
  const steps = saw.depth > 0 ? Math.ceil((Math.abs(angle) * barL(saw)) / VOXEL) : 1;
  for (let i = 0; i < steps; i++) {
    const q = saw.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle / steps));
    saw.stuck = (!saw.kerf && (!aimable(q) || !fitsKerf(q))) || (saw.depth > 0 && bodyRoom({ ...saw, q }, 0, woodOf(saw)) < 0);
    if (saw.stuck) return i / steps;
    saw.q.copy(q);
    saw.blocked = false;
    if (mode === 'cut') bite(-VOXEL);
  }
  // Мышь шлёт сотни событий в секунду, а кромку на кору кладём раз за кадр (rest в update).
  if (!saw.depth) saw.loose = true;
  return 1;
}

// Пила ещё не в древесине: повёрнутая кромка не может войти в ствол (ветку) сама и не висит в воздухе,
// а ложится на кору — туда, где первой её коснётся, если подвести её по ходу пилы.
function rest(cut) {
  cut.loose = false;
  const { along, side, normal } = basis(cut);
  let start = Infinity;
  if (cut.pivot) {
    // Один центр вращения на весь подвод. Оба сдвига лежат в выбранной плоскости.
    const { pivot, tree } = cut;
    const bounds = trunkBarBounds(tree.shape, null, pivot.y, tree.plain.height, VOXEL,
      pivot, along, normal);
    cut.edge.copy(pivot);
    if (bounds) {
      cut.edge.addScaledVector(side, bounds.center + cut.shift);
      start = REACH + bounds.first;
    }
    cut.origin.copy(cut.edge);
  }
  const from = cut.edge.clone().addScaledVector(along, -REACH);
  const wood = woodOf(cut);
  const hit = wood.band(from, along, side, 2 * REACH, barL(cut) / 2);
  if (hit) {
    const touch = Math.min(start, hit.enter, bodyRoom({ ...cut, edge: from }, hit.enter, wood));
    cut.origin.copy(cut.edge.copy(from.addScaledVector(along, touch)));
  }
}

// Полотно не круче MAX_TILT к горизонту (иначе пропил выйдет дырявым, см. carve)
// и смотрит не дальше MAX_TURN от взгляда.
function aimable(q) {
  const { along, normal } = basis({ q });
  return normal.y >= Math.cos(MAX_TILT) && Math.abs(angleDiff(yawOf(along), player.yaw)) <= MAX_TURN;
}

// Точки шины, что сейчас в щели, после поворота q должны в ней и остаться. Стенки щели — по бокам
// полотна, поэтому в счёт идёт только сдвиг поперёк него: вдоль полотна шина скользит или режет.
// Цепь шире шины, и шина болтается в щели: точка в щели, пока до выпиленного кубика поперёк
// полотна не дальше PLAY. Полосу у кромки не проверяем: там сама цепь.
function fitsKerf(q) {
  const now = basis(saw), next = basis({ edge: saw.edge, q });
  const n = now.normal, v = round.voxels;
  const p = new THREE.Vector3(), moved = new THREE.Vector3(), probe = new THREE.Vector3();
  const at = (b, s, w, out) => out.copy(b.origin).addScaledVector(b.along, s).addScaledVector(b.side, w);
  const inKerf = (x) => !v.solid(x) || !v.solid(probe.copy(x).addScaledVector(n, PLAY))
    || !v.solid(probe.copy(x).addScaledVector(n, -PLAY));
  for (let s = -VOXEL; s >= -BAR_W; s -= VOXEL / 2) {
    for (let w = -barL(saw) / 2; w <= barL(saw) / 2; w += VOXEL / 2) {
      if (!inKerf(at(now, s, w, p))) continue;
      const off = at(next, s, w, moved).sub(p).dot(n);
      if (!inKerf(p.addScaledVector(n, off))) return false;
    }
  }
  return true;
}

// На экране — движение дерева, итог и причина остановки пилы. Остальное — в журнале (L).
function hint() {
  if (round.slide) return screenMode === 'game' ? 'Ствол съезжает' : 'Съезжает! Отойди!';
  if (round.fall && !round.done) return screenMode === 'game' ? 'Дерево падает' : 'Падает! Беги!';
  if (fly) return 'Осмотр · I — вернуться';
  if (saw?.branchStopped && saw.warningTime < 0.55) return 'Щель сужается, зажимает шину';
  if (saw?.branchStopped) return 'Дальше не идёт, зажимает. Пили с другой стороны' + (PHONE ? ' или потяни круг назад' : ' (U) или вынь пилу (S)');
  if (saw?.narrow && !saw.pinched) return 'Щель сужается, начинает зажимать шину';
  if (performance.now() < noted.until) return noted.text;
  if (saw?.pinched) return 'Зажало · оставь пилу в стволе (S)';
  if (saw?.chewed && mode === 'aim') return 'Пилу зажёвывает · вынь её (S) или нажми снова';
  if (saw?.blocked) return 'Упёрлась корпусом · поверни пилу или вынь (S)';
  if (kit[held].winch) {
    if (!winch.tree) return 'Наведи на ствол · отметь точку привязки и нажми действие';
    if (winchTreeNearby()) return 'Рядом с деревом · нажми действие, чтобы отвязать трос';
    if (winch.staked) return 'Лебёдка на колу · руки — забрать её';
    return 'Отойди от дерева · нажми действие, чтобы вбить кол';
  }
  if (held === 2 && winchNearby()) return 'Лебёдка рядом · нажми действие, чтобы забрать';
  if (sawless()) return 'Обе пилы застряли · R — новые клёны';
  if (climbing) return 'W/S — подниматься/спускаться · у земли — сойти';
  if (kit[held].ladder) return ladderPreview
    ? 'Лестница примерена к стволу · ЛКМ — оставить'
    : 'Подойди к дереву, чтобы примерить лестницу';
  if (ladderNearby() && held === 2) return ladderTargeted()
    ? 'ЛКМ — убрать лестницу в инвентарь · W — подняться'
    : 'Подойди к лестнице и нажми W, чтобы подняться';
  const near = kit.findIndex((item) => item.left && !item.stuck && item.left.getWorldPosition(new THREE.Vector3()).distanceTo(eyeOf()) <= TAKE);
  if (near >= 0) return `${kit[near].name} рядом · ${near + 1} — взять`;
  if (kit[held].bar) return '';
  if (grasp) {
    const zone = woodyard?.dropZoneAt(grasp.worldPos);
    const rolling = grasp.body.wood?.canRoll;
    if (zone === 'embers') return 'ЛКМ — бросить в угли (сгорит целиком)';
    if (zone === 'paving') return grasp.toPile ? (rolling ? 'ЛКМ — закатить в поленницу' : 'ЛКМ — уложить в поленницу') : 'ЛКМ — отправить в костёр';
    const action = rolling ? 'Катишь' : grasp.body.wood.canDrag ? 'Тащишь по земле' : 'Несёшь';
    return `${action} · ${grasp.body.wood.title} · отпустить`;
  }
  // В инженерном дворе доступность и подсказку определяет выбранная отметка.
  if (engineeringEnabled) return '';
  const got = reachable(eyeOf(), lookOf());
  if (!got) return '';
  return got.body.wood?.tooHeavy
    ? `${got.body.wood.title} — ${got.body.wood.verdict}`
    : `${got.body.wood.title} · ${got.body.wood.canRoll ? 'Катить' : got.body.wood.canDrag ? 'Тащить' : 'Взять'}`;
}

// Захват мыши может не дать браузер (например, без жеста пользователя); игра от этого не ломается.
function lockPointer() {
  canvas.requestPointerLock?.()?.catch(() => {});
}

addEventListener('keydown', (e) => {
  if (!playing || fallObserver?.active || e.code === 'KeyF') return;
  if (engineeringEnabled && (saw || !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(e.code))) return;
  if (e.target === touchSaw && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    if (!e.repeat) pressSaw();
    return;
  }
  if (!e.repeat) note(e.code);
  keys.add(e.code);
  if (e.code === 'KeyR' && !e.repeat && !fallStand) regrow();
  if (e.code === 'KeyP' && !e.repeat) {
    const reported = round;
    tell().then((ok) => {
      if (!playing || reported !== round) return;
      unsay('seen');
      say('seen', ok ? 'Отчёт отправлен — спасибо!' : 'Отчёт не ушёл: игра открыта не в артефакте или без доступа к базе');
    });
  }
  if (e.code === 'Minus' || e.code === 'Equal') {
    fov = THREE.MathUtils.clamp(fov + (e.code === 'Minus' ? -5 : 5), FOV_MIN, FOV_MAX);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    try { localStorage.setItem('fov', fov); } catch {}
    unsay('fov');
    say('fov', `Угол обзора ${fov}°`);
  }
  if (screenMode === 'fly' && e.code === 'KeyI' && !e.repeat) setFlying(!fly);
  if (fly) return;
  if (e.code === 'KeyT' && !e.repeat) {
    tensionWinch();
    return;
  }
  if (e.repeat && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyQ', 'KeyE'].includes(e.code)) return;
  if (e.code === 'KeyE' && !e.repeat && mode === 'free') {
    if (climbing) leaveLadder();
    else mountLadder();
    return;
  }
  // Отход от пропила — разовое действие. Даже нажатие короче кадра должно отпустить пилу.
  if (e.code === 'KeyS' && saw) stepBack();
  if (e.code === 'KeyC') player.crouch = !player.crouch;
  if (e.code === 'KeyL') hudEl.classList.toggle('details');
  // Цифры — взять вещь из инвентаря.
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit) take(Number(digit[1]) - 1);
  // V — другая модель пилы у пропила.
  if (e.code === 'KeyV' && kit[held].bar) {
    const item = kit[held];
    item.pack = PACKS[(PACKS.indexOf(item.pack) + 1) % PACKS.length];
    dressSaw(sawModel, item.pack, saw?.barLength ?? item.bar);
    keep(held ? 'pack-short' : 'pack-long', item.pack);
  }
  if (e.code === 'KeyU' && !e.repeat) changeCutSide();
  if (screenMode === 'fly' && e.code === 'KeyK') {
    shot = (shot + 1) % SHOTS.length;
    keep('shot', SHOTS[shot].name);
    unsay('shot');
    say('shot', `Камера: ${SHOTS[shot].name}`);
  }
  // Стрелки и Q/E — пила поворачивается на полградуса за нажатие.
  const keySteer = {
    ArrowLeft: [TURN, STEP], ArrowRight: [TURN, -STEP], ArrowUp: [TILT, STEP], ArrowDown: [TILT, -STEP],
    KeyQ: [ROLL, -STEP], KeyE: [ROLL, STEP],
  };
  if (keySteer[e.code] && mode !== 'free') steer(...keySteer[e.code]);
});
addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.target === touchSaw && (e.code === 'Space' || e.code === 'Enter')) releaseSaw();
});
touchSaw.addEventListener('blur', releaseSaw);
addEventListener('blur', () => {
  heldSawMotion?.stop();
  keys.clear();
  releaseSaw();
});

function canReverseCut() {
  return saw?.kerf && (saw.branchStopped || saw.blocked || saw.pinched);
}

function changeCutSide() {
  under = !under;
  if (saw?.kerf) {
    if (saw.pinched) {
      const spare = kit.findIndex(item => item.bar && !item.left && item !== kit[held]);
      if (leaveSaw()) return;
      if (spare < 0) { dropSaw(); return; }
      arm(spare);
    }
    releaseSaw();
    saw = mount(saw, eyeOf(), forwardOf(player.yaw));
  }
  unsay('under');
  say('under', under ? 'Пилишь снизу, верхней кромкой шины' : 'Пилишь сверху');
}

function startCut() {
  cutAfter = 0;
  if (saw.pinched || saw.branchStopped) return;
  if (saw.loose) rest(saw);
  fellingAttempt = null;
  const stuck = kit.filter((item) => item.bar && item.stuck);
  if (round.standing && !round.top && !round.fall && !saw.limb && !saw.log && stuck.length === 1) {
    fellingAttempt = captureFellingAttempt(round, saw, held, under);
  }
  if (saw.kerf?.isPreview) saw.kerf.materialize();
  if (saw.limb) {
    if (!saw.kerf) throw new Error('startCut: ветвь без пропила');
    const cuts = limbCuts.get(saw.kerf);
    if (cuts) {
      if (!cuts.includes(saw)) cuts.push(saw);
    } else limbCuts.set(saw.kerf, [saw]);
  }
  if (!engineeringEnabled && saw.depth === 0 && !saw.kerf) saw.edge.y = saw.origin.y = (Math.floor(saw.origin.y / VOXEL) + .5) * VOXEL;
  mode = 'cut';
}

function pressSaw() {
  if (!playing || fly || fallObserver?.active) return;
  if (mode === 'free' && kit[held].winch) {
    winchAction();
    return;
  }
  if (mode === 'free' && held === 2 && winchNearby() && !climbing && !grasp) {
    winch.pickUp();
    notice('Лебёдка в руках · выбери её в инвентаре');
    return;
  }
  if (climbing && touch && !kit[held].bar) {
    climbing.progress = Math.max(0, climbing.progress - 0.45);
    if (climbing.progress === 0) leaveLadder();
    else updateClimbPosition();
    return;
  }
  if (mode === 'free' && !kit[held].bar) {
    if (kit[held].ladder) {
      placeLadder();
      return;
    }
    if (held === 2 && pickUpLadder()) return;
    if (touch && held === 2 && ladderNearby() && !climbing) {
      mountLadder();
      return;
    }
    if (climbing) return;
  }
  if (touch && !engineeringEnabled && canReverseCut()) {
    changeCutSide();
    return;
  }
  if (saw?.branchStopped) return;
  trigger = Boolean(kit[held].bar);
  if (mode === 'aim') {
    startCut();
  } else if (mode === 'free' && kit[held].bar) {
    saw = sawAt(forwardOf(player.yaw));
    if (saw) {
      round = saw.tree;
      mode = 'aim';
      cutAfter = performance.now() + SEAT_HOLD_MS;
    }
  } else if (mode === 'free') {
    if (grasp) letGo();
    else grab();
  }
}

function releaseSaw() {
  cutAfter = 0;
  trigger = false;
  if (mode === 'cut') mode = 'aim';
}

canvas.addEventListener('contextmenu', (e) => { if (playing) e.preventDefault(); });
canvas.addEventListener('pointerdown', (e) => {
  if (!playing || fallObserver?.active || engineeringEnabled || e.pointerType !== 'mouse') return;
  note(`mouse${e.button} ${mode}`);
  if (e.button !== 0) return;
  if (document.pointerLockElement !== canvas) lockPointer();
  pressSaw();
});
addEventListener('mouseup', (e) => {
  if (!playing || engineeringEnabled) return;
  note(`up${e.button} ${mode}`);
  if (e.button === 0) releaseSaw();
});
touchSaw.addEventListener('pointerdown', (e) => {
  if (!playing || fallObserver?.active || sawPointer !== null || e.button !== 0) return;
  e.preventDefault();
  sawPointer = e.pointerId;
  touchSaw.setPointerCapture(e.pointerId);
  pressSaw();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  touchSaw.addEventListener(type, (e) => {
    if (e.pointerId !== sawPointer) return;
    sawPointer = null;
    releaseSaw();
  });
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) return;
  releaseSaw();
});
document.addEventListener('mousemove', (e) => {
  if (playing && !engineeringEnabled && document.pointerLockElement === canvas) look(e.movementX * MOUSE, e.movementY * MOUSE);
});

function look(dx, dy) {
  if (fallObserver?.active) return;
  if (fly) {
    fly.yaw -= dx;
    fly.pitch = THREE.MathUtils.clamp(fly.pitch - dy, -1.5, 1.5);
  } else if (climbing) {
    turnHead(player, dx, dy);
  } else if (mode === 'free') {
    turnHead(player, dx, dy);
  } else {
    // Мышь водит пилу: вбок — поворот, вверх-вниз — наклон; с Shift — в пять раз точнее.
    const k = keys.has('ShiftLeft') || keys.has('ShiftRight') ? FINE : 1;
    steer(TURN, -dx * k);
    steer(TILT, -dy * k);
  }
}

function touchWalk(side, ahead) {
  if (fallObserver?.active) return;
  if (fly) return;
  if (climbing) {
    if (saw) {
      if (ahead < 0) stepBack();
      return;
    }
    const progress = climbing.progress + ahead;
    if (ahead < 0 && progress <= 0) {
      climbing.progress = 0;
      leaveLadder();
    } else {
      climbing.progress = THREE.MathUtils.clamp(progress, 0, ladderState.maxProgress);
      updateClimbPosition();
    }
    return;
  }
  if (saw) {
    if (ahead < 0 && -ahead > Math.abs(side)) stepBack();
    return;
  }
  const { x, z } = forwardOf(player.yaw);
  const speed = haulSpeed(grasp?.body.wood);
  side *= speed;
  ahead *= speed;
  // Длинный жест разбиваем на шаги, чтобы нельзя было проскочить сквозь ствол или забор.
  const steps = Math.ceil(Math.hypot(side, ahead) / 0.25);
  for (let i = 0; i < steps; i++) movePlayer((x * ahead - z * side) / steps, (z * ahead + x * side) / steps);
}

function enter({ x, z }, yaw, byTouch, capture = !byTouch) {
  playing = true;
  engineeringCutComplete = false;
  touch = byTouch || screenMode === 'game';
  keys.clear();
  if (engineeringEnabled) stick.reset();
  player.pos.set(x, ground(x, z), z);
  player.yaw = yaw;
  player.pitch = player.bob = player.gait = 0;
  player.step.set(0, 0, 0);
  round = nearest();
  camera.fov = fov;
  camera.near = NEAR;
  camera.updateProjectionMatrix();
  camera.layers.enable(TOOLS);
  const forward = forwardOf(yaw);
  const right = new THREE.Vector3(-forward.z, 0, forward.x);
  const [out, down, aside] = SHOTS[shot].hold;
  const grip = eyeOf().addScaledVector(forward, out).addScaledVector(right, -aside).addScaledVector(UP, -down);
  const pose = place({ edge: local(grip), q: facing(yaw) });
  sawModel.position.copy(pose.position);
  sawModel.quaternion.copy(pose.quaternion);
  swap.kind = `${shot} false`;
  swap.t = 1;
  frame(0);
  hudEl.hidden = false;
  stickEl.hidden = touchSaw.hidden = !touch;
  updateSawVisibility();
  showKit();
  if (capture) lockPointer();
}

function leave() {
  fallObserver?.clear();
  if (saw) stepBack();
  releaseSaw();
  if (grasp) letGo();
  climbing = null;
  winch?.showTarget(null);
  ladderPreview = null;
  if (!ladderState) ladderModel.visible = false;
  playing = false;
  engineeringCutComplete = false;
  if (sawPointer !== null) {
    if (touchSaw.hasPointerCapture(sawPointer)) touchSaw.releasePointerCapture(sawPointer);
    sawPointer = null;
  }
  keys.clear();
  setFlying(false);
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  camera.layers.disable(TOOLS);
  aimPlane.visible = arms.group.visible = false;
  updateSawVisibility();
  clearTimeout(resultTimer);
  hudEl.hidden = resultEl.hidden = true;
  pauseWatch();
  return player;
}

// Что записать в бортовой журнал сторожа зависаний (watch.js): режим, игрок, пила, дерево и все пропилы.
const r3 = (a) => a.map((v) => +v.toFixed(3));
watch(() => ({
  mode,
  player: r3([player.pos.x, player.pos.z, player.yaw, player.pitch, player.eye]),
  wind: r3([wind.dir.x, wind.dir.z, wind.max, wind.phase, wind.time]),
  saw: saw && { limb: !!saw.limb, edge: r3(saw.edge.toArray()), q: r3(saw.q.toArray()), depth: +saw.depth.toFixed(3), pinched: !!saw.pinched },
  tree: round && {
    slot: round.slot, seed: round.seed, time: +round.time.toFixed(2), mass: Math.round(round.mass), com: r3(round.com.toArray()),
    top: round.top, slide: !!round.slide, fall: round.fall && r3([round.fall.angle, round.fall.speed]),
    cuts: round.cuts.map((c) => ({ origin: r3(c.origin.toArray()), q: r3(c.q.toArray()), depth: +c.depth.toFixed(3) })),
  },
}));

function updateYardCrowns() {
  const limbs = [], far = new Map();
  for (const tree of trees) {
    if (yardCrowns.grouped) regroup(tree);
    const treeLimbs = limbsOf(tree);
    limbs.push(...treeLimbs);
    if (!nearTree(tree) && untouched(tree)) for (const limb of treeLimbs) {
      const stem = limb.stem === undefined ? null : tree.stems[limb.stem];
      let ancestor = limb.group;
      while (ancestor && ancestor !== stem?.bend) ancestor = ancestor.parent;
      const bend = ancestor === stem?.bend ? stem.bend : null;
      far.set(limb.meshes[1], bend
        ? { root: tree.root, bend, pivot: bend.position, arm: tree.com.y - ZONE_H }
        : {});
    }
  }
  yardCrowns.update(limbs, wind.time, trees.map(tree => tree.bark[0]), { scene, far });
}

function tick(now, dt) {
  if (playing) {
    if (fallObserver?.active) updateTrees(dt);
    else update(dt);
    beat(now);
  } else updateTrees(dt);
  if (now >= cleanupSyncAt) {
    cleanupSyncAt = now + CLEANUP_SYNC_INTERVAL;
    syncCleanupButton();
  }
  if (yardCrowns) updateYardCrowns();
  winch?.update();
  fallObserver?.update(now);
  if (restoreFallCamera) {
    restoreFallCamera = false;
    camera.layers.mask = fallCameraLayers;
    swap.kind = `${shot} ${!!saw}`;
    swap.t = 1;
    frame(0);
    hudEl.hidden = false;
    updateSawVisibility();
  }
  if (fallObserver?.active) fallView.frame();
}

// Стенд владеет сценой, камерой и кадром. Игра добавляет в его двор клёны, пилу, хоздвор (поленницу и костёр) и управление.
export async function attachGame({ scene: yard, camera: eyes, ground: floor, groundNormal: normal, walkable: free, createWoodyard, treePlots = MAPLES, placeTrees, study, crowns, cameraObstacles, woodyardOptions }) {
  if (study?.fallLeavesTexture === undefined) await loadLeafAtlas();
  engineeringEnabled = Boolean(study?.engineering);
  engineeringCutComplete = false;
  yardCrowns = crowns;
  plots = treePlots;
  placeTreePlots = placeTrees;
  fallStand = study;
  scene = yard;
  winch = createWinch(scene);
  camera = eyes;
  ground = floor;
  groundNormal = normal;
  walkable = free;
  if (screenMode === 'game' && !study) {
    if (typeof cameraObstacles !== 'function')
      throw new Error('attachGame: для камеры падения основная игра должна передать препятствия двора');
    fallView = makeFallView(camera, ground, tree => [
      ...cameraObstacles(),
      ...trees.filter(other => other !== tree).map(other => other.root),
      ...scene.children.filter(object => object.name === 'maple-far-grouped'),
    ]);
    fallObserver = createFallObserver({
      begin(tree, switching) {
        if (!restoreFallCamera && !switching) fallCameraLayers = camera.layers.mask;
        restoreFallCamera = false;
        camera.layers.disable(TOOLS);
        hudEl.hidden = true;
        fallView.start(tree);
      },
      end() { restoreFallCamera = true; },
    });
  }
  camera.rotation.order = 'YXZ';
  scene.add(aimPlane, sawModel, chips, arms.group);
  scene.add(ladderModel);
  woodyard = createWoodyard?.({
    scene,
    origin: engineeringEnabled ? new THREE.Vector3(10, 0, 9) : undefined,
    withFence: false,
    withPaving: !engineeringEnabled,
    ...woodyardOptions,
    onNotice: (msg) => {
      notice(msg);
      if (round) {
        unsay('woodyard');
        say('woodyard', msg);
      }
    },
  });
  fallLeaves = makeFallLeaves(scene, study?.fallLeavesTexture);
  // Открытие звукового устройства может задержать первый хруст. Готовим его во время загрузки.
  audio ??= new AudioContext();
  const listen = () => { if (audio.state === 'suspended') audio.resume().catch(() => {}); };
  addEventListener('pointerup', listen, { capture: true, once: true });
  addEventListener('keydown', listen, { capture: true, once: true });
  if (study) {
    // Та же геометрия пропила и тот же вход в падение, что у пилы. Для повтора стенд
    // прорезает весь ряд на заданной высоте и задаёт направление одного толчка.
    if (study.compareCrowns) study.trunkBark = () => round.bark[0];
    study.limbs = () => study.artisticCrown
      ? trees.filter(tree => !tree.legacyLeaves).flatMap(limbsOf)
      : limbsOf(round);
    if (study.compareCrowns) study.cutBranch = () => {
      const candidates = round.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)])
        .flatMap(limb => limb.parts.filter(part => part.axis.level === 1 && part.to-part.from > .8 && limb.cards.length)
          .map(part => ({limb,part}))).sort((left,right) => right.part.to-left.part.to);
      const cut = candidates[0];
      if (cut) sever(cut.limb, cut.part.axis, cut.part.from + .3);
      return Boolean(cut);
    };
    study.fell = direction => {
      if (!round || round.top) return;
      const y = 0.705, side = UP.clone().cross(direction);
      carveable(round).carve({ origin: new THREE.Vector3(0, y, 0), along: direction, side, normal: UP }, -2, 2, 4);
      round.voxels.remesh();
      round.sec = section(round.voxels);
      lift();
      weigh();
      startFall({ u: direction, p: round.voxels.radius * 0.8 }, false);
    };
    study.movingBodies = () => round.world.bodies.reduce((n, b) => n + Number(!b.asleep), 0);
  }
  // Точка появления игрока при входе в «Игру»: у ворот, с внутренней стороны (house-view.js привязывает её
  // к фактическим воротам забора). yaw = Math.PI — лицом во двор (спиной к улице), чтобы сразу идти вперёд.
  const spawn = () => spawnPoint ?? { x: MAPLES[1].x, z: MAPLES[1].z + 4, yaw: 0 };
  const engineeringCameraHeight = (position, height) => {
    const floor = ground(position.x, position.z);
    return THREE.MathUtils.clamp(height, floor + 0.6, floor + EYE);
  };
  const setEngineeringPose = (position, yaw, pitch, eyeHeight) => {
    if (!engineeringEnabled) throw new Error('setEngineeringPose: доступно только на стенде инженерного пиления');
    player.pos.set(position.x, ground(position.x, position.z), position.z);
    if (eyeHeight !== undefined) player.eye = engineeringCameraHeight(position, eyeHeight) - player.pos.y;
    player.yaw = yaw;
    player.pitch = pitch;
    player.bob = player.gait = 0;
    player.step.set(0, 0, 0);
    frame(0);
  };
  const engineeringAccessRange = () => {
    if (!engineeringEnabled) throw new Error('engineeringAccessRange: доступно только на стенде инженерного пиления');
    const eye = player.pos.y + EYE;
    const verticalReach = REACH * Math.sin(PITCH_LIMIT);
    return {
      min: player.pos.y,
      max: Math.min(player.pos.y + MAX_ENTRY, eye + verticalReach),
      reach: REACH,
    };
  };
  const setEngineeringCut = (target, tree = round) => {
    const { stemIndex, y, azimuth, tilt } = target;
    if (!engineeringEnabled || !playing) throw new Error('setEngineeringCut: стенд не активен');
    if (!Number.isFinite(tilt) || tilt < -45 || tilt > 45) throw new Error(`setEngineeringCut: неподдерживаемый наклон шины ${tilt}`);
    if (trees[tree.slot] !== tree) throw new Error('Выбранное дерево отсутствует во дворе');
    let fresh;
    if (target.kind === 'log') {
      const { log, logRow, radial } = target;
      const belongs = tree.world.bodies.some(body => body.voxels === log || body.logs?.includes(log));
      if (!belongs || !Number.isInteger(logRow) || logRow < 0 || logRow >= log.ny || !radial?.isVector3)
        throw new Error('setEngineeringCut: точка не принадлежит лежащему комлю текущего дерева');
      const kerf = LogCut.at(log, logRow, SNAP_DIST, target.stemIndex);
      held = 0;
      fresh = mount({ tree, log, kerf, radial }, eyeOf(), forwardOf(player.yaw));
      fresh.fallenWoodCut = true;
    } else if (target.kind === 'branch') {
      const { limb, axis, s, contact } = target;
      const body = tree.world.bodies.find(body => body.limb === limb || body.limbs?.includes(limb));
      const belongs = body || tree.stems.some(stem => [stem.crown, ...stem.lows.map(low => low.limb)].includes(limb));
      if (!belongs || !axis || !limb.parts.some(part => part.axis === axis && s >= part.from && s <= part.to))
        throw new Error('setEngineeringCut: точка не принадлежит ветви текущего дерева');
      if (!Number.isFinite(s) || !contact?.isVector3 || ![contact.x, contact.y, contact.z].every(Number.isFinite))
        throw new Error('setEngineeringCut: некорректная локальная точка ветви');
      const kerf = limb.kerfs.find(cut => cut.axis === axis && Math.abs(cut.s - s) < SNAP_DIST) ?? Kerf.preview(axis, s);
      const along = target.radial.clone().negate();
      const side = along.clone().cross(kerf.normal);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, kerf.normal));
      const fallenBranchCut = isFallenSideBranch(body, limb, axis);
      if (!body) q.multiply(new THREE.Quaternion().setFromAxisAngle(TURN, THREE.MathUtils.degToRad(tilt)));
      fresh = { tree, limb, kerf, contact: contact.clone(), origin: contact.clone(), edge: contact.clone(), q, depth: 0, under: false,
        fallenBranchCut, fallenWoodCut: Boolean(body) };
      held = 0;
      lockBarLength(fresh);
      positionBranchCut(fresh);
    } else {
      held = 0;
      fresh = trunkCut(tree,stemIndex,y,azimuth,tilt);
    }
    // Угловой пропил, начатый на стоящей ветви, остаётся в древесине; шина входит в него штатно с новой стороны.
    saw = target.resume && (!fresh.fallenWoodCut || target.resume.fallenWoodCut) ? target.resume : fresh;
    lockBarLength(saw);
    if (target.kind === 'branch') saw.fallenBranchCut = fresh.fallenBranchCut;
    engineeringCutComplete = false;
    round = tree;
    mode = 'aim';
    trigger = false;
    const at = place(saw);
    sawModel.position.copy(at.position);
    sawModel.quaternion.copy(at.quaternion);
    updateSawVisibility(saw);
  };
  const clearEngineeringCut = () => {
    if (!engineeringEnabled) throw new Error('clearEngineeringCut: доступно только на стенде инженерного пиления');
    if (saw?.pinched) throw new Error('clearEngineeringCut: пила зажата в пропиле');
    releaseSaw();
    engineeringCutComplete = false;
    saw = null;
    mode = 'free';
    trigger = false;
  };
  const selectEngineeringTool = (index) => {
    if (!engineeringEnabled || !playing) throw new Error('selectEngineeringTool: стенд не активен');
    take(index);
  };
  const tiltEngineeringCut = (degrees) => {
    if (!engineeringEnabled || !playing || !saw) throw new Error('tiltEngineeringCut: пила не приложена');
    if (!Number.isFinite(degrees)) throw new Error(`tiltEngineeringCut: некорректный угол ${degrees}`);
    if (saw.fallenWoodCut) return 0;
    const axis = saw.kerf ? TURN : TILT;
    // Угол сохраняем по выполненным шагам, без обратного пересчёта из поворота в градусы.
    const fraction = steer(axis, THREE.MathUtils.degToRad(degrees));
    if (!saw.depth && saw.contact) {
      if (saw.kerf) positionBranchCut(saw);
      else positionTrunkCut(saw);
    }
    saw.loose = false;
    return degrees * fraction;
  };
  return {
    get active() { return playing; },
    setSpawn: (p) => { spawnPoint = p; },
    spawn, placeWoodyard: woodyard?.placeByGate, regrow, canStand, enter, leave, tick, look, touchWalk, cost,
    hasFallenWood: () => eligibleFallenTrees().length > 0,
    cleanFallenWood: cleanAllFallenTrees,
    setEngineeringPose, engineeringCameraHeight, engineeringAccessRange, setEngineeringCut, clearEngineeringCut, tiltEngineeringCut,
    selectEngineeringHands: () => selectEngineeringTool(2), selectEngineeringSaw: () => selectEngineeringTool(0),
    reachableWood,
    handleEngineeringWood(target) {
      if (!engineeringEnabled || !playing || mode !== 'free' || held !== 2) return;
      if (grasp) letGo();
      else if (target) grab(reachableWood(target.body, target.at));
    },
    setEngineeringControl(control) { engineeringControl = control; },
    engineeringBarEnd(side) {
      const axis = new THREE.Vector3(1,0,0).applyQuaternion(sawModel.quaternion);
      const right = new THREE.Vector3(Math.cos(player.yaw),0,-Math.sin(player.yaw));
      return sawModel.position.clone().addScaledVector(axis,side*Math.sign(axis.dot(right))*barL(saw)*.46);
    },
    engineeringBar: () => ({ length: barL(saw), width: BAR_W }),
    get engineeringStick() { return stick; },
    // Для сценариев на стенде (files/scenario.mjs): нажать и отпустить курок, посмотреть внутреннее состояние.
    press: pressSaw, release: releaseSaw, probe: () => ({ round, saw, mode, player, trees, held, grasp, woodyard }) };
}

// Что занимают клёны: байты массивов кубиков и геометрии (позиции, нормали, индексы…) под деревьями.
function cost() {
  const arrays = (o) => Object.values(o).reduce((n, v) => n + (ArrayBuffer.isView(v) ? v.byteLength : 0), 0);
  let voxels = 0, geometry = 0, meshes = 0;
  const seen = new Set();
  for (const tree of trees) {
    if (tree.voxels instanceof TrunkVoxels) voxels += arrays(tree.voxels);
    tree.root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      if (seen.has(o.geometry)) return;
      seen.add(o.geometry);
      for (const a of Object.values(o.geometry.attributes)) geometry += a.array.byteLength;
      geometry += o.geometry.index?.array.byteLength ?? 0;
    });
  }
  return { ...mapleCost, voxels, geometry, meshes };
}
