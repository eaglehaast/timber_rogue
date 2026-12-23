import assert from 'node:assert/strict';
import * as T from 'three';

globalThis.location={search:'?stand=engineering&ui=mobile'};
T.TextureLoader.prototype.load=()=>new T.Texture();
const { yardTargets }=await import('./src/yard-targets.js');

const v=(x,y,z)=>new T.Vector3(x,y,z);
const camera=new T.PerspectiveCamera(70,390/640,.01,100);
camera.position.set(0,1.6,0);
camera.updateMatrixWorld();
const point=world=>({point:{world,y:world.y,stemIndex:0}});
const boxes=[];
const yard=yardTargets((_,o)=>o.nodes,boxes,()=>true);
for(const fallen of [false,true]){
  const mesh=new T.Mesh(new T.CylinderGeometry(.15,.15,4,24));
  mesh.position.set(.09,2,-.5);
  if(fallen){
    mesh.rotation.z=Math.PI/2;
    mesh.position.set(0,.15,-.55);
    camera.lookAt(0,.15,-.55);
  }
  camera.updateMatrixWorld();
  const node=point(fallen?v(1.7,.15,-.55):v(.09,1.1,-.5));
  const tree={base:v(0,0,0),stumps:[],shape:{radius:.15,stems:[{center:()=>v(.09,0,-.5)}]},standing:1,world:{bodies:[]},nodes:[]};
  const body={asleep:true,capsules:[{A:v(-2,.15,-.55),B:v(2,.15,-.55),r:.15}],logs:[{group:mesh}],nodes:[node],wood:{kind:'log',mass:5}};
  if(fallen) tree.world.bodies.push(body);
  else Object.assign(tree,{voxels:{group:mesh},nodes:[node]});
  const scan=()=>yard.scan({trees:[tree],held:0},camera,390,640);
  const [target]=scan();
  assert.ok(target,fallen?'лежачее':'стоящее');
  assert.equal(target.node,node);
  const p=new T.Vector2(target.x/195-1,1-target.y/320);
  assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<1);
  const ray=new T.Raycaster();
  ray.setFromCamera(p,camera);
  assert.ok(ray.intersectObject(mesh).length);
  if(fallen){
    body.position=v(0,.15,-.55);
    body.reach=2.15;
    camera.lookAt(0,.15,-.55);
    assert.equal(yard.scan({trees:[tree],held:2},camera,390,640)[0]?.body,body);
    camera.position.z=12;
    camera.lookAt(0,.15,-.55);
    assert.equal(yard.scan({trees:[tree],held:2},camera,390,640).length,0);
    camera.position.z=0;
    camera.lookAt(0,.15,-.55);
    camera.updateMatrixWorld();
  }
  boxes.push(new T.Box3(v(-3,-1,-.25),v(3,4,-.2)));
  assert.equal(scan().length,0);
  boxes.pop();
  camera.lookAt(0,1.6,1);
  camera.updateMatrixWorld();
  assert.equal(scan().length,0);
}
