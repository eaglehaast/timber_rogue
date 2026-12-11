import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }),
  createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
};
globalThis.fetch = async url => ({ json: async () => JSON.parse(await readFile(url, 'utf8')) });

const { shapeGround, groundGeometry } = await import('./src/terrain.js');
const { planHouse, R } = await import('./src/house.js');
const { generator } = await import('./src/random.js');
const { YARD, GATES } = await import('./src/fence.js');
const { buildGarage, planGarage, garageCorners, garageBlocks, GAME_GARAGE } = await import('./src/garage.js');
const { buildGaragePower, planGaragePower } = await import('./src/garage-power.js');

assert.deepEqual(GAME_GARAGE, { variant: 'arched', color: 'ochre' }, 'в игре выбран арочный гараж в выцветшей охре');
await Promise.all(['assets/textures/garage-finishes.png', 'assets/textures/half/garage-finishes.png'].map(file => access(file)));

for (const seed of [1, 7, 42]) {
  const house = planHouse(seed, { doorWall: 'right' }), rnd = generator(seed + 13);
  const front = 1.5 + rnd();
  const walls = { x: GATES.at - (house.w / 2 + 5), z: YARD.d / 2 - front - house.d / 2,
    w: house.w + 2 * R, d: house.d + 2 * R };
  const site = planGarage(YARD.w, walls), corners = garageCorners(site);
  const left = Math.min(...corners.map(point => point.x)), right = Math.max(...corners.map(point => point.x));
  const street = Math.max(...corners.map(point => point.z));
  const fenceGap = left + YARD.w / 2, houseGap = walls.x - walls.w / 2 - right;
  assert.ok(Math.abs(fenceGap - houseGap) < 1e-9, 'гараж посередине между стеной дома и забором');
  assert.ok(Math.abs(street - walls.z - walls.d / 2) < 1e-9, 'отступ от улицы совпадает со стеной дома');
  assert.ok(fenceGap > 2 && houseGap > 2, 'проходы по сторонам гаража свободны');
  assert.ok(garageBlocks(site, site.x, site.z, 0.35), 'внутрь закрытого гаража пройти нельзя');
  assert.ok(!garageBlocks(site, (left - YARD.w / 2) / 2, site.z, 0.35), 'в проходе у забора можно идти');
  assert.ok(!garageBlocks(site, right + houseGap / 2, site.z, 0.35), 'в проходе у дома можно идти');

  shapeGround(seed, [walls], YARD.w, YARD.d);
  const ground = groundGeometry(280), garage = buildGarage(site, GAME_GARAGE.variant);
  garage.setColor(GAME_GARAGE.color);
  garage.group.updateMatrixWorld(true);
  garage.group.traverse(part => {
    if (!part.geometry) return;
    assert.ok(part.geometry.attributes.position.array.every(Number.isFinite), 'координаты гаража конечны');
  });
  // Лучи направлены сквозь два просвета, отмеченные на скриншотах: под кровлей и над воротами.
  for (const x of [-1.45, 0, 1.45]) {
    const roofHeight = 2.04 + (2.76 - 2.04) * Math.cos(x / 1.9 * Math.PI / 2);
    for (const y of [roofHeight + 0.006, 2.025]) {
      const origin = garage.group.localToWorld(new THREE.Vector3(x, y, 3.5));
      const direction = new THREE.Vector3(0, 0, -1).transformDirection(garage.group.matrixWorld);
      const ray = new THREE.Raycaster(origin, direction, 0, 0.8);
      assert.ok(ray.intersectObjects(garage.group.children).length, 'просвет закрыт металлом');
    }
  }
  const power = { house: { anchor: new THREE.Vector3(walls.x - walls.w / 2, 2.7, site.z), out: -1 } };
  const position = garage.group.position.clone(), feed = buildGaragePower(power, garage), connection = feed.userData.plan;
  assert.ok(position.equals(garage.group.position), 'подвод кабеля не перемещает гараж');
  assert.ok(connection.sag > 0 && connection.sag <= 0.16, 'у кабеля небольшой провис');
  feed.traverse(part => {
    if (part.geometry) assert.ok(part.geometry.attributes.position.array.every(Number.isFinite), 'координаты кабеля конечны');
  });
  const localAnchor = garage.group.worldToLocal(connection.anchor.clone());
  assert.ok(Math.abs(localAnchor.x) > site.w / 2 + 0.14, 'кабель и крепление снаружи свеса, а не сквозь крышу');
  garage.place({ ...site, x: site.x - 0.4, angle: site.angle + 0.1 });
  const moved = planGaragePower(power, garage);
  assert.ok(moved.source.equals(connection.source), 'при переносе гаража начало провода остаётся на доме');
  assert.ok(moved.anchor.distanceTo(connection.anchor) > 0.05, 'конец провода следует за гаражом');
  feed.traverse(part => part.geometry?.dispose());
  garage.dispose();
  ground.dispose();
}
console.log('Гараж: выбранная посадка, проходы, закрытые стыки и кабель проверены для трёх дворов');
