import * as THREE from 'three';
import { generator } from './random.js';
import { groundAt } from './terrain.js';
import { planPathNetwork } from './route.js';
import { PAVING_ENTRY_HALF } from './paving.js';
import { PATH, BORDER, PAVING_TILE, stone, noise, ribbon, pathBorder } from './path-surface.js';
import { pavingIntersects } from './paving-contour.js';
import { garageSwingBlocked } from './garage.js';

const CELL = 0.05;                                       // м: клетка растра протоптанного
const rectangle = ({ x0, x1, z0, z1 }) => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
// Бордюр идёт по общей внешней границе всех лент и площадки, а не вдоль внутренних швов.
function border(paths, junction, pad, pavingOutline, forecourt, shedApron, garageDoor, seed) {
  const segments = (points) => points.slice(1).map((p, i) => [points[i], p]);
  const shapes = paths.flatMap(({ geometry }) => {
    const position = geometry.attributes.position, index = geometry.index, triangles = [];
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const polygon = ids.map((id) => ({ x: position.getX(id), z: position.getZ(id) }));
      const edges = polygon.map((p, j) => [p, polygon[(j + 1) % 3]]).filter((_, j) => {
        const a = ids[j], b = ids[(j + 1) % 3];
        return !(Math.floor(a / 17) === Math.floor(b / 17)
          && (a < 17 || a >= position.count - 17));
      });
      triangles.push({ polygon, edges });
    }
    return triangles;
  });
  const circle = Array.from({ length: 32 }, (_, i) => ({
    x: junction.x + 0.92 * Math.cos(i * Math.PI / 16),
    z: junction.z + 0.92 * Math.sin(i * Math.PI / 16),
  }));
  shapes.push({ polygon: circle, edges: segments([...circle, circle[0]]) });
  const outline = pavingOutline;
  const padEdges = segments(outline).filter(([a, b]) =>
    !(Math.abs(a.x - pad.x) < 1e-5 && Math.abs(b.x - pad.x) < 1e-5
      && Math.abs(a.z - pad.z) <= PAVING_ENTRY_HALF + 1e-5 && Math.abs(b.z - pad.z) <= PAVING_ENTRY_HALF + 1e-5));
  shapes.push({ polygon: outline, edges: padEdges });
  if (forecourt) {
    const polygon = rectangle(forecourt);
    shapes.push({ polygon, edges: [[polygon[0], polygon[1]], [polygon[1], polygon[2]]] });
  }
  if (shedApron) shapes.push({ polygon: rectangle(shedApron), edges: shedApron.edges });
  return pathBorder(shapes, seed, groundAt, garageDoor && ((x, z, r) => garageSwingBlocked(garageDoor, x, z, r)));
}

