import assert from 'node:assert/strict';
import {
  ringHeights, wrapPointIndex, shortestPointDelta, pointAzimuth,
  trunkSurfacePoint,
  ENGINEERING_RING_STEP, ENGINEERING_POINTS_PER_RING,
} from './src/engineering-geometry.js';

const heights = ringHeights();
assert.equal(heights.length, 14);
assert.equal(heights[0], 0.05);
assert.equal(heights.at(-1), 2);
assert.ok(heights.every((height, index) => index === 0 || Math.abs(height - heights[index - 1] - ENGINEERING_RING_STEP) < 1e-9));
assert.equal(ENGINEERING_POINTS_PER_RING, 8);
assert.equal(wrapPointIndex(7, 1), 0);
assert.equal(wrapPointIndex(0, -1), 7);
assert.equal(shortestPointDelta(7, 0), 1);
assert.equal(shortestPointDelta(0, 7), -1);
assert.equal(pointAzimuth(4), Math.PI);
const surface = trunkSurfacePoint({ center: () => ({ x: 0.2, z: -0.1 }), outline: () => 0.12 }, 0.8, Math.PI / 2);
assert.ok(Math.abs(surface.x - 0.2) < 1e-9);
assert.equal(surface.y, 0.8);
assert.ok(Math.abs(surface.z - 0.02) < 1e-9);
