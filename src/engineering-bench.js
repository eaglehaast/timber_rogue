import * as THREE from 'three';
import { ENGINEERING_RING_STEP, ringHeights, pointAzimuth, wrapPointIndex, trunkSurfacePoint } from './engineering-geometry.js';
import { pointKeys, stepAngle } from './engineering-input.js';
import { pointAt, girth } from './maple.js';
import { crownEnvelope, paintDrawing, drawPlan, drawSection } from './engineering-drawing.js';
import { fallDirection } from './physics.js';
import { engineeringMassShadow } from './engineering-mass-shadow.js';
import { gapSides } from './engineering-gap.js';

const $ = name => document.getElementById('eng-' + name);
const heights = ringHeights();
const signed = n => (n > 0 ? '+' : '') + Math.round(n) + '°';
const decimal = n => n.toLocaleString('ru', { maximumFractionDigits: 1 });
const V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const TAU = 2*Math.PI;
const closest = (items, value) => items.reduce((a,b) => Math.abs(b-value)<Math.abs(a-value)?b:a);

export function supportStatus(lean, sec) {
  if (!lean) return null;
  const label=sec.intact.length
    ? lean.balanced?'Равновесие':lean.load>=.8?'Близко к пределу':lean.load>=.6?'Опора ослаблена':'Опора устойчива'
    : lean.balanced?'Равновесие на спиле':'Опора на спиле';
  return label+' · '+decimal(Math.floor(lean.load*1000)/10)+'% предела';
}

// Кольца одной доступной ветви. Высота и толщина проверяются на живой древесине.
function branchStations(tree, range, player) {
  let nearest = Infinity, result;
  tree.stems.forEach((stem,stemIndex) => {
    for (const limb of [stem.crown, ...stem.lows.map(low=>low.limb)]) {
      limb.group.updateWorldMatrix(true,false);
      for (const part of limb.parts) {
        const axis=part.axis;
        if (axis.level===0) continue;
        const rows=[];
        const first = Math.max(limb.root(axis), part.from) + .025;
        for (let i=0; first+i*ENGINEERING_RING_STEP < part.to-.06; i++) {
          const s=first+i*ENGINEERING_RING_STEP, q=pointAt(axis,s);
          if(q.r<.025) break;
          const world=limb.group.localToWorld(q.p.clone());
          if(world.y<range.min || world.y>range.max || Math.hypot(world.x-tree.base.x,world.z-tree.base.z)>1.65) continue;
          rows.push(i);
        }
        if(!rows.length) continue;
        const at=limb.group.localToWorld(pointAt(axis,first+rows[0]*ENGINEERING_RING_STEP).p.clone());
        const distance=Math.hypot(at.x-player.pos.x,at.z-player.pos.z);
        if(distance<nearest) {nearest=distance; result={kind:'branch',stemIndex,axis,limb,rows,first};}
      }
    }
  });
  return result;
}

function contact(tree, station, row, side, offset=0) {
  const azimuth=pointAzimuth(side);
  if(station.kind==='branch') {
    const {limb,axis}=station, s=station.first+row*ENGINEERING_RING_STEP, q=pointAt(axis,s);
    const radial=q.n.clone().multiplyScalar(Math.cos(azimuth)).addScaledVector(q.b,Math.sin(azimuth));
    const local=q.p.clone().addScaledVector(radial,girth(axis,q,azimuth)+offset);
    const world=limb.group.localToWorld(local.clone());
    return {...station,s,azimuth,radial,contact:local,world,y:world.y};
  }
  const y=heights[row], stem=tree.shape.stems[station.stemIndex];
  const p=trunkSurfacePoint(stem,y,azimuth,offset);
  return {...station,y,azimuth,world:V(p.x,p.y,p.z).add(tree.base)};
}

