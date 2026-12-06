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
