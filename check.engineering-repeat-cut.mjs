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
      clearRect:()=>{this.circles=[];this.points=[];},
      arc:(x,y,radius)=>{if(radius===3||radius===5)this.points.push([x,y]);(this.circles??=[]).push(radius);},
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

const {Body}=await import('./src/bodies.js');
const {DENSITY}=await import('./src/maple.js');
const {TrunkVoxels,VOXEL}=await import('./src/trunk.js');
const {attachGame}=await import('./src/main.js');
const {engineeringBench,nextFallenCut,spatialNodes}=await import('./src/engineering-bench.js');
const fivePieces=process.argv.includes('--five-pieces');
const fixture=process.argv.find(arg=>arg.startsWith('--fixture='))?.slice('--fixture='.length);
const fixtureMatch=fixture?.match(/^(10|12|20|30)-([0-2])$/);
if(fixture&&!fixtureMatch) throw new Error(`Неизвестный вариант клёна: ${fixture}`);
const firstPlot={x:0,z:0,r:Number(fixtureMatch?.[1]??20)/100,seed:Number(fixtureMatch?.[2]??0)};
const startXArg=process.argv.find(arg=>arg.startsWith('--start-x='))?.slice('--start-x='.length);
const startX=startXArg===undefined?1.65:Number(startXArg);
if(!Number.isFinite(startX)) throw new Error(`Некорректная координата игрока: ${startXArg}`);
const startZArg=process.argv.find(arg=>arg.startsWith('--start-z='))?.slice('--start-z='.length);
const startZ=startZArg===undefined?0.78:Number(startZArg);
if(!Number.isFinite(startZ)) throw new Error(`Некорректная координата игрока: ${startZArg}`);
const fallAxisArg=process.argv.find(arg=>arg.startsWith('--fall='))?.slice('--fall='.length)??'x';
const fallDirections={x:[1,0],'-x':[-1,0],z:[0,1],'-z':[0,-1]};
if(!fallDirections[fallAxisArg]) throw new Error(`Неизвестное направление валки: ${fallAxisArg}`);
const fallDirection=new THREE.Vector3(fallDirections[fallAxisArg][0],0,fallDirections[fallAxisArg][1]);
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
  walkable:()=>true,treePlots:[firstPlot,{x:5,z:3,r:.20,seed:0}],study});
