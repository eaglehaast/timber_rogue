import assert from 'node:assert/strict';
import * as THREE from 'three';
import { groupedTreeCrown } from './src/crown-study.js';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalLoadAsync = THREE.TextureLoader.prototype.loadAsync;
const requested = [];
const textures = [];
const count = { dataset: {}, textContent: '' };
globalThis.fetch = async url => {
  requested.push(new URL(url).pathname.split('/').at(-1));
  return {
    ok: true,
    json: async () => [{
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      uv: [0, 0, 1, 0, 0, 1],
      normal: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      index: [0, 1, 2],
    }],
  };
};
globalThis.document = {
  querySelector(selector) {
    if (selector === '#crown-choice') return { value: 'grouped' };
    if (selector === '#crown-count') return count;
    throw new Error(`Unexpected selector in grouped tree crown: ${selector}`);
  },
};
THREE.TextureLoader.prototype.loadAsync = async function (url) {
  textures.push(new URL(url).pathname.split('/').at(-1));
  return new THREE.Texture();
};

function limb(axisId) {
  const original = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  original.geometry.setIndex([0, 1, 2]);
  const group = new THREE.Group();
  group.add(original);
  return {
    parts: [{ axis: { id: axisId }, from: 0, to: 1 }],
    meshes: [new THREE.Mesh(), original],
    group,
  };
}

try {
  const update = await groupedTreeCrown({
    fragments: {},
    placements: [{ axis: 4, s: 0.5, model: 0, matrix: new THREE.Matrix4().toArray() }],
  });
  const branch = limb(4);
  update([branch], 1);
  const original = branch.meshes[1];
  const art = branch.group.children.find(child => child !== original);
  assert.equal(original.visible, false);
  assert.ok(art?.isGroup);
  assert.equal(art.children[0].count, 1);
  assert.deepEqual(requested, ['folded.json']);
  assert.deepEqual(textures, ['folded-dust.webp']);

  const detached = new THREE.Group();
  detached.add(branch.group);
  assert.equal(branch.group.parent, detached);
  assert.equal(art.parent, branch.group);

  const regrown = limb(4);
  update([regrown], 2);
  assert.equal(branch.group.children.includes(art), false);
  assert.equal(regrown.meshes[1].visible, false);
  assert.ok(regrown.group.children.some(child => child !== regrown.meshes[1]));
  update([], 3);
  console.log('Grouped-листва следует за ветвью, скрывает старый меш и пересоздаётся после сброса без контекста двора.');
} finally {
  globalThis.fetch = originalFetch;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
  THREE.TextureLoader.prototype.loadAsync = originalLoadAsync;
}
