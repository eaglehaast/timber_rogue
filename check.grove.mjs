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
console.log('Акварельные берёзы, три плана, привязка к земле и общий рисунок проверены для трёх дворов');