await game.regrow(()=>27/2**32);
const tree=game.probe().trees[0];
const logPieceCount=()=>tree.world.bodies.reduce((count,body)=>count+(body.voxels?1:body.logs?.length??0),0);
const across=process.argv.includes('--across-trees');
function installLog(owner=tree) {
  const testLength=across?1.5:5;
  const sourceBody=tree.world.bodies.find(body=>body.logs?.length);
  const sourceLog=sourceBody?.logs[0];
  assert.ok(sourceLog,'падающее дерево содержит настоящий лог для поперечного сечения');
  let row=-1,filled=-1;
  const layer=sourceLog.n*sourceLog.m;
  for(let j=0;j<sourceLog.ny;j++) {
    let count=0;
    for(let col=0;col<layer;col++) count+=sourceLog.data[j*layer+col];
    if(count>filled) {row=j;filled=count;}
  }
  assert.ok(row>=0&&filled>0,'у исходного лога есть заполненное сечение');
  const log=new TrunkVoxels(sourceLog.shape,testLength,sourceLog.skin,0,false);
  assert.equal(log.n*log.m,layer,'синтетический лог сохраняет поперечный размер исходного');
  for(let j=0;j<log.ny;j++) for(let col=0;col<layer;col++) {
    const id=j*layer+col;
    if(!sourceLog.data[row*layer+col]) continue;
    log.data[id]=1;
    log.top[col]=j;
    log.tally(id,1);
  }
  log.freeEnds=true;
  log.remesh();
  const {volume,center,inertia,balls}=log.form();
  assert.ok(volume>0,'синтетический лог содержит реальную древесину');
  tree.root.updateMatrixWorld(true);
  const origin=tree.root.worldToLocal(sourceLog.group.getWorldPosition(new THREE.Vector3()));
  const quaternion=tree.root.getWorldQuaternion(new THREE.Quaternion()).invert()
    .multiply(sourceLog.group.getWorldQuaternion(new THREE.Quaternion()));
  origin.addScaledVector(new THREE.Vector3(0,1,0).applyQuaternion(quaternion),
    (sourceLog.ny*VOXEL-testLength)/2);
  const object=new THREE.Group();
  log.group.position.set(0,log.floor*VOXEL,0).sub(center);
  object.add(log.group);
  if(owner!==tree) origin.add(tree.base).sub(owner.base).add(new THREE.Vector3(0,0,-.8));
  owner.root.add(object);
  const body=new Body(object,{
    mass:DENSITY*volume,
    inertia:inertia.multiplyScalar(DENSITY),
    position:origin.add(center.clone().applyQuaternion(quaternion)),
    quaternion,
    capsules:balls.map(({at,r})=>{const a=at.sub(center);return {a,b:a,r};}),
  });
  body.voxels=log;
  body.fallBranch=true;
  for(const oldBody of [...owner.world.bodies]) {
    oldBody.object.removeFromParent();
    owner.world.remove(oldBody);
  }
  owner.world.add(body);
  body.park();
  assert.equal(logPieceCount(),1,'до испытания установлен один настоящий воксельный лог');
}
const bench=engineeringBench({game,camera,scene,canvas:get('scene'),reset:()=>{},obstacles:[],
  resumeAtTree:()=>game.enter({x:startX,z:startZ},Math.PI/2,false,false)});
