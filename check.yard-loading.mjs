import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LoadingManager } from 'three';
import { watchPictures, treeProgress, yardLoading } from './src/yard-loading.js';

// Приход файлов в обратном порядке и несколько порций одного файла.
const values = [];
const tree = treeProgress(2, part => values.push(part));
tree(1, .5);
tree(0, 1);
tree(1, 1);
assert.deepEqual(values, [.25, .75, 1]);

const manager = new LoadingManager(), pictures = watchPictures(manager, () => {});
manager.itemStart('sky');
manager.itemEnd('sky');
manager.itemStart('late');
let ready = false;
const wait = pictures.ready().then(() => { ready = true; });
await new Promise(resolve => setImmediate(resolve));
assert.equal(ready, false);
manager.itemEnd('late');
await wait;
manager.itemStart('missing');
manager.itemError('missing');
manager.itemEnd('missing');
await assert.rejects(pictures.ready(), /missing/);
pictures.stop();
assert.equal(manager.onProgress, undefined);

const frames = new Set(), desk = { inert: true }, label = {}, output = {};
globalThis.requestAnimationFrame = fn => { frames.add(fn); return fn; };
globalThis.cancelAnimationFrame = fn => frames.delete(fn);
globalThis.window = new EventTarget();
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { getElementById: () => desk };
const sheet = {
  style: {}, remove() {},
  querySelector: key => ({ span: label, output })[key] ?? { setAttribute() {} },
};
async function tick() {
  const callbacks = [...frames];
  frames.clear();
  for (const callback of callbacks) callback();
  await new Promise(resolve => setImmediate(resolve));
}
const intro = yardLoading(sheet);
intro.report(40);
await tick();
intro.report(12);
await tick();
assert.equal(output.textContent, '40%');
let rendered = false, signaled = false, released = false;
const gl = {
  TIMEOUT_EXPIRED: 1, WAIT_FAILED: 2,
  fenceSync() { assert.ok(rendered); return {}; },
  flush() {}, clientWaitSync: () => signaled ? 0 : 1,
  isContextLost: () => false, deleteSync() { released = true; },
};
const start = intro.firstFrame(gl, () => { rendered = true; }).then(() => intro.finish());
for (let i = 0; i < 10; i++) await tick();
assert.equal(output.textContent, '98%');
assert.notEqual(label.textContent, 'Двор готов');
assert.ok(desk.inert && rendered && !released);
signaled = true;
await tick();
await start;
assert.ok(released && !desk.inert);
assert.equal(label.textContent, 'Двор готов');
assert.equal(output.textContent, '100%');
intro.stop();

// Проверяем, что измерение входящего потока сохраняет настоящую модель.
globalThis.location = { search: '?stand=engineering' };
document.createElementNS = () => ({ addEventListener() {}, removeEventListener() {} });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
const { loadMaple } = await import('./src/maple-library.js');
globalThis.fetch = async url => {
  const bytes = await readFile(url);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 4096));
      controller.enqueue(bytes.subarray(4096));
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-length': bytes.length } });
};
const parts = [];
await loadMaple(.1, 0, true, false, value => parts.push(value));
assert.ok(parts[0] > 0 && parts[0] < 1);
assert.equal(parts.at(-1), 1);
console.log('Загрузка двора, распаковка клёна и ожидание первого кадра проверены.');
