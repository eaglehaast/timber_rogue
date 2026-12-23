import * as THREE from 'three';
import { woodAction, yardTargets } from './yard-targets.js';
import { yardFallView } from './yard-fall-view.js';
import { yardMarks } from './yard-marks.js';
import { walkingPanel } from './mobile-walk.js';
import { mobileSaw } from './mobile-saw.js';
import { markFallArea } from './mobile-sector.js';
import { utilityThreats } from './utility-collision.js';
import { ENGINEERING_RING_STEP, ringHeights, pointAzimuth, trunkSurfacePoint } from './engineering-geometry.js';
import { pointKeys, stepAngle } from './engineering-input.js';
import { pointAt, girth } from './maple.js';
import { Body } from './bodies.js';
import { classifyLimbBody } from './wood-handling.js';
import { VOXEL } from './trunk.js';
import { hitLog } from './log-cut.js';
import { crownEnvelope, fallPlan, paintDrawing, drawPlan, drawSection } from './engineering-drawing.js';
import { engineeringMassShadow } from './engineering-mass-shadow.js';
import { gapSides } from './engineering-gap.js';
import { updateCleanupVisibility } from './stand-view.js';
import { formatWoodLength, woodLengths } from './engineering-length.js';

const $ = name => document.getElementById('eng-' + name);
const heights = ringHeights();
const signed = n => (n > 0 ? '+' : '') + Math.round(n) + '°';
const decimal = n => n.toLocaleString('ru', { maximumFractionDigits: 1 });
const V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const APPROACH_RADIUS=1.76;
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

export function isFallenSideBranch(body, limb, axis) {
  if (!body || axis.stem !== undefined) return false;
  if (limb.parts[0].axis !== axis || body.logs?.length) return true;
  for (let child=axis;child.parent;child=child.parent)
    if (body.limbs?.some(other=>other.parts.some(part=>part.axis===child.parent
      && child.attach>=part.from && child.attach<=part.to))) return true;
  return false;
}

