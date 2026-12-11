import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { gapIndicator, makeGapArrows, separateGapIndicators } = await import('./src/engineering-bench.js');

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

function element() {
  const attributes=new Map([['hidden','']]);
  return {style:{},attributes,textContent:'',setAttribute:(name,value)=>attributes.set(name,String(value)),
    removeAttribute:name=>attributes.delete(name)};
}
const labels=[element(),element()], lines=[element(),element()];
const paths=labels.map(()=>[element(),element()]), texts=labels.map(()=>element());
labels.forEach((label,i)=>{
  label.querySelectorAll=selector=>selector==='path'?paths[i]:[];
  label.querySelector=selector=>selector==='text'?texts[i]:null;
});
const container={clientWidth:800,clientHeight:460,querySelectorAll:selector=>
  selector==='.eng-gap-indicator'?labels:selector==='.eng-gap-lines line'?lines:[]};
const camera=new THREE.PerspectiveCamera(), root=new THREE.Group();
camera.position.z=2; camera.updateMatrixWorld();
const arrows=makeGapArrows(camera,container), saw={q:new THREE.Quaternion()};
const samples=[{point:new THREE.Vector3(-.2,0,0),change:.004},{point:new THREE.Vector3(.2,0,0),change:-.002}];
arrows.update({root},saw,samples,true,0);
assert.deepEqual(texts.map(text=>text.textContent),['+4 мм','−2 мм']);
assert.ok(labels.every(label=>!label.attributes.has('hidden')));
assert.deepEqual(paths[0].map(path=>path.attributes.get('fill')),['#58BF83','#58BF83']);
assert.deepEqual(paths[1].map(path=>path.attributes.get('fill')),['#ED6553','#ED6553']);
assert.deepEqual(texts.map(text=>text.attributes.get('fill')),['#276A46','#AD3D30']);
assert.equal(paths[0][0].attributes.get('transform'),'rotate(180 40 30)');
assert.equal(paths[0][1].attributes.get('transform'),'translate(0 152) scale(1 -1) rotate(180 40 30)');
assert.equal(paths[1][0].attributes.get('transform'),'');
assert.equal(paths[1][1].attributes.get('transform'),'translate(0 152) scale(1 -1)');
arrows.update({root},saw,samples,true,.5);
assert.equal(labels[0].style.filter,'brightness(1)');
assert.equal(labels[1].style.filter,'brightness(1)');
arrows.update({root},{q:saw.q},samples,true,.1);
assert.equal(labels[0].style.filter,'brightness(1.25)');
arrows.update({root},saw,samples,false,.1);
assert.ok(labels.every(label=>label.attributes.has('hidden')));
assert.ok(lines.every(line=>line.attributes.has('hidden')));
arrows.update({root},saw,samples,true,.1);
assert.equal(labels[0].style.filter,'brightness(1.25)');
assert.deepEqual(separateGapIndicators([{x:0,y:0},{x:0,y:0}],80,152),[{x:-40,y:0},{x:40,y:0}]);
assert.deepEqual(separateGapIndicators([{x:0,y:0},{x:10,y:150}],80,152),[{x:0,y:-1},{x:10,y:151}]);
assert.deepEqual(separateGapIndicators([{x:10,y:150},{x:0,y:0}],80,152),[{x:10,y:151},{x:0,y:-1}]);
assert.deepEqual(separateGapIndicators([{x:0,y:0},{x:80,y:0}],80,152),[{x:0,y:0},{x:80,y:0}]);
assert.deepEqual(separateGapIndicators([null,{x:10,y:0}],80,152),[null,{x:10,y:0}]);
samples[1].point.copy(samples[0].point);
arrows.update({root},saw,samples,true,.1);
assert.ok(lines.every(line=>!line.attributes.has('hidden')));
assert.ok(Math.abs(parseFloat(labels[1].style.left)-parseFloat(labels[0].style.left))>=80);
assert.equal(lines[0].attributes.get('x1'),lines[1].attributes.get('x1'));
arrows.update({root},saw,[samples[0],null],true,.1);
assert.ok(lines.every(line=>line.attributes.has('hidden')));
assert.ok(labels[1].attributes.has('hidden'));
console.log('Индикатор щели: стороны, знак, округление и переходы проверены.');
