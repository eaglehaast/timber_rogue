import assert from 'node:assert/strict';
import { mapleYardOptions } from './src/maple-yard-options.js';

assert.deepEqual(mapleYardOptions('', 'game'), {
  maples: '30',
  planting: 'library',
  canopy: 'grouped',
});
assert.deepEqual(mapleYardOptions('?seed=1', 'game'), {
  maples: '30',
  planting: 'library',
  canopy: 'grouped',
});
assert.deepEqual(mapleYardOptions('?stand=fly', 'fly'), {
  maples: null,
  planting: null,
  canopy: null,
});
assert.deepEqual(mapleYardOptions('?maples=18', 'game'), {
  maples: '18',
  planting: null,
  canopy: null,
});
assert.deepEqual(mapleYardOptions('?stand=fly&maples=30&planting=library&canopy=stock', 'fly'), {
  maples: '30',
  planting: 'library',
  canopy: 'stock',
});
console.log('Основной двор и явные параметры клёнов проверены');
