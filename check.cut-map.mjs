import assert from 'node:assert/strict';
import {Vector3} from 'three';
globalThis.location={search:''};
globalThis.document={createElementNS:()=>({addEventListener(){},removeEventListener(){}})};
globalThis.matchMedia=()=>({matches:true});
const {makeAxis}=await import('./src/axis.js');
const {cutMap,cutLayout}=await import('./src/cut-map.js');
const axis=makeAxis([0,1,2].map(y=>new Vector3(0,y,0)),()=>.1,{});
axis.stem=0;
const part={axis,from:0,to:2},limb={parts:[part],root:()=>0,weight:{mass:10}},body={limb};
const station={kind:'branch',axis,limb,body,part};
const nodes=[.5,1,1.5].map(s=>({id:String(s),point:{s},row:s,station}));
const current=nodes[0], lengths=[{cm:50},{cm:150}], saved=new Map([['1',true]]);
nodes.push({...current,id:'other',station:{...station,body:{}}});
for(const id of ['a','b']){
  const child={parent:axis,attach:1};
  nodes.push({id,point:{s:0},row:0,station:{...station,axis:child}});
}
const {points}=cutLayout(nodes,current,lengths,saved);
assert.equal(points.length,5);
assert.equal(points[0].rx,101);
assert.ok(points.find(p=>p.node.id==='1').saved);
assert.equal(new Set(points.map(p=>p.rx+','+p.ry)).size,5);
const parts=new Map(),el={
  getBoundingClientRect:()=>({left:0,top:0,width:452,height:104}),setPointerCapture(){},
  querySelector(s){if(!parts.has(s))parts.set(s,{setAttribute(){}});return parts.get(s)}
};
let hit;
const map=cutMap(el,n=>hit=n);
map.show(nodes,current,lengths,saved);
map.update(52);
assert.equal(parts.get('.cut-percent').textContent,'52%');
assert.ok(!parts.get('.cut-ruler').innerHTML.includes('NaN'));
for(const p of points.slice(1)){
  for(const [x,y] of [[p.x,p.y+3],[p.rx+97,p.ry+3]]){
    hit=null;
    const event={button:0,pointerId:1,type:'pointerup',clientX:x,clientY:y};
    el.onpointerdown(event);el.onpointerup(event);
    assert.equal(hit?.id,p.node.id);
  }
}
console.log('Длины, точки ствола и веток, выбор на двух схемах и исключение соседнего фрагмента проверены.');
