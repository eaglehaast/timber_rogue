import { surfaces } from './yard-marks.js';
import * as THREE from 'three';
import { closest } from './bodies.js';
import { classifyLimbBody, PICK_RANGE } from './wood-handling.js';

export function woodAction(wood) {
  if (wood.tooHeavy) return 'Слишком тяжело';
  return wood.canRoll ? 'Катить' : wood.canDrag ? 'Тащить' : 'Взять';
}

const from = new THREE.Vector3(), end = new THREE.Vector3(), along = new THREE.Vector3(), wood = new THREE.Vector3();
const middle = new THREE.Vector3();
// Ищем доступный участок самой древесины. У длинной ветви центр массы может лежать далеко за пределами рук.
export function gripPoint(tree, body, eye, direction) {
  from.subVectors(eye, tree.base);
  if (from.distanceTo(body.position) > PICK_RANGE + body.reach) return null;
  end.copy(from).addScaledVector(direction, PICK_RANGE);
  let best = Infinity, at;
  // У торца две соседние части почти соприкасаются. Сдвигаем точку внутрь древесины,
  // пока до неё можно дотянуться, и предпочитаем середину короткого полена.
  const short = body.reach < 1;
  for (const c of body.capsules) {
    closest(from, end, c.A, c.B, along, wood);
    middle.lerpVectors(c.A, c.B, .5);
    if (!short) middle.sub(wood).clampLength(0, .22).add(wood);
    if (middle.distanceTo(from) <= PICK_RANGE + c.r) wood.copy(middle);
    if (wood.distanceTo(from) > PICK_RANGE + c.r) closest(from, from, c.A, c.B, along, wood);
    if (wood.distanceTo(from) > PICK_RANGE + c.r) continue;
    const score = wood.distanceTo(short ? body.position : along) - c.r;
    if (score >= best) continue;
    best = score;
    at = wood.clone().add(tree.base);
  }
  return at;
}

const ray = new THREE.Ray(), hit = new THREE.Vector3(), screen = new THREE.Vector3();
function visible(eye, at, buildings, trees, owner) {
  const distance = eye.distanceTo(at);
  ray.origin.copy(eye);
  ray.direction.subVectors(at, eye).normalize();
  for (const box of buildings) {
    if (ray.intersectBox(box, hit) && eye.distanceTo(hit) < distance) return false;
  }
  for (const other of trees) {
    if (other === owner) continue;
    const {x,z}=ray.direction;
    if (x*x+z*z < 1e-8) break;
    const t = ((other.base.x-eye.x)*x + (other.base.z-eye.z)*z) / (x*x+z*z);
    if (t <= 0 || t >= distance) continue;
    ray.at(t, hit);
    const height = other.standing ? 3.2 : Math.max(0, ...other.stumps.filter(Number.isFinite));
    if (hit.y >= other.base.y && hit.y <= other.base.y + height &&
        Math.hypot(hit.x - other.base.x, hit.z - other.base.z) < other.shape.radius) return false;
  }
  return true;
}

// У самого ствола место реза часто ниже экрана. Для выноски ищем кору
// у ближайшей к направлению взгляда части оси. Сам рез и хват не переносим.
const pick = new THREE.Raycaster(), aim = new THREE.Vector2();
const frustum = new THREE.Frustum(), projection = new THREE.Matrix4();
function barkAnchor(tree, body, node, camera, direction) {
  if (!body && !tree.voxels) return null;
  const eye = camera.position;
  end.copy(eye).addScaledVector(direction, camera.far);
  let best = Infinity;
  function axis(a,b,r) {
    for (const plane of frustum.planes) {
      if (plane.distanceToPoint(a) < -r && plane.distanceToPoint(b) < -r) return;
    }
    closest(eye,end,a,b,along,wood);
    const p = screen.copy(wood).project(camera);
    if (p.z < -1 || p.z > 1) return;
    const d = p.x*p.x + p.y*p.y;
    if (d < best) {
      best = d;
      aim.set(p.x,p.y).clampScalar(-.96,.96);
    }
  }
  if (body) {
    for (const c of body.capsules) axis(from.addVectors(tree.base,c.A),middle.addVectors(tree.base,c.B),c.r);
  } else {
    const index = node.point.stemIndex;
    const stem = tree.shape.stems[index];
    const height = tree.stumps[index] ?? 3;
    const a = stem.center(0), b = stem.center(height);
    axis(from.set(a.x,0,a.z).add(tree.base), middle.set(b.x,height,b.z).add(tree.base), tree.shape.radius);
  }
  if (!Number.isFinite(best)) return null;
  pick.setFromCamera(aim,camera);
  const hits = [];
  surfaces({tree,body},mesh => mesh.raycast(pick,hits));
  let anchor;
  for (const h of hits) if (h.point.y < 3 && (!anchor || h.distance < anchor.distance)) anchor=h;
  return anchor?.point;
}

