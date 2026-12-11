import assert from 'node:assert/strict';
import * as THREE from 'three';
import { enterFirstPerson, updateCleanupVisibility, updateStandView } from './src/stand-view.js';

const calls = [];
const bench = { tick: (dt) => calls.push(['bench', dt]) };
const orbit = (dt) => calls.push(['overview', dt]);
const dt = 1 / 60;

updateStandView({ active: false }, bench, orbit, dt);
assert.deepEqual(calls, [['overview', dt]], 'пока игра не активна, обзор остаётся владельцем камеры');

calls.length = 0;
updateStandView({ active: true }, bench, orbit, dt);
assert.deepEqual(calls, [['bench', dt]], 'при активной игре работает стенд, внешний облёт выключен');

calls.length = 0;
updateStandView({ active: true }, null, orbit, dt);
assert.deepEqual(calls, [], 'обычная активная игра не включает внешний облёт');

const transition = [];
const enter = (...args) => transition.push(['enter', ...args]);
const look = (...args) => transition.push(['look', ...args]);
const fallenTreePosition = { x: 1, z: 2 };
enterFirstPerson(enter, look, fallenTreePosition, 0.7, false, false, true);
assert.deepEqual(transition, [
  ['enter', fallenTreePosition, 0.7, false, false],
  ['look', 0, 0.85],
], 'ручный выбор сначала входит в игру у дерева, затем смотрит на него');

transition.length = 0;
const woodyardPosition = { x: 5, z: 6 };
enterFirstPerson(enter, look, woodyardPosition, -0.4, false, false, false);
assert.deepEqual(transition, [['enter', woodyardPosition, -0.4, false, false]],
  'автоматическая и поздняя уборка входят в игру, не оставляя внешний облёт активным');

const cleanupButton = { hidden: true };
let hasFallenWood = true;
updateCleanupVisibility(cleanupButton, () => hasFallenWood);
assert.equal(cleanupButton.hidden, false, 'кнопка видна при подходящей древесине');
hasFallenWood = false;
updateCleanupVisibility(cleanupButton, () => hasFallenWood);
assert.equal(cleanupButton.hidden, true, 'кнопка скрывается после уборки последней древесины');

class Element {
  constructor() {
    this.hidden = false;
    this.dataset = {};
    this.style = {};
    this.classList = { add() {}, remove() {} };
  }
  addEventListener() {}
  querySelectorAll() { return []; }
  querySelector() { return null; }
  setAttribute() {}
  removeAttribute() {}
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  blur() {}
}
const elements = new Map();
const getElement = (id) => {
  if (!elements.has(id)) elements.set(id, new Element());
  return elements.get(id);
};
const canvasContext = {
  createRadialGradient: () => ({ addColorStop() {} }),
  fillRect() {},
};
globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = {
  hidden: false,
  createElementNS: () => new Element(),
  createElement: () => Object.assign(new Element(), { width: 0, height: 0, getContext: () => canvasContext }),
  getElementById: getElement,
  addEventListener() {},
};
globalThis.addEventListener = () => {};
const { engineeringBench } = await import('./src/engineering-bench.js');
let hasWood = true, cleanCalls = 0;
const game = {
  probe: () => ({ player: { crouch: false }, held: 2, grasp: null }),
  hasFallenWood: () => hasWood,
  cleanFallenWood() {
    cleanCalls++;
    hasWood = false;
    enterFirstPerson(enter, look, woodyardPosition, -0.4, false, false, false);
  },
};
const resumeAtTree = () => enterFirstPerson(enter, look, fallenTreePosition, 0.7, false, false, true);
const canvas = new Element();
canvas.clientWidth = 640;
canvas.clientHeight = 480;
engineeringBench({
  game, camera: new THREE.PerspectiveCamera(), canvas, scene: new THREE.Scene(),
  reset: async () => {}, obstacles: [], resumeAtTree,
});
getElement('eng-cleanup-manual').onclick();
assert.equal(cleanCalls, 0, 'ручной выбор не запускает автоматическую уборку');
assert.equal(getElement('eng-cleanup-choice').hidden, true);
assert.deepEqual(transition.slice(-2), [
  ['enter', fallenTreePosition, 0.7, false, false],
  ['look', 0, 0.85],
]);
hasWood = true;
getElement('eng-cleanup-choice').hidden = false;
getElement('eng-cleanup-tree').onclick();
assert.equal(cleanCalls, 1, 'кнопка автоматической уборки передаёт управление основной уборке');
assert.equal(getElement('eng-cleanup-all').hidden, true);
hasWood = true;
getElement('eng-cleanup-all').hidden = false;
getElement('eng-cleanup-all').onclick();
assert.equal(cleanCalls, 2, 'поздняя кнопка запускает ту же уборку');
assert.equal(getElement('eng-cleanup-all').hidden, true);
console.log('Переходы стенда: обзор и активная игра не управляют камерой одновременно.');
