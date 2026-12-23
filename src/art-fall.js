import * as THREE from 'three';
import { Limb, THIN } from './limbs.js';
import { pointAt, section } from './maple.js';
import { collisionSearch } from './fall-contact.js';

const UP = new THREE.Vector3(0, 1, 0);
const smooth = THREE.MathUtils.smoothstep;
const BRANCHES = 3;
export const FALL_BRANCH_MIN_RADIUS = 0.05;
// Максимальное отклонение от исходного направления падения за всё падение.
const MAX_YAW_DEGREES = 15;
const heelTravel = radius => 2 * radius + 0.28;

// Разбираем несколько крупных боковых ветвей ещё при посадке. На ударе меняется только
// положение готовых рисунков. Игра по-прежнему пилит их по исходным осям и волокнам.
export function prepareCrown(crown, materials) {
  const whole = new Limb(crown.parts, crown.cards, materials);
  const choices = crown.parts.filter(({ axis }) => axis.level === 1 && !axis.dead && axis.len > 0.65
    && section(axis, Math.min(0.2, axis.len * 0.12)).r >= FALL_BRANCH_MIN_RADIUS)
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
    const n = axis.level === 0 ? 6 : Math.max(2, Math.ceil((to - from) / 0.5));
    let a = pointAt(axis, from);
    for (let i = 1; i <= n; i++) {
      const b = pointAt(axis, from + (to - from) * i / n);
      if (axis.level === 0) {
        capsules.push({ a: a.p, b: b.p, r: (a.r + b.r) / 2, axis, from: a.s, to: b.s });
      } else if (a.r >= FALL_BRANCH_MIN_RADIUS || b.r >= FALL_BRANCH_MIN_RADIUS) {
        let start = a.s, end = b.s;
        if (a.r >= FALL_BRANCH_MIN_RADIUS && b.r < FALL_BRANCH_MIN_RADIUS) {
          let low = a.s, high = b.s;
          for (let attempt = 0; attempt < 16; attempt++) {
            const middle = (low + high) / 2;
            if (section(axis, middle).r >= FALL_BRANCH_MIN_RADIUS) low = middle;
            else high = middle;
          }
          end = low;
        } else if (a.r < FALL_BRANCH_MIN_RADIUS && b.r >= FALL_BRANCH_MIN_RADIUS) {
          let low = a.s, high = b.s;
          for (let attempt = 0; attempt < 16; attempt++) {
            const middle = (low + high) / 2;
            if (section(axis, middle).r >= FALL_BRANCH_MIN_RADIUS) high = middle;
            else low = middle;
          }
          start = high;
        }
        const thickStart = pointAt(axis, start), thickEnd = pointAt(axis, end);
        capsules.push({
          a: thickStart.p,
          b: thickEnd.p,
          r: Math.min(thickStart.r, thickEnd.r),
          axis,
          from: thickStart.s,
          to: thickEnd.s,
        });
      }
      a = b;
    }
  }
  return capsules;
}

export function loadBearingCapsules(limb) {
  return limb.shape.filter(capsule => capsule.axis.level === 0 || capsule.axis.level === 1
    && Math.min(capsule.r, section(capsule.axis, capsule.from).r, section(capsule.axis, capsule.to).r) >= FALL_BRANCH_MIN_RADIUS);
}

