import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const requested = [];
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({
  onLoad: null,
  addEventListener(type, callback) { if (type === 'load') this.onLoad = callback; },
  removeEventListener() {},
  set src(url) {
    requested.push(url);
    queueMicrotask(() => this.onLoad?.call(this));
  },
}) };
globalThis.fetch = async url => ({ json: async () => JSON.parse(await readFile(url, 'utf8')) });

const { planLand, buildLand } = await import('./src/land.js');
const { groundAt, groundGeometry, shapeGround } = await import('./src/terrain.js');
const { prepareBirches, FIRST_ROW, GROVE_DEPTH } = await import('./src/birch-tree-study.js');
const { YARD } = await import('./src/fence.js');
const portraits = [12, 347, 1089, 12, 542, 1186].map((left, i) => {
  const bottom = i < 3 ? 748 : 1516;
  return { left: left / 2048, bottom: 1 - bottom / 1536, broad: i === 1 || i === 4 };
});
const rowCenters = [FIRST_ROW, 35.8, FIRST_ROW + GROVE_DEPTH];

for (const seed of [1, 7, 42]) {
  const plan = planLand(seed, () => 21);
  shapeGround(seed, [], YARD.w, YARD.d, { dug: plan.dug });
  const ground = groundGeometry(280);
  const plant = await prepareBirches(seed);
  const land = buildLand(plan, plant());
  const belt = land.getObjectByName('birch-belt');
  assert.ok(belt?.isMesh && belt.children.length === 0, 'стоячие берёзы рисуются вместе');
  assert.ok(belt.material.map && belt.material.alphaTest > 0);
  const { position, uv, birchBend, birchPivot } = belt.geometry.attributes;
  const rowForms = [new Set(), new Set(), new Set()];
  for (let i = 0; i < position.count; i += 35) {
    const x = birchPivot.getX(i), z = birchPivot.getY(i);
    const row = rowCenters.findIndex(center => Math.abs(z - center) < 1.7001);
    assert.ok(row >= 0, 'стволы стоят на трёх планах перед канавой');
    const left = Math.min(uv.getX(i), uv.getX(i + 4));
    const form = portraits.find(form => form.left === left && Math.abs(form.bottom - uv.getY(i)) < 1e-6);
    assert.ok(form, 'каждая берёза использует один из шести рисунков');
    assert.ok(row > 0 || !form.broad, 'толстоствольные формы только в дальних рядах');
    rowForms[row].add(form);
    assert.ok(Math.abs(position.getY(i + 2) + 0.13 - groundAt(x, z)) < 1e-4);
    assert.equal(birchBend.getX(i + 2), 0, 'ветер не сдвигает основание ствола');
    assert.ok(birchBend.getY(i + 34) > 0, 'края кроны откликаются на ветер');
  }
  assert.deepEqual(rowForms.map(forms => forms.size), [4, 6, 6]);
  assert.equal(belt.geometry.index.count / 3, 48 * position.count / 35);
  ground.dispose();
  belt.geometry.dispose();
}
assert.equal(requested.filter(url => url.endsWith('/birch-portraits.webp')).length, 1, 'один лист рисунков на все дворы');
assert.ok(requested.every(url => !/birch-(belt|spray)/.test(url)), 'игра не загружает старые рисунки лесополосы и объёмные кроны');
const { GROVE_SETTINGS, planGrove } = await import('./src/birch-grove.js');
const { prepareGroveFloor } = await import('./src/birch-floor.js');
const THREE = await import('three');
assert.deepEqual(GROVE_SETTINGS, {
  treeDensity: 1.70, depth: 22, grassDensity: 1.35, grassHeight: 1.65, hills: 0.7, cuts: 1.2,
});
const selected = planGrove(1), original = planLand(1, () => 18);
for (const part of [...selected.fallen, ...selected.cut]) assert.ok(part.z < 52);
for (const x of [-30, 0, 30]) {
  assert.equal(selected.dug(x, 10), original.dug(x, 10), 'рельеф двора перед забором сохраняется');
}
const relief = [];
for (let x = -20; x <= 20; x++) {
  for (let z = 26; z <= 45; z++) relief.push(selected.dug(x, z));
}
assert.ok(Math.max(...relief) - Math.min(...relief) > 0.8, 'под рощей есть выраженные кочки и промоины');
shapeGround(1, [], YARD.w, YARD.d, { dug: selected.dug });
const selectedGround = new THREE.Mesh(groundGeometry(280), new THREE.MeshLambertMaterial());
const selectedBirches = (await prepareBirches(1))(GROVE_SETTINGS.depth, GROVE_SETTINGS.treeDensity);
assert.equal(selectedBirches.geometry.attributes.position.count / 35, 140, 'выбранная густота 170%');
const selectedFloor = prepareGroveFloor(1, selectedGround)(GROVE_SETTINGS);
assert.ok(selectedFloor.geometry.index.count > 30000, 'рисованные трава и ветки присутствуют');
assert.ok(selectedGround.material.vertexColors, 'земля окрашена под кронами');
assert.ok(Math.max(...selectedFloor.geometry.attributes.position.array.filter((_, index) => index % 3 === 2)) > 54, 'подстилка доходит до заднего ряда глубокой рощи');
assert.equal(selectedFloor.material.map.colorSpace, THREE.SRGBColorSpace);
console.log('Акварельные берёзы, три плана, привязка к земле и общий рисунок проверены для трёх дворов');
