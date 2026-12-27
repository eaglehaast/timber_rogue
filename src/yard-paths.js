import { Group, Mesh } from 'three';
import { GATES, WICKET, YARD } from './fence.js';
import { PLINTH, R } from './house.js';
import { porchReach, porchStairWidth } from './porch.js';
import { curvedRoute } from './route.js';
import { merge } from './surface.js';
import { PATH, BORDER, ribbon, pathBorder, stone } from './path-surface.js';
import { pavingIntersects } from './paving-contour.js';

const at = (x, z) => ({ x, z });
const flat = () => 0;
const surface = () => PATH.lift;

export function yardPaths(seed, plan, house, door, toilet, outbuilding, pile) {
  const porch = at(house.x + plan.w / 2 + R + porchReach(plan.tambour, PLINTH + door.bottom), house.z + door.at);
  const fork = at(-4, porch.z * .55 + 1);
  const center = at(0, 2), far = at(10, 1.4);
  const strips = [], shapes = [];
  function add(destination, terminalHalf, ...anchors) {
    const points = curvedRoute(anchors, .32);
    // На ровной земле хватает двух краёв. Те же вершины задают границу
    // бордюра и свободную от деревьев полосу при посадке.
    const geometry = ribbon({ points, destination, terminalHalf }, surface, center, seed, undefined, 2);
    strips.push(geometry);
    const pos = geometry.attributes.position;
    const point = i => at(pos.getX(i), pos.getZ(i));
    for (let i = 2; i < pos.count; i += 2) {
      const a = point(i-2), b = point(i-1), c = point(i+1), d = point(i);
      shapes.push({ polygon: [a,b,c,d], edges: [[a,d],[b,c]] });
    }
  }
  const front = YARD.d / 2;
  add('gate', .8, center, at(.45, 6), at(GATES.at, front));
  add('wicket', WICKET.width / 2, fork, at(-4.2, 7), at(WICKET.at, front));
  add('house', porchStairWidth(plan.tambour) / 2, center, fork, at(porch.x + 1, porch.z), porch);
  add('outhouse', .43, fork, at(-4.5,-4), at(-8,-8), at(toilet.x+4,toilet.z), at(toilet.x+.7,toilet.z));
  add('pile', .8, at(-.55, 1.92), at(5,1), far, pile);
  add(outbuilding.kind, outbuilding.width / 2, far, ...outbuilding.points);
  const group = new Group();
  group.name = 'yard-paths';
  const paving = new Mesh(merge(strips), stone);
  paving.receiveShadow = true;
  group.add(paving, ...pathBorder(shapes, seed, flat, outbuilding.blocked, 6));
  const intersects = pavingIntersects(shapes);
  return { group, blocks: (x,z,r) => intersects(x,z,r + BORDER.radius) };
}
