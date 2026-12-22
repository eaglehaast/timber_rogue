import * as THREE from 'three';
import { Limb, THIN } from './limbs.js';
import { pointAt, section } from './maple.js';
import { collisionSearch } from './fall-contact.js';
import { FALL_DEFLECTION_LIMIT, FALL_ROLL_LIMIT } from './fall-limits.js';

const UP = new THREE.Vector3(0, 1, 0);
const smooth = THREE.MathUtils.smoothstep;
const BRANCHES = 3;
export const FALL_BRANCH_MIN_RADIUS = 0.05;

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
export function planFall(origin, direction, radius, chains, floor, query = () => [], owner, groundSupports = [], from = 0, rollAt = () => 0) {
  const axis = UP.clone().cross(direction).normalize();
  const reach = Math.max(...chains.flat().map(k => k.p.distanceTo(origin) + k.r)) + 2 * radius + 1;
  const bounds = new THREE.Box3().setFromCenterAndSize(origin, new THREE.Vector3().setScalar(2 * reach));
  const obstacles = query(bounds, owner).filter(o => (!owner || o.root !== owner) && bounds.intersectsBox(o.box));
  groundSupports = groundSupports.filter(support => Math.min(
    support.r,
    section(support.axis, support.from).r,
    section(support.axis, support.to).r,
  ) >= FALL_BRANCH_MIN_RADIUS);
  const advance = 2 * radius + 0.28;
  const heel = new THREE.Vector3(), q = new THREE.Quaternion(), rollRotation = new THREE.Quaternion();
  const triangle = new THREE.Triangle(), box = new THREE.Box3();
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
  function writeGround(angle, out) {
    pose(angle, heel, q);
    q.multiply(rollRotation.setFromAxisAngle(UP, rollAt(angle)));
    relative.forEach((chain, j) => chain.forEach((p, i) => out[j][i].copy(p).applyQuaternion(q).add(heel)));
  }
  const before = buffer(), after = buffer();
  const groundAfter = buffer();
  function contact(left, right) {
    write(left, before);
    write(right, after);
    writeGround(right, groundAfter);
    for (let j = 0; j < chains.length; j++) {
      for (let i = 1; i < chains[j].length; i++) {
        const a = before[j][i - 1], b = before[j][i], c = after[j][i], d = after[j][i - 1];
        const groundPoint = groundAfter[j][i];
        const r = chains[j][i].r;
        for (const obstacle of obstacles) {
          box.copy(obstacle.box).expandByScalar(Math.max(r, chains[j][i - 1].r));
          if (box.intersectsTriangle(triangle.set(a, b, c)) || box.intersectsTriangle(triangle.set(a, c, d))) {
            const line = new THREE.Line3(d, c);
            const point = obstacle.box.clampPoint(line.closestPointToPoint(obstacle.box.getCenter(new THREE.Vector3()), true, new THREE.Vector3()), new THREE.Vector3());
            return { obstacle, point };
          }
        }
        const height = floor(groundPoint.x, groundPoint.z);
        if (groundPoint.y - r <= height) return { point: groundPoint.clone().setY(height) };
      }
    }
    pose(right, heel, q);
    q.multiply(rollRotation.setFromAxisAngle(UP, rollAt(right)));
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

export function animateFall(tree, fall, { floor, query, supports, supportVersion, moved, hit, effects, breakBranch }) {
  const pivot = fall.pivot, origin = pivot.getWorldPosition(new THREE.Vector3()), direction = fall.u.clone();
  const chains = trunkChains(tree, fall);
  let moving = fallingCapsules(tree, fall);
  const groundSupports = () => moving.filter(capsule => capsule.kind === 'branch');
  let plan;
  const at = new THREE.Vector3(), rotation = new THREE.Quaternion(), yawRotation = new THREE.Quaternion(), rollRotation = new THREE.Quaternion();
  let reach = Math.max(...moving.flatMap(c => [c.a.length(), c.b.length()]));
  let age = 0, struck = false, start = 0, target, duration;
  let yawFrom = 0, yawTo = 0, yawStart = 0, yawEnd = 0, broken = 0, energy = 0;
  let rollFrom = 0, rollTo = 0, rollStart = 0, rollEnd = 0;
  let search = null, searchBounds = null, version;
  let energyBaseline;
  const ignoredTrunks = new Set(), ignoredSupportBranches = new Map(), ignoredMovingBranches = new Map();
  fall.replans = 0;

  function yawAt(angle) {
    if (angle <= yawStart) return yawFrom;
    if (angle >= yawEnd || yawEnd <= yawStart) return yawTo;
    return THREE.MathUtils.lerp(yawFrom, yawTo, smooth(angle, yawStart, yawEnd));
  }
  function rollAt(angle) {
    if (angle <= rollStart) return rollFrom;
    if (angle >= rollEnd || rollEnd <= rollStart) return rollTo;
    return THREE.MathUtils.lerp(rollFrom, rollTo, smooth(angle, rollStart, rollEnd));
  }
  plan = planFall(origin, direction, tree.voxels.radius, chains, floor, query, tree.root, groundSupports(), 0, rollAt);
  target = plan.angle;
  function pose(angle, position, orientation) {
    plan.pose(angle, position, orientation);
    const yaw = yawAt(angle);
    if (yaw) {
      yawRotation.setFromAxisAngle(UP, yaw);
      position.sub(origin).applyQuaternion(yawRotation).add(origin);
      orientation.premultiply(yawRotation);
    }
    orientation.multiply(rollRotation.setFromAxisAngle(UP, rollAt(angle)));
  }
  function comHeight() {
    tree.root.updateWorldMatrix(true, true);
    return tree.upper.localToWorld(tree.com.clone()).y;
  }
  function syncEnergyBaseline() {
    energyBaseline = comHeight();
  }
  function prepare(angle, nextTarget = plan.angle, quick = false) {
    start = angle;
    search = null;
    searchBounds = null;
    target = nextTarget;
    duration = quick
      ? 0.18 + 0.42 * Math.sqrt((target - start) / (Math.PI / 2))
      : 0.45 + 1.65 * Math.sqrt((target - start) / (Math.PI / 2));
    age = 0;
    fall.replans++;
  }
  function ignore(movingPart, support) {
    if (support.axis?.level > 0 && support.r < FALL_BRANCH_MIN_RADIUS) return true;
    if (support.tree && (support.voxel || support.axis?.level === 0) && ignoredTrunks.has(support.tree)) return true;
    if (support.limb && support.axis?.level > 0 && ignoredSupportBranches.get(support.limb)?.has(support.axis)) return true;
    return movingPart.limb && movingPart.axis && ignoredMovingBranches.get(movingPart.limb)?.has(movingPart.axis);
  }
  function ignoreBranch(map, limb, axis) {
    if (!map.has(limb)) map.set(limb, new Set());
    map.get(limb).add(axis);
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
    pose(angle, at, rotation);
    pivot.position.copy(at).sub(tree.base);
    pivot.quaternion.copy(rotation);
    tree.root.updateWorldMatrix(true, true);
    const height = tree.upper.localToWorld(tree.com.clone()).y;
    if (previousHeight !== undefined) energy += tree.weight * Math.max(0, previousHeight - height);
    energyBaseline = height;
    fall.u.copy(direction).applyAxisAngle(UP, yawAt(angle)).setY(0).normalize();
    fall.roll = rollAt(angle);
    moved();
  }
  function branchCandidates(contact) {
    const result = [];
    if (contact.support.axis?.level > 0 && contact.support.limb && Number.isFinite(contact.s)) {
      result.push({
        tree: contact.support.tree,
        limb: contact.support.limb,
        axis: contact.support.axis,
        s: contact.s,
        point: contact.point,
        force: contact.normal.clone().negate(),
        support: true,
      });
    }
    if (contact.moving.kind === 'branch' && contact.moving.limb && contact.moving.axis
      && Number.isFinite(contact.movingS)) {
      result.push({
        tree,
        limb: contact.moving.limb,
        axis: contact.moving.axis,
        s: contact.movingS,
        point: contact.movingPoint,
        force: contact.normal.clone(),
        support: false,
      });
    }
    return result;
  }
  function slideAtContact(contact, angle) {
    const currentYaw = yawAt(angle);
    const heading = direction.clone().applyAxisAngle(UP, currentYaw).setY(0).normalize();
    const normal = contact.normal.clone().setY(0);
    const side = UP.clone().cross(heading);
    const lateral = normal.dot(side);
    const sign = Math.abs(lateral) > 1e-8 ? Math.sign(lateral) : (tree.seed & 1 ? 1 : -1);
    normal.normalize();
    const tangent = heading.clone().addScaledVector(normal, -heading.dot(normal));
    const delta = tangent.lengthSq() < 1e-8 ? sign * Math.PI / 2
      : Math.atan2(tangent.dot(side), tangent.dot(heading));
    yawFrom = currentYaw;
    yawTo = THREE.MathUtils.clamp(currentYaw + delta, -FALL_DEFLECTION_LIMIT, FALL_DEFLECTION_LIMIT);
    yawStart = angle;
    yawEnd = Math.min(target, angle + Math.min(0.22, Math.max(0.01, (target - angle) * 0.45)));
    rollFrom = rollAt(angle);
    rollTo = THREE.MathUtils.clamp(rollFrom + sign * FALL_DEFLECTION_LIMIT, -FALL_ROLL_LIMIT, FALL_ROLL_LIMIT);
    rollStart = angle;
    rollEnd = yawEnd;
  }

  syncEnergyBaseline();
  prepare(0);
  return {
    step(dt) {
      age += dt;
      const t = Math.min(1, age / duration);
      const angle = THREE.MathUtils.lerp(start, target, 0.09 * t + 0.91 * t ** 2.35);
      let from = fall.angle;
      while (!struck && angle > from) {
        const bounds = new THREE.Box3();
        const point = new THREE.Vector3();
        for (const a of [from, angle]) {
          pose(a, at, rotation);
          for (const capsule of moving) {
            for (const endpoint of [capsule.a, capsule.b]) {
              point.copy(endpoint).applyQuaternion(rotation).add(at);
              bounds.expandByPoint(point.clone().addScalar(capsule.r));
              bounds.expandByPoint(point.clone().addScalar(-capsule.r));
            }
          }
        }
        const margin = reach * (angle - from);
        bounds.min.x -= margin; bounds.min.z -= margin;
        bounds.max.x += margin; bounds.max.z += margin;
        bounds.min.y = -Infinity; bounds.max.y = Infinity;
        if (!search || version !== supportVersion() || !searchBounds.containsBox(bounds)) {
          searchBounds = bounds.clone().expandByVector(new THREE.Vector3(0.5, 0, 0.5));
          search = collisionSearch(supports(searchBounds));
          version = supportVersion();
        }
        const contact = search(pose, moving, from, angle, ignore);
        fall.replans++;
        if (!contact) break;
        place(contact.angle);
        const trunkCollision = contact.moving.kind === 'trunk'
          && (contact.support.voxel || contact.support.axis?.level === 0);
        if (contact.support.box && !contact.support.tree && !contact.support.limb) {
          plan.hit = { obstacle: contact.support, point: contact.point };
          target = start = contact.angle;
          duration = 0.45;
          age = 0;
          impact();
          return false;
        }
        if (trunkCollision && contact.support.tree) {
          ignoredTrunks.add(contact.support.tree);
          slideAtContact(contact, contact.angle);
          plan.hit = null;
          plan = planFall(origin, direction, tree.voxels.radius, chains, floor, undefined, undefined,
            groundSupports(), contact.angle, rollAt);
          prepare(contact.angle, plan.angle);
          return false;
        } else {
          let detached = false;
          const candidates = branchCandidates(contact);
          if (!candidates.length && contact.support.axis?.level > 0 && contact.support.limb)
            ignoreBranch(ignoredSupportBranches, contact.support.limb, contact.support.axis);
          if (!candidates.length && contact.moving.kind === 'branch' && contact.moving.limb && contact.moving.axis)
            ignoreBranch(ignoredMovingBranches, contact.moving.limb, contact.moving.axis);
          if (broken < BRANCHES) {
            for (const candidate of candidates) {
              const used = breakBranch({ ...candidate, energy });
              if (used === null) continue;
              if (!Number.isFinite(used) || used < 0 || used > energy + 1e-8)
                throw new Error(`animateFall: недопустимые затраты энергии излома ${used} Дж при запасе ${energy} Дж`);
              energy = Math.max(0, energy - used);
              broken++;
              detached = true;
              if (candidate.support) ignoreBranch(ignoredSupportBranches, candidate.limb, candidate.axis);
              else ignoreBranch(ignoredMovingBranches, candidate.limb, candidate.axis);
              syncEnergyBaseline();
              moving = fallingCapsules(tree, fall);
              reach = Math.max(...moving.flatMap(c => [c.a.length(), c.b.length()]));
              plan = planFall(origin, direction, tree.voxels.radius, chains, floor, query, tree.root, groundSupports(), contact.angle, rollAt);
              search = null;
              break;
            }
          }
          for (const candidate of candidates) {
            if (candidate.support) ignoreBranch(ignoredSupportBranches, candidate.limb, candidate.axis);
            else ignoreBranch(ignoredMovingBranches, candidate.limb, candidate.axis);
          }
          if (!candidates.length && contact.support.tree && !contact.support.limb) ignoredTrunks.add(contact.support.tree);
          if (detached) version = undefined;
        }
        from = contact.angle;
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
        ignoreBranch(ignoredMovingBranches, branch.limb, branch.axis);
        syncEnergyBaseline();
        moving = fallingCapsules(tree, fall);
        reach = Math.max(...moving.flatMap(c => [c.a.length(), c.b.length()]));
        plan = planFall(origin, direction, tree.voxels.radius, chains, floor, query, tree.root, groundSupports(), fall.angle, rollAt);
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
      if (settle === 1) fall.u.copy(direction).applyAxisAngle(UP, yawAt(target)).setY(0).normalize();
      return settle === 1;
    },
  };
}
