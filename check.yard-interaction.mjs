import assert from 'node:assert/strict';
import * as T from 'three';
import { Body, rayHit } from './src/bodies.js';
import { makeAxis } from './src/axis.js';
import { yardMarks } from './src/yard-marks.js';

globalThis.location={search:'?stand=engineering&ui=mobile'};
T.TextureLoader.prototype.load=()=>new T.Texture();
const { PICK_RANGE }=await import('./src/wood-handling.js');
const { woodAction, yardTargets }=await import('./src/yard-targets.js');

const v=(x,y,z)=>new T.Vector3(x,y,z);
const camera=new T.PerspectiveCamera(70,390/640,.01,100);
camera.position.set(0,1.6,0);
camera.updateMatrixWorld();
const point=world=>({point:{world,y:world.y}});
const tree=(x,z)=>({root:new T.Group(),base:v(x,0,z),shape:{radius:.15},standing:1,world:{bodies:[]},
  nodes:[point(v(x,1.1,z))],mass:180});
const near=tree(1,-3), center=tree(0,-8), behind=tree(0,-11), back=tree(0,2);
const state={trees:[near,center,behind,back],held:0};
const boxes=[];
const yard=yardTargets((_,object)=>object.nodes,boxes,(body,at)=>
  rayHit(body,camera.position.clone().sub(near.base),at.clone().sub(camera.position).normalize(),PICK_RANGE));
const scan=()=>yard.scan(state,camera,390,640);
assert.deepEqual(scan().map(t=>t.tree),[center,near],'взгляд важнее расстояния, за спиной и за стволом меток нет');
boxes.push(new T.Box3(v(-.4,0,-5),v(.4,3,-4)));
assert.deepEqual(scan().map(t=>t.tree),[near],'дом закрывает дальний клён');
state.held=2;
assert.deepEqual(scan(),[],'стоящее дерево забирать нельзя');
boxes.pop();
near.nodes=[];near.standing=0;near.stumps=[.1];near.done=true;
yard.reset();

function log(x, length, mass, branch=false) {
  const a=v(-length/2,0,0), b=v(length/2,0,0);
  const axis=makeAxis([a,b],()=>.1,{level:branch?1:0});
  const mesh=new T.Mesh(new T.BoxGeometry(length,.2,.2));
  const body=new Body(new T.Group(),{mass, inertia:new T.Matrix3(),position:v(x,.15,-2).sub(near.base),
    quaternion:new T.Quaternion(),capsules:[{a,b,r:.1}]});
  body.limb={parts:[{axis,from:0,to:length}],weight:{mass},meshes:[mesh]};
  body.nodes=[];
  body.park();
  mesh.position.copy(body.position).add(near.base);
  return body;
}

state.trees=[near];
camera.lookAt(0,.15,-2);
camera.updateMatrixWorld();
const light=log(-.45,.9,18), heavy=log(1,2,84);
near.world.bodies=[light,heavy];
const targets=scan();
assert.deepEqual(targets.map(t=>t.type).sort(),['hand','hand']);
assert.ok(Math.abs(targets[0].x-targets[1].x)>30,'обе стороны пропила различимы');
assert.equal(woodAction(light.wood),'Тащить','короткая древесина без места пропила доступна перетаскиванию');
assert.equal(woodAction(heavy.wood),'Тащить','84 кг не являются пределом ручного перемещения');
for(const [piece,action] of [[log(0,1,40),'Катить'],[log(0,2,36,true),'Тащить']]) {
  near.world.bodies=[piece];
  assert.equal(scan()[0].type,'hand');
  assert.equal(woodAction(piece.wood),action);
}
near.world.bodies=[log(4.3,8,160)];
assert.equal(scan().length,1,'доступен ближний конец длинного ствола');
near.world.bodies=[log(7,1,15)];
assert.equal(scan().length,0);
near.world.bodies=[light,heavy];
state.grasp={body:light};
assert.equal(scan().length,0);
state.grasp=null;
state.held=0;
heavy.nodes=[point(v(.12,.25,-2)),point(v(.8,.25,-2))];
heavy.wake();
assert.equal(scan().length,0,'движущаяся древесина и части без точек не предлагаются для пиления');
heavy.park();
const fallen=scan();
assert.equal(fallen.length,1);
assert.equal(fallen[0].node,heavy.nodes[0]);

// Настоящее пересечение с корой, без браузера имитируем лишь холст для подписей.
globalThis.window={devicePixelRatio:2};
globalThis.document={createElement:()=>({getContext:()=>new Proxy({},{get:()=>()=>{}})})};
const scene=new T.Scene(), overlay=yardMarks(scene,{append(){}},{clientWidth:390,clientHeight:640});
overlay.paint(fallen);
scene.updateMatrixWorld();
const {left,top}=fallen[0].label;
assert.equal(overlay.pick(left+25,top+14,camera),fallen[0]);
const hit=v(.8,.15,-2).project(camera);
assert.equal(overlay.pick((1+hit.x)*195,(1-hit.y)*320,camera).node,heavy.nodes[1],'касание дальнего конца выбирает его точку');
overlay.clear();
assert.equal(overlay.pick(left+25,top+14,camera),undefined);
console.log('Выбор дерева, разделка, касание подписи и коры, доступность и масса древесины проверены.');
