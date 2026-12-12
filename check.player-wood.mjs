import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Body, World } from './src/bodies.js';
import { blocksPlayerWood, limbPlayerWood, setPlayerWood, voxelPlayerWood } from './src/player-wood.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const root = new THREE.Group();
root.position.set(10, 0, 3);
const world = new World(root, () => 0, (_, __, n) => n.set(0, 1, 0));
const tree = { root, world };
const capsule = (a, b, r) => ({ a, b, r });
const stem = capsule(v(-2, .1, 0), v(2, .1, 0), .1);
const branch = capsule(v(0, .1, 0), v(0, .1, 2), .05);
const twig = capsule(v(0, .1, 0), v(0, .1, -2), .049);
const limb = { shape: [stem, branch, twig] };
const wood = limbPlayerWood(limb, new THREE.Matrix4(), v(0, 0, 0));
assert.equal(wood.length, 2, 'порог 10 см по диаметру; мелкая ветвь не учитывается');
const body = new Body(new THREE.Group(), {
  mass: 1, inertia: new THREE.Matrix3().identity(), position: v(0, 0, 0),
  quaternion: new THREE.Quaternion(), capsules: [stem, branch, twig],
});
setPlayerWood(body, wood);
world.add(body);
const blocked = (from, to, height = 1.7) => blocksPlayerWood([tree], from, to, height, .35);
assert.ok(blocked(v(11, 0, .5), v(11, 0, 2.7)), 'ствол останавливает шаг');
assert.ok(blocked(v(8.5, 0, 4), v(9.7, 0, 4)), 'крупная ветвь останавливает шаг');
assert.equal(blocked(v(11.9, 0, .5), v(12.6, 0, 2.7)), false, 'можно пройти сбоку за торцом');
assert.equal(blocked(v(8.5, 0, 2), v(9.7, 0, 2)), false, 'мелкая ветвь не мешает');
assert.equal(blocked(v(11, 2, .5), v(11, 2, 2.7)), false, 'можно пройти над древесиной');
body.position.set(0, 3, 0);
body.place();
assert.equal(blocked(v(11, 0, .5), v(11, 0, 2.7)), false, 'можно пройти под поднятой древесиной');
body.position.set(3, 0, 0);
body.quaternion.setFromAxisAngle(v(0, 1, 0), Math.PI / 2);
body.place();
assert.equal(blocked(v(11, 0, .5), v(11, 0, 2.7)), false, 'старое положение не препятствует');
assert.ok(blocked(v(12, 0, 3.8), v(12.7, 0, 3.8)), 'положение после перемещения и поворота учитывается');
world.remove(body);
assert.equal(blocked(v(12, 0, 3.8), v(12.7, 0, 3.8)), false, 'после удаления или взятия тела препятствия нет');
world.add(body);
assert.ok(blocked(v(12, 0, 3.8), v(12.7, 0, 3.8)), 'после отпускания препятствие возвращается');

const piece = new Body(new THREE.Group(), {
  mass: 1, inertia: new THREE.Matrix3().identity(), position: v(0, 0, 0),
  quaternion: new THREE.Quaternion(), capsules: [capsule(v(0, 0, 0), v(0, 0, 0), .03), capsule(v(.08, 0, .08), v(.08, 0, .08), .03)],
});
assert.equal(voxelPlayerWood(piece).length, 2, 'крупный кусок из мелких шаров не исчезает из столкновений');
piece.capsules.pop();
assert.equal(voxelPlayerWood(piece).length, 0, 'маленький обрубок не препятствует');
console.log('Столкновения игрока с древесиной проверены');
