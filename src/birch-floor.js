import * as THREE from 'three';
import { FIRST_ROW, GROVE_DEPTH } from './birch-tree-study.js';
import { generator, smoothNoise } from './random.js';
import { groundAt } from './terrain.js';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const GRASS_HEIGHT = [0.14, 0.62];
const SHADE = [0.43, 0.67, 0.45], SUN = [1.24, 1.45, 0.74];
export const BANK_START = 18, FLOOR_END = 51;

// Передний ряд остаётся на месте; за последним рядом сохраняется ширина опушки.
export function remapDepth(z, fromDepth, toDepth) {
  const offset = z - FIRST_ROW;
  if (offset <= 0 || fromDepth === toDepth) return z;
  return offset < fromDepth ? FIRST_ROW + offset * toDepth / fromDepth : z + toDepth - fromDepth;
}

const rowMask = (x, z) => smooth(z, BANK_START, 25) * (1 - smooth(z, 44, FLOOR_END)) * (1 - smooth(Math.abs(x), 94, 103));
const sunlight = (noise, x, z) => smooth(noise(x / 6, z / 5) + 0.12 * Math.sin(0.82 * z + 0.38 * x), 0.46, 0.82);

export function groveRelief(seed, base, settings) {
  const noise = smoothNoise(generator(seed + 739));
  return (x, z) => {
    const originalZ = remapDepth(z, settings.depth, GROVE_DEPTH);
    const previous = base(x, originalZ);
    if (z < BANK_START || (!settings.hills && !settings.cuts)) return previous;
    const mask = rowMask(x, originalZ);
    if (!mask) return previous;
    // Широкие бугры с более мелкими неровностями сверху.
    const mounds = 1.52 * (noise(x / 3.2, z / 2.7) - 0.5) + 0.48 * (noise(x / 1.35 + 60, z / 1.6) - 0.5);
    // Извилистые промоины с пологими краями и переменной глубиной.
    const meander = (x - 0.70 * z + 4.4 * Math.sin(z * 0.29) + 4 * noise(x / 13, z / 5 + 39)) * 0.28;
    const channels = (1 - smooth(Math.abs(Math.sin(meander)), 0.07, 0.48)) * (0.60 + 0.40 * noise(x / 7 + 30, z / 4));
    return previous + mask * (channels * settings.cuts - mounds * settings.hills);
  };
}

// Прямоугольники вокруг четырёх мазков в общем рисунке 768 × 768. Пустые края оставляют
// место для уменьшения картинки вдали; вертикальная координата рисунка отсчитана сверху.
const tile = (left, top, right, bottom) => ({
  uv: [left / 768, 1 - bottom / 768, right / 768, 1 - top / 768],
  aspect: (right - left) / (bottom - top),
});
const GRASSES = [tile(4, 63, 377, 337), tile(389, 43, 765, 335)];
const TWIGS = [tile(6, 473, 380, 657), tile(398, 464, 754, 668)];

