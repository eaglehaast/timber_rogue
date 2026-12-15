import * as THREE from 'three';
import { walkingPanel } from './mobile-walk.js';
import { mobileSaw } from './mobile-saw.js';
import { markFallArea } from './mobile-sector.js';
import { ENGINEERING_RING_STEP, ringHeights, pointAzimuth, trunkSurfacePoint } from './engineering-geometry.js';
import { pointKeys, stepAngle } from './engineering-input.js';
import { pointAt, girth } from './maple.js';
import { VOXEL } from './trunk.js';
import { hitLog } from './log-cut.js';
import { crownEnvelope, paintDrawing, drawPlan, drawSection } from './engineering-drawing.js';
import { fallDirection } from './physics.js';
import { engineeringMassShadow } from './engineering-mass-shadow.js';
import { gapSides } from './engineering-gap.js';
import { updateCleanupVisibility } from './stand-view.js';
import { formatWoodLength, woodLengths } from './engineering-length.js';

const $ = name => document.getElementById('eng-' + name);
const heights = ringHeights();
const signed = n => (n > 0 ? '+' : '') + Math.round(n) + '°';
const decimal = n => n.toLocaleString('ru', { maximumFractionDigits: 1 });
const V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const NAVIGATION_TIE = 1e-6;
const MIN_DETACHED_LENGTH = .5;
const FALLEN_STEM_STEP = .5;
const identities = new WeakMap();
let nextIdentity = 0;
const identity = object => {
  if (!identities.has(object)) identities.set(object, ++nextIdentity);
  return identities.get(object);
};

export function formatTreeTilt(tilt) {
  if(tilt===0) return 'Дерево прямое';
  const degrees=Math.round(THREE.MathUtils.radToDeg(tilt));
  return degrees+'°';
}

export function remainingStrength(tree) {
  const {lean,sec}=tree;
  const fullStandingMask=(1<<tree.stems.length)-1;
  if(tree.stems.length && tree.voxels.cutHigh===-1 && tree.standing===fullStandingMask)
    return {percent:100,color:'green'};
  if (!lean || !sec || !sec.intact.length || lean.load == null) return null;
  if (!Number.isFinite(lean.load)) throw new Error(`remainingStrength: неверная нагрузка ${lean.load}`);
  const used=THREE.MathUtils.clamp(lean.load,0,1);
  return { percent: (1-used)*100, color: used>=.8?'red':used>=.6?'ochre':'green' };
}

export function showGapArrows(phase, saw) {
  return phase==='work' && Boolean(saw && !saw.limb && !saw.kerf && saw.depth>0);
}

export function gapIndicator(sample, previous, dt) {
  const change=sample?.change;
  const state=change==null || Math.abs(change)<.001 ? 'neutral' : change>0 ? 'opening' : 'compression';
  const pulse=state==='neutral' ? 0 : state!==previous.state ? .4 : Math.max(0,previous.pulse-dt);
  const label=state==='neutral' ? '' : (change>0?'+':'−')+Math.round(Math.abs(change)*1000)+' мм';
  return {state,pulse,label};
}

function hasTrunkWood(tree, stem, point, azimuth) {
  const y=point.y-tree.base.y, radius=stem.outline(azimuth,y), center=stem.center(y);
  const direction=V(Math.cos(azimuth),0,Math.sin(azimuth));
  const tangent=V(-direction.z,0,direction.x);
  for(const across of [-VOXEL,0,VOXEL]) for(let depth=VOXEL/2;depth<radius;depth+=VOXEL/2) {
    const local=center.clone().addScaledVector(direction,radius-depth).addScaledVector(tangent,across);
    local.y=y;
    if(stem.contains(local.x,local.y,local.z)
      && (tree.voxels===tree.plain || tree.voxels.solid(local))) return true;
  }
  return false;
}

