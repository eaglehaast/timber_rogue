import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };

const [{ decodeMaple, plantLimb }, { autoHarvestDiscardBudget, partitionAutoHarvestWithBudget, planAutoLogLengths },
  { classifyLimbBody }] = await Promise.all([
  import('./src/maple-library.js'), import('./src/auto-harvest.js'), import('./src/wood-handling.js'),
]);
const bytes = gunzipSync(await readFile('assets/maples/20-0-engineering.bin.gz'));
const multiBytes = gunzipSync(await readFile('assets/maples/20-2.bin.gz'));
const sample = JSON.parse(gunzipSync(await readFile('assets/crown-study/samples/20-0.json.gz')));
const placements = Map.groupBy(sample.placements, p => p.axis);

function makeLimbs(data = bytes, partial = false) {
  const tree = decodeMaple(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), false);
  return tree.stems.flatMap((stem, index) => {
    const crown = plantLimb(stem.crown, null, index, false);
    if (partial && index === 0) {
      const axis = crown.parts[0].axis;
      const part = crown.parts.find(piece => piece.axis !== axis && piece.to - piece.from > 1.5);
      assert.ok(part);
      crown.split(part.axis, part.from);
      crown.dress();
    }
    return [crown, ...stem.lows.filter(low => low.y >= 1.65)
      .map(low => plantLimb(low.limb, null, index, false))];
  });
}

function key(limb) {
  return JSON.stringify(limb.parts.map(part => [part.axis.id, part.from, part.to]));
}

function shoots(limb) {
  return limb.parts.reduce((sum, part) => sum + (placements.get(part.axis.id) ?? [])
    .filter(p => p.s > part.from && p.s <= part.to).length, 0);
}

function originalPartition(limb) {
  const axis = limb.parts[0].axis;
  const otherStem = limb.parts.find(part => part.axis !== axis && part.axis.stem !== undefined);
  if (otherStem) {
    const detached = limb.split(otherStem.axis, otherStem.from);
    const a = originalPartition(limb), b = originalPartition(detached);
    return { branches: [...a.branches, ...b.branches], logs: [...a.logs, ...b.logs] };
  }
  if (axis.stem === undefined) return { branches: [limb.dress()], logs: [] };
  const branches = [], logs = [];
  for (;;) {
    const part = limb.parts.find(part => part.axis !== axis);
    if (!part) break;
    branches.push(limb.split(part.axis, part.from).dress());
  }
  const part = limb.parts[0];
  for (const length of planAutoLogLengths(part.to - part.from).slice(0, -1)) {
    const next = limb.split(axis, limb.parts[0].from + length);
    logs.push(limb.dress());
    limb = next;
  }
  logs.push(limb.dress());
  return { branches, logs };
}

function run(discardEnabled, data = bytes, partial = false) {
  const limbs = makeLimbs(data, partial);
  const input = limbs.reduce((sum, limb) => sum + limb.weigh().mass, 0);
  const budget = discardEnabled ? autoHarvestDiscardBudget(input) : { mass: 0, limit: 0 };
  const branches = [], logs = [];
  for (const limb of limbs) {
    const pieces = discardEnabled ? partitionAutoHarvestWithBudget(limb, budget) : originalPartition(limb);
    branches.push(...pieces.branches);
    logs.push(...pieces.logs);
  }
  const fireLogs = logs.filter(limb => !classifyLimbBody({ limb }).wood.fitsPile);
  const output = [...branches, ...logs].reduce((sum, limb) => sum + limb.weight.mass, 0);
  assert.ok(Math.abs(input - output - budget.mass) < 1e-4);
  assert.ok(budget.mass <= input * 0.02);
  return { input, budget, branches, logs, fireLogs };
}

const before = run(false), after = run(true);
const pile = result => result.logs.filter(limb => classifyLimbBody({ limb }).wood.fitsPile);
assert.deepEqual(pile(after).map(key), pile(before).map(key), 'пригодные для поленницы части ствола не меняются');
assert.ok(after.fireLogs.length < before.fireLogs.length, 'соседние части ствола для костра остаются вместе');
assert.ok(Math.abs(after.fireLogs.reduce((sum, limb) => sum + limb.weight.mass, 0)
  - before.fireLogs.reduce((sum, limb) => sum + limb.weight.mass, 0)) < 1e-6);
const kept = new Map(after.branches.map(branch => [key(branch), branch]));
const removed = before.branches.filter(branch => !kept.has(key(branch)));
assert.ok(removed.length > 0, 'после подготовки падения имеются исключаемые обрубки');
for (const branch of before.branches) {
  const retained = kept.get(key(branch));
  if (retained) {
    assert.equal(shoots(retained), shoots(branch), 'листва и все ответвления остаются на той же ветви');
  } else {
    assert.equal(branch.parts.length, 1);
    assert.ok(branch.parts[0].axis.stem === undefined);
    assert.ok(branch.parts[0].to - branch.parts[0].from <= 0.3);
    assert.ok(branch.weight.mass <= 0.5);
  }
}
assert.ok(Math.abs(removed.reduce((sum, branch) => sum + branch.weight.mass, 0) - after.budget.mass) < 1e-6);
assert.ok(after.branches.some(branch => branch.parts.length > 1 && shoots(branch) > 0));

const cappedLimbs = makeLimbs();
const cappedBudget = autoHarvestDiscardBudget(0.01);
for (const limb of cappedLimbs) partitionAutoHarvestWithBudget(limb, cappedBudget);
assert.equal(cappedBudget.mass, 0, 'обрубок дороже оставшегося бюджета сохраняется');

for (const [data, partial] of [[multiBytes, false], [bytes, true]]) {
  const oldResult = run(false, data, partial), newResult = run(true, data, partial);
  assert.deepEqual(pile(newResult).map(key), pile(oldResult).map(key));
  assert.ok(Math.abs(newResult.fireLogs.reduce((sum, limb) => sum + limb.weight.mass, 0)
    - oldResult.fireLogs.reduce((sum, limb) => sum + limb.weight.mass, 0)) < 1e-6);
  assert.ok(newResult.branches.length <= oldResult.branches.length);
}

function summary(result) {
  const lengths = result.branches.map(branch => branch.parts[0].to - branch.parts[0].from);
  const bins = [0, 0.3, 1, 1.5, 2, 2.5, 3, 4, Infinity];
  return {
    branches: lengths.length, fireLogs: result.fireLogs.length,
    fireLogLengths: result.fireLogs.map(limb => limb.parts[0].to - limb.parts[0].from),
    min: Math.min(...lengths), max: Math.max(...lengths),
    lengths: bins.slice(1).map((end, i) => [bins[i], Number.isFinite(end) ? end : '∞',
      lengths.filter(length => length >= bins[i] && length < end).length]),
    branched: result.branches.filter(branch => branch.parts.length > 1).length,
    shoots: result.branches.reduce((sum, branch) => sum + shoots(branch), 0),
    discardedKg: result.budget.mass, inputKg: result.input,
  };
}
console.log(JSON.stringify({ case: 'инженерный клён 20-0 до падения и ручной разделки', before: summary(before), after: summary(after) }));
