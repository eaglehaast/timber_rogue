import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels, VOXEL, trackMeasure } = await import('./src/trunk.js');
const { DENSITY } = await import('./src/maple.js');
const { section, sectionSummary, leaning } = await import('./src/physics.js');
const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const up = new THREE.Vector3(0, 1, 0), y = 2;
const stem = maple.shape.stems[0].center(y);
const away = stem.clone().sub(maple.shape.stems[1].center(y)).setY(0).normalize();

function referenceSection(voxels) {
  const all = [], intact = [], { n, m } = voxels;
  for (let k = 0; k < m; k++) for (let i = 0; i < n; i++) {
    const col = k * n + i, gap = voxels.gap[col];
    let through = true;
    for (let j = voxels.cutLow; j <= voxels.cutHigh; j++) if (!voxels.at(i, j, k)) { through = false; break; }
    if ((!gap && !through) || !voxels.held(voxels.middle * n * m + col)) continue;
    const f = {
      col, x: voxels.x(i), z: voxels.z(k), gap,
      mid: ((voxels.gapLow[col] + voxels.gapHigh[col] + 1) / 2) * VOXEL,
      normal: voxels.normals.subarray(col * 3, col * 3 + 3),
    };
    all.push(f);
    if (!gap) intact.push(f);
  }
  const sink = intact.length ? 0 : Math.min(...all.map(f => f.gap)) * VOXEL;
  for (const f of all) f.open = f.gap * VOXEL - sink;
  let x0 = 0, z0 = 0;
  for (const f of intact) { x0 += f.x; z0 += f.z; }
  return { n, all, intact, sink, x0: x0 / (intact.length || 1), z0: z0 / (intact.length || 1) };
}

function compareSection(voxels) {
  const summary = sectionSummary(voxels), reference = referenceSection(voxels);
  assert.equal(summary.allCount, reference.all.length);
  assert.equal(summary.intactCount, reference.intact.length);
  const sums = (items, field) => items.reduce((sum, f) => sum + f[field], 0);
  for (const [actual, expected] of [
    [summary.allX, sums(reference.all, 'x')],
    [summary.allZ, sums(reference.all, 'z')],
    [summary.intactX, sums(reference.intact, 'x')],
    [summary.intactZ, sums(reference.intact, 'z')],
  ]) assert.ok(Math.abs(actual - expected) < 1e-9, `section summary mismatch ${actual} != ${expected}`);
  const measured = section(voxels);
  assert.deepEqual(
    measured.all.map(({ col, gap }) => [col, gap]).sort((a, b) => a[0] - b[0]),
    reference.all.map(({ col, gap }) => [col, gap]).sort((a, b) => a[0] - b[0]),
  );
  return { summary, reference };
}

function simulate(step, sideSign, angle) {
  const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
  voxels.standing = true;
  voxels.body = 3;
  const mass = trackMeasure(voxels, voxels.body, 0);
  const outward = away.clone().multiplyScalar(sideSign);
  const side = up.clone().cross(outward);
  const along = outward.clone().negate().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
  const normal = side.clone().cross(along);
  const origin = stem.clone().addScaledVector(outward, 0.14).setY(y + 0.005);
  const edge = origin.clone();
  let depth = 0, critical = null, events = 0, maxMassError = 0;
  while (depth < 0.5 && !critical) {
    const delta = Math.min(step, 0.5 - depth), previousDepth = depth;
    edge.addScaledVector(along, delta);
    depth += delta;
    const result = voxels.carveSweep({ origin: edge, along, side, normal }, -delta - VOXEL, 0, 0.25, event => {
      events++;
      voxels.breakLoose();
      const body = voxels.cutStems(3);
      if (body && body !== voxels.body) {
        voxels.body = body;
        mass.reset(body, voxels.middle);
      }
      const { summary, reference } = compareSection(voxels);
      const zone = voxels.measure(voxels.body, voxels.middle);
      const woodCount = zone.volume / VOXEL ** 3;
      const woodSums = {
        count: woodCount,
        x: zone.center.x * woodCount,
        y: zone.center.y * woodCount,
        z: zone.center.z * woodCount,
      };
      maxMassError = Math.max(maxMassError,
        Math.abs(mass.value.count - woodSums.count),
        Math.abs(mass.value.x - woodSums.x),
        Math.abs(mass.value.y - woodSums.y),
        Math.abs(mass.value.z - woodSums.z));
      const stems = maple.stems.map(s => s.weight);
      const crownMass = stems.reduce((sum, s, i) => sum + ((voxels.body & (1 << i)) ? s.mass : 0), 0);
      const woodMass = DENSITY * zone.volume;
      const center = new THREE.Vector3();
      stems.forEach((s, i) => { if (voxels.body & (1 << i)) center.addScaledVector(s.com, s.mass); });
      center.addScaledVector(zone.center, woodMass).divideScalar(crownMass + woodMass);
      const weight = (crownMass + woodMass) * 9.81;
      const state = leaning({ summary }, center, weight, false);
      const expected = leaning(reference, center, weight);
      assert.ok(state.u.distanceTo(expected.u) < 1e-12, 'cached and full directions differ');
      assert.ok(Math.abs(state.load - expected.load) < 1e-10, 'cached and full load differ');
      if (state.load < 1) return true;
      const consumed = THREE.MathUtils.clamp(delta + event.s, 0, delta);
      depth = previousDepth + consumed;
      critical = {
        depth, intact: summary.intactCount, all: summary.allCount,
        direction: state.u.clone(), load: state.load, events,
      };
      return false;
    });
    if (result.stopped) break;
  }
  assert.ok(critical, `step ${step} did not reach a critical state`);
  assert.ok(critical.intact > 0, 'test should break before all intact columns are lost');
  assert.ok(maxMassError < 1e-9, `incremental mass drift ${maxMassError}`);
  return { ...critical, maxMassError };
}

