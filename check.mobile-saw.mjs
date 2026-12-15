import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {effort,advanceFeed,pressureTurn} from './src/mobile-saw.js';
import {markFallArea} from './src/mobile-sector.js';

assert.deepEqual([-70,-36,0,30].map(dy=>effort(dy,2)),[0,1,2,3]);
assert.equal(effort(23,3),3);
assert.equal(effort(23,2),2);
const drive={feed:1,speed:0};
const first=advanceFeed(drive,.02);
assert.ok(first>0 && first<drive.speed && drive.speed<1);
drive.feed=.3;
const second=advanceFeed(drive,.02);
assert.ok(second>first && second<.3);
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
assert.match(shader.vertexShader,/fallXZ = cameraPosition\.xz \+ \(vec4\(mvPosition\.xyz,0\.\) \* viewMatrix\)\.xz/);
assert.match(shader.fragmentShader,/deltaXZ/);
assert.match(shader.fragmentShader,/if\(rangeXZ<fallRadius && dot\(deltaXZ,fallDirection\)>=fallCos\*rangeXZ\)/);
assert.match(shader.fragmentShader,/varying float fallY/);
assert.match(shader.fragmentShader,/float lower=1\.-smoothstep\(fallBaseY\+fallHeight\*\.15,fallBaseY\+fallHeight\*\.4,fallY\)/);
assert.match(shader.fragmentShader,/mix\(gl_FragColor\.rgb,vec3\(\.75,\.008,\.004\),\.2\*lower\)/);
const forecast={dir:new THREE.Vector3(0,0,-1),reach:8,half:.35};
mark(true,{base:center},forecast);
assert.equal(shader.uniforms.fallRadius.value,8);
mark(false,{base:center},forecast);
assert.equal(shader.uniforms.fallRadius.value,0);
const walking=readFileSync(new URL('./src/mobile-walk.js',import.meta.url),'utf8');
const mobile=readFileSync(new URL('./src/mobile-saw.js',import.meta.url),'utf8');
const css=readFileSync(new URL('./mobile-saw.css',import.meta.url),'utf8');
assert.match(walking,/deck\.prepend\(find\('ms-wood'\)\.cloneNode\(true\)\)/);
assert.match(walking,/toggle\('walking-mode',on\)/);
assert.match(css,/\.walking-mode \.deck \.ms-wood\s*\{\s*display:none\s*\}/);
assert.match(mobile,/<div class="ms-adjust">[\s\S]*?<svg class="ms-wood"/);
console.log('Подача, выборка древесины и сектор проверены.',left,middle);

const {Chips}=await import('./src/chips.js');
const chips=new Chips();
chips.spray(center,new THREE.Vector3(1,0,0),.0001,.2);
for(let i=1;i<=10;i++){
  chips.step(.02,()=>-1);
  assert.ok(Math.abs(chips.count-30*i)<=1);
}
chips.clear();
chips.step(.1,()=>-1);
assert.equal(chips.count,0);
