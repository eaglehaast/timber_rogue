import * as THREE from 'three';
import { generator, smoothNoise } from './random.js';
import { GATES, WICKET, YARD } from './fence.js';
import { PLINTH, R } from './house.js';
import { porchReach, porchStairWidth } from './porch.js';
import { curvedRoute } from './route.js';
import { PATH, ribbon } from './path-surface.js';
import { pavingIntersects } from './paving-contour.js';

const at = (x, z) => ({ x, z });
const WEAR = { width: 512, height: 320 };
const CLEARANCE = 0.08;
const surface = () => PATH.lift;

// Рисуем степень вытаптывания вдоль оси пути. На развилках берём максимум.
// Контуры для расстановки деревьев остаются независимыми.
function makeWearMap(routes, seed) {
  const { width, height } = WEAR;
  const data = new Uint8Array(width * height);
  const scale = width / YARD.w;
  const noise = smoothNoise(generator(seed + 731));
  const smooth = THREE.MathUtils.smoothstep;
  for (const { points, destination } of routes) {
    // Проезд резервируем для расстановки деревьев, но оставляем под травой.
    if (destination === 'gate' || destination === 'entry') continue;
    const end = points.at(-1);
    const quiet = destination === 'outhouse';
    const radius = quiet ? .41 : .56;
    for (let k = 1; k < points.length; k++) {
      const a = points[k-1], b = points[k];
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      const steps = Math.max(1, Math.ceil(length * scale));
      for (let q = 0; q <= steps; q++) {
        const x = a.x + dx*q/steps, z = a.z + dz*q/steps;
        const approach = 1 - smooth(Math.hypot(x-end.x, z-end.z), .15, 1.35);
        const r = scale * (radius * (.72 + .51*noise(x*.74,z*.74)) + .18*approach);
        const drift = (1 - approach) * .26;
        const u = width/2 + scale*(x + drift*(noise(x*.52,z*.52)-.5)) - .5;
        const v = height/2 + scale*(z + drift*(noise(z*.52,x*.52+17)-.5)) - .5;
        const peak = (quiet ? .73 : .85) + .14*noise(x*1.6,z*1.6);
        for (let j = Math.max(0, Math.ceil(v-r)); j <= Math.min(height-1, v+r); j++) {
          for (let i = Math.max(0, Math.ceil(u-r)); i <= Math.min(width-1, u+r); i++) {
            const d = ((i-u)**2 + (j-v)**2)/(r*r);
            const wear = peak * (1 - smooth(d, 0, 1));
            const index = j*width+i;
            data[index] = Math.max(data[index], Math.round(255*wear));
          }
        }
      }
    }
  }
  const texture = new THREE.DataTexture(data, WEAR.width, WEAR.height, THREE.RedFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function yardPaths(seed, plan, house, door, toilet, outbuilding, pile) {
  const porch = at(house.x + plan.w / 2 + R + porchReach(plan.tambour, PLINTH + door.bottom), house.z + door.at);
  const fork = at(-4, porch.z * .55 + 1);
  const center = at(0, 2), far = at(10, 1.4);
  const shapes = [], routes = [];
  function add(destination, terminalHalf, ...anchors) {
    const points = curvedRoute(anchors, .32);
    const geometry = ribbon({ points, destination, terminalHalf }, surface, center, seed, undefined, 2);
    const pos = geometry.attributes.position;
    const point = i => at(pos.getX(i), pos.getZ(i));
    for (let i = 2; i < pos.count; i += 2) {
      const a = point(i-2), b = point(i-1), c = point(i+1), d = point(i);
      shapes.push({ polygon: [a,b,c,d], edges: [[a,d],[b,c]] });
    }
    for (const end of [points[0], points.at(-1)]) {
      shapes.push({
        polygon: Array.from({ length: 16 }, (_, i) => ({
          x: end.x + 0.13 * Math.cos(i * Math.PI / 8),
          z: end.z + 0.13 * Math.sin(i * Math.PI / 8),
        })),
        edges: [],
      });
    }
    geometry.dispose();
    routes.push({ destination, points, entry: anchors.at(-1) });
  }
  const front = YARD.d / 2;
  if (outbuilding.kind === 'garage') {
    add('gate', .8, center, at(.45, 6), at(GATES.at, front));
  } else {
    const entry = at(GATES.at, front - 2.6);
    add('gate', .8, entry, at(GATES.at, front));
    add('entry', PATH.half, center, at(0, front - 3.8), entry);
  }
  add('wicket', WICKET.width / 2, fork, at(-4.2, 7), at(WICKET.at, front));
  add('house', porchStairWidth(plan.tambour) / 2, center, fork, at(porch.x + 1, porch.z), porch);
  add('outhouse', .43, fork, at(-4.5,-4), at(-8,-8), at(toilet.x+4,toilet.z), at(toilet.x+.7,toilet.z));
  add('pile', .8, at(-.55, 1.92), at(5,1), far, pile);
  add(outbuilding.kind, outbuilding.width / 2, far, ...outbuilding.points);
  const group = new THREE.Group();
  group.name = 'yard-paths';
  const wear = makeWearMap(routes, seed);
  const intersects = pavingIntersects(shapes);
  const coverage = (x, z) => {
    if (Math.abs(x) > YARD.w / 2 || Math.abs(z) > YARD.d / 2) return 0;
    const i = Math.min(WEAR.width - 1, Math.floor((x + YARD.w / 2) / YARD.w * WEAR.width));
    const j = Math.min(WEAR.height - 1, Math.floor((z + YARD.d / 2) / YARD.d * WEAR.height));
    return wear.image.data[j * WEAR.width + i] / 255;
  };
  return { group, wear, routes, coverage, blocks: (x,z,r) => intersects(x,z,r + CLEARANCE) };
}
