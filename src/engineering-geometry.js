export const ENGINEERING_RING_STEP = 0.15;
export const ENGINEERING_MIN_HEIGHT = 0.05;
export const ENGINEERING_MAX_HEIGHT = 2;
export const ENGINEERING_POINTS_PER_RING = 8;

export function ringHeights(min = ENGINEERING_MIN_HEIGHT, max = ENGINEERING_MAX_HEIGHT, step = ENGINEERING_RING_STEP) {
  const count = Math.floor((max - min) / step + 1e-9);
  return Array.from({ length: count + 1 }, (_, index) => min + index * step);
}

export function wrapPointIndex(index, delta, count = ENGINEERING_POINTS_PER_RING) {
  return (index + delta % count + count) % count;
}

export function shortestPointDelta(from, to, count = ENGINEERING_POINTS_PER_RING) {
  const delta = ((to - from + count / 2) % count + count) % count - count / 2;
  return delta;
}

export function pointAzimuth(index, count = ENGINEERING_POINTS_PER_RING) {
  return index * Math.PI * 2 / count;
}

export function trunkSurfacePoint(stem, y, azimuth, offset = 0) {
  const center = stem.center(y), radius = stem.outline(azimuth, y) + offset;
  return {
    x: center.x + Math.cos(azimuth) * radius,
    y,
    z: center.z + Math.sin(azimuth) * radius,
  };
}

export function blocksStandingTrunk(shape, dx, dz, feet, eye, bodyRadius, zone, stumps) {
  const { mid, reach, stems } = shape;
  if (Math.abs(dx - mid.x) > reach.x + bodyRadius || Math.abs(dz - mid.z) > reach.z + bodyRadius) return false;
  for (const [i, stem] of stems.entries()) {
    const high = Math.min(feet + eye, zone, stumps?.[i] ?? zone);
    for (let y = Math.max(0, feet); y <= high; y += 0.1) {
      const center = stem.center(y);
      const sx = dx - center.x, sz = dz - center.z;
      if (Math.hypot(sx, sz) < stem.outline(Math.atan2(sz, sx), y) + bodyRadius) return true;
    }
  }
  return false;
}
