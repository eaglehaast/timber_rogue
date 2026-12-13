import * as THREE from 'three';
import { Limb, THIN } from './limbs.js';
import { pointAt } from './maple.js';
import { generator } from './random.js';
import { closest } from './bodies.js';
import { bearingContact, bearingSearch, closestBox, voxelSupports } from './fall-contact.js';

const UP = new THREE.Vector3(0, 1, 0);
const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const BRANCHES = 3;

// Разбираем несколько крупных боковых ветвей ещё при посадке. На ударе меняется только
// положение готовых рисунков. Игра по-прежнему пилит их по исходным осям и волокнам.
export function prepareCrown(crown, materials) {
  const whole = new Limb(crown.parts, crown.cards, materials);
  const choices = crown.parts.filter(({ axis }) => axis.level === 1 && !axis.dead && axis.len > 0.65)
    .sort((a, b) => b.axis.len - a.axis.len);
  const roots = [];
  for (const { axis } of choices) {
    if (roots.every(a => a.points[0].p.distanceToSquared(axis.points[0].p) > 0.8)) roots.push(axis);
    if (roots.length === BRANCHES) break;
  }
  const breaks = roots.map(axis => {
    const s = Math.min(0.2, axis.len * 0.12);
    return { limb: whole.split(axis, s).dress(), y: axis.points[0].p.y, crownBranch: true };
  });
  return { limb: whole.dress(), breaks };
}

// Несколько толстых участков для лежащего тела. Точная геометрия для пилы остаётся у Limb.
export function coarseCapsules(limb) {
  const parts = [...limb.parts].sort((a, b) => a.axis.level - b.axis.level || (b.to - b.from) - (a.to - a.from));
  const capsules = [];
  for (const part of parts.slice(0, 4)) {
    const { axis, from, to } = part;
    const n = axis.level === 0 ? 6 : 2;
    let a = pointAt(axis, from);
    for (let i = 1; i <= n; i++) {
      const b = pointAt(axis, from + (to - from) * i / n);
      capsules.push({ a: a.p, b: b.p, r: (a.r + b.r) / 2, axis, from: a.s, to: b.s });
      a = b;
    }
  }
  return capsules;
}

// В мировых координатах. query вызывается один раз для окрестности падения. У соседа
// или постройки достаточно box (Box3), root владельца и необязательного onHit(point). Цепочки узлов
// принадлежат разным стволам и не соединяются между собой поперёк развилки.
export function planFall(origin, direction, radius, chains, floor, query = () => [], owner) {
  const axis = UP.clone().cross(direction).normalize();
  const reach = Math.max(...chains.flat().map(k => k.p.distanceTo(origin) + k.r)) + 2 * radius + 1;
  const bounds = new THREE.Box3().setFromCenterAndSize(origin, new THREE.Vector3().setScalar(2 * reach));
  const obstacles = query(bounds, owner).filter(o => (!owner || o.root !== owner) && bounds.intersectsBox(o.box));
  const advance = 2 * radius + 0.28;
  const heel = new THREE.Vector3(), q = new THREE.Quaternion(), triangle = new THREE.Triangle(), box = new THREE.Box3();
  function pose(angle, at, orientation) {
    const slide = smooth(angle, 0.38, 1.43);
    at.copy(origin).addScaledVector(direction, slide * advance);
    at.y = THREE.MathUtils.lerp(origin.y, floor(at.x, at.z) + radius + 0.045, smooth(angle, 0.62, 1.53));
    orientation.setFromAxisAngle(axis, angle);
  }
  const relative = chains.map(chain => chain.map(k => k.p.clone().sub(origin)));
  const buffer = () => chains.map(chain => chain.map(() => new THREE.Vector3()));
  function write(angle, out) {
    pose(angle, heel, q);
    relative.forEach((chain, j) => chain.forEach((p, i) => out[j][i].copy(p).applyQuaternion(q).add(heel)));
  }
  const before = buffer(), after = buffer();
  function contact(left, right) {
    write(left, before);
    write(right, after);
    for (let j = 0; j < chains.length; j++) {
      for (let i = 1; i < chains[j].length; i++) {
        const a = before[j][i - 1], b = before[j][i], c = after[j][i], d = after[j][i - 1];
        const r = chains[j][i].r;
        for (const obstacle of obstacles) {
          box.copy(obstacle.box).expandByScalar(Math.max(r, chains[j][i - 1].r));
          if (box.intersectsTriangle(triangle.set(a, b, c)) || box.intersectsTriangle(triangle.set(a, c, d))) {
            const line = new THREE.Line3(d, c);
            const point = obstacle.box.clampPoint(line.closestPointToPoint(obstacle.box.getCenter(new THREE.Vector3()), true, new THREE.Vector3()), new THREE.Vector3());
            return { obstacle, point };
          }
        }
        if (c.y - r <= floor(c.x, c.z)) return { point: c.clone().setY(floor(c.x, c.z)) };
      }
    }
    return null;
  }
  const step = Math.PI / 48, limit = Math.PI * 0.72;
  let angle = limit, hit = null;
  for (let left = 0; left < limit; left += step) {
    let hi = Math.min(limit, left + step);
    hit = contact(left, hi);
    if (!hit) continue;
    let lo = left;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2, earlier = contact(lo, mid);
      if (earlier) { hi = mid; hit = earlier; } else lo = mid;
    }
    angle = lo;
    break;
  }
  return { angle, hit, pose };
}

