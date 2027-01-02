import * as THREE from 'three';
import { Group } from 'three';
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

function contains(polygon, x, z) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function makeWearMap(shapes) {
  const data = new Uint8Array(WEAR.width * WEAR.height);
  const samples = 2;
  for (const { polygon } of shapes) {
    const x0 = Math.min(...polygon.map(({ x }) => x)), x1 = Math.max(...polygon.map(({ x }) => x));
    const z0 = Math.min(...polygon.map(({ z }) => z)), z1 = Math.max(...polygon.map(({ z }) => z));
    const i0 = Math.max(0, Math.floor((x0 + YARD.w / 2) / YARD.w * WEAR.width));
    const i1 = Math.min(WEAR.width - 1, Math.ceil((x1 + YARD.w / 2) / YARD.w * WEAR.width));
    const j0 = Math.max(0, Math.floor((z0 + YARD.d / 2) / YARD.d * WEAR.height));
    const j1 = Math.min(WEAR.height - 1, Math.ceil((z1 + YARD.d / 2) / YARD.d * WEAR.height));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      let covered = 0;
      for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
        const x = -YARD.w / 2 + (i + (sx + 0.5) / samples) * YARD.w / WEAR.width;
        const z = -YARD.d / 2 + (j + (sy + 0.5) / samples) * YARD.d / WEAR.height;
        if (contains(polygon, x, z)) covered++;
      }
      const k = j * WEAR.width + i;
      data[k] = Math.max(data[k], Math.round(255 * covered / (samples * samples)));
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
  const group = new Group();
  group.name = 'yard-paths';
  const wear = makeWearMap(shapes);
  const intersects = pavingIntersects(shapes);
  const coverage = (x, z) => {
    if (Math.abs(x) > YARD.w / 2 || Math.abs(z) > YARD.d / 2) return 0;
    const i = Math.min(WEAR.width - 1, Math.floor((x + YARD.w / 2) / YARD.w * WEAR.width));
    const j = Math.min(WEAR.height - 1, Math.floor((z + YARD.d / 2) / YARD.d * WEAR.height));
    return wear.image.data[j * WEAR.width + i] / 255;
  };
  return { group, wear, routes, coverage, blocks: (x,z,r) => intersects(x,z,r + CLEARANCE) };
}
