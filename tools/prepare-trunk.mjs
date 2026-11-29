import * as THREE from 'three';
import { BARK_TILE } from '../src/bark.js';
import { random } from '../src/random.js';

const rand = (a, b) => a + random() * (b - a);
const ANGLES = 720;
const TWIN = 0.35;  // какая доля деревьев — двойной ствол от общего комля

// Один ствол низа до высоты height. Сечение — не круг: эллипс, вытянутый в случайную сторону, и бугры
// от старых сучков (profile — радиус по азимуту, самый большой — radius). У земли ствол раздаётся
// корневыми лапами: 4–7 рёбер, между ними впадины. Кверху лапы сходят на нет рёбрами по стволу,
// а у земли часть из них уходит в стороны корнями (lobes — где и какие).
// center(y) — ось ствола на высоте y. У ствола двойного дерева лапы только с наружной стороны
// (outward — азимут, куда она смотрит): с другой стороны к нему прирос второй ствол.
// outline(a, y) — радиус ствола на высоте y по азимуту a от оси.
function stemData(radius, outward = null) {
  const flat = rand(0.04, 0.12);
  const turn = random() * Math.PI;
  const bumps = Array.from({ length: 2 + Math.floor(random() * 3) }, () => ({
    at: random() * Math.PI * 2, h: rand(0.02, 0.07), w: rand(0.15, 0.4),
  }));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const raw = (a) => bumps.reduce(
    (r, b) => r + b.h * Math.exp(-((wrap(a - b.at) / b.w) ** 2)),
    1 - (flat * (1 - Math.cos(2 * (a - turn)))) / 2,
  );
  // Сечение считается при каждой проверке кубика, поэтому оно заранее разложено по углам.
  const table = (f) => Float32Array.from({ length: ANGLES }, (_, i) => f((i / ANGLES) * 2 * Math.PI));
  const shapeTable = table(raw);

  // Лапы стоят примерно поровну по кругу (или по наружной половине). size — насколько лапа у земли
  // выступает (доля радиуса), fade — за какую высоту она ослабевает в e раз, w — её ширина по углу.
  // У части лап над землёй выходит корень: лапа у самой земли тянется дальше узким низким гребнем.
  // root — на сколько дальше (м), rootH — на какой высоте корень сходит на нет, ширина — вдвое уже лапы.
  const count = outward === null ? 4 + Math.floor(random() * 4) : 2 + Math.floor(random() * 3);
  const phase = outward === null ? random() * Math.PI * 2 : outward - Math.PI / 2;
  const spread = outward === null ? 2 * Math.PI : Math.PI;
  const lobes = Array.from({ length: count }, (_, i) => {
    const at = phase + ((i + (outward === null ? 0 : 0.5) + rand(-0.3, 0.3)) / count) * spread;
    const w = rand(0.18, 0.32);
    const ridge = (width) => table((a) => Math.exp(-((wrap(a - at) / width) ** 2)));
    return {
      at, size: rand(0.3, 0.8), fade: rand(0.25, 0.5), w, ridge: ridge(w),
      root: random() < 0.5 ? rand(0.12, 0.3) : 0, rootH: rand(0.06, 0.12), narrow: ridge(w * 0.45),
    };
  });

  return { radius, shapeTable, lobes, flare: rand(0.08, 0.15) };
}

// Низ дерева до высоты height: один ствол или (TWIN — как часто) два от общего комля. Кверху ствол
// тоньшает и клонится в сторону leanAz, всё круче. Два ствола ниже развилки срослись, и сечение там
// восьмёркой, выше расходятся под углом. Ствол потолще стоит ближе к общей оси, второй уходит вбок.
// При узком угле в развилке зажата кора: её щель уходит от развилки вниз между стволами, и ниже
// развилки на эту глубину стволы держатся друг за друга только краями, а не срослись.
// stems — стволы, of(x, y, z) — к какому стволу относится точка, bits — маска стволов, в которых она.
export function trunkData(radius, height, leanAz) {
  const slope = Math.tan(THREE.MathUtils.degToRad(rand(1, 4)));
  const bow = rand(0, 0.02);
  const data = { radius, height, leanAz, slope, bow };
  if (random() >= TWIN) return { ...data, stems: [stemData(radius)] };
  const fork = rand(0.3, 2.8);
  const r1 = radius * rand(0.68, 0.78), r2 = r1 * rand(0.75, 1);
  const az = random() * Math.PI * 2;
  const angle = rand(0.25, 0.8);
  const stems = [stemData(r1, az + Math.PI), stemData(r2, az)];
  const depth = angle < 0.5 ? Math.min(fork, rand(0.15, 0.6)) : 0;
  return { ...data, stems, fork, angle, az, depth };
}

export function preparePlain(shape, height) {
  // Объём и центр каждого ствола: кольца по высоте, в кольце — точки по углу и радиусу.
  // У двойного дерева точка идёт тому стволу, в котором она глубже (shape.of), как и кубики.
  const LAYERS = 64, ANGLES = 48, RINGS = 8, dy = height / LAYERS, da = (2 * Math.PI) / ANGLES;
  const stems = shape.stems.map(() => ({ volume: 0, moment: new THREE.Vector3() }));
  shape.stems.forEach((stem, s) => {
    const own = stems[s];
    for (let l = 0; l < LAYERS; l++) {
      const y = (l + 0.5) * dy, c = stem.center(y);
      for (let a = 0; a < ANGLES; a++) {
        const angle = (a + 0.5) * da, R = stem.outline(angle, y), dr = R / RINGS;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        for (let q = 0; q < RINGS; q++) {
          const r = (q + 0.5) * dr, x = c.x + r * cos, z = c.z + r * sin;
          if (shape.stems.length > 1 && (shape.of(x, y, z) !== s || shape.seam(x, y, z))) continue;
          const dv = r * dr * da * dy;
          own.volume += dv;
          own.moment.x += x * dv;
          own.moment.y += y * dv;
          own.moment.z += z * dv;
        }
      }
    }
  });
  return { geometry: plainGeometry(shape, height), stems };
}

// Кора нетронутого ствола: у каждого ствола трубка по контуру outline, кольца гуще у земли, где лапы.
// Развёртка коры та же, что у кубиков (buildChunk): u — путь по окружности, v — высота минус спуск по лапе.
const PLAIN_ANGLES = 40;
const PLAIN_YS = [0, 0.03, 0.07, 0.12, 0.18, 0.26, 0.36, 0.5, 0.7, 0.95, 1.3, 1.7, 2.1, 2.5, 2.9];
function plainGeometry(shape, height) {
  const ys = [...PLAIN_YS.filter((y) => y < height), height];
  const pos = [], nor = [], uv = [], index = [];
  for (const stem of shape.stems) {
    const first = pos.length / 3;
    for (const y of ys) {
      const c = stem.center(y), size = stem.scale(y);
      for (let a = 0; a <= PLAIN_ANGLES; a++) {
        const angle = (a / PLAIN_ANGLES) * 2 * Math.PI, R = stem.outline(angle, y);
        pos.push(c.x + R * Math.cos(angle), y, c.z + R * Math.sin(angle));
        nor.push(...stem.normal(angle, y, R));
        const down = Math.max(0, R - size * stem.profile(angle));
        uv.push((angle * stem.radius) / BARK_TILE, (y - down) / BARK_TILE);
      }
    }
    const row = PLAIN_ANGLES + 1;
    for (let l = 0; l + 1 < ys.length; l++) {
      for (let a = 0; a < PLAIN_ANGLES; a++) {
        const v = first + l * row + a;
        index.push(v, v + row, v + 1, v + 1, v + row, v + row + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
