import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels, VOXEL } = await import('./src/trunk.js');
const bytes = gunzipSync(await readFile('assets/maples/20-0-engineering.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

for (const degrees of [30, 0]) {
  const trunk = new TrunkVoxels(maple.shape, mapleZone, []);
  trunk.body = 1;
  trunk.standing = true;
  const y = 1.25, azimuth = Math.PI / 2;
  const stem = maple.shape.stems[0], center = stem.center(y);
  const origin = new THREE.Vector3(center.x, y, center.z + stem.outline(azimuth, y));
  const tilt = THREE.MathUtils.degToRad(degrees);
  const along = new THREE.Vector3(0, Math.sin(tilt), -Math.cos(tilt));
  const side = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3().crossVectors(side, along);
  assert.ok(trunk.carve({ origin, along, side, normal }, 0, 0.26, 0.7) > 0);
  trunk.remesh();

  const before = trunk.data.slice(), disposedAttributes = new Set();
  for (const chunk of trunk.chunks) {
    for (const mesh of [chunk.mesh, chunk.top]) {
      mesh.geometry.addEventListener('dispose', () => {
        for (const attribute of Object.values(mesh.geometry.attributes)) disposedAttributes.add(attribute);
      });
    }
  }
  const part = trunk.splitTop(trunk.middle * VOXEL, new Set(), 0, true);
  const reused = part.chunks.filter(chunk => chunk.mesh.position.y !== 0);
  assert.ok(reused.length, `${degrees}°: сетки выше пропила должны переноситься без перестроения`);
  for (const chunk of reused) {
    for (const attribute of Object.values(chunk.mesh.geometry.attributes)) {
      assert.ok(!disposedAttributes.has(attribute), `${degrees}°: данные перенесённой сетки освобождены`);
    }
  }

  const layer = trunk.n * trunk.m;
  for (let j = 0; j < trunk.ny; j++) for (let col = 0; col < layer; col++) {
    const target = j - part.floor;
    const moved = target >= 0 && target < part.ny ? part.data[target * layer + col] : 0;
    assert.equal(trunk.data[j * layer + col] + moved, before[j * layer + col],
      `${degrees}°: древесина слоя ${j} потеряна или продублирована`);
  }
}
console.log('Наклонный и горизонтальный пропилы: перенос сеток и сохранность древесины проверены.');