// Только текущий пояс и две соседние шкалы. Штрихи лежат на коре и скрываются её обратной стороной.
function makeGrid() {
  const group=new THREE.Group(), materials=[
    new THREE.LineBasicMaterial({color:0xffe6a1}),
    new THREE.LineBasicMaterial({color:0xd9e6d9,transparent:true,opacity:.76,depthWrite:false}),
  ];
  function clear() {for(const child of [...group.children]) {child.geometry.dispose();child.removeFromParent();}}
  function draw(tree,station,row,side) {
    clear();
    for(const level of station.rows.filter(r=>Math.abs(r-row)<=1)) {
      const current=level===row, vertices=[];
      for(let i=0;i<8;i++) {
        const at=(s,d=.009)=>contact(tree,station,level,s,d).world;
        if(current) for(let j=0;j<5;j++) vertices.push(at(i+j/5),at(i+(j+1)/5));
        const start=at(i, .010), end=start.clone();
        const along=station.kind==='branch' ? pointAt(station.axis,station.first+level*ENGINEERING_RING_STEP).t.clone().transformDirection(station.limb.group.matrixWorld) : V(0,1,0);
        const size=current && i===side ? .022 : .010;
        vertices.push(start.addScaledVector(along,-size),end.addScaledVector(along,size));
      }
      group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),materials[current?0:1]));
    }
  }
  return {group,draw,clear};
}

function makeSector() {
  const group = new THREE.Group();
  const arc = Array.from({length: 25}, (_,i) => V(Math.cos(i*Math.PI/48),0,Math.sin(i*Math.PI/48)));
  const positions = [V(), ...arc];
  const fan = new THREE.BufferGeometry().setFromPoints(positions);
  fan.setIndex(arc.slice(1).flatMap((_,i) => [0,i+1,i+2]));
  const fill = new THREE.Mesh(fan, new THREE.MeshBasicMaterial({
    color: 0xac5931, opacity: .19, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints([...positions,V()]),
    new THREE.LineBasicMaterial({color:0x9c4927}));
  const arrow = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(),V(1),V(.90,0,.035),V(1),V(.90,0,-.035)]),outline.material);
  group.add(fill,outline,arrow);
  let angle;
  return {group, update(tree,{dir,reach,half}) {
    group.visible = dir.lengthSq()>0;
    group.position.copy(tree.base); group.position.y+=.018;
    group.rotation.y=-Math.atan2(dir.z,dir.x); group.scale.setScalar(reach);
    if(half===angle) return;
    angle=half;
    for(const geometry of [fan,outline.geometry]) {
      const points=geometry.attributes.position;
      for(let i=0;i<arc.length;i++) {
        const a=(i/12-1)*half; points.setXYZ(i+1,Math.cos(a),0,Math.sin(a));
      }
      points.needsUpdate=true; geometry.computeBoundingSphere();
    }
  }};
}

function makeGapArrows(scene) {
  const group = new THREE.Group();
  const shapes = [false,true].map(opening=>[-1,1].map(sign=>{
    const from=sign*(opening?.025:.075), to=sign*(opening?.075:.025);
    return new THREE.BufferGeometry().setFromPoints([V(0,0,from),V(0,0,to),V(0,0,to),V(.012,0,to-sign*.012),
      V(0,0,to),V(-.012,0,to-sign*.012)]);
  }));
  const sides = [0,1].map(() => {
    const arrows = [-1,1].map(() => {
      const line = new THREE.LineSegments(shapes[0][0],
        new THREE.LineBasicMaterial({ depthTest: false, depthWrite: false }));
      line.renderOrder = 1000;
      group.add(line);
      return line;
    });
    return arrows;
  });
  scene.add(group);
  return {
    update(tree,saw,samples,active) {
      group.visible=active;
      if(!active)return;
      tree.root.updateWorldMatrix(true,false);
      const rotation=tree.root.getWorldQuaternion(new THREE.Quaternion()).multiply(saw.q);
      samples.forEach((sample,i)=>{
        const visible=Boolean(sample && Math.abs(sample.change)>=.001);
        for(const [j,line] of sides[i].entries()) {
          line.visible=visible;
          if(!visible)continue;
          const opening=sample.change>0;
          line.geometry=shapes[Number(opening)][j];
          line.material.color.setHex(opening?0x218b50:0xc52f25);
          line.position.copy(tree.root.localToWorld(sample.point.clone()));
          line.quaternion.copy(rotation);
        }
      });
    },
    hide() { group.visible=false; },
  };
}

