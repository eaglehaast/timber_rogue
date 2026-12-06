import assert from 'node:assert/strict';
import { engineeringStartAction, engineeringDragAction } from './src/engineering-input.js';

const start = overrides => engineeringStartAction({ working: true, point: false, selected: false, inZone: false, wood: false, ...overrides });
assert.equal(start({ point: true, inZone: true }), 'select');
assert.equal(start({ point: true, selected: true }), 'pending');
assert.equal(start({ inZone: true, wood: true }), 'pending');
assert.equal(start({ wood: true }), 'orbit');
assert.equal(start({}), 'ignore');
assert.equal(start({ working: false, point: true }), 'select');
assert.equal(start({ working: false }), 'look');
assert.equal(engineeringDragAction(5, 0, true), 'pending');
assert.equal(engineeringDragAction(6, 0, true), 'orbit');
assert.equal(engineeringDragAction(0, -6, true), 'tilt');
assert.equal(engineeringDragAction(6, 0, false), 'tilt');
