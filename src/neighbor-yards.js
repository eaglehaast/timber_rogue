import * as THREE from 'three';
import { buildYardBanya, planYardBanya } from './banya.js';
import { makeNeighborFence, GATES, WICKET, YARD } from './fence.js';
import { buildHouse, logMaterials, planHouse, PLINTH, R } from './house.js';
import { Smoke } from './smoke.js';
import { buildOuthouse, outhouseShoreLimit, planOuthouse } from './outhouse.js';
import { porchReach } from './porch.js';
import { generator } from './random.js';
import { buildShed, planShed } from './shed.js';
import { decal, merge, tiles } from './surface.js';
import { groundAt, height } from './terrain.js';

const [plants, soil, appleBark, cherryBark, pathDirt] = tiles([
  'assets/textures/neighbor-garden.webp', 'assets/textures/neighbor-soil.webp',
  'assets/textures/neighbor-apple-bark.webp', 'assets/textures/neighbor-cherry-bark.webp',
  'assets/textures/neighbor-footpath.webp',
]);
const plantMaterial = new THREE.MeshLambertMaterial({ map: plants, alphaTest: 0.43, side: THREE.DoubleSide });
const soilMaterial = new THREE.MeshLambertMaterial({ map: soil });
const footpathMaterial = decal(pathDirt);
const barkMaterials = [appleBark, cherryBark].map(map => new THREE.MeshLambertMaterial({ map }));
const logs = logMaterials(1.08);
const UP = new THREE.Vector3(0, 1, 0), TAU = 2 * Math.PI;

export function planNeighborYards(seed, river) {
  return [-1, 1].map((sign, index) => {
    const neighborSeed = seed + 3013 + 7919 * index;
    const rnd = generator(neighborSeed + 21);
    const plan = planHouse(neighborSeed, { doorWall: sign < 0 ? 'right' : 'left' });
    const house = buildHouse(plan, { logs, logDetail: { step: 0.54, sides: 12 }, Smoke });
    const front = YARD.d / 2;
    const x = sign * (YARD.w / 2 + 11.6 + rnd() * 1.6);
    const z = front - (index ? 5.9 : 4.7) - rnd() * 0.8 - plan.d / 2;
    const box = new THREE.Box3().setFromObject(house);
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const pad = { x: x + center.x, z: z + center.z, w: size.x + 0.25, d: size.z + 0.25 };
    const door = plan.openings.find(opening => opening.kind === 'door');
    const porch = { x: x - sign * (plan.w / 2 + R + porchReach(plan.tambour, PLINTH + door.bottom)), z: z + door.at };
    const toiletX = sign * (index ? 32.1 : 31.9);
    const toiletZ = Math.max(index ? -10.9 : -11.72, outhouseShoreLimit(toiletX, river) + 0.06);
    const outhouse = planOuthouse({ seed: neighborSeed, street: front, river, x: toiletX, z: toiletZ, toward: -sign });
    const shed = sign < 0 ? planShed(YARD.w, { x: -36.3, z: -10.3 }) : null;
    const bath = planYardBanya(neighborSeed, index ? 29.1 : -28.9, index ? -7.06 : -7.65, -sign);
    const gate = { ...(index ? GATES : WICKET), at: sign * 29 };
    const pads = [pad, outhouse.pad, bath.pad];
    if (shed) pads.push(shed);
    house.name = index ? 'neighbor-house-east' : 'neighbor-house-west';
    return { seed: neighborSeed, sign, house, porch, gate, bath, outhouse, shed, x, z, pads, front };
  });
}

function card(cell, w, h, x, y, z, yaw, { lean = 0, flat = false, centered = false } = {}) {
  const geometry = new THREE.PlaneGeometry(w, h);
  const uv = geometry.attributes.uv, inset = 6 / 256;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (cell % 4 + inset + uv.getX(i) * (1 - 2 * inset)) / 4,
      (3 - Math.floor(cell / 4) + inset + uv.getY(i) * (1 - 2 * inset)) / 4);
  }
  if (flat) geometry.rotateX(-Math.PI / 2);
  else geometry.translate(0, centered ? 0 : h / 2, 0).rotateZ(lean);
  return geometry.rotateY(yaw).translate(x, y, z);
}

const CULTURES = {
  cabbage: { cell: 0, spacing: 0.44, height: 0.39 },
  onion: { cell: 2, spacing: 0.19, height: 0.45 },
  potato: { cell: 4, spacing: 0.34, height: 0.55 },
  tomato: { cell: 6, spacing: 0.52, height: 1.07 },
};

