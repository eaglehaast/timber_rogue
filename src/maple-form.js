import * as THREE from 'three';
import { BARK_TILE } from './bark.js';
import { section } from './axis.js';
import { generator, smoothNoise } from './random.js';
import { YARD } from './fence.js';

const smooth=THREE.MathUtils.smoothstep;
const vec=()=>new THREE.Vector3();

// Маленькие побеги пропускаем. Утолщаем только зону выхода ветви из коры.
function joints(skeleton){
  return skeleton.axes.filter(a=>a.parent?.bark && a.stem===undefined && (!a.low || a.points[0].p.y>=1.65) && a.points[0].r>.024).map(a=>{
    const {center,tangent,r}=section(a.parent,a.attach);
    const radius=a.points[0].r;
    const axis=section(a,Math.min(a.len,r+radius)).center.sub(center).normalize();
    const out=axis.clone().addScaledVector(tangent,-axis.dot(tangent)).normalize();
    const foot=center.clone().addScaledVector(axis,r/Math.max(.4,out.dot(axis)));
    const base=center.clone().addScaledVector(axis,r/Math.max(.35,out.dot(axis)));
    const az=Math.atan2(out.z,out.x);
    return {center,tangent,r,radius,axis,out,foot,base,angle:az>0?az-tau:az,source:a};
  });
}

function collar(p,n,j,blend,tex){
  const {center,tangent,r,radius,axis,out}=j;
  const delta=p.clone().sub(center);
  const height=delta.dot(tangent);
  const radial=delta.clone().addScaledVector(tangent,-height);
  const gap=radial.length()-r;
  const along=delta.dot(axis);
  if(along<=0 || radial.dot(out)<.28*r)return blend;
  const offset=delta.addScaledVector(axis,-along);
  const side=offset.length();
  const onBranch=Math.abs(n.dot(axis))<Math.abs(n.dot(tangent));
  if(onBranch && side<1.6*radius && blend!==undefined){
    const t=1-smooth(gap,-.65*radius,2.6*radius);
    const below=Math.max(0,-n.dot(tangent));
    // У основания волокна заворачивают вдоль ствола.
    const across=axis.clone().cross(n).dot(tangent);
    tex.x+=across*radius*1.52*t/BARK_TILE;
    // Нижняя кромка уходит внутрь ствола, верхняя образует пазуху.
    p.addScaledVector(n,t*radius*.24);
    p.addScaledVector(out,-t*radius*(.14+.62*below));
    p.addScaledVector(tangent,-t*radius*(.25+.78*below));
    n.lerp(radial.normalize(),1-smooth(gap,.35*radius,2.4*radius)).normalize();
    return Math.max(blend,2*(1-smooth(gap,.48*radius,3*radius)));
  }
  if(!onBranch && Math.abs(gap)<r*.38){
    const k=1-smooth(side,radius*.6,radius*2.35);
    p.addScaledVector(out,radius*.38*k);
    n.lerp(offset.normalize(),.32*k).normalize();
  }
  return blend;
}


// На обшивке и после первого пропила используем одинаковый рельеф. Ось и расчёт прочности не меняются.
function relief(p,n,stem,a,y){
  const dx=Math.cos(a),dz=Math.sin(a);
  const strength=stem.radius*(1-smooth(y,2.4,3.2));
  const shift=strength*(.054*Math.sin(3*a+1.6*y)+.034*Math.cos(5*a-.85*y)+.028*Math.sin(2.8*y));
  p.x+=dx*shift; p.z+=dz*shift;
  if(n){
    const tilt=.16*Math.cos(3*a+1.6*y)-.17*Math.sin(5*a-.85*y);
    n.x+=dz*tilt*strength/stem.radius;n.z-=dx*tilt*strength/stem.radius;
    n.normalize();
  }
  if(y>=1.3)return;
  for(const l of stem.lobes){
    const theta=a-l.at-.18*y;
    const width=l.w+.14*y;
    const ridge=Math.exp(-2*(1-Math.cos(theta))/(width*width));
    const length=(l.root*.86+.48*stem.radius)*Math.exp(-y/.11)+stem.radius*l.size*Math.exp(-y/.55);
    const run=length*ridge*(1-smooth(y,.7,1.3));
    p.x+=dx*run;p.z+=dz*run;
    if(!n)continue;
    const slope=run*Math.sin(theta)/(width*width*stem.radius);
    n.x-=dz*slope*.34;n.z+=dx*slope*.34;n.y+=run*2;
  }

  n?.normalize();
}

