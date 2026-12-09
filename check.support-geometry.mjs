import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });
const { leaning, fallDirection, kerfGap, section } = await import('./src/physics.js');
const { TrunkVoxels, VOXEL } = await import('./src/trunk.js');
const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { DENSITY } = await import('./src/maple.js');
const fixture = all => ({ all, intact: all.filter(f => !f.gap), sink: 0 });
const degrees = v => THREE.MathUtils.radToDeg(Math.atan2(v.z, v.x));
const disc = [];
for (let i = -10; i <= 10; i++) for (let k = -10; k <= 10; k++) {
  if (i * i + k * k <= 100) disc.push({ x: i * VOXEL, z: k * VOXEL, gap: 0 });
}
const center = new THREE.Vector3(0.04, 0, 0.02);
const cases = [
  ['symmetric', disc, new THREE.Vector3(), null],
  ['one-sided', disc.filter(f => f.x >= 0.08), center, 178.133180458712],
  ['narrow-strip', disc.filter(f => Math.abs(f.z) <= 0.02), center, 87.43351854332045],
  ['asymmetric', disc.filter(f => f.x + f.z < 0.12 && f.z > -0.1), center, 27.54234841246918],
];
for (const [name, fibres, c, expected] of cases) {
  const sec = fixture(fibres), lean = leaning(sec, c, 981);
  const heavy = leaning(sec, c, 98100);
  assert.ok(lean.load < 1);
  assert.ok(Math.abs(heavy.load - lean.load * 100) < 1e-10);
  if (expected === null) {
    assert.equal(lean.balanced, true);
    assert.equal(lean.u.lengthSq(), 0);
    assert.equal(lean.tilt, 0);
    assert.equal(kerfGap(sec, lean, c), VOXEL);
    assert.throws(() => fallDirection(lean), /равновесие/);
    continue;
  }
  assert.ok(Math.abs(degrees(lean.u) - expected) < 1e-9, name);
  assert.ok(heavy.load > 1);
  assert.ok(lean.u.distanceTo(heavy.u) < 1e-12);
  const x0 = fibres.reduce((s, f) => s + f.x, 0) / fibres.length;
  const z0 = fibres.reduce((s, f) => s + f.z, 0) / fibres.length;
  assert.ok(lean.u.x * (c.x - x0) + lean.u.z * (c.z - z0) > 0);
  const changed = fixture(fibres.map((f, i) => ({ ...f, x: f.x + (i === 0 ? 1e-6 : 0) })));
  assert.ok(THREE.MathUtils.radToDeg(lean.u.angleTo(leaning(changed, c, 981).u)) < 0.01);
  console.log(`${name}: direction=${degrees(lean.u).toFixed(6)}°, load=${lean.load.toFixed(6)}`);
}
const strip = cases[2][1], rotation = new THREE.Matrix4().makeRotationY(-0.4);
const rotated = fixture(strip.map(f => {
  const p = new THREE.Vector3(f.x, 0, f.z).applyMatrix4(rotation);
  return { x: p.x, z: p.z, gap: 0 };
}));
const original = leaning(fixture(strip), center, 981);
assert.ok(original.u.clone().applyMatrix4(rotation).distanceTo(leaning(rotated, center.clone().applyMatrix4(rotation), 981).u) < 1e-12);

// Пропил с переменной шириной: вес после осадки держат только сомкнувшиеся колонки.
const narrow = fixture([{ x: -0.1, z: 0, gap: 1 }, { x: 0.1, z: 0, gap: 3 }]);
narrow.sink = VOXEL;
const detached = leaning(narrow, new THREE.Vector3(), 981);
assert.equal(detached.u.x, 1);
assert.ok(detached.load > 1);
const flat = fixture([{ x: -0.1, z: 0, gap: 1 }, { x: 0.1, z: 0, gap: 1 }]);
flat.sink = VOXEL;
const resting = leaning(flat, new THREE.Vector3(0.02, 0, 0), 981);
assert.ok(resting.load < 1);
assert.equal(resting.tilt, 0);
const centered = leaning(flat, new THREE.Vector3(), 981);
assert.equal(centered.balanced, true);
const moved = leaning(flat, new THREE.Vector3(0.2, 0, 0), 981);
assert.ok(moved.load > 1);
assert.equal(fallDirection(moved).x, 1, 'сдвиг массы при сходе со спила создаёт направление без старого вектора');

