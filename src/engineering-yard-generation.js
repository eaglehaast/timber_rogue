import { Box3, Ray, Vector3 } from 'three';
import { BODY_RADIUS, FIRE_SIDE, PAD_AT } from './campfire.js';
import { blocksStandingTrunk, pointAzimuth, trunkSurfacePoint } from './engineering-geometry.js';
import { engineeringYardPlots } from './engineering-yard.js';
import { GATES, WICKET, YARD } from './fence.js';
import { planHouse } from './house.js';
import { blocksYardBuildings, buildMainYardBuildings, yardBuildingKind } from './main-yard-buildings.js';
import { mapleRadii, variantsPerRadius } from './maple-library.js';
import { EYE } from './player.js';
import { generator } from './random.js';
import { blocksUtilityPlayer } from './utility-collision.js';
import { clearYardFall, SITE_CUT_HEIGHT, yardFellingCuts } from './yard-felling-site.js';
import { yardPaths } from './yard-paths.js';
import { buildYardUtilities } from './yard-utilities.js';

export const engineeringYardSpawn = { x: 0, z: 0 };
export const engineeringWoodyard = { origin: new Vector3(13, 0, 1), yaw: -Math.PI / 2 };
const halfX = YARD.w / 2, halfZ = YARD.d / 2;
const step = .5, gridX = 77, gridZ = 47;
const plantingZones = [
  ...engineeringYardPlots,
  { x: 2, z: 2 }, { x: -5, z: 4 }, { x: 1, z: 10 }, { x: 15, z: 8 },
  { x: 10, z: -1 }, { x: 14, z: -5 }, { x: 16, z: -2 }, { x: 9, z: -10 },
];
const V = (x, y, z) => new Vector3(x, y, z);
const volume = (minX, minY, minZ, maxX, maxY, maxZ) => new Box3(V(minX, minY, minZ), V(maxX, maxY, maxZ));

export function engineeringYardSeed(query, random = Math.random) {
  if (!query.has('seed')) return Math.floor(random() * 2 ** 32);
  const value = query.get('seed');
  if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) throw new RangeError(`Неверное зерно двора: ${value}`);
  return Number(value);
}

export function engineeringHousePlan(seed) {
  return planHouse(seed, { doorWall: 'right' });
}

export function placeEngineeringHouse(seed, house) {
  const rnd = generator(seed + 103);
  house.position.set(-13.6 + rnd() * 1.2, 0, -.5 + rnd() * 2.3);
}

export async function buildEngineeringYard(seed, housePlan, house) {
  const rnd = generator(seed + 191);
  const toilet = { x: -18.7 + rnd() * .75, z: -11 + rnd() * 1.6, toward: 1 };
  const utility = { x: (yardBuildingKind(seed) === 'shed' ? 15.1 : 16.3) + rnd() * .8, z: -8.65 + rnd() * .9 };
  const buildings = await buildMainYardBuildings(seed, { toilet, utility });
  const houseBounds = new Box3().setFromObject(house);
  const houseObstacle = { root: house, box: houseBounds };
  const houseBoxes = [houseObstacle];
  const buildingBounds = [houseBounds, ...buildings.objects.map(root => new Box3().setFromObject(root))];
  const utilities = buildYardUtilities({ seed, housePlan, house, garage: buildings.garage });
  const x = halfX, z = halfZ, t = .16, h = 1.9;
  const fence = [[-x,-z],[x,-z],[x,z],[-x,z],[-x,-z]];
  const fenceBoxes = [
    volume(-x-t, 0, -z-t, x+t, h, -z+t), volume(-x-t, 0, z-t, x+t, h, z+t),
    volume(-x-t, 0, -z, -x+t, h, z), volume(x-t, 0, -z, x+t, h, z),
  ].map(box => ({ box }));
  const staticBoxes = [houseObstacle, ...buildings.boxes, ...fenceBoxes, ...utilities.fallObstacles];
  const door = housePlan.openings.find(opening => opening.kind === 'door');
  const pile = V(PAD_AT.x, 0, PAD_AT.z).applyAxisAngle(V(0,1,0), engineeringWoodyard.yaw).add(engineeringWoodyard.origin);
  const paths = yardPaths(seed, housePlan, house.position, door, toilet, buildings.path, pile);
  const approaches = [
    { x: houseBounds.max.x + .8, z: house.position.z + door.at },
    { x: GATES.at, z: 11.5 }, { x: WICKET.at, z: 11.5 },
    { x: buildingBounds[1].max.x + .8, z: toilet.z },
    buildings.kind === 'shed' ? { x: buildingBounds[2].max.x + .8, z: utility.z }
      : { x: utility.x, z: buildingBounds[2].max.z + .8 },
  ];
  return {
    buildings, buildingBounds, utilities, staticBoxes, fence, approaches, paths,
    walkable: (x, z) => Math.abs(x) < halfX - .51 && Math.abs(z) < halfZ - .51
      && !blocksYardBuildings(houseBoxes, x, z)
      && !blocksYardBuildings(buildings.boxes, x, z)
      && !blocksUtilityPlayer(utilities.playerObstacles, x, z, BODY_RADIUS),
  };
}