const tau=Math.PI*2;
// Нижние кольца идут от 0 до +2π, кольца кроны от 0 до −2π.
// Переносим начало отсчёта вниз, без дополнительного оборота в узоре.
function joinStem(tree,g,plain){
  const {position,normal,uv,blend}=g.attributes;
  const stems=tree.shape.stems, zone=tree.skeleton.zone;
  const p=vec(),n=vec();
  for(let i=0;i<position.count;i++){
    if(plain){
      const stem=stems[Math.floor(i*stems.length/position.count)];
      uv.setX(i,uv.getX(i)-tau*stem.radius/BARK_TILE);
      continue;
    }
    const y=position.getY(i);
    if(y<zone-.4 || y>zone+.62 || Math.abs(uv.getY(i)*BARK_TILE-y)>.4)continue;
    p.fromBufferAttribute(position,i);
    let stem=stems[0];
    const distance=s=>s.center(y).setY(y).distanceTo(p);
    if(stems.length===2 && distance(stems[1])<distance(stem))stem=stems[1];
    const c=stem.center(y),a=Math.atan2(p.z-c.z,p.x-c.x);
    const r=stem.outline(a,y);
    if(Math.abs(distance(stem)-r)>.32*r)continue;
    const k=1-smooth(y,zone+.025,zone+.58);
    const radius=r*(1-.09*(1-smooth(y,zone-.055,zone+.006)));
    p.lerp(c.setY(y).addScaledVector(vec().set(Math.cos(a),0,Math.sin(a)),radius),k);
    position.setXYZ(i,p.x,y,p.z);
    n.fromBufferAttribute(normal,i).lerp(vec().fromArray(stem.normal(a,y,r)),k).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
    const angle=a+tau*Math.round((uv.getX(i)*BARK_TILE/stem.radius-a)/tau);
    uv.setXY(i,THREE.MathUtils.lerp(uv.getX(i),angle*stem.radius/BARK_TILE,k),
      THREE.MathUtils.lerp(uv.getY(i),y/BARK_TILE,k));
    blend.setX(i,THREE.MathUtils.lerp(blend.getX(i),2,k));
  }
}

// Один и тот же рисунок в осях родителя на обеих сторонах развилки.
// Ширину наплыва считаем в радиусах ветви. Дальше по ветке остаётся её собственная кора.
function forks(g,plain,levels){
  const {position,normal,uv,parentBark}=g.attributes;
  const p=vec(),n=vec(),d=vec(),radial=vec(),off=vec();

  for(let i=0;i<position.count;i++){
    const nearby=levels.get(Math.floor(position.getY(i)));
    if(!nearby)continue;
    for(const j of nearby){
      const {source:a,radius:R,center,tangent,r,axis:dir,out,base:foot,angle}=j;
      const ref=a.parent.bark,range=R*6;
      if(Math.abs(position.getY(i)-foot.y)>range)continue;
      p.fromBufferAttribute(position,i);
      if(p.distanceToSquared(foot)>range*range)continue;
      d.subVectors(p,center);
      const h=d.dot(tangent);
      radial.copy(d).addScaledVector(tangent,-h);
      const gap=(radial.length()-r)/R;
      if(radial.dot(out)<.2*r || gap>4.5)continue;
      off.copy(d).addScaledVector(dir,-d.dot(dir));
      const side=off.length()/R;
      if(side>3.9)continue;
      n.fromBufferAttribute(normal,i);
      const branch=!plain && Math.abs(uv.getY(i)*BARK_TILE-(a.attach+h-ref.s+ref.y))>.42;
      const under=1-smooth(h-foot.y+center.y,-R,R);
      const width=3.9;
      const strength=branch?1-smooth(gap,.55,width):1-smooth(side,1.05,width);
      if(strength<=0)continue;
      const flare=branch ? .18 : .37;
      p.addScaledVector(out,R*strength*flare*(.52+under));
      if(branch)p.addScaledVector(tangent,-R*strength*.95*under);
      position.setXYZ(i,p.x,p.y,p.z);
      const axisNormal=radial.normalize();
      n.lerp(axisNormal,strength*(branch ? .9 : .53));
      n.normalize();
      normal.setXYZ(i,n.x,n.y,n.z);
      const phi=Math.atan2(axisNormal.z,axisNormal.x);
      const u=(phi+tau*Math.round((angle-phi)/tau))*ref.radius;
      const v=a.attach-ref.s+ref.y+h;
      parentBark.setXYZ(i,u/BARK_TILE,v/BARK_TILE,strength);
    }
  }
}