const names = {tree:'Ствол', log:'Бревно', branch:'Ветка', twig:'Ветка', chunk:'Отпил'};
export function yardTargets(nodes, buildings, reachableWood) {
  // Разметка неподвижной древесины действует до следующего пропила, переноса или смены двора.
  let cache = new WeakMap();
  function marks(tree, object) {
    if (!cache.has(object)) {
      let points = nodes(tree, object);
      if (object === tree && points.length) {
        const best = Math.min(...points.map(n => Math.abs(n.point.y - 1.1)));
        points = points.filter(n => Math.abs(n.point.y - 1.1) === best);
      }
      cache.set(object, points);
    }
    return cache.get(object);
  }
  function scan({ trees, held, grasp }, camera, w, h) {
    if (grasp) return [];
    const eye = camera.position, direction = camera.getWorldDirection(new THREE.Vector3());
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const found = [];
    function consider(tree, body, at, node, points) {
      screen.copy(at).project(camera);
      if (Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) >= 1) {
        const anchor = barkAnchor(tree,body,node,camera,direction);
        if (!anchor || !visible(eye,anchor,buildings,trees,body ? null : tree)) return;
        screen.copy(anchor).project(camera);
        if (points) {
          node = points.reduce((a,b)=>a.point.world.distanceToSquared(anchor)<b.point.world.distanceToSquared(anchor)?a:b);
          at = node.point.world;
        }
      }
      if (Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) >= 1) return;
      const x = (screen.x + 1) * w / 2, y = (1 - screen.y) * h / 2;
      const distance = at.distanceTo(eye);
      if (!visible(eye, at, buildings, trees, body ? null : tree)) return;
      if (held === 2 && !reachableWood(body, at)) return;
      const item = body && (body.wood || classifyLimbBody(body).wood);
      const type = held !== 2 ? 'saw' : item.tooHeavy ? 'heavy' : 'hand';
      const score = Math.hypot(x - w / 2, y - h / 2) / w + distance * .024 + (type === 'heavy' ? .065 : 0);
      const name = body ? names[item.kind] : tree.done ? 'Пень' : 'Клён';
      found.push({tree, body, node, points, at, x, y, distance, score, type, name, mass:body ? item.mass : tree.mass});
    }
    for (const tree of trees) {
      if (tree.fall && !tree.done) continue;
      if (held !== 2) {
        const points = marks(tree, tree);
        const nearest = points.reduce((a, b) => !a || b.point.world.distanceToSquared(eye) < a.point.world.distanceToSquared(eye) ? b : a, null);
        if (nearest) consider(tree, null, nearest.point.world, nearest);
      }
      for (const body of tree.world.bodies) {
        if (!body.limbs && !body.limb && !body.voxels && !body.logs) continue;
        if (held === 2) {
          const at = gripPoint(tree, body, eye, direction);
          if (at) consider(tree, body, at);
        } else if (body.asleep || body.fixedPose) {
          let best = null, score = Infinity;
          const points = marks(tree, body);
          for (const n of points) {
            const p = screen.copy(n.point.world).project(camera);
            if (Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) >= 1) continue;
            const d = Math.hypot(p.x * w, p.y * h);
            if (d < score && visible(eye, n.point.world, buildings, trees, null)) { best = n; score = d; }
          }
          best ??= points[0];
          if (best) consider(tree, body, best.point.world, best, points);
        } else cache.delete(body);
      }
    }
    return found.sort((a,b) => a.score - b.score);
  }
  return {
    scan,
    canSeeCut: (at, camera, trees) => visible(camera.position, at, buildings, trees, null),
    reset() { cache = new WeakMap(); },
  };
}