export function engineeringMapleChoices(seed) {
  const rnd = generator(seed + 307);
  const choices = mapleRadii.flatMap(cm => Array.from({ length: variantsPerRadius }, (_, i) => ({ r: cm / 100, seed: i })));
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices.slice(0, engineeringYardPlots.length).map(choice => ({ ...choice, finishSeed: Math.floor(rnd() * 2 ** 32) }));
}

const geometry = new WeakMap();
function mapleSiteGeometry(resource, leaves) {
  if (geometry.has(resource)) return geometry.get(resource);
  const wood = resource.skeleton.axes.flatMap(({ points, level }) => points.slice(1).map(({ p: b, r }, i) => {
    const { p: a, r: ar } = points[i];
    return { a, b, r: Math.max(r, ar), trunk: level === 0 };
  }));
  const bounds = new Box3(), trunkBounds = new Box3(), segment = new Box3();
  for (const { a, b, r, trunk } of wood) {
    segment.setFromPoints([a, b]).expandByScalar(r);
    bounds.union(segment);
    if (trunk) trunkBounds.union(segment);
  }
  for (const leaf of leaves) bounds.union(leaf);
  const result = { bounds, trunkBounds, wood, leaves };
  geometry.set(resource, result);
  return result;
}

const scratch = new Box3(), broad = new Box3(), ray = new Ray(), hit = new Vector3();
function mapleIntersects(model, base, box) {
  if (!broad.copy(model.bounds).translate(base).intersectsBox(box)) return false;
  if (model.leaves.some(leaf => scratch.copy(leaf).translate(base).intersectsBox(box))) return true;
  poseOffset.copy(base).negate();
  for (const { a, b, r } of model.wood) {
    scratch.copy(box).translate(poseOffset).expandByScalar(r);
    if (scratch.containsPoint(a) || scratch.containsPoint(b)) return true;
    if (!scratch.intersectsBox(broad.setFromPoints([a, b]))) continue;
    ray.origin.copy(a);
    ray.direction.subVectors(b, a).normalize();
    if (ray.intersectBox(scratch, hit) && hit.distanceToSquared(a) <= a.distanceToSquared(b)) return true;
  }
  return false;
}
const poseOffset = new Vector3();

function reachableGround(canWalk) {
  const seen = new Uint8Array(gridX * gridZ), queue = [];
  function visit(i, j, fromX, fromZ) {
    if (i < 0 || j < 0 || i >= gridX || j >= gridZ || seen[j * gridX + i]) return;
    const x = (i - (gridX - 1) / 2) * step, z = (j - (gridZ - 1) / 2) * step;
    if (!canWalk(x, z) || !canWalk((fromX + x) / 2, (fromZ + z) / 2)) return;
    seen[j * gridX + i] = 1;
    queue.push({ i, j, x, z });
  }
  visit((gridX - 1) / 2, (gridZ - 1) / 2, 0, 0);
  for (let k = 0; k < queue.length; k++) {
    const { i, j, x, z } = queue[k];
    visit(i - 1, j, x, z); visit(i + 1, j, x, z);
    visit(i, j - 1, x, z); visit(i, j + 1, x, z);
  }
  return queue;
}

export function engineeringYardAccess(site, woodyard, trees) {
  const canWalk = (x, z) => site.walkable(x, z) && woodyard.canWalk(x, z)
    && !trees.some(({ base, resource: { shape, skeleton } }) =>
      blocksStandingTrunk(shape, x - base.x, z - base.z, 0, EYE, BODY_RADIUS, skeleton.zone));
  const reachable = reachableGround(canWalk);
  const fire = woodyard.campfire.group.getWorldPosition(new Vector3());
  const pile = woodyard.root.localToWorld(woodyard.piles[0].pos.clone());
  const near = (at, reach) => reachable.some(p => Math.hypot(p.x - at.x, p.z - at.z) <= reach);
  const zones = [...site.approaches.map(at => near(at, 1.3)), near(fire, FIRE_SIDE * .46 + .35 + step), near(pile, 1.3)];
  const sides = trees.map(({ base, resource }) => Array.from({ length: 8 }, (_, side) => {
    const azimuth = pointAzimuth(side), p = trunkSurfacePoint(resource.shape.stems[0], SITE_CUT_HEIGHT, azimuth);
    const dx = Math.cos(azimuth), dz = Math.sin(azimuth);
    const x = p.x + base.x, z = p.z + base.z;
    const standX = x + dx * .65, standZ = z + dz * .65;
    return canWalk(standX, standZ) && reachable.some(cell =>
      Math.hypot(cell.x - standX, cell.z - standZ) <= .42
      && canWalk((standX + cell.x) / 2, (standZ + cell.z) / 2));
  }));
  return { zones, sides };
}

const thin = r => r <= .12;
const needsClearFall = (obstacles, base) => obstacles.some(({ box }) =>
  box.distanceToPoint(base) < 5 || box.distanceToPoint(poseOffset.copy(base).setY(3)) < 5);

