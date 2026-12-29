import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
const { makeGapArrows } = await import('./src/engineering-bench.js');

function element() {
  const attributes=new Map([['hidden','']]);
  return {style:{},attributes,textContent:'',setAttribute:(name,value)=>attributes.set(name,String(value)),
    removeAttribute:name=>attributes.delete(name)};
}
const labels=[element(),element()];
const paths=labels.map(()=>[element(),element()]), titles=labels.map(()=>element()), texts=labels.map(()=>element());
labels.forEach((label,i)=>{
  label.querySelectorAll=selector=>selector==='path'?paths[i]:[];
  label.querySelector=selector=>selector==='text'?titles[i]:texts[i];
});
const container={clientWidth:800,clientHeight:460,querySelectorAll:selector=>
  selector==='.eng-gap-indicator'?labels:[]};
const camera=new THREE.PerspectiveCamera(), root=new THREE.Group();
camera.position.z=2; camera.updateMatrixWorld();
const arrows=makeGapArrows(camera,container), saw={edge:new THREE.Vector3(),q:new THREE.Quaternion()};
const samples=[{point:new THREE.Vector3(-.2,0,0),change:.004},{point:new THREE.Vector3(.2,0,0),change:-.002}];
const tick=dt=>arrows.update({root},saw,samples,true,dt,.8);
tick(.35);
assert.deepEqual(titles.map(t=>t.textContent),['Расширение','Сжатие']);
assert.deepEqual(texts.map(t=>t.textContent),['+4 мм','−2 мм']);
assert.deepEqual(labels.map(l=>l.style.color),['#bee1bd','#f1b09c']);
assert.equal(labels[0].style.opacity,.5);
assert.ok(labels.every(l=>!l.attributes.has('hidden')));
assert.ok(+titles[0].attributes.get('x')<0 && +titles[1].attributes.get('x')>0);
const start=labels.map(l=>l.style.left);
samples[0].point.copy(samples[1].point);
samples[0].change=.0046;
tick(.35);
assert.deepEqual(labels.map(l=>l.style.left),start);
assert.equal(texts[0].textContent,'+5 мм');
assert.equal(labels[0].style.opacity,1);
assert.equal(paths[0][0].attributes.get('d'),'M13 -19h-19v-5');
samples[0].change=-.001;
samples[1].change=.0009;
tick(.25);
assert.equal(labels[0].style.opacity,.5);
tick(.25);
assert.ok(labels.every(l=>l.attributes.has('hidden')));
tick(.35);
assert.equal(titles[0].textContent,'Сжатие');
assert.equal(texts[0].textContent,'−1 мм');
assert.equal(labels[0].style.opacity,.5);
assert.ok(labels[1].attributes.has('hidden'));
samples[0]=null;
tick(.5);
assert.ok(labels.every(l=>l.attributes.has('hidden')));
samples[1].change=.003;
tick(.7);
assert.equal(labels[1].style.opacity,1);
arrows.update({root},saw,samples,false,.1);
assert.ok(labels.every(l=>l.attributes.has('hidden')));

// Даже при соседних волокнах обе скобки и подписи остаются по разные стороны.
for(const width of [280,320,390,800]) for(const turn of [0,Math.PI]) {
  container.clientWidth=width;
  saw.q.setFromAxisAngle(new THREE.Vector3(0,1,0),turn);
  saw.edge.x=.1;
  const pair=[.002,.003].map(change=>({change,point:new THREE.Vector3()}));
  arrows.update({root},saw,pair,true,.7,.12);
  const x=labels.map(l=>parseFloat(l.style.left));
  assert.ok((x[1]-x[0])*(turn ? -1 : 1)>=95.99);
  for(const [i,title] of titles.entries()) {
    const tx=x[i]+Number(title.attributes.get('x'));
    assert.ok(tx>=44 && tx<=width-44);
    assert.equal(title.textContent,'Расширение');
  }
  arrows.hide();
}