function spatialStations(tree, range) {
  const stations=[];
  tree.shape.stems.forEach((stem,stemIndex) => {
    const stump=tree.stumps[stemIndex], standing=Boolean(tree.standing & (1<<stemIndex));
    if(!standing && stump===undefined) return;
    const rows=heights.flatMap((height,index)=>
      height+tree.base.y>=range.min && height+tree.base.y<=range.max
        && (stump===undefined || height<=stump) ? [index] : []);
    if(rows.length) stations.push({kind:'trunk',stemIndex,rows});
  });
  tree.stems.forEach((stem,stemIndex) => {
    if(!(tree.standing & (1<<stemIndex)) || tree.done && (tree.body & (1<<stemIndex))) return;
    for(const limb of [stem.crown,...stem.lows.map(low=>low.limb)]) {
      limb.group.updateWorldMatrix(true,false);
      for(const part of limb.parts) {
        const axis=part.axis, attachment=limb.group.localToWorld(
          pointAt(axis,Math.max(limb.root(axis),part.from)).p.clone());
        const attachmentRow=heights.reduce((best,height,index)=>
          Math.abs(height+tree.base.y-attachment.y)<Math.abs(heights[best]+tree.base.y-attachment.y)
            ? index : best,0);
        const first=Math.max(limb.root(axis),part.from)+.025, rows=[];
        for(let i=0;first+i*ENGINEERING_RING_STEP<part.to-.06;i++) {
          const s=first+i*ENGINEERING_RING_STEP,q=pointAt(axis,s);
          if(q.r<.025) break;
          const world=limb.group.localToWorld(q.p.clone());
          if(world.y<range.min || world.y>range.max
            || Math.hypot(world.x-tree.base.x,world.z-tree.base.z)>1.65) continue;
          rows.push(i);
        }
        if(rows.length) stations.push({kind:'branch',stemIndex,axis,limb,part,rows,first,attachmentRow});
      }
    }
  });
  for(const body of tree.world.bodies) {
    for(const limb of body.limbs ?? (body.limb ? [body.limb] : [])) {
      limb.group.updateWorldMatrix(true,false);
      for(const part of limb.parts) {
        const axis=part.axis, first=Math.max(limb.root(axis),part.from), rows=[];
        const stem=axis.stem!==undefined, topOnly=true;
        const candidates=[];
        const short=body.limb && body.limb.parts[0].to-body.limb.parts[0].from<MIN_DETACHED_LENGTH;
        if(stem && !short) {
          for(let s=first+FALLEN_STEM_STEP;s<=part.to-MIN_DETACHED_LENGTH+1e-6;s+=FALLEN_STEM_STEP)
            candidates.push(s);
        } else if(!stem && !short && !part.cutFrom && first<part.to) candidates.push(first);
        for(const kerf of limb.kerfs) {
          if(kerf.axis===axis && kerf.s>=part.from && kerf.s<part.to)
            candidates.push(kerf.s);
        }
        for(const row of [...new Set(candidates)].sort((a,b)=>a-b)) {
          const s=row, q=pointAt(axis,s), started=limb.kerfs.some(kerf=>kerf.axis===axis && kerf.s===s);
          if(q.r<.05 && !started) continue;
          if(stem && !started && !limb.shape.some(c=>c.axis===axis && s>=c.from-c.r && s<=c.to+c.r)) continue;
          const world=limb.group.localToWorld(q.p.clone());
          if(world.y+q.r<range.min || world.y-q.r>range.max) continue;
          rows.push(row);
        }
        if(rows.length) stations.push({kind:'branch',stemIndex:limb.stem,axis,limb,part,body,rows,first,topOnly});
      }
    }
    for(const log of body.voxels ? [body.voxels] : body.logs ?? []) {
      let low=log.ny, high=-1;
      for(let row=0;row<log.ny;row++) {
        if(![0,4,8,12].some(offset=>log.sums[row*16+offset]>0)) continue;
        low=Math.min(low,row); high=row;
      }
      log.group.updateWorldMatrix(true,false);
      const rows=[], sections=new Map();
      const candidates=new Set(log.cutRows ?? []);
      const step=Math.round(FALLEN_STEM_STEP/VOXEL);
      for(let row=low+step;row<=high-step;row+=step) candidates.add(row);
      for(const row of [...candidates].sort((a,b)=>a-b)) {
        let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
        for(let k=0;k<log.m;k++) for(let i=0;i<log.n;i++) if(log.at(i,row,k)) {
          minX=Math.min(minX,log.x(i));maxX=Math.max(maxX,log.x(i));
          minZ=Math.min(minZ,log.z(k));maxZ=Math.max(maxZ,log.z(k));
        }
        if(!Number.isFinite(minX)) continue;
        const width=maxX-minX+VOXEL, depth=maxZ-minZ+VOXEL;
        const radius=Math.max(width,depth)/2;
        if(Math.min(width,depth)<.1 && !log.cutRows?.has(row)) continue;
        const center=V((minX+maxX)/2,log.y(row),(minZ+maxZ)/2);
        const world=log.group.localToWorld(center.clone());
        if(world.y+radius<range.min || world.y-radius>range.max) continue;
        rows.push(row);sections.set(row,{center,radius});
      }
      if(rows.length) stations.push({kind:'log',log,body,rows,sections,topOnly:true});
    }
  }
  return stations;
}

function pointKey(station,row,side,point) {
  if(station.kind==='log') return `log/${identity(station.log)}/${row}/${side}`;
  if(station.body) return `limb/${identity(station.limb)}/${station.axis.id}/${Math.round(point.s*1e6)}/${side}`;
  return [station.stemIndex,station.axis?.id??'trunk',
    station.axis?Math.round(point.s*1e6):row,side].join('/');
}

export function spatialNodes(tree, range) {
  const nodes=[];
  for(const station of spatialStations(tree,range)) {
    for(const row of station.rows) for(let side=0;side<(station.topOnly?1:8);side++) {
      const point=contact(tree,station,row,side);
      if(!point) continue;
      if(station.body && (point.world.y<range.min || point.world.y>range.max)) continue;
      if(station.kind==='trunk'
        && !hasTrunkWood(tree,tree.shape.stems[station.stemIndex],point,point.azimuth)) continue;
      nodes.push({station,row,side,point});
    }
  }
  return nodes;
}

function adjacentOnStation(from,to) {
  const a=from.station,b=to.station;
  if(!sameStation(from,to)) return false;
  const along=a.kind==='trunk'
    ? Math.abs(from.point.y-to.point.y)
    : Math.abs(from.point.s-to.point.s);
  const around=Math.min((from.side-to.side+8)%8,(to.side-from.side+8)%8);
  if(a.topOnly) return Math.abs(a.rows.indexOf(from.row)-a.rows.indexOf(to.row))===1;
  const step=ENGINEERING_RING_STEP;
  return along<=step+VOXEL/2+1e-6 && around<=1 && (along>1e-6 || around>0);
}

function sameStation(from,to) {
  const a=from.station,b=to.station;
  if(a.kind==='log' || b.kind==='log') return a.kind===b.kind && a.log===b.log;
  return a.kind===b.kind && a.stemIndex===b.stemIndex
    && (a.kind==='trunk' || a.limb===b.limb && a.axis===b.axis && a.part===b.part);
}

function connectedFallen(from,to) {
  const a=from.station,b=to.station;
  if(!a.body || a.body!==b.body) return false;
  if(a.kind==='log' || b.kind==='log') {
    const log=a.kind==='log'?from:to, branch=a.kind==='log'?to:from;
    return branch.station.kind==='branch' && branch.station.axis.stem!==undefined
      && log.row===log.station.rows.at(-1)
      && branch.row===branch.station.rows[0];
  }
  const parent=a.axis===b.axis.parent?from:b.axis===a.axis.parent?to:null;
  if(!parent) return false;
  const child=parent===from?to:from;
  return (parent.station.axis.stem===undefined
      || Math.abs(parent.point.s-child.station.axis.attach)<=FALLEN_STEM_STEP+VOXEL)
    && child.point.s<=child.station.first+.3;
}

