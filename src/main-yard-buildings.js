import * as THREE from 'three';
import { generator } from './random.js';
import { buildOuthouse } from './outhouse.js';

const UTILITY = { x: 17, z: -8.5 };
const TOILET = { x: -18.4, z: -10, toward: 1 };
const kinds = ['shed', 'banya', 'greenhouse', 'garage'];

export function yardBuildingKind(seed) {
  return kinds[Math.floor(generator(seed)() * kinds.length)];
}

export async function buildMainYardBuildings(seed, { toilet: toiletSite = TOILET, utility = UTILITY } = {}) {
  const toilet = buildOuthouse({ ...toiletSite, seed });
  let building, garage, path;
  const kind = yardBuildingKind(seed);
  if (kind === 'shed') {
    const { buildShed, planShed } = await import('./shed.js');
    const shed = planShed(40, utility);
    building = buildShed(shed, seed);
    const x = shed.wall + 1.25;
    path = { width: 1.6, points: [{ x: 14, z: -2.6 }, { x, z: utility.z + 3.6 },
      { x, z: utility.z + 1 }, { x: shed.wall, z: shed.approach.z }] };
  } else if (kind === 'banya') {
    const { buildYardBanya, planYardBanya } = await import('./banya.js');
    const z = utility.z - .7;
    building = buildYardBanya({ seed, x: utility.x, z, angle: Math.PI });
    const step = planYardBanya(seed, 0, 0, 1).approach.x;
    path = { width: 1.6, points: [{ x: utility.x - 2, z: -2 }, { x: utility.x, z: z + step + 1.5 },
      { x: utility.x, z: z + step - .1 }] };
  } else if (kind === 'greenhouse') {
    const { buildGreenhouse, greenhouseSite } = await import('./greenhouse.js');
    building = buildGreenhouse(seed);
    building.position.set(utility.x, 0, utility.z);
    const x = utility.x + greenhouseSite.w / 2;
    path = { width: greenhouseSite.door.width, points: [{ x: 15, z: -3 }, { x: 18.7, z: utility.z + 2.4 },
      { x: 19.15, z: utility.z + 1.4 }, { x, z: utility.z }] };
  } else if (kind === 'garage') {
    const { buildGarage, GAME_GARAGE, garageEntrance, garageSwingBlocked } = await import('./garage.js');
    garage = buildGarage({ ...utility, angle: 0 }, GAME_GARAGE.variant, { ground: () => 0 });
    const door = garageEntrance({ ...utility, angle: 0 });
    path = { width: door.width, points: [{ x: utility.x - 2.6, z: -1.6 }, door.guide, door],
      blocked: (x, z, r) => garageSwingBlocked(door, x, z, r) };
    garage.setColor(GAME_GARAGE.color);
    building = garage.group;
  } else {
    throw new Error(`Неизвестная хозяйственная постройка: ${kind}`);
  }
  const objects = [toilet, building];
  const boxes = objects.flatMap(root => {
    root.updateWorldMatrix(true, true);
    const parts = [];
    root.traverse(part => {
      if (!part.isMesh) return;
      const box = new THREE.Box3().setFromObject(part);
      if (!box.isEmpty()) parts.push({ root, box });
    });
    return parts;
  });
  return { kind, objects, boxes, garage, path: { kind, ...path } };
}

export function blocksYardBuildings(boxes, x, z, radius = 0.35) {
  return boxes.some(({ box }) => box.max.y > 0 && box.min.y < 1.8
    && x >= box.min.x - radius && x <= box.max.x + radius
    && z >= box.min.z - radius && z <= box.max.z + radius);
}
