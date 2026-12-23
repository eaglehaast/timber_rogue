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
const {engineeringBench,nextFallenCut,spatialNodes}=await import('./src/engineering-bench.js');
const firstPart={},secondPart={},earlierPart={};
const at=(body,x)=>({station:{body},point:{world:new THREE.Vector3(x,0,0)}});
const first=at(firstPart,1), second=at(secondPart,1.3), earlier=at(earlierPart,.6);
const parts=[firstPart,secondPart], playerAtCut=new THREE.Vector3();
assert.equal(nextFallenCut([earlier,second,first],playerAtCut,parts),first,
  'ближайшая из двух частей последнего реза важнее более близкой старой части');
assert.equal(nextFallenCut([earlier,second],playerAtCut,parts),second,
  'обе части последнего реза имеют первый приоритет');
assert.equal(nextFallenCut([at(earlierPart,.9),earlier],playerAtCut,parts),earlier,
  'когда на новых частях нет точек, выбирается ближайшая старая');
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
const study={engineering:true,artisticCrown:()=>true,fallLeavesTexture:new THREE.Texture(),
  onFall(){},onImpact(){},onLand(){}};
const game=await attachGame({scene,camera,ground:()=>0,groundNormal:(_,__,out)=>out.set(0,1,0),
  walkable:()=>true,treePlots:[{x:0,z:0,r:.20}],study});
await game.regrow(()=>27/2**32);
const tree=game.probe().trees[0];
const bench=engineeringBench({game,camera,scene,canvas:get('scene'),reset:()=>{},obstacles:[],
  resumeAtTree:()=>game.enter({x:1.65,z:.78},Math.PI/2,false,false)});
bench.start();
study.fell(new THREE.Vector3(1,0,0));
game.leave();
let now=0;
const tick=(dt=.04)=>{game.tick(now+=dt*1000,dt);bench.tick(dt);};
const key=(type,code)=>events.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code}));
for(let i=0;i<180 && !tree.done;i++) game.tick(now+=40,.04);
assert.ok(tree.done,'дерево упало');
bench.landed();
get('eng-cleanup-manual').onclick();
const resumed=game.probe().player.pos.clone();
for(let i=0;i<10;i++) tick();
assert.ok(game.probe().player.pos.distanceTo(resumed)<1e-8,'после выбора ручной разделки нет повторного подхода');
assert.equal(game.probe().saw,null,'после выбора ручной разделки управление свободно');

for(let cut=0;cut<3;cut++) {
  if(cut===2) {
    get('eng-back').onclick();
    const beforeWalk=game.probe().player.pos.clone();
    key('keydown','KeyS');
    for(let i=0;i<60;i++) tick();
    key('keyup','KeyS');
    assert.ok(game.probe().player.pos.distanceTo(beforeWalk)>1.8,'игрок действительно отошёл');
    key('keydown','KeyW');
    for(let i=0;i<60 && !game.probe().saw;i++) tick();
    key('keyup','KeyW');
    assert.ok(game.probe().player.pos.distanceTo(beforeWalk)<1.8,'игрок вернулся к древесине');
  }
  if(!game.probe().saw) get('eng-approach').onclick();
  assert.ok(game.probe().saw?.fallenWoodCut,'пила приложена к лежащей древесине');
  for(let i=0;i<25;i++) tick();
  const saw=game.probe().saw;
  assert.equal(get('eng-minus').disabled,true);
  assert.equal(get('eng-plus').disabled,true);
  const rotation=saw.q.clone();
  key('keydown','KeyQ');key('keydown','KeyE');
  get('eng-minus').onclick();get('eng-plus').onclick();
  game.look(.1,.1);
  assert.equal(get('eng-angle').textContent,'0°');
  assert.deepEqual(saw.q,rotation,'клавиши, кнопки и движение прицела не меняют наклон лежащей древесины');
  key('keydown','Space');
  for(let i=0;i<250 && game.probe().saw===saw;i++) tick();
  assert.equal(game.probe().saw,null,`пропил ${cut+1} сквозной`);
  assert.ok(saw.kerf.through,`слой древесины ${cut+1} перепилен насквозь`);
  const beforeSettling=game.probe().player.pos.clone();
  for(let i=0;i<1000 && !game.probe().saw && get('engineering-stand').dataset.phase==='work';i++) tick();
  if(cut<2) assert.ok(game.probe().saw,`после пропила ${cut+1} выбрана следующая точка`);
  if(game.probe().saw) {
    const nearest=spatialNodes(tree,game.engineeringAccessRange())
      .filter(({station,point})=>saw.separatedParts.includes(station.body)
        && (station.body.asleep || station.body.fixedPose)
        && Math.hypot(point.world.x-beforeSettling.x,point.world.z-beforeSettling.z)<1.76)
      .sort((a,b)=>a.point.world.distanceToSquared(beforeSettling)-b.point.world.distanceToSquared(beforeSettling))[0];
    assert.ok(nearest,'на образовавшихся частях есть точка после оседания');
    const next=game.probe().saw;
    if(nearest.point.kind==='log') {
      assert.equal(next.log,nearest.point.log);
      assert.equal(next.kerf.row,nearest.point.logRow);
    } else {
      assert.equal(next.limb,nearest.point.limb);
      assert.equal(next.kerf.s,nearest.point.s);
    }
    for(let i=0;i<25;i++) tick();
    assert.equal(game.probe().saw.depth,0,'прошлое удержание не запускает следующий рез');
  }
  key('keyup','Space');
}
assert.equal(get('engineering-stand').dataset.phase,'survey','если доступных точек больше нет, возвращается ходьба');
const player=game.probe().player.pos;
assert.ok(!spatialNodes(tree,game.engineeringAccessRange()).some(({station,point})=>
  station.body && (station.body.asleep || station.body.fixedPose)
  && Math.hypot(point.world.x-player.x,point.world.z-player.z)<1.76
),'ни одна точка того же дерева не доступна с места последнего реза');
console.log('Повторная ручная разделка проверена.');
