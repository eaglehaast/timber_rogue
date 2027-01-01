import * as THREE from 'three';
import { BARK_TILE } from './bark.js';
import { SPLIT_W, SPLIT_H } from './trunk.js';
import { section } from './axis.js';
export { section } from './axis.js';
import { tiles } from './surface.js';
import { windUniforms, GUST_GLSL } from './wind.js';

export const DENSITY = 750; // кг/м³ — сырая древесина клёна
const UP = new THREE.Vector3(0, 1, 0);

export function trunkProfile(trunk, stem, zone) {
  return (az, s) => {
    const [n, b] = section(trunk, s).frame;
    const world = Math.atan2(n.z * Math.cos(az) + b.z * Math.sin(az), n.x * Math.cos(az) + b.x * Math.sin(az));
    return THREE.MathUtils.lerp(stem.profile(world) / stem.radius, 1, THREE.MathUtils.clamp((s - zone) / 1.5, 0, 1));
  };
}

// Древесина оси part.axis от part.from до part.to кусками по STEP: each(масса, середина, длина, радиус,
// касательная, номер точки оси, с которой кусок начинается). То, что сидит внутри родителя, и ствол ниже зоны
// (его считают кубики) не в счёт.
export function segments({ axis: a, from = 0, to = a.len }, zone, each) {
  const inside = a.parent ? section(a.parent, a.attach).r : 0;
  for (let i = 0; i < a.points.length - 1; i++) {
    const q = a.points[i], next = a.points[i + 1];
    const s0 = Math.max(q.s, from, inside), s1 = Math.min(next.s, to);
    if (s1 <= s0 || (a.stem !== undefined && q.p.y < zone)) continue;
    const k0 = (s0 - q.s) / (next.s - q.s), k1 = (s1 - q.s) / (next.s - q.s);
    const mid = q.p.clone().lerp(next.p, (k0 + k1) / 2);
    each(DENSITY * Math.PI * q.r * q.r * (s1 - s0), mid, s1 - s0, q.r, q.t, i);
  }
}

// Точка оси на длине дуги s — такая же, как в points: центр, касательная, рамка и радиус.
export function pointAt(axis, s) {
  const at = section(axis, s);
  return { s, p: at.center, t: at.tangent, n: at.frame[0], b: at.frame[1], r: at.r };
}

// Радиус коры оси a в точке q (её s и r) по азимуту az в рамке оси: у оси с воротником основание раздуто,
// у ствола сечение — по профилю.
export function girth(a, q, az) {
  if (a.spread) {
    const oval = .13 * (1 - THREE.MathUtils.smoothstep(q.s, 0, .78 * a.spread.span));
    return q.r * (1 + oval * Math.cos(az - a.spread.angle) ** 2);
  }
  const collar = a.joint === 'collar' ? 1 + 0.35 * Math.exp(-q.s / (2 * a.points[0].r)) : 1;
  return q.r * collar * (a.profile ? a.profile(az, q.s) : 1);
}

// Кора: каждая ось — одна трубка по своей кривой от from до to (parts — { axis, from, to }), в рамке оси,
// с профилем сечения. У оси с воротником трубка у основания раздута. Начало оси сидит на оси родителя,
// внутри него, — стык без щели. Текстура в метрах: по кругу — по среднему радиусу оси, вдоль — по длине
// дуги, поэтому у отпиленного куска кора та же, что была на дереве. Толстый конец оси (сломанная вершина,
// сухой пенёк) закрыт крышкой из коры, а где ось перепилили (cutFrom, cutTo) — торцом с кольцами:
// это вторая группа граней, со своим материалом. Кольца по торцу — как на срезе кубиков: по кругу
// доля оборота, от коры (0) к сердцевине (1). Трубка каждого куска строится раз: кусок не меняется, а когда
// ось перепиливают, на её месте появляются новые куски, — так перепиленная крона одевается быстро.
const STAGE = [[0.02, 0.045], [0.05, 0.09], [0.16, 0.22]];
const ramp = (r, [lo, hi]) => THREE.MathUtils.smoothstep(r, lo, hi);
function stage(a, s, r) {
  const own = ramp(r, STAGE[0]) + (a.level === 0 ? ramp(r, STAGE[1]) : ramp(r, STAGE[2]));
  if (!a.parent) return own;
  // Ветка выходит из коры родителя на расстоянии его радиуса от его оси; кору родителя там считаем один раз.
  if (!a.barkBase) {
    const r = section(a.parent, a.attach).r;
    a.barkBase = { from: r, stage: stage(a.parent, a.attach, r) };
  }
  return own + Math.max(0, a.barkBase.stage - own) * Math.exp(-Math.max(0, s - a.barkBase.from) / a.points[0].r);
}

