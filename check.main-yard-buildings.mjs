import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { engineeringYardPlots } from './src/engineering-yard.js';

if (!process.argv[2]) {
  for (const [seed, kind] of [[7, 'shed'], [0, 'banya'], [1, 'greenhouse'], [4, 'garage']]) {
    execFileSync(process.execPath, [process.argv[1], String(seed), kind], { stdio: 'inherit' });
  }
  console.log('Четыре постройки и повторяемый выбор проверены.');
} else {
  const seed = Number(process.argv[2]), expected = process.argv[3], requests = [];
  THREE.TextureLoader.prototype.load = file => { requests.push(file); return new THREE.Texture(); };
  globalThis.location = { search: '' };
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.document = {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  };
  globalThis.fetch = async file => ({ json: async () => JSON.parse(await readFile(file)) });

  const { buildMainYardBuildings, blocksYardBuildings, yardBuildingKind } = await import('./src/main-yard-buildings.js');
  const { buildHouse, planHouse } = await import('./src/house.js');
  const { createWoodyard } = await import('./src/campfire.js');
  const { planFall } = await import('./src/art-fall.js');
  assert.equal(yardBuildingKind(seed), expected);
  assert.equal(yardBuildingKind(seed), yardBuildingKind(seed));
  const result = await buildMainYardBuildings(seed);
  assert.equal(result.kind, expected);
  assert.equal(result.objects[0].name, 'outhouse');
  assert.equal(result.objects[1].name, expected === 'banya' ? 'neighbor-banya' : expected);
  result.objects.forEach(object => object.traverse(part => assert.ok(!part.isSprite, 'постройки не создают дым')));
  assert.equal(requests.some(path => path.includes('garage-finishes')), expected === 'garage');
  assert.equal(requests.some(path => path.includes('/greenhouse/')), expected === 'greenhouse');

  const house = buildHouse(planHouse(1, { doorWall: 'right' }));
  house.position.set(-13, 0, 0);
  const houseBox = new THREE.Box3().setFromObject(house);
  const scene = new THREE.Scene();
  const woodyard = createWoodyard({ scene, origin: new THREE.Vector3(13, 0, 1), yaw: -Math.PI / 2,
    withFence: false, withPaving: false, withSmoke: false });
  const yardBox = new THREE.Box3().setFromObject(woodyard.root);
  const buildingBoxes = result.objects.map(object => new THREE.Box3().setFromObject(object));
  for (const [index, box] of buildingBoxes.entries()) {
    assert.ok(box.min.x > -19.84 && box.max.x < 19.84 && box.min.z > -12.34 && box.max.z < 12.34, 'постройка внутри забора');
    assert.ok(!box.intersectsBox(houseBox), 'постройка не пересекает дом');
    assert.ok(!box.intersectsBox(yardBox), 'постройка не пересекает костёр и поленницу');
    assert.ok(!box.intersectsBox(buildingBoxes[1 - index]), 'постройки не пересекаются');
    const center = box.getCenter(new THREE.Vector3());
    assert.ok(blocksYardBuildings(result.boxes, center.x, center.z), 'игрок не проходит сквозь постройку');
    const origin = new THREE.Vector3(box.min.x - 3, 0.2, center.z);
    const chains = [[{ p: origin.clone(), r: .1 }, { p: origin.clone().add(new THREE.Vector3(0, 10, 0)), r: .1 }]];
    const fall = planFall(origin, new THREE.Vector3(1, 0, 0), .1, chains, () => 0,
      bounds => result.boxes.filter(item => item.root === result.objects[index] && item.box.intersectsBox(bounds)));
    assert.ok(fall.hit?.obstacle, 'падающее дерево встречает постройку');
  }
  assert.equal(blocksYardBuildings(result.boxes, 0, 0), false, 'центр двора остаётся проходимым');

  for (const tree of engineeringYardPlots) {
    const key = `${Math.round(tree.r * 100)}-${tree.seed}`;
    const buffer = gunzipSync(await readFile(`assets/maples/${key}-engineering.bin.gz`));
    const length = buffer.readUInt32LE(0), start = Math.ceil((4 + length) / 8) * 8;
    const data = JSON.parse(buffer.subarray(4, 4 + length));
    for (const axis of data.axes) {
      const points = axis.points;
      const values = new globalThis[points.arrayType](buffer.buffer, buffer.byteOffset + start + points.offset, points.count);
      let previous;
      for (let i = 0; i < values.length; i += 14) {
        const point = new THREE.Vector3(values[i + 2] + tree.x, values[i + 3], values[i + 4] + tree.z);
        const radius = values[i + 1];
        for (const box of buildingBoxes) {
          assert.ok(!box.clone().expandByScalar(radius).containsPoint(point), `${key}: ветка пересекает постройку`);
          if (previous) {
            const direction = point.clone().sub(previous.point), length = direction.length();
            const ray = new THREE.Ray(previous.point, direction.normalize());
            const hit = ray.intersectBox(box.clone().expandByScalar(Math.max(radius, previous.radius)), new THREE.Vector3());
            assert.ok(!hit || hit.distanceTo(previous.point) > length, `${key}: участок ветки пересекает постройку`);
          }
        }
        previous = { point, radius };
      }
    }
    const crown = JSON.parse(gunzipSync(await readFile(`assets/crown-study/samples/${key}.json.gz`)));
    for (const cards of Object.values(crown.fragments)) for (const card of cards) {
      if (!card.corners) continue;
      const points = [];
      for (let i = 0; i < card.corners.length; i += 3)
        points.push(new THREE.Vector3(card.corners[i] + tree.x, card.corners[i + 1], card.corners[i + 2] + tree.z));
      const leaves = new THREE.Box3().setFromPoints(points);
      for (const box of buildingBoxes) assert.ok(!box.intersectsBox(leaves), `${key}: листва пересекает постройку`);
    }
  }
  console.log(`${expected}: место, препятствия и ресурсы проверены.`);
}