function spatialStations(tree, range, target) {
  const stations=[];
  if (!target || target === tree) tree.shape.stems.forEach((stem,stemIndex) => {
    const stump=tree.stumps[stemIndex], standing=Boolean(tree.standing & (1<<stemIndex));
    if(!standing && stump===undefined) return;
    const rows=heights.flatMap((height,index)=>
      height+tree.base.y>=range.min && height+tree.base.y<=range.max
        && (stump===undefined || height<=stump) ? [index] : []);
    if(rows.length) stations.push({kind:'trunk',stemIndex,rows});
  });
  if (!target) tree.stems.forEach((stem,stemIndex) => {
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
    if(target && body!==target) continue;
    const separate = Boolean(body.limb || body.limbs && !body.logs?.length);
    const tooHeavy = () => body instanceof Body && (body.wood ?? classifyLimbBody(body).wood).tooHeavy;
    for(const limb of body.limbs ?? (body.limb ? [body.limb] : [])) {
      limb.group.updateWorldMatrix(true,false);
      for(const part of limb.parts) {
        const axis=part.axis, first=Math.max(limb.root(axis),part.from), rows=[];
        const stem=axis.stem!==undefined, topOnly=true;
        const candidates=[];
        const short=body.limb && body.limb.parts[0].to-body.limb.parts[0].from<MIN_DETACHED_LENGTH;
        const sideBranch = isFallenSideBranch(body,limb,axis);
        const main = separate && part === limb.parts[0] && !sideBranch;
        if((stem && !short) || main) {
          for(let s=first+FALLEN_STEM_STEP;s<=part.to-MIN_DETACHED_LENGTH+1e-6;s+=FALLEN_STEM_STEP)
            candidates.push(s);
          if(main && !candidates.length && part.to-first>2*VOXEL && tooHeavy())
            candidates.push((first+part.to)/2);
        } else if(!stem && !short && (sideBranch || !part.cutFrom) && first<part.to) candidates.push(first);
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
      if(body.voxels === log && high-low>=2 && high-low<2*step && tooHeavy()) {
        const middle=(low+high)/2;
        const occupied=[];
        for(let row=low+1;row<high;row++)
          if([0,4,8,12].some(offset=>log.sums[row*16+offset]>0)) occupied.push(row);
        occupied.sort((a,b)=>Math.abs(a-middle)-Math.abs(b-middle));
        if(occupied.length) candidates.add(occupied[0]);
      }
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

export function spatialNodes(tree, range, target) {
  const nodes=[];
  for(const station of spatialStations(tree,range,target)) {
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

export function fallenBranchCutSide(limb, axis, s) {
  const {t,n}=pointAt(axis,s);
  const radial=V(0,1,0).transformDirection(limb.group.matrixWorld.clone().invert());
  radial.addScaledVector(t,-radial.dot(t));
  if(radial.lengthSq()<1e-12) radial.copy(n);
  return radial.normalize();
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

export function chooseSpatialNeighbor(current,candidates,direction,camera,reach,betweenFragments=false) {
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
    if(!same && (current.station.body || node.station.body) && !connected && !betweenFragments) continue;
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

function settledWood(body) {
  return !body.settlingGroup && (body.asleep || body.fixedPose);
}

export function nextFallenCut(nodes, player, parts) {
  let latest=null, earlier=null;
  for(const node of nodes) {
    const sameCut=parts.includes(node.station.body);
    const best=sameCut?latest:earlier;
    if(best && best.point.world.distanceToSquared(player)<=node.point.world.distanceToSquared(player)) continue;
    if(sameCut)latest=node;else earlier=node;
  }
  return latest??earlier;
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
      radial=fallenBranchCutSide(limb,axis,s);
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

function makeSector(secondary=false) {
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
  if(secondary){
    fill.material.color.setHex(0x37748c);
    fill.material.opacity=.13;
    outline.material = arrow.material = new THREE.LineDashedMaterial({color:0x164d60,dashSize:.04,gapSize:.02});
    arrow.computeLineDistances();
  }
  group.add(fill,outline,arrow);
  group.visible=false;
  let angle;
  return {group, update(tree,{dir,reach,half},tip) {
    group.visible = dir.lengthSq()>0;
    group.position.copy(tree.base); group.position.y+=.018;
    group.rotation.y=-Math.atan2(dir.z,dir.x); group.scale.setScalar(reach);
    fill.visible=outline.visible=!(secondary && tip);
    arrow.rotation.y=tip ? -Math.atan2(tip.z,tip.x)-group.rotation.y : 0;
    arrow.scale.setScalar(tip ? tip.length()/reach : 1);
    if(half===angle) return;
    angle=half;
    for(const geometry of [fan,outline.geometry]) {
      const points=geometry.attributes.position;
      for(let i=0;i<arc.length;i++) {
        const a=(i/12-1)*half; points.setXYZ(i+1,Math.cos(a),0,Math.sin(a));
      }
      points.needsUpdate=true; geometry.computeBoundingSphere();
    }
    if(secondary)outline.computeLineDistances();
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

export function engineeringBench({game,camera,canvas,scene,reset,obstacles,resumeAtTree,spawn,buildings,utilityObstacles=[]}) {
  const grid=makeGrid(), sector=makeSector(), second=makeSector(true), shadow=engineeringMassShadow(scene), arrows=makeGapArrows(camera,$('gap-labels')), history=new Map(), drawing=$('drawing'), plan=$('plan');
  scene.add(grid.group,sector.group,second.group);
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
  let tree, landedTree, envelope, standingMask, station, row, side, point, tilt=0;
  let seatedSaw=null, settling=null;
  let phase='survey', orbit=null, owner=null, look=null, clock=0, previousDrawing='', forecast, leftAt=null, leftKey=null;
  let lengthStamp='', lengths=null;
  let stickDirection='', repeatIn=0, approachIn=0, resumedAtTree=false;
  const state=()=>game.probe();
  const yard=buildings && yardTargets((owner,object)=>spatialNodes(owner,game.engineeringAccessRange(),object),buildings,game.reachableWood);
  const planObjects=yard && obstacles.concat(buildings.slice(1).map(({min,max})=>({
    kind:'house',x:(min.x+max.x)/2,z:(min.z+max.z)/2,w:max.x-min.x,d:max.z-min.z,yaw:0
  })));
  const marks=yard && yardMarks(scene,stand.querySelector('.eng-view'),canvas);
  let fallView, focus, lastTool, viewWidth, viewHeight;
  const lastPosition=V(), lastView=new THREE.Matrix4();
  const walk=mobile && walkingPanel(stand,game,$,()=>interact(focus),yard);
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
    const fallenWoodCut=working && Boolean(station.body);
    if(phase!=='survey' || !$('cleanup-choice').hidden || state().grasp) clearTargets();
    tree?.forkWindow?.(working && station.kind==='trunk' && tree.standing===3 ? point : null);
    stand.dataset.phase=phase;
    if(yard) {
      stand.hidden=Boolean(fallView);
      document.body.classList.toggle('eng-falling',stand.hidden);
    }
    walk?.show(phase==='survey');
    if(mobile && cutting!==working){
      cutting=working;
      mobile.show(working);
      game.setEngineeringControl(working?mobile.control:null);
      if(!working){canvas.classList.remove('at-saw');drag=mobile.control.preview=null;available=[];spots=[];dots.hidden=true;}
    }
    if(mobile) {
      mobile.fallenWoodCut(fallenWoodCut);
      if(cutting)mobile.tilt(tilt,fallenWoodCut || Boolean(saw?.depth || owner!==null || drag));
    }
    grid.group.visible=working&&!cutting&&!settling;
    syncCleanup();
    $('back').hidden=$('work').hidden=$('adjust').hidden=$('section').hidden=!working;
    $('survey').hidden=phase!=='survey';
    $('manual-controls').hidden=phase==='done'||phase==='reset';
    $('manual-action').disabled=state().held!==2;
    $('hands').textContent=state().held===2?'Взять пилу':'Выбрать свободные руки';
    $('hands').disabled=Boolean(state().grasp);
    if(!working) return;
    $('station').textContent=decimal(point.y*100)+' см'+(station.topOnly?' · сверху':' · '+(side+1)+'/8');
    $('angle').textContent=signed(tilt);
    $('angle-label').textContent=station.kind!=='trunk'?'Поворот в сечении':'Наклон шины';
    $('minus').disabled=fallenWoodCut || tilt<=-44.99;
    $('plus').disabled=fallenWoodCut || tilt>=44.99;
    $('new').disabled=!saw?.depth;
    $('previous').hidden=Boolean(settling) || !(history.get(key())??[]).some(c=>c.saw!==saw);
  }
  function startOrbit() {
    const {player}=state(), center=point.world.clone();
    const desired=station.kind!=='trunk'? Math.atan2(player.pos.z-center.z,player.pos.x-center.x) : point.azimuth;
    const angle=Math.atan2(player.pos.z-center.z,player.pos.x-center.x);
    const focus=camera.getWorldDirection(V()).multiplyScalar(Math.max(1,camera.position.distanceTo(center))).add(camera.position);
    orbit={center,focus,eye:camera.position.y,angle,delta:Math.atan2(Math.sin(desired-angle),Math.cos(desired-angle)),
      distance:Math.hypot(player.pos.x-center.x,player.pos.z-center.z), t:0};
  }
  function setCut(saved) {
    game.setEngineeringCut({...point,tilt,resume:saved?.saw},tree);
    seatedSaw=state().saw;
  }
  function seat(s, r, index, useSaved=true) {
    arrows.hide();stop(); if(phase==='work' && point) {storeCut();game.clearEngineeringCut();}
    if(s.kind==='branch') s.limb.group.updateWorldMatrix(true,false);
    station=s; row=r; side=index; point=contact(tree,s,r,index);
    const saved=useSaved && history.get(key())?.at(-1);
    tilt=s.body ? 0 : saved?.saw ? saved.tilt : preferredTilt;
    setCut(saved);
    phase='work';
    if(mobile)available=nodes().map(n=>({...n,id:keyOf(n.station,n.row,n.side,n.point)}));
    else grid.draw(tree,s,r,index);
    $('message').textContent=''; startOrbit(); sync(); previousDrawing=''; read(true);
  }
  function clearTargets() {
    focus=lastTool=null;
    marks?.clear();
    yard?.reset();
    if(yard)walk?.target(null);
  }
  function survey() {
    camera.updateMatrixWorld();
    const current=state(), w=canvas.clientWidth, h=canvas.clientHeight;
    // У неподвижной камеры не перебираем геометрию лежащих ветвей каждый кадр.
    const still=!current.grasp && current.trees.every(t=>t.world.bodies.every(b=>b.asleep));
    if(still && current.held===lastTool && w===viewWidth && h===viewHeight && lastView.equals(camera.matrixWorld))return;
    lastTool=still ? current.held : null;
    viewWidth=w;viewHeight=h;lastView.copy(camera.matrixWorld);
    const targets=yard.scan(current,camera,w,h);
    focus=targets[0];
    marks.paint(targets);
    walk?.target(focus);
    if(!mobile){
      $('approach').disabled=focus?.type!=='saw';
      const {held,grasp}=current;
      $('manual-action').disabled=held!==2 || (!focus && !grasp);
      const label=grasp?'Отпустить':held===2 && focus?woodAction(focus.body.wood):'Взять';
      if($('manual-action').textContent!==label)$('manual-action').textContent=label;
    }
  }
  function interact(target) {
    if(phase!=='survey') return;
    const {held,grasp,trees}=state();
    if(!yard) return held===2 ? manual() : approach(nodes());
    if(!$('cleanup-choice').hidden)return;
    if(grasp) return manual();
    if(!target || !trees.includes(target.tree) || (target.body && !target.tree.world.bodies.includes(target.body))) return;
    if(held===2 && target.type!=='saw') return manual(target);
    if(held===2 || target.type!=='saw') return;
    if(tree!==target.tree) {tree=target.tree;standingMask=null;}
    beginAt(target.node);
  }
  function beginAt(node) {
    resumedAtTree=false;leftAt=leftKey=null;
    seat(node.station,node.row,node.side);
    stickDirection='enter';
    status(node.station.body?'У древесины':'У ствола',node.station.body?'WASD — точка · пробел — пилить'
      :'WASD — точка · Q / E — наклон · пробел — пилить');
  }
  function distanceTo(pos,node) {
    const p=node.point.world;
    return Math.hypot(p.x-pos.x,p.z-pos.z);
  }
  function accessibleFallen(body, at, pos) {
    return body && settledWood(body) && Math.hypot(at.x-pos.x,at.z-pos.z)<APPROACH_RADIUS
      && (!yard || yard.canSeeCut(at,camera,state().trees));
  }
  function approach(all) {
    const {pos}=state().player;
    const near=all.filter(n=>distanceTo(pos,n)<APPROACH_RADIUS);
    if(tree.done || near.some(n=>n.station.body)) {
      if(!near.length) { $('message').textContent='Подойди к древесине.'; return; }
      const previous=leftAt && leftAt.distanceTo(pos)<.2
        && near.find(n=>keyOf(n.station,n.row,n.side,n.point)===leftKey);
      return beginAt(previous || near.reduce((a,b)=>a.point.world.distanceToSquared(pos)<b.point.world.distanceToSquared(pos)?a:b));
    }
    const trunks=all.filter(n=>n.station.kind==='trunk');
    if(!trunks.length)return;
    const height=Math.min(...trunks.map(n=>Math.abs(n.point.y-1.1)));
    const starts=trunks.filter(n=>Math.abs(n.point.y-1.1)===height);
    beginAt(starts.reduce((a,b)=>distanceTo(pos,a)<distanceTo(pos,b)?a:b));
  }
  function walkUp(pos,dt) {
    // В основном дворе пиление начинается только по осознанному действию:
    // нажатию на доступный объект или соответствующую кнопку.
    if(yard)return;
    // Поворот камеры и смена инструмента сами по себе не начинают пиление.
    approachIn-=dt;
    if(approachIn>0)return;
    approachIn=.12;
    const before=lastPosition.clone();
    lastPosition.copy(pos);
    if(leftAt && pos.distanceTo(leftAt)>1.8)leftAt=null;
    if(state().held===2 || pos.equals(before))return;
    const choices=nodes();
    if(!choices.length)return;
    const nearest=choices.reduce((a,b)=>distanceTo(pos,a)<distanceTo(pos,b)?a:b);
    const d=distanceTo(pos,nearest);
    if(d>=APPROACH_RADIUS) {
      leftAt=null;
      return;
    }
    if(d>=distanceTo(before,nearest))return;
    // После «Отойти» требуется выйти из зоны.
    if(leftAt && (leftKey || pos.distanceTo(leftAt)<.2 || d+.05>=distanceTo(leftAt,nearest)))return;
    approach(choices);
  }
  function leave(message='') {
    if(phase!=='work') return;
    arrows.hide();stop();storeCut();game.clearEngineeringCut();
    const p=state().player, a=Math.atan2(p.pos.z-tree.base.z,p.pos.x-tree.base.x);
    if(station.body) {leftAt=p.pos.clone();leftKey=key();}
    else game.setEngineeringPose(V(tree.base.x+2.7*Math.cos(a),0,tree.base.z+2.7*Math.sin(a)), Math.PI/2-a,0);
    returnToSurvey(p.pos,message);
  }
  function returnToSurvey(pos,message) {
    lastPosition.copy(pos);
    phase='survey';orbit=point=seatedSaw=settling=null;
    status('Осмотр дерева','Коснись ствола или подойди к нему');
    $('message').textContent=message;sync();read(true);
  }
  function step(direction) {
    if(phase!=='work'||settling||owner!==null)return;
    if(station.kind==='branch') station.limb.group.updateWorldMatrix(true,false);
    const current={station,row,side,point:contact(tree,station,row,side)};
    point=current.point;
    const access=game.engineeringAccessRange();
    const candidates=spatialNodes(tree,access);
    let next=chooseSpatialNeighbor(current,candidates,direction,camera,access.reach);
    if(!next && station.body) {
      const {pos}=state().player;
      const other=candidates.filter(n=>n.station.body!==station.body && accessibleFallen(n.station.body,n.point.world,pos));
      next=chooseSpatialNeighbor(current,other,direction,camera,access.reach,true);
    }
    if(next) seat(next.station,next.row,next.side);
  }
  function changeTilt(value){
    if(!cutting || station.body || drag || owner!==null || state().saw?.depth)return;
    preferredTilt=tilt=value;
    setCut();
    sync();
  }
  function angle(direction) {
    if(drag||phase!=='work'||owner!==null||station.body)return;
    if(cutting)return changeTilt(THREE.MathUtils.clamp(tilt+45*direction,-45,45));
    const desired=stepAngle(tilt,direction);
    const sign=station.kind==='trunk'?-1:1;
    tilt+=sign*game.tiltEngineeringCut(sign*(desired-tilt));
    preferredTilt=tilt;
    $('message').textContent=Math.abs(desired-tilt)>.05?'Шину держат стенки пропила. Для другой плоскости начни новый пропил.':'';
    sync(); previousDrawing='';
  }
  function begin(id) {
    if(drag||phase!=='work'||owner!==null||!state().saw)return false;
    owner=id; $('saw').classList.add('pressed');
    if(cutting){
      mobile.start();
      mobile.tilt(tilt,true);
    }
    if(orbit.t===1) game.press();
    return true;
  }
  function bindSaw(el) {
    el.addEventListener('pointerdown',e=>{
      if(phase!=='work'||settling||e.button!==0||owner!==null) return;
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
    const current=key(), reach=game.engineeringAccessRange().reach, {pos:playerPos}=state().player;
    if(owner===null)for(const node of available){
      const p=node.point, pos=p.world.clone(), body=node.station.body;
      if(body!==station.body && (!station.body || !tree.world.bodies.includes(body)))continue;
      if(p.kind==='trunk'){
        const facing=(camera.position.x-pos.x)*Math.cos(p.azimuth)+(camera.position.z-pos.z)*Math.sin(p.azimuth);
        if(facing<=0)continue;
      }else{
        (p.limb??p.log).group.localToWorld(pos.copy(p.contact));
        if(!body && pos.distanceTo(camera.position)>reach)continue;
      }
      if(body!==station.body && !accessibleFallen(body,pos,playerPos))continue;
      const saved=history.has(node.id)||(node.id===current&&saw.depth>0);
      if(!saved && !node.station.body && Math.abs(pos.y-selected.point.world.y)>.46)continue;
      pos.project(camera);
      if(Math.max(Math.abs(pos.x),Math.abs(pos.y),Math.abs(pos.z))>1)continue;
      const x=(1+pos.x)*w/2,y=(1-pos.y)*h/2;
      const chosen=sameStation(node,selected)&&node.row===selected.row&&node.side===selected.side;
      spots.push({x,y,node});
      g.globalAlpha=p.kind==='trunk' && station.kind==='trunk' && p.stemIndex!==station.stemIndex ? .4 : 1;
      g.beginPath();g.arc(x,y,chosen?8:saved?5:3,0,Math.PI*2);
      g.fillStyle=saved?'#d2783a':chosen?'#31423c':'#fff3cc';g.fill();
      g.strokeStyle=chosen||saved?'#fff5ce':'#463625';g.lineWidth=chosen?2:1.2;g.stroke();
      if(chosen){g.fillStyle='#ffcb70';g.fillRect(x-2,y-2,4,4);}
    }
    g.globalAlpha=1;
    if(mobile.control.bias && !drag && orbit.t===1){
      const end=game.engineeringBarEnd(mobile.control.bias).project(camera);
      const x=(1+end.x)*w/2,y=(1-end.y)*h/2;
      g.beginPath();g.moveTo(x-6,y-15);g.lineTo(x+6,y-15);g.lineTo(x,y-5);g.closePath();
      g.fillStyle='#b14820';g.strokeStyle='#ffefc8';g.lineWidth=1.5;g.fill();g.stroke();
    }
  }
  function spotAt(e) {
    const rect=canvas.getBoundingClientRect();
    const x=e.clientX-rect.left, y=e.clientY-rect.top;
    let distance=24, node;
    for(const spot of spots){
      const d=Math.hypot(spot.x-x,spot.y-y);
      if(d<distance){distance=d;node=spot.node;}
    }
    return {node,distance,x,y,rect};
  }
  function pointUnderMouse(e) {
    const {node,distance,x,y,rect}=spotAt(e);
    if(node && distance<=9)return node.id===key();
    // Шина может уйти в древесину. Активная точка остаётся доступной.
    if(node?.id===key())return true;
    const end=side=>{
      const p=game.engineeringBarEnd(side).project(camera);
      return V((1+p.x)*rect.width/2,(1-p.y)*rect.height/2);
    };
    const bar=new THREE.Line3(end(-1),end(1)), p=V(x,y);
    return bar.closestPointToPoint(p,true,V()).distanceTo(p)<12;
  }
  function moveDrag(e){
    if(e.pointerType==='mouse' && cutting && !settling && !drag && owner===null) {
      canvas.classList.toggle('at-saw',orbit.t===1 && pointUnderMouse(e));
    }
    if(drag?.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.view && Math.hypot(dx,dy)<5)return;
    drag.hold=null;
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
      else if(!current.moved && current.hold===null)hit=spotAt(e).node;
    }
    if(hit && hit.id!==key())seat(hit.station,hit.row,hit.side);
    else {if(current.view)startOrbit();sync();}
  }
  if(mobile){
    canvas.addEventListener('pointermove',moveDrag);
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{
      if(owner===e.pointerId){stop();sync();}
      else endDrag(e);
    });
    canvas.addEventListener('pointerdown',e=>{
      if(!cutting||settling||owner!==null||drag||e.button!==0||orbit.t<1)return;
      e.preventDefault();canvas.setPointerCapture(e.pointerId);
      const onSaw=e.pointerType==='mouse' && pointUnderMouse(e);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,hold:onSaw?0:null};
      mobile.tilt(tilt,true);
    });
  }else {bindSaw(canvas);bindSaw($('saw'));}
  canvas.addEventListener('contextmenu',e=>{
    if(phase!=='work' || e.pointerType==='touch')return;
    e.preventDefault();
    if(drag)endDrag({pointerId:drag.id});
    leave();
  });
  canvas.addEventListener('pointerdown',e=>{
    if((phase!=='survey' && !fallView)||e.button!==0 || look) return;
    look={id:e.pointerId,grasp:state().grasp,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false,fromFall:Boolean(fallView)};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if((phase==='survey'||fallView)&&look?.id===e.pointerId) {
      if(!look.moved && Math.hypot(e.clientX-look.startX,e.clientY-look.startY)<8)return;
      look.moved=true;
      if(fallView) resumeSurvey();
      const dx=e.clientX-look.x, dy=e.clientY-look.y;
      if(look.fromFall && e.pointerType==='touch') game.touchWalk(dx*.01,-dy*.01);
      else game.look(dx*.005,dy*.004);
      look.x=e.clientX;look.y=e.clientY;
    }
  });
  function finishLook(e) {
    if(look?.id!==e.pointerId)return;
    const tap=!look.fromFall && !look.moved && Math.hypot(e.clientX-look.startX,e.clientY-look.startY)<8;
    const heldAtStart=look.grasp;
    look=null;
    if(!marks || !tap || phase!=='survey' || e.type!=='pointerup' || heldAtStart!==state().grasp)return;
    if(heldAtStart)return interact();
    const box=canvas.getBoundingClientRect();
    const target=marks.pick(e.clientX-box.left,e.clientY-box.top,camera);
    if(target)interact(target);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,finishLook);
  for(const button of stand.querySelectorAll('[data-step]')) button.onclick=()=>step(button.dataset.step);
  $('minus').onclick=()=>angle(-1);$('plus').onclick=()=>angle(1);
  $('back').onclick=()=>leave();$('approach').onclick=()=>interact(focus);
  $('hands').onclick=()=>{
    if(state().held===2) {
      if(!mobile && !state().grasp) {
        clearTargets();
        game.selectEngineeringSaw();
        $('message').textContent='Выбери подсвеченный ствол.';
        sync();
      }
      return;
    }
    if(phase==='work') storeCut();
    clearTargets();
    game.selectEngineeringHands();
    if(phase==='work') leave('Выбраны свободные руки.');
    $('message').textContent='Коснись древесины или нажми F.';
    sync();
  };
  $('manual-action').onclick=()=>interact(focus);
  function manual(target) {
    if(state().held!==2) return;
    const wasHolding=Boolean(state().grasp);
    if(yard) game.handleEngineeringWood(target);
    else {game.press();game.release();}
    const reason=target?.body.wood;
    const message=state().grasp ? 'Древесина в руках. Перенеси её к поленнице или костру и отпусти.'
      : wasHolding?'Древесина отпущена.':reason?.tooHeavy?reason.verdict:'Подойди ближе к древесине.';
    $('message').textContent=message;
    if(!state().grasp && !wasHolding)walk?.notify(message);
    sync();
  }
  function cleanFallen() {
    resumedAtTree=false;
    clearTargets();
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
  $('new').onclick=()=>{
    if(settling)return;
    seat(station,row,side,false);$('message').textContent='Новая плоскость. Предыдущий пропил сохранён.';
  };
  $('previous').onclick=()=>{
    if(settling)return;
    const saved=(history.get(key())??[]).filter(c=>c.saw!==state().saw).at(-1);
    if(!saved)return;
    arrows.hide();stop();storeCut();game.clearEngineeringCut();tilt=station.body?0:saved.tilt;
    setCut(saved);sync();previousDrawing='';
  };
  $('reset').onclick=async()=>{
    stop();phase='reset';sync();$('reset').disabled=true;
    try {await reset();start();} finally {$('reset').disabled=false;}
  };
  addEventListener('keydown',e=>{
    if(fallView && ['KeyW','KeyA','KeyS','KeyD'].includes(e.code)) resumeSurvey();
    if(yard && phase==='survey' && e.code==='KeyF' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.target.matches('select,input,textarea')) {
      if(!e.repeat)interact(focus);
      e.preventDefault();
      return;
    }
    if(drag||phase!=='work'||e.altKey||e.ctrlKey||e.metaKey)return;
    const shortcut=(e.code==='Space'||e.code==='Escape') && e.target.matches('.ms-controls input');
    if(!shortcut && e.target.matches('select,input,textarea'))return;
    if(pointKeys[e.code]) step(pointKeys[e.code]);
    else if(e.code==='KeyQ'||e.code==='KeyE') angle(e.code==='KeyQ'?-1:1);
    else if(e.code==='Escape')leave();
    else if(e.code==='Space'||(e.code==='Enter'&&e.target===$('saw'))) {if(!e.repeat)begin(e.code);}
    else return;
    e.preventDefault();
  });
  addEventListener('keyup',e=>{if(owner===e.code){stop();sync();}});
  function cancelInput(){
    look=null;
    if(!cutting){stop();return;}
    if(drag)endDrag({pointerId:drag.id});
    stop();sync();
  }
  addEventListener('blur',cancelInput);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelInput();});
  function start() {
    clearTargets();
    if(!mobile) preferredTilt=0;
    arrows.hide();tree=state().round; landedTree=null; phase='survey'; history.clear(); point=orbit=seatedSaw=settling=null; standingMask=null;leftAt=null;resumedAtTree=false;
    $('cleanup-choice').hidden=true;
    shadow.update(tree);
    game.enter(spawn ?? {x:tree.base.x,z:tree.base.z+4.4},0,document.body.classList.contains('touch'),false);
    tree=state().round;
    game.setEngineeringPose(state().player.pos,0,.12);
    lastPosition.copy(state().player.pos);
    status('Осмотр дерева','Коснись ствола или подойди к нему');
    $('message').textContent=''; sector.group.visible=true;sync();read(true);
  }
  function finish(title) {
    if(yard) fallView=yardFallView(state(),camera.position);
    phase='done';stop();look=point=orbit=seatedSaw=settling=null;sector.group.visible=second.group.visible=false;shadow.hide();arrows.hide();$('cleanup-choice').hidden=true;sync();status(title,'');
    if(yard) return;
    $('message').textContent='Сбрось стенд, чтобы повторить опыт.';if(forecast) read(true);
  }
  function landed() {
    if(yard) {
      // После пропуска игрок уже может пилить другое дерево.
      if(fallView && fallView.fall===state().round.fall) fallView.land();
      yard.reset();
      lastTool=null;
      return;
    }
    landedTree=state().round;
    resumeSurvey();
  }
  function resumeSurvey() {
    fallView=null;
    tree=state().round; phase='survey'; point=orbit=seatedSaw=settling=null; standingMask=null;leftAt=null;resumedAtTree=false;
    sector.group.visible=true; shadow.update(tree); arrows.hide();
    $('cleanup-choice').hidden=Boolean(yard)||!game.hasFallenWood();
    if(yard) status('Осмотр двора');
    else status('Дерево на земле','Выбери уборку или продолжай самостоятельную разделку.');
    $('message').textContent=''; sync(); read(true);
  }
  function syncCleanup(){
    const button=$('cleanup-all');
    if(!walk || !yard)return updateCleanupVisibility(button,game.hasFallenWood);
    button.hidden=false;
    button.disabled=!game.hasFallenWood();
  }
  function read(force=false) {
    const {saw,player,trees,grasp}=state();
    const surveying=yard && phase==='survey';
    const hasStandingTarget=!surveying || (focus && !focus.body && !tree.done);
    const fallen=phase==='work' && Boolean(station.body);
    const lengthTarget=fallen && !settling && (station.kind==='log' || station.kind==='branch' && station.axis.stem!==undefined);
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
    if(standingMask!==tree.standing) {envelope=crownEnvelope(tree);standingMask=tree.standing;}
    const standingCut=phase==='work' && station.kind==='trunk' && Boolean(tree.standing & (1<<station.stemIndex));
    const show=hasStandingTarget && !fallen && (phase!=='work' || standingCut);
    forecast=show ? fallPlan(tree,envelope,standingCut?saw:null,standingCut?point.y:0)
      : {dir:V(),reach:envelope.height,half:0};
    second.group.visible=false;
    if(phase!=='done'){
      sector.update(tree,forecast,forecast.tips?.[0]);
      if(forecast.other || forecast.tips)second.update(tree,forecast.other??forecast,forecast.tips?.[1]);
    }
    hazard?.(cutting && standingCut,tree,forecast);
    const compact=cutting || (mobile && phase==='survey');
    if(compact)mobile.forkLegend(forecast);
    const threats=utilityThreats(forecast,tree.base,envelope.height,utilityObstacles);
    const warning=$('utility-warning');
    const threatenedUtilities=new Set([...threats].map(({utility})=>utility));
    const warningText=['gas','power'].filter(name=>threatenedUtilities.has(name))
      .map(name=>name==='gas'?'Угроза газопроводу':'Угроза проводам').join(' · ');
    const warningVisible=Boolean(warningText);
    if(warning.textContent!==warningText)warning.textContent=warningText;
    warning.classList.toggle('is-visible',warningVisible);
    warning.setAttribute('aria-hidden',String(!warningVisible));
    const fire=compact && yard && state().woodyard.campfire.group.getWorldPosition(V());
    paintDrawing(compact?mobile.plan:plan,g=>drawPlan(g,tree,envelope,forecast,player,fire?planObjects:obstacles,trees,compact,threats,fire),compact);
    const section=phase==='work'&&saw;
    const mass=surveying ? grasp?.mass ?? focus?.mass : tree.mass;
    $('value-a').textContent=mass==null?'—':Math.round(mass)+' кг';
    if(phase==='survey')walk?.refresh();
    const strength=fallen || !hasStandingTarget ? null : remainingStrength(tree), strengthValue=$('strength');
    strengthValue.hidden=strength===null || phase==='done';
    if(!strengthValue.hidden) {
      $('value-b').textContent=decimal(strength.percent)+'%';
      strengthValue.dataset.color=strength.color;
    }
    if(cutting) {
      mobile.read(strength,formatTreeTilt(tree.lean?.tilt??0),settling?'Древесина оседает.':saw?.pinched?'Шина зажата':
        saw?.narrow || saw?.branchStopped || (!saw?.kerf && tree.squeeze)?'Щель сжимается':'',lengths,fallen,tree);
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
    if(fallView) {
      if(fallView.frame(camera,dt,canvas.clientWidth/canvas.clientHeight)) return;
      resumeSurvey();
    }
    if(phase==='survey') walk?.tick(dt);
    if(yard && phase==='survey' && $('cleanup-choice').hidden) survey();
    const selected=focus?.tree ?? state().round;
    if(phase==='survey' && selected!==tree) {
      tree=selected; standingMask=null;
      shadow.update(tree); read(true);
    }
    if(phase==='work' ? station.body : yard && (!focus || focus.body || tree.done)) shadow.hide(); else shadow.update(tree);
    const {player}=state();
    if(resumedAtTree) {leftAt=player.pos.clone();leftKey=null;resumedAtTree=false;}
    if(phase==='survey' && $('cleanup-choice').hidden)walkUp(player.pos,dt);
    if(phase==='work'&&!state().saw) {
      if(!settling) {
        if(!seatedSaw?.separatedParts) {
          arrows.hide();stop();
          leftAt=player.pos.clone();leftKey=null;standingMask=null;
          returnToSurvey(player.pos,'Участок отделился.');
          return;
        }
        settling=seatedSaw.separatedParts;
        game.holdEngineeringForSettling();
        arrows.hide();stop();
        if(mobile){drag=mobile.control.preview=null;spots=[];dots.hidden=true;canvas.classList.remove('at-saw');}
        $('message').textContent='Древесина оседает.';sync();read(true);
      }
      if(settling.some(body=>tree.world.bodies.includes(body) && !settledWood(body)))return;
      const choices=nodes().filter(n=>accessibleFallen(n.station.body,n.point.world,player.pos));
      const next=nextFallenCut(choices,player.pos,settling);
      if(!next) {leave('Доступных точек разделки больше нет.');return;}
      settling=null;
      beginAt(next);
    }
    if(phase==='work') {
      // Движение мыши до начала реза остаётся обходом ствола. Короткий щелчок не пилит.
      if(drag && drag.hold!==null && (drag.hold+=dt)>=.16){
        const {id}=drag;
        drag=null;
        begin(id);
      }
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
    clock+=dt;if(clock>=.1) {clock=0;read();syncCleanup();}
  }
  return {start,finish,landed,tick};
}
