import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const folded = JSON.parse(readFileSync('assets/crown-study/folded.json'));
const corner = JSON.parse(readFileSync('assets/crown-study/corner.json'));
const area = JSON.parse(readFileSync('assets/crown-study/corner-area.json'));
assert.equal(corner.length, 4);
assert.equal(area.forms.length, 4);
for (const [form, model] of corner.entries()) {
  const source = folded[form];
  const seam = source.uv[4];
  const count = model.positions.length/3;
  assert.equal(model.uv.length, count*2);
  assert.equal(model.normal.length, count*3);
  assert.equal(model.index.length % 3, 0);
  assert.ok(model.index.length/3 >= 8 && model.index.length/3 <= 12);
  assert.equal(model.index.length/3, area.forms[form].triangles);
  for (let vertex = 0; vertex < count; vertex++) {
    const [u,v] = model.uv.slice(vertex*2, vertex*2+2);
    let matchesSource = false;
    for (let t = 0; t < source.index.length; t += 3) {
      const ids = source.index.slice(t,t+3);
      const [a,b,c] = ids.map(index => source.uv.slice(index*2,index*2+2));
      const denominator = (b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
      const wa = ((b[1]-c[1])*(u-c[0])+(c[0]-b[0])*(v-c[1]))/denominator;
      const wb = ((c[1]-a[1])*(u-c[0])+(a[0]-c[0])*(v-c[1]))/denominator;
      const weights = [wa,wb,1-wa-wb];
      if (Math.min(...weights) < -1e-8) continue;
      matchesSource = [0,1,2].every(component => {
        const expected = ids.reduce((sum,id,i) => sum+weights[i]*source.positions[id*3+component],0);
        return Math.abs(expected-model.positions[vertex*3+component]) < 1e-8;
      });
      if (matchesSource) break;
    }
    assert.ok(matchesSource, `форма ${form}: вершина ${vertex} не совпадает с исходной складкой`);
  }
  for (let t = 0; t < model.index.length; t += 3) {
    const indices = model.index.slice(t, t+3);
    assert.ok(indices.every(index => Number.isInteger(index) && index >= 0 && index < count));
    const points = indices.map(index => model.uv.slice(index*2, index*2+2));
    const x = points.map(point => point[0]);
    assert.ok(Math.max(...x) <= seam+1e-8 || Math.min(...x) >= seam-1e-8,
      `форма ${form}: треугольник пересекает складку`);
    const twiceArea = (points[1][0]-points[0][0])*(points[2][1]-points[0][1]) -
      (points[1][1]-points[0][1])*(points[2][0]-points[0][0]);
    assert.ok(twiceArea > 1e-10, `форма ${form}: вырожденный треугольник`);
  }
  const counts = area.forms[form].counts;
  assert.equal(counts.visible.removed, 0);
  assert.equal(counts.partial.removed, 0);
  assert.ok(counts.transparent.removed > 0);
  for (const category of Object.values(counts))
    assert.equal(category.grouped, category.corner+category.removed);
  const areas = area.forms[form].areas;
  assert.ok(areas.transparent.removed > 0);
  assert.ok(areas.visible.removed < 1e-6 && areas.partial.removed < 1e-6);
  for (const category of Object.values(areas))
    assert.ok(Math.abs(category.grouped-category.corner-category.removed) < 1e-6);
}
console.log('Четыре формы: треугольники, складка и покрытие проверены');
