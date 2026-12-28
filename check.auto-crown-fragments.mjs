import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

class ImageMock {
  addEventListener(name, fn) { this[`on${name}`] = fn; }
  removeEventListener() {}
  set src(value) { this._src = value; queueMicrotask(() => this.onload?.()); }
  get src() { return this._src; }
}
globalThis.window = globalThis;
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  querySelector: () => ({ dataset: {}, textContent: '' }),
  createElementNS: () => new ImageMock(),
  createElement: name => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();

const [{ decodeMaple, plantLimb }, { canStock, autoHarvestDiscardBudget, partitionAutoHarvestWithBudget, planAutoLogLengths },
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
  const fire = [...branches, ...fireLogs];
  const output = [...branches, ...logs].reduce((sum, limb) => sum + limb.weight.mass, 0);
  assert.ok(Math.abs(input - output - budget.mass) < 1e-4);
  assert.ok(budget.mass <= input * 0.02);
  return { input, budget, branches, logs, fire };
}

const before = run(false), after = run(true);
const pile = result => result.logs.filter(limb => classifyLimbBody({ limb }).wood.fitsPile);
const stems = result => pile(result).filter(l => l.parts[0].axis.stem !== undefined);
const branchLogs = result => pile(result).filter(l => l.parts[0].axis.stem === undefined);
const mass = pieces => pieces.reduce((sum, l) => sum + l.weight.mass, 0);
function checkDistribution(a,b) {
  assert.deepEqual(stems(b).map(key), stems(a).map(key), 'поленья из ствола сохранены');
  assert.ok(Math.abs(mass(b.fire) + mass(branchLogs(b)) + b.budget.mass - mass(a.fire)) < 1e-6);
}
checkDistribution(before,after);
assert.ok(branchLogs(after).length > 0 && mass(after.fire) < mass(before.fire));
const parts = [...after.fire,...branchLogs(after)].flatMap(branch => branch.parts);
const retained = part => Math.abs(parts.filter(p => p.axis.id === part.axis.id)
  .reduce((sum,p) => sum + Math.max(0, Math.min(p.to,part.to)-Math.max(p.from,part.from)),0)
  - (part.to-part.from)) < 1e-8;
const removed = before.branches.filter(branch => branch.parts.every(part => !retained(part)));
assert.ok(removed.length > 0, 'имеются исключаемые обрубки');
for (const branch of before.branches) {
  if (branch.parts.some(retained)) {
    assert.ok(branch.parts.every(retained), 'сохранённая ветвь не теряет ответвления');
  } else {
    assert.equal(branch.parts.length, 1);
    assert.ok(branch.parts[0].axis.stem === undefined);
    assert.ok(branch.parts[0].to - branch.parts[0].from <= 0.3);
    assert.ok(branch.weight.mass <= 0.5);
  }
}
assert.ok(Math.abs(removed.reduce((sum, branch) => sum + branch.weight.mass, 0) - after.budget.mass) < 1e-6);
assert.equal([...after.fire,...branchLogs(after)].reduce((sum, branch) => sum + shoots(branch), 0),
  before.fire.reduce((sum, branch) => sum + shoots(branch), 0), 'художественная листва сохранена');
const groups = after.fire.filter(branch => branch.parts[0].axis.stem !== undefined && branch.parts.length > 1);
assert.ok(groups.length > 0, 'сохранены группы ветвей на тонкой оси');
for (const group of groups) {
  const parents = new Map(group.parts.map(part => [part.axis, part]));
  for (const part of group.parts.slice(1)) {
    const parent = parents.get(part.axis.parent);
    assert.ok(parent && part.axis.attach >= parent.from && part.axis.attach <= parent.to,
      'каждая ветвь группы связана с родительской осью');
  }
  assert.ok(!classifyLimbBody({ limb: group }).wood.fitsPile);
}

const cappedLimbs = makeLimbs();
const cappedBudget = autoHarvestDiscardBudget(0.01);
for (const limb of cappedLimbs) partitionAutoHarvestWithBudget(limb, cappedBudget);
assert.equal(cappedBudget.mass, 0, 'обрубок дороже оставшегося бюджета сохраняется');

