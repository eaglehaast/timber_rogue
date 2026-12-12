import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone, plantLimb } = await import('./src/maple-library.js');
const { TrunkVoxels, VOXEL } = await import('./src/trunk.js');
const { DENSITY } = await import('./src/maple.js');
const { classifyLimbBody } = await import('./src/wood-handling.js');
const { occupiedAutoLogLayerRanges, partitionAutoHarvestLimb, planAutoLogLayerRanges, planAutoLogLengths } =
  await import('./src/auto-harvest.js');
const { harvestFallenTreeBodies } = await import('./src/fallen-wood-cleanup.js');

async function loadMaple(sample) {
  const bytes = gunzipSync(await readFile(`assets/maples/${sample}.bin.gz`));
  return decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

function sourceLimbs(maple) {
  return maple.stems.flatMap((stem, index) =>
    [stem.crown, ...stem.lows.map(low => low.limb)].map(source => plantLimb(source, null, index, false)));
}

function stats(inputMass) {
  return {
    inputMass,
    discardedMass: 0,
    raw: { pile: 0, fire: 0 },
    classified: { pile: 0, fire: 0 },
    pileLengths: [],
    pileCount: 0,
    mainAxisFire: [],
  };
}

function route(limb, result, mainAxis = false, forceFire = false) {
  const body = { limb };
  classifyLimbBody(body);
  const destination = forceFire || !body.wood.fitsPile ? 'fire' : 'pile';
  result.raw[destination] += limb.weight.mass;
  result.classified[destination] += body.wood.mass;
  if (destination === 'pile') {
    result.pileCount++;
    result.pileLengths.push(body.wood.length);
  }
  if (mainAxis && destination === 'fire') result.mainAxisFire.push({
    length: body.wood.length,
    radius: body.wood.radius,
    rawMass: limb.weight.mass,
    classifiedMass: body.wood.mass,
    reason: body.wood.verdict,
  });
}

function oldHarvest(limb, result) {
  const mainPart = limb.parts[0];
  if (!mainPart) throw new Error('test oldHarvest: empty limb');
  const axis = mainPart.axis;
  let current = limb;
  if (axis.stem !== undefined) for (;;) {
    const part = current.parts.find(piece => piece.axis === axis);
    if (!part) throw new Error('test oldHarvest: lost main axis');
    if (part.to - part.from <= 0.8) break;
    const next = current.split(axis, part.from + 0.8).dress();
    current.dress();
    route(current, result, true);
    current = next;
  }
  route(current, result, axis.stem !== undefined);
}

function newHarvest(limb, result) {
  const { logs, branches, discardedMass } = partitionAutoHarvestLimb(limb);
  result.discardedMass += discardedMass;
  assert.ok(logs.every(log => log.parts.every(part => part.axis === log.parts[0].axis)),
    'полено основной оси не должно сохранять боковые оси');
  assert.ok(logs.every(log => classifyLimbBody({ limb: log }).wood.fitsPile),
    'в поленницу должны попадать только пригодные очищенные участки ствола');
  assert.ok(branches.every(branch => branch.parts[0].axis.stem === undefined
    ? branch.parts.every(part => part.axis.stem === undefined)
    : !classifyLimbBody({ limb: branch }).wood.fitsPile),
    'стволовые части с ответвлениями допустимы только для костра');
  branches.forEach(branch => route(branch, result, false, true));
  logs.forEach(log => route(log, result, true));
}

function assertMassBalance(result) {
  const output = result.raw.pile + result.raw.fire + result.discardedMass;
  assert.ok(Math.abs(output - result.inputMass) < Math.max(0.01, result.inputMass * 1e-6),
    `mass balance: input ${result.inputMass}, output ${output}`);
}

function report(name, result) {
  const mainLarge = result.mainAxisFire.filter(piece => piece.radius >= 0.055 && piece.length >= 0.5);
  console.log(JSON.stringify({
    case: name,
    inputKg: +result.inputMass.toFixed(2),
    pileRawKg: +result.raw.pile.toFixed(2),
    fireRawKg: +result.raw.fire.toFixed(2),
    discardedKg: +result.discardedMass.toFixed(2),
    pileClassifiedKg: +result.classified.pile.toFixed(1),
    fireClassifiedKg: +result.classified.fire.toFixed(1),
    pileLogs: result.pileCount,
    pileLengthMinM: result.pileLengths.length ? +Math.min(...result.pileLengths).toFixed(2) : null,
    pileLengthMaxM: result.pileLengths.length ? +Math.max(...result.pileLengths).toFixed(2) : null,
    mainAxisFireKg: +result.mainAxisFire.reduce((sum, piece) => sum + piece.rawMass, 0).toFixed(2),
    mainLargeSectionsInFire: mainLarge.length,
    mainAxisFireReasons: [...new Set(result.mainAxisFire.map(piece => piece.reason))],
  }));
}

const beforeMaple = await loadMaple('20-0');
const beforeLimbs = sourceLimbs(beforeMaple);
const before = stats(beforeLimbs.reduce((sum, limb) => sum + limb.weight.mass, 0));
beforeLimbs.forEach(limb => oldHarvest(limb, before));
assertMassBalance(before);

const afterMaple = await loadMaple('20-0');
const afterLimbs = sourceLimbs(afterMaple);
const after = stats(afterLimbs.reduce((sum, limb) => sum + limb.weight.mass, 0));
afterLimbs.forEach(limb => newHarvest(limb, after));
assertMassBalance(after);
assert.ok(after.raw.pile > before.raw.pile, 'очищенная основная ось должна пополнить поленницу');
assert.ok(after.pileCount > before.pileCount);
assert.ok(after.mainAxisFire.filter(piece => piece.radius >= 0.055 && piece.length >= 0.5).length <
  before.mainAxisFire.filter(piece => piece.radius >= 0.055 && piece.length >= 0.5).length);
assert.ok(after.pileLengths.every(length => length >= 0.5 && length <= 1));
report('20-0 / текущая разделка', before);
report('20-0 / новая разделка', after);

const multi = await loadMaple('20-2');
assert.ok(multi.stems.length > 1, 'контроль 20-2 должен содержать несколько стволов');
let multiInput = 0, multiOutput = 0, multiLogs = 0, multiPileMass = 0, multiFireMass = 0, multiDiscarded = 0;
for (const [index, stem] of multi.stems.entries()) {
  const limb = plantLimb(stem.crown, null, index, false);
  const input = limb.weight.mass;
  const { logs, branches, discardedMass } = partitionAutoHarvestLimb(limb);
  const output = [...logs, ...branches].reduce((sum, piece) => sum + piece.weight.mass, discardedMass);
  assert.ok(logs.length > 0, `ствол ${index} должен дать части основной оси`);
  assert.ok(Math.abs(output - input) < Math.max(0.01, input * 1e-6));
  for (const log of logs) {
    const body = { limb: log };
    classifyLimbBody(body);
    if (body.wood.fitsPile) {
      multiPileMass += log.weight.mass;
      multiLogs++;
    } else multiFireMass += log.weight.mass;
  }
  multiFireMass += branches.reduce((sum, branch) => sum + branch.weight.mass, 0);
  multiInput += input;
  multiOutput += output;
  multiDiscarded += discardedMass;
}
assert.ok(Math.abs(multiInput - multiOutput) < Math.max(0.01, multiInput * 1e-6));
assert.ok(Math.abs(multiPileMass + multiFireMass + multiDiscarded - multiInput) < Math.max(0.01, multiInput * 1e-6));
console.log(JSON.stringify({ case: '20-2 / многоствольность', stems: multi.stems.length, inputKg: +multiInput.toFixed(2), outputKg: +multiOutput.toFixed(2), pileKg: +multiPileMass.toFixed(2), fireKg: +multiFireMass.toFixed(2), pileLogs: multiLogs }));

const partialMaple = await loadMaple('20-0');
const partial = plantLimb(partialMaple.stems[0].crown, null, 0, false);
const originalMass = partial.weigh().mass, mainAxis = partial.parts[0].axis;
const manuallyRemovedPart = partial.parts.find(part => part.axis !== mainAxis);
assert.ok(manuallyRemovedPart);
const manualPiece = partial.split(manuallyRemovedPart.axis, manuallyRemovedPart.from).dress();
partial.dress();
const remainingMass = partial.weight.mass;
const remaining = partitionAutoHarvestLimb(partial);
const automaticMass = [...remaining.logs, ...remaining.branches].reduce((sum, piece) => sum + piece.weight.mass, remaining.discardedMass);
assert.ok(Math.abs(originalMass - manualPiece.weight.mass - remainingMass) < Math.max(0.01, originalMass * 1e-6));
assert.ok(Math.abs(remainingMass - automaticMass) < Math.max(0.01, remainingMass * 1e-6));
console.log(JSON.stringify({ case: 'частично разделано вручную', inputKg: +originalMass.toFixed(2), manualKg: +manualPiece.weight.mass.toFixed(2), automaticRemainingKg: +automaticMass.toFixed(2) }));

const voxels = new TrunkVoxels(afterMaple.shape, mapleZone, null);
const voxelInputMass = voxels.measure().volume * DENSITY;
const layer = voxels.n * voxels.m;
const runs = occupiedAutoLogLayerRanges(voxels.data, layer);
let voxelOutputMass = 0;
const voxelLengths = [];
for (const [first, end] of runs) for (const [start, stop] of planAutoLogLayerRanges(first, end, VOXEL)) {
  const ids = [];
  for (let id = start * layer; id < stop * layer; id++) if (voxels.data[id]) ids.push(id);
  assert.ok(ids.length > 0);
  const piece = voxels.detach(ids);
  voxelOutputMass += piece.measure().volume * DENSITY;
  voxelLengths.push((stop - start) * VOXEL);
}
assert.equal(voxels.data.some(Boolean), false);
assert.ok(Math.abs(voxelInputMass - voxelOutputMass) < 1e-6);
assert.ok(voxelLengths.every(length => length >= 0.5 && length <= 1));
console.log(JSON.stringify({ case: 'сетка цельного основания 20-0 (не состояние после падения)', inputKg: +voxelInputMass.toFixed(2), outputKg: +voxelOutputMass.toFixed(2), sections: voxelLengths.length, minM: Math.min(...voxelLengths), maxM: Math.max(...voxelLengths) }));

const grid = new Uint8Array(120);
grid.fill(1, 0, 60);
grid.fill(1, 80, 120);
const gapRanges = occupiedAutoLogLayerRanges(grid, 1);
assert.deepEqual(gapRanges, [[0, 60], [80, 120]], 'пустой пропил не должен объединяться с древесиной');
assert.deepEqual(planAutoLogLayerRanges(0, 60, 0.02), [[0, 30], [30, 60]]);
assert.deepEqual(planAutoLogLayerRanges(0, 125, 0.02), [[0, 42], [42, 84], [84, 125]]);
const lengths = planAutoLogLengths(2.2);
assert.ok(lengths.every(length => length >= 0.5 && length <= 1));
assert.ok(Math.abs(lengths.reduce((sum, length) => sum + length, 0) - 2.2) < 1e-12);

const bodyObject = new THREE.Group();
const body = { object: bodyObject, limb: {} };
const tree = {
  done: true, fall: { motion: {} }, standing: 0, body: 0,
  world: {
    bodies: [body],
    remove(item) { this.bodies.splice(this.bodies.indexOf(item), 1); },
  },
};
let harvested = 0;
assert.equal(harvestFallenTreeBodies(tree, () => harvested++, () => {}), 1);
assert.equal(harvestFallenTreeBodies(tree, () => harvested++, () => {}), 0);
assert.equal(harvested, 1, 'повторная уборка не должна создавать новые дрова');
console.log('Частичный остаток и повторный запуск: уже отделённое исключено, пустой источник даёт 0 новых дров.');
