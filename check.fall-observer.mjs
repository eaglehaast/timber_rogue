import assert from 'node:assert/strict';
import { createFallObserver, playerSquashed } from './src/fall-observer.js';
import { makeFallView } from './src/fall-view.js';
import * as THREE from 'three';

const a = {}, b = {}, events = [];
const observer = createFallObserver({
  begin: tree => events.push(['begin', tree]),
  end: () => events.push(['end']),
});
observer.start(a);
observer.start(a);
observer.start(b);
observer.land(b, 10);
observer.update(2000);
assert.equal(observer.tree, a);
assert.deepEqual(events, [['begin', a]]);

observer.hold(a);
assert.equal(observer.active, false);
observer.update(100000);
assert.deepEqual(events, [['begin', a], ['end']]);
observer.resume(a);
assert.equal(observer.tree, a);
observer.start(b);
observer.land(a, 200000);
observer.update(200999);
assert.equal(observer.active, true);
observer.update(201000);
assert.equal(observer.tree, b);
assert.deepEqual(events, [['begin', a], ['end'], ['begin', a], ['begin', b]]);

observer.resume(a);
assert.equal(observer.tree, b);
observer.clear();
assert.equal(observer.active, false);
assert.deepEqual(events.at(-1), ['end']);
observer.start(a);
observer.hold(a);
observer.start(b);
observer.resume(a);
assert.equal(observer.tree, a, 'возобновившееся дерево не теряется при падении опоры');
observer.land(b, 300000);
assert.equal(observer.tree, a);
observer.clear();
assert.equal(playerSquashed('game', true, 1, 10, 0), false);
assert.equal(playerSquashed('fall', true, 1, 10, 0), true);
assert.equal(playerSquashed('fall', true, 1, 10, 2), false);

for (const aspect of [800 / 460, 460 / 800]) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, aspect, 0.1, 400);
  const pivot = new THREE.Group(), upper = new THREE.Mesh(new THREE.BoxGeometry(2, 10, 2), new THREE.MeshBasicMaterial());
  upper.position.y = 5;
  pivot.add(upper);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 40, 100), new THREE.MeshBasicMaterial());
  wall.position.x = -3;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial());
  sprite.position.set(-5, 6, 0);
  scene.add(pivot, wall, sprite);
  scene.updateMatrixWorld(true);
  const tree = { upper, fall: { pivot, u: new THREE.Vector3(0, 0, 1) } };
  const view = makeFallView(camera, () => 0, () => [wall, sprite]);
  view.start(tree);
  view.frame();
  assert.ok(camera.position.x > 0, 'постройка закрывает противоположную сторону');
  for (const angle of [0, Math.PI / 2]) {
    pivot.rotation.x = angle;
    scene.updateMatrixWorld(true);
    view.frame();
    camera.updateMatrixWorld(true);
    for (const x of [-1, 1]) for (const y of [-5, 5]) for (const z of [-1, 1]) {
      const point = upper.localToWorld(new THREE.Vector3(x, y, z)).project(camera);
      assert.ok(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1, 'дерево помещается в кадр');
    }
  }
  camera.aspect = 1 / aspect;
  camera.updateProjectionMatrix();
  view.frame();
  camera.updateMatrixWorld(true);
  const top = upper.localToWorld(new THREE.Vector3(0, 5, 0)).project(camera);
  assert.ok(Math.abs(top.x) <= 1 && Math.abs(top.y) <= 1, 'дерево остаётся в кадре при повороте экрана');
  for (const direction of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)]) {
    pivot.quaternion.identity();
    tree.fall.u.copy(direction);
    scene.updateMatrixWorld(true);
    view.start(tree);
    pivot.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0).cross(direction), Math.PI / 2);
    scene.updateMatrixWorld(true);
    view.frame();
    camera.updateMatrixWorld(true);
    for (const y of [-5, 5]) {
      const point = upper.localToWorld(new THREE.Vector3(0, y, 0)).project(camera);
      assert.ok(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1, 'дерево остаётся в кадре при другом направлении падения');
    }
  }
}
console.log('Камера падения: начало, зависание, продолжение и возвращение проверены');
