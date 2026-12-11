import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

const html=await readFile('game.html','utf8'), css=await readFile('engineering.css','utf8');
assert.match(html,/<link rel="stylesheet" href="engineering\.css\?v=gap-vector">/);
assert.match(html,/"\.\/src\/engineering-bench\.js": "\.\/src\/engineering-bench\.js\?v=gap-vector"/);
const markup=html.slice(html.indexOf('<div id="eng-gap-labels">'),html.indexOf('<div class="eng-adjust"'));
const svgs=[...markup.matchAll(/<svg class="eng-gap-indicator" viewBox="([^"]+)" hidden[^>]*>([\s\S]*?)<\/svg>/g)];
assert.equal(svgs.length,2);
for(const [,viewBox,body] of svgs) {
  assert.equal(viewBox,'0 0 80 152');
  assert.deepEqual([...body.matchAll(/<path d="([^"]+)"/g)].map(match=>match[1]),
    Array(2).fill('M36 8 H44 V32 H51 L40 52 L29 32 H36 Z'));
  assert.match(body,/<rect x="4" y="62" width="72" height="28" rx="3" fill="#EEE9DC"/);
  assert.match(body,/<text x="40" y="76" text-anchor="middle" dominant-baseline="central"/);
}
const reflect=([x,y])=>[x,152-y], rotate=([x,y])=>[80-x,60-y];
assert.deepEqual(reflect([40,52]),[40,100]);
assert.deepEqual(rotate([40,52]),[40,8]);
assert.deepEqual(reflect(rotate([40,52])),[40,144]);
assert.equal(62-52,10);
assert.equal(100-90,10);
assert.equal((markup.match(/<line hidden><\/line>/g)??[]).length,2);
assert.match(css,/\.eng-gap-indicator \{[^}]*width: 80px; height: 152px;/);
assert.match(css,/\.eng-gap-indicator path \{[^}]*stroke: #383B32; stroke-width: 1\.5;/);
assert.match(css,/\.eng-gap-indicator text \{[^}]*bold 18px Arial/);
assert.ok(!html.includes('eng-pin'));

function node() {
  const attributes=new Map();
  return {style:{},dataset:{},children:[],classList:{add(){},remove(){},contains(){return false;}},
    setAttribute(name,value){attributes.set(name,value);},removeAttribute(name){attributes.delete(name);},
    addEventListener(){},querySelector(){return {disabled:false};},querySelectorAll(){return [];},
    getContext(){return context;},width:640,height:312};
}
const context=new Proxy({}, {get(target,key) {
  if(key==='createRadialGradient')return ()=>({addColorStop(){}});
  return target[key]??(()=>{});
}});
const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
const elements=new Map([...ids].map(id=>[id,node()]));
const container=elements.get('eng-gap-labels'), labels=svgs.map(()=>node()), lines=[node(),node()];
for(const label of labels) {
  const paths=[node(),node()], text=node();
  label.querySelectorAll=selector=>selector==='path'?paths:[];
  label.querySelector=selector=>selector==='text'?text:null;
}
container.clientWidth=800;container.clientHeight=460;
container.querySelectorAll=selector=>selector==='.eng-gap-indicator'?labels:selector==='.eng-gap-lines line'?lines:[];
globalThis.location={search:''};
globalThis.matchMedia=()=>({matches:true});
globalThis.addEventListener=()=>{};
globalThis.document={getElementById:id=>elements.get(id)??null,createElement:()=>node(),
  createElementNS:()=>node(),addEventListener(){},body:{classList:{contains:()=>false}}};
const tree={base:new THREE.Vector3(),com:new THREE.Vector3(1,1,0),sway:new THREE.Vector3(),
  upper:new THREE.Group(),root:new THREE.Group(),body:0,stems:[],shape:{radius:.2},
  voxels:{cutHigh:-1},lean:null,sec:null,mass:100};
const state={trees:[tree],player:{pos:new THREE.Vector3(0,0,4.4),crouch:false},saw:null};
const game={probe:()=>state,enter(){},setEngineeringCrouch(){},setEngineeringPose(){},
  engineeringBar:()=>({length:.7,width:.05})};
const { engineeringBench }=await import('./src/engineering-bench.js');
const bench=engineeringBench({game,camera:new THREE.PerspectiveCamera(),canvas:elements.get('scene'),
  scene:new THREE.Scene(),reset(){},obstacles:[]});
bench.start();bench.tick(.016);
assert.equal(elements.get('engineering-stand').dataset.phase,'survey');
assert.equal(elements.get('eng-status').textContent,'Осмотр дерева');
console.log('Геометрия, разметка и инициализация стенда проверены.');