for (const [data, partial] of [[multiBytes, false], [bytes, true]]) {
  const oldResult = run(false, data, partial), newResult = run(true, data, partial);
  checkDistribution(oldResult,newResult);
  if (partial) {
    assert.ok(newResult.fire.some(branch => branch.parts[0].axis.stem !== undefined && branch.parts.length > 1),
      'после ручной разделки сохраняется связная группа на тонкой оси');
    assert.equal([...newResult.fire,...branchLogs(newResult)].reduce((sum, branch) => sum + shoots(branch), 0),
      oldResult.fire.reduce((sum, branch) => sum + shoots(branch), 0));
    console.log(JSON.stringify({ case: '20-0 после ручного отделения крупной ветви', before: summary(oldResult), after: summary(newResult) }));
  }
}

const [{ groupedTreeCrown }, { createWoodyard }] = await Promise.all([
  import('./src/crown-study.js'), import('./src/campfire.js'),
]);
const crown = await groupedTreeCrown(sample), selected = groups[0];
selected.meshes[0].material = [new THREE.MeshLambertMaterial(), new THREE.MeshLambertMaterial(), new THREE.MeshLambertMaterial()];
selected.harvestFoliage = crown.capture(selected);
const art = selected.harvestFoliage.children[0];
assert.equal(art.count, shoots(selected), 'художественная листва захвачена для связной группы');
const scene = new THREE.Scene(), object = new THREE.Group().add(selected.group);
selected.group.position.copy(selected.weight.com).negate();
scene.add(object);
const body = classifyLimbBody({ object, limb: selected, harvestMass: selected.weight.mass });
body.wood.mass = body.harvestMass;
const yard = createWoodyard({ scene, withFence: false });
yard.sendToCampfire(body);
yard.tick(0.48);
yard.tick(0.01);
assert.equal(selected.harvestFoliage.parent, selected.group);
assert.equal(art.count, shoots(selected), 'листва связной группы сохранена при поступлении в костёр');
yard.reset();

const source = makeLimbs().find(l => l.parts.some(p => p.axis.id === branchLogs(after)[0].parts[0].axis.id));
const part = source.parts.find(p => p.axis.id === branchLogs(after)[0].parts[0].axis.id);
const carried = source.parts[0] === part ? source : source.split(part.axis,part.from).dress();
assert.ok(canStock(classifyLimbBody({limb:carried})));
assert.ok(partitionAutoHarvestWithBudget(carried,autoHarvestDiscardBudget(carried.weight.mass)).logs.length);

// Девять мелких обрезков дают две охапки, крупный горит отдельно.
const items = Array.from({length:10}, (_,i) => ({
  object:new THREE.Group(), wood:{kind:'chunk',mass:i ? .3 : 4,length:.3,radius:.03,cutDir:new THREE.Vector3(0,1,0)}
}));
yard.sendToCampfire({object:new THREE.Group(),items});
const visible = () => items.filter(b => b.object.parent === yard.root).length;
const counts = [];
for(let i=0;i<600;i++){
  yard.tick(.05);
  if(counts.at(-1)!==visible()) counts.push(visible());
}
assert.deepEqual(counts.filter(Boolean),[1,5,4]);
assert.ok(items.every(b => !b.object.parent));
yard.reset();

function summary(result) {
  const lengths = result.fire.map(branch => branch.parts[0].to - branch.parts[0].from);
  const bins = [0, 0.3, 1, 1.5, 2, 2.5, 3, 4, Infinity];
  return {
    fragments: lengths.length,
    min: Math.min(...lengths), max: Math.max(...lengths),
    lengths: bins.slice(1).map((end, i) => [bins[i], Number.isFinite(end) ? end : '∞',
      lengths.filter(length => length >= bins[i] && length < end).length]),
    branched: result.fire.filter(branch => branch.parts.length > 1).length,
    shoots: result.fire.reduce((sum, branch) => sum + shoots(branch), 0),
    discardedKg: result.budget.mass, inputKg: result.input,
  };
}
console.log(JSON.stringify({ case: 'инженерный клён 20-0 до падения и ручной разделки', before: summary(before), after: summary(after) }));