export function terrain(geo,trees){
  const {position,color}=geo.attributes;
  const noise=smoothNoise(generator(27));
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),z=-position.getY(i);
    const edge=Math.min(YARD.w/2-Math.abs(x),YARD.d/2-Math.abs(z));
    if(edge<=0)continue;
    const h=(noise(x*.87,z*.87)-.5)*.064+(noise(1.7*x,1.7*z)-.5)*.028;
    let base=Infinity;
    for(const t of trees)base=Math.min(base,Math.hypot(x-t.base.x,z-t.base.z)-t.shape.radius);
    const rise=.032*(1-smooth(base,.05,.79));
    const d=smooth(edge,0,1.2)*(h*smooth(base,.3,.84)+rise);
    const contact=.48+.52*smooth(base,0,.68);
    position.setZ(i,position.getZ(i)+d);
    color.setXYZ(i,color.getX(i)*contact,color.getY(i)*contact,color.getZ(i)*contact);
  }
  color.needsUpdate=position.needsUpdate=true;
  geo.computeVertexNormals();
}

// Библиотечная сетка общая для всех экземпляров и повторных посадок.
// После отделения ветви новую сетку оформляем только по оставшимся осям.
export function mapleForm({shape,skeleton}){
  const junctions=joints(skeleton);
  function dress(g,parts){
    if(g.hasAttribute('parentBark'))return;
    const plain=!parts, {position,normal,blend,uv}=g.attributes;
    const p=vec(),n=vec(),tex=new THREE.Vector2();
    const present=parts && new Set(parts.filter(part=>!part.cutFrom).map(part=>part.axis));
    const selected=plain?junctions:junctions.filter(j=>present.has(j.source));
    const levels=new Map();
    for(const j of selected){
      const low=Math.min(j.foot.y-4*j.radius,j.base.y-6*j.radius);
      const high=Math.max(j.foot.y+4*j.radius,j.base.y+6*j.radius);
      for(let k=Math.floor(low);k<=high;k++){
        if(!levels.has(k))levels.set(k,[]);
        levels.get(k).push(j);
      }
    }
    for(let i=0;i<position.count;i++){
      const nearby=levels.get(Math.floor(position.getY(i)));
      if(!plain&&!nearby)continue;
      p.fromBufferAttribute(position,i);
      n.fromBufferAttribute(normal,i);
      tex.fromBufferAttribute(uv,i);
      let age=blend?.getX(i);
      if(nearby)for(const j of nearby){
        if(p.distanceToSquared(j.foot)<16*j.radius*j.radius)age=collar(p,n,j,age,tex);
      }
      if(plain){
        const stem=shape.stems[Math.floor(i*shape.stems.length/position.count)], c=stem.center(p.y);
        relief(p,n,stem,Math.atan2(p.z-c.z,p.x-c.x),p.y);
        p.y-=.036*(1-smooth(p.y,0,.12));
      }else{
        blend.setX(i,age);
        uv.setX(i,tex.x);
      }
      position.setXYZ(i,p.x,p.y,p.z);
      normal.setXYZ(i,n.x,n.y,n.z);
    }
    g.setAttribute('parentBark',new THREE.BufferAttribute(new Float32Array(position.count*3),3));
    joinStem({shape,skeleton},g,plain);
    forks(g,plain,levels);
    g.computeBoundingSphere();
  }
  return dress;
}
const point=vec();
export function rimPoint(stem,c,dx,dz,y){
  const a=Math.atan2(dz,dx), k=stem.outline(a,y)/Math.hypot(dx,dz);
  point.set(c.x+dx*k,y,c.z+dz*k);
  relief(point,null,stem,a,y);
  return [point.x,point.z];
}
