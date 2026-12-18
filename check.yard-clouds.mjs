import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

globalThis.location = { search: '?stand=engineering&ui=mobile' };
globalThis.matchMedia = () => ({ matches: true });
const { yardClouds } = await import('./src/yard-clouds.js');
const { blow, stepWind, windUniforms } = await import('./src/wind.js');

// Берём размеры из заголовков настоящих файлов WebP без декодирования в Node.
const files = [], cells = [];
let bytes = 0;
THREE.ImageLoader.prototype.loadAsync = async path => {
  const data = readFileSync(path);
  assert.equal(data.toString('ascii', 12, 16), 'VP8L');
  const size = data.readUInt32LE(21);
  bytes += data.length;
  files.push(path);
  return { width: (size & 16383) + 1, height: ((size >> 14) & 16383) + 1 };
};
globalThis.document = {
  createElement: () => ({ getContext: () => ({ drawImage: (...args) => cells.push(args) }) }),
};

const layer = await yardClouds();
assert.equal(files.filter(path => /\/half\/cloud-\d+\.webp$/.test(path)).length, 8);
assert.equal(files.filter(path => /\/half\/cloud-below-\d+\.webp$/.test(path)).length, 4);
assert.equal(new Set(files).size, files.length);
assert.ok(bytes < 1_000_000);
assert.ok(layer.isMesh && layer.geometry.isInstancedBufferGeometry);
assert.equal(layer.castShadow, false);
assert.equal(layer.receiveShadow, false);
assert.equal(layer.material.depthWrite, false);
const { atlas, windTime, windDir } = layer.material.uniforms;
assert.equal(windTime, windUniforms.windTime);
assert.equal(windDir, windUniforms.windDir);
blow(.3, 0, .8);
stepWind(1);
assert.equal(windTime.value, 1);
assert.ok(Math.abs(windDir.value.length() - 1) < 1e-6);

const { origin, picture } = layer.geometry.attributes;
assert.equal(origin.count, layer.geometry.instanceCount);
assert.equal(picture.count, origin.count);
const used = new Set();
for (let i = 0; i < origin.count; i++) {
  const column = picture.getX(i), row = picture.getY(i);
  assert.ok(column >= 0 && column < 4 && (row === 0 || row === 1));
  for (const [y, ratio] of [[row, picture.getZ(i)], [2, picture.getW(i)]]) {
    const cell = y * 4 + column;
    const [image] = cells[cell];
    assert.ok(Math.abs(image.height / image.width - ratio) < 1e-6);
    used.add(cell);
  }
}
assert.equal(used.size, files.length);
assert.ok(atlas.value.image.width * atlas.value.image.height <= 2048 * 768);
console.log(`Облака двора — ${origin.count} шт., ${files.length} рисунков, ${bytes} байт, один общий материал.`);
