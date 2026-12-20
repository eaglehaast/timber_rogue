import * as THREE from 'three';
import { closest } from './bodies.js';

export function closestBox(a, b, box, onLine, onBox) {
  const d = b.clone().sub(a), breaks = [0, 1];
  for (const axis of ['x', 'y', 'z']) {
    if (!d[axis]) continue;
    for (const edge of [box.min[axis], box.max[axis]]) {
      const t = (edge - a[axis]) / d[axis];
      if (t > 0 && t < 1) breaks.push(t);
    }
  }
  breaks.sort((x, y) => x - y);
  let best = Infinity;
  const point = new THREE.Vector3(), nearest = new THREE.Vector3();
  const test = t => {
    point.copy(a).addScaledVector(d, t);
    box.clampPoint(point, nearest);
    const distance = point.distanceToSquared(nearest);
    if (distance < best) {
      best = distance;
      onLine.copy(point);
      onBox.copy(nearest);
    }
  };
  for (let i = 1; i < breaks.length; i++) {
    const left = breaks[i - 1], right = breaks[i], middle = (left + right) / 2;
    let numerator = 0, denominator = 0;
    for (const axis of ['x', 'y', 'z']) {
      const value = a[axis] + d[axis] * middle;
      const edge = value < box.min[axis] ? box.min[axis] : value > box.max[axis] ? box.max[axis] : null;
      if (edge === null) continue;
      numerator += d[axis] * (a[axis] - edge);
      denominator += d[axis] ** 2;
    }
    test(left);
    test(right);
    if (denominator) test(THREE.MathUtils.clamp(-numerator / denominator, left, right));
  }
  return best;
}

export function voxelSupports(tree, low, high, size) {
  const v = tree.voxels, base = tree.base;
  const lo = new THREE.Vector3().subVectors(low, base), hi = new THREE.Vector3().subVectors(high, base);
  const i0 = Math.max(0, Math.ceil((lo.x - v.x0) / size) - 1), i1 = Math.min(v.n - 1, Math.floor((hi.x - v.x0) / size));
  const j0 = Math.max(0, Math.ceil(lo.y / size) - 1 - v.floor), j1 = Math.min(v.ny - 1, Math.floor(hi.y / size) - v.floor);
  const k0 = Math.max(0, Math.ceil((lo.z - v.z0) / size) - 1), k1 = Math.min(v.m - 1, Math.floor((hi.z - v.z0) / size));
  const result = [];
  for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
    if (!v.at(i, j, k)) continue;
    const min = new THREE.Vector3(v.x0 + i * size, (v.floor + j) * size, v.z0 + k * size).add(base);
    result.push({ box: new THREE.Box3(min, min.clone().addScalar(size)), tree, limb: null, voxel: { i, j, k }, voxelSize: size });
  }
  return result;
}

function exposedVoxelFace(support, normal) {
  const { i, j, k } = support.voxel, v = support.tree.voxels;
  const axes = [
    { value: Math.abs(normal.x), coordinate: 'x', step: Math.sign(normal.x) },
    { value: Math.abs(normal.y), coordinate: 'y', step: Math.sign(normal.y) },
    { value: Math.abs(normal.z), coordinate: 'z', step: Math.sign(normal.z) },
  ].sort((a, b) => b.value - a.value);
  for (const { coordinate, step } of axes) {
    if (!step) continue;
    const neighbor = { x: i, y: j, z: k };
    neighbor[coordinate] += step;
    if (neighbor.x >= 0 && neighbor.x < v.n && neighbor.y >= 0 && neighbor.y < v.ny
      && neighbor.z >= 0 && neighbor.z < v.m && v.at(neighbor.x, neighbor.y, neighbor.z)) return false;
    return true;
  }
  return false;
}

export function collisionContact(falling, support, motion) {
  const onFalling = new THREE.Vector3(), onSupport = new THREE.Vector3();
  const distance2 = support.box ? closestBox(falling.a, falling.b, support.box, onFalling, onSupport)
    : closest(falling.a, falling.b, support.a, support.b, onFalling, onSupport);
  const reach = falling.r + (support.box ? 0 : support.r);
  if (distance2 > reach * reach) return null;
  const normal = distance2
    ? onFalling.clone().sub(onSupport).normalize()
    : motion.lengthSq() ? motion.clone().negate().normalize() : null;
  if (!normal || (support.voxel && !exposedVoxelFace(support, normal))) return null;
  const movingAxis = falling.b.clone().sub(falling.a);
  const movingLength2 = movingAxis.lengthSq();
  const movingFraction = movingLength2
    ? THREE.MathUtils.clamp(onFalling.clone().sub(falling.a).dot(movingAxis) / movingLength2, 0, 1) : 0;
  const supportAxis = support.box ? null : support.b.clone().sub(support.a);
  const supportLength2 = supportAxis?.lengthSq();
  const supportFraction = supportLength2
    ? THREE.MathUtils.clamp(onSupport.clone().sub(support.a).dot(supportAxis) / supportLength2, 0, 1) : 0;
  return {
    point: onSupport.addScaledVector(normal, support.box ? 0 : support.r),
    movingPoint: onFalling.addScaledVector(normal, -falling.r),
    normal,
    s: support.box ? support.tree ? onSupport.y - support.tree.base.y : null
      : THREE.MathUtils.lerp(support.from, support.to, supportFraction),
    movingS: Number.isFinite(falling.from) && Number.isFinite(falling.to)
      ? THREE.MathUtils.lerp(falling.from, falling.to, movingFraction) : null,
  };
}

