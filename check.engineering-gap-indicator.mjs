import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { gapIndicator, makeGapArrows } = await import('./src/engineering-bench.js');

let left={state:'neutral',pulse:0}, right={state:'neutral',pulse:0};
left=gapIndicator({change:.0044},left,0);
right=gapIndicator({change:-.0016},right,0);
assert.deepEqual(left,{state:'opening',pulse:.4,label:'+4 мм'});
assert.deepEqual(right,{state:'compression',pulse:.4,label:'−2 мм'});
left=gapIndicator({change:.0046},left,.1);
assert.equal(left.label,'+5 мм');
assert.ok(Math.abs(left.pulse-.3)<1e-12);
left=gapIndicator({change:.0041},left,.5);
assert.equal(left.pulse,0);
left=gapIndicator({change:.005},left,.1);
assert.equal(left.pulse,0);
left=gapIndicator({change:-.002},left,.1);
assert.equal(left.state,'compression');
assert.equal(left.pulse,.4);
right=gapIndicator({change:.003},right,.1);
assert.equal(right.state,'opening');
assert.equal(right.pulse,.4);
left=gapIndicator({change:.0009},left,.1);
assert.deepEqual(left,{state:'neutral',pulse:0,label:''});
left=gapIndicator(null,left,.1);
assert.deepEqual(left,{state:'neutral',pulse:0,label:''});
left=gapIndicator({change:-.001},left,.1);
assert.deepEqual(left,{state:'compression',pulse:.4,label:'−1 мм'});

const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(), root=new THREE.Group();
camera.position.z=2; camera.updateMatrixWorld();
const labels=[0,1].map(()=>({hidden:true,style:{},textContent:''}));
const arrows=makeGapArrows(scene,camera,labels), saw={q:new THREE.Quaternion()};
const samples=[{point:new THREE.Vector3(-.2,0,0),change:.004},{point:new THREE.Vector3(.2,0,0),change:-.002}];
arrows.update({root},saw,samples,true,0);
const meshes=scene.children[0].children;
assert.deepEqual(labels.map(label=>label.textContent),['+4 мм','−2 мм']);
assert.ok(labels.every(label=>!label.hidden));
for (const pair of [meshes.slice(0,2),meshes.slice(2,4)]) {
  const tips=pair.map(mesh=>mesh.geometry.attributes.position.getZ(8));
  assert.ok(Math.abs((tips[1]-tips[0])-.2)<1e-6);
}
arrows.update({root},saw,samples,true,.5);
assert.equal(meshes[0].material.color.getHex(),0x00ad4f);
assert.equal(meshes[2].material.color.getHex(),0xe5241a);
arrows.update({root},{q:saw.q},samples,true,.1);
assert.notEqual(meshes[0].material.color.getHex(),0x00ad4f);
arrows.update({root},saw,samples,false,.1);
assert.ok(labels.every(label=>label.hidden));
assert.equal(scene.children[0].visible,false);
arrows.update({root},saw,samples,true,.1);
assert.notEqual(meshes[0].material.color.getHex(),0x00ad4f);
console.log('Индикатор щели: стороны, знак, округление и переходы проверены.');
