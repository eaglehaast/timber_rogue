import assert from 'node:assert/strict';
import * as THREE from 'three';
import {feedPercent,pressureTurn} from './src/mobile-saw.js';
import {markFallArea} from './src/mobile-sector.js';

const steps=new Set();
for(let y=250;y>=0;y--)steps.add(feedPercent(150,y));
assert.deepEqual([...steps],[0,10,20,30,40,50,60,70,80,90,100]);
assert.equal(feedPercent(200,200),20);
assert.equal(pressureTurn(0,1,0,.4,.02),0);

// Настоящая выборка древесины без загрузки картинок в Node.
globalThis.location={search:"?stand=engineering&ui=mobile"};
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const {TrunkVoxels,VOXEL}=await import('./src/trunk.js');
const center=new THREE.Vector3();
const shape={mid:center,reach:{x:.16,z:.16},radius:.16,stems:[{center:()=>center,extent:.16}],
  contains:(x,y,z)=>x*x+z*z<=.16**2};
function cut(bias){
  const wood=new TrunkVoxels(shape,.3,new THREE.MeshBasicMaterial());
  const origin=new THREE.Vector3(0,.15,.16),normal=new THREE.Vector3(0,1,0);
  const step=.002, length=.46;
  let angle=0;
  for(let i=0;i<80;i++){
    angle+=pressureTurn(angle,bias,step,length,VOXEL);
    const side=new THREE.Vector3(Math.cos(angle),0,-Math.sin(angle));
    const along=new THREE.Vector3(-Math.sin(angle),0,-Math.cos(angle));
    origin.addScaledVector(along,step);
    wood.carveSweep({origin,side,along,normal},-step-VOXEL,0,length,()=>true);
  }
  const removed=[0,0];
  for(let k=0;k<wood.m;k++)for(let i=0;i<wood.n;i++){
    if(shape.contains(wood.x(i),.15,wood.z(k))&&!wood.data[(7*wood.m+k)*wood.n+i])
      removed[Number(wood.x(i)>0)]++;
  }
  return removed;
}
const left=cut(-1),middle=cut(0),right=cut(1);
assert.equal(middle[0],middle[1]);
assert.ok(left[0]>left[1]);
assert.deepEqual(left,right.reverse());

const house=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial());
const group=new THREE.Group();
group.add(new THREE.Mesh(),new THREE.Line(),new THREE.Line(new THREE.BufferGeometry().setFromPoints([center,new THREE.Vector3(1,0,0)])));
const mark=markFallArea(group,[{kind:'house',object:house}]);
const shader={...THREE.ShaderLib.lambert,uniforms:{}};
house.material.onBeforeCompile(shader);
assert.match(shader.fragmentShader,/deltaXZ/);
const forecast={dir:new THREE.Vector3(0,0,-1),reach:8,half:.35};
mark(true,{base:center},forecast);
assert.equal(shader.uniforms.fallRadius.value,8);
mark(false,{base:center},forecast);
assert.equal(shader.uniforms.fallRadius.value,0);
console.log('Подача, выборка древесины и сектор проверены.',left,middle);
