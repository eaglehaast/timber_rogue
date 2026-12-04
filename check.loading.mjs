import assert from 'node:assert/strict';

globalThis.location = { search: '' };
const progress = { value: 0 };
const output = { textContent: '' };
const loading = {
  firstElementChild: { textContent: '' },
  querySelector(selector) {
    if (selector === 'progress') return progress;
    if (selector === 'output') return output;
    throw new Error(`Неизвестный элемент: ${selector}`);
  },
};
globalThis.document = { querySelector: () => loading };

const { loadingProgress, finishLoading } = await import('./src/loading-progress.js');
await loadingProgress('Начинаем', 0);
await loadingProgress('Выращиваем клёны', 72.5);
assert.equal(progress.value, 72.5);
assert.equal(output.textContent, '72%');
assert.equal(loading.firstElementChild.textContent, 'Выращиваем клёны');
await assert.rejects(loadingProgress('Назад', 72), /Неверный ход загрузки/);
await assert.rejects(loadingProgress('За пределами', 101), /Неверный ход загрузки/);
await assert.rejects(loadingProgress('Не число', NaN), /Неверный ход загрузки/);
await loadingProgress('Готово', 100);
finishLoading();
await loadingProgress('После завершения', 0);
assert.equal(progress.value, 100);
assert.equal(loading.firstElementChild.textContent, 'Готово');
console.log('loading progress checks ok');
