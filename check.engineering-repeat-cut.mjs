import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style={setProperty(){}}; this.dataset={}; this.children=[]; this.textContent='';
    const classes=new Set();
    this.classList={add:(name)=>classes.add(name),remove:(name)=>classes.delete(name),
      toggle:(name,on)=>on?classes.add(name):classes.delete(name),contains:(name)=>classes.has(name)};
    this.clientWidth=1280; this.clientHeight=800; this.value='0';
    this.selectors=new Map();
  }
  get valueAsNumber() { return Number(this.value); }
  set valueAsNumber(value) { this.value=String(value); }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  cloneNode() { return new Element(); }
  insertAdjacentHTML() {}
  setPointerCapture() {}
  getBoundingClientRect() { return {left:0,top:0,width:1280,height:800}; }
  replaceChildren(...children) { this.children=children; }
  getAttribute(key) { return this[key]; }
  setAttribute(key,value) { this[key]=value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
  decode() { return Promise.resolve(); }
  matches() { return false; }
  querySelector(selector) {
    if(!this.selectors.has(selector)) {
      const element=new Element();
      if(selector==='.ms-stops' || selector==='.ms-angles' || selector==='.tools')
        element.children=Array.from({length:3},()=>new Element());
      this.selectors.set(selector,element);
    }
    return this.selectors.get(selector);
  }
  querySelectorAll(selector) {
    if(selector==='button') return Array.from({length:5},()=>new Element());
    if(selector.includes('path') || selector.includes('eng-gap')) return [new Element(),new Element()];
    return [];
  }
  getContext() {
    return new Proxy({
      clearRect:()=>{this.circles=[];},
      arc:(_,__,radius)=>{(this.circles??=[]).push(radius);},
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
const created=[];
globalThis.document=Object.assign(new EventTarget(),{
  body:new Element(),getElementById:get,querySelector:()=>new Element(),
  createElement:()=>{const element=new Element();created.push(element);return element;},
  createElementNS:()=>new Element(),
});
globalThis.Image=globalThis.Option=Element;
const mobile=process.argv.includes('--mobile');
globalThis.location={search:mobile?'?stand=engineering&ui=mobile':'?stand=engineering'};
globalThis.devicePixelRatio=1;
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
const playerAtCut=new THREE.Vector3();
assert.equal(nextFallenCut([earlier,second,first],playerAtCut),earlier,
  'выбирается ближайшая точка того же дерева, независимо от времени отделения');
assert.equal(nextFallenCut([second,first],playerAtCut),first,
  'из частей последнего реза выбирается ближайшая');
assert.equal(nextFallenCut([],playerAtCut),null,'при отсутствии точек выбирается ходьба');
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
const study={engineering:true,artisticCrown:()=>true,fallLeavesTexture:new THREE.Texture(),
  onFall(){},onImpact(){},onLand(){}};
const game=await attachGame({scene,camera,ground:()=>0,groundNormal:(_,__,out)=>out.set(0,1,0),
  walkable:()=>true,treePlots:[{x:0,z:0,r:.20},{x:5,z:3,r:.20}],study});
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

const stand=get('engineering-stand');
const speed=stand.querySelector('.ms-speed');
if(mobile) {speed.valueAsNumber=3;speed.oninput();}
for(let cut=0;cut<3;cut++) {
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
  assert.equal(game.probe().mode,'settling','оседание не переключает игру в ходьбу');
  assert.equal(get('engineering-stand').dataset.phase,'work','интерфейс остаётся в режиме пиления');
  assert.ok(scene.getObjectByName('saw').visible,'пила остаётся в рабочем представлении');
  assert.equal(get('held-saw').hidden,true,'представление пилы при ходьбе не включается');
  assert.equal(game.probe().round,tree,'во время оседания выбрано исходное дерево');
  const waiting=game.probe().player.pos.clone();
  key('keydown','KeyW');
  for(let i=0;i<5 && !game.probe().saw;i++) {
    tick();
    assert.ok(game.probe().player.pos.distanceTo(waiting)<1e-8,'во время оседания ходьба отключена');
    assert.equal(game.probe().round,tree,'оседание не переключает дерево');
  }
  key('keyup','KeyW');
  if(mobile) {
    assert.ok(get('engineering-stand').classList.contains('ms-open'),'панель пиления остаётся открытой');
    assert.ok(!document.body.classList.contains('walking-mode'),'панель ходьбы не включается');
  }
  const beforeSettling=game.probe().player.pos.clone();
  for(let i=0;i<1000 && !game.probe().saw && get('engineering-stand').dataset.phase==='work';i++) tick();
  if(cut<2) assert.ok(game.probe().saw,`после пропила ${cut+1} выбрана следующая точка`);
  if(game.probe().saw) {
    const nearest=spatialNodes(tree,game.engineeringAccessRange())
      .filter(({station,point})=>station.body && !station.body.settlingGroup
        && (station.body.asleep || station.body.fixedPose)
        && Math.hypot(point.world.x-beforeSettling.x,point.world.z-beforeSettling.z)<1.76)
      .sort((a,b)=>a.point.world.distanceToSquared(beforeSettling)-b.point.world.distanceToSquared(beforeSettling))[0];
    assert.ok(nearest,'на древесине того же дерева есть точка после оседания');
    const next=game.probe().saw;
    assert.equal(next.tree,tree,'следующий пропил относится к исходному дереву');
    if(nearest.point.kind==='log') {
      assert.equal(next.log,nearest.point.log);
      assert.equal(next.kerf.row,nearest.point.logRow);
    } else {
      assert.equal(next.limb,nearest.point.limb);
      assert.equal(next.kerf.s,nearest.point.s);
    }
    for(let i=0;i<25;i++) tick();
    assert.equal(game.probe().saw.depth,0,'прошлое удержание не запускает следующий рез');
    assert.equal(game.probe().mode,'aim','пила готова к следующему резу');
    assert.ok(scene.getObjectByName('saw').visible,'рабочая модель пилы видима');
    assert.ok(scene.getObjectByName('saw').position.distanceTo(nearest.point.world)<.8,
      'пила переместилась к выбранной точке');
    assert.ok(camera.getWorldDirection(new THREE.Vector3())
      .dot(nearest.point.world.clone().sub(camera.position).normalize())>.99,'камера направлена на новую точку');
    if(mobile) {
      assert.equal(speed.valueAsNumber,3,'выбранная скорость сохраняется');
      assert.ok(stand.querySelector('.ms-pitch input').disabled,'наклон лежащей древесины остаётся выключенным');
      assert.ok(stand.querySelector('.ms-track input').disabled,'нажим лежащей древесины остаётся выключенным');
      assert.ok(created.find(element=>element.className==='ms-points').circles.includes(8),
        'выбранная точка отображается на рабочей разметке');
    }
  }
  key('keyup','Space');
}
for(let cut=0;cut<20 && game.probe().saw;cut++) {
  const saw=game.probe().saw;
  key('keydown','Space');
  for(let i=0;i<1000 && game.probe().saw===saw;i++) tick();
  assert.ok(saw.kerf.through,'очередной пропил завершён');
  key('keyup','Space');
  for(let i=0;i<1000 && !game.probe().saw && stand.dataset.phase==='work';i++) tick();
  for(let i=0;i<25 && game.probe().saw;i++) tick();
}
assert.equal(stand.dataset.phase,'survey','если доступных точек больше нет, возвращается ходьба');
const player=game.probe().player.pos;
assert.ok(!spatialNodes(tree,game.engineeringAccessRange()).some(({station,point})=>
  station.body && !station.body.settlingGroup && (station.body.asleep || station.body.fixedPose)
  && Math.hypot(point.world.x-player.x,point.world.z-player.z)<1.76
),'ни одна точка того же дерева не доступна с места последнего реза');

await game.regrow(()=>27/2**32);
bench.start();
const secondTree=game.probe().round;
study.fell(new THREE.Vector3(1,0,0));
game.leave();
for(let i=0;i<180 && !secondTree.done;i++) game.tick(now+=40,.04);
assert.ok(secondTree.done);
bench.landed();
get('eng-cleanup-manual').onclick();
get('eng-approach').onclick();
for(let i=0;i<25;i++) tick();
const lastSaw=game.probe().saw;
key('keydown','Space');
for(let i=0;i<1000 && game.probe().saw===lastSaw;i++) tick();
assert.equal(game.probe().mode,'settling');
assert.ok(lastSaw.separatedParts.some(body=>body.settlingGroup),'отход проверяется во время оседания');
if(mobile) stand.querySelector('.ms-out').onclick();
else get('eng-back').onclick();
key('keyup','Space');
assert.equal(stand.dataset.phase,'survey','«Отойти» работает во время оседания');
assert.equal(game.probe().mode,'free');
for(let i=0;i<100;i++) tick();
assert.equal(stand.dataset.phase,'survey','после отхода разделка не возобновляется сама');
assert.equal(game.probe().saw,null);
const beforeWalk=game.probe().player.pos.clone();
key('keydown','KeyS');
for(let i=0;i<60;i++) tick();
key('keyup','KeyS');
assert.ok(game.probe().player.pos.distanceTo(beforeWalk)>1.8,'игрок действительно отошёл');
key('keydown','KeyW');
for(let i=0;i<60 && !game.probe().saw;i++) tick();
key('keyup','KeyW');
assert.ok(game.probe().player.pos.distanceTo(beforeWalk)<1.8,'игрок вернулся к древесине');
assert.ok(game.probe().saw?.fallenWoodCut,'после возвращения вновь доступна разделка');
console.log('Повторная ручная разделка проверена.');
