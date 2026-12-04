import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }),
  createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
};
globalThis.fetch = async url => ({ json: async () => JSON.parse(await readFile(url, 'utf8')) });

const { planHouse, buildHouse, R } = await import('./src/house.js');
const { generator } = await import('./src/random.js');
const { planGarage, garageEntrance, garageBlocks } = await import('./src/garage.js');
const { shapeGround, groundGeometry, groundAt } = await import('./src/terrain.js');
const { planPaths } = await import('./src/paths.js');
const { planPathNetwork, ROUTE_SPACING } = await import('./src/route.js');
const { planBanya } = await import('./src/banya.js');
const { planRiver } = await import('./src/river.js');
const { yardPavingOutline } = await import('./src/campfire.js');
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;

for (const seed of [1, 7, 42]) {
  const plan = planHouse(seed, { doorWall: 'right' }), rnd = generator(seed + 13);
  const at = { x: -(plan.w / 2 + 5), z: 12.5 - (1.5 + rnd()) - plan.d / 2 };
  const model = buildHouse(plan), box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const house = { x: at.x + center.x, z: at.z + center.z, w: size.x, d: size.z };
  const site = planGarage(40, { ...at, w: plan.w + 2 * R, d: plan.d + 2 * R });
  const garageDoor = garageEntrance(site), river = planRiver({ seed, back: -12.5 });
  const bath = planBanya(seed, river, -1);
  const pavingOrigin = { x: 14.95, z: 4.25 };
  const inputs = {
    seed, gate: { x: 0, z: 12.32 }, porch: { x: at.x + plan.w / 2 + 2, z: at.z },
    porchWidth: 2.4, pad: { x: 10.35, z: 4.25 }, house,
    bath: bath.approach, bathApproach: bath.approachGuide, bathWidth: bath.approachWidth,
    pavingOrigin, pavingOutline: yardPavingOutline.map(p => ({ x: p.x + pavingOrigin.x, z: p.z + pavingOrigin.z })),
    garageDoor,
  };
  const network = planPathNetwork(inputs), route = network.routes.find(r => r.destination === 'garage');
  assert.ok(network.routes.find(r => r.destination === 'bath').points.some(p => near(p, route.points[0])),
    'ответвление точно соединено с существующей дорожкой');
  assert.ok(near(route.points.at(-1), garageDoor), 'дорожка заканчивается у ворот, а не посреди гаража');
  const last = route.points.at(-1), previous = route.points.at(-2);
  assert.ok((last.z - previous.z) > 0 && Math.abs(last.x - previous.x) < 0.002,
    'последний участок направлен перпендикулярно воротам');
  for (const [i, p] of route.points.entries()) {
    assert.ok(!(Math.abs(p.x - house.x) < house.w / 2 + 0.75
      && Math.abs(p.z - house.z) < house.d / 2 + 0.75), 'вся ширина дорожки обходит дом и свесы');
    if (i < route.points.length - 5) assert.ok(!garageBlocks(site, p.x, p.z, 0.35), 'проход до ворот свободен');
    if (i) assert.ok(Math.hypot(p.x - route.points[i - 1].x, p.z - route.points[i - 1].z) < ROUTE_SPACING + 0.02);
  }
  shapeGround(seed, [house], 40, 25);
  const terrain = groundGeometry(200), paths = planPaths(inputs), rendered = paths.build();
  const mesh = rendered.children[network.routes.findIndex(r => r.destination === 'garage')];
  const positions = mesh.geometry.attributes.position, end = positions.count - 17;
  assert.ok(Math.abs(Math.hypot(positions.getX(end) - positions.getX(end + 16),
    positions.getZ(end) - positions.getZ(end + 16)) - garageDoor.width) < 1e-5, 'плитняк расширяется до ширины ворот');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    assert.ok(Math.abs(y - groundAt(x, z) - 0.015) < 1e-6, 'мощение следует рельефу');
  }
  for (const p of route.points) {
    assert.ok(paths.blocks(p.x, p.z, 0.05), 'пучки травы и деревья исключены из прохода');
    assert.ok(paths.trodden(p.x, p.z) > 0.99, 'на оси дорожки используется протоптанная земля');
  }
  // Бордюр не перегораживает ответвление и открытый торец у ворот.
  const border = rendered.children.find(m => m.name === 'path-border-ends').geometry.attributes.position;
  for (let i = 0; i < border.count; i += 9) {
    const p = { x: border.getX(i), z: border.getZ(i) };
    assert.ok(Math.hypot(p.x - route.points[0].x, p.z - route.points[0].z) > 0.45, 'стык дорожек открыт');
    assert.ok(!(Math.abs(p.x - last.x) < garageDoor.width / 2 - 0.15 && Math.abs(p.z - last.z) < 0.1),
      'перед воротами нет поперечного бордюра');
  }
  rendered.traverse(part => part.geometry?.dispose());
  model.traverse(part => part.geometry?.dispose());
  terrain.dispose();
}
console.log('Тропа к гаражу: соединение, обход дома, вход, рельеф, растения и бордюр проверены для трёх дворов');