bench.start();
study.fell(fallDirection.clone());
game.leave();
let now=0;
const tick=(dt=.04)=>{game.tick(now+=dt*1000,dt);bench.tick(dt);};
const key=(type,code)=>events.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code}));
for(let i=0;i<180 && !tree.done;i++) game.tick(now+=40,.04);
assert.ok(tree.done,'дерево упало');
if(process.argv.includes('--trace-log-bodies')) {
  console.log(JSON.stringify(tree.world.bodies.map((body,index)=>({
    index,position:body.position.toArray(),reach:body.reach,voxels:Boolean(body.voxels),
    logs:body.logs?.map(log=>({ny:log.ny,nx:log.n,m:log.m,floor:log.floor,center:log.group.getWorldPosition(new THREE.Vector3()).toArray()})),
    limbs:(body.limbs??(body.limb?[body.limb]:[])).length,
  })),null,2));
}
if(across) installLog(game.probe().trees[1]);
if(fivePieces || across) installLog();
bench.landed();
if(fivePieces || across) {
  const stand=get('engineering-stand');
  const speed=stand.querySelector('.ms-speed');
  if(mobile) {speed.valueAsNumber=3;speed.oninput();}
  get('eng-cleanup-manual').onclick();
  get('eng-approach').onclick();
  assert.ok(game.probe().saw?.fallenWoodCut,'контролируемый лог сразу предлагает реальную точку реза');
  if(across) {
    for(let i=0;i<25;i++) tick();
    const first=game.probe().saw;
    key('keydown','Space');
    for(let i=0;i<40 && !first.depth;i++) tick();
    key('keyup','Space');
    assert.ok(first.depth>0 && !first.separated);
    const input=(type,x,y)=>get('scene').dispatchEvent(Object.assign(new Event('pointer'+type),
      {pointerType:mobile?'touch':'mouse',pointerId:1,clientX:x,clientY:y,button:0}));
    function tapOther(){
      const dots=created.find(el=>el.className==='ms-points');
      assert.equal(dots.points.length,1,'соседняя точка видна за текущим бревном');
      input('down',...dots.points[0]);input('up',...dots.points[0]);
    }
    {
      const depth=first.depth, before=camera.position.clone();
      input('down',90,80);input('move',410,165);tick();input('up',410,165);tick();
      assert.ok(camera.position.distanceTo(before)>1 && camera.position.y>before.y);
      assert.ok(game.probe().saw===first && first.depth===depth);
      input('down',410,165);input('move',90,80);input('up',90,80);tick();
    }
    if(mobile)tapOther();else key('keydown','KeyW');
    assert.ok(game.probe().saw?.tree!==first.tree && game.probe().saw?.fallenWoodCut,'к соседнему бревну');
    for(let i=0;i<25;i++)tick();
    if(mobile)tapOther();else key('keydown','KeyS');
    assert.ok(game.probe().saw===first,'возврат к недопилу на другом дереве');
    key('keydown','Space');
    for(let i=0;i<500&&game.probe().saw===first;i++) tick();
    key('keyup','Space');
    assert.ok(first.separated);
    const other=game.probe().saw;
    assert.ok(other?.fallenWoodCut && other.tree!==first.tree);
    assert.equal(stand.dataset.phase,'work');
    key('keydown','Space');
    for(let i=0;i<500&&game.probe().saw===other;i++) tick();
    key('keyup','Space');
    assert.ok(other.separated);
    assert.equal(stand.dataset.phase,'survey');
    process.exit(0);
  }
  for(let cut=0;cut<4;cut++) {
    const saw=game.probe().saw;
    assert.ok(saw?.fallenWoodCut,`перед пропилом ${cut+1} выбрана настоящая точка`);
    const drawing = mobile ? stand.querySelector('.ms-lengths') : get('eng-lengths');
    assert.equal(drawing.hidden,false);
    assert.match(drawing.innerHTML,/К КОМЛЮ/);
    assert.match(drawing.innerHTML,/К ВЕРШИНЕ/);
    assert.match(drawing.innerHTML,/tool-gloves/);
    assert.equal((drawing.innerHTML.match(/ см</g) ?? []).length, 2);
    const before=logPieceCount();
    key('keydown','Space');
    for(let i=0;i<1000&&game.probe().saw===saw;i++) tick();
    key('keyup','Space');
    assert.notEqual(game.probe().saw,saw,`настоящий пропил ${cut+1} завершён`);
    assert.ok(saw.kerf.through,`пропил ${cut+1} проходит сквозь древесину`);
    assert.equal(saw.separated,true,`пропил ${cut+1} отмечен как отделившийся`);
    assert.equal(logPieceCount(),before+1,`пропил ${cut+1} создаёт ровно один фрагмент`);
    assert.ok(!get('message').textContent.includes('Древесина оседает'),'между пропилами нет ожидания оседания');
    console.log(`Настоящий пропил ${cut+1}/4: частей лога — ${logPieceCount()}.`);
    const next=game.probe().saw;
    if(cut<3) {
      assert.ok(next?.fallenWoodCut,`после пропила ${cut+1} сразу выбрана следующая точка`);
      assert.equal(game.probe().mode,'aim','после пропила управление остаётся в режиме пиления');
      assert.equal(stand.dataset.phase,'work','переход не возвращает игрока в передвижение');
      assert.ok(scene.getObjectByName('saw').visible,'после пропила остаётся рабочая пила');
      const targetBody=tree.world.bodies.find(body=>body.voxels===next.log||body.logs?.includes(next.log));
      assert.ok(targetBody,'следующая точка принадлежит существующему фрагменту');
      const group=[...new Set(tree.world.bodies.map(body=>body.settlingGroup).filter(Boolean))]
        .find(candidate=>candidate.size>0);
      assert.ok(group,'после пропила ещё оседает отделённый фрагмент');
      assert.ok([...group].some(body=>body!==targetBody),'оседающий фрагмент независим от выбранной точки');
      key('keydown','Space');
      for(let i=0;i<50&&next.depth===0;i++)tick();
      assert.ok(next.depth>0,'следующий пропил начинается до окончания оседания');
      key('keyup','Space');
      const depth=next.depth;
      for(let i=0;i<1000&&group.size;i++)tick();
      assert.equal(group.size,0,'предшествующие фрагменты завершают оседание самостоятельно');
      assert.equal(game.probe().saw,next,'конец оседания не меняет выбранную точку');
      assert.equal(next.depth,depth,'конец оседания не сбрасывает текущий пропил');
      assert.equal(game.probe().mode,'aim','после оседания управление остаётся у пилы');
    } else if(next) {
      assert.equal(game.probe().mode,'aim','после четвёртого пропила управление не прерывается');
    } else {
      assert.equal(game.probe().mode,'free','без оставшихся точек игрок сразу может отойти');
      assert.equal(stand.dataset.phase,'survey','при отсутствии точек сразу завершается разделка');
    }
  }
  assert.equal(logPieceCount(),5,'четыре настоящих пропила дают ровно пять фрагментов');
  console.log(`Приёмочный сценарий пройден: 4 настоящих пропила, 5 фрагментов${mobile?' (мобильная панель)':''}.`);
  process.exit(0);
} else {
get('eng-cleanup-manual').onclick();
const resumed=game.probe().player.pos.clone();
for(let i=0;i<10;i++) tick();
assert.ok(game.probe().player.pos.distanceTo(resumed)<1e-8,'после выбора ручной разделки нет повторного подхода');
assert.equal(game.probe().saw,null,'после выбора ручной разделки управление свободно');

const stand=get('engineering-stand');
const speed=stand.querySelector('.ms-speed');
if(mobile) {speed.valueAsNumber=3;speed.oninput();}
get('eng-approach').onclick();
assert.ok(game.probe().saw?.fallenWoodCut,'ручная разделка начинает с доступной точки');
let consecutiveCuts=0;
for(let cut=0;cut<4&&game.probe().saw;cut++) {
  const saw=game.probe().saw;
  assert.ok(saw?.fallenWoodCut,'пила приложена к лежащей древесине');
  const logPiecesBefore=logPieceCount();
  for(let i=0;i<25;i++) tick();
  if(saw.depth===0) {
    assert.equal(get('eng-minus').disabled,true);
    assert.equal(get('eng-plus').disabled,true);
    const rotation=saw.q.clone();
    key('keydown','KeyQ');key('keydown','KeyE');
    get('eng-minus').onclick();get('eng-plus').onclick();
    game.look(.1,.1);
    assert.equal(get('eng-angle').textContent,'0°');
    assert.deepEqual(saw.q,rotation,'клавиши, кнопки и движение прицела не меняют наклон лежащей древесины');
  }
  const playerAtCut=game.probe().player.pos.clone();
  const center=spatialNodes(tree,game.engineeringAccessRange()).find(n=>saw.log
    ? n.station.log===saw.log && n.row===saw.kerf.row
    : n.station.limb===saw.limb && n.station.axis===saw.kerf.axis && Math.abs(n.point.s-saw.kerf.s)<1e-6).point.world;
  key('keydown','Space');
  for(let i=0;i<250 && game.probe().saw===saw;i++) tick();
  assert.notEqual(game.probe().saw,saw,`пропил ${cut+1} завершился`);
  assert.ok(saw.kerf.through,`слой древесины ${cut+1} перепилен насквозь`);
  assert.equal(saw.separated,true,'завершение пропила отмечено независимо от оседания');
  assert.equal(logPieceCount(),logPiecesBefore+(saw.log?1:0),`пропил ${cut+1} сохраняет счёт частей комля`);
  console.log(`Пропил ${cut+1}: ${saw.log?'комель':'ветвь'}, частей комля — ${logPieceCount()}.`);
  consecutiveCuts++;
  if(!game.probe().saw) {
    assert.equal(game.probe().mode,'free','при отсутствии доступных точек сразу возвращается ходьба');
    assert.equal(get('engineering-stand').dataset.phase,'survey','при отсутствии доступных точек завершается разделка');
    assert.ok(!get('message').textContent.includes('Древесина оседает'),'при отсутствии точек не появляется ожидание оседания');
    const player=game.probe().player.pos;
    const reachable=spatialNodes(tree,game.engineeringAccessRange()).filter(({station,point})=>
      station.body&&Math.hypot(point.world.x-player.x,point.world.z-player.z)<1.76);
    assert.equal(reachable.length,0,'выход происходит только когда доступных точек действительно нет');
    console.log(`Доступных точек: ${reachable.length}; частей комля: ${logPieceCount()}.`);
    if(process.argv.includes('--trace-log-bodies')) {
      const points=spatialNodes(tree,game.engineeringAccessRange()).filter(node=>node.station.body)
        .map(({station,row,point})=>({
          kind:point.kind,row:station.kind==='log'?row:undefined,world:point.world.toArray(),
          distance:Math.hypot(point.world.x-player.x,point.world.z-player.z),
        })).sort((a,b)=>a.distance-b.distance);
      console.log(JSON.stringify({player:player.toArray(),closestLogPoint:points.find(point=>point.kind==='log'),
        closestBranchPoints:points.filter(point=>point.kind==='branch').slice(0,3),logs:tree.world.bodies.flatMap(body=>{
        const logs=body.voxels?[body.voxels]:body.logs??[];
        return logs.map(log=>({
          center:log.group.getWorldPosition(new THREE.Vector3()).toArray(),ny:log.ny,floor:log.floor,
          distance:Math.hypot(body.position.x-player.x,body.position.z-player.z),
        }));
      })},null,2));
    }
    key('keyup','Space');
    continue;
  }
  assert.equal(game.probe().mode,'aim','следующая точка выбрана без промежуточного режима');
  assert.equal(get('engineering-stand').dataset.phase,'work','режим пиления сохраняется при переходе');
  assert.ok(scene.getObjectByName('saw').visible,'пила остаётся в рабочем представлении');
  assert.equal(get('held-saw').hidden,true,'представление пилы при ходьбе не включается');
  assert.ok(!get('message').textContent.includes('Древесина оседает'),'сообщение ожидания отсутствует');
  assert.equal(game.probe().round,tree,'переход остаётся на исходном дереве');
  const next=game.probe().saw;
  assert.ok(next?.fallenWoodCut,`после пропила ${cut+1} сразу выбрана точка`);
  const nearby=spatialNodes(tree,game.engineeringAccessRange())
    .filter(({station,point})=>station.body
      && Math.hypot(point.world.x-center.x,point.world.z-center.z)<1.76)
    .sort((a,b)=>a.point.world.distanceToSquared(playerAtCut)-b.point.world.distanceToSquared(playerAtCut));
  const trunks=nearby.filter(n=>n.station.log || n.station.axis.stem!==undefined);
  const same=trunks.filter(n=>saw.log ? n.station.log?.shape===saw.log.shape && n.station.stemIndex===saw.kerf.stem
    : n.station.axis===saw.kerf.axis);
  const nearest=same.sort((a,b)=>b.station.length-a.station.length)[0] ?? trunks[0] ?? nearby[0];
  assert.ok(nearest,'доступна следующая точка на древесине того же дерева');
  if(nearest.point.kind==='log') {
    assert.ok(next.log===nearest.point.log);
    assert.equal(next.kerf.row,nearest.point.logRow);
  } else {
    assert.ok(next.limb===nearest.point.limb);
    assert.equal(next.kerf.s,nearest.point.s);
  }
  if(mobile) {
    assert.ok(get('engineering-stand').classList.contains('ms-open'),'панель пиления остаётся открытой');
    assert.ok(!document.body.classList.contains('walking-mode'),'панель ходьбы не включается');
  }
  const depthBeforeIdle=next.depth;
  let expectedDepth=depthBeforeIdle;
  if(cut===0) {
    const targetBody=tree.world.bodies.find(body=>next.log
      ? body.voxels===next.log||body.logs?.includes(next.log)
      : body.limb===next.limb||body.limbs?.includes(next.limb));
    assert.ok(targetBody?.settlingGroup,'следующая точка находится на ещё оседающем фрагменте');
    const group=targetBody.settlingGroup;
    assert.ok([...group].some(body=>body!==targetBody),'оседает и другая отделённая часть');
    for(let i=0;i<25;i++) {
      targetBody.velocity.set(.2,0,0);targetBody.wake();tick();
    }
    const beforeBody=targetBody.position.clone(),beforePlayer=game.probe().player.pos.clone();
    const beforeSaw=scene.getObjectByName('saw').position.clone(),beforeCamera=camera.position.clone();
    const blade = scene.getObjectByName('saw');
    const relativePose = () => {
      const group = (next.log ?? next.limb).group;
      return group.matrixWorld.clone().invert().multiply(blade.matrix);
    };
    blade.updateMatrix();
    const relative = relativePose();
    targetBody.velocity.set(.2,0,0);
    targetBody.spin.set(0,.35,0);
    targetBody.wake();
    for(let i=0;i<4;i++) {
      tick();
      blade.updateMatrix();
      const current = relativePose();
      assert.ok(current.elements.every((x,j)=>Math.abs(x-relative.elements[j])<1e-6),
        'пила сохраняет положение и угол в пропиле при переносе и повороте оседающего фрагмента');
    }
    assert.ok(targetBody.position.distanceTo(beforeBody)>.001,'выбранный фрагмент продолжает двигаться');
    assert.equal(game.probe().saw,next,'движение фрагмента не заменяет выбранный пропил');
    assert.ok(game.probe().player.pos.distanceTo(beforePlayer)>.001,'камера следует за движущимся фрагментом');
    assert.ok(camera.position.distanceTo(beforeCamera)>.001,'положение камеры следует за фрагментом');
    assert.ok(scene.getObjectByName('saw').position.distanceTo(beforeSaw)>.001,'пила следует за фрагментом');
    const fullHeight={...game.engineeringAccessRange(),min:-100,max:100};
    const liveNode=()=>spatialNodes(tree,fullHeight).find(({station,row,point})=>
      station.body===targetBody&&(next.log
        ? station.kind==='log'&&station.log===next.log&&row===next.kerf.row
        : station.kind==='branch'&&station.limb===next.limb&&Math.abs(point.s-next.kerf.s)<1e-6));
    const movedNode=liveNode();
    assert.ok(movedNode,'выбранная точка продолжает существовать после движения');
    assert.ok(scene.getObjectByName('saw').position.distanceTo(movedNode.point.world)<.8,
      'пила остаётся у выбранной точки после её движения');
    assert.ok(camera.getWorldDirection(new THREE.Vector3())
      .dot(movedNode.point.world.clone().sub(camera.position).normalize())>.99,
    'камера продолжает смотреть на движущуюся точку');
    targetBody.velocity.set(0,0,0);targetBody.spin.set(0,0,0);targetBody.wake();
    key('keydown','Space');
    for(let i=0;i<50&&next.depth===0;i++)tick();
    assert.ok(next.depth>0,'следующий пропил можно начать до завершения оседания');
    key('keyup','Space');
    const depth=next.depth;
    for(let i=0;i<1000&&group.size;i++)tick();
    assert.equal(group.size,0,'прежние части осели независимо от нового пропила');
    assert.equal(game.probe().saw,next,'окончание оседания не переключило активную точку');
    assert.equal(next.depth,depth,'окончание оседания сохранило глубину текущего пропила');
    assert.equal(game.probe().mode,'aim','после оседания текущий пропил можно продолжить');
    expectedDepth=depth;
  } else {
    for(let i=0;i<25;i++) tick();
  }
  assert.equal(next.depth,expectedDepth,'без нового нажатия выбранный пропил не продолжается');
  assert.equal(game.probe().mode,'aim','пила готова к следующему резу');
  assert.ok(scene.getObjectByName('saw').visible,'рабочая модель пилы видима');
  const currentNode=spatialNodes(tree,{...game.engineeringAccessRange(),min:-100,max:100}).find(({station,row,point})=>
    station.body&&(next.log
      ? station.kind==='log'&&station.log===next.log&&row===next.kerf.row
      : station.kind==='branch'&&station.limb===next.limb&&Math.abs(point.s-next.kerf.s)<1e-6));
  assert.ok(currentNode,'после движения фрагмента доступна та же точка');
  assert.ok(scene.getObjectByName('saw').position.distanceTo(currentNode.point.world)<.8,
    'пила переместилась к выбранной точке');
  assert.ok(camera.getWorldDirection(new THREE.Vector3())
    .dot(currentNode.point.world.clone().sub(camera.position).normalize())>.99,'камера направлена на новую точку');
  if(mobile) {
    assert.equal(speed.valueAsNumber,3,'выбранная скорость сохраняется');
    assert.ok(stand.querySelector('.ms-pitch input').disabled,'наклон лежащей древесины остаётся выключенным');
    assert.ok(stand.querySelector('.ms-track input').disabled,'нажим лежащей древесины остаётся выключенным');
    assert.ok(created.find(element=>element.className==='ms-points').circles.includes(8),
      'выбранная точка отображается на рабочей разметке');
  }
  key('keyup','Space');
}
assert.ok(consecutiveCuts>=3,'несколько последовательных пропилов выполнены до исчерпания доступных точек');
console.log(`Вариант клёна ${fixture??'20-0'}, валка ${fallAxisArg}, позиция (${startX}, ${startZ}): завершено последовательных пропилов — ${consecutiveCuts}.`);
for(let cut=0;cut<20 && game.probe().saw;cut++) {
  const saw=game.probe().saw;
  key('keydown','Space');
  for(let i=0;i<1000 && game.probe().saw===saw;i++) tick();
  assert.ok(saw.kerf.through,'очередной пропил завершён');
  key('keyup','Space');
  if(stand.dataset.phase==='work') assert.ok(game.probe().saw,'следующая точка выбрана сразу');
}
assert.equal(stand.dataset.phase,'survey','если доступных точек больше нет, возвращается ходьба');
for(let i=0;i<100;i++)tick();
assert.equal(stand.dataset.phase,'survey','оседание не возобновляет разделку после её завершения');
assert.equal(game.probe().mode,'free');
assert.equal(game.probe().saw,null);

// Повторяем валку у исходного дерева независимо от того, где закончилась разделка.
game.enter({x:startX,z:startZ},Math.PI/2,false,false);
await game.regrow(()=>27/2**32);
bench.start();
const secondTree=game.probe().round;
study.fell(fallDirection.clone());
game.leave();
for(let i=0;i<180 && !secondTree.done;i++) game.tick(now+=40,.04);
assert.ok(secondTree.done);
bench.landed();
get('eng-cleanup-manual').onclick();
game.enter({x:startX,z:startZ},Math.PI/2,false,false);
get('eng-approach').onclick();
for(let i=0;i<25;i++) tick();
const lastSaw=game.probe().saw;
key('keydown','Space');
for(let i=0;i<1000 && game.probe().saw===lastSaw;i++) tick();
assert.equal(lastSaw.separated,true);
const lastSettling=secondTree.world.bodies.find(body=>body.settlingGroup);
assert.ok(lastSettling,'отход проверяется пока древесина ещё оседает');
lastSettling.velocity.set(.5,.2,0);lastSettling.wake();
if(mobile) stand.querySelector('.ms-out').onclick();
else get('eng-back').onclick();
key('keyup','Space');
assert.equal(stand.dataset.phase,'survey','«Отойти» работает, пока древесина оседает');
assert.equal(game.probe().mode,'free');
for(let i=0;i<100;i++) tick();
assert.equal(stand.dataset.phase,'survey','после отхода разделка не возобновляется сама');
assert.equal(lastSettling.settlingGroup,null,'оседание продолжается после отхода');
}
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
