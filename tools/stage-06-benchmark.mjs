import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

const BASELINE_REVISION = '51677e351def86e2269eae74d7946721cf5ccf80';
const WARMUP = 10;
const SAMPLES = 30;
const CUT_S = 1.041379013;

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

let oldSource = execFileSync('git', ['show', `${BASELINE_REVISION}:src/limbs.js`], { encoding: 'utf8' });
for (const path of ['shared-geometry.js', 'maple.js', 'physics.js', 'cut-region.js']) {
  oldSource = oldSource.replaceAll(`'./${path}'`, JSON.stringify(new URL(`../src/${path}`, import.meta.url).href));
}
oldSource = oldSource.replaceAll("'three'", JSON.stringify(import.meta.resolve('three')));
const oldModule = await import(`data:text/javascript;base64,${Buffer.from(oldSource).toString('base64')}`);
const { Kerf } = await import('../src/limbs.js');
const { TrunkVoxels } = await import('../src/trunk.js');
const { decodeMaple, mapleZone } = await import('../src/maple-library.js');

const compressed = await readFile(new URL('../assets/maples/12-1.bin.gz', import.meta.url));
const bytes = gunzipSync(compressed);
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const axis = maple.stems[1].lows[1].limb.parts[0].axis;
const profileBasis = (kerf) => ({
  origin: kerf.center.clone(),
  along: kerf.point.n.clone(),
  side: kerf.point.b.clone(),
});
const summarize = (samples) => {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(6),
    p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(6),
    samples: sorted.length,
  };
};
const samples = {
  baselineBranchHoverFullKerf: [],
  currentBranchHoverPreviewMiss: [],
  currentBranchHoverPreviewHit: [],
  currentBranchFirstContactMaterialize: [],
  currentBranchFirstBite: [],
  baselineTrunkFirstContactDoubleRemesh: [],
  currentTrunkFirstContactSingleRemesh: [],
  currentTrunkFirstCarve: [],
  currentTrunkPostCutBreakAndRemesh: [],
};
const elapsed = (fn) => {
  const start = performance.now();
  const result = fn();
  return { result, ms: performance.now() - start };
};
const branchMemory = (kerf) => ({
  profileTypedArrayBytes: kerf.radii.byteLength,
  damageMaskBytes: (kerf.wood?.byteLength ?? 0) + (kerf.cut?.byteLength ?? 0),
  slitGeometryBytes: Object.values(kerf.mark?.geometry.attributes ?? {})
    .reduce((sum, attribute) => sum + attribute.array.byteLength, 0)
    + (kerf.mark?.geometry.index?.array.byteLength ?? 0),
});

for (let run = 0; run < WARMUP + SAMPLES; run++) {
  const s = CUT_S + run * 1e-5;
  const baseline = elapsed(() => new oldModule.Kerf(axis, s));
  const preview = elapsed(() => Kerf.preview(axis, s));
  const cacheHit = elapsed(() => Kerf.preview(axis, s));
  assert.strictEqual(cacheHit.result, preview.result);
  const prepare = elapsed(() => preview.result.materialize());
  const bite = elapsed(() => preview.result.carve(profileBasis(preview.result), -0.02, 0.03, 0.08));
  assert.ok(bite.result > 0);

  const trunkFirstContact = (buildBeforeCut) => {
    const totalStart = performance.now();
    const trunk = new TrunkVoxels(maple.shape, mapleZone, []);
    trunk.standing = true;
    if (buildBeforeCut) trunk.remesh();
    const bite = elapsed(() => trunk.carve({
      origin: new THREE.Vector3(0, 0.705, 0),
      along: new THREE.Vector3(-1, 0, 0),
      side: new THREE.Vector3(0, 0, 1),
      normal: new THREE.Vector3(0, 1, 0),
    }, 0, 0.02, 0.7));
    const postCut = elapsed(() => {
      const pieces = trunk.breakLoose();
      trunk.remesh();
      return pieces;
    });
    assert.ok(bite.result > 0);
    return {
      trunk, volume: bite.result, biteMs: bite.ms, postCutMs: postCut.ms,
      totalMs: performance.now() - totalStart,
    };
  };
  const baselineTrunk = trunkFirstContact(true);
  const currentTrunk = trunkFirstContact(false);
  assert.equal(currentTrunk.volume, baselineTrunk.volume);
  assert.deepEqual(currentTrunk.trunk.data, baselineTrunk.trunk.data);

  if (run >= WARMUP) {
    samples.baselineBranchHoverFullKerf.push(baseline.ms);
    samples.currentBranchHoverPreviewMiss.push(preview.ms);
    samples.currentBranchHoverPreviewHit.push(cacheHit.ms);
    samples.currentBranchFirstContactMaterialize.push(prepare.ms);
    samples.currentBranchFirstBite.push(bite.ms);
    samples.baselineTrunkFirstContactDoubleRemesh.push(baselineTrunk.totalMs);
    samples.currentTrunkFirstContactSingleRemesh.push(currentTrunk.totalMs);
    samples.currentTrunkFirstCarve.push(currentTrunk.biteMs);
    samples.currentTrunkPostCutBreakAndRemesh.push(currentTrunk.postCutMs);
  }
  baseline.result.mark.geometry.dispose();
  preview.result.mark.geometry.dispose();
  baselineTrunk.trunk.group.traverse((object) => object.geometry?.dispose());
  currentTrunk.trunk.group.traverse((object) => object.geometry?.dispose());
}

const firstPreview = Kerf.preview(axis, CUT_S + 1);
const memory = {
  baselineBranchHover: branchMemory(new oldModule.Kerf(axis, CUT_S + 2)),
  currentBranchHover: branchMemory(firstPreview),
};
firstPreview.materialize();
memory.currentBranchAfterFirstContact = branchMemory(firstPreview);
memory.currentBranchFirstContactDelta = {
  damageMaskBytes: memory.currentBranchAfterFirstContact.damageMaskBytes - memory.currentBranchHover.damageMaskBytes,
  slitGeometryBytes: memory.currentBranchAfterFirstContact.slitGeometryBytes - memory.currentBranchHover.slitGeometryBytes,
};

const result = {
  baselineRevision: BASELINE_REVISION,
  testedRevision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  scenario: 'direct branch and trunk cut operations from the 12-1 maple fixture; no rendered browser or physical input',
  method: `Node.js ${process.version} wall time, ${WARMUP} warmups then ${SAMPLES} samples; interleaved old branch Kerf construction and current preview/contact operations; medians and p95`,
  metrics: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, summarize(values)])),
  branchTypedArrayAndGeometryStorage: memory,
  limits: [
    'These are direct CPU operation timings, not total game-frame, browser-event or GPU timings.',
    'JS heap size and GPU memory bytes are not measured; listed bytes are only typed arrays and rendered geometry buffers.',
    'The trunk data structure was unchanged; its first-touch timings are current-path reference measurements.',
  ],
};

console.log(JSON.stringify(result, null, 2));