export function engineeringBench({game,camera,canvas,scene,reset,obstacles}) {
  const grid=makeGrid(), sector=makeSector(), shadow=engineeringMassShadow(scene), arrows=makeGapArrows(scene), history=new Map(), drawing=$('drawing'), plan=$('plan'), pin=$('pin');
  scene.add(grid.group,sector.group);
  const stand=document.getElementById('engineering-stand');
  let tree, envelope, bodyMask, stations=[], station, row, side, point, tilt=0;
  let phase='survey', view='plan', orbit=null, owner=null, look=null, clock=0, previousDrawing='', forecast;
  let stickDirection='', repeatIn=0;
  const state=()=>game.probe();
  const key=()=>[station.stemIndex,station.axis?.id??'ствол',station.kind==='branch'?point.s:row,side].join('/');
  function inventory() {
    const range=game.engineeringAccessRange();
    const rows=heights.flatMap((h,i)=>h>=range.min && h<=range.max?[i]:[]);
    stations=tree.shape.stems.map((_,stemIndex)=>({stemIndex,rows}));
    const branch=branchStations(tree,range,state().player);
    if(branch) stations.push(branch);
    $('target').replaceChildren(...stations.map((s,i)=>new Option(s.kind==='branch'?'Ветвь':'Ствол '+(s.stemIndex+1),i)));
  }
  function status(title,hint='') { $('status').textContent=title; $('hint').textContent=hint; }
  function stop() { if(owner!==null) game.release(); owner=null; $('saw').classList.remove('pressed'); }
  function storeCut() {
    const saw=state().saw;
    if(!saw?.depth) return;
    const saved=(history.get(key())??[]).filter(c=>c.saw!==saw);
    saved.push({saw,tilt}); history.set(key(),saved);
  }
  function tab(name) {
    view=name;
    $('cut-tab').setAttribute('aria-pressed',String(name==='cut'));
    $('plan-tab').setAttribute('aria-pressed',String(name==='plan'));
    $('section').hidden=name!=='cut';
    previousDrawing='';
  }
  function sync() {
    const working=phase==='work', saw=state().saw;
    stand.dataset.phase=phase;
    grid.group.visible=working;
    pin.hidden=!working;
    $('back').hidden=$('work').hidden=!working;
    $('survey').hidden=phase!=='survey'; $('cut-tab').disabled=!working;
    $('crouch').textContent=state().player.crouch?'Встать':'Присесть';
    if(!working) {tab('plan');return;}
    $('station').textContent=decimal(point.y*100)+' см · '+(side+1)+'/8';
    $('angle').textContent=signed(tilt);
    $('angle-label').textContent=station.kind==='branch'?'Поворот в сечении':'Наклон шины';
    $('minus').disabled=tilt<=-44.99; $('plus').disabled=tilt>=44.99;
    stand.querySelector('[data-step="up"]').disabled=row===station.rows.at(-1);
    stand.querySelector('[data-step="down"]').disabled=row===station.rows[0];
    $('new').disabled=!saw?.depth;
    $('previous').hidden=!(history.get(key())??[]).some(c=>c.saw!==saw);
  }
  function startOrbit() {
    const {player}=state(), center=point.world.clone();
    const desired=station.kind==='branch'? Math.atan2(player.pos.z-center.z,player.pos.x-center.x) : point.azimuth;
    const angle=Math.atan2(player.pos.z-center.z,player.pos.x-center.x);
    const focus=camera.getWorldDirection(V()).multiplyScalar(Math.max(1,camera.position.distanceTo(center))).add(camera.position);
    orbit={center,focus,angle,delta:Math.atan2(Math.sin(desired-angle),Math.cos(desired-angle)),
      distance:Math.hypot(player.pos.x-center.x,player.pos.z-center.z), t:0};
  }
  function seat(s, r, index, useSaved=true) {
    stop(); if(phase==='work' && point) {storeCut();game.clearEngineeringCut();}
    station=s; row=r; side=index; point=contact(tree,s,r,index);
    const saved=useSaved && history.get(key())?.at(-1);
    tilt=saved?.tilt??tilt;
    game.setEngineeringCut({...point,tilt,resume:saved?.saw});
    phase='work'; grid.draw(tree,s,r,index);
    $('target').value=String(stations.indexOf(s));
    $('message').textContent=''; startOrbit(); sync(); previousDrawing='';
  }
  function approach() {
    if(phase!=='survey') return;
    inventory();
    const {pos}=state().player;
    const a=Math.atan2(pos.z-tree.base.z,pos.x-tree.base.x);
    const nearestSide=wrapPointIndex(Math.round(a*8/TAU),0);
    const s=stations[0]; tilt=0;
    seat(s,closest(s.rows,7),nearestSide); tab('cut');
    stickDirection='enter';
    status('У ствола',document.body.classList.contains('touch')?'Круг — выбрать точку · удерживай кору, чтобы пилить':'WASD — точка · Q / E — наклон · пробел — пилить');
  }
  function leave(message='') {
    if(phase!=='work') return;
    stop();storeCut();game.clearEngineeringCut();
    const p=state().player, a=Math.atan2(p.pos.z-tree.base.z,p.pos.x-tree.base.x);
    game.setEngineeringPose(V(tree.base.x+2.7*Math.cos(a),0,tree.base.z+2.7*Math.sin(a)), Math.PI/2-a,0);
    phase='survey';orbit=point=null;
    status('Осмотр дерева','Подойди к дереву или нажми «Подойти к стволу»');
    $('message').textContent=message;sync();
  }
  function step(direction) {
    if(phase!=='work'||owner!==null)return;
    const i=station.rows.indexOf(row), delta=direction==='up'?1:direction==='down'?-1:0;
    const next=station.rows[THREE.MathUtils.clamp(i+delta,0,station.rows.length-1)];
    // У наблюдателя перед корой обход вправо уменьшает азимут.
    const nextSide=wrapPointIndex(side,direction==='right'?-1:direction==='left'?1:0);
    if(next!==row||side!==nextSide) seat(station,next,nextSide);
  }
  function angle(direction) {
    if(phase!=='work'||owner!==null)return;
    const desired=stepAngle(tilt,direction);
    tilt+=game.tiltEngineeringCut(desired-tilt);
    $('message').textContent=Math.abs(desired-tilt)>.05?'Шину держат стенки пропила. Для другой плоскости начни новый пропил.':'';
    sync(); previousDrawing='';
  }
  function begin(id) {
    if(phase!=='work'||owner!==null||!state().saw)return;
    owner=id; $('saw').classList.add('pressed');
    if(orbit.t===1) game.press();
  }
  function bindSaw(el) {
    el.addEventListener('pointerdown',e=>{
      if(phase!=='work'||e.button!==0||owner!==null) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);begin(e.pointerId);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) el.addEventListener(type,e=>{
      if(e.pointerId===owner) {stop();sync();}
    });
  }
  bindSaw(canvas);bindSaw($('saw'));
  canvas.addEventListener('pointerdown',e=>{
    if(phase!=='survey'||e.button!==0 || look) return;
    look={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(phase==='survey'&&look?.id===e.pointerId) {
      game.look((e.clientX-look.x)*.005,(e.clientY-look.y)*.004);look.x=e.clientX;look.y=e.clientY;
    }
  });
  canvas.addEventListener('lostpointercapture',()=>{look=null;});
  $('target').onchange=()=>{
    if(phase!=='work')return;
    const s=stations[Number($('target').value)]; seat(s,closest(s.rows,s.kind==='branch'?s.rows[0]:row),side);
  };
  for(const button of stand.querySelectorAll('[data-step]')) button.onclick=()=>step(button.dataset.step);
  $('minus').onclick=()=>angle(-1);$('plus').onclick=()=>angle(1);
  $('back').onclick=()=>leave();$('approach').onclick=approach;
  $('crouch').onclick=()=>{game.setEngineeringCrouch(!state().player.crouch);sync();};
  $('plan-tab').onclick=()=>tab('plan');$('cut-tab').onclick=()=>tab('cut');
  $('new').onclick=()=>{seat(station,row,side,false);$('message').textContent='Новая плоскость. Предыдущий пропил сохранён.';};
  $('previous').onclick=()=>{
    const saved=(history.get(key())??[]).filter(c=>c.saw!==state().saw).at(-1);
    if(!saved)return;
    stop();storeCut();game.clearEngineeringCut();tilt=saved.tilt;
    game.setEngineeringCut({...point,tilt,resume:saved.saw});sync();previousDrawing='';
  };
  $('reset').onclick=async()=>{
    stop();phase='reset';sync();$('reset').disabled=true;
    try {await reset();start();} finally {$('reset').disabled=false;}
  };
  addEventListener('keydown',e=>{
    if(phase!=='work'||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('select,input,textarea'))return;
    if(pointKeys[e.code]) step(pointKeys[e.code]);
    else if(e.code==='KeyQ'||e.code==='KeyE') angle(e.code==='KeyQ'?-1:1);
    else if(e.code==='Escape')leave();
    else if(e.code==='Space'||(e.code==='Enter'&&e.target===$('saw'))) {if(!e.repeat)begin(e.code);}
    else return;
    e.preventDefault();
  });
  addEventListener('keyup',e=>{if(owner===e.code){stop();sync();}});
  addEventListener('blur',stop); document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  function start() {
    tree=state().trees[0]; phase='survey'; history.clear(); point=orbit=null; bodyMask=null;
    $('plan-legend').textContent=(obstacles.some(o=>o.kind==='fence')?'Дом и забор':'Дом')+' · штриховка — сектор · ▲ — игрок';
    shadow.update(tree);
    game.enter({x:tree.base.x,z:tree.base.z+4.4},0,document.body.classList.contains('touch'),false);
    game.setEngineeringCrouch(false);game.setEngineeringPose(state().player.pos,0,.12);
    status('Осмотр дерева','Подойди к дереву или нажми «Подойти к стволу»');
    $('message').textContent=''; sector.group.visible=true;sync();read(true);
  }
  function finish(title) {
    phase='done';stop();look=point=orbit=null;sector.group.visible=false;shadow.hide();arrows.hide();sync();status(title,'');
    $('message').textContent='Сбрось стенд, чтобы повторить опыт.';if(forecast) read(true);
  }
  function read(force=false) {
    const {saw,player,trees}=state();
    if(bodyMask!==tree.body) {envelope=crownEnvelope(tree);bodyMask=tree.body;}
    const direction=tree.lean
      ? tree.lean.balanced ? tree.lean.u.clone() : fallDirection(tree.lean)
      : tree.com.clone().add(tree.sway).setY(0).normalize();
    const reach=Math.max(.1,envelope.height-(tree.voxels.cutHigh>=0 ? (tree.voxels.middle+.5)*.01 : station?.kind==='branch'?0:point?.y??0));
    forecast={dir:direction,reach,half:Math.atan2(envelope.spread,reach)};
    if(phase!=='done')sector.update(tree,forecast);
    paintDrawing(plan,g=>drawPlan(g,tree,envelope,forecast,player,obstacles,trees));
    const section=view==='cut'&&saw;
    const a=section?decimal(saw.depth*100)+' см':Math.round(tree.mass)+' кг';
    const b=section?signed(tilt):decimal(THREE.MathUtils.radToDeg(Math.atan2(Math.hypot(tree.com.x,tree.com.z),tree.com.y)))+'°';
    $('label-a').textContent=section?'Глубина пропила':'Расчётная масса';$('value-a').textContent=a;
    $('label-b').textContent=section?(station.kind==='branch'?'Поворот шины':'Наклон шины'):'Наклон к центру масс';$('value-b').textContent=b;
    const support=$('support'), status=supportStatus(tree.lean,tree.sec);
    support.hidden=status===null || phase==='done';
    if(!support.hidden) support.textContent=status;
    const stamp=section?[key(),tree.voxels.version,saw.kerf?.left,saw.depth,tilt].join('|'):'';
    if(section&&!force&&stamp===previousDrawing) return;
    previousDrawing=stamp;
    if(section) paintDrawing(drawing,g=>drawSection(g,tree,point,saw));
    if(phase==='work') {
      $('new').disabled=!saw?.depth;
      if(!saw?.limb && tree.squeeze) $('message').textContent='Щель сужается под весом древесины.';
      else if($('message').textContent==='Щель сужается под весом древесины.') $('message').textContent='';
    }
  }
  function tick(dt) {
    shadow.update(tree);
    const {player,saw}=state();
    const bar=game.engineeringBar();
    const show=phase==='work' && owner!==null && saw && !saw.limb;
    const samples=show?gapSides(tree,saw,bar.length,bar.width):[];
    arrows.update(tree,saw,samples,show);
    $('gap-legend').hidden=!samples.some(sample=>sample && Math.abs(sample.change)>=.001);
    if(phase==='survey' && Math.hypot(player.pos.x-tree.base.x,player.pos.z-tree.base.z)<1.76) approach();
    if(phase==='work'&&!state().saw) {leave('Участок отделился.');bodyMask=null;return;}
    if(phase==='work') {
      const stick=game.engineeringStick;
      const travel=Math.max(Math.abs(stick.side),Math.abs(stick.ahead));
      if(travel<.35) stickDirection='';
      if(travel>.55 && stickDirection!=='enter') {
        const direction=Math.abs(stick.side)>Math.abs(stick.ahead)?(stick.side>0?'right':'left'):(stick.ahead>0?'up':'down');
        repeatIn-=dt;
        if(stickDirection!==direction || repeatIn<=0) {
          step(direction);repeatIn=direction===stickDirection?.34:.5;stickDirection=direction;
        }
      }
      const o=orbit, old=o.t;
      o.t=Math.min(1,o.t+dt/(o.distance>2.3?.85:.46));
      const k=THREE.MathUtils.smoothstep(o.t,0,1), a=o.angle+o.delta*k;
      if(station.kind==='branch') o.center.copy(station.limb.group.localToWorld(point.contact.clone()));
      const r=THREE.MathUtils.lerp(o.distance,1.42,k);
      const pos=V(o.center.x+Math.cos(a)*r,0,o.center.z+Math.sin(a)*r);
      const focus=o.focus.clone().lerp(o.center,k), d=focus.sub(pos.clone().setY(player.eye));
      game.setEngineeringPose(pos,Math.atan2(-d.x,-d.z),Math.atan2(d.y,Math.hypot(d.x,d.z)));
      if(old<1&&o.t===1&&owner!==null)game.press();
      camera.updateMatrixWorld();const anchor=o.center.clone().project(camera);
      pin.style.left=(anchor.x+1)*50+'%';pin.style.top=(1-anchor.y)*50+'%';
      pin.querySelector('span').textContent=decimal(point.y*100)+' см';
    }
    clock+=dt;if(clock>=.1) {clock=0;read();}
  }
  return {start,finish,tick};
}
