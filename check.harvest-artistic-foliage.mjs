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
globalThis.document = {
  querySelector: () => ({ dataset: {}, textContent: '' }),
  createElementNS: () => new ImageMock(),
  createElement: name => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();

const [{ decodeMaple, plantLimb }, { groupedTreeCrown }, { partitionAutoHarvestLimb },
  { harvestFallenTreeBodies }, { disposeOwnedGeometry }, { classifyLimbBody },
  { dressBark, dressLimbs }, { createWoodyard }] = await Promise.all([
  import('./src/maple-library.js'),
  import('./src/crown-study.js'),
  import('./src/auto-harvest.js'),
  import('./src/fallen-wood-cleanup.js'),
  import('./src/shared-geometry.js'),
  import('./src/wood-handling.js'),
  import('./src/bark.js'),
  import('./src/campfire.js'),
]);

const bytes = gunzipSync(await readFile('assets/maples/20-0-engineering.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), false);
const sample = JSON.parse(gunzipSync(await readFile('assets/crown-study/samples/20-0.json.gz')));
const crown = await groupedTreeCrown(sample);
const skin = [dressLimbs(dressBark()), new THREE.MeshLambertMaterial(), new THREE.MeshLambertMaterial()];
const limb = plantLimb(maple.stems[0].crown, skin, 0, false);
const scene = new THREE.Scene(), sourceObject = new THREE.Group().add(limb.group);
scene.add(sourceObject);
crown([limb], 0);
const originalArt = limb.group.children.find(child => child.isGroup);
assert.ok(originalArt?.children[0]?.count > 0, 'исходная крона содержит художественные побеги');
const originalMap = originalArt.children[0].material.map;
assert.equal(originalMap, crown.fallLeavesTexture);

const tree = { world: {
  bodies: [{ object: sourceObject, limb }],
  remove(body) { this.bodies.splice(this.bodies.indexOf(body), 1); },
} };
const branches = [];
harvestFallenTreeBodies(tree, (_, body) => {
  const partition = partitionAutoHarvestLimb(body.limb);
  for (const piece of [...partition.branches, ...partition.logs]) {
    piece.harvestFoliage = crown.capture(piece);
    piece.harvested = true;
    const object = new THREE.Group();
    piece.group.position.copy(piece.weight.com).negate();
    object.add(piece.group);
    scene.add(object);
    const item = { object, limb: piece, harvestMass: piece.weight.mass };
    classifyLimbBody(item);
    item.wood.mass = item.harvestMass;
    branches.push(item);
  }
}, disposeOwnedGeometry);
assert.equal(tree.world.bodies.length, 0);
assert.equal(sourceObject.parent, null, 'источник удалён после передачи древесины');
crown([], 1);

const selected = branches.find(item => item.limb.harvestFoliage?.children[0]?.count > 2
  && item.limb.parts.length > 1);
assert.ok(selected, 'образец должен содержать разветвлённую ветвь с художественной листвой');
const art = selected.limb.harvestFoliage, shoot = art.children[0];
const placementsByAxis = Map.groupBy(sample.placements, p => p.axis);
const expected = selected.limb.parts.flatMap(part => (placementsByAxis.get(part.axis.id) ?? [])
  .filter(p => p.s > part.from && p.s <= part.to));
assert.equal(shoot.count, expected.length, 'взяты только побеги осей отделённой ветви');
assert.deepEqual([...shoot.geometry.getAttribute('shootModel').array], expected.map(p => p.model));
assert.deepEqual([...shoot.instanceMatrix.array], [...Float32Array.from(expected.flatMap(p => p.matrix))]);
assert.equal(shoot.material.map, originalMap, 'сохранена карта действующей художественной кроны');
assert.equal(art.parent, selected.limb.group, 'листва принадлежит отделённой ветви');
assert.equal(selected.limb.meshes.length, 1, 'используется ветвь без старого меша листвы');
assert.ok(shoot.parent === art && art.parent === selected.limb.group, 'листва пережила удаление исходного дерева');

const geometry = shoot.geometry;
let artDisposed = 0, materialDisposed = 0;
geometry.addEventListener('dispose', () => artDisposed++);
const yard = createWoodyard({ scene, withFence: false });
yard.sendToCampfire(selected);
yard.tick(0.48);
yard.tick(0.01);
assert.equal(shoot.geometry, geometry);
assert.equal(shoot.material.map, originalMap);
assert.equal(shoot.material.transparent, false);
shoot.material.addEventListener('dispose', () => materialDisposed++);
const shader = {
  uniforms: {},
  vertexShader: THREE.ShaderLib.lambert.vertexShader,
  fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
};
shoot.material.onBeforeCompile(shader, {});
assert.ok(shader.uniforms.woodBurn && shader.uniforms.folded_position, 'горение сохраняет выбор исходной формы побега');
assert.ok(shader.vertexShader.includes('leafShrink'));
assert.ok(shader.fragmentShader.includes('woodBurn >'));
yard.reset();
assert.equal(artDisposed, 1);
assert.equal(materialDisposed, 1);

for (const item of branches) if (item !== selected) {
  item.object.removeFromParent();
  item.object.traverse(child => {
    disposeOwnedGeometry(child.geometry);
    if (child.isInstancedMesh) child.dispose();
  });
}
console.log('Отделённая ветвь 20-0 сохраняет именно сгруппированные побеги, их расстановку и карту после удаления дерева и при обгорании.');
