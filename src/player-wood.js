import * as THREE from 'three';
import { closest } from './bodies.js';
import { section } from './axis.js';

const MIN_RADIUS = 0.05;

export function limbPlayerWood(limb, matrix, center) {
  return limb.shape.filter((c) => {
    const radius = c.a.equals(c.b) ? section(c.axis, (c.from + c.to) / 2).r : c.r;
    return radius >= MIN_RADIUS;
  }).map((c) => ({
    a: c.a.clone().applyMatrix4(matrix).sub(center),
    b: c.b.clone().applyMatrix4(matrix).sub(center),
    r: c.r,
  }));
}

export function voxelPlayerWood(body) {
  const low = new THREE.Vector3(Infinity, Infinity, Infinity), high = low.clone().negate();
  for (const c of body.capsules) {
    low.min(c.a.clone().addScalar(-c.r));
    high.max(c.a.clone().addScalar(c.r));
  }
  if (Math.min(high.x - low.x, high.z - low.z) < 2 * MIN_RADIUS) return [];
  return body.capsules;
}

export function setPlayerWood(body, capsules) {
  body.playerWood = capsules;
  body.playerWoodReach = capsules.reduce((reach, c) => Math.max(reach, c.a.length() + c.r, c.b.length() + c.r), 0);
}

// Игрок проверяется в координатах тела: его древесная форма строится только при создании тела.
export function blocksPlayerWood(trees, from, to, height, radius) {
  const low = new THREE.Vector3(), high = new THREE.Vector3();
  const oldLow = new THREE.Vector3(), oldHigh = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const tree of trees) for (const body of tree.world.bodies) {
    if (!body.playerWood?.length) continue;
    const origin = body.position.clone().add(tree.root.position);
    if (Math.hypot(to.x - origin.x, to.z - origin.z) > body.playerWoodReach + radius) continue;
    const inverse = body.quaternion.clone().invert();
    const local = (p, out) => out.copy(p).sub(origin).applyQuaternion(inverse);
    local(to, low);
    local(a.copy(to).addScaledVector(THREE.Object3D.DEFAULT_UP, height), high);
    local(from, oldLow);
    local(a.copy(from).addScaledVector(THREE.Object3D.DEFAULT_UP, height), oldHigh);
    for (const c of body.playerWood) {
      // Высота проверяется в мировых осях, а расстояние — в осях тела.
      const ay = a.copy(c.a).applyQuaternion(body.quaternion).add(origin).y;
      const by = b.copy(c.b).applyQuaternion(body.quaternion).add(origin).y;
      if (Math.max(ay, by) + c.r < to.y || Math.min(ay, by) - c.r > to.y + height) continue;
      const reach2 = (radius + c.r) ** 2;
      const distance = closest(low, high, c.a, c.b, a, b);
      if (distance >= reach2) continue;
      const previous = closest(oldLow, oldHigh, c.a, c.b, a, b);
      if (previous >= reach2 || distance < previous - 1e-10) return true;
    }
  }
  return false;
}
