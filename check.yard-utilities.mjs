import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { engineeringYardPlots } from './src/engineering-yard.js';

const variants = [[7, 'shed'], [0, 'banya'], [1, 'greenhouse'], [4, 'garage']];
const utilitiesByTree = new Map();
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
  createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
};
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file, 'utf8')) });

const [{ buildMainYardBuildings }, { planHouse, buildHouse }, { buildYardUtilities }, { blocksUtilityPlayer, utilityThreats, utilitySectionThreatened }, { planFall }, { BODY_RADIUS }] = await Promise.all([
  import('./src/main-yard-buildings.js'), import('./src/house.js'), import('./src/yard-utilities.js'),
  import('./src/utility-collision.js'), import('./src/art-fall.js'), import('./src/campfire.js'),
]);

async function mapleSegments(plot) {
  const key = `${Math.round(plot.r * 100)}-${plot.seed}`;
  if (utilitiesByTree.has(key)) return utilitiesByTree.get(key);
  const bytes = gunzipSync(await readFile(`assets/maples/${key}-engineering.bin.gz`));
  const size = bytes.readUInt32LE(0), start = Math.ceil((4 + size) / 8) * 8;
  const data = JSON.parse(bytes.subarray(4, 4 + size));
  const segments = data.axes.flatMap(axis => {
    const points = axis.points, values = new globalThis[points.arrayType](bytes.buffer, bytes.byteOffset + start + points.offset, points.count);
    const result = [];
    let previous;
    for (let i = 0; i < values.length; i += 14) {
      const current = { point: new THREE.Vector3(values[i + 2] + plot.x, values[i + 3], values[i + 4] + plot.z), radius: values[i + 1] };
      if (previous) result.push({ a: previous.point, b: current.point, radius: Math.max(previous.radius, current.radius) });
      previous = current;
    }
    return result;
  });
  utilitiesByTree.set(key, segments);
  return segments;
}

function intersectsSegment(obstacle, segment) {
  const box = obstacle.box.clone().expandByScalar(segment.radius);
  const bounds = new THREE.Box3().setFromPoints([segment.a, segment.b]);
  if (!box.intersectsBox(bounds)) return false;
  const direction = segment.b.clone().sub(segment.a), length = direction.length();
  if (!length) return false;
  const hit = new THREE.Ray(segment.a, direction.normalize()).intersectBox(box, new THREE.Vector3());
  return hit !== null && hit.distanceTo(segment.a) <= length + 1e-5;
}

