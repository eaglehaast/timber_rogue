import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';

globalThis.location = { search: '?stand=engineering&ui=mobile' };
globalThis.matchMedia = () => ({ matches: true });
const requests = [];
globalThis.fetch = async path => {
  requests.push(path);
  return { json: async () => JSON.parse(readFileSync(path, 'utf8')) };
};

// Сохраняем пропорции настоящих рисунков, не требуя декодера изображений в Node.
THREE.TextureLoader.prototype.load = (path, done) => {
  requests.push(path);
  const bytes = readFileSync(path);
  const image = { complete: true, src: path };
  if (path.startsWith('assets/village/') && path.endsWith('.webp')) {
    assert.equal(bytes.toString('ascii', 12, 16), 'VP8X');
    assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
    image.width = bytes.readUIntLE(24, 3) + 1;
    image.height = bytes.readUIntLE(27, 3) + 1;
  }
  const texture = new THREE.Texture(image);
  queueMicrotask(() => done?.(texture));
  return texture;
};

const { buildVillage, planVillage } = await import('./src/village.js');
const { YARD } = await import('./src/fence.js');
const { villageHeight } = await import('./src/village-ground.js');
const layouts = new Set(), used = new Set(['tufts.webp']);
for (const seed of [...Array(12).keys(), 27, 0xffffffff]) {
  const plan = planVillage(seed);
  assert.deepEqual(planVillage(seed), plan);
  const names = plan.plots.map(p => p.name);
  assert.equal(new Set(names).size, names.length);
  layouts.add(names.slice(0, 4).join('/'));
  names.push(plan.vehicle.name);
  names.forEach(name => used.add(name + '.webp'));

  requests.length = 0;
  const village = await buildVillage(seed);
  const images = requests.filter(file => file.startsWith('assets/village/'));
  assert.deepEqual(images.sort(), [...names.map(n => n + '.webp'), 'street.png', 'tufts.webp']
    .map(n => 'assets/village/' + n).sort());
  assert.ok(!requests.some(file => file.endsWith('/grass-tufts.webp')));
  const grass = village.children.filter(obj => obj.material?.map?.image.src === 'assets/village/tufts.webp');
  assert.equal(grass.length, 1);
  const blades = grass[0].geometry.attributes.position;
  assert.ok(blades.count > 0);
  for (let i = 0; i < blades.count; i++) {
    assert.ok(Math.abs(blades.getX(i)) > YARD.w / 2 || Math.abs(blades.getZ(i)) > YARD.d / 2);
  }
  assert.equal(requests.filter(file => /tushna-\d+\.webp$/.test(file)).length, 2);
  assert.ok(!requests.some(file => /cloud|sun\.|moon\.|tushna-mid/.test(file)));
  assert.ok(village.getObjectByName(plan.vehicle.name).position.z > YARD.d / 2);
  village.traverse(object => {
    if (!object.isMesh) return;
    assert.ok(object.geometry.attributes.position.array.every(Number.isFinite), object.name);
  });
}
assert.equal(layouts.size, 12);
assert.deepEqual([...used].sort(), readdirSync('assets/village').filter(n => n.endsWith('.webp')).sort());
assert.equal(planVillage(27).vehicle.name, 'truck');
assert.equal(planVillage(27).plots[2].name, 'brick');
assert.equal(planVillage(2).vehicle.name, 'tractor');
for (let x = -YARD.w / 2; x <= YARD.w / 2; x += .5) {
  for (let z = -YARD.d / 2; z <= YARD.d / 2; z += .5) assert.equal(villageHeight(x, z), 0);
}
console.log('Проверены 12 расстановок, обе машины, загрузка рисунков и ровная земля внутри двора.');
