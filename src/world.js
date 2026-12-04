import * as THREE from 'three';
import { NO_GRASS } from './device.js';
import { YARD } from './fence.js';
import { makeGround, makeTufts, makeTuftsInSteps, noise } from './grass.js';
import { grassTufts, mugwortTufts, nettleTufts, tansyTufts, dandelionTufts, cloverTufts, yarrowTufts } from './meadow-plants.js';

export { makeWorld, RINGS } from './world-light.js';

// Трава густая во всём дворе и редеет за забором на 8 м.
export const fenced = (x, z) => 1 - 0.85 * THREE.MathUtils.smoothstep(Math.max(Math.abs(x) - YARD.w / 2, Math.abs(z) - YARD.d / 2), 0, 8);
// Сколько где растёт, по тому, сколько травы вообще (grass, 0..1). Полынь и крапива растут колониями от корневищ:
// пятна в несколько метров, у каждой свои, между ними их нет.
const colonies = (shift) => (x, z) => THREE.MathUtils.smoothstep(noise(x / 9 + shift, z / 9), 0.6, 0.85);
// Одуванчик низкий и в высокой траве не выживает: растёт там, где трава ниже (тот же шум 5 м, что у пучков).
const lawn = (x, z) => 1 - THREE.MathUtils.smoothstep(noise(x / 5, z / 5), 0.3, 0.6);
// Клевер тоже любит низкую траву, но разрастается куртинами по несколько метров.
const clover = (x, z) => lawn(x, z) * THREE.MathUtils.smoothstep(noise(x / 9 + 240, z / 9), 0.4, 0.7);
// Тысячелистник расползается корневищами редкими широкими пятнами, по всему двору, а не только в низкой траве.
const yarrow = (x, z) => THREE.MathUtils.smoothstep(noise(x / 12 + 190, z / 12), 0.45, 0.8);
// Число пучков — на 1000 м² там, где трава густая; высокие сорняки (tall) там, где топчут, не растут.
// lush — как сочная трава меняет густоту: злаков вдвое больше, сорняки и большинство цветов она глушит,
// одуванчик растёт и в ней.
const PLANTS = [[grassTufts, 16000, () => 0.5, false, 1], [mugwortTufts, 1200, colonies(40), true, -1], [nettleTufts, 1200, colonies(90), true, -1],
  [tansyTufts, 800, colonies(140), true, -1], [dandelionTufts, 1200, lawn, false, 0], [cloverTufts, 4000, clover, false, -0.6], [yarrowTufts, 800, yarrow, false, -0.6]];

// Земля со стороной ground метров и трава на квадрате со стороной size. grass(x, z) — сколько здесь травы, 0..1:
// у ствола, под домом, на дороге её нет. trodden(x, z) — насколько здесь топчут, 0..1: там трава низкая;
// lush(x, z) — насколько трава сочная, 0..1 (в лесополосе); litter(x, z) — сколько на земле хвои (в бору). Строить после shapeGround: и земля, и пучки встают по рельефу.
export function makeMeadow(grass, size, ground = 200, { trodden = () => 0, lush = () => 0, exclude = () => false } = {}) {
  const meadow = new THREE.Group().add(makeGround(ground));
  if (NO_GRASS) return meadow;
  return meadow.add(...PLANTS.map(([atlas, perThousand, kind, tall, rich]) => makeTufts(atlas,
    Math.round(perThousand * size * size / 1000), size,
    (x, z) => grass(x, z) * kind(x, z) * (1 + rich * lush(x, z)) * (tall ? 1 - trodden(x, z) : 1), { trodden, lush, exclude })));
}

export async function makeMeadowInSteps(grass, size, ground, { trodden, lush, exclude }, progress) {
  const meadow = new THREE.Group().add(makeGround(ground));
  if (NO_GRASS) return meadow;
  const counts = PLANTS.map(([, perThousand]) => Math.round(perThousand * size * size / 1000));
  const total = counts.reduce((sum, count) => sum + count, 0);
  let done = 0;
  for (const [i, [atlas, , kind, tall, rich]] of PLANTS.entries()) {
    const density = (x, z) => grass(x, z) * kind(x, z) * (1 + rich * lush(x, z)) * (tall ? 1 - trodden(x, z) : 1);
    meadow.add(await makeTuftsInSteps([atlas, counts[i], size, density, { trodden, lush, exclude }],
      part => progress((done + counts[i] * part) / total)));
    done += counts[i];
    await progress(done / total);
  }
  return meadow;
}