const tubes = new WeakMap();
export function barkGeometry(parts) {
  const list = parts.map((part) => {
    if (!tubes.has(part)) tubes.set(part, tube(part));
    return tubes.get(part);
  });
  const size = (key) => list.reduce((n, t) => n + t[key].length, 0);
  const pos = new Float32Array(size('pos')), normal = new Float32Array(size('pos')), uv = new Float32Array(size('uv'));
  const blend = new Float32Array(size('blend'));
  const bark = size('index'), ends = bark + size('grain'), index = new Uint32Array(ends + size('split'));
  let v = 0, i = 0, g = bark, w = ends;
  const forks = [];
  for (const [part, t] of list.entries()) {
    const { axis } = parts[part];
    if (axis.parent?.bark && axis.stem === undefined && axis.points[0].r >= .02) forks.push({ part, start: v, end: v + t.skinCount });
    pos.set(t.pos, v * 3);
    normal.set(t.normal, v * 3);
    uv.set(t.uv, v * 2);
    blend.set(t.blend, v);
    for (const k of t.index) index[i++] = k + v;
    for (const k of t.grain) index[g++] = k + v;
    for (const k of t.split) index[w++] = k + v;
    v += t.pos.length / 3;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.userData.forks = forks;
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('blend', new THREE.BufferAttribute(blend, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.addGroup(0, bark, 0);
  geometry.addGroup(bark, ends - bark, 1);
  geometry.addGroup(ends, index.length - ends, 2);
  return geometry;
}

// Трубка одного куска оси: точки, нормали, uv и треугольники коры (index), торцов (grain) и стенок раскола
// (split) — номера свои. Раскол вдоль (Kerf.tongue в limbs.js) — полоса поперёк линии d от lo до hi от оси
// на длине оси от from до to. У ближнего куска это язык (tongue) за торцом: кора — только по полосе,
// по краям полосы — стенки раскола, на конце — рваный торец. У дальнего — жёлоб (groove): там кора и торец
// без полосы, стенки смотрят внутрь, на дне жёлоба — рваный торец.
function tube({ axis: a, from = 0, to = a.len, cutFrom, cutTo, tongue, groove }) {
  const pos = [], normal = [], uv = [], blend = [], index = [], grain = [], split = [];
  const r0 = a.points[0].r;
  const sides = THREE.MathUtils.clamp(Math.ceil((2 * Math.PI * r0) / 0.03), 5, 32);
  const every = r0 < 0.02 ? 2 : 1;
  const step = (q, i) => i % every === 0 || i === a.points.length - 1;
  a.mean ??= a.points.filter(step).reduce((m, q) => m + q.r, 0) / a.points.filter(step).length;
  const band = tongue ?? groove, end = tongue ? tongue.to : to;
  const within = (s) => s > from + 1e-6 && s < end - 1e-6;
  const rings = [pointAt(a, from), ...a.points.filter((q, i) => within(q.s) && step(q, i)), pointAt(a, end)];
  if (band) rings.push(...[band.from, band.to].filter(within).map((s) => pointAt(a, s)));
  rings.sort((p, q) => p.s - q.s);
  // Обвод сечения в рамке оси — вершины на равных азимутах (spots), у раскола ещё и там, где край полосы
  // пересекает обвод: от этих вершин и идут его стенки.
  const az = (j) => (j / sides) * 2 * Math.PI;
  const rim = (q, j) => {
    const r = girth(a, q, az(j));
    return [r * Math.cos(az(j)), r * Math.sin(az(j))];
  };
  const flat = (q, { j, f }) => (f ? rim(q, j).map((v, k) => v + (rim(q, j + 1)[k] - v) * f) : rim(q, j));
  const place = (q, [x, y]) => q.p.clone().addScaledVector(q.n, x).addScaledVector(q.b, y);
  const spots = Array.from({ length: sides + 1 }, (_, j) => ({ j, f: 0 }));
  const [dx, dy] = band?.d ?? [1, 0], across = ([x, y]) => y * dx - x * dy, along = ([x, y]) => x * dx + y * dy;
  const kerf = band && pointAt(a, band.from), u = (spot) => along(flat(kerf, spot));
  if (band) {
    for (const c of [band.lo, band.hi]) {
      for (let j = 0; j < sides; j++) {
        const u0 = u({ j, f: 0 }) - c, u1 = u({ j: j + 1, f: 0 }) - c;
        if (u0 * u1 < 0) spots.push({ j, f: u0 / (u0 - u1), c });
      }
    }
    spots.sort((p, q) => p.j + p.f - q.j - q.f);
  }
  // Участок раскола между кольцами p и q: кора там — только по полосе (язык) или только вне её (жёлоб).
  const torn = (p, q) => band && p.s > band.from - 1e-6 && q.s < band.to + 1e-6;
  const keeps = band && spots.slice(1).map((spot, i) => {
    const mid = (u(spots[i]) + u(spot)) / 2;
    return (mid > band.lo && mid < band.hi) === Boolean(tongue);
  });
  rings.forEach((q, k) => {
    const world = (phi) => Math.atan2(q.n.z * Math.cos(phi) + q.b.z * Math.sin(phi), q.n.x * Math.cos(phi) + q.b.x * Math.sin(phi));
    const turn = Math.sign(Math.sin(world(0.1) - world(0)));
    spots.forEach(({ j, f }, i) => {
      const phi = az(j + f), out = q.n.clone().multiplyScalar(Math.cos(phi)).addScaledVector(q.b, Math.sin(phi));
      pos.push(...place(q, flat(q, { j, f })).toArray());
      normal.push(...out.toArray());
      blend.push(stage(a, q.s, q.r));
      if (a.bark) uv.push(((world(0) + turn * phi) * a.bark.radius) / BARK_TILE, (q.s - a.bark.s + a.bark.y) / BARK_TILE);
      else uv.push((phi * a.mean) / BARK_TILE, q.s / BARK_TILE);
      if (k && i < spots.length - 1 && !(torn(rings[k - 1], q) && !keeps[i])) {
        const c = k * spots.length + i, p = c - spots.length;
        index.push(p, p + 1, c, p + 1, c + 1, c);
      }
    });
  });
  // Стенки раскола — от края до края полосы, где он пересёк обвод. Смотрят из языка наружу, а в жёлобе —
  // внутрь. Узор волокон — плитка SPLIT_W × SPLIT_H метров, вытянутая вдоль оси, как у отщепа на стволе.
  for (const c of band ? [band.lo, band.hi] : []) {
    const edge = spots.filter((spot) => spot.c === c).sort((p, q) => across(flat(kerf, p)) - across(flat(kerf, q)));
    const sign = (c === band.lo ? -1 : 1) * (tongue ? 1 : -1);
    const facing = (q) => q.n.clone().multiplyScalar(dx * sign).addScaledVector(q.b, dy * sign);
    for (let e = 0; e + 1 < edge.length; e += 2) {
      for (let k = 1; k < rings.length; k++) {
        if (!torn(rings[k - 1], rings[k])) continue;
        const v = pos.length / 3, corners = [[rings[k - 1], edge[e]], [rings[k - 1], edge[e + 1]], [rings[k], edge[e + 1]], [rings[k], edge[e]]];
        const at = corners.map(([q, spot]) => place(q, flat(q, spot)));
        corners.forEach(([q, spot], m) => {
          pos.push(...at[m].toArray());
          normal.push(...facing(q).toArray());
          blend.push(2);
          uv.push(across(flat(q, spot)) / SPLIT_W, q.s / SPLIT_H);
        });
        const right = at[1].sub(at[0]).cross(at[3].sub(at[0])).dot(facing(rings[k])) > 0;
        split.push(...(right ? [v, v + 1, v + 2, v, v + 2, v + 3] : [v, v + 2, v + 1, v, v + 3, v + 2]));
      }
    }
  }
  // Торец смотрит вдоль оси наружу (out = +1 у конца, −1 у начала): веер треугольников от оси к коре, у каждого
  // своя середина — в полярных координатах середина — целая строка картинки, и общая растянула бы её веером.
  // planes — полуплоскости [nx, ny, c] (оставить x·nx + y·ny ≤ c): по ним торец режется вместе со своими uv.
  const cap = (q, out, planes = []) => {
    const n = q.t.clone().multiplyScalar(out).toArray();
    for (let j = 0; j < sides; j++) {
      let poly = [[0, 0, (j + 0.5) / sides, 1], [...rim(q, j), j / sides, 0], [...rim(q, j + 1), (j + 1) / sides, 0]];
      for (const plane of planes) poly = clip(poly, plane);
      for (let k = 1; k + 1 < poly.length; k++) {
        const v = pos.length / 3;
        for (const [x, y, ...st] of [poly[0], poly[k], poly[k + 1]]) {
          pos.push(...place(q, [x, y]).toArray());
          normal.push(...n);
          blend.push(2);
          uv.push(...st);
        }
        grain.push(...(out > 0 ? [v, v + 1, v + 2] : [v + 2, v + 1, v]));
      }
    }
  };
  // Полоса раскола (strip) и то, что по обе стороны от неё (aside): торец там, где жёлоб, — без полосы.
  const strip = band && [[-dx, -dy, -band.lo], [dx, dy, band.hi]], aside = band && [[[dx, dy, band.lo]], [[-dx, -dy, -band.hi]]];
  const ends = (q, out) => {
    if (groove && q.s > groove.from - 1e-6 && q.s < groove.to + 1e-6) for (const planes of aside) cap(q, out, planes);
    else cap(q, out);
  };
  const last = rings[rings.length - 1];
  if (tongue) {
    cap(pointAt(a, to), 1);
    cap(last, 1, strip);
  } else if (cutTo) ends(last, 1);
  else if (last.r > 0.012) {
    const c = pos.length / 3, base = (rings.length - 1) * spots.length;
    pos.push(...last.p.toArray());
    normal.push(...last.t.toArray());
    blend.push(stage(a, last.s, last.r));
    uv.push(0, 0);
    for (let i = 0; i + 1 < spots.length; i++) index.push(base + i, base + i + 1, c);
  }
  if (cutFrom) ends(rings[0], -1);
  if (groove && groove.to < to - 1e-6) cap(pointAt(a, groove.to), -1, strip);
  return {
    skinCount: rings.length * spots.length,
    pos: Float32Array.from(pos), normal: Float32Array.from(normal), uv: Float32Array.from(uv),
    blend: Float32Array.from(blend),
    index: Uint32Array.from(index), grain: Uint32Array.from(grain), split: Uint32Array.from(split),
  };
}

// Многоугольник poly (вершины [x, y, ...uv]) по одну сторону прямой: где x·nx + y·ny ≤ c (Сазерленд — Ходжман).
function clip(poly, [nx, ny, c]) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], dp = p[0] * nx + p[1] * ny - c, dq = q[0] * nx + q[1] * ny - c;
    if (dp <= 0) out.push(p);
    if (dp * dq < 0) out.push(p.map((v, k) => v + ((q[k] - v) * dp) / (dp - dq)));
  });
  return out;
}