function simulate(maple, step, azimuth, angle, damaged = false) {
  const v = new TrunkVoxels(maple.shape, mapleZone, []);
  v.standing = true;
  const mask = (1 << maple.stems.length) - 1;
  v.body = mask;
  const y = 1, stem = maple.shape.stems[0].center(y), up = new THREE.Vector3(0, 1, 0);
  const outward = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
  const side = up.clone().cross(outward);
  const along = outward.clone().negate().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
  const normal = side.clone().cross(along);
  const origin = stem.clone().addScaledVector(outward, v.radius + 0.04).setY(y + 0.005);
  const width = v.radius * 2 + 0.2;
  if (damaged) {
    const other = new THREE.Vector3(0, 0, 1);
    const removed = v.carve({
      origin: stem.clone().addScaledVector(other, v.radius + 0.04).setY(y + 0.005),
      along: other.clone().negate(), side: up.clone().cross(other), normal: up,
    }, 0, v.radius + 0.04, width);
    assert.ok(removed > 0, 'предварительный пропил должен удалить древесину');
    v.breakLoose();
  }
  const edge = origin.clone();
  let depth = 0, critical = null, checks = 0, calculationMs = 0;
  while (depth < width * 2 && !critical) {
    const previous = depth, delta = Math.min(step, width * 2 - depth);
    edge.addScaledVector(along, delta); depth += delta;
    const result = v.carveSweep({ origin: edge, along, side, normal }, -delta - VOXEL, 0, width, event => {
      checks++; v.breakLoose();
      const body = v.cutStems(mask);
      if (body) v.body = body;
      const sec = section(v), wood = v.measure(v.body, v.middle);
      let mass = wood.volume * DENSITY;
      const c = wood.center.clone().multiplyScalar(mass);
      maple.stems.forEach((s, i) => {
        if (!(v.body & (1 << i))) return;
        c.addScaledVector(s.weight.com, s.weight.mass); mass += s.weight.mass;
      });
      c.divideScalar(mass);
      const began = performance.now();
      const lean = leaning(sec, c, mass * 9.81);
      calculationMs += performance.now() - began;
      if (lean.balanced || lean.load < 1) return true;
      assert.ok(sec.intact.length > 0, 'остановка должна предшествовать удалению всех колонок');
      const predicted = fallDirection(lean);
      critical = {
        depth: previous + THREE.MathUtils.clamp(delta + event.s, 0, delta),
        direction: predicted, intact: sec.intact.length, checks, calculationMs,
      };
      return false;
    });
    if (result.stopped) {
      assert.ok(critical);
      assert.equal(checks, critical.checks, 'после критического события больше нет удалений');
      break;
    }
  }
  assert.ok(critical);
  return critical;
}

for (const sample of ['12-0', '20-0', '30-0']) {
  const bytes = gunzipSync(await readFile(`assets/maples/${sample}.bin.gz`));
  const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  for (const [azimuth, angle, damaged] of [[0, 0, false], [Math.PI / 4, 0, false], [Math.PI / 2, 0, false], [Math.PI, 0, false], [0, Math.PI / 6, false], [0, 0, true]]) {
    const fine = simulate(maple, 0.001, azimuth, angle, damaged);
    const coarse = simulate(maple, 0.01, azimuth, angle, damaged);
    const difference = THREE.MathUtils.radToDeg(fine.direction.angleTo(coarse.direction));
    assert.ok(difference <= 1, `${sample}: ${difference}°`);
    assert.ok(Math.abs(fine.depth - coarse.depth) < 1e-9);
    console.log(`${sample} side=${THREE.MathUtils.radToDeg(azimuth)}° cut=${THREE.MathUtils.radToDeg(angle)}° damaged=${damaged}: direction=${degrees(fine.direction).toFixed(6)}°, depth=${fine.depth.toFixed(6)} m, delta=${difference.toFixed(6)}°, intact=${fine.intact}/${coarse.intact}, checks=${coarse.checks}, calculation=${coarse.calculationMs.toFixed(3)} ms`);
  }
}
console.log('Опора: четыре сечения, равновесие, масса, поворот, щель, повреждения и первый критический event проверены');