function trunkChains(tree, fall) {
  tree.upper.updateWorldMatrix(true, true);
  const chains = [];
  for (const stem of tree.stems) {
    if (!(tree.body & (1 << stem.crown.stem))) continue;
    for (const { axis, from, to } of stem.crown.parts) {
      if (axis.level !== 0) continue;
      const chain = [];
      if (axis.stem !== undefined) chain.push({ p: fall.pivot.getWorldPosition(new THREE.Vector3()), r: tree.voxels.radius });
      for (let i = 0; i <= 6; i++) {
        const k = pointAt(axis, from + (to - from) * i / 6);
        chain.push({ p: stem.crown.group.localToWorld(k.p.clone()), r: k.r });
      }
      chains.push(chain);
    }
  }
  return chains;
}

function fallingCapsules(tree, fall, origin) {
  const capsules = [];
  for (const chain of trunkChains(tree, fall)) for (let i = 1; i < chain.length; i++) {
    capsules.push({ a: chain[i - 1].p.clone().sub(origin), b: chain[i].p.clone().sub(origin), r: Math.max(chain[i - 1].r, chain[i].r), kind: 'trunk' });
  }
  tree.upper.updateWorldMatrix(true, true);
  tree.upper.traverse(object => {
    const limb = object.userData.limb;
    if (!limb) return;
    for (const capsule of limb.shape) {
      if (capsule.axis.level !== 1 || capsule.r < THIN) continue;
      capsules.push({
        a: limb.group.localToWorld(capsule.a.clone()).sub(origin),
        b: limb.group.localToWorld(capsule.b.clone()).sub(origin),
        r: capsule.r,
        kind: 'branch',
      });
    }
  });
  return capsules;
}

function contactStillHeld(plan, moving, support) {
  const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
  plan.pose(plan.heldAngle, position, rotation);
  const a = moving.a.clone().applyQuaternion(rotation).add(position);
  const b = moving.b.clone().applyQuaternion(rotation).add(position);
  plan.pose(plan.heldAngle + 0.00001, position, rotation);
  const nextA = moving.a.clone().applyQuaternion(rotation).add(position);
  const nextB = moving.b.clone().applyQuaternion(rotation).add(position);
  const first = new THREE.Vector3(), second = new THREE.Vector3();
  const heldBy = shape => {
    if (shape.box) closestBox(a, b, shape.box, first, second);
    else closest(a, b, shape.a, shape.b, first, second);
    const axis = b.clone().sub(a), length2 = axis.lengthSq();
    const k = length2 ? THREE.MathUtils.clamp(first.clone().sub(a).dot(axis) / length2, 0, 1) : 0;
    const motion = nextA.clone().sub(a).lerp(nextB.clone().sub(b), k);
    return bearingContact({ a, b, r: moving.r + 0.0001 }, shape, motion);
  };
  if (support.box) {
    const r = moving.r + 0.0001;
    const low = a.clone().min(b).addScalar(-r), high = a.clone().max(b).addScalar(r);
    for (const voxel of voxelSupports(support.tree, low, high, support.voxelSize)) {
      if (heldBy(voxel)) return true;
    }
    return false;
  }
  support.limb.group.updateWorldMatrix(true, false);
  for (const capsule of support.limb.shape) {
    if (capsule.axis !== support.axis || support.s < capsule.from || support.s > capsule.to) continue;
    const c = support.limb.group.localToWorld(capsule.a.clone());
    const d = support.limb.group.localToWorld(capsule.b.clone());
    if (heldBy({ ...capsule, a: c, b: d })) return true;
  }
  return false;
}