export function chooseSpatialNeighbor(current,candidates,direction,camera,reach) {
  const commandX=direction==='left'?-1:direction==='right'?1:0;
  const commandY=direction==='up'?1:direction==='down'?-1:0;
  camera.updateWorldMatrix(true,false);
  const rotation=camera.getWorldQuaternion(new THREE.Quaternion());
  const right=V(1,0,0).applyQuaternion(rotation), up=V(0,1,0).applyQuaternion(rotation);
  let best=null, bestBranch=null, bestCircumference=null;
  for(const node of candidates) {
    if(pointKey(node.station,node.row,node.side,node.point)
      ===pointKey(current.station,current.row,current.side,current.point)) continue;
    if(current.station.kind==='trunk' && node.station.kind==='branch'
      && node.station.attachmentRow!==current.row) continue;
    const delta=node.point.world.clone().sub(current.point.world), distance=delta.length();
    const same=sameStation(current,node);
    const connected=!same && connectedFallen(current,node);
    if(!same && (current.station.body || node.station.body) && !connected) continue;
    if(distance<=1e-6 || !same && distance>reach && !connected
      || same && !adjacentOnStation(current,node)) continue;
    const screenX=delta.dot(right), screenY=delta.dot(up), length=Math.hypot(screenX,screenY);
    const alignment=length<=1e-6 && same && current.station.body
      ? Math.sign(node.point.s-current.point.s)*commandY
      : length>Number.EPSILON ? (screenX*commandX+screenY*commandY)/length : 0;
    if(alignment<=0) continue;
    const candidate={node,alignment,distance};
    if(node.station.kind==='branch' && current.station.kind!=='branch') {
      if(!bestBranch || alignment>bestBranch.alignment+NAVIGATION_TIE
        || Math.abs(alignment-bestBranch.alignment)<=NAVIGATION_TIE && distance<bestBranch.distance)
        bestBranch=candidate;
      continue;
    }
    if(current.station.kind==='trunk' && node.station.kind==='trunk' && same
      && node.row===current.row && node.side!==current.side
      && (!bestCircumference || alignment>bestCircumference.alignment+NAVIGATION_TIE
        || Math.abs(alignment-bestCircumference.alignment)<=NAVIGATION_TIE
          && distance<bestCircumference.distance))
      bestCircumference=candidate;
    if(!best || alignment>best.alignment+NAVIGATION_TIE
      || Math.abs(alignment-best.alignment)<=NAVIGATION_TIE
        && distance<best.distance)
      best=candidate;
  }
  if(bestBranch && best===bestCircumference) return bestBranch.node;
  if(bestBranch && current.station.kind==='trunk' && best
    && sameStation(current,best.node) && best.node.row!==current.row)
    return best.node;
  if(bestBranch && (!best || bestBranch.alignment>best.alignment+NAVIGATION_TIE
    || Math.abs(bestBranch.alignment-best.alignment)<=NAVIGATION_TIE
      && bestBranch.distance<best.distance)) return bestBranch.node;
  return best?.node??bestBranch?.node??null;
}

