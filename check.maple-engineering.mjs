import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, loadMaple, plantLimb } = await import('./src/maple-library.js');
const { groupedTreeCrown } = await import('./src/crown-study.js');
const types = { Float32Array, Float64Array, Uint16Array, Uint32Array };
const files = await Promise.all(['12-0.bin.gz', '12-0-engineering.bin.gz'].map(name => readFile('assets/maples/' + name)));
const unpack = bytes => {
  const raw = gunzipSync(bytes);
  const size = raw.readUInt32LE(0), start = Math.ceil((4 + size) / 8) * 8;
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const ranges = [];
  const data = JSON.parse(raw.subarray(4, 4 + size), (_, value) => {
    if (!value?.arrayType) return value;
    const type = types[value.arrayType];
    ranges.push([value.offset, value.offset + value.count * type.BYTES_PER_ELEMENT]);
    return new type(buffer, start + value.offset, value.count);
  });
  ranges.sort((a, b) => a[0] - b[0]);
  let end = 0;
  for (const [from, to] of ranges) {
    assert.ok(from - end <= 7, 'В данных обнаружена непривязанная область');
    end = Math.max(end, to);
  }
  assert.equal(end, raw.length - start);
  return { buffer, data };
};
const [old, light] = files.map(unpack);
assert.equal(old.data.version, 1);
assert.equal(light.data.version, 2);
for (const stem of old.data.stems) {
  for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)]) {
    assert.equal(limb.geometry.length, 2);
    limb.geometry.pop();
  }
}
assert.equal(old.data.still.length, 2);
old.data.still.pop();
old.data.version = 2;
assert.deepEqual(light.data, old.data);

const resource = decodeMaple(light.buffer);
assert.equal(resource.still.length, 1);
for (const stem of resource.stems) {
  for (const source of [stem.crown, ...stem.lows.map(low => low.limb)]) {
    assert.equal(source.geometry.length, 1);
    const limb = plantLimb(source, [], 0);
    assert.equal(limb.meshes.length, 1);
    assert.equal(limb.cards.length, source.cards.length);
  }
}
const original = decodeMaple(old.buffer);
assert.equal(plantLimb(original.stems[0].crown, [], 0).meshes.length, 2);

const requested = [];
globalThis.fetch = async url => {
  requested.push(new URL(url).pathname.split('/').at(-1));
  return new Response(null, { status: 404 });
};
await assert.rejects(loadMaple(0.12, 27, true), /12-0-engineering/);
assert.deepEqual(requested, ['12-0-engineering.bin.gz']);
requested.length = 0;
globalThis.fetch = async url => {
  const name = new URL(url).pathname.split('/').at(-1);
  requested.push(name);
  const bytes = files[name === '12-0-engineering.bin.gz' ? 1 : 0];
  return new Response(bytes);
};
const loaded = await loadMaple(0.12, 27, true);
assert.equal(loaded.stems[0].crown.geometry.length, 1);
assert.deepEqual(requested, ['12-0-engineering.bin.gz']);
await loadMaple(0.12, 27);
assert.deepEqual(requested, ['12-0-engineering.bin.gz', '12-0.bin.gz']);

const loadAsync = THREE.TextureLoader.prototype.loadAsync;
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
globalThis.fetch = async () => ({ ok: true, json: async () => [{
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1],
  normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], index: [0, 1, 2],
}] });
globalThis.document = { querySelector: () => ({ dataset: {}, textContent: '' }) };
try {
  const source = resource.stems[0].crown;
  const limb = plantLimb(source, [], 0);
  const part = limb.parts.find(item => item.axis.level === 1);
  const update = await groupedTreeCrown({ fragments: {}, placements: [{
    axis: part.axis.id, s: (part.from + part.to) / 2, model: 0, matrix: new THREE.Matrix4().toArray(),
  }] });
  update([limb], 0);
  assert.equal(limb.meshes[0].visible, true);
  assert.ok(limb.group.children.some(child => child.isGroup));
  const far = limb.split(part.axis, (part.from + part.to) / 2).dress();
  limb.dress();
  update([limb, far], 1);
  assert.equal(limb.cards.length + far.cards.length, source.cards.length);
  assert.ok(Math.abs(limb.weight.mass + far.weight.mass - source.weight.mass) < 1e-7);
  update([], 2);
} finally {
  THREE.TextureLoader.prototype.loadAsync = loadAsync;
}
console.log('Облегчённый клён: данные, выбор файла, посадка, художественная крона и разделение ветви проверены.');
