import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '', maxTouchPoints: 0 }, configurable: true });
globalThis.document = {
  querySelector: () => ({ dataset: {}, textContent: '' }),
  createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }),
};
const requests = [];
globalThis.fetch = async file => {
  requests.push(String(file));
  return String(file).endsWith('maple-leaf.json')
  ? { ok: true, json: async () => JSON.parse(await readFile(file)) }
  : { ok: true, json: async () => [{
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], index: [0, 1, 2],
  }] };
};
THREE.TextureLoader.prototype.load = url => { requests.push(String(url)); return new THREE.Texture(); };
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
const { decodeMaple, loadMaple, plantLimb } = await import('./src/maple-library.js');
const { groupedTreeCrown } = await import('./src/crown-study.js');
const { makeFallLeaves } = await import('./src/fall-leaves.js');
const { loadLeafAtlas } = await import('./src/maple.js');
const oldTextures = () => requests.filter(url => /maple-leaf(?:-back)?\.(?:webp|json)/.test(url)).map(url => url.split('/').at(-1));
assert.deepEqual(oldTextures(), []);

async function resource(name, legacyLeaves) {
  const bytes = gunzipSync(await readFile('assets/maples/' + name + '.bin.gz'));
  return decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), legacyLeaves);
}
const [standard, artistic, light] = await Promise.all([
  resource('12-1'), resource('12-1', false), resource('12-0-engineering', false),
]);
assert.equal(standard.still.length, 2);
assert.equal(artistic.still.length, 1);
assert.ok(artistic.stems.every(stem => [stem.crown, ...stem.lows.map(low => low.limb)]
  .every(limb => limb.geometry.length === 1)));
const source = artistic.stems[0].crown;
const part = source.parts.find(({ axis, from, to }) => axis.level === 1 && to - from > 0.4);
assert.ok(part);
const makeArt = () => plantLimb(source, [], 0, false);
const branch = makeArt();
const lightBranch = plantLimb(light.stems[0].crown, [], 0, false);
assert.equal(branch.meshes.length, 1);
assert.equal(lightBranch.meshes.length, 1);
const crown = await groupedTreeCrown({ fragments: {}, placements: [{
  axis: part.axis.id, s: part.from + (part.to - part.from) * 0.75,
  model: 0, matrix: new THREE.Matrix4().toArray(),
}] });
makeFallLeaves(new THREE.Scene(), crown.fallLeavesTexture);
crown([branch], 0);
const firstPiece = branch.split(part.axis, part.from + (part.to - part.from) * 0.4).dress();
branch.dress();
const secondPiece = firstPiece.split(part.axis, part.from + (part.to - part.from) * 0.7).dress();
firstPiece.dress();
const pieces = [branch, firstPiece, secondPiece];
crown(pieces, 1);
assert.ok(pieces.every(limb => !limb.legacyLeaves && limb.meshes.length === 1));
assert.equal(pieces.reduce((sum, limb) => sum + limb.cards.length, 0), source.cards.length);
assert.ok(Math.abs(pieces.reduce((sum, limb) => sum + limb.weight.mass, 0) - source.weight.mass) < 1e-7);
assert.ok(pieces.some(limb => limb.group.children.some(child => child.isGroup)));
const regrown = makeArt();
crown([regrown], 2);
assert.equal(regrown.meshes.length, 1);
assert.ok(pieces.every(limb => !limb.group.children.some(child => child.isGroup)));
assert.deepEqual(oldTextures(), []);

const compressed = await readFile('assets/maples/12-1.bin.gz');
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => String(url).endsWith('.bin.gz') ? new Response(compressed) : originalFetch(url);
const artLoaded = await loadMaple(0.12, 1, true, false);
const oldLoaded = await loadMaple(0.12, 1, false, true);
assert.equal(artLoaded.stems[0].crown.geometry.length, 1);
assert.equal(oldLoaded.stems[0].crown.geometry.length, 2);
assert.equal(await loadMaple(0.12, 1, false, true), oldLoaded);
assert.deepEqual(oldTextures(), []);

await Promise.all([loadLeafAtlas(), loadLeafAtlas()]);
assert.deepEqual(oldTextures(), ['maple-leaf.json']);
makeFallLeaves(new THREE.Scene());
assert.deepEqual(oldTextures(), ['maple-leaf.json', 'maple-leaf.webp']);
const legacy = plantLimb(standard.stems[0].crown, [], 0);
const oldPart = legacy.parts.find(item => item.axis.id === part.axis.id);
const oldPiece = legacy.split(oldPart.axis, oldPart.from + (oldPart.to - oldPart.from) * 0.5).dress();
legacy.dress();
assert.ok([legacy, oldPiece].every(limb => limb.legacyLeaves && limb.meshes.length === 2));
assert.deepEqual(oldTextures(), ['maple-leaf.json', 'maple-leaf.webp', 'maple-leaf-back.webp']);
assert.throws(() => plantLimb(light.stems[0].crown, [], 0, true), /отсутствует сетка старой листвы/);
const { loadLeafAtlas: loadMissingAtlas } = await import('./src/maple.js?missing-atlas');
globalThis.fetch = async () => ({ ok: false, status: 404 });
await assert.rejects(loadMissingAtlas(), /атласа листвы \(404\)/);
console.log('Режим листвы сохраняется при разделении и восстановлении; текстуры загружаются только по потребности.');
