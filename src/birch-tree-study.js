import * as THREE from 'three';
import { generator } from './random.js';
import { groundAt } from './terrain.js';
import { GUST_GLSL, windUniforms } from './wind.js';

// Точка посадки рисунка лежит под комлем, у наклонённых стволов она смещена.
const portrait = (left, top, right, bottom, root, growth, widthScale) => ({
  uv: [left / 2048, 1 - bottom / 1536, right / 2048, 1 - top / 1536],
  aspect: (right - left) / (bottom - top) * widthScale,
  anchor: (root - left) / (right - left),
  growth,
});
const SLENDER_PORTRAITS = [
  portrait(12, 12, 323, 748, 143, 0.82, 0.97),      // молодая, с изгибом
  portrait(1089, 12, 1569, 748, 1376, 1.02, 0.86),  // плакучая
  portrait(12, 780, 518, 1516, 205, 0.97, 0.92),    // от комля два ствола
  portrait(1186, 780, 1635, 1516, 1348, 0.89, 0.92), // узкая крона в сторону
];
const BROAD_PORTRAITS = [
  portrait(347, 12, 1065, 748, 703, 1.06, 0.73),    // зрелая, с крупной развилкой
  portrait(542, 780, 1162, 1516, 974, 1.11, 0.81),  // широкая асимметричная крона
];
const ALL_PORTRAITS = [...SLENDER_PORTRAITS, ...BROAD_PORTRAITS];
export const FIRST_ROW = 28.5, GROVE_DEPTH = 13.7;
const ROWS = [
  { z: FIRST_ROW, h: 13.7, step: 7.7, tint: 0xe9e9d4, portraits: SLENDER_PORTRAITS },
  { z: 35.8, h: 15.1, step: 7.2, tint: 0xd7dfc3, portraits: ALL_PORTRAITS },
  { z: 42.2, h: 16.2, step: 8.2, tint: 0xc4cdb0, portraits: ALL_PORTRAITS },
];
const MAX_TURN = Math.PI / 6;
const WIND_ROWS = [0, 0.26, 0.43, 0.58, 0.73, 0.88, 1];

function batch() {
  const positions = [], uv = [], colors = [], indices = [];
  const pivots = [], bend = [];
  let reach = 0;
  return {
    add(sprite, x, y, z, h, angle, flip, tint) {
      const width = h * sprite.aspect, anchor = flip ? 1 - sprite.anchor : sprite.anchor;
      const left = -width * anchor, right = left + width;
      const dx = Math.cos(angle), dz = Math.sin(angle), first = positions.length / 3;
      let [u0, v0, u1, v1] = sprite.uv;
      if (flip) [u0, u1] = [u1, u0];
      const across = [0, anchor * 0.5, anchor, (1 + anchor) * 0.5, 1];
      const span = across.length;
      for (const [row, rise] of WIND_ROWS.entries()) {
        const stem = THREE.MathUtils.smoothstep(rise, 0.33, 1);
        const canopy = THREE.MathUtils.smoothstep(rise, 0.26, 0.85);
        for (const [col, s] of across.entries()) {
          const offset = left + width * s;
          positions.push(x + offset * dx, y + h * rise, z + offset * dz);
          uv.push(THREE.MathUtils.lerp(u0, u1, s), THREE.MathUtils.lerp(v0, v1, rise));
          colors.push(tint.r, tint.g, tint.b);
          const side = (s - anchor) / (s < anchor ? anchor : 1 - anchor);
          pivots.push(x, z, dx, dz);
          bend.push(stem, canopy * (0.18 + 0.82 * Math.abs(side)), side);
          if (row && col) {
            const corner = first + row * span + col, below = corner - span;
            indices.push(below - 1, below, corner, below - 1, corner, corner - 1);
          }
        }
      }
      reach = Math.max(reach, -left, right);
    },
    mesh(material) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setIndex(indices);
      geometry.setAttribute('birchPivot', new THREE.Float32BufferAttribute(pivots, 4));
      geometry.setAttribute('birchBend', new THREE.Float32BufferAttribute(bend, 3));
      geometry.computeBoundingSphere();
      geometry.boundingSphere.radius += 2 * reach * Math.sin(MAX_TURN / 2) + 0.35;
      return new THREE.Mesh(geometry, material);
    },
  };
}

