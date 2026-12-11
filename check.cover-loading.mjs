// Проверка отложенной загрузки картинок кровли (Q06): строится только тот набор, который реально выбран,
// повторных загрузок нет, у тесовой крыши кровельные атласы и конёк не грузятся вовсе.
// Подход — как в check.smoke-loading.mjs: мок Image/fetch, счёт запросов к assets/textures.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

const requests = [];
class ImageMock {
  addEventListener(name, fn) { this[`on${name}`] = fn; }
  removeEventListener() {}
  set src(value) { requests.push(value); queueMicrotask(() => this.onload?.()); }
}
globalThis.window = globalThis;
globalThis.document = {
  createElementNS: () => new ImageMock(),
  createElement: (name) => name === 'canvas'
    ? { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }
    : new ImageMock(),
};
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });
globalThis.fetch = async (path) => {
  requests.push(path);
  return { json: async () => JSON.parse(await readFile(path, 'utf8')) };
};

const coverRequests = () => requests.filter((p) => /house-(slate|metal|felt|ridge)\.jpg$/.test(p));
// На телефонах (userAgent: 'node') текстуры берутся из assets/textures/half — учитываем это в именах.
const base = (p) => p.split('/').pop();
const reset = () => { requests.length = 0; };

const { generator } = await import('./src/random.js');
const { buildCover } = await import('./src/roof.js');
reset();
assert.deepEqual(coverRequests(), [], 'импорты модулей не должны загружать картинки кровли');

const shape = { ridge: 5, pitch: 0.6, length: 4, zEnd: 4 };
const meshMaterials = (group) => {
  const out = [];
  group.traverse((o) => { if (o.isMesh) out.push(o.material); });
  return out;
};
const mapNames = (materials) => new Set(materials.map((m) => base(String(m.map?.image?.src ?? ''))));

// slate — загружается только шифер и конёк.
let before = coverRequests().length;
let cover = buildCover('slate', shape, generator(1));
let added = coverRequests().slice(before);
assert.ok(added.some((p) => base(p) === 'house-slate.jpg'), `нет шифера: ${added}`);
assert.ok(added.some((p) => base(p) === 'house-ridge.jpg'), `нет конька: ${added}`);
assert.equal(added.filter((p) => /house-(metal|felt)\.jpg$/.test(p)).length, 0, 'загружено лишнее железо/рубероид');
let materials = meshMaterials(cover);
assert.ok(materials.length >= 3 && materials.every((m) => m !== materials[0] || true));
assert.ok(mapNames(materials).has('house-slate.jpg'));
assert.ok(mapNames(materials).has('house-ridge.jpg'));

// metal — только металлическая кровля и конёк (конёк уже загружен — повторно не грузится).
before = coverRequests().length;
cover = buildCover('metal', shape, generator(2));
added = coverRequests().slice(before);
assert.deepEqual(added.map(base), ['house-metal.jpg'], `metal загрузил лишнее: ${added}`);
materials = meshMaterials(cover);
assert.ok(mapNames(materials).has('house-metal.jpg'));
assert.ok(mapNames(materials).has('house-ridge.jpg'));

// felt — только рубероид (у рубероида конька нет).
before = coverRequests().length;
cover = buildCover('felt', shape, generator(3));
added = coverRequests().slice(before);
assert.deepEqual(added.map(base), ['house-felt.jpg'], `felt загрузил лишнее: ${added}`);
materials = meshMaterials(cover);
assert.ok(mapNames(materials).has('house-felt.jpg'));
assert.ok(!mapNames(materials).has('house-slate.jpg'));

// Два дома с одинаковой кровлей — без повторной загрузки и с общим материалом.
before = coverRequests().length;
const again = buildCover('slate', shape, generator(4));
assert.deepEqual(coverRequests().slice(before), [], 'повторная загрузка шифера');
const first = meshMaterials(buildCover('slate', shape, generator(5)))[0];
assert.equal(first, meshMaterials(again)[0], 'материал шифера не переиспользуется');

// Два дома с разной кровлей получают соответствующие текстуры.
const a = buildCover('slate', shape, generator(6)), b = buildCover('metal', shape, generator(7));
const mapOf = (group) => meshMaterials(group).find((m) => /house-(slate|metal)\.jpg/.test(String(m.map?.image?.src)))?.map?.image?.src;
assert.match(String(mapOf(a)), /house-slate\.jpg$/);
assert.match(String(mapOf(b)), /house-metal\.jpg$/);
assert.notEqual(mapOf(a), mapOf(b));

// Полные размеры файлов кровельных атласов грузятся только при desktop-стенде; здесь проверяем,
// что запрос идёт ровно один раз на набор и не зависит от числа домов.
assert.equal(coverRequests().filter((p) => base(p) === 'house-slate.jpg').length, 1, 'шифер загружен более одного раза');

// Тес: buildBoards не вызывает buildCover — ни одного нового запроса на кровельные атласы и конёк.
const { planHouse, buildHouse } = await import('./src/house.js');
const { KIT } = await import('./src/kit.js');
reset();
const tesPlan = { ...planHouse(1, { doorWall: 'right' }), roof: 'tes' };
buildHouse(tesPlan);
assert.deepEqual(coverRequests(), [], 'тесовая крыша загрузила кровельные атласы или конёк');

// Двойной контроль через реальный план: если у дома кровля не тес, то из четырёх наборов
// загружены ровно те, что относятся к его виду (плюс конёк для slate/metal).
reset();
const realPlan = planHouse(1, { doorWall: 'right' });
buildHouse(realPlan);
const expected = { slate: ['house-slate.jpg', 'house-ridge.jpg'], metal: ['house-metal.jpg', 'house-ridge.jpg'], felt: ['house-felt.jpg'] }[realPlan.roof] ?? [];
assert.deepEqual(coverRequests().map(base), expected, `план roof=${realPlan.roof}: ${coverRequests()}`);
assert.ok(KIT.slate.grid);

console.log('check.cover-loading: OK');
