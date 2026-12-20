import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
const [{ makeAxis, section }, { coarseCapsules, FALL_BRANCH_MIN_RADIUS, planFall }, { decodeMaple }] = await Promise.all([
  import('./src/axis.js'),
  import('./src/art-fall.js'),
  import('./src/maple-library.js'),
]);
const origin = v(0, 2, 0), direction = v(1, 0, 0);
const chains = [[{ p: origin.clone(), r: 0.3 }, { p: origin.clone().add(v(0, 10, 0)), r: 0.3 }]];
const groundPlan = supports => planFall(origin, direction, 0.3, chains, () => 0, undefined, undefined, supports);
const relative = capsule => ({
  ...capsule,
  a: capsule.a.clone().sub(origin),
  b: capsule.b.clone().sub(origin),
});

const baseline = groundPlan([]);
const twigs = Array.from({ length: 64 }, (_, i) => ({
  axis: makeAxis([v(0, 4 + i * 0.001, 0), v(-4, 4 + i * 0.001, 0)], () => 0.02, { level: 1 }),
  from: 0,
  to: 4,
  a: v(0, 4 + i * 0.001, 0),
  b: v(-4, 4 + i * 0.001, 0),
  r: 0.02,
}));
const denseCrown = groundPlan(twigs.map(relative));
assert.equal(denseCrown.angle, baseline.angle, 'множество тонких веток не удерживает ствол');

const substantialAxis = makeAxis([v(0, 4, 0), v(4, 4, 0)], () => 0.08, { level: 1 });
const substantial = coarseCapsules({ parts: [{ axis: substantialAxis, from: 0, to: substantialAxis.len }] }).map(relative);
const supported = groundPlan(substantial);
assert.ok(supported.hit?.groundSupport, 'крупная ветвь становится опорой при контакте с землёй');
assert.ok(supported.angle < baseline.angle, 'крупная ветвь задаёт более раннюю устойчивую позу');

const taperedAxis = makeAxis(
  [v(0, 4, 0), v(6, 4, 0)],
  s => s < 0.2 ? 0.08 : 0.02,
  { level: 1 },
);
const tapered = coarseCapsules({ parts: [{ axis: taperedAxis, from: 0, to: taperedAxis.len }] });
assert.ok(tapered.length > 0, 'у крупной ветви сохраняется толстый участок');
assert.ok(tapered.every(capsule => Math.min(section(capsule.axis, capsule.from).r,
  section(capsule.axis, capsule.to).r) >= FALL_BRANCH_MIN_RADIUS),
'тонкий конец не попадает в геометрию несущей опоры');
assert.equal(groundPlan(tapered.map(relative)).angle, baseline.angle,
  'тонкий конец крупной ветви не задаёт конечную позу');

const { animateFall } = await import('./src/art-fall.js');
const trunkAxis = makeAxis([v(0, 0, 0), v(0, 10, 0)], () => 0.3, {});
trunkAxis.stem = 0;
const root = new THREE.Group(), pivot = new THREE.Group(), upper = new THREE.Group(), crownGroup = new THREE.Group();
pivot.position.y = 2;
root.add(pivot);
pivot.add(upper);
upper.add(crownGroup);
const crown = { stem: 0, parts: [{ axis: trunkAxis, from: 0, to: trunkAxis.len }], group: crownGroup };
const tree = { root, upper, base: v(0, 0, 0), voxels: { radius: 0.3 }, stems: [{ crown, lows: [] }],
  body: 1, seed: 3, com: v(0, 5, 0), weight: 10000 };
const fall = { pivot, u: v(1, 0, 0), angle: 0, len: 10 };
const branches = [];
for (let i = 0; i < 4; i++) {
  const y = 1 + i;
  const axis = makeAxis([v(0, y, 0), v(4, y, 0)], () => 0.08, { parent: trunkAxis, attach: y, level: 1 });
  const limb = { parts: [{ axis, from: 0, to: axis.len }], root: () => 0, group: new THREE.Group() };
  limb.shape = [{ a: v(0, y, 0), b: v(4, y, 0), r: 0.08, axis, from: 0, to: axis.len }];
  limb.group.userData.limb = limb;
  upper.add(limb.group);
  branches.push(limb);
}
const neighbor = { base: v(4, 0, 0), voxels: { radius: 0.3 }, seed: 4 };
const externalAxis = { level: 1 };
const externalBranch = {
  a: v(5 * Math.sin(0.35), 2 + 5 * Math.cos(0.35), -0.75),
  b: v(5 * Math.sin(0.35), 2 + 5 * Math.cos(0.35), 0.75),
  r: 0.2, from: 0, to: 1.5, axis: externalAxis, limb: {}, tree: neighbor,
};
let detached = 0, externalBreaks = 0, impacts = 0;
const motion = animateFall(tree, fall, {
  floor: () => 0,
  query: () => [],
  supports: () => [externalBranch],
  supportVersion: () => 0,
  moved() {},
  hit(count) { impacts = count; },
  effects: { burst() {} },
  breakBranch({ limb, support }) {
    detached++;
    if (support) externalBreaks++;
    else limb.group.removeFromParent();
    return 0;
  },
});
let completed = false, frames = 0;
for (; frames < 160 && !completed; frames++) completed = motion.step(0.04);
assert.ok(completed, 'падение и обработка опор завершаются быстрее 6,4 секунды');
assert.equal(detached, 3, 'излом ветвей об землю использует общий предел крупных обломков');
assert.equal(externalBreaks, 1, 'контакт с соседней ветвью расходует тот же лимит обломков');
assert.equal(impacts, 3, 'число обломков учитывает изломы при контакте с землёй');

const bytes = gunzipSync(await readFile('assets/maples/12-0.bin.gz'));
const maple = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const mapleLimbs = maple.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)]);
for (const limb of mapleLimbs) {
  const loadBearing = coarseCapsules(limb);
  assert.ok(loadBearing.every(capsule => capsule.axis.level === 0
    || Math.min(section(capsule.axis, capsule.from).r, section(capsule.axis, capsule.to).r) >= FALL_BRANCH_MIN_RADIUS),
  'реальная модель не использует тонкий конец ветви как несущую капсулу');
}
console.log(`Тонкие ветви, густая крона, крупная опора, обломки, тонкий конец и реальные ветви клёна проверены за ${frames} кадров`);