function movingMaterial(map) {
  // Освещение и просветы уже нарисованы. Рисунки получают оттенок своего плана.
  const material = new THREE.MeshBasicMaterial({
    map, alphaTest: 0.51, vertexColors: true, side: THREE.DoubleSide, toneMapped: false,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 birchPivot;
        attribute vec3 birchBend;
        ${GUST_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 fromRoot = cameraPosition.xz - birchPivot.xy;
        float along = dot(fromRoot, birchPivot.zw) * inversesqrt(max(dot(fromRoot, fromRoot), 0.01));
        float turn = clamp(0.65 * asin(clamp(along, -1.0, 1.0)), -${MAX_TURN.toFixed(8)}, ${MAX_TURN.toFixed(8)});
        float c = cos(turn), s = sin(turn);
        mat2 towardsViewer = mat2(c, s, -s, c);
        transformed.xz = birchPivot.xy + towardsViewer * (transformed.xz - birchPivot.xy);
        vec2 branchSide = towardsViewer * birchPivot.zw;
        float rhythm = windTime * 1.65 + dot(birchPivot.xy, vec2(0.23, -0.31));
        float pulse = windMax * (0.35 + 0.85 * gust(birchPivot.xy));
        float swing = 0.79 * sin(rhythm + 1.1 * birchBend.z)
          + 0.21 * sin(2.8 * rhythm + 2.7 * birchBend.z);
        transformed.xz += windDir * birchBend.x * (0.07 * pulse + 0.018 * sin(rhythm));
        transformed.xz += branchSide * birchBend.y * 0.19 * (0.63 + pulse) * swing;
        transformed.y += 0.053 * birchBend.y * sin(rhythm - 0.55 + 1.4 * birchBend.z);`);
    // У светлой полупрозрачной заливки в просветах срез строже. Плотная белая береста
    // остаётся на месте, а тонким зелёным кончикам достаточно обычного среза.
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float pale = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      diffuseColor.a -= 0.39 * smoothstep(0.37, 0.67, pale);`);
  };
  return material;
}

// У густоты постоянные точки посадки: разреживание убирает часть деревьев,
// а уплотнение занимает просветы. Остальные стволы сохраняют места и рисунки.
function planRows(seed) {
  return ROWS.map((row, i) => {
    const rnd = generator(seed + 317 * (i + 1)), spare = generator(seed + 421 * (i + 1));
    const color = new THREE.Color(row.tint), trees = [], extra = [];
    let deck = [], previous = null;
    function tree(x, scale, sprite, choose) {
      return {
        x, sprite, h: row.h * scale * sprite.growth,
        angle: (choose() - 0.5) * 0.68, offset: (choose() - 0.5) * 3.4, flip: choose() < 0.5,
        tint: color.clone().multiplyScalar(0.82 + choose() * 0.18),
      };
    }
    for (let x = -103 + rnd() * row.step; x < 103; x += row.step * (0.66 + 0.72 * rnd())) {
      const scale = 0.76 + rnd() * 0.40, sample = rnd();
      if (!deck.length) {
        deck = row.portraits.filter(form => form !== previous);
        if (previous) deck.push(previous);
      }
      const count = deck.at(-1) === previous ? deck.length - 1 : deck.length;
      const [sprite] = deck.splice(Math.floor(sample * count), 1);
      previous = sprite;
      const last = trees.at(-1);
      trees.push(tree(x, scale, sprite, rnd));
      if (last) {
        const forms = row.portraits.filter(form => form !== sprite && form !== last.sprite);
        const form = forms[Math.floor(spare() * forms.length)];
        extra.push(tree(THREE.MathUtils.lerp(last.x, x, 0.38 + 0.24 * spare()), 0.76 + 0.4 * spare(), form, spare));
      }
    }
    function shuffle(list) {
      for (let n = list.length - 1; n > 0; n--) {
        const at = Math.floor(spare() * (n + 1));
        [list[n], list[at]] = [list[at], list[n]];
      }
      return list;
    }
    return { z: row.z, trees: shuffle(trees), extra: shuffle(extra) };
  });
}

let portraitMaterial;
export async function prepareBirches(seed) {
  portraitMaterial ??= new THREE.TextureLoader().loadAsync('assets/textures/birch-portraits.webp').then(map => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.anisotropy = 4;
    return movingMaterial(map);
  });
  const material = await portraitMaterial, rows = planRows(seed);
  return function plant(depth = GROVE_DEPTH, density = 1) {
    const forms = batch();
    for (const { z, trees, extra } of rows) {
      const center = FIRST_ROW + (z - FIRST_ROW) * depth / GROVE_DEPTH;
      const add = ({ sprite, x, h, angle, offset, flip, tint }) => {
        const at = center + offset;
        forms.add(sprite, x, groundAt(x, at) - 0.13, at, h, angle, flip, tint);
      };
      trees.slice(0, Math.round(trees.length * Math.min(1, density))).forEach(add);
      extra.slice(0, Math.round(extra.length * Math.max(0, density - 1))).forEach(add);
    }
    const belt = forms.mesh(material);
    belt.name = 'birch-belt';
    return belt;
  };
}