const potatoRows = count => Array(count).fill('potato');
const GARDEN_BLOCKS = [
  // Длинные полевые ряды в глубине и овощи вдоль края участка.
  { x: -34.4, z: -17.25, length: 14.4, gap: 0.72, rows: [...potatoRows(8), 'cabbage', 'cabbage'] },
  { x: -40.65, z: 2.93, length: 14.8, gap: 0.75, alongZ: true, rows: ['onion', 'cabbage', 'cabbage', 'tomato'] },
  { x: -34.1, z: -5.78, length: 4.5, gap: 0.83, rows: ['onion', 'cabbage', 'cabbage', 'tomato'] },
  { x: -27.13, z: -3.99, length: 2.65, gap: 0.76, rows: ['tomato', 'tomato'] },
  { x: -21.15, z: -7.95, length: 10.4, gap: 0.85, alongZ: true, rows: ['cabbage', 'tomato'] },
  { x: 34.55, z: -16.24, length: 14.7, gap: 0.70, rows: [...potatoRows(9), 'cabbage', 'cabbage', 'onion'] },
  { x: 40.55, z: 2.99, length: 14.6, gap: 0.75, alongZ: true, rows: ['tomato', 'tomato', 'cabbage', 'onion'] },
  { x: 34.8, z: -6.54, length: 5.22, gap: 0.72, rows: ['onion', 'onion', 'cabbage', 'cabbage', 'tomato'] },
  { x: 21.2, z: -7.35, length: 10.9, gap: 0.88, alongZ: true, rows: ['tomato', 'cabbage'] },
];

function gardenPoint({ x, z, alongZ }, along, across) {
  return alongZ ? [x - across, z + along] : [x + along, z + across];
}

