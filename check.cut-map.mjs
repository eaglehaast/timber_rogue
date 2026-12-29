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
const current=nodes[0], lengths=[{cm:50},{cm:150}], saved=new Map([['1',[{saw:{depthPercent:48}}]]]);
nodes.push({...current,id:'other',station:{...station,body:{}}});
for(const id of ['a','b']){
  const child={parent:axis,attach:1};
  nodes.push({id,point:{s:0},row:0,station:{...station,axis:child}});
}
const {points}=cutLayout(nodes,current,lengths,saved);
assert.equal(points.length,5);
assert.equal(points[0].u,258/4);
assert.equal(points.find(p=>p.node.id==='1').depth,.48);
assert.equal(new Set(points.map(p=>p.u+','+p.side)).size,5);
const el={getBoundingClientRect:()=>({left:0,top:0,width:400,height:180}),setPointerCapture(){},
  firstElementChild:{classList:{add(){}}}};
let hit,started=0,stopped=0;
const map=cutMap(el,n=>hit=n,()=>++started,()=>++stopped);
map.show(nodes,current,lengths,saved);
map.update(52);
assert.doesNotMatch(el.innerHTML,/NaN|undefined|Infinity|%<\/text>/);
assert.match(el.innerHTML,/clip-path="url\(#kerf/);
assert.match(el.innerHTML,/150 см/);
assert.match(el.innerHTML,/200 см/);
const down=(clientX,clientY)=>el.onpointerdown({button:0,pointerId:1,clientX,clientY});
const up=(type='pointerup')=>el.onpointerup({pointerId:1,type});
const wait=()=>new Promise(resolve=>setTimeout(resolve,300));
map.update(0);
for(const [x,y,id] of [[146,70,'1'],[211,68,'1.5'],[183,38,'b'],[153,100,'a']]){
  hit=null;down(x,y);up();
  assert.equal(hit?.id,id);
}
hit=null;down(211,68);await wait();up();
assert.equal(hit.id,'1.5');
assert.equal(started,0);
down(80,67);up('pointercancel');await wait();assert.equal(started,0);
down(80,67);await wait();assert.equal(started,1);up();assert.equal(stopped,1);
map.show(nodes,current,lengths,saved,[current]);
hit=null;down(183,38);up();assert.equal(hit,null);
map.show(nodes,nodes.at(-1),[{cm:0},{cm:320}],saved);
assert.match(el.innerHTML,/Ветка/);
assert.match(el.innerHTML,/320 см/);
assert.equal((el.innerHTML.match(/ см<\/text>/g)??[]).length,1);
map.finish();
assert.match(el.innerHTML,/class="snap"/);
map.show([current],current,[{cm:50},{cm:50}],new Map());
assert.equal((el.innerHTML.match(/50 см<\/text>/g)??[]).length,2);
assert.match(el.innerHTML,/100 см/);
console.log('Размеры, выемки, выбор ствола и веток, удержание и отмена проверены.');

const cluster=Array.from({length:6},(_,i)=>({
  id:'cluster'+i,point:{s:0},row:0,station:{...station,axis:{parent:axis,attach:.2}}
}));
const dense=cutLayout([current,...cluster],current,lengths,saved);
for(const side of [-1,1]){
  const roots=dense.points.filter(p=>p.side===side);
  assert.equal(roots.length,3);
  assert.ok(roots.slice(1).every((p,i)=>p.u-roots[i].u>=60),'Между соседними ветками помещается шина');
}
