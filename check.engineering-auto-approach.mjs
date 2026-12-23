import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style={}; this.dataset={}; this.children=[]; this.textContent='';
    this.classList={add(){},remove(){},toggle(){},contains:()=>false};
    this.clientWidth=1280; this.clientHeight=800;
  }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  getAttribute(key) { return this[key]; }
  setAttribute(key,value) { this[key]=value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
  decode() { return Promise.resolve(); }
  matches() { return false; }
  querySelector() { return this.selected ??= new Element(); }
  querySelectorAll(selector) {
    if(selector==='button') return Array.from({length:5},()=>new Element());
    if(selector.includes('path') || selector.includes('eng-gap')) return [new Element(),new Element()];
    return [];
  }
  getContext() {
    return new Proxy({
      getImageData:(_,__,width,height)=>({data:new Uint8ClampedArray(width*height*4)}),
      createImageData:(width,height)=>({data:new Uint8ClampedArray(width*height*4)}),
      createRadialGradient:()=>({addColorStop(){}}),
      createLinearGradient:()=>({addColorStop(){}}),
    },{get:(target,key)=>target[key] ?? (()=>{})});
  }
  set src(value) {
    this._src=value; this.width=this.height=64;
    queueMicrotask(()=>this.dispatchEvent(new Event('load')));
  }
  get src() { return this._src; }
}
const elements=new Map(), events=new EventTarget();
events.matches=()=>false;
const get=id=>{
  if(!elements.has(id)) elements.set(id,new Element());
  return elements.get(id);
};
globalThis.addEventListener=events.addEventListener.bind(events);
globalThis.window=globalThis;
globalThis.document=Object.assign(new EventTarget(),{
  body:new Element(),getElementById:get,querySelector:()=>new Element(),
  createElement:()=>new Element(),createElementNS:()=>new Element(),
});
globalThis.Image=globalThis.Option=Element;
globalThis.location={search:'?stand=engineering'};
globalThis.matchMedia=()=>({matches:true});
globalThis.localStorage={getItem:()=>null,setItem(){}};
globalThis.requestAnimationFrame=()=>1;
globalThis.cancelAnimationFrame=()=>{};
globalThis.AudioContext=class {
  state='running'; sampleRate=100;
  createBuffer() { return {getChannelData:()=>new Float32Array(35)}; }
  createBufferSource() { return {connect:()=>({connect(){}}),start(){}}; }
  createGain() { return {gain:{}}; }
};
globalThis.fetch=async path=>new Response(await readFile(new URL(path,import.meta.url)));

const {attachGame}=await import('./src/main.js');
const {engineeringBench}=await import('./src/engineering-bench.js');
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
const study={engineering:true,artisticCrown:()=>true,fallLeavesTexture:new THREE.Texture(),
  onFall(){},onImpact(){},onLand(){}};
const game=await attachGame({scene,camera,ground:()=>0,groundNormal:(_,__,out)=>out.set(0,1,0),
  walkable:()=>true,treePlots:[{x:0,z:0,r:.20}],study});
await game.regrow(()=>27/2**32);
const tree=game.probe().trees[0];
const bench=engineeringBench({game,camera,scene,canvas:get('scene'),reset:()=>{},obstacles:[],
  resumeAtTree:()=>game.enter({x:1.65,z:.78},0,false,false)});
bench.start();
study.fell(new THREE.Vector3(1,0,0));
game.leave();
let now=0;
const tick=(dt=.04)=>{game.tick(now+=dt*1000,dt);bench.tick(dt);};
const key=(type,code)=>events.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code}));
for(let i=0;i<180 && !tree.done;i++) game.tick(now+=40,.04);
assert.ok(tree.done);
bench.landed();
get('eng-cleanup-manual').onclick();
for(let i=0;i<10;i++) tick();
assert.equal(game.probe().saw,null,'после выбора ручной разделки управление свободно');
const resumed=game.probe().player.pos.clone();
key('keydown','KeyS');
for(let i=0;i<5;i++) {
  tick();
  assert.equal(game.probe().saw,null,'после выбора можно отойти без повторного подхода');
}
key('keyup','KeyS');
assert.ok(game.probe().player.pos.distanceTo(resumed)>.2,'игрок действительно начал отходить');
key('keydown','KeyW');
for(let i=0;i<40 && !game.probe().saw;i++) tick();
key('keyup','KeyW');
assert.ok(game.probe().saw?.log,'обычный подход включает пиление комля');
for(let i=0;i<25;i++) tick();

for(let cycle=0;cycle<3;cycle++) {
  get('eng-back').onclick();
  const start=game.probe().player.pos.clone();
  for(let i=0;i<10;i++) tick();
  assert.equal(game.probe().saw,null,'выход не возвращает игрока в пиление');
  game.setEngineeringPose(start,Math.PI,0);
  key('keydown','KeyW');
  for(let i=0;i<45;i++) {
    tick();
    assert.equal(game.probe().saw,null,'при отходе игрок остаётся свободен');
  }
  key('keyup','KeyW');
  assert.ok(game.probe().player.pos.distanceTo(start)>1.8,'игрок действительно отошёл');
  game.setEngineeringPose(game.probe().player.pos,0,0);
  key('keydown','KeyW');
  for(let i=0;i<60 && !game.probe().saw;i++) tick();
  key('keyup','KeyW');
  assert.ok(game.probe().saw?.log,`повторный подход ${cycle+1} включает пиление`);
  for(let i=0;i<25;i++) tick();
}

key('keydown','Space');
for(let i=0;i<250 && game.probe().saw;i++) tick();
assert.equal(game.probe().saw,null,'пропил завершён');
assert.equal(get('engineering-stand').dataset.phase,'work','оседание не возвращает к ходьбе');
const afterCut=game.probe().player.pos.clone();
for(let i=0;i<1000 && !game.probe().saw && get('engineering-stand').dataset.phase==='work';i++) {
  key('keydown','KeyW');
  events.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{code:'Space',repeat:true}));
  tick();
  key('keyup','KeyW');
  if(!game.probe().saw) assert.ok(game.probe().player.pos.distanceTo(afterCut)<1e-8,'игрок остаётся на месте до фиксации');
}
assert.ok(game.probe().saw,'после фиксации автоматически выбрана доступная древесина');
assert.equal(game.probe().saw.tree,tree,'игрок продолжает разделывать то же дерево');
assert.ok(!tree.world.bodies.some(b=>b.settlingGroup),'части зафиксировались до выбора');
for(let i=0;i<25;i++) tick();
assert.equal(game.probe().mode,'aim','удержание с прошлого реза не запускает следующий');
assert.equal(game.probe().saw.depth,0,'после выбора древесина ещё не пропилена');
key('keyup','Space');
key('keydown','Space');
for(let i=0;i<10;i++) tick();
key('keyup','Space');
assert.ok(game.probe().saw?.depth>0,'выбранную древесину можно пилить новым нажатием');
key('keydown','Space');
for(let i=0;i<250 && game.probe().saw;i++) tick();
assert.equal(game.probe().saw,null,'второй участок отделился');
assert.equal(get('engineering-stand').dataset.phase,'work','второй участок оседает в режиме разделки');
key('keydown','Escape');
key('keyup','Escape');
key('keyup','Space');
assert.equal(get('engineering-stand').dataset.phase,'survey','Escape возвращает к ходьбе во время оседания');
for(let i=0;i<1000 && tree.world.bodies.some(b=>b.settlingGroup);i++) tick();
assert.equal(game.probe().saw,null,'после ручного отхода автоматической установки не происходит');
console.log('Автоматический подход и повторные отходы проверены.');
