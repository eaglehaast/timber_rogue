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
const { planGarage, garageEntrance, buildGarage, GARAGE_VARIANTS } = await import('./src/garage.js');
const { shapeGround, groundGeometry, groundAt } = await import('./src/terrain.js');
const { planPaths } = await import('./src/paths.js');
const { planBanya } = await import('./src/banya.js');
const { planRiver } = await import('./src/river.js');
const { yardPavingOutline } = await import('./src/campfire.js');

for (const seed of [1, 7, 42]) {
  const plan = planHouse(seed, { doorWall: 'right' }), rnd = generator(seed + 13);
  const at = { x: -(plan.w / 2 + 5), z: 12.5 - (1.5 + rnd()) - plan.d / 2 };
  const houseModel = buildHouse(plan), box = new THREE.Box3().setFromObject(houseModel);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const house = { x: at.x + center.x, z: at.z + center.z, w: size.x, d: size.z };
  const site = planGarage(40, { ...at, w: plan.w + 2 * R, d: plan.d + 2 * R });
  const door = garageEntrance(site), bath = planBanya(seed, planRiver({ seed, back: -12.5 }), -1);
  shapeGround(seed, [house], 40, 25);
  const terrain = groundGeometry(200);
  const origin = { x: 14.95, z: 4.25 };
  const paths = planPaths({
    seed, gate: { x: 0, z: 12.32 }, porch: { x: at.x + plan.w / 2 + 2, z: at.z },
    porchWidth: 2.4, pad: { x: 10.35, z: 4.25 }, house,
    bath: bath.approach, bathApproach: bath.approachGuide, bathWidth: bath.approachWidth,
    pavingOrigin: origin, pavingOutline: yardPavingOutline.map(p => ({ x: p.x + origin.x, z: p.z + origin.z })),
    garageDoor: door,
  });
  const rendered = paths.build();
  const routeIndex = paths.paths.findIndex(path => path.destination === 'garage');
  const pos = rendered.children[routeIndex].geometry.attributes.position;
  const last = pos.count - 17;
  const overlap = (door.x - pos.getX(last + 8)) * Math.sin(door.angle)
    + (door.z - pos.getZ(last + 8)) * Math.cos(door.angle);
  assert.ok(overlap >= 0.119, 'плитняк заходит под обе створки');
  let previousWidth = null;
  for (let i = 0; i < pos.count; i += 17) {
    const width = Math.hypot(pos.getX(i) - pos.getX(i + 16), pos.getZ(i) - pos.getZ(i + 16));
    if (previousWidth !== null) assert.ok(Math.abs(width - previousWidth) < 0.2, 'расширение плавно соединено с тропой');
    previousWidth = width;
  }
  for (let distance = 0.3; distance <= 1.5; distance += 0.2) {
    for (const across of [-1.4, 1.4]) {
      const x = door.x + Math.sin(door.angle) * distance + Math.cos(door.angle) * across;
      const z = door.z + Math.cos(door.angle) * distance - Math.sin(door.angle) * across;
      assert.ok(paths.blocks(x, z), 'расширение включено в исключение посадок');
    }
  }
  const border = rendered.getObjectByName('path-border-ends').geometry.attributes.position;
  for (let i = 0; i < border.count; i += 9) {
    const x = border.getX(i) - door.x, z = border.getZ(i) - door.z;
    const across = Math.cos(door.angle) * x - Math.sin(door.angle) * z;
    const forward = Math.sin(door.angle) * x + Math.cos(door.angle) * z - 0.007;
    const radius = Math.max(...Array.from({ length: 8 }, (_, j) =>
      Math.hypot(border.getX(i + j + 1) - border.getX(i), border.getZ(i + j + 1) - border.getZ(i))));
    for (const side of [-1, 1]) for (let step = 0; step <= 180; step++) {
      const angle = step * Math.PI / 360, hinge = side * (door.width / 2 - 0.006);
      const length = door.width / 2 - side * door.seam;
      const u = -side * (across - hinge), v = forward;
      const projection = Math.max(0, Math.min(length, u * Math.cos(angle) + v * Math.sin(angle)));
      const separation = Math.hypot(u - projection * Math.cos(angle), v - projection * Math.sin(angle));
      assert.ok(separation > radius + 0.033, 'бревно не пересекает створку при повороте');
    }
  }
  for (const variant of Object.keys(GARAGE_VARIANTS)) {
    const garage = buildGarage(site, variant);
    for (const placement of [site, { ...site, x: site.x + 0.3, angle: site.angle + 0.2 }]) {
      garage.place(placement);
      garage.group.updateMatrixWorld(true);
      for (const mesh of garage.group.children.filter(child => child.name === 'garage-door-sheet')) {
        const vertices = mesh.geometry.attributes.position;
        // Последний ряд прямоугольной сетки — нижняя кромка листа.
        const columns = mesh.geometry.parameters.widthSegments + 1;
        for (let i = vertices.count - columns; i < vertices.count; i++) {
          const point = mesh.localToWorld(new THREE.Vector3(vertices.getX(i), vertices.getY(i), vertices.getZ(i)));
          assert.ok(point.y <= groundAt(point.x, point.z) - 0.019, 'нижняя кромка заглублена в землю');
        }
      }
    }
    garage.dispose();
  }
  rendered.traverse(part => part.geometry?.dispose());
  houseModel.traverse(part => part.geometry?.dispose());
  terrain.dispose();
}
console.log('Гараж: нахлёст, рельеф, посадки и поворот обеих створок проверены');
