import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { engineeringYardPlots } from './src/engineering-yard.js';

assert.deepEqual(engineeringYardPlots.map(plot => plot.r).sort((a, b) => a - b),
  [.1, .1, .12, .12, .2, .2, .2, .3, .3, .3]);
assert.equal(new Set(engineeringYardPlots.map(plot => `${plot.r}-${plot.seed}`)).size, 10);
for (const [index, plot] of engineeringYardPlots.entries()) {
  assert.ok(Math.abs(plot.x) < 19 && Math.abs(plot.z) < 11.5);
  assert.ok(Math.hypot(plot.x, plot.z) > 2);
  for (const other of engineeringYardPlots.slice(index + 1))
    assert.ok(Math.hypot(plot.x - other.x, plot.z - other.z) >= 3);
  const name = `${Math.round(plot.r * 100)}-${plot.seed}-engineering.bin.gz`;
  const bytes = gunzipSync(await readFile(`assets/maples/${name}`));
  const size = bytes.readUInt32LE(0);
  const data = JSON.parse(bytes.subarray(4, 4 + size));
  assert.equal(data.version, 2, name);
  assert.equal(data.still.length, 1, name);
  for (const stem of data.stems)
    for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)])
      assert.equal(limb.geometry.length, 1, name);
}
console.log('Двор: десять разных облегчённых клёнов, размеры и расстояния проверены.');