function makeUndergrowth(seed, noise, material, { depth, grassDensity, grassHeight }) {
  const rng = generator(seed + 711), extra = generator(seed + 723);
  const positions = [], uv = [], normals = [], colors = [], indices = [];
  function quad(corners, sprite, tint, flip) {
    const first = positions.length / 3;
    for (const [x, y, z] of corners) {
      positions.push(x, y, z);
      normals.push(0, 1, 0);
      colors.push(...tint);
    }
    let [u0, v0, u1, v1] = sprite.uv;
    if (flip) [u0, u1] = [u1, u0];
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  function grass(x, z, kind, size, turn, flip, light) {
    const green = 0.64 + 0.44 * light;
    const sprite = GRASSES[Number(kind < 0.61)], h = lerp(...GRASS_HEIGHT, size);
    const half = h * sprite.aspect * 0.72, y = groundAt(x, z) - 0.025;
    const tint = [green, Math.min(1.18, green * 1.13), green * 0.87];
    const top = y + h * grassHeight;
    for (const azimuth of [turn, turn + Math.PI / 2]) {
      const dx = half * Math.cos(azimuth), dz = half * Math.sin(azimuth);
      quad([[x - dx, y, z - dz], [x + dx, y, z + dz], [x + dx, top, z + dz], [x - dx, top, z - dz]], sprite, tint, flip);
    }
  }

  const end = remapDepth(FLOOR_END, GROVE_DEPTH, depth);
  const density = grassHeight ? Math.min(1, grassDensity) : 0;
  for (let row = 19; row < end; row += 0.91) {
    for (let col = -103; col < 103; col += 0.96) {
      const x = col + rng() * 0.96, z = row + rng() * 0.91;
      const cover = rng(), kind = rng(), size = rng(), turn = Math.PI * rng(), flip = rng() < 0.5;
      const litter = rng(), litterKind = rng(), length = rng(), angle = rng() * 2 * Math.PI;
      const sampledZ = remapDepth(z, depth, GROVE_DEPTH);
      const light = sunlight(noise, x, sampledZ), mask = rowMask(x, sampledZ);
      if (cover < density * mask * (0.79 - 0.40 * light)) grass(x, z, kind, size, turn, flip, light);
      if (grassHeight && grassDensity > 1) {
        const px = col + extra() * 0.96, pz = row + extra() * 0.91;
        const chance = extra(), plant = extra(), rise = extra(), angle = Math.PI * extra(), mirror = extra() < 0.5;
        const sampleZ = remapDepth(pz, depth, GROVE_DEPTH);
        const sun = sunlight(noise, px, sampleZ);
        if (chance < (grassDensity - 1) * rowMask(px, sampleZ) * (0.79 - 0.40 * sun)) {
          grass(px, pz, plant, rise, angle, mirror, sun);
        }
      }
      if (litter < mask * 0.46 * (1 - 0.32 * light)) {
        const sprite = TWIGS[Number(litterKind < 0.55)], half = 0.19 + 0.63 * length, depth = half / sprite.aspect;
        const dx = Math.cos(angle), dz = Math.sin(angle), tone = 0.50 + 0.42 * light;
        const corners = [[-half, -depth], [half, -depth], [half, depth], [-half, depth]].map(([u, v]) => {
          const px = x + dx * u - dz * v, pz = z + dz * u + dx * v;
          return [px, groundAt(px, pz) + 0.024, pz];
        });
        quad(corners, sprite, [tone * 1.05, tone, tone * 0.87], flip);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const floor = new THREE.Mesh(geometry, material);
  floor.receiveShadow = true;
  return floor;
}

export function prepareGroveFloor(seed, ground) {
  const baseGround = ground.material, points = ground.geometry.attributes.position;
  const colors = new THREE.BufferAttribute(new Float32Array(points.count * 3), 3);
  colors.setUsage(THREE.DynamicDrawUsage);
  ground.geometry.setAttribute('color', colors);
  ground.material = baseGround.clone();
  ground.material.vertexColors = true;
  ground.material.onBeforeCompile = baseGround.onBeforeCompile;
  ground.material.customProgramCacheKey = baseGround.customProgramCacheKey;

  const map = new THREE.TextureLoader().load('assets/textures/birch-floor.png');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.44 });
  // Обе стороны травы получают тот же свет сверху, что и лежащие ветки.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  const noise = smoothNoise(generator(seed + 719));
  let paintedDepth;
  return function plant(settings) {
    const { depth } = settings;
    if (paintedDepth !== depth) {
      for (let i = 0; i < points.count; i++) {
        const x = points.getX(i), z = remapDepth(points.getZ(i), depth, GROVE_DEPTH);
        const mask = rowMask(x, z), light = mask ? sunlight(noise, x, z) : 0;
        for (let c = 0; c < 3; c++) colors.array[3 * i + c] = lerp(1, lerp(SHADE[c], SUN[c], light), mask);
      }
      colors.needsUpdate = true;
      paintedDepth = depth;
    }
    const floor = makeUndergrowth(seed, noise, material, settings);
    floor.name = 'birch-undergrowth';
    return floor;
  };
}
