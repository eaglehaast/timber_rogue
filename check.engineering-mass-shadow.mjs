import assert from 'node:assert/strict';
import * as THREE from 'three';
import { engineeringMassShadow } from './src/engineering-mass-shadow.js';

globalThis.document = { createElement: () => ({ getContext: () => ({
  createRadialGradient: () => ({ addColorStop() {} }),
  fillRect() {},
}) }) };
const scene = new THREE.Scene(), shadow = engineeringMassShadow(scene);
const mesh = scene.getObjectByName('engineering-mass-shadow');
const tree = { com: new THREE.Vector3(0, 5, 0), upper: new THREE.Group(),
  root: new THREE.Group(), base: new THREE.Vector3(3, 0, 4) };
shadow.update(tree);
assert.deepEqual(mesh.position.toArray(), [3, .012, 4]);
assert.equal(mesh.scale.x, mesh.scale.z);
tree.com.x = .5;
shadow.update(tree);
assert.ok(mesh.position.x > 3);
assert.ok(mesh.scale.x > mesh.scale.z);
const before = mesh.position.clone();
shadow.update(tree);
assert.deepEqual(mesh.position.toArray(), before.toArray());
tree.com.x = .2;
shadow.update(tree);
assert.ok(mesh.position.x < before.x);
tree.com.x = 0;
tree.upper.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -.1);
shadow.update(tree);
assert.ok(mesh.position.x > 3);
tree.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
shadow.update(tree);
assert.ok(mesh.position.z < 4);
shadow.hide();
assert.equal(mesh.visible, false);
shadow.update(tree);
assert.equal(mesh.visible, true);
console.log('Индикатор массы: симметрия, изменение массы, наклон, поворот и повторный сброс проверены.');
