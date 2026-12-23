import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { adaptiveTrunkBar, trunkBarOffset, trunkBarBounds } from './src/adaptive-bar.js';
import { trunkSurfacePoint } from './src/engineering-geometry.js';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { VOXEL, TrunkVoxels } = await import('./src/trunk.js');
const up = new THREE.Vector3(0, 1, 0);

for (const name of ['10-2-engineering', '12-2-engineering', '20-2-engineering', '30-2-engineering']) {
  const bytes = gunzipSync(await readFile(`assets/maples/${name}.bin.gz`));
  const { shape } = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const wood = new TrunkVoxels(shape, mapleZone, new THREE.MeshBasicMaterial());
  for (const y of [.05, .5, 1.1]) for (let stem = 0; stem < shape.stems.length; stem++) {
    const length = adaptiveTrunkBar(shape, stem, y, mapleZone, Math.PI / 4, VOXEL);
    for (let azimuth = 0; azimuth < 8; azimuth++) for (const tilt of [-45, 0, 45]) {
      const angle = azimuth * Math.PI / 4;
      const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const side = new THREE.Vector3().crossVectors(up, outward);
      const origin = new THREE.Vector3().copy(trunkSurfacePoint(shape.stems[stem], y, angle));
      origin.addScaledVector(side, trunkBarOffset(shape, stem, y, mapleZone, Math.PI / 4, VOXEL, origin, side));
      const radians = THREE.MathUtils.degToRad(-tilt);
      const along = outward.clone().negate().multiplyScalar(Math.cos(radians)).addScaledVector(up, Math.sin(radians));
      const normal = new THREE.Vector3().crossVectors(side, along);
      origin.addScaledVector(along, trunkBarBounds(shape, stem, y, mapleZone, VOXEL, origin, along, normal)?.first ?? 0);
      const halfT = VOXEL / 2 * (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z));
      const mask = shape.fork !== undefined && y >= shape.fork ? 1 << stem : 0;
      let total = 0, missed = 0, behind = 0;
      for (let k = 0; k < wood.m; k++) for (let i = 0; i < wood.n; i++) {
        const x = wood.x(i), z = wood.z(k), dx = x - origin.x, dz = z - origin.z;
        const center = origin.y - (dx * normal.x + dz * normal.z) / normal.y;
        const low = Math.max(0, Math.ceil((center - halfT / normal.y) / VOXEL - .5));
        const high = Math.min(wood.ny - 1, Math.ceil((center + halfT / normal.y) / VOXEL - .5) - 1);
        for (let j = low; j <= high; j++) {
          const id = (j * wood.m + k) * wood.n + i;
          if (!wood.data[id] || (mask && !(wood.owner[id] & mask))) continue;
          const dy = wood.y(j) - origin.y;
          const w = dx * side.x + dy * side.y + dz * side.z;
          const s = dx * along.x + dy * along.y + dz * along.z;
          total++;
          if (Math.abs(w) > length / 2) missed++;
          if (s < -VOXEL) behind++;
        }
      }
      assert.equal(missed, 0, `${name}, y=${y}, ствол=${stem}, азимут=${azimuth * 45}, наклон=${tilt}: за шиной ${missed}/${total}`);
      assert.equal(behind, 0, `${name}, y=${y}, ствол=${stem}, азимут=${azimuth * 45}, наклон=${tilt}: за началом ${behind}/${total}`);
      if (name === '20-2-engineering' && y === .05 && stem === 1 && azimuth === 1 && tilt === -45) {
        const state = wood.snapshot(), basis = { origin, side, along, normal, stemMask: mask };
        wood.carveSweep(basis, -VOXEL, 2, 10);
        const expected = wood.data.slice();
        wood.restore(state);
        wood.carveSweep(basis, -VOXEL, 2, length);
        assert.deepEqual(wood.data, expected, 'фактическая цепь удаляет ровно те клетки, что и полный проход по плоскости');
        wood.restore(state);
        console.log(`20-2: шина ${length * 100} см, клеток в плоскости ${total}, за шиной ${missed}, перед началом ${behind}.`);
      }
    }
  }
}
console.log('Проверено положение всех клеток в плоскости относительно длины шины.');
