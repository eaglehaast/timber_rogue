import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const BASELINE_REVISION = '72446c3255134d0c2ba3f7ef639f0253471234f2';
const WARMUP = 10;
const SAMPLES = 30;

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

let oldSource = execFileSync('git', ['show', `${BASELINE_REVISION}:src/trunk.js`], { encoding: 'utf8' });
oldSource = oldSource
  .replace("'./bark.js'", JSON.stringify(new URL('../src/bark.js', import.meta.url).href))
  .replace("'./cut-region.js'", JSON.stringify(new URL('../src/cut-region.js', import.meta.url).href))
  .replace("'three'", JSON.stringify(import.meta.resolve('three')));
const oldModule = await import(`data:text/javascript;base64,${Buffer.from(oldSource).toString('base64')}`);
const { TrunkVoxels } = await import('../src/trunk.js');
const { decodeMaple, mapleZone } = await import('../src/maple-library.js');

const readSample = async key => {
  const compressed = await readFile(new URL(`../assets/maples/${key}.bin.gz`, import.meta.url));
  const bytes = gunzipSync(compressed);
  return decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};
const maple = await readSample('12-1');
const classes = { baseline: oldModule.TrunkVoxels, current: TrunkVoxels };
const samples = { baseline: { constructor: [], remesh: [] }, current: { constructor: [], remesh: [] } };
const pairedDeltas = { constructor: [], remesh: [] };
const hashes = { baseline: null, current: null };
const verifiedGridSamples = [];
const hash = data => createHash('sha256').update(data).digest('hex');
const summarize = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(3),
    p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(3),
    samples: sorted.length,
  };
};

for (let run = 0; run < WARMUP + SAMPLES; run++) {
  const order = run % 2 ? ['current', 'baseline'] : ['baseline', 'current'];
  const pair = {};
  for (const key of order) {
    const start = performance.now();
    const trunk = new classes[key](maple.shape, mapleZone, []);
    const constructed = performance.now();
    trunk.remesh();
    const meshed = performance.now();
    const dataHash = hash(trunk.data);
    if (hashes[key] !== null) assert.equal(dataHash, hashes[key], `${key} trunk data changed between runs`);
    hashes[key] = dataHash;
    pair[key] = { constructor: constructed - start, remesh: meshed - constructed };
    if (run >= WARMUP) {
      samples[key].constructor.push(pair[key].constructor);
      samples[key].remesh.push(pair[key].remesh);
    }
    trunk.group.traverse(object => object.geometry?.dispose());
  }
  assert.equal(hashes.current, hashes.baseline, 'baseline and current trunk data differ');
  if (run >= WARMUP) {
    pairedDeltas.constructor.push(pair.current.constructor - pair.baseline.constructor);
    pairedDeltas.remesh.push(pair.current.remesh - pair.baseline.remesh);
  }
}

for (const radius of [10, 12, 20, 30]) {
  for (let variant = 0; variant < 3; variant++) {
    const key = `${radius}-${variant}`;
    if (key === '12-1') continue;
    const sample = await readSample(key);
    const baseline = new classes.baseline(sample.shape, mapleZone, []);
    const current = new classes.current(sample.shape, mapleZone, []);
    for (const field of ['data', 'top', 'sums', 'owner']) {
      assert.deepEqual(current[field], baseline[field], `${key} ${field} differs from baseline`);
    }
    verifiedGridSamples.push(key);
  }
}

console.log(JSON.stringify({
  baselineRevision: BASELINE_REVISION,
  testedRevision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  sample: 'assets/maples/12-1.bin.gz',
  scenario: 'construct and remesh a filled TrunkVoxels grid; no cutting, browser rendering or physical input',
  method: `Node.js ${process.version} wall time; alternating order, ${WARMUP} warmups then ${SAMPLES} samples`,
  dataHash: hashes.current,
  verifiedGridSamples: ['12-1', ...verifiedGridSamples],
  metrics: Object.fromEntries(Object.entries(samples).map(([key, stages]) => [
    key, Object.fromEntries(Object.entries(stages).map(([stage, values]) => [stage, summarize(values)])),
  ])),
  pairedCurrentMinusBaselineMs: Object.fromEntries(
    Object.entries(pairedDeltas).map(([stage, values]) => [stage, summarize(values)]),
  ),
}, null, 2));
