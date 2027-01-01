import * as THREE from 'three';
import { BARK_TILE } from './bark.js';
import { section } from './axis.js';
import { generator, smoothNoise } from './random.js';
import { YARD } from './fence.js';

const smooth=THREE.MathUtils.smoothstep;
const vec=()=>new THREE.Vector3();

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

// Переносим рисунок со ствола только на боковую поверхность ветви.
// Соседние ветви, торцы и стенки пропила в эти диапазоны не входят.
function forks(g,parts){
  const {position,normal,uv,parentBark}=g.attributes;
  const n=vec(),radial=vec();
  for(const {part,start,end} of g.userData.forks){
    const a=parts[part].axis, ref=a.parent.bark, R=a.points[0].r;
    const {center,tangent,r}=section(a.parent,a.attach);
    const out=section(a,r+.21).center.sub(center);
    out.addScaledVector(tangent,-out.dot(tangent));
    const az=Math.atan2(out.z,out.x), angle=az>0?az-tau:az;
    for(let i=start;i<end;i++){
      if(uv.getY(i)*BARK_TILE>r*3+R*3)break;
      radial.fromBufferAttribute(position,i).sub(center);
      const h=radial.dot(tangent);
      radial.addScaledVector(tangent,-h);
      const strength=1-smooth(radial.length()-r,.03*R,2.1*R);
      if(!strength)continue;
      n.fromBufferAttribute(normal,i).lerp(radial.normalize(),strength*.63).normalize();
      normal.setXYZ(i,n.x,n.y,n.z);
      const phi=Math.atan2(radial.z,radial.x);
      const u=(phi+tau*Math.round((angle-phi)/tau))*ref.radius;
      parentBark.setXYZ(i,u/BARK_TILE,(a.attach-ref.s+ref.y+h)/BARK_TILE,strength);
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
  function dress(g,parts){
    if(g.hasAttribute('parentBark'))return;
    const plain=!parts, {position,normal}=g.attributes;
    const p=vec(),n=vec();
    if(plain)for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i);
      n.fromBufferAttribute(normal,i);
      const stem=shape.stems[Math.floor(i*shape.stems.length/position.count)], c=stem.center(p.y);
      relief(p,n,stem,Math.atan2(p.z-c.z,p.x-c.x),p.y);
      p.y-=.036*(1-smooth(p.y,0,.12));
      position.setXYZ(i,p.x,p.y,p.z);
      normal.setXYZ(i,n.x,n.y,n.z);
    }
    g.setAttribute('parentBark',new THREE.BufferAttribute(new Float32Array(position.count*3),3));
    joinStem({shape,skeleton},g,plain);
    if(parts)forks(g,parts);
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