function benchmarkSweep(progressive) {
  const voxels = new TrunkVoxels(maple.shape, mapleZone, []);
  voxels.standing = true;
  voxels.body = 3;
  let mass, com = new THREE.Vector3(), weight = 0;
  const stems = maple.stems.map(s => s.weight);
  const updateWeight = () => {
    const woodMass = DENSITY * mass.value.count * VOXEL ** 3;
    weight = stems.reduce((sum, s, i) => sum + ((voxels.body & (1 << i)) ? s.mass : 0), woodMass);
    com.set(mass.value.x, mass.value.y, mass.value.z).multiplyScalar(DENSITY * VOXEL ** 3);
    stems.forEach((s, i) => { if (voxels.body & (1 << i)) com.addScaledVector(s.com, s.mass); });
    com.divideScalar(weight);
  };
  mass = trackMeasure(voxels, voxels.body, 0, updateWeight);
  updateWeight();
  const outward = away.clone(), side = up.clone().cross(outward);
  const along = outward.clone().negate(), normal = side.clone().cross(along);
  const origin = stem.clone().addScaledVector(outward, 0.14).setY(y + 0.005);
  const edge = origin.clone();
  const delta = 0.01, duration = 0.08;
  let depth = 0, events = 0, checks = 0, checkMs = 0;
  const update = () => {
    const started = performance.now();
    checks++;
    voxels.breakLoose();
    const body = voxels.cutStems(3);
    if (body && body !== voxels.body) {
      voxels.body = body;
      mass.reset(body, voxels.middle);
      updateWeight();
    }
    const summary = sectionSummary(voxels);
    assert.ok(summary.allCount, `benchmark lost its section: progressive=${progressive}, depth=${depth}, body=${voxels.body}, cut=${voxels.cutLow}:${voxels.cutHigh}`);
    const state = leaning({ summary }, com, weight * 9.81, false);
    assert.ok(state.load < 1, 'benchmark horizon must stay below critical load');
    checkMs += performance.now() - started;
  };
  const started = performance.now();
  while (depth < duration) {
    const step = Math.min(delta, duration - depth);
    edge.addScaledVector(along, step);
    depth += step;
    const result = voxels.carveSweep({ origin: edge, along, side, normal }, -step - VOXEL, 0, 0.25, progressive
      ? () => { events++; update(); return true; }
      : undefined);
    if (!progressive && result.volume) update();
    assert.equal(result.stopped, false);
    if (voxels.cutHigh >= 0) {
      const sec = section(voxels);
      leaning(sec, com, weight * 9.81, false);
    }
  }
  return { elapsed: performance.now() - started, events, checks, checkMs };
}

for (let i = 0; i < 3; i++) {
  benchmarkSweep(false);
  benchmarkSweep(true);
}
const batchedTimes = [], progressiveTimes = [], batchCheckTimes = [], progressiveCheckTimes = [];
let benchmarkEvents = 0, batchChecks = 0;
for (let i = 0; i < 15; i++) {
  const batched = benchmarkSweep(false), progressive = benchmarkSweep(true);
  batchedTimes.push(batched.elapsed);
  progressiveTimes.push(progressive.elapsed);
  batchCheckTimes.push(batched.checkMs);
  progressiveCheckTimes.push(progressive.checkMs);
  benchmarkEvents = progressive.events;
  batchChecks = batched.checks;
}
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const batchedMs = median(batchedTimes), progressiveMs = median(progressiveTimes);
const batchCheckMs = median(batchCheckTimes), progressiveCheckMs = median(progressiveCheckTimes);
console.log(`0.08 m / 10 mm steps: total batch=${batchedMs.toFixed(2)} ms, event=${progressiveMs.toFixed(2)} ms; state checks=${batchCheckMs.toFixed(3)} ms/${batchChecks}, ${progressiveCheckMs.toFixed(3)} ms/${benchmarkEvents} (added ${(progressiveCheckMs - batchCheckMs).toFixed(3)} ms)`);

for (const [side, angle] of [[1, 0], [-1, 0], [1, 0.35], [-1, -0.25]]) {
  const fine = simulate(0.001, side, angle), coarse = simulate(0.01, side, angle);
  const difference = THREE.MathUtils.radToDeg(fine.direction.angleTo(coarse.direction));
  assert.ok(difference <= 1, `1/10 mm directions differ by ${difference} degrees`);
  assert.ok(Math.abs(fine.depth - coarse.depth) < 1e-9, 'same cell event must stop at the same depth');
  console.log(`side=${side} angle=${angle}: critical=${fine.depth.toFixed(6)} m, direction delta=${difference.toFixed(6)}°, events=${fine.events}, incremental mass error=${Math.max(fine.maxMassError, coarse.maxMassError)}`);
}
