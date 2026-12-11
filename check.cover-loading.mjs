// Проверка отложенной загрузки картинок кровли (Q06): строится только тот набор, который реально выбран,
// повторных загрузок нет, у тесовой крыши кровельные атласы и конёк не грузятся вовсе.
// Подход — как в check.smoke-loading.mjs: мок Image/fetch, счёт запросов к assets/textures.
// Записанный ImageMock src становится виден в material.map.image.src только после микрозадач
// (Image.onLoad в TextureLoader), поэтому перед проверкой материалов — await settle().
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

const requests = [];
class ImageMock {
  #src = '';
  addEventListener(name, fn) { this[`on${name}`] = fn; }
  removeEventListener() {}
  // getter обязателен: THREE.Texture.image — этот мок, а material.map.image.src читаем ниже;
  // без getter чтение вернуло бы undefined и проверка материалов ничего не проверяла.
  get src() { return this.#src; }
  set src(value) { this.#src = value; requests.push(value); queueMicrotask(() => this.onload?.()); }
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
// Счётчик запросов чистим только после проверки импортов: reset() до неё обнулил бы результат.
const reset = () => { requests.length = 0; };
// Дать микрозадачам (onload мока) дойти до TextureLoader, чтобы map.image.src стал читаемым.
const settle = async () => { for (let i = 0; i < 3; i++) await Promise.resolve(); };

const { generator } = await import('./src/random.js');
const { buildCover, COVERS } = await import('./src/roof.js');
assert.deepEqual(coverRequests(), [], 'импорты модулей не должны загружать картинки кровли');
reset();

const shape = { ridge: 5, pitch: 0.6, length: 4, zEnd: 4 };
const meshMaterials = (group) => {
  const out = [];
  group.traverse((o) => { if (o.isMesh) out.push(o.material); });
  return out;
};
const mapNames = (materials) => new Set(materials.map((m) => base(String(m.map?.image?.src ?? ''))));
// Картинки кровельного набора kind: сам набор и конёк (для наборов с caps).
const coverMapNames = (kind) => {
  const names = new Set([`house-${kind}.jpg`]);
  if (COVERS[kind].ridge) names.add('house-ridge.jpg');
  return names;
};
// Фактическая проверка материалов выбранной кровле: у каждого меша читаем material.map.image.src
// (работает благодаря getter'у в ImageMock) и сверяем с набором kind.
const checkMaterials = (group, kind, at) => {
  const materials = meshMaterials(group);
  assert.ok(materials.length >= 3, `${at}: мешей кровли ${materials.length} — ожидалось не меньше трёх (скаты, срезы, конёк)`);
  const expected = coverMapNames(kind);
  for (const m of materials) {
    const name = base(String(m.map?.image?.src ?? ''));
    assert.ok(expected.has(name), `${at}: меш с картой «${name || 'без карты'}» не относится к кровле ${kind}`);
  }
  return mapNames(materials);
};

// slate — загружается только шифер и конёк.
let before = coverRequests().length;
let cover = buildCover('slate', shape, generator(1));
let added = coverRequests().slice(before);
assert.ok(added.some((p) => base(p) === 'house-slate.jpg'), `нет шифера: ${added}`);
assert.ok(added.some((p) => base(p) === 'house-ridge.jpg'), `нет конька: ${added}`);
assert.equal(added.filter((p) => /house-(metal|felt)\.jpg$/.test(p)).length, 0, 'загружено лишнее железо/рубероид');
await settle(); // map.image.src мока становится читаемым только после микрозадач onload
let names = checkMaterials(cover, 'slate', 'slate');
assert.ok(names.has('house-slate.jpg'), 'slate: среди материалов нет шифера');
assert.ok(names.has('house-ridge.jpg'), 'slate: среди материалов нет конька');

// metal — только металлическая кровля и конёк (конёк уже загружен — повторно не грузится).
before = coverRequests().length;
cover = buildCover('metal', shape, generator(2));
added = coverRequests().slice(before);
assert.deepEqual(added.map(base), ['house-metal.jpg'], `metal загрузил лишнее: ${added}`);
await settle();
names = checkMaterials(cover, 'metal', 'metal');
assert.ok(names.has('house-metal.jpg'), 'metal: среди материалов нет железа');
assert.ok(names.has('house-ridge.jpg'), 'metal: среди материалов нет конька');

// felt — только рубероид (у рубероида конька нет).
before = coverRequests().length;
cover = buildCover('felt', shape, generator(3));
added = coverRequests().slice(before);
assert.deepEqual(added.map(base), ['house-felt.jpg'], `felt загрузил лишнее: ${added}`);
await settle();
names = checkMaterials(cover, 'felt', 'felt');
assert.ok(names.has('house-felt.jpg'), 'felt: среди материалов нет рубероида');
assert.ok(!names.has('house-slate.jpg'), 'felt: среди материалов оказался шифер');

// Два дома с одинаковой кровлей — без повторной загрузки и с общим материалом.
before = coverRequests().length;
const again = buildCover('slate', shape, generator(4));
assert.deepEqual(coverRequests().slice(before), [], 'повторная загрузка шифера');
const first = meshMaterials(buildCover('slate', shape, generator(5)))[0];
assert.equal(first, meshMaterials(again)[0], 'материал шифера не переиспользуется');

// Два дома с разной кровлей получают соответствующие текстуры.
const a = buildCover('slate', shape, generator(6)), b = buildCover('metal', shape, generator(7));
await settle();
const mapOf = (group) => meshMaterials(group).find((m) => /house-(slate|metal)\.jpg/.test(String(m.map?.image?.src)))?.map?.image?.src;
assert.match(String(mapOf(a)), /house-slate\.jpg$/);
assert.match(String(mapOf(b)), /house-metal\.jpg$/);
assert.notEqual(mapOf(a), mapOf(b));

// Полные размеры файлов кровельных атласов грузятся только при desktop-стенде; здесь проверяем,
// что запрос идёт ровно один раз на набор и не зависит от числа домов.
assert.equal(coverRequests().filter((p) => base(p) === 'house-slate.jpg').length, 1, 'шифер загружен более одного раза');

// Тес: buildBoards не вызывает buildCover — ни одного нового запроса на кровельные атласы и конёк.
// Массив requests чистим, но кэш картинок в kit.js остаётся: сброс requests ≠ сброс кэша.
const { planHouse, buildHouse } = await import('./src/house.js');
const { KIT } = await import('./src/kit.js');
reset();
const tesPlan = { ...planHouse(1, { doorWall: 'right' }), roof: 'tes' };
buildHouse(tesPlan);
assert.deepEqual(coverRequests(), [], 'тесовая крыша загрузила кровельные атласы или конёк');

// Двойной контроль через реальный план: если у дома кровля не тес, то из четырёх наборов
// загружены ровно те, что относятся к его виду (плюс конёк для slate/metal).
// Этот дом строится после slate/metal/felt выше, поэтому его наборы уже в кэше kit.js и
// новых HTTP-запросов быть не должно; ожидаемое сравниваем с фактическими материалами дома.
reset();
const realPlan = planHouse(1, { doorWall: 'right' });
const house = buildHouse(realPlan);
await settle();
const expected = { slate: ['house-slate.jpg', 'house-ridge.jpg'], metal: ['house-metal.jpg', 'house-ridge.jpg'], felt: ['house-felt.jpg'] }[realPlan.roof] ?? [];
assert.deepEqual(coverRequests().map(base), [], `план roof=${realPlan.roof}: повторные запросы к закэшированным наборами картинкам: ${coverRequests()}`);
if (expected.length) {
  const houseNames = new Set(meshMaterials(house)
    .map((m) => base(String(m.map?.image?.src ?? '')))
    .filter((n) => /^house-(slate|metal|felt|ridge)\.jpg$/.test(n)));
  assert.deepEqual([...houseNames].sort(), [...expected].sort(),
    `план roof=${realPlan.roof}: материалы дома не соответствуют кровле (${[...houseNames]})`);
} else {
  // Кровля тесом: кровельных атласов и конька среди материалов дома быть не должно.
  const houseCovers = meshMaterials(house)
    .map((m) => base(String(m.map?.image?.src ?? '')))
    .filter((n) => /^house-(slate|metal|felt|ridge)\.jpg$/.test(n));
  assert.deepEqual(houseCovers, [], `план roof=${realPlan.roof}: под тесом нашлись кровельные атласы (${houseCovers})`);
}
console.log(`check.cover-loading: roof инженерного дома (planHouse(1, {doorWall:'right'})) = ${realPlan.roof}`);
assert.ok(KIT.slate.grid);

console.log('check.cover-loading: OK');
