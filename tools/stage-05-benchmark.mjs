import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

const revision = '8e579b3723d756362427cbccbfa66787c92286e7';
const source = execFileSync('git', ['show', `${revision}:src/trunk.js`], { encoding: 'utf8' })
  .replace("'./bark.js'", JSON.stringify(new URL('../src/bark.js', import.meta.url).href))
  .replace("'three'", JSON.stringify(import.meta.resolve('three')));
const old = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const current = await import('../src/trunk.js');
const { decodeMaple, mapleZone } = await import('../src/maple-library.js');
const raw = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const tree = decodeMaple(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const short = {
  origin: new THREE.Vector3(0.05, 0.705, 0), along: new THREE.Vector3(-1, 0, 0),
  side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(0, 1, 0),
};
const angle = 0.6, c = Math.cos(angle), s = Math.sin(angle), length = 0.32;
const first = {
  origin: new THREE.Vector3(0.3, 0.705, 0), along: new THREE.Vector3(-1, 0, 0),
  side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(0, 1, 0),
};
const second = {
  origin: new THREE.Vector3(0.3, 0.705 + Math.tan(angle) * length, 0),
  along: new THREE.Vector3(-c, -s, 0), side: new THREE.Vector3(0, 0, 1), normal: new THREE.Vector3(-s, c, 0),
};
const versions = { baseline: old.TrunkVoxels, current: current.TrunkVoxels };
const samples = { baseline: { first: [], repeat: [], separation: [] }, current: { first: [], repeat: [], separation: [] } };

for (let run = 0; run < 26; run++) {
  for (const key of (run % 2 ? ['current', 'baseline'] : ['baseline', 'current'])) {
    const trunk = new versions[key](tree.shape, mapleZone, []);
    let start = performance.now();
    const firstVolume = trunk.carve(short, 0, 0.02, 0.7);
    const afterFirst = performance.now();
    const repeatVolume = trunk.carve(short, 0.02, 0.04, 0.7);
    const afterRepeat = performance.now();
    if (!firstVolume || !repeatVolume) throw new Error('В парном опыте рез не удалил древесину');
    if (run >= 6) {
      samples[key].first.push(afterFirst - start);
      samples[key].repeat.push(afterRepeat - afterFirst);
    }

    if (run >= 16) continue;
    const wedge = new versions[key](tree.shape, mapleZone, []);
    wedge.standing = true;
    wedge.remesh();
    wedge.carve(first, 0, length, 0.7);
    wedge.breakLoose();
    wedge.remesh();
    wedge.carve(second, 0, 0.24 / c, 0.7);
    wedge.breakLoose();
    wedge.remesh();
    wedge.carve(second, 0.24 / c, length / c, 0.7);
    start = performance.now();
    const pieces = wedge.breakLoose();
    const elapsed = performance.now() - start;
    if (pieces.length !== 1) throw new Error(`В опыте отделилось ${pieces.length} клиньев вместо одного`);
    if (run >= 4) samples[key].separation.push(elapsed);
  }
}

console.log(JSON.stringify({
  baselineRevision: revision,
  sample: 'assets/maples/12-1.bin.gz',
  method: 'Node.js wall time in ms for direct calls; alternating order, 6 cut and 4 separation warmups; no GPU or frame timing',
  nodeVersion: process.version,
  samples,
}, null, 2));
