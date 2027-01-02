import * as THREE from 'three';
import { EYE } from './player.js';
import { makePanorama, RINGS } from './panorama.js';
import { generator } from './random.js';
import { buildVillageGround, villageHeight } from './village-ground.js';

// Ширина в метрах и положение основания от верхней кромки рисунка.
const art = {
  blue: [24, .863], green: [19.8, .875], brick: [22.4, .861],
  'house-log': [27, .925], 'house-yellow': [26, .898], 'house-plum': [20, .931], 'house-veranda': [20.5, .929],
  pear: [19, .963], rowan: [19.6, .93], berry: [18, .908], apples: [20.5, .932],
  plums: [20, .925], orchard: [21, .915], cherries: [20.5, .924],
  woodshed: [14, .911], apple: [5.3, .936], lilac: [3.6, .91],
  truck: [6.6, .894], tractor: [5.35, .983],
};
const gardens = ['rowan', 'orchard', 'cherries', 'berry', 'pear', 'apples', 'plums'];

// Север, восток, улица у ворот, запад. Зерно 27 открывает вид с кирпичным домом.
const layouts = [
  ['house-log', 'apples', 'house-yellow', 'plums'],
  ['rowan', 'house-veranda', 'green', 'plums'],
  ['house-plum', 'apples', 'blue', 'cherries'],
  ['house-log', 'pear', 'brick', 'berry'],
  ['green', 'house-plum', 'blue', 'brick'],
  ['house-veranda', 'brick', 'green', 'house-log'],
  ['blue', 'house-yellow', 'brick', 'house-plum'],
  ['house-plum', 'green', 'house-log', 'house-veranda'],
  ['apples', 'plums', 'berry', 'rowan'],
  ['cherries', 'berry', 'pear', 'orchard'],
  ['plums', 'pear', 'rowan', 'apples'],
  ['apples', 'plums', 'orchard', 'cherries'],
];

export function planVillage(seed) {
  const sides = layouts[seed % layouts.length];
  const spare = gardens.filter(name => !sides.includes(name));
  const plots = [];
  function place(name, degrees, radius, scale = 1) {
    const width = art[name][0] * Math.abs(scale);
    plots.push({ name, angle: THREE.MathUtils.degToRad(degrees), radius, width, flip: scale < 0, half: width / (2 * radius) });
  }
  const [north, east, street, west] = sides;
  place(north, -3, 33);
  place(east, 80, 32);
  // Гараж или край сада за припаркованной машиной, окна ближе к середине.
  const reverse = ['blue', 'house-log', 'house-veranda'].includes(street);
  place(street, street === 'blue' ? 171 : 178, 43, reverse ? -1 : 1);
  place(west, 281, 32, -1);

  // Рисунок занимает только одно место в круге. Оба конца дороги остаются открытыми.
  place(spare.shift(), 40, 37, 1.13);
  place(spare.shift(), 143, 47, -1.04);
  if (spare.length > 1) {
    place(spare.shift(), 221, 46, 1.13);
    place('woodshed', 211, 37, -.91);
  } else place('woodshed', 221, 37, -1.16);
  place(spare.shift(), 321, 37, -1.13);
  place('lilac', 20, 29);
  place('apple', 304, 29);

  const name = generator(seed + 1)() < .5 ? 'truck' : 'tractor';
  const vehicle = { name, x: 6.4, z: 25.8, length: name === 'truck' ? 5.65 : 3.85 };
  return { plots, vehicle };
}

function plotGeometry({ name, angle, radius, width, flip, half }, height) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, Math.ceil(width * 2.7), 5, true,
    Math.PI + angle - half, 2 * half).scale(-1, 1, 1);
  const { uv, position } = geometry.attributes;
  const tint = gardens.includes(name) ? new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3) : null;
  const base = villageHeight(radius * Math.sin(angle), -radius * Math.cos(angle));
  // К земле прижимаем только низ рисунка. Конёк крыши остаётся прямым.
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i), t = u * width + THREE.MathUtils.radToDeg(angle);
    const foot = villageHeight(position.getX(i), position.getZ(i)) + .038 * Math.sin(2.4 * t) + .028 * Math.cos(5.5 * t);
    const dy = height * (v + art[name][1] - 1) - (tint ? .045 : 0);
    position.setY(i, dy + THREE.MathUtils.lerp(foot, base, THREE.MathUtils.smoothstep(v, 0, .4)));
    if (tint) {
      const shade = .48 + .52 * THREE.MathUtils.smoothstep(dy, 0, .54);
      tint.setXYZ(i, shade, shade, shade);
    }
    if (flip) uv.setX(i, 1 - u);
  }
  if (tint) geometry.setAttribute('color', tint);
  return geometry;
}

async function illustration(loader, item) {
  const { name, width = art[name][0] } = item;
  const map = await loader.loadAsync(`assets/village/${name}.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const h = width * map.image.height / map.image.width;
  const geometry = item.radius ? plotGeometry(item, h) : new THREE.PlaneGeometry(width, h).rotateY(Math.PI);
  const up = geometry.attributes.normal;
  for (let i = 0; i < up.count; i++) up.setXYZ(i, 0, 1, 0);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
    map, alphaTest: .47, alphaToCoverage: true, vertexColors: geometry.hasAttribute('color'),
  }));
  mesh.name = name;
  if (!item.radius) {
    const { x, z } = item;
    mesh.position.set(x, villageHeight(x, z) + (art[name][1] - .5) * h, z);
  }
  return mesh;
}

export async function buildVillage(seed, wear) {
  const plan = planVillage(seed), loader = new THREE.TextureLoader();
  const [name, radius, far] = RINGS.far;
  const village = new THREE.Group();
  village.name = 'village';
  const pictures = [...plan.plots, plan.vehicle].map(item => illustration(loader, item));
  const horizon = makePanorama(name, { radius, far, eye: EYE });
  const [[ring, ...neighbors], { ground, grass }] = await Promise.all([
    Promise.all([horizon, ...pictures]),
    Promise.resolve(wear).then(map => buildVillageGround(plan, radius * 2, map)),
  ]);
  ring.rotation.y = Math.PI / 2;
  const scenery = new THREE.Group();
  scenery.name = 'village-pictures';
  scenery.add(...neighbors);
  village.add(ground, grass, ring, scenery);
  return village;
}