// Листва — отдельные листья из атласов maple-leaf.webp (лицо) и maple-leaf-back.webp (изнанка), их собирает
// tools/leaves.py. У клёна листья супротивные: в каждом узле веточки пара листьев друг против друга, а следующая
// пара повёрнута к ней на четверть оборота. Черешок отходит от веточки вперёд и вбок, лист раскрыт лицом
// к небу и чуть наружу кроны. Лист — одна плоскость с двумя сторонами: сверху видно лицо, снизу — изнанку.
// Нормаль — от середины кроны наружу: крона освещена как одно облако, а не как горсть плоскостей.
// Ветер треплет лист сильнее к кончику (lift — от 0 у черешка до 1 на кончике).
let leafTexture, leafMaterial;
function getLeafTexture() {
  if (!leafTexture) [leafTexture] = tiles(['assets/textures/maple-leaf.webp']);
  return leafTexture;
}
export function getLeafMaterial() {
  if (leafMaterial) return leafMaterial;
  const [leafBack] = tiles(['assets/textures/maple-leaf-back.webp']);
  leafMaterial = new THREE.MeshLambertMaterial({ map: getLeafTexture(), alphaTest: 0.5 });
  leafMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms, { leafBack: { value: leafBack } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
      attribute float lift, back;
      varying float vBack;
      ${GUST_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vBack = back;
      float flutter = (0.02 + windMax * 0.3 * gust(transformed.xz)) * sin(7.0 * windTime + dot(transformed, vec3(5.3, 3.7, 4.1)));
      transformed.xz += windDir * flutter * lift;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      uniform sampler2D leafBack;
      varying float vBack;`)
      .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment
        .replace('texture2D( map, vMapUv )', 'vBack > 0.5 ? texture2D( leafBack, vMapUv ) : texture2D( map, vMapUv )'));
  };
  leafMaterial.customProgramCacheKey = () => 'maple-leaf';
  return leafMaterial;
}
let leaves, leavesLoading;
export function loadLeafAtlas() {
  if (!leavesLoading) leavesLoading = (async () => {
    const response = await fetch('assets/textures/maple-leaf.json');
    if (!response.ok) throw new Error('Не удалось загрузить описание атласа листвы (' + response.status + ')');
    leaves = await response.json();
    return leaves;
  })();
  return leavesLoading;
}
function leafData() {
  if (!leaves) throw new Error('leafData: описание атласа листвы не загружено');
  return leaves;
}
export const leafAtlas = { get map() { return getLeafTexture(); }, get grid() { return leafData().grid; } };
// Листья cards одним куском. cloud — середина кроны: от неё смотрят нормали. У листа две стороны —
// два треугольника на каждую, со своим обходом: лицо видно со стороны face, изнанка — с обратной.
export function leafMesh(cards, cloud) {
  const { grid: [cols, rows], base } = leafData();
  const pos = [], normal = [], uv = [], lift = [], back = [], index = [];
  for (const { at, up, face, cell, h } of cards) {
    const u0 = (cell % cols) / cols, v0 = 1 - (Math.floor(cell / cols) + 1) / rows, [bu, bv] = base[cell];
    const width = new THREE.Vector3().crossVectors(up, face);
    for (const side of [0, 1]) {
      const k = pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const c = at.clone().addScaledVector(width, (u - bu) * h).addScaledVector(up, (v - bv) * h);
        pos.push(...c.toArray());
        normal.push(...c.clone().sub(cloud).normalize().addScaledVector(UP, 1).normalize().toArray());
        uv.push(u0 + u / cols, v0 + v / rows);
        lift.push(Math.max(0, v - bv));
        back.push(side);
      }
      if (side) index.push(k, k + 2, k + 1, k, k + 3, k + 2);
      else index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('lift', new THREE.Float32BufferAttribute(lift, 1));
  geometry.setAttribute('back', new THREE.Float32BufferAttribute(back, 1));
  geometry.setIndex(index);
  return new THREE.Mesh(geometry, getLeafMaterial());
}