for (const [seed, kind] of variants) {
  const buildings = await buildMainYardBuildings(seed);
  assert.equal(buildings.kind, kind, `зерно ${seed}: вариант постройки`);
  const housePlan = planHouse(1, { doorWall: 'right' }), house = buildHouse(housePlan);
  house.position.set(-13, 0, 0);
  const layout = buildYardUtilities({ seed, housePlan, house, garage: buildings.garage });
  assert.deepEqual(layout.groups.map(group => group.name), kind === 'garage'
    ? ['gas-utilities', 'power-utilities', 'garage-power'] : ['gas-utilities', 'power-utilities']);
  assert.ok(layout.fallObstacles.length > 0);
  assert.ok(layout.previewRoutes.some(route => route.utility === 'gas'));
  assert.ok(layout.previewRoutes.some(route => route.utility === 'power'));
  assert.equal(Boolean(layout.plans.garagePower), kind === 'garage');

  const gasPost = layout.playerObstacles.find(obstacle => obstacle.utility === 'gas' && obstacle.box.min.y < 1.8
    && obstacle.box.max.y > 0);
  assert.ok(gasPost, `${kind}: низкая газовая стойка блокирует ходьбу`);
  assert.ok(blocksUtilityPlayer(layout.playerObstacles, gasPost.center.x, gasPost.center.z, BODY_RADIUS));
  const highWire = layout.fallObstacles.find(obstacle => obstacle.utility === 'power' && !obstacle.blocksPlayer
    && obstacle.box.min.y > 1.8);
  assert.ok(highWire, `${kind}: найдена высоко расположенная электролиния`);
  assert.equal(blocksUtilityPlayer([highWire], highWire.center.x, highWire.center.z, BODY_RADIUS), false,
    `${kind}: высокие провода не блокируют игрока`);

  if (layout.plans.garagePower) {
    const nearest = layout.plans.power.poles.reduce((best, pole) => {
      const distance = Math.hypot(pole.x - layout.plans.garagePower.source.x, pole.z - layout.plans.garagePower.source.z);
      return Math.min(best, distance);
    }, Infinity);
    assert.ok(nearest < 0.01, 'гараж подключён к ближайшей уличной опоре, а не линией через двор');
  }

  for (const obstacle of layout.fallObstacles) {
    for (const building of buildings.boxes) {
      if (obstacle.root.name === 'garage-power' && building.root === buildings.garage?.group) continue;
      assert.ok(!obstacle.box.intersectsBox(building.box), `${kind}: ${obstacle.utility} пересекает ${building.root.name}`);
    }
  }

  for (const plot of engineeringYardPlots) {
    const tree = await mapleSegments(plot);
    const bounds = tree.reduce((box, segment) => box.expandByPoint(segment.a).expandByPoint(segment.b), new THREE.Box3());
    const nearby = layout.fallObstacles.filter(obstacle => obstacle.box.intersectsBox(bounds));
    for (const segment of tree) for (const obstacle of nearby)
      assert.equal(intersectsSegment(obstacle, segment), false, `${kind}: коммуникация пересекает клён ${plot.r}/${plot.seed}`);
  }

  const gasLine = layout.fallObstacles.find(obstacle => obstacle.utility === 'gas' && obstacle.center.y > 2
    && obstacle.center.y < 2.6 && obstacle.center.z > 3 && obstacle.center.z < 10);
  assert.ok(gasLine, `${kind}: газопровод учтён на фактической высоте`);
  const origin = gasLine.center.clone().add(new THREE.Vector3(3, 0, 0));
  const forecast = { dir: new THREE.Vector3(-1, 0, 0), reach: 5, half: 0.2 };
  assert.ok([...utilityThreats(forecast, origin, 10, [gasLine])].some(obstacle => obstacle.utility === 'gas'));
  const elevated = { ...gasLine, box: gasLine.box.clone().translate(new THREE.Vector3(0, 12, 0)),
    center: gasLine.center.clone().add(new THREE.Vector3(0, 12, 0)) };
  assert.equal(utilityThreats(forecast, origin, 10, [elevated]).size, 0,
    `${kind}: препятствие выше дерева не создаёт предупреждение`);

  for (const group of [...layout.groups, ...buildings.objects, house]) {
    group.traverse(object => object.geometry?.dispose());
  }
}

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const post = { kind: 'utility', utility: 'gas', blocksPlayer: true,
  box: new THREE.Box3(v(-0.035, 0, -0.035), v(0.035, 1.8, 0.035)) };
assert.equal(blocksUtilityPlayer([post], 0, 0, BODY_RADIUS), true, 'стойка блокирует центр игрока');
assert.equal(blocksUtilityPlayer([post], BODY_RADIUS + 0.03, 0, BODY_RADIUS), true, 'радиус тела учитывается рядом со стойкой');
assert.equal(blocksUtilityPlayer([post], BODY_RADIUS + 0.04, 0, BODY_RADIUS), false, 'можно пройти рядом с границей радиуса');
assert.equal(blocksUtilityPlayer([post], 0, 0, 0.1, 1.8), true, 'можно задать другой радиус тела');
let blockedDuringLongStep = false;
for (let x = -1; x <= 1; x += 0.2) blockedDuringLongStep ||= blocksUtilityPlayer([post], x, 0, BODY_RADIUS);
assert.equal(blockedDuringLongStep, true, 'длинное перемещение с шагом не более 20 см встречает стойку');
for (let z = -1; z <= 1; z += 0.2)
  assert.equal(blocksUtilityPlayer([post], BODY_RADIUS + 0.04, z, BODY_RADIUS), false, 'можно скользить вдоль стойки');

const gasSection = { kind: 'utility', utility: 'gas',
  box: new THREE.Box3(v(1, 0, -0.08), v(1.5, 3, 0.08)), center: v(1.25, 1.5, 0), radiusXZ: 0.27 };
