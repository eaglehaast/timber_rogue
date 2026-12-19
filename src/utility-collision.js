import * as THREE from 'three';

const BOX_EPSILON = 0.015;

export function boxesAlongPath(path, radius, utility, { blocksPlayer = false, step = 1.5 } = {}) {
  const points = path.map(point => point.isVector3 ? point : new THREE.Vector3(...point));
  const obstacles = [];
  const add = (a, b) => {
    const box = new THREE.Box3().setFromPoints([a, b]).expandByScalar(radius + BOX_EPSILON);
    const center = box.getCenter(new THREE.Vector3());
    const radiusXZ = Math.hypot(box.max.x - center.x, box.max.z - center.z);
    obstacles.push({ kind: 'utility', utility, blocksPlayer, box, center, radiusXZ });
  };
  if (points.length === 1) add(points[0], points[0]);
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index], length = a.distanceTo(b);
    const parts = Math.max(1, Math.ceil(length / step));
    for (let part = 0; part < parts; part++) {
      add(a.clone().lerp(b, part / parts), a.clone().lerp(b, (part + 1) / parts));
    }
  }
  return obstacles;
}

export function blocksUtilityPlayer(obstacles, x, z, radius, playerHeight = 1.8) {
  return obstacles.some(({ blocksPlayer, box }) => {
    if (!blocksPlayer || box.min.y >= playerHeight || box.max.y <= 0) return false;
    const nearestX = THREE.MathUtils.clamp(x, box.min.x, box.max.x);
    const nearestZ = THREE.MathUtils.clamp(z, box.min.z, box.max.z);
    return (x - nearestX) ** 2 + (z - nearestZ) ** 2 <= radius ** 2;
  });
}

export function utilitySectionThreatened(threats, utility, a, b) {
  const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  for (const { utility: threatenedUtility, box } of threats) {
    if (threatenedUtility === utility && x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z) return true;
  }
  return false;
}

export function utilityThreats(forecast, origin, height, obstacles) {
  const sectors = [forecast, forecast.other].filter(sector => sector?.dir?.lengthSq());
  for (const tip of forecast.tips ?? []) {
    if (tip.lengthSq()) sectors.push({ dir: tip.clone().setY(0).normalize(), reach: tip.length(), half: 0 });
  }
  const threatened = new Set();
  const reach = Math.max(0, ...sectors.map(sector => sector.reach));
  for (const obstacle of obstacles) {
    if (obstacle.kind !== 'utility' || obstacle.box.min.y > origin.y + height || obstacle.box.max.y < origin.y) continue;
    const center = obstacle.center;
    const dx = center.x - origin.x, dz = center.z - origin.z, distance = Math.hypot(dx, dz);
    const radius = obstacle.radiusXZ;
    if (distance > reach + radius) continue;
    if (sectors.some(({ dir, reach, half }) => {
      if (distance > reach + radius) return false;
      const along = dx * dir.x + dz * dir.z, across = Math.abs(dx * dir.z - dz * dir.x);
      const angle = Math.abs(Math.atan2(across, along));
      return angle <= half + Math.atan2(radius, Math.max(distance, radius));
    })) threatened.add(obstacle);
  }
  return threatened;
}