// Сук вращается вокруг середины своей древесины. Его конечную позу с опорой на землю
// вычисляем один раз. Между ударом и покоем только короткая дуга, без физического тела.
function throwBranch(limb, tree, direction, index, floor, rnd, engineering) {
  const group = new THREE.Group();
  tree.root.add(group);
  const at = limb.group.localToWorld(limb.weight.com.clone());
  group.position.copy(tree.root.worldToLocal(at.clone()));
  group.quaternion.copy(limb.group.getWorldQuaternion(new THREE.Quaternion()));
  group.attach(limb.group);
  tree.world.unfix(limb.set);
  const start = group.position.clone(), startQ = group.quaternion.clone();
  const side = new THREE.Vector3(-direction.z, 0, direction.x).multiplyScalar(index % 2 ? -1 : 1);
  const end = start.clone().addScaledVector(side, 0.75 + rnd() * 1.55).addScaledVector(direction, 0.35 + rnd() * 0.8);
  const part = limb.parts[0], p = pointAt(part.axis, part.from), tip = pointAt(part.axis, part.to);
  const along = tip.p.clone().sub(p.p).normalize().applyQuaternion(startQ);
  const flat = along.clone().setY(0).addScaledVector(side, 0.42).normalize();
  const endQ = new THREE.Quaternion().setFromUnitVectors(along, flat).multiply(startQ);
  const v = new THREE.Vector3();
  end.y = -Infinity;
  for (const c of engineering ? limb.shape : coarseCapsules(limb)) for (const point of [c.a, c.b]) {
    v.copy(point).sub(limb.weight.com).applyQuaternion(endQ);
    end.y = Math.max(end.y, floor(tree.base.x + end.x + v.x, tree.base.z + end.z + v.z) - tree.base.y + c.r - v.y);
  }
  const duration = 0.62 + rnd() * 0.28, hop = 0.24 + rnd() * 0.35;
  return {
    group, limb,
    move(time) {
      const t = clamp(time / duration, 0, 1);
      group.position.lerpVectors(start, end, 1 - (1 - t) ** 2);
      group.position.y = THREE.MathUtils.lerp(start.y, end.y, t * t) + 4 * hop * t * (1 - t);
      group.quaternion.slerpQuaternions(startQ, endQ, smooth(t, 0, 1));
      return t === 1;
    },
  };
}