export function planPaths({ seed, gate, porch, porchApproach, porchWidth, pad, padApproach, pavingOrigin = pad, pavingOutline, bath, bathApproach, bathWidth, house, pier, pierApproach, pierWidth, pierEntrySurface, utilityPierStart, forecourt, outhouse, outhouseApproach, outhouseStart, outhouseWidth, shed, shedApproach, shedWidth, shedApron, greenhouseDoor, garageDoor }) {
  if (pier && (!pierApproach || !utilityPierStart || !Number.isFinite(pierWidth) || !Number.isFinite(pierEntrySurface))) {
    throw new TypeError('Для тропы к причалу нужны подход, начало, ширина и высота стыка');
  }
  const surface = (x, z) => groundAt(x, z) + PATH.lift;
  const near = (x, z, p, r) => Math.hypot(x - p.x, z - p.z) < r;
  if (outhouse && (!outhouseApproach || !outhouseStart || !Number.isFinite(outhouseWidth))) {
    throw new TypeError('Для тропы к туалету нужны подход, начало и ширина входа');
  }
  if (shed && (!shedApproach || !Number.isFinite(shedWidth) || !shedApron?.edges)) {
    throw new TypeError('Для тропы к сараю нужны направление подхода, ширина устья и площадка перед фасадом');
  }
  const network = planPathNetwork({ gate, porch, porchApproach, pad, padApproach, bath, bathApproach, house, pier, pierApproach, utilityPierStart, outhouse, outhouseApproach, outhouseStart, shed, shedApproach, greenhouseDoor, garageDoor });
  const entryHalf = {
    gate: 0.78, house: porchWidth / 2, utility: PAVING_ENTRY_HALF, bath: bathWidth / 2,
    pier: pierWidth / 2, 'pier-link': PATH.half, outhouse: outhouseWidth / 2,
    shed: shedWidth / 2, greenhouse: greenhouseDoor?.width / 2, garage: garageDoor?.width / 2,
  };
  const paths = network.routes.map(route => ({
    ...route,
    points: route.destination === 'garage' ? [...route.points, {
      x: garageDoor.x - Math.sin(garageDoor.angle) * 0.12,
      z: garageDoor.z - Math.cos(garageDoor.angle) * 0.12,
    }] : route.points,
    terminalHalf: entryHalf[route.destination],
  }));
  const footprints = paths.flatMap(path => {
    const geometry = ribbon(path, () => 0, pavingOrigin, seed, pierEntrySurface);
    const pos = geometry.attributes.position, polygons = [];
    for (let i = 17; i < pos.count; i += 17) {
      const polygon = [i - 17, i - 1, i + 16, i].map((k) => ({ x: pos.getX(k), z: pos.getZ(k) }));
      polygons.push({ polygon });
    }
    geometry.dispose();
    return polygons;
  });
  footprints.push({ polygon: Array.from({ length: 32 }, (_, i) => ({
    x: network.junction.x + 0.92 * Math.cos(i * Math.PI / 16),
    z: network.junction.z + 0.92 * Math.sin(i * Math.PI / 16),
  })) }, { polygon: pavingOutline });
  for (const slab of [forecourt, shedApron]) if (slab) footprints.push({ polygon: rectangle(slab) });
  const intersects = pavingIntersects(footprints);
  // Растр протоптанного вокруг троп: в колее шагов (у оси) трава не растёт вовсе, у края — низкая.
  const all = paths.flatMap((p) => p.points);
  const box = {
    x0: Math.min(...all.map((p) => p.x)) - 1.2, x1: Math.max(...all.map((p) => p.x)) + 1.2,
    z0: Math.min(...all.map((p) => p.z)) - 1.2, z1: Math.max(...all.map((p) => p.z)) + 1.2,
  };
  const nx = Math.ceil((box.x1 - box.x0) / CELL) + 1, nz = Math.ceil((box.z1 - box.z0) / CELL) + 1;
  const layer = new Float32Array(nx * nz);
  for (const { points } of paths) {
    for (let i = 0; i < points.length; i++) {
      const p = points[i], w = 1, reach = PATH.half + 0.65;
      const i0 = Math.max(0, Math.floor((p.x - reach - box.x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((p.x + reach - box.x0) / CELL));
      const j0 = Math.max(0, Math.floor((p.z - reach - box.z0) / CELL)), j1 = Math.min(nz - 1, Math.ceil((p.z + reach - box.z0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const r = Math.hypot(box.x0 + i * CELL - p.x, box.z0 + j * CELL - p.z) / PATH.half;
        if (r < reach / PATH.half) {
          const k = j * nx + i;
          layer[k] = Math.max(layer[k], w * THREE.MathUtils.clamp(1.25 - r, 0, 1));
        }
      }
    }
  }
  const at = (x, z) => {
    const u = (x - box.x0) / CELL, v = (z - box.z0) / CELL;
    if (u < 0 || v < 0 || u >= nx - 1 || v >= nz - 1) return 0;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, k = j * nx + i;
    return (layer[k] * (1 - fu) + layer[k + 1] * fu) * (1 - fv) + (layer[k + nx] * (1 - fu) + layer[k + nx + 1] * fu) * fv;
  };
  const wearNoise = noise(generator(5), 0.35);
  const s = THREE.MathUtils.smoothstep;
  return {
    paths,
    junction: network.junction,
    blocks: (x, z, radius = 0) => intersects(x, z, radius + BORDER.radius * 1.05),
    // Трава: на самой тропе её нет, по рваному краю — режется шумом, между расходящимися тропами — остаётся.
    grass: (x, z) => {
      const d = at(x, z);
      if (near(x, z, porch, 1.1) || near(x, z, pad, 0.9) || near(x, z, bath, 0.9)
        || (shed && near(x, z, shed, 1.0))) return 1;
      return 1 - s(d, 0.55, 0.95) * (0.6 + 0.4 * wearNoise(x + z));
    },
    // Топтанье: высокая трава на тропе не растёт, у края — низкая (там, где d чуть меньше единицы, — куртины).
    trodden: (x, z) => (near(x, z, porch, 1.0) || near(x, z, pad, 0.8) || near(x, z, bath, 0.8)
      || (shed && near(x, z, shed, 0.8)) ? 0 : s(at(x, z), 0.15, 0.8)),
    build() {
      const group = new THREE.Group();
      const ribbons = paths.map((path) => ({
        ...path, geometry: ribbon(path, surface, pavingOrigin, seed, pierEntrySurface),
      }));
      ribbons.forEach(({ geometry }) => {
        const mesh = new THREE.Mesh(geometry, stone);
        mesh.receiveShadow = true;
        group.add(mesh);
      });
      const junction = new THREE.Mesh(new THREE.CircleGeometry(0.92, 32).rotateX(-Math.PI / 2), stone);
      const centerY = surface(network.junction.x, network.junction.z);
      junction.position.set(network.junction.x, centerY + 0.001, network.junction.z);
      junction.receiveShadow = true;
      const uv = junction.geometry.attributes.uv;
      const position = junction.geometry.attributes.position;
      for (let i = 0; i < uv.count; i++) {
        const x = network.junction.x + position.getX(i), z = network.junction.z + position.getZ(i);
        position.setY(i, surface(x, z) - centerY);
        uv.setXY(i, (z - pavingOrigin.z) / PAVING_TILE, (x - pavingOrigin.x) / PAVING_TILE);
      }
      junction.geometry.computeVertexNormals();
      group.add(junction);
      // Прямоугольная плита мощения повторяет рельеф и лежит чуть выше лент, чтобы стык с ними не мерцал.
      const slab = ({ x0, x1, z0, z1 }, name) => {
        const geometry = new THREE.PlaneGeometry(x1 - x0, z1 - z0,
          Math.ceil((x1 - x0) / 0.12), Math.ceil((z1 - z0) / 0.12)).rotateX(-Math.PI / 2);
        const pos = geometry.attributes.position, uv = geometry.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i) + (x0 + x1) / 2, z = pos.getZ(i) + (z0 + z1) / 2;
          pos.setXYZ(i, x, surface(x, z) + 0.003, z);
          uv.setXY(i, (z - pavingOrigin.z) / PAVING_TILE, (x - pavingOrigin.x) / PAVING_TILE);
        }
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, stone);
        mesh.name = name;
        mesh.receiveShadow = true;
        return mesh;
      };
      if (forecourt) group.add(slab(forecourt, 'house-forecourt'));
      if (shedApron) group.add(slab(shedApron, 'shed-apron'));
      group.add(...border(ribbons, network.junction, pad, pavingOutline, forecourt, shedApron, garageDoor, seed));
      return group;
    },
  };
}