const powerSection = { kind: 'utility', utility: 'power',
  box: new THREE.Box3(v(-0.08, 0, 1), v(0.08, 3, 1.5)), center: v(0, 1.5, 1.25), radiusXZ: 0.27 };
const tipSection = { kind: 'utility', utility: 'power',
  box: new THREE.Box3(v(-1.1, 0, -0.08), v(-0.8, 3, 0.08)), center: v(-0.95, 1.5, 0), radiusXZ: 0.22 };
const safeSection = { kind: 'utility', utility: 'gas',
  box: new THREE.Box3(v(1.55, 0, -0.08), v(2.05, 3, 0.08)), center: v(1.8, 1.5, 0), radiusXZ: 0.27 };
const multiSectorThreats = utilityThreats({
  dir: v(1, 0, 0), reach: 1.3, half: 0.05, other: { dir: v(0, 0, 1), reach: 1.3, half: 0.05 },
  tips: [v(-1.3, 0, 0)],
}, v(0, 0, 0), 3, [gasSection, powerSection, tipSection, safeSection]);
assert.equal(multiSectorThreats.has(gasSection), true, 'первый сектор выделяет только свой участок газа');
assert.equal(multiSectorThreats.has(powerSection), true, 'второй сектор выделяет свой участок проводов');
assert.equal(multiSectorThreats.has(tipSection), true, 'отдельная верхушка двойного ствола учитывается как сектор');
assert.equal(multiSectorThreats.has(safeSection), false, 'соседний участок вне секторов остаётся нейтральным');
assert.equal(utilitySectionThreatened(multiSectorThreats, 'gas', [1.1, 0], [1.4, 0]), true);
assert.equal(utilitySectionThreatened(multiSectorThreats, 'gas', [1.65, 0], [1.95, 0]), false);
assert.equal(utilitySectionThreatened(multiSectorThreats, 'power', [0, 1.1], [0, 1.4]), true);
assert.equal(utilitySectionThreatened(multiSectorThreats, 'power', [1.1, 0], [1.4, 0]), false,
  'газопровод и провода сохраняют разные типы');

const gameHtml = await readFile('game.html', 'utf8');
const engineeringCss = await readFile('engineering.css', 'utf8');
const engineeringBench = await readFile('src/engineering-bench.js', 'utf8');
const warningIndex = gameHtml.indexOf('id="eng-utility-warning"');
assert.ok(gameHtml.indexOf('class="eng-view"') < warningIndex
  && warningIndex < gameHtml.indexOf('class="eng-sheet"'), 'предупреждение находится в видимой области игрового поля');
assert.match(gameHtml.slice(warningIndex, warningIndex + 180), /aria-live="polite"/);
assert.match(engineeringCss, /\.eng-utility-warning\s*\{[^}]*position:\s*absolute;[^}]*pointer-events:\s*none;[^}]*transition:/s);
assert.match(engineeringCss, /\.eng-utility-warning\.is-visible\s*\{[^}]*opacity:\s*1;[^}]*visibility:\s*visible;/s);
assert.ok(engineeringBench.includes('Угроза газопроводу') && engineeringBench.includes('Угроза проводам'));
const target = { kind: 'utility', utility: 'power', box: new THREE.Box3(v(0.9, 2.1, -0.1), v(1.1, 2.5, 0.1)) };
const chain = [[{ p: v(0, 1.3, 0), r: 0.1 }, { p: v(0, 9, 0), r: 0.1 }]];
const fall = planFall(v(0, 0, 0), v(1, 0, 0), 0.1, chain, () => 0, () => [target]);
assert.equal(fall.hit?.obstacle, target, 'падающее дерево останавливается по высотной геометрии провода');
const hits = [];
fall.hit.obstacle.onHit = point => hits.push(point.clone());
fall.hit.obstacle.onHit(fall.hit.point);
assert.equal(hits.length, 1, 'попадание передаётся существующему callback регистрации');

console.log('Газ, провода, опоры и гараж: четыре варианта двора, деревья, высотные угрозы и столкновения проверены.');