// Движущиеся капсулы задаются относительно начала траектории; опоры — в мировых координатах.
// pose(angle, position, rotation) задаёт ту же траекторию, что и видимое падение.
export function collisionSearch(supports) {
  const trunks = supports.filter(support => support.voxelQuery);
  supports = supports.filter(support => !support.voxelQuery);
  const cellSize = 0.5;
  const cells = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  const visit = (low, high, fn) => {
    for (let x = Math.floor(low.x / cellSize); x <= Math.floor(high.x / cellSize); x++)
      for (let y = Math.floor(low.y / cellSize); y <= Math.floor(high.y / cellSize); y++)
        for (let z = Math.floor(low.z / cellSize); z <= Math.floor(high.z / cellSize); z++) fn(key(x, y, z));
  };
  for (const support of supports) {
    const low = support.box ? support.box.min : support.a.clone().min(support.b).addScalar(-support.r);
    const high = support.box ? support.box.max : support.a.clone().max(support.b).addScalar(support.r);
    visit(low, high, (cell) => {
      if (!cells.has(cell)) cells.set(cell, []);
      cells.get(cell).push(support);
    });
  }
  return function sweep(pose, moving, from, to, ignore = () => false) {
    if (!moving.length || (!supports.length && !trunks.length) || to <= from) return null;
    const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
    const transform = (angle, capsule) => {
      pose(angle, position, rotation);
      return {
        ...capsule,
        a: capsule.a.clone().applyQuaternion(rotation).add(position),
        b: capsule.b.clone().applyQuaternion(rotation).add(position),
        r: capsule.r,
      };
  };
  const reach = Math.max(...moving.map(c => Math.max(c.a.length(), c.b.length())));
  const steps = Math.max(1, Math.ceil((to - from) * (reach + 1) / 0.01));
  let previous = moving.map(c => transform(from, c));
  for (let step = 1; step <= steps; step++) {
    const angle = THREE.MathUtils.lerp(from, to, step / steps);
    const current = moving.map(c => transform(angle, c));
    const hits = [];
    for (let i = 0; i < moving.length; i++) {
      const before = previous[i], after = current[i];
      const span = (to - from) / steps;
      const padding = after.r + Math.max(moving[i].a.length(), moving[i].b.length()) * span;
      const low = before.a.clone().min(before.b).min(after.a).min(after.b).addScalar(-padding);
      const high = before.a.clone().max(before.b).max(after.a).max(after.b).addScalar(padding);
      const candidates = new Set();
      visit(low, high, cell => { for (const candidate of cells.get(cell) ?? []) candidates.add(candidate); });
      for (const trunk of trunks) for (const candidate of voxelSupports(trunk.tree, low, high, trunk.voxelSize)) candidates.add(candidate);
      for (const support of candidates) {
        if (ignore(moving[i], support)) continue;
        const boundsLow = support.box ? support.box.min : support.a.clone().min(support.b).addScalar(-support.r);
        const boundsHigh = support.box ? support.box.max : support.a.clone().max(support.b).addScalar(support.r);
        if (low.x > boundsHigh.x || high.x < boundsLow.x ||
            low.y > boundsHigh.y || high.y < boundsLow.y ||
            low.z > boundsHigh.z || high.z < boundsLow.z) continue;
        const c1 = new THREE.Vector3(), c2 = new THREE.Vector3();
        const distance = capsule => support.box ? closestBox(capsule.a, capsule.b, support.box, c1, c2)
          : closest(capsule.a, capsule.b, support.a, support.b, c1, c2);
        const within = capsule => distance(capsule) <= (capsule.r + (support.box ? 0 : support.r)) ** 2;
        let lo = THREE.MathUtils.lerp(from, to, (step - 1) / steps), hi = angle;
        if (within(before)) {
          const axis = before.b.clone().sub(before.a);
          const length2 = axis.lengthSq();
          const k = length2 ? THREE.MathUtils.clamp(c1.clone().sub(before.a).dot(axis) / length2, 0, 1) : 0;
          const motion = after.a.clone().sub(before.a).lerp(after.b.clone().sub(before.b), k);
          const hit = collisionContact(before, support, motion);
          if (hit) hits.push({ ...hit, angle: lo, moving: moving[i], support });
          continue;
        }
        if (!within(after)) {
          let left = lo, right = hi;
          for (let n = 0; n < 48; n++) {
            const a = left + (right - left) / 3, b = right - (right - left) / 3;
            if (distance(transform(a, moving[i])) < distance(transform(b, moving[i]))) right = b;
            else left = a;
          }
          hi = (left + right) / 2;
          if (!within(transform(hi, moving[i]))) continue;
        }
        for (let n = 0; n < 40; n++) {
          const middle = (lo + hi) / 2;
          if (within(transform(middle, moving[i]))) hi = middle;
          else lo = middle;
        }
        const onEntry = transform(hi, moving[i]);
        within(onEntry);
        const fraction = onEntry.b.clone().sub(onEntry.a);
        const length2 = fraction.lengthSq();
        const k = length2 ? THREE.MathUtils.clamp(c1.clone().sub(onEntry.a).dot(fraction) / length2, 0, 1) : 0;
        const motion = after.a.clone().sub(before.a).lerp(after.b.clone().sub(before.b), k);
        const hit = collisionContact(onEntry, support, motion);
        if (hit) hits.push({ ...hit, angle: lo, moving: moving[i], support });
      }
    }
    if (hits.length) return hits.reduce((first, hit) => hit.angle < first.angle ? hit : first);
    previous = current;
  }
  return null;
  };
}

export function sweepCollision(pose, moving, supports, from, to, ignore) {
  return collisionSearch(supports)(pose, moving, from, to, ignore);
}