function gardenSoil(block) {
  const { length, gap, rows } = block;
  const geometry = new THREE.PlaneGeometry(length, gap * rows.length, Math.ceil(length / 0.28), rows.length * 4)
    .rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = gardenPoint(block, pos.getX(i), pos.getZ(i));
    const phase = uv.getY(i) * rows.length;
    const ridge = Math.sin(Math.PI * (phase - Math.floor(phase))) ** 1.5;
    const endFade = Math.min(1, Math.min(uv.getX(i), 1 - uv.getX(i)) * length / 0.45);
    pos.setXYZ(i, x, groundAt(x, z) + 0.027 + 0.14 * ridge * endFade, z);
    uv.setXY(i, x, -z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function garden(seed, scene) {
  const rnd = generator(seed + 83), beds = [], crops = [], stakes = [];
  for (const block of GARDEN_BLOCKS) {
    const { length, gap, rows } = block;
    beds.push(gardenSoil(block));
    for (const [row, crop] of rows.entries()) {
      const { cell, spacing, height: plantHeight } = CULTURES[crop];
      const across = (row - (rows.length - 1) / 2) * gap;
      const lanes = crop === 'onion' ? [-0.13, 0.13] : [0];
      for (const lane of lanes) {
        for (let along = 0.24; along < length - 0.24; along += spacing) {
          const [x, z] = gardenPoint(block, along - length / 2 + (rnd() - 0.5) * 0.07,
            across + lane + (rnd() - 0.5) * 0.07);
          const h = plantHeight * (0.9 + rnd() * 0.22), y = groundAt(x, z) + 0.12;
          const kind = cell + Math.floor(rnd() * 2), yaw = rnd() * TAU;
          if (crop === 'cabbage') {
            crops.push(card(kind, 1.42 * h, 1.42 * h, x, y + 0.095, z, yaw, { flat: true }));
            crops.push(card(kind, 1.2 * h, 0.57 * h, x, y + 0.012, z, yaw + 0.85));
          } else {
            const w = h * (crop === 'onion' ? 0.62 : crop === 'tomato' ? 0.59 : 1.04);
            for (const angle of [yaw, yaw + Math.PI / 2]) crops.push(card(kind, w, h, x, y, z, angle));
            if (crop === 'potato') {
              crops.push(card(kind, w, h * 0.9, x, y + h * 0.63, z, yaw, { flat: true }));
            }
          }
          if (crop === 'tomato') {
            const [sx, sz] = gardenPoint(block, along - length / 2, across + 0.12);
            stakes.push(limb(new THREE.Vector3(sx, y, sz),
              new THREE.Vector3(sx + (rnd() - 0.5) * 0.16, y + h + 0.21, sz + 0.035), 0.025, 0.017));
          }
        }
      }
    }
  }
  const earth = new THREE.Mesh(merge(beds), soilMaterial);
  earth.name = 'neighbor-garden-beds';
  earth.receiveShadow = true;
  const leaves = new THREE.Mesh(merge(crops), plantMaterial);
  leaves.name = 'neighbor-garden-crops';
  leaves.receiveShadow = true;
  const supports = new THREE.Mesh(merge(stakes), barkMaterials[1]);
  supports.name = 'neighbor-garden-stakes';
  supports.receiveShadow = true;
  scene.add(earth, leaves, supports);
}

function footpath(points, width) {
  const nodes = points.map(({ x, z }) => new THREE.Vector3(x, 0, z));
  const curve = nodes.length === 2 ? new THREE.LineCurve3(...nodes) : new THREE.CatmullRomCurve3(nodes);
  const length = curve.getLength(), steps = Math.max(2, Math.ceil(length / 0.21)), columns = 7;
  const pos = [], uv = [], index = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, center = curve.getPointAt(t), tangent = curve.getTangentAt(t);
    const span = width * (1 + 0.07 * Math.sin(t * length * 1.8));
    for (let j = 0; j < columns; j++) {
      const u = j / (columns - 1), across = span * (u - 0.5);
      const x = center.x - tangent.z * across, z = center.z + tangent.x * across;
      pos.push(x, groundAt(x, z) + 0.025, z);
      uv.push(u, t * length / 1.8);
      if (!i || !j) continue;
      const b = i * columns + j, a = b - columns;
      index.push(a - 1, a, b - 1, a, b, b - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function yardPaths({ sign, front, gate, porch, bath, outhouse, shed }) {
  const at = (x, z) => ({ x: sign * x, z });
  const porchTurn = at(24.9, porch.z);
  const bathTurn = { x: bath.approach.x - sign * 0.14, z: bath.approach.z };
  const shedTurn = at(25.3, -10.22);
  const toiletTurn = at(25.55, outhouse.z);
  const gardenTurn = at(25.55, sign < 0 ? -13.35 : -11.71);
  const spine = [{ x: gate.at, z: front - 0.08 }, at(26, 10.1), at(24.8, 7.6), porchTurn,
    at(25.15, -2.52), bathTurn];
  if (shed) spine.push(shedTurn);
  spine.push(toiletTurn, gardenTurn, at(25.7, -19.5));
  const paths = [footpath(spine, 1.03), footpath([porchTurn, porch], 0.93),
    footpath([toiletTurn, outhouse.approach], 0.73),
    footpath([gardenTurn, at(41.55, gardenTurn.z)], 0.46)];
  if (shed) paths.push(footpath([shedTurn, at(30.3, -10.61), shed.approach], 0.82));
  return paths;
}

function limb(from, to, radius, tip) {
  const delta = to.clone().sub(from);
  const length = delta.length();
  const geometry = new THREE.CylinderGeometry(tip, radius, length, 7);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * length / 0.48);
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, delta.normalize()));
  return geometry.applyMatrix4(turn).translate(...from.clone().lerp(to, 0.5).toArray());
}

function orchardTree(x, z, scale, species, rnd, branches, leaves, screen) {
  const y = groundAt(x, z) - 0.035, apple = species === 0;
  const point = (dx, dy, dz) => new THREE.Vector3(x + dx * scale, y + dy * scale, z + dz * scale);
  const crotch = point(0.06, 1.08, 0.03), top = point(-0.08, 2.67, -0.02);
  const radius = scale * (apple ? 0.13 : 0.095);
  const spread = (apple ? 1.42 : 1.05) * (screen ? 1.19 : 1);
  branches.push(limb(point(0, 0, 0), crotch, radius, radius * 0.74), limb(crotch, top, radius * 0.74, radius * 0.16));
  const phase = rnd() * TAU;
  for (let b = 0; b < 7; b++) {
    const angle = phase + b * 2.4, dx = Math.cos(angle), dz = Math.sin(angle);
    const rise = 0.95 + b * 0.15, width = spread * (0.87 + rnd() * 0.27 - b * 0.035);
    const start = crotch.clone().lerp(top, 0.045 + b * 0.085);
    const joint = point(dx * width * 0.47, (screen ? 1.09 : 1.42) + rise * 0.54, dz * width * 0.47);
    const tip = point(dx * width, (screen ? 1.02 : 1.25) + rise, dz * width);
    branches.push(limb(start, joint, radius * 0.41, radius * 0.25), limb(joint, tip, radius * 0.25, radius * 0.055));
    for (const side of [-1, 0, 1]) {
      const twig = tip.clone().addScaledVector(point(-dz * side * 0.57, 0.23 + rnd() * 0.27, dx * side * 0.57).sub(point(0, 0, 0)), 1);
      branches.push(limb(joint, twig, radius * 0.13, radius * 0.022));
      for (let j = 0; j < 8; j++) {
        const at = joint.clone().lerp(twig, 0.38 + j * 0.105);
        at.x += (rnd() - 0.5) * 0.54 * scale;
        at.z += (rnd() - 0.5) * 0.54 * scale;
        at.y += (rnd() - 0.5) * 0.42 * scale;
        const h = scale * (screen ? 0.73 + 0.56 * rnd() : 0.56 + 0.45 * rnd());
        const cell = 8 + 3 * species + Math.floor(rnd() * 3);
        leaves.push(card(cell, h * 0.66, h, at.x, at.y, at.z, rnd() * TAU, { lean: 2.6 * (rnd() - 0.5) }));
      }
      if (side && rnd() > 0.31) {
        const size = scale * (apple ? 0.13 : 0.084), fruit = twig.clone().lerp(joint, 0.16);
        for (const angle of [phase, phase + Math.PI / 2]) {
          leaves.push(card(14 + species, size, size, fruit.x, fruit.y - 0.16 * scale, fruit.z, angle, { centered: true }));
        }
      }
    }
  }
}

const ORCHARD = [
  [-39.4, -5.8, 1.39, 0, true], [-38.95, -11.65, 1.27, 0, true], [-42.55, -17.95, 1.1, 0],
  [42.7, -19.35, 1.14, 1], [34, -10.3, 1.22, 1], [38.25, -6.7, 1.24, 1, true],
  [39.7, -5.57, 1.31, 0, true], [42.7, -13.45, 1.17, 0],
];
// Вдоль общего забора стволы смещены вглубь участка попеременно.
const FENCE_TREES = [
  [-23.45, -17.7, 1.43, 0], [-24.35, -13.4, 1.27, 1], [-22.55, -9.25, 1.54, 0],
  [-23.6, -5.0, 1.36, 1], [-22.8, -1.05, 1.61, 0], [-24.1, 3.65, 1.24, 1], [-22.75, 7.6, 1.35, 0],
  [22.9, -17.4, 1.34, 1], [24.35, -14.05, 1.5, 0], [22.9, -9.85, 1.47, 1],
  [23.65, -5.65, 1.64, 0], [22.65, -1.45, 1.42, 1], [24, 2.85, 1.38, 0], [22.75, 6.8, 1.25, 1],
];

function orchard(seed, scene) {
  const rnd = generator(seed + 132), leaves = [], branches = [[], []], rings = [];
  const trees = [...ORCHARD, ...FENCE_TREES.map(tree => [...tree, true])];
  for (const [x, z, scale, species, screen] of trees) {
    orchardTree(x, z, scale * (0.94 + rnd() * 0.13), species, rnd, branches[species], leaves, screen);
    const ring = new THREE.CircleGeometry(0.54 * scale, 12).rotateX(-Math.PI / 2).translate(x, 0, z);
    const pos = ring.attributes.position, uv = ring.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), pz = pos.getZ(i);
      pos.setY(i, groundAt(px, pz) + 0.022);
      uv.setXY(i, px, -pz);
    }
    ring.computeVertexNormals();
    rings.push(ring);
  }
  for (const [index, sections] of branches.entries()) {
    const wood = new THREE.Mesh(merge(sections), barkMaterials[index]);
    wood.castShadow = wood.receiveShadow = true;
    scene.add(wood);
  }
  const canopy = new THREE.Mesh(merge(leaves), plantMaterial);
  canopy.name = 'neighbor-orchard-canopies';
  canopy.castShadow = canopy.receiveShadow = true;
  const soilRings = new THREE.Mesh(merge(rings), soilMaterial);
  soilRings.receiveShadow = true;
  scene.add(canopy, soilRings);
}

export function buildNeighborYards(sites, river) {
  const scene = new THREE.Group();
  scene.name = 'neighbor-yards';
  for (const site of sites) {
    const inner = site.sign * YARD.w / 2, outer = inner + site.sign * 24;
    site.house.position.set(site.x, height(site.x, site.z), site.z);
    scene.add(site.house, buildYardBanya(site.bath, { Smoke }), buildOuthouse(site.outhouse), makeNeighborFence({
      left: Math.min(inner, outer), right: Math.max(inner, outer), outer,
      front: site.front, shore: river.shore, seed: site.seed,
      gate: site.gate,
      color: site.sign < 0 ? 'vec3(0.22, 0.25, 0.21)' : 'vec3(0.24, 0.20, 0.14)',
    }));
    if (site.shed) scene.add(buildShed(site.shed, site.seed));
  }
  const paths = new THREE.Mesh(merge(sites.flatMap(yardPaths)), footpathMaterial);
  paths.name = 'neighbor-footpaths';
  paths.receiveShadow = true;
  scene.add(paths);
  garden(sites[0].seed, scene);
  orchard(sites[1].seed, scene);
  return scene;
}
