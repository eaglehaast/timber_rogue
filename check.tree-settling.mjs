import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Body, World } from './src/bodies.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const root = new THREE.Group();
const world = new World(root, () => 0, (_, __, normal) => normal.set(0, 1, 0));
const capsule = (name, a, b) => ({ a, b, r: 0.1, src: name });
const body = new Body(new THREE.Group(), {
  mass: 10,
  inertia: new THREE.Matrix3().set(0.6, 0, 0, 0, 6, 0, 0, 0, 6),
  position: v(0, 0.9, 0),
  quaternion: new THREE.Quaternion(),
  capsules: [
    capsule('stem', v(-1.3, 0, 0), v(1.3, 0, 0)),
    capsule('left', v(-1, 0, 0), v(-1, -0.8, 0)),
    capsule('right', v(1, 0, 0), v(1, -0.8, 0)),
    capsule('middle', v(0.35, 0, 0), v(0.35, -0.6, 0)),
    capsule('top', v(0, 0, 0), v(0, 0.3, 0)),
  ],
});
world.add(body);
body.fixedPose = true;
body.park();

function cut(name) {
  const before = body.position.clone(), rotation = body.quaternion.clone();
  body.capsules = body.capsules.filter(c => c.src !== name);
  body.fixedPose = false;
  body.lockOnSleep = true;
  body.wake();
  for (let i = 0; i < 1800 && !body.asleep; i++) world.step(1 / 60);
  assert.ok(body.asleep && body.fixedPose, `${name}: движение завершилось естественным сном`);
  assert.equal(body.velocity.length(), 0);
  assert.equal(body.spin.length(), 0);
  return { distance: body.position.distanceTo(before), angle: rotation.angleTo(body.quaternion) };
}

const nonSupport = cut('top');
assert.ok(nonSupport.distance < 0.01 && nonSupport.angle < 0.01, 'удаление неопорной ветви не сдвигает устойчивое дерево');
const first = cut('right');
assert.ok(first.distance > 0.05 && first.angle > 0.05 && body.position.y < 0.85, 'после первой опоры дерево осело');
const firstHeight = body.position.y;
const second = cut('middle');
assert.ok(second.distance > 0.05 && second.angle > 0.05 && body.position.y < firstHeight - 0.05,
  'после второй опоры дерево осело ниже');

const position = body.position.clone(), rotation = body.quaternion.clone();
body.wake();
assert.ok(body.asleep, 'случайное пробуждение не снимает фиксацию');
const ball = new Body(new THREE.Group(), {
  mass: 1,
  inertia: new THREE.Matrix3().identity(),
  position: body.position.clone().add(v(0, 0.1, 0)),
  quaternion: new THREE.Quaternion(),
  capsules: [capsule('ball', v(0, 0, 0), v(0, 0, 0))],
});
ball.velocity.set(0.2, 0, 0);
world.add(ball);
for (let i = 0; i < 600; i++) world.step(1 / 60);
assert.ok(body.asleep && body.fixedPose, 'контакт не разбудил фиксированное тело');
assert.ok(body.position.equals(position) && body.quaternion.equals(rotation), 'после остановки нет дрожания и вращения');

const again = cut('left');
assert.ok(again.distance > 0.05, 'следующий пропил явно запускает новый цикл');

const groupWorld = new World(new THREE.Group(), () => 0, (_, __, normal) => normal.set(0, 1, 0));
const group = new Set();
const makePiece = y => {
  const piece = new Body(new THREE.Group(), {
    mass: 1,
    inertia: new THREE.Matrix3().identity(),
    position: v(0, y, 0),
    quaternion: new THREE.Quaternion(),
    capsules: [capsule('piece', v(0, 0, 0), v(0, 0, 0))],
  });
  piece.lockOnSleep = true;
  piece.settlingGroup = group;
  group.add(piece);
  groupWorld.add(piece);
  return piece;
};
const resting = makePiece(.1), falling = makePiece(4);
for (let i = 0; i < 40; i++) groupWorld.step(1 / 60);
assert.ok(!resting.asleep && !resting.fixedPose && !falling.asleep,
  'тело не фиксируется, пока отделённая древесина ещё падает');
for (let i = 0; i < 1800 && (!resting.asleep || !falling.asleep); i++) groupWorld.step(1 / 60);
assert.ok(resting.asleep && resting.fixedPose && falling.asleep && falling.fixedPose,
  'затронутые тела вместе достигают сна');
console.log('Неопорная ветвь, последовательные опоры, сон и повторный запуск проверены.');
