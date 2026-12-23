import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { adaptiveLogBar, adaptiveOutlineBar, adaptiveTrunkBar, BAR_RESERVE } from './src/adaptive-bar.js';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { VOXEL } = await import('./src/trunk.js');

const expected = [[.1,.2],[.15,.25],[.2,.3],[.3,.4],[.4,.5],[.5,.6],[.6,.7],[.8,.9]];
for (const [diameter, length] of expected) {
  const outline = Array.from({ length: 96 }, (_, i) => {
    const angle = (i * Math.PI * 2) / 96;
    return [diameter * Math.cos(angle) / 2, diameter * Math.sin(angle) / 2];
  });
  assert.equal(adaptiveOutlineBar(outline), length);
}
assert.equal(BAR_RESERVE, .1, 'общий запас по обе стороны шины равен 10 см');

const irregularLog = {
  strips: [{ x: -.2, z: 0, half: .04 }, { x: .2, z: .01, half: .08 }],
};
assert.equal(adaptiveLogBar(irregularLog, VOXEL), .63, 'учтены все полосы древесины, а не номинальный диаметр');

const models = ['10-2-engineering', '12-2-engineering', '20-2-engineering', '30-2-engineering'];
const measured = [];
for (const name of models) {
  const bytes = gunzipSync(await readFile(`assets/maples/${name}.bin.gz`));
  const model = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const { shape } = model;
  const ys = [...new Set([.1, .5, shape.fork === undefined ? 1.1 : shape.fork + .1])]
    .filter((value) => value < mapleZone);
  for (const y of ys) for (let stem = 0; stem < shape.stems.length; stem++) {
    for (const tilt of [Math.PI / 4, Math.PI / 3]) {
      const length = adaptiveTrunkBar(shape, stem, y, mapleZone, tilt, VOXEL);
      assert.ok(length > BAR_RESERVE);
      assert.equal(adaptiveTrunkBar(shape, stem, y, mapleZone, tilt, VOXEL), length,
        'повторный расчёт той же точки использует закэшированную длину');
      measured.push(`${name}/${y.toFixed(2)}м/${stem}/${Math.round(tilt * 180 / Math.PI)}°=${Math.round(length * 100)} см`);
    }
  }
}

console.log('Расчёт шины проверен на эталонных размерах и клёнах:', measured.join(', '));