function contact(tree, station, row, side, offset=0) {
  let azimuth=pointAzimuth(side);
  if(station.kind==='log') {
    const {log,sections}=station, section=sections.get(row);
    if(!section) return null;
    const radial=V(0,1,0).transformDirection(log.group.matrixWorld.clone().invert()).setY(0);
    if(radial.lengthSq()<1e-12) radial.set(1,0,0);
    radial.normalize();
    azimuth=Math.atan2(radial.z,radial.x);
    const start=section.center.clone().addScaledVector(radial,section.radius*2+VOXEL);
    const worldStart=log.group.localToWorld(start.clone());
    const direction=radial.clone().negate().transformDirection(log.group.matrixWorld);
    const hit=hitLog(log,worldStart,direction,section.radius*4+VOXEL*2);
    if(!hit || hit.row!==row) return null;
    const local=log.group.worldToLocal(worldStart.addScaledVector(direction,hit.t));
    local.addScaledVector(radial,offset);
    const world=log.group.localToWorld(local.clone());
    return {...station,s:(log.floor+row+.5)*VOXEL,logRow:row,azimuth,radial,contact:local,world,y:world.y};
  }
  if(station.kind==='branch') {
    const {limb,axis}=station, s=station.topOnly?row:station.first+row*ENGINEERING_RING_STEP, q=pointAt(axis,s);
    let radial;
    if(station.topOnly) {
      radial=V(0,1,0).transformDirection(limb.group.matrixWorld.clone().invert());
      radial.addScaledVector(q.t,-radial.dot(q.t));
      if(radial.lengthSq()<1e-12) radial.copy(q.n);
      radial.normalize();
      azimuth=Math.atan2(radial.dot(q.b),radial.dot(q.n));
    } else radial=q.n.clone().multiplyScalar(Math.cos(azimuth)).addScaledVector(q.b,Math.sin(azimuth));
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
    const currentIndex=station.rows.indexOf(row);
    for(const level of station.rows.filter((_,index)=>Math.abs(index-currentIndex)<=1)) {
      const current=level===row, vertices=[];
      if(station.topOnly) {
        const start=contact(tree,station,level,0,.010)?.world;
        if(start) {
          const along=station.kind==='log' ? V(0,1,0).transformDirection(station.log.group.matrixWorld)
            : pointAt(station.axis,level).t.clone().transformDirection(station.limb.group.matrixWorld);
          const size=current?.022:.010;
          vertices.push(start.clone().addScaledVector(along,-size),start.addScaledVector(along,size));
        }
        group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),materials[current?0:1]));
        continue;
      }
      for(let i=0;i<8;i++) {
        const at=(s,d=.009)=>contact(tree,station,level,s,d)?.world;
        if(!at(i)) continue;
        if(current) {
          for(let j=0;j<5;j++) {
            const a=at(i+j/5),b=at(i+(j+1)/5);
            if(a && b) vertices.push(a,b);
          }
        }
        const start=at(i, .010), end=start.clone();
        const along=station.kind==='branch' ? pointAt(station.axis,station.first+level*ENGINEERING_RING_STEP).t.clone().transformDirection(station.limb.group.matrixWorld)
          : station.kind==='log' ? V(0,1,0).transformDirection(station.log.group.matrixWorld) : V(0,1,0);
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

export function separateGapIndicators(points,width,height) {
  const result=points.map(point=>point && {...point});
  if(!result[0] || !result[1]) return result;
  const dx=result[1].x-result[0].x, dy=result[1].y-result[0].y;
  const overlapX=width-Math.abs(dx), overlapY=height-Math.abs(dy);
  if(overlapX<=0 || overlapY<=0) return result;
  const axis=overlapX<=overlapY?'x':'y', delta=axis==='x'?dx:dy;
  const shift=(axis==='x'?overlapX:overlapY)/2 * (delta<0?-1:1);
  result[0][axis]-=shift; result[1][axis]+=shift;
  return result;
}

export function makeGapArrows(camera,container) {
  const labels=[...container.querySelectorAll('.eng-gap-indicator')];
  const lines=[...container.querySelectorAll('.eng-gap-lines line')];
  const paths=labels.map(label=>[...label.querySelectorAll('path')]);
  const texts=labels.map(label=>label.querySelector('text'));
  const projected=new THREE.Vector3();
  let currentSaw=null, indicators=[{state:'neutral',pulse:0},{state:'neutral',pulse:0}];
  const setVisible=(element,visible)=>visible?element.removeAttribute('hidden'):element.setAttribute('hidden','');
  function hide() {
    labels.forEach(label=>setVisible(label,false));
    lines.forEach(line=>setVisible(line,false));
    currentSaw=null;
    indicators=[{state:'neutral',pulse:0},{state:'neutral',pulse:0}];
  }
  return {
    update(tree,saw,samples,active,dt) {
      if(!active) {hide();return;}
      if(saw!==currentSaw) {hide();currentSaw=saw;}
      tree.root.updateWorldMatrix(true,false);
      const anchors=[null,null];
      samples.forEach((sample,i)=>{
        const indicator=indicators[i]=gapIndicator(sample,indicators[i],dt), label=labels[i];
        setVisible(label,indicator.state!=='neutral');
        setVisible(lines[i],false);
        if(indicator.state!=='neutral') {
          projected.copy(tree.root.localToWorld(sample.point.clone())).project(camera);
          if(projected.z < -1 || projected.z > 1) {setVisible(label,false);return;}
          anchors[i]={x:(projected.x+1)*container.clientWidth/2,y:(1-projected.y)*container.clientHeight/2};
          const opening=indicator.state==='opening';
          paths[i][0].setAttribute('transform',opening?'rotate(180 40 30)':'');
          paths[i][1].setAttribute('transform','translate(0 152) scale(1 -1)'+(opening?' rotate(180 40 30)':''));
          for(const path of paths[i]) path.setAttribute('fill',opening?'#58BF83':'#ED6553');
          texts[i].setAttribute('fill',opening?'#276A46':'#AD3D30');
          texts[i].textContent=indicator.label;
          label.style.filter=`brightness(${1+indicator.pulse/.4*.25})`;
        }
      });
      const positions=separateGapIndicators(anchors,80,152);
      positions.forEach((point,i)=>{
        if(!point)return;
        labels[i].style.left=point.x+'px';labels[i].style.top=point.y+'px';
        const anchor=anchors[i];
        if(anchor.x===point.x && anchor.y===point.y)return;
        const line=lines[i];setVisible(line,true);
        line.setAttribute('x1',anchor.x);line.setAttribute('y1',anchor.y);
        line.setAttribute('x2',point.x);line.setAttribute('y2',point.y);
      });
    },
    hide,
  };
}

export function engineeringBench({game,camera,canvas,scene,reset,obstacles,resumeAtTree,spawn}) {
  const grid=makeGrid(), sector=makeSector(), shadow=engineeringMassShadow(scene), arrows=makeGapArrows(camera,$('gap-labels')), history=new Map(), drawing=$('drawing'), plan=$('plan');
  scene.add(grid.group,sector.group);
  const stand=document.getElementById('engineering-stand');
  const mobile = new URLSearchParams(location.search).get('ui')==='mobile'
    ? mobileSaw(stand,{begin,release:()=>{stop();sync();},withdraw:()=>leave(),changeTilt}) : null;
  let cutting=false;
  const hazard = mobile && markFallArea(sector.group,obstacles);
  let preferredTilt=0, drag=null, available=[], spots=[];
  const dots=mobile && document.createElement('canvas');
  if(mobile){
    dots.className='ms-points';
    stand.querySelector('.eng-view').prepend(dots);
  }
  let tree, landedTree, envelope, bodyMask, station, row, side, point, tilt=0;
  let phase='survey', orbit=null, owner=null, look=null, clock=0, previousDrawing='', forecast, leftAt=null, leftKey=null;
  let lengthStamp='', lengths=null;
  let stickDirection='', repeatIn=0, approachIn=0, resumedAtTree=false;
  const state=()=>game.probe();
  const walk=mobile && walkingPanel(stand,game,$,approach);
  const keyOf=(s,r,i,p)=>`${tree.slot}/${pointKey(s,r,i,p)}`;
  const key=()=>keyOf(station,row,side,point);
  const nodes=()=>spatialNodes(tree,game.engineeringAccessRange());
  function status(title,hint='') {
    $('status').textContent=title;
    $('hint').textContent=hint;
  }
  function stop() {
    if(cutting)mobile.stop();
    if(owner!==null)game.release();
    owner=null;
    $('saw').classList.remove('pressed');
  }
  function storeCut() {
    const saw=state().saw;
    if(!saw?.depth) return;
    const saved=(history.get(key())??[]).filter(c=>c.saw!==saw);
    saved.push({saw,tilt}); history.set(key(),saved);
  }
  function sync() {
    const working=phase==='work', saw=state().saw;
    stand.dataset.phase=phase;
    walk?.show(phase==='survey');
    if(mobile && cutting!==working){
      cutting=working;
      mobile.show(working);
      game.setEngineeringControl(working?mobile.control:null);
      if(!working){drag=mobile.control.preview=null;available=[];spots=[];dots.hidden=true;}
    }
    if(cutting)mobile.tilt(tilt,Boolean(saw?.depth || owner!==null || drag));
    grid.group.visible=working&&!cutting;
    updateCleanupVisibility($('cleanup-all'), game.hasFallenWood);
    $('back').hidden=$('work').hidden=$('adjust').hidden=$('section').hidden=!working;
    $('survey').hidden=phase!=='survey';
    $('manual-controls').hidden=phase==='done'||phase==='reset';
    $('manual-action').disabled=state().held!==2;
    $('hands').textContent=state().held===2?'Свободные руки ✓':'Выбрать свободные руки';
    if(!working) return;
    $('station').textContent=decimal(point.y*100)+' см'+(station.topOnly?' · сверху':' · '+(side+1)+'/8');
    $('angle').textContent=signed(tilt);
    $('angle-label').textContent=station.kind!=='trunk'?'Поворот в сечении':'Наклон шины';
    $('minus').disabled=tilt<=-44.99; $('plus').disabled=tilt>=44.99;
    $('new').disabled=!saw?.depth;
    $('previous').hidden=!(history.get(key())??[]).some(c=>c.saw!==saw);
  }
  function startOrbit() {
    const {player}=state(), center=point.world.clone();
    const desired=station.kind!=='trunk'? Math.atan2(player.pos.z-center.z,player.pos.x-center.x) : point.azimuth;
    const angle=Math.atan2(player.pos.z-center.z,player.pos.x-center.x);
    const focus=camera.getWorldDirection(V()).multiplyScalar(Math.max(1,camera.position.distanceTo(center))).add(camera.position);
    orbit={center,focus,eye:camera.position.y,angle,delta:Math.atan2(Math.sin(desired-angle),Math.cos(desired-angle)),
      distance:Math.hypot(player.pos.x-center.x,player.pos.z-center.z), t:0};
  }
  function seat(s, r, index, useSaved=true) {
    arrows.hide();stop(); if(phase==='work' && point) {storeCut();game.clearEngineeringCut();}
    if(s.kind==='branch') s.limb.group.updateWorldMatrix(true,false);
    station=s; row=r; side=index; point=contact(tree,s,r,index);
    const saved=useSaved && history.get(key())?.at(-1);
    tilt=saved?.tilt??(mobile?preferredTilt:tilt);
    game.setEngineeringCut({...point,tilt,resume:saved?.saw});
    phase='work';
    if(mobile)available=nodes().map(n=>({...n,id:keyOf(n.station,n.row,n.side,n.point)}));
    else grid.draw(tree,s,r,index);
    $('message').textContent=''; startOrbit(); sync(); previousDrawing=''; read(true);
  }
  function approach() {
    if(phase!=='survey') return;
    resumedAtTree=false;
    const {pos}=state().player, all=nodes();
    if(tree.done || all.some(node=>node.station.body
      && Math.hypot(node.point.world.x-pos.x,node.point.world.z-pos.z)<1.76)) {
      const available=all.filter(node=>Math.hypot(node.point.world.x-pos.x,node.point.world.z-pos.z)<1.76);
      if(!available.length) { $('message').textContent='Подойди к древесине.'; return; }
      const previous=leftAt && leftAt.distanceTo(pos)<.2
        && available.find(node=>keyOf(node.station,node.row,node.side,node.point)===leftKey);
      const start=previous || available.reduce((best,node)=>
        node.point.world.distanceToSquared(pos)<best.point.world.distanceToSquared(pos)?node:best);
      tilt=0;leftAt=null;seat(start.station,start.row,start.side);stickDirection='enter';
      status('У древесины','WASD — точка · Q / E — поворот · пробел — пилить');
      return;
    }
    const available=all.filter(node=>node.station.kind==='trunk');
    if(!available.length) throw new Error('engineeringBench.approach: нет доступной точки на стоящем стволе');
    const nearestHeight=available.reduce((best,node)=>
      Math.abs(node.point.y-1.10)<Math.abs(best.point.y-1.10) ? node : best);
    const starts=available.filter(node=>Math.abs(node.point.y-nearestHeight.point.y)<1e-6);
    const start=starts.reduce((best,node)=>
      Math.hypot(node.point.world.x-pos.x,node.point.world.z-pos.z)
        < Math.hypot(best.point.world.x-pos.x,best.point.world.z-pos.z) ? node : best);
    tilt=0;
    seat(start.station,start.row,start.side);
    stickDirection='enter';
    status('У ствола',document.body.classList.contains('touch')?'Круг — выбрать точку · удерживай кору, чтобы пилить':'WASD — точка · Q / E — наклон · пробел — пилить');
  }
  function leave(message='') {
    if(phase!=='work') return;
    arrows.hide();stop();storeCut();game.clearEngineeringCut();
    const p=state().player, a=Math.atan2(p.pos.z-tree.base.z,p.pos.x-tree.base.x);
    if(station.body) {leftAt=p.pos.clone();leftKey=key();}
    else game.setEngineeringPose(V(tree.base.x+2.7*Math.cos(a),0,tree.base.z+2.7*Math.sin(a)), Math.PI/2-a,0);
    phase='survey';orbit=point=null;
    status('Осмотр дерева','Подойди к дереву или нажми «Подойти к стволу»');
    $('message').textContent=message;sync();read(true);
  }
  function step(direction) {
    if(phase!=='work'||owner!==null)return;
    if(station.kind==='branch') station.limb.group.updateWorldMatrix(true,false);
    const current={station,row,side,point:contact(tree,station,row,side)};
    point=current.point;
    const access=game.engineeringAccessRange();
    const next=chooseSpatialNeighbor(current,spatialNodes(tree,access),direction,camera,access.reach);
    if(next) seat(next.station,next.row,next.side);
  }
  function changeTilt(value){
    if(!cutting || drag || owner!==null || state().saw?.depth)return;
    preferredTilt=tilt=value;
    game.setEngineeringCut({...point,tilt});
    sync();
  }
  function angle(direction) {
    if(drag||phase!=='work'||owner!==null)return;
    if(cutting)return changeTilt(THREE.MathUtils.clamp(tilt+45*direction,-45,45));
    const desired=stepAngle(tilt,direction);
    const sign=station.kind==='trunk'?-1:1;
    tilt+=sign*game.tiltEngineeringCut(sign*(desired-tilt));
    $('message').textContent=Math.abs(desired-tilt)>.05?'Шину держат стенки пропила. Для другой плоскости начни новый пропил.':'';
    sync(); previousDrawing='';
  }
  function begin(id) {
    if(drag||phase!=='work'||owner!==null||!state().saw)return false;
    owner=id; $('saw').classList.add('pressed');
    if(cutting){
      if(typeof id==='string')mobile.start();
      mobile.tilt(tilt,true);
    }
    if(orbit.t===1) game.press();
    return true;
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
  function paintPoints(saw){
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio);
    dots.hidden=false;
    if(dots.width!==Math.round(w*dpr)||dots.height!==Math.round(h*dpr)){
      dots.width=Math.round(w*dpr);dots.height=Math.round(h*dpr);
    }
    const g=dots.getContext('2d');
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
    spots=[];
    const selected=drag?.target??{station,row,side,point};
    const current=key(), reach=game.engineeringAccessRange().reach;
    if(owner===null)for(const node of available){
      const p=node.point, pos=p.world.clone();
      if(node.station.body && node.station.body!==station.body)continue;
      if(p.kind==='trunk'){
        const facing=(camera.position.x-pos.x)*Math.cos(p.azimuth)+(camera.position.z-pos.z)*Math.sin(p.azimuth);
        if(facing<=0)continue;
      }else{
        (p.limb??p.log).group.localToWorld(pos.copy(p.contact));
        if(pos.distanceTo(camera.position)>reach)continue;
      }
      const saved=history.has(node.id)||(node.id===current&&saw.depth>0);
      if(!saved && Math.abs(pos.y-selected.point.world.y)>.46)continue;
      pos.project(camera);
      if(Math.max(Math.abs(pos.x),Math.abs(pos.y),Math.abs(pos.z))>1)continue;
      const x=(1+pos.x)*w/2,y=(1-pos.y)*h/2;
      const chosen=sameStation(node,selected)&&node.row===selected.row&&node.side===selected.side;
      spots.push({x,y,node});
      g.beginPath();g.arc(x,y,chosen?8:saved?5:3,0,Math.PI*2);
      g.fillStyle=saved?'#d2783a':chosen?'#31423c':'#fff3cc';g.fill();
      g.strokeStyle=chosen||saved?'#fff5ce':'#463625';g.lineWidth=chosen?2:1.2;g.stroke();
      if(chosen){g.fillStyle='#ffcb70';g.fillRect(x-2,y-2,4,4);}
    }
    if(mobile.control.bias && !drag && orbit.t===1){
      const end=game.engineeringBarEnd(mobile.control.bias).project(camera);
      const x=(1+end.x)*w/2,y=(1-end.y)*h/2;
      g.beginPath();g.moveTo(x-6,y-15);g.lineTo(x+6,y-15);g.lineTo(x,y-5);g.closePath();
      g.fillStyle='#b14820';g.strokeStyle='#ffefc8';g.lineWidth=1.5;g.fill();g.stroke();
    }
  }
  function moveDrag(e){
    if(drag?.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.view && Math.hypot(dx,dy)<5)return;
    if(station.kind!=='trunk'){
      drag.moved=true;
      if(Math.max(Math.abs(dx),Math.abs(dy))<42)return;
      step(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'));
      drag.x=e.clientX;drag.y=e.clientY;
      return;
    }
    // Во время жеста двигаются только камера и модель. Меняем пропил единожды при отпускании.
    const a=point.azimuth+dx*pointAzimuth(1)/Math.max(58,canvas.clientWidth*.185);
    const level=THREE.MathUtils.clamp(row-dy*9/canvas.clientHeight,station.rows[0],station.rows.at(-1));
    let best=Infinity;
    for(const node of available){
      if(!sameStation({station},node))continue;
      const diff=node.point.azimuth-a;
      const score=(node.row-level)**2+(Math.atan2(Math.sin(diff),Math.cos(diff))/pointAzimuth(1))**2;
      if(score<best){best=score;drag.target=node;}
    }
    if(!drag.target)return;
    const y=heights[0]+level*ENGINEERING_RING_STEP;
    const p=trunkSurfacePoint(tree.shape.stems[station.stemIndex],y,a);
    const center=V(p.x,p.y,p.z).add(tree.base);
    drag.view={...orbit,center,angle:a,delta:0,t:1};
    mobile.control.preview={stemIndex:station.stemIndex,y,azimuth:a,tilt:preferredTilt};
  }
  function endDrag(e){
    if(drag?.id!==e.pointerId)return;
    const current=drag;
    drag=mobile.control.preview=null;
    let hit=null;
    if(e.type==='pointerup'){
      if(current.view)hit=current.target;
      else if(!current.moved){
        const rect=canvas.getBoundingClientRect();
        let best=24;
        for(const spot of spots){
          const d=Math.hypot(spot.x+rect.left-e.clientX,spot.y+rect.top-e.clientY);
          if(d<best){best=d;hit=spot.node;}
        }
      }
    }
    if(hit && hit.id!==key())seat(hit.station,hit.row,hit.side);
    else {if(current.view)startOrbit();sync();}
  }
  if(mobile){
    canvas.addEventListener('pointermove',moveDrag);
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,endDrag);
    canvas.addEventListener('pointerdown',e=>{
      if(!cutting||owner!==null||drag||e.button!==0||orbit.t<1)return;
      e.preventDefault();canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY};
      mobile.tilt(tilt,true);
    });
  }else {bindSaw(canvas);bindSaw($('saw'));}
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
  for(const button of stand.querySelectorAll('[data-step]')) button.onclick=()=>step(button.dataset.step);
  $('minus').onclick=()=>angle(-1);$('plus').onclick=()=>angle(1);
  $('back').onclick=()=>leave();$('approach').onclick=approach;
  $('hands').onclick=()=>{
    if(phase==='work') storeCut();
    game.selectEngineeringHands();
    if(phase==='work') leave('Выбраны свободные руки.');
    $('message').textContent='Подойди к древесине и нажми «Взять / отпустить».';
    sync();
  };
  $('manual-action').onclick=()=>{
    if(state().held!==2) return;
    const wasHolding=Boolean(state().grasp);
    game.press();game.release();
    $('message').textContent=state().grasp
      ? 'Древесина в руках. Перенеси её к поленнице или костру и отпусти.'
      : wasHolding?'Древесина отпущена.':'Рядом нет доступной древесины.';
    sync();
  };
  function cleanFallen() {
    resumedAtTree=false;
    game.cleanFallenWood();
    $('cleanup-choice').hidden=true;
    status('У костра и поленницы','Можно вернуться к пню и продолжить разделку.');
    sync();
  }
  $('cleanup-all').onclick=cleanFallen;
  $('cleanup-tree').onclick=cleanFallen;
  $('cleanup-manual').onclick=()=>{
    $('cleanup-choice').hidden=true;
    status('Дерево на земле','Продолжай самостоятельную разделку или убери его позже.');
    resumeAtTree(landedTree);
    resumedAtTree=true;
  };
  $('new').onclick=()=>{seat(station,row,side,false);$('message').textContent='Новая плоскость. Предыдущий пропил сохранён.';};
  $('previous').onclick=()=>{
    const saved=(history.get(key())??[]).filter(c=>c.saw!==state().saw).at(-1);
    if(!saved)return;
    arrows.hide();stop();storeCut();game.clearEngineeringCut();tilt=saved.tilt;
    game.setEngineeringCut({...point,tilt,resume:saved.saw});sync();previousDrawing='';
  };
  $('reset').onclick=async()=>{
    stop();phase='reset';sync();$('reset').disabled=true;
    try {await reset();start();} finally {$('reset').disabled=false;}
  };
  addEventListener('keydown',e=>{
    if(drag||phase!=='work'||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('select,input,textarea'))return;
    if(pointKeys[e.code]) step(pointKeys[e.code]);
    else if(e.code==='KeyQ'||e.code==='KeyE') angle(e.code==='KeyQ'?-1:1);
    else if(e.code==='Escape')leave();
    else if(e.code==='Space'||(e.code==='Enter'&&e.target===$('saw'))) {if(!e.repeat)begin(e.code);}
    else return;
    e.preventDefault();
  });
  addEventListener('keyup',e=>{if(owner===e.code){stop();sync();}});
  function cancelInput(){
    if(!cutting){stop();return;}
    if(drag)endDrag({pointerId:drag.id});
    stop();sync();
  }
  addEventListener('blur',cancelInput);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelInput();});
  function start() {
    arrows.hide();tree=state().round; landedTree=null; phase='survey'; history.clear(); point=orbit=null; bodyMask=null;leftAt=null;resumedAtTree=false;
    $('cleanup-choice').hidden=true;
    shadow.update(tree);
    game.enter(spawn ?? {x:tree.base.x,z:tree.base.z+4.4},0,document.body.classList.contains('touch'),false);
    tree=state().round;
    game.setEngineeringPose(state().player.pos,0,.12);
    status('Осмотр дерева','Подойди к дереву или нажми «Подойти к стволу»');
    $('message').textContent=''; sector.group.visible=true;sync();read(true);
  }
  function finish(title) {
    phase='done';stop();look=point=orbit=null;sector.group.visible=false;shadow.hide();arrows.hide();$('cleanup-choice').hidden=true;sync();status(title,'');
    $('message').textContent='Сбрось стенд, чтобы повторить опыт.';if(forecast) read(true);
  }
  function landed() {
    tree=landedTree=state().round; phase='survey'; look=point=orbit=null; bodyMask=null;leftAt=null;resumedAtTree=false;
    sector.group.visible=true; shadow.update(tree); arrows.hide();
    $('cleanup-choice').hidden=!game.hasFallenWood();
    status('Дерево на земле','Выбери уборку или продолжай самостоятельную разделку.');
    $('message').textContent=''; sync(); read(true);
  }
  function held() {
    tree=state().round; phase='survey'; look=point=orbit=null; bodyMask=null;leftAt=null;resumedAtTree=false;
    sector.group.visible=true; shadow.update(tree); arrows.hide();
    $('cleanup-choice').hidden=true;
    status('Клён завис','Можно подойти к опоре.');
    $('message').textContent=''; sync(); read(true);
  }
  function read(force=false) {
    const {saw,player,trees}=state();
    const fallen=phase==='work' && Boolean(station.body);
    const lengthTarget=fallen && (station.kind==='log' || station.kind==='branch' && station.axis.stem!==undefined);
    const stamp=lengthTarget ? [key(),station.log?.version,station.part?.from,station.part?.to,
      ...(station.body.logs??[]).map(log=>log.version)].join('|') : '';
    if(stamp!==lengthStamp) {
      lengths=lengthTarget ? woodLengths(station,row) : null;
      lengthStamp=stamp;
      if(lengths) for(const [index,name] of ['near','far'].entries()) {
        lengths[index].display=formatWoodLength(lengths[index]);
        $(`length-${name}`).textContent=lengths[index].display;
        $(`length-${name}-group`).dataset.multiple=String(Boolean(lengths[index].ends));
        $(`fit-${name}`).textContent=lengths[index].fitsPile?'Подходит в поленницу':
          lengths[index].needsCutting?'Нужна разделка':'Не подходит в поленницу';
      }
    }
    $('plan-figure').hidden=fallen;
    $('tree-values').hidden=fallen;
    $('lengths').hidden=!lengths;
    if(bodyMask!==tree.body) {envelope=crownEnvelope(tree);bodyMask=tree.body;}
    const direction=tree.lean
      ? tree.lean.balanced ? tree.lean.u.clone() : fallDirection(tree.lean)
      : tree.com.clone().add(tree.sway).setY(0).normalize();
    const reach=Math.max(.1,envelope.height-(tree.voxels.cutHigh>=0 ? (tree.voxels.middle+.5)*.01 : station?.kind==='branch'?0:point?.y??0));
    forecast={dir:direction,reach,half:Math.atan2(envelope.spread,reach)};
    if(phase!=='done')sector.update(tree,forecast);
    if(fallen) sector.group.visible=false;
    const standingCut=cutting && station.kind==='trunk' && Boolean(tree.standing & (1<<station.stemIndex));
    if(cutting && !standingCut){
      sector.group.visible=false;
      forecast.dir=V();
    }
    hazard?.(standingCut,tree,forecast);
    const compact=cutting || (mobile && phase==='survey');
    paintDrawing(compact?mobile.plan:plan,g=>drawPlan(g,tree,envelope,forecast,player,obstacles,trees,compact),compact);
    const section=phase==='work'&&saw;
    $('value-a').textContent=Math.round(tree.mass)+' кг';
    if(phase==='survey')walk?.refresh();
    const strength=fallen ? null : remainingStrength(tree), strengthValue=$('strength');
    strengthValue.hidden=strength===null || phase==='done';
    if(!strengthValue.hidden) {
      $('value-b').textContent=decimal(strength.percent)+'%';
      strengthValue.dataset.color=strength.color;
    }
    if(cutting) {
      mobile.read(strength,formatTreeTilt(tree.lean?.tilt??0),saw?.pinched?'Шина зажата':saw?.blocked?'Корпус упёрся':
        saw?.narrow || saw?.branchStopped || (!saw?.kerf && tree.squeeze)?'Щель сжимается':'',lengths,fallen);
      return;
    }
    const drawingStamp=section?[key(),tree.voxels.version,saw.kerf?.left,saw.depth,tilt].join('|'):'';
    if(section && (force || drawingStamp!==previousDrawing)) paintDrawing(drawing,g=>drawSection(g,tree,point,saw));
    previousDrawing=drawingStamp;
    if(phase==='work') {
      $('new').disabled=!saw?.depth;
      if(!saw?.kerf && tree.squeeze) $('message').textContent='Щель сужается под весом древесины.';
      else if($('message').textContent==='Щель сужается под весом древесины.') $('message').textContent='';
    }
  }
  function tick(dt) {
    if(phase==='survey' && state().round!==tree) {
      tree=state().round; bodyMask=null; leftAt=null; leftKey=null;
      shadow.update(tree); read(true);
    }
    if(phase==='work' && station.body) shadow.hide(); else shadow.update(tree);
    const {player}=state();
    if(resumedAtTree) {leftAt=player.pos.clone();leftKey=null;resumedAtTree=false;}
    if(phase==='survey') walk?.tick(dt);
    if(phase==='survey' && state().held!==2 && !tree.done && !leftAt && Math.hypot(player.pos.x-tree.base.x,player.pos.z-tree.base.z)<1.76) approach();
    if(phase==='survey' && state().held!==2 && $('cleanup-choice').hidden) {
      if(leftAt && !tree.done && player.pos.distanceTo(leftAt)>1.8) leftAt=null;
      approachIn-=dt;
      if(approachIn<=0) {
        approachIn=.25;
        const nearStump=Math.hypot(player.pos.x-tree.base.x,player.pos.z-tree.base.z)<1.76;
        const nearBody=tree.world.bodies.some(body=>(body.playerWood??[]).some(c=>{
          const world=p=>tree.root.localToWorld(p.clone().applyQuaternion(body.quaternion).add(body.position));
          const a=world(c.a), b=world(c.b), dx=b.x-a.x, dz=b.z-a.z;
          const length=dx*dx+dz*dz;
          const t=length ? THREE.MathUtils.clamp(((player.pos.x-a.x)*dx+(player.pos.z-a.z)*dz)/length,0,1) : 0;
          return Math.hypot(player.pos.x-a.x-t*dx,player.pos.z-a.z-t*dz)<1.76+c.r
            && Math.max(a.y,b.y)+c.r>=player.pos.y && Math.min(a.y,b.y)-c.r<=player.pos.y+player.eye;
        }));
        if(tree.done && leftAt) {
          if(!nearStump && !nearBody) leftAt=null;
          // После возврата или пропила подход разрешён при движении к древесине; после «Отойти» нужен выход из её области.
          else if(!leftKey && player.pos.distanceTo(leftAt)>.2) {
            const available=nodes();
            const distance=pos=>available.reduce((best,node)=>
              Math.min(best,Math.hypot(node.point.world.x-pos.x,node.point.world.z-pos.z)),Infinity);
            if(distance(player.pos)<1.76 && distance(player.pos)+.05<distance(leftAt)) leftAt=null;
          }
        }
        if(!leftAt && (nearStump || nearBody)) approach();
      }
    }
    if(phase==='work'&&!state().saw) {
      arrows.hide();stop();
      leftAt=player.pos.clone();leftKey=null;
      phase='survey';orbit=point=null;bodyMask=null;
      status('Осмотр дерева','Подойди к дереву или нажми «Подойти к стволу»');
      $('message').textContent='Участок отделился.';sync();read(true);return;
    }
    if(phase==='work') {
      const stick=game.engineeringStick;
      const travel=cutting?0:Math.max(Math.abs(stick.side),Math.abs(stick.ahead));
      if(travel<.35) stickDirection='';
      if(travel>.55 && stickDirection!=='enter') {
        const direction=Math.abs(stick.side)>Math.abs(stick.ahead)?(stick.side>0?'right':'left'):(stick.ahead>0?'up':'down');
        repeatIn-=dt;
        if(stickDirection!==direction || repeatIn<=0) {
          step(direction);repeatIn=direction===stickDirection?.34:.5;stickDirection=direction;
        }
      }
      const o=drag?.view??orbit, old=o.t;
      o.t=Math.min(1,o.t+dt/(o.distance>2.3?.85:cutting?.18:.46));
      const k=THREE.MathUtils.smoothstep(o.t,0,1), a=o.angle+o.delta*k;
      if(station.kind==='branch' || station.kind==='log')
        o.center.copy((station.limb??station.log).group.localToWorld(point.contact.clone()));
      const r=THREE.MathUtils.lerp(o.distance,1.42,k);
      const pos=V(o.center.x+Math.cos(a)*r,0,o.center.z+Math.sin(a)*r);
      const eye=game.engineeringCameraHeight(pos,THREE.MathUtils.lerp(o.eye,o.center.y+.6,k));
      const focus=o.focus.clone().lerp(o.center,k), d=focus.sub(pos.clone().setY(eye));
      game.setEngineeringPose(pos,Math.atan2(-d.x,-d.z),Math.atan2(d.y,Math.hypot(d.x,d.z)),eye);
      if(old<1&&o.t===1&&owner!==null)game.press();
    }
    camera.updateMatrixWorld();
    const {saw}=state(), bar=game.engineeringBar(), show=showGapArrows(phase,saw);
    if(cutting)paintPoints(saw);
    const samples=show&&!drag?gapSides(tree,saw,bar.length,bar.width):[];
    arrows.update(tree,saw,samples,show&&!drag,dt);
    clock+=dt;if(clock>=.1) {clock=0;read();updateCleanupVisibility($('cleanup-all'), game.hasFallenWood);}
  }
  return {start,finish,landed,held,tick};
}