// В мировых координатах. query вызывается один раз для окрестности падения. У соседа
// или постройки достаточно box (Box3), root владельца и необязательного onHit(point). Цепочки узлов
// принадлежат разным стволам и не соединяются между собой поперёк развилки.
export function planFall(origin, direction, radius, chains, floor, query = () => [], owner, groundSupports = [], from = 0) {
  const axis = UP.clone().cross(direction).normalize();
  const reach = Math.max(...chains.flat().map(k => k.p.distanceTo(origin) + k.r)) + 2 * radius + 1;
  const bounds = new THREE.Box3().setFromCenterAndSize(origin, new THREE.Vector3().setScalar(2 * reach));
  const obstacles = query(bounds, owner).filter(o => (!owner || o.root !== owner) && bounds.intersectsBox(o.box));
  groundSupports = groundSupports.filter(support => Math.min(
    support.r,
    section(support.axis, support.from).r,
    section(support.axis, support.to).r,
  ) >= FALL_BRANCH_MIN_RADIUS);
  const advance = heelTravel(radius);
  const heel = new THREE.Vector3(), q = new THREE.Quaternion(), triangle = new THREE.Triangle(), box = new THREE.Box3();
  const supportPoint = new THREE.Vector3();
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
    pose(right, heel, q);
    for (const support of groundSupports) {
      for (const fraction of [0, 0.5, 1]) {
        const s = THREE.MathUtils.lerp(support.from, support.to, fraction);
        supportPoint.copy(support.a).lerp(support.b, fraction).applyQuaternion(q).add(heel);
        const height = floor(supportPoint.x, supportPoint.z);
        if (supportPoint.y - support.r <= height)
          return {
            point: supportPoint.clone().setY(height),
            groundSupport: { moving: support, movingS: s },
          };
      }
    }
    return null;
  }
  const step = Math.PI / 48, limit = Math.PI * 0.72;
  let angle = limit, hit = null;
  for (let left = from; left < limit; left += step) {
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
  return { angle, hit, pose, obstacles };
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

function fallingCapsules(tree, fall) {
  const capsules = [];
  const framePosition = fall.pivot.getWorldPosition(new THREE.Vector3());
  const frameRotation = fall.pivot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const localPoint = point => point.sub(framePosition).applyQuaternion(frameRotation);
  for (const chain of trunkChains(tree, fall)) for (let i = 1; i < chain.length; i++) {
    capsules.push({ a: localPoint(chain[i - 1].p.clone()), b: localPoint(chain[i].p.clone()), r: Math.max(chain[i - 1].r, chain[i].r), kind: 'trunk' });
  }
  tree.upper.updateWorldMatrix(true, true);
  tree.upper.traverse(object => {
    const limb = object.userData.limb;
    if (!limb) return;
    const largeAxes = new Set(limb.parts.filter(part => part.axis.level === 1
      && section(part.axis, Math.max(part.from, limb.root(part.axis))).r >= FALL_BRANCH_MIN_RADIUS)
      .map(part => part.axis));
    for (const capsule of loadBearingCapsules(limb)) {
      if (capsule.axis.level !== 1 || capsule.r < THIN || !largeAxes.has(capsule.axis)) continue;
      capsules.push({
        a: localPoint(limb.group.localToWorld(capsule.a.clone())),
        b: localPoint(limb.group.localToWorld(capsule.b.clone())),
        r: capsule.r,
        kind: 'branch',
        limb,
        axis: capsule.axis,
        from: capsule.from,
        to: capsule.to,
      });
    }
  });
  return capsules;
}

// Проекция основных стволов в конце падения. Выбираем ближайший свободный
// курс один раз, пока дерево ещё вертикально и изменение курса незаметно.
function clearHeading(origin, heading, radius, chains, neighbours) {
  const trunks = neighbours.map(t => ({ base: t.base, r: t.voxels.radius }));
  if (!trunks.length) return heading;
  const line = new THREE.Line3(), q = new THREE.Quaternion(), closest = new THREE.Vector3();
  let best = heading, bestGap = -Infinity;
  for (let i = 0; i <= 2 * MAX_YAW_DEGREES; i++) {
    const yaw = THREE.MathUtils.degToRad(Math.ceil(i / 2) * (i % 2 ? 1 : -1));
    const dir = heading.clone().applyAxisAngle(UP, yaw);
    q.setFromAxisAngle(UP.clone().cross(dir).normalize(), Math.PI / 2);
    const heel = origin.clone().addScaledVector(dir, heelTravel(radius));
    let gap = Infinity;
    for (const chain of chains) {
      for (let j = 0; j < chain.length; j++) {
        line.end.copy(chain[j].p).sub(origin).applyQuaternion(q).add(heel).setY(0);
        if (j && !line.start.equals(line.end)) for (const { base, r } of trunks) {
          line.closestPointToPoint(base, true, closest);
          gap = Math.min(gap, Math.hypot(closest.x - base.x, closest.z - base.z)
            - r - Math.max(chain[j - 1].r, chain[j].r));
        }
        line.start.copy(line.end);
      }
    }
    if (gap >= 0.06) return dir;
    if (gap > bestGap) { best = dir; bestGap = gap; }
  }
  return best;
}

// Несколько десятков точек листвы задают приблизительный объём кроны.
// Пересечение даёт только визуальный толчок, никогда не меняет ход падения.
function crownVolume(tree, mask) {
  const box = new THREE.Box3(), point = new THREE.Vector3();
  tree.stems.forEach(({ crown, lows }, i) => {
    if (!(mask & (1 << i))) return;
    for (const limb of [crown, ...lows.map(low => low.limb)]) {
      limb.group.updateWorldMatrix(true, false);
      const step = Math.ceil(limb.cards.length / 48);
      for (let j = 0; j < limb.cards.length; j += step)
        box.expandByPoint(point.copy(limb.cards[j].center).applyMatrix4(limb.group.matrixWorld));
    }
  });
  if (box.isEmpty()) return null;
  const size = box.getSize(point);
  const radius = (size.x + size.z) * 0.23;
  return radius > 0 ? new THREE.Sphere(box.getCenter(new THREE.Vector3()), radius) : null;
}

export function animateFall(tree, fall, { floor, query, neighbours = [], shake, hit, effects, breakBranch }) {
  const pivot = fall.pivot, origin = pivot.getWorldPosition(new THREE.Vector3());
  const chains = trunkChains(tree, fall);
  const direction = clearHeading(origin, fall.u, tree.voxels.radius, chains, neighbours);
  fall.u.copy(direction);
  const crown = neighbours.length > 0 && crownVolume(tree, tree.body);
  const pending = new Map();
  if (crown) {
    pivot.worldToLocal(crown.center);
    for (const other of neighbours) {
      const volume = crownVolume(other, other.standing);
      if (volume && volume.center.clone().sub(origin).dot(direction) > 0) pending.set(other, volume);
    }
  }
  const center = new THREE.Vector3();
  let snapped = 0;
  function brushCrowns(angle) {
    if (!pending.size || angle < 0.06) return;
    center.copy(crown.center).applyMatrix4(pivot.matrixWorld);
    for (const [other, volume] of pending) {
      if (other.top) { pending.delete(other); continue; }
      const distance = center.distanceTo(volume.center);
      const span = crown.radius + volume.radius;
      if (distance > span) continue;
      pending.delete(other);
      const point = center.clone().lerp(volume.center, crown.radius / span);
      const offset = other.base.clone().sub(origin).cross(direction).y;
      const strength = Math.min(1, 0.45 + angle * 0.65 + 0.35 * Math.max(0, 1 - Math.abs(offset) / crown.radius));
      if (shake(other, point, direction, strength, snapped < 2)) snapped++;
    }
  }
  let moving = fallingCapsules(tree, fall);
  const groundSupports = () => moving.filter(capsule => capsule.kind === 'branch');
  let plan = planFall(origin, direction, tree.voxels.radius, chains, floor, query, tree.root, groundSupports());
  const at = new THREE.Vector3(), rotation = new THREE.Quaternion();
  let age = 0, struck = false, start = 0, target = plan.angle, duration;
  let broken = 0, energy = 0, energyBaseline;
  fall.replans = 0;
  const search = plan.obstacles.length ? collisionSearch(plan.obstacles) : null;
  function comHeight() {
    tree.root.updateWorldMatrix(true, true);
    return tree.upper.localToWorld(tree.com.clone()).y;
  }
  function syncEnergyBaseline() {
    energyBaseline = comHeight();
  }
  function prepare(angle, nextTarget = plan.angle, quick = false) {
    start = angle;
    target = nextTarget;
    duration = quick
      ? 0.18 + 0.42 * Math.sqrt((target - start) / (Math.PI / 2))
      : 0.45 + 1.65 * Math.sqrt((target - start) / (Math.PI / 2));
    age = 0;
    fall.replans++;
  }
  function impact() {
    struck = true;
    const crowns = tree.stems.filter(s => tree.body & (1 << s.crown.stem)).map(s => s.crown);
    const point = plan.hit?.point ?? at;
    effects.burst(crowns, point, fall.u, tree.seed, floor);
    plan.hit?.obstacle?.onHit?.(point.clone());
    hit(broken);
  }
  function place(angle) {
    const previousHeight = energyBaseline;
    fall.angle = angle;
    plan.pose(angle, at, rotation);
    pivot.position.copy(at).sub(tree.base);
    pivot.quaternion.copy(rotation);
    tree.root.updateWorldMatrix(true, true);
    const height = tree.upper.localToWorld(tree.com.clone()).y;
    if (previousHeight !== undefined) energy += tree.weight * Math.max(0, previousHeight - height);
    energyBaseline = height;
    brushCrowns(angle);
  }

  syncEnergyBaseline();
  prepare(0);
  return {
    step(dt) {
      age += dt;
      const t = Math.min(1, age / duration);
      const angle = THREE.MathUtils.lerp(start, target, 0.09 * t + 0.91 * t ** 2.35);
      const contact = !struck && search && angle > fall.angle && search(plan.pose, moving, fall.angle, angle);
      if (contact) {
        place(contact.angle);
        plan.hit = { obstacle: contact.support, point: contact.point };
        target = start = contact.angle;
        duration = 0.45;
        age = 0;
        impact();
        return false;
      }
      place(angle);
      if (t < 1) return false;
      let groundContact = plan.hit?.groundSupport, detached = false;
      while (groundContact && broken < BRANCHES) {
        const branch = groundContact.moving;
        const used = breakBranch({
          tree, limb: branch.limb, axis: branch.axis, s: groundContact.movingS,
          point: plan.hit.point, force: UP, support: false, energy,
        });
        if (used === null) break;
        if (!Number.isFinite(used) || used < 0 || used > energy + 1e-8)
          throw new Error(`animateFall: недопустимые затраты энергии излома ${used} Дж при запасе ${energy} Дж`);
        energy = Math.max(0, energy - used);
        broken++;
        detached = true;
        syncEnergyBaseline();
        moving = fallingCapsules(tree, fall);
        plan = planFall(origin, direction, tree.voxels.radius, chains, floor, query, tree.root, groundSupports(), fall.angle);
        groundContact = plan.hit?.groundSupport;
        if (plan.angle > fall.angle + 1e-6) break;
      }
      if (detached) {
        prepare(fall.angle, plan.angle, true);
        return false;
      }
      if (!struck) impact();
      const elapsed = age - duration;
      const settle = Math.min(1, elapsed / 0.56);
      const restingAngle = target - Math.min(target * 0.12, 0.054) * Math.sin(Math.PI * settle) * (1 - settle) ** 2;
      place(restingAngle);
      return settle === 1;
    },
  };
}
