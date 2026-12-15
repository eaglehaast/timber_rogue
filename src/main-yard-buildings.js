import * as THREE from 'three';
import { generator } from './random.js';
import { buildOuthouse } from './outhouse.js';

const UTILITY = { x: 17, z: -8.5 };
const TOILET = { x: -18.4, z: -10, toward: 1 };
const kinds = ['shed', 'banya', 'greenhouse', 'garage'];

export function yardBuildingKind(seed) {
  return kinds[Math.floor(generator(seed)() * kinds.length)];
}

export async function buildMainYardBuildings(seed) {
  const toilet = buildOuthouse({ ...TOILET, seed });
  let building;
  const kind = yardBuildingKind(seed);
  if (kind === 'shed') {
    const { buildShed, planShed } = await import('./shed.js');
    building = buildShed(planShed(40, UTILITY), seed);
  } else if (kind === 'banya') {
    const { buildYardBanya } = await import('./banya.js');
    building = buildYardBanya({ seed, x: UTILITY.x, z: -9.2, angle: Math.PI }, { smoke: false });
  } else if (kind === 'greenhouse') {
    const { buildGreenhouse } = await import('./greenhouse.js');
    building = buildGreenhouse(seed);
    building.position.set(UTILITY.x, 0, UTILITY.z);
  } else if (kind === 'garage') {
    const { buildGarage, GAME_GARAGE } = await import('./garage.js');
    const garage = buildGarage({ ...UTILITY, angle: 0 }, GAME_GARAGE.variant, { ground: () => 0 });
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
  return { kind, objects, boxes };
}

export function blocksYardBuildings(boxes, x, z, radius = 0.35) {
  return boxes.some(({ box }) => box.max.y > 0 && box.min.y < 1.8
    && x >= box.min.x - radius && x <= box.max.x + radius
    && z >= box.min.z - radius && z <= box.max.z + radius);
}
