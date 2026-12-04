import assert from 'node:assert/strict';
import { fitTreePlots } from './src/route.js';

const [tree] = fitTreePlots([{ x: 0, z: 0, r: 0.1 }], () => false, (x, z) => x === 0 && z === 0);
assert.notDeepEqual(tree, { x: 0, z: 0, r: 0.1 });
assert.equal(tree.r, 0.1);
assert.equal(tree.x === 0 && tree.z === 0, false);
console.log('Дерево сдвигается со свободной дорожки, если исходное место занято зданием');
