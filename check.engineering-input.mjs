import assert from 'node:assert/strict';
import { pointKeys, stepAngle } from './src/engineering-input.js';

assert.deepEqual(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(k => pointKeys[k]), ['up', 'left', 'down', 'right']);
assert.equal(pointKeys.Space, undefined);
assert.equal(pointKeys.Escape, undefined);
assert.deepEqual([-45,-30,0,30,45].map(a=>stepAngle(a,1)), [-30,0,30,45,45]);
assert.deepEqual([-45,-30,0,30,45].map(a=>stepAngle(a,-1)), [-45,-45,-30,0,30]);
assert.equal(stepAngle(11,-1),0);
