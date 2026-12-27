import assert from 'node:assert/strict';
import { Group, BoxGeometry, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { yardFallView } from './src/yard-fall-view.js';

const eye = new Vector3(8, 1.7, -3);
const camera = new PerspectiveCamera(55, 1, .07, 200);
function firstPerson() {
  camera.position.copy(eye);
  camera.rotation.set(-.16, .7, 0, 'YXZ');
}
for (const aspect of [.5, 1.78]) {
  const pivot = new Group(), upper = new Group();
  pivot.position.set(7, 1, -5);
  pivot.add(upper);
  const wood = new Mesh(new BoxGeometry(4, 10, 4));
  wood.position.y = 5;
  upper.add(wood);
  const fall = { pivot, u:new Vector3(0, 0, -1), angle:0 };
  const round = { fall, upper, standing:1 };
  const neighbor = new Mesh(new BoxGeometry(6, 12, 6));
  neighbor.position.set(12, 6, -5);
  const view = yardFallView({round, trees:[round,{upper:neighbor, standing:1}]}, eye);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  firstPerson();
  const rotation = camera.quaternion.clone();
  for (let i=0; i<=60; i++) {
    firstPerson();
    pivot.rotation.x = -(fall.angle = Math.PI * i / 120);
    assert.ok(view.frame(camera, .05, aspect), 'длительность показа задаёт само падение');
    assert.ok(camera.position.y > 6 && camera.position.x < 7, 'камера сверху, со свободной стороны');
    camera.updateMatrixWorld();
    for (const height of [0,10]) {
      const p = pivot.localToWorld(new Vector3(0,height,0)).project(camera);
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z)) < 1, 'комель и верхушка в кадре');
    }
  }
  view.land();
  round.fall = null; // второй ствол остался стоять
  let distance = camera.position.distanceTo(eye);
  for (let i=0; i<15; i++) {
    firstPerson();
    const active = view.frame(camera, .05, aspect);
    assert.equal(active, i<14);
    const next = camera.position.distanceTo(eye);
    assert.ok(next <= distance + 1e-6 && distance-next < 4, 'плавный возврат');
    distance = next;
  }
  assert.ok(camera.position.equals(eye) && camera.quaternion.equals(rotation));
}
console.log('Верхний ракурс, препятствие, ориентация экрана и возврат к игроку проверены.');

// Падение к восточному забору. Сравниваем долю рисунка в кадре с исходным видом.
for (const aspect of [.56,1.78]) {
  const pictures = new Group();
  const garden = new Mesh(new BoxGeometry(.01,8,24,1,5,20));
  garden.position.set(32,4,0);
  pictures.add(garden);
  function exposure(scenery) {
    const pivot = new Group(), upper = new Group();
    pivot.position.set(14,1,0);
    pivot.add(upper);
    const wood = new Mesh(new BoxGeometry(6,12,6));
    wood.position.y = 6;
    upper.add(wood);
    const fall = {pivot,u:new Vector3(1,0,0),angle:0};
    const round = {fall,upper};
    const view = yardFallView({round,trees:[round]},eye,scenery);
    const cam = new PerspectiveCamera(40,aspect,.07,150);
    let seen=0;
    for(let i=0;i<=30;i++){
      pivot.rotation.z = -(fall.angle = Math.PI*i/60);
      view.frame(cam,.05,aspect);
      cam.updateMatrixWorld();
      for(const y of [0,12]){
        const p = pivot.localToWorld(new Vector3(0,y,0)).project(cam);
        assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1);
      }
      for(let z=-12;z<=12;z++) for(let y=0;y<=8;y++){
        const p=new Vector3(32,y,z).project(cam);
        if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1) seen++;
      }
    }
    return seen;
  }
  const before=exposure(), after=exposure(pictures);
  console.log({aspect,before,after});
  assert.ok(after<before);
}
