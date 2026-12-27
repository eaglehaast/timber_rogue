import * as THREE from 'three';
import { generator, smoothNoise } from './random.js';
import { pavingMaterial } from './paving.js';
import { ENDS, END_MATERIAL, LOG_MATERIAL } from './house.js';
import { exposedPavingEdges, borderPoints, pavingContains } from './paving-contour.js';

// Общая непрерывная сеть мощения; расширяется у ступеней и плавно входит в хозплощадку.
export const PATH = { half: 0.68, lift: 0.015 };
export const PAVING_TILE = 2;                                   // м: повтор плитняка на хозплощадке

export const stone = pavingMaterial();
function stainedWood(map) {
  const material = new THREE.MeshLambertMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float woodLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(woodLuma), 0.7) * vec3(0.82, 0.78, 0.72);`);
  };
  material.customProgramCacheKey = () => 'path-border-stain';
  return material;
}
const woodSide = stainedWood(LOG_MATERIAL.map), woodEnd = stainedWood(END_MATERIAL.map);
export const BORDER = { radius: 0.065, spacing: 0.105, sides: 8 };

// Гладкий шум от rnd: s — ячейка, h — шаг сетки.
export const noise = (rnd, h = 1.3) => {
  const w = smoothNoise(rnd);
  return (s) => w(s / h, 7.3);
};

export function ribbon({ points, destination, terminalHalf }, surface, textureOrigin, seed, pierEntrySurface, columns = 17) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  const total = lengths.at(-1);
  const routeSeed = [...destination].reduce((sum, char) => sum + char.charCodeAt(0), seed);
  const edgeNoise = noise(generator(routeSeed + 160), 1.1);
  const smooth = (t) => t * t * (3 - 2 * t);
  const startsAtJunction = ['house', 'utility', 'bath'].includes(destination);
  const positions = [], uvs = [], indices = [];
  for (let i = 0; i < points.length; i++) {
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
    const tangent = new THREE.Vector2(after.x - before.x, after.z - before.z).normalize();
    const normal = new THREE.Vector2(-tangent.y, tangent.x);
    const distToEnd = total - lengths[i];
    const startFlare = startsAtJunction
      ? smooth(THREE.MathUtils.clamp(1 - lengths[i] / 1.3, 0, 1)) : 0;
    const endFlare = destination === 'garage'
      ? smooth(THREE.MathUtils.clamp((3.7 - distToEnd) / 1.8, 0, 1))
      : smooth(THREE.MathUtils.clamp(1 - distToEnd / 1.8, 0, 1));
    const flare = Math.max(startFlare, endFlare);
    const half = THREE.MathUtils.lerp(PATH.half, terminalHalf, flare)
      + (edgeNoise(lengths[i]) - 0.5) * 0.12 * (1 - flare);
    for (let j = 0; j < columns; j++) {
      const offset = half * (2 * j / (columns - 1) - 1);
      const x = points[i].x + normal.x * offset, z = points[i].z + normal.y * offset;
      const ground = surface(x, z);
      const ramp = destination === 'pier' ? smooth(THREE.MathUtils.clamp(1 - distToEnd / 0.8, 0, 1)) : 0;
      const y = ramp ? THREE.MathUtils.lerp(ground, Math.max(ground, pierEntrySurface), ramp) : ground;
      positions.push(x, y, z);
      uvs.push((z - textureOrigin.z) / PAVING_TILE, (x - textureOrigin.x) / PAVING_TILE);
      if (!i) continue;
      const a = (i - 1) * columns + j, b = i * columns + j;
      if (j < columns - 1) indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function pathBorder(shapes, seed, groundAt, blocked, sides = BORDER.sides) {
  const covered = pavingContains(shapes);
  const posts = borderPoints(exposedPavingEdges(shapes), BORDER.spacing).filter(({ x, z }) =>
    ![[0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08]].every(([dx, dz]) => covered(x + dx, z + dz)));
  const rnd = generator(seed + 4817);
  const side = { p: [], n: [], uv: [], index: [] }, top = { p: [], n: [], uv: [], index: [] };
  for (const { x, z } of posts) {
    const r = BORDER.radius * (0.95 + 0.1 * rnd()), spin = rnd() * Math.PI * 2;
    const cell = Math.floor(rnd() * ENDS.disc.length), [cx, cy, cr] = ENDS.disc[cell];
    const [cols, rows] = ENDS.grid, col = cell % cols, row = rows - 1 - Math.floor(cell / cols);
    const ground = [groundAt(x, z)];
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides;
      ground.push(groundAt(x + r * Math.cos(angle), z + r * Math.sin(angle)));
    }
    const y0 = Math.min(...ground) - 0.12, y1 = Math.max(...ground) + 0.07 + 0.015 * rnd();
    if (blocked?.(x, z, r + 0.04)) continue;
    const si = side.p.length / 3, ti = top.p.length / 3;
    top.p.push(x, y1, z); top.n.push(0, 1, 0); top.uv.push((col + cx) / cols, (row + cy) / rows);
    for (let j = 0; j <= sides; j++) {
      const angle = j * Math.PI * 2 / sides, dx = Math.cos(angle), dz = Math.sin(angle);
      side.p.push(x + r * dx, y0, z + r * dz, x + r * dx, y1, z + r * dz);
      side.n.push(dx, 0, dz, dx, 0, dz);
      // Одна из десяти плиток сруба, волокна идут вдоль вертикального чурбачка.
      side.uv.push((cell % 5 + 0.1) / 5, (Math.floor(cell / 5) % 2 + j / sides * 0.95) / 2,
        (cell % 5 + 0.8) / 5, (Math.floor(cell / 5) % 2 + j / sides * 0.95) / 2);
      if (j === sides) continue;
      const u = Math.cos(angle + spin), v = Math.sin(angle + spin);
      top.p.push(x + r * dx, y1, z + r * dz); top.n.push(0, 1, 0);
      top.uv.push((col + cx + u * cr) / cols, (row + cy + v * cr) / rows);
      side.index.push(si + 2 * j, si + 2 * j + 1, si + 2 * j + 2,
        si + 2 * j + 1, si + 2 * j + 3, si + 2 * j + 2);
      top.index.push(ti, ti + 1 + (j + 1) % sides, ti + 1 + j);
    }
  }
  return [side, top].map((data, i) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.n, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
    geometry.setIndex(data.index);
    const mesh = new THREE.Mesh(geometry, i ? woodEnd : woodSide);
    mesh.receiveShadow = true;
    mesh.name = i ? 'path-border-ends' : 'path-border-sides';
    return mesh;
  });
}

// Строить после shapeGround: единый ствол от ворот расходится к дому, бане и хозплощадке.