export function engineeringFellingOptions(site, woodyard, trees, crowns) {
  const { sides } = engineeringYardAccess(site, woodyard, trees);
  const bounds = trees.map(({ base, resource }, i) => ({
    box: mapleSiteGeometry(resource, crowns[i]).trunkBounds.clone().translate(base),
  }));
  const yardBox = new Box3().setFromObject(woodyard.root);
  const fixed = [...site.staticBoxes, { box: yardBox }];
  return trees.map(({ base, resource, r }, i) => {
    if (!thin(r) || !needsClearFall(fixed, base)) return null;
    const obstacles = [...fixed, ...bounds.filter((_, j) => i !== j)];
    return yardFellingCuts(resource).filter(cut => sides[i][cut.side] && clearYardFall(cut, base, obstacles));
  });
}

export function placeEngineeringMaples(seed, site, woodyard, choices, resources, crowns) {
  const rnd = generator(seed + 449);
  const yardBox = new Box3().setFromObject(woodyard.root);
  for (const [i, box] of site.buildingBounds.entries()) {
    if (box.min.x <= -halfX + .16 || box.max.x >= halfX - .16
      || box.min.z <= -halfZ + .16 || box.max.z >= halfZ - .16
      || yardBox.intersectsBox(box) || site.buildingBounds.slice(i + 1).some(other => other.intersectsBox(box))) {
      throw new Error(`Зерно ${seed}: занято место постройки ${i}`);
    }
  }
  for (const line of site.utilities.fallObstacles) for (const building of site.buildings.boxes) {
    if (line.root.name === 'garage-power' && building.root === site.buildings.garage?.group) continue;
    if (line.box.intersectsBox(building.box))
      throw new Error(`Зерно ${seed}: ${line.utility} пересекает ${building.root.name}`);
  }
  const obstacles = [...site.staticBoxes, { box: yardBox }];
  const models = resources.map((resource, i) => mapleSiteGeometry(resource, crowns[i]));
  const thinCuts = resources.map((resource, i) => thin(choices[i].r) ? yardFellingCuts(resource) : []);
  const order = choices.map((_, i) => i).sort((a, b) => choices[a].r - choices[b].r);
  const { zones } = engineeringYardAccess(site, woodyard, []);
  if (!zones.every(Boolean)) throw new Error(`Зерно ${seed}: зоны двора недоступны до посадки: ${zones}`);
  const rejected = { planting: 0, zones: 0, stands: 0, felling: 0 };
  for (let attempt = 0; attempt < 36; attempt++) {
    const trees = [], slots = new Set(plantingZones.keys());
    for (const i of order) {
      const model = models[i];
      // Начинаем с делянок двора, а не с равномерной россыпи точек.
      const shuffled = [...slots].map(slot => ({ slot, rank: rnd() })).sort((a, b) => a.rank - b.rank);
      let found = false;
      for (const { slot } of shuffled) {
        const anchor = plantingZones[slot];
        for (let n = 0; n < 18; n++) {
          const x = anchor.x + (rnd() - .5) * 5, z = anchor.z + (rnd() - .5) * 4;
          if (Math.abs(x) >= 19 || Math.abs(z) >= 11.5 || Math.hypot(x, z) <= 2
            || trees.some(({ base }) => Math.hypot(x - base.x, z - base.z) < 3)
            || site.paths.blocks(x, z, choices[i].r + .15) || !site.walkable(x, z) || !woodyard.canWalk(x, z)) continue;
          const base = V(x, 0, z);
          if (obstacles.some(({ box }) => mapleIntersects(model, base, box))) continue;
          const trunk = model.trunkBounds.clone().translate(base);
          if (trees.some(tree => trunk.intersectsBox(tree.trunk))) continue;
          const cuts = thin(choices[i].r) && needsClearFall(obstacles, base)
            ? thinCuts[i].filter(cut => clearYardFall(cut, base, obstacles)) : null;
          if (cuts && !cuts.length) continue;
          trees.push({ i, base, trunk, cuts, resource: resources[i] });
          slots.delete(slot);
          found = true;
          break;
        }
        if (found) break;
      }
      if (!found) break;
    }
    if (trees.length !== choices.length) { rejected.planting++; continue; }
    const access = engineeringYardAccess(site, woodyard, trees);
    if (!access.zones.every(Boolean)) { rejected.zones++; continue; }
    if (!access.sides.every(sides => sides.some(Boolean))) { rejected.stands++; continue; }
    if (!trees.every((tree, i) => {
      if (!tree.cuts) return true;
      const neighbors = trees.filter(other => other !== tree).map(other => ({ box: other.trunk }));
      return tree.cuts.some(cut => access.sides[i][cut.side] && clearYardFall(cut, tree.base, neighbors));
    })) { rejected.felling++; continue; }
    return trees.sort((a, b) => a.i - b.i).map(({ i, base }) => ({ ...choices[i], x: base.x, z: base.z }));
  }
  throw new Error(`Не удалось разместить десять клёнов для зерна ${seed}: ${JSON.stringify(rejected)}`);
}