export function animateFall(tree, fall, { floor, query, supports, supportVersion, frame, moved, held, released, hit, effects, park, engineering }) {
  const pivot = fall.pivot, origin = pivot.getWorldPosition(new THREE.Vector3()), direction = fall.u;
  const plan = planFall(origin, direction, tree.voxels.radius, trunkChains(tree, fall), floor, query, tree.root);
  const rnd = generator(tree.seed ^ 1871);
  const at = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const moving = fallingCapsules(tree, fall, origin);
  const reach = Math.max(...moving.flatMap(c => [c.a.length(), c.b.length()]));
  const thrown = [];
  let age = 0, struck = false, start = 0, target = plan.angle, duration, bearing = null, waiting = false, pending = null, search, searchBounds, version;
  fall.replans = 0;
  function prepare(angle) {
    start = angle;
    search = null;
    searchBounds = null;
    bearing = null;
    target = plan.angle;
    duration = 0.45 + 1.65 * Math.sqrt((target - start) / (Math.PI / 2));
    age = 0;
    fall.replans++;
  }
  prepare(0);
  function impact() {
    struck = true;
    const candidates = tree.stems.flatMap(s => s.lows.filter(l => l.crownBranch && (tree.body & (1 << s.crown.stem)))
      .map(l => ({ stem: s, low: l }))).filter(({ low }) => low.limb.weight.mass > 0 && low.limb.parts.length);
    candidates.sort((a, b) => b.low.limb.weight.mass - a.low.limb.weight.mass);
    const branches = candidates.slice(0, BRANCHES);
    const crowns = tree.stems.filter(s => tree.body & (1 << s.crown.stem)).map(s => s.crown);
    const point = plan.hit?.point ?? at;
    effects.burst([...branches.map(x => x.low.limb), ...crowns], point, direction, tree.seed, floor);
    for (const { stem, low } of branches) {
      stem.lows.splice(stem.lows.indexOf(low), 1);
      delete low.limb.stem;
      thrown.push(throwBranch(low.limb, tree, direction, thrown.length, floor, rnd, engineering));
    }
    plan.hit?.obstacle?.onHit?.(point.clone());
    hit(thrown.length);
  }
  function place(angle) {
    fall.angle = angle;
    plan.pose(angle, at, rotation);
    pivot.position.copy(at).sub(tree.base);
    pivot.quaternion.copy(rotation);
    moved();
  }
  return {
    get waiting() { return waiting; },
    get support() { return bearing?.support ?? null; },
    get contact() { return bearing?.moving ?? null; },
    supportChanged(oldLimb, piece) {
      if (!waiting || bearing.support.limb !== oldLimb) return;
      if (piece?.parts.some(part => part.axis === bearing.support.axis && bearing.s >= part.from && bearing.s <= part.to)) {
        bearing.support.limb = piece;
      }
      bearing.support.s = bearing.s;
      plan.heldAngle = fall.angle;
      if (contactStillHeld(plan, bearing.moving, bearing.support)) return;
      waiting = false;
      pending = frame();
      released();
    },
    step(dt) {
      if (pending !== null) {
        if (pending === frame()) return false;
        pending = null;
        prepare(fall.angle);
      }
      age += dt;
      const t = Math.min(1, age / duration);
      const angle = THREE.MathUtils.lerp(start, target, 0.09 * t + 0.91 * t ** 2.35);
      if (!struck && angle > fall.angle) {
        const bounds = new THREE.Box3();
        const point = new THREE.Vector3();
        for (const a of [fall.angle, angle]) {
          plan.pose(a, at, rotation);
          for (const capsule of moving) {
            for (const endpoint of [capsule.a, capsule.b]) {
              point.copy(endpoint).applyQuaternion(rotation).add(at);
              bounds.expandByPoint(point.clone().addScalar(capsule.r));
              bounds.expandByPoint(point.clone().addScalar(-capsule.r));
            }
          }
        }
        const margin = reach * (angle - fall.angle);
        bounds.min.x -= margin; bounds.min.z -= margin;
        bounds.max.x += margin; bounds.max.z += margin;
        bounds.min.y = -Infinity; bounds.max.y = Infinity;
        if (!search || version !== supportVersion() || !searchBounds.containsBox(bounds)) {
          searchBounds = bounds.clone().expandByVector(new THREE.Vector3(0.5, 0, 0.5));
          search = bearingSearch(supports(searchBounds));
          version = supportVersion();
        }
        bearing = search(plan.pose, moving, fall.angle, angle);
        fall.replans++;
        if (bearing) {
          place(bearing.angle);
          waiting = true;
          bearing.support.s = bearing.s;
          held();
          return false;
        }
      }
      place(angle);
      if (t < 1) return false;
      if (!struck) impact();
      const elapsed = age - duration;
      const settle = Math.min(1, elapsed / 0.56);
      place(plan.angle - Math.min(plan.angle * 0.12, 0.054) * Math.sin(Math.PI * settle) * (1 - settle) ** 2);
      let landed = true;
      for (const piece of thrown) if (!piece.move(elapsed)) landed = false;
      return settle === 1 && landed;
    },
    // Сначала снимаются опоры стоящей кроны и укладывается ствол. Только после
    // этого регистрируем спящие сучья: исчезновение опор уже не разбудит их.
    finish() {
      for (const piece of thrown) {
        park(piece.limb);
        piece.group.removeFromParent();
      }
      thrown.length = 0;
    },
  };
}
