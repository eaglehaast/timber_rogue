import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });

const { decodeMaple, plantLimb } = await import('./src/maple-library.js');
const { Limb } = await import('./src/limbs.js');
const { pointAt } = await import('./src/maple.js');
const { classifyLimbBody, dragBranch } = await import('./src/wood-handling.js');
const { woodAction } = await import('./src/yard-targets.js');
const bytes = gunzipSync(await readFile('assets/maples/12-1.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const source = maple.stems[0].lows[2].limb;
const limb = new Limb(source.parts.slice(), source.cards.slice(), {
  skin: null, cloud: source.cloud, zone: 3.2,
});
const sourceMass = limb.weigh().mass;
const part = limb.parts.find(({ axis, to, from }) => axis.level >= 1 && to - from >= 0.35);
assert.ok(part, 'в образце есть ось для проверки отделения');

const detached = limb.split(part.axis, part.from + (part.to - part.from) * 0.35);
const remainingMass = limb.weigh().mass;
const detachedMass = detached.weigh().mass;
assert.ok(detachedMass > 0 && detachedMass < sourceMass, 'отделённый фрагмент пересчитывается по своей древесине и листве');
assert.ok(
  Math.abs(remainingMass + detachedMass - sourceMass) <= Math.max(1e-7, sourceMass * 1e-9),
  `масса после отделения (${remainingMass} + ${detachedMass}) не равна исходной ${sourceMass}`,
);

const thinBytes = gunzipSync(await readFile('assets/maples/10-0.bin.gz'));
const thinMaple = decodeMaple(thinBytes.buffer.slice(thinBytes.byteOffset, thinBytes.byteOffset + thinBytes.byteLength));
const thinResource = thinMaple.stems[0].lows[11].limb;
const thinBranch = plantLimb(thinResource, null, 0, false);
assert.ok(Math.abs(thinBranch.weigh().mass - thinBranch.weight.mass) < 1e-9,
  'сохранённая масса ветки соответствует древесине и листве в её геометрии');
const mainPart = thinBranch.parts[0];
const thinLength = mainPart.to - mainPart.from;
const thinRadius = (pointAt(mainPart.axis, mainPart.from).r + pointAt(mainPart.axis, mainPart.to).r) / 2;
assert.ok(thinLength >= 3 && thinRadius < 0.05 && thinBranch.cards.length > 0);
const thinBody = {
  limb: thinBranch, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), place() {},
  capsules: thinBranch.shape.map(c => ({
    a: c.a.clone().sub(thinBranch.weight.com), b: c.b.clone().sub(thinBranch.weight.com), r: c.r,
  })),
};
const thinWood = classifyLimbBody(thinBody).wood;
assert.equal(thinWood.canSaw, false, 'реальная трёхметровая тонкая ветка не имеет места пропила');
assert.equal(thinWood.canDrag, true, 'реальная ветка с листвой доступна рукам');
assert.equal(woodAction(thinWood), 'Тащить');
const leavesBefore = thinBranch.cards.length;
dragBranch(thinBody, {
  root: { position: new THREE.Vector3() }, height: () => 0,
}, new THREE.Vector3(), new THREE.Vector3(0, 0, 1), 0.1);
assert.ok(Number.isFinite(thinBody.position.y));
assert.equal(thinBranch.cards.length, leavesBefore, 'перетаскивание сохраняет листву');

console.log(`Реальная ветка: ${thinLength.toFixed(2)} м, ${thinRadius.toFixed(3)} м радиуса, ${thinWood.mass.toFixed(2)} кг, ${leavesBefore} карточек листвы. Масса другой ветви ${sourceMass.toFixed(2)} кг разделилась на ${remainingMass.toFixed(2)} и ${detachedMass.toFixed(2)} кг.`);
