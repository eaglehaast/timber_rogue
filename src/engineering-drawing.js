import { Vector3 } from 'three';
import { fallDirection } from './physics.js';
import { VOXEL } from './trunk.js';
import { utilitySectionThreatened } from './utility-collision.js';
import { FALL_DEFLECTION_LIMIT } from './fall-limits.js';


const ink = '#253b42', blue = '#2c6579', red = '#af422c', paper = '#f5efdf';
const v = new Vector3();
const TAU = Math.PI * 2;
const segment = (g, x, y, x1, y1) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke(); };
function text(g, label, x, y, color = ink) { g.fillStyle = color; g.fillText(label, x, y); }
function arrow(g, x, y, dx, dy, length, color=red) {
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2;
  const ex = x + dx * length, ey = y + dy * length;
  segment(g, x, y, ex, ey);
  g.beginPath(); g.moveTo(ex, ey);
  g.lineTo(ex - 8 * dx + 3 * dy, ey - 8 * dy - 3 * dx);
  g.lineTo(ex - 8 * dx - 3 * dy, ey - 8 * dy + 3 * dx); g.fill();
}

// Обход ветвей нужен только при смене дерева или состава стоящих вершин.
export function crownEnvelope(tree) {
  const crowns = tree.stems.map((stem, i) => {
    if (!(tree.standing & (1 << i))) return null;
    let tip = new Vector3(), spread = 0;
    for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)]) {
      for (const part of limb.parts) {
        for (const { s, p } of part.axis.points) {
          if (s < part.from || s > part.to) continue;
          if (p.y > tip.y) tip = p;
          spread = Math.max(spread, Math.hypot(p.x, p.z));
        }
      }
    }
    return { tip, height: tip.y, spread };
  });
  const live = crowns.filter(Boolean);
  return { crowns, height: Math.max(0,...live.map(c=>c.height)), spread: Math.max(0,...live.map(c=>c.spread)) };
}

export function fallPlan(tree, envelope, saw, y) {
  const sector = (crown, dir, level) => {
    const reach = Math.max(.1, crown.height - level);
    return { dir, reach, half: Math.atan2(crown.spread, reach) + FALL_DEFLECTION_LIMIT };
  };
  const measured = tree.lean
    ? tree.lean.balanced ? tree.lean.u.clone() : fallDirection(tree.lean)
    : tree.com.clone().add(tree.sway).setY(0).normalize();
  const level = tree.voxels.cutHigh >= 0 ? (tree.voxels.middle + .5) * VOXEL : y;
  const joint = sector(envelope, measured, level);
  if (tree.standing !== 3) return joint;

  // После первого реза связность древесины известна по слою кубиков.
  // До реза ориентируемся на высоту развилки в модели.
  const selected = saw?.stemIndex ?? (tree.body === 2 ? 1 : 0);
  const mask = saw?.depth || !saw ? tree.body : saw.stemMask || 3;
  if (mask !== 3) {
    const individual = i => {
      const crown = envelope.crowns[i];
      if (tree.lean && tree.body === (1 << i)) return sector(crown, measured, level);
      const pivot = tree.shape.stems[i].center(y);
      const stem = tree.stems[i];
      let center = stem.com;
      if (stem.mass === 0) {
        const wood = tree.voxels.measure(1 << i);
        if (!(wood.volume > 0) || !Number.isFinite(wood.volume))
          throw new Error(`fallPlan: нет древесины у стоящего ствола ${i}, объём ${wood.volume}`);
        center = wood.center;
        if (!Number.isFinite(center.x) || !Number.isFinite(center.y) || !Number.isFinite(center.z))
          throw new Error(`fallPlan: некорректный центр древесины ствола ${i}: ${center.toArray()}`);
      }
      const dir = center.clone().add(tree.sway).sub(pivot).setY(0).normalize();
      return sector(crown, dir, y);
    };
    return { ...individual(selected), other: individual(1-selected) };
  }
  // У общей опоры ось вращения одна. При повороте на 90° высота
  // переходит в дальность, а поперечное смещение каждой макушки сохраняется.
  if (measured.lengthSq()) {
    joint.tips = [selected, 1-selected].map(i => {
      const p = envelope.crowns[i].tip.clone().setY(0);
      return p.addScaledVector(measured, envelope.crowns[i].height - level - p.dot(measured));
    });
  }
  return joint;
}

export function paintDrawing(canvas, draw, compact=false) {
  const g = canvas.getContext('2d'), w = compact ? 256 : 320, h = 156;
  g.setTransform(canvas.width/w, 0, 0, canvas.height/h, 0, 0);
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#b2bdac55'; g.lineWidth = .55;
  g.beginPath();
  for (let x=0; x<w; x+=12) { g.moveTo(x,0); g.lineTo(x,h); }
  for (let y=0; y<h; y+=12) { g.moveTo(0,y); g.lineTo(w,y); }
  g.stroke();
  g.font = '11px ui-monospace, Menlo, monospace'; g.lineJoin = 'round';
  return draw(g);
}

export function drawPlan(g, tree, envelope, forecast, player, obstacles, trees, compact=false, threats=new Set(),fire=null) {
  const { dir, reach, half } = forecast, scale = fire ? 5.9 : 66 / Math.max(reach, forecast.other?.reach ?? 0, ...(forecast.tips ?? []).map(p=>p.length()), envelope.spread, 1);
  const x = fire ? 128+tree.base.x*scale : compact ? 128 : 138;
  const y = fire ? 78+tree.base.z*scale : compact ? 78 : 81;
  if(fire){
    g.fillStyle='#f6eedb';g.fillRect(0,0,256,156);
    g.strokeStyle='#a59a6d66';g.lineWidth=.8;
    for(let i=1;i<115;i++){
      const a=14+i*47%226,b=10+i*i*17%136;
      segment(g,a,b,a+1,b-3);segment(g,a+2,b,a+4,b-2);
    }
  }
  const houses=[];
  const at = (px, pz) => [x + (px - tree.base.x)*scale, y + (pz - tree.base.z)*scale];
  g.strokeStyle = '#526b64'; g.lineWidth = 1.4;
  for (const obstacle of obstacles) {
    let points;
    if (obstacle.kind === 'house') {
      const {x: hx, z: hz, w, d, yaw} = obstacle, c = Math.cos(yaw), s = Math.sin(yaw);
      points = [[-w/2,-d/2], [w/2,-d/2], [w/2,d/2], [-w/2,d/2], [-w/2,-d/2]]
        .map(([a,b]) => [hx + a*c + b*s, hz - a*s + b*c]);
    } else if (obstacle.kind === 'fence' || obstacle.kind === 'utility') points = obstacle.points;
    else throw new Error(`drawPlan: неизвестное препятствие ${obstacle.kind}`);
    if(compact && obstacle.kind==='house') houses.push(points);
    if(fire && obstacle.kind==='house'){
      const [cx,cy]=at(obstacle.x,obstacle.z),w=obstacle.w*scale/2,d=obstacle.d*scale/2;
      g.save();g.translate(cx,cy);g.rotate(-obstacle.yaw);
      g.fillStyle='#dac59e';g.fillRect(-w,-d,w,d*2);
      g.fillStyle='#ab8b65';g.fillRect(0,-d,w,d*2);
      g.strokeStyle='#674d37';g.lineWidth=.7;
      for(let j=-d+2;j<d;j+=3)segment(g,-w,j,w,j);
      g.lineWidth=1.8;segment(g,0,-d,0,d);g.restore();
    }
    if(obstacle.kind==='fence'){
      if(fire){
        g.strokeStyle='#785938';g.lineWidth=2;
        for(let i=1;i<points.length;i++){
          const [ax,ay]=at(...points[i-1]),[bx,by]=at(...points[i]);
          const count=Math.round(Math.hypot(bx-ax,by-ay)/5);
          for(let j=0;j<count;j++){
            const a=ax+(bx-ax)*j/count,b=ay+(by-ay)*j/count;
            if(ax===bx)segment(g,a-2,b,a+2,b);else segment(g,a,b-2,a,b+2);
          }
        }
      }else g.setLineDash([5,3]);
    }
    if(obstacle.kind==='utility') {
      if(obstacle.utility==='power')g.setLineDash([2,2]);
      for(let i=1;i<points.length;i++){
        const threatened=utilitySectionThreatened(threats,obstacle.utility,points[i-1],points[i]);
        g.strokeStyle=threatened?'#b72e22':'#73796d';
        g.lineWidth=threatened?2:1;
        g.beginPath();g.moveTo(...at(...points[i-1]));g.lineTo(...at(...points[i]));g.stroke();
      }
      g.setLineDash([]);
      g.strokeStyle='#526b64';g.lineWidth=1.4;
      continue;
    }
    g.beginPath();
    points.forEach(([px,pz],i) => g[i ? 'lineTo' : 'moveTo'](...at(px,pz)));
    g.stroke();
    if(obstacle.kind==='fence' || obstacle.kind==='utility') g.setLineDash([]);
    if(obstacle.kind==='utility') {g.strokeStyle='#526b64';g.lineWidth=1.4;}
  }
  if(fire){
    const [fx,fy]=at(fire.x,fire.z);
    g.save();g.translate(fx,fy);g.strokeStyle='#794126';g.lineWidth=2;
    segment(g,-7,6,7,3);segment(g,-7,3,7,6);
    g.fillStyle='#c44922';g.fill(new Path2D('M0 4Q-10 3 -4 -7L-2 -3Q2 -7 0 -13Q13 1 0 4Z'));
    g.fillStyle='#ffda78';g.fill(new Path2D('M0 4Q-5 3 1 -4Q5 3 0 4Z'));g.restore();
  }
  for (const other of trees) {
    if(fire){
      const [a,b]=at(other.base.x,other.base.z);
      g.save();g.translate(a,b);g.strokeStyle='#324a38';g.lineWidth=1.6;
      if(other.standing && !other.done){
        g.fillStyle='#a3ac78';
        const crown=new Path2D('M-6 1Q-9 -4 -4 -5Q0 -10 4 -5Q9 -4 6 1Q7 6 2 6Q-6 9 -6 1Z');
        g.fill(crown);g.stroke(crown);segment(g,-4,2,0,-3);segment(g,-1,4,3,-1);
      }else{g.beginPath();g.arc(0,0,2.5,0,TAU);g.stroke();}
      g.restore();continue;
    }
    if (other === tree) continue;
    const [ox,oz] = at(other.base.x,other.base.z);
    g.beginPath(); g.arc(ox,oz,other.shape.radius*scale,0,TAU); g.stroke();
  }
  const a = Math.atan2(dir.z, dir.x), r = reach*scale;
  if (dir.lengthSq()) {
    g.beginPath(); g.moveTo(x,y); g.arc(x,y,r,a-half,a+half); g.closePath();
    g.fillStyle='#bc634355'; g.fill(); g.strokeStyle='#ad523d'; g.lineWidth=1.5; g.stroke();
    g.save(); g.clip(); g.strokeStyle='#a54f3460';
    for (let i=x-160;i<x+160;i+=7) segment(g,i,y+80,i+100,y-80);
    if(compact){
      if(!forecast.tips){
        g.strokeStyle='#713b24';g.lineWidth=1.6;g.setLineDash([9,3,2,3]);
        segment(g,x,y,x+r*Math.cos(a),y+r*Math.sin(a));
        g.setLineDash([]);
      }
      g.fillStyle='#ca2921db';
      for(const house of houses){
        g.beginPath();
        house.forEach(([px,pz],i)=>g[i?'lineTo':'moveTo'](...at(px,pz)));
        g.fill();
      }
    }
    g.restore();
  }
  const other=forecast.other;
  if(other?.dir.lengthSq()){
    const a=Math.atan2(other.dir.z,other.dir.x), r=other.reach*scale;
    g.save();g.beginPath();g.moveTo(x,y);g.arc(x,y,r,a-other.half,a+other.half);g.closePath();
    g.fillStyle='#2c657924';g.fill();g.strokeStyle=blue;g.lineWidth=1.6;g.setLineDash([5,3]);g.stroke();
    arrow(g,x,y,other.dir.x,other.dir.z,r,blue);g.restore();
  }
  forecast.tips?.forEach((p,i)=>{
    const len=p.length();
    if(!len)return;
    if(i)g.setLineDash([5,3]);
    arrow(g,x,y,p.x/len,p.z/len,len*scale,i?blue:'#803621');
    g.setLineDash([]);
  });
  if(fire){
    const [a,b]=at(player.pos.x,player.pos.z);
    g.save();g.translate(a,b);g.rotate(-player.yaw);
    const mark=new Path2D('M0 -10L6 7L0 4L-6 7Z');
    g.fillStyle='#20475b';g.strokeStyle=paper;g.lineWidth=2;g.fill(mark);g.stroke(mark);g.restore();
    return;
  }
  g.fillStyle=ink; g.beginPath(); g.arc(x,y,Math.max(3,tree.shape.radius*scale),0,TAU); g.fill();
  if(compact){
    const a=Math.atan2(player.pos.z-tree.base.z,player.pos.x-tree.base.x);
    g.save();g.translate(x,y);g.rotate(a);g.fillStyle=blue;
    g.beginPath();g.moveTo(7,0);g.lineTo(15,-4);g.lineTo(15,4);g.closePath();g.fill();g.restore();
    return;
  }
  const px=x+(player.pos.x-tree.base.x)*scale, py=y+(player.pos.z-tree.base.z)*scale;
  g.save(); g.translate(px,py); g.rotate(-player.yaw); g.fillStyle=blue;
  g.beginPath(); g.moveTo(0,-5); g.lineTo(3.5,4); g.lineTo(-3.5,4); g.closePath(); g.fill(); g.restore();
  g.strokeStyle=ink; g.lineWidth=1; segment(g,13,137,13+2*scale,137);
  for (const at of [13,13+2*scale]) segment(g,at,134,at,140);
  text(g,'2 м',15,130);
}

function drawBranchSection(g, saw) {
  const k=saw.kerf, scale=54/k.r, x=137, y=78;
  g.beginPath(); k.outline.forEach(([a,b],i)=>g[i?'lineTo':'moveTo'](x+a*scale,y-b*scale)); g.closePath();
  g.fillStyle='#ced4bd'; g.fill(); g.strokeStyle=ink; g.stroke();
  if (!k.isPreview) {
    g.fillStyle=paper;
    for(let j=0;j<k.N;j++) for(let i=0;i<k.N;i++) if(k.cut[j*k.N+i])
      g.fillRect(x+(k.x(i)-k.cell/2)*scale,y-(k.x(j)+k.cell/2)*scale,k.cell*scale+.1,k.cell*scale+.1);
  }
  const [ex,ey]=k.flat(saw.edge), [dx,dy]=k.flat(v.set(0,1,0).applyQuaternion(saw.q),true);
  arrow(g,x+ex*scale-dx*20,y-ey*scale+dy*20,dx,-dy,40);
  text(g,'ветвь',220,36); text(g,'Ø '+Math.round(k.r*200)+' см',220,54,blue);
}

export function drawSection(g, tree, point, saw) {
  if (saw.limb) { drawBranchSection(g,saw); return; }
  if (saw.log) {
    const {log,kerf}=saw, scale=108/Math.max(2*kerf.r,.01), x=137, y=78;
    for(let k=0;k<log.m;k++) for(let i=0;i<log.n;i++) {
      if(!log.at(i,kerf.row,k)) continue;
      g.fillStyle='#cbd4bf';
      g.fillRect(x+(log.x(i)-kerf.center.x)*scale,y-(log.z(k)-kerf.center.z)*scale,
        VOXEL*scale+.1,VOXEL*scale+.1);
    }
    const d=v.set(0,1,0).applyQuaternion(saw.q);
    const dx=d.x,dy=-d.z,ex=x+(saw.edge.x-kerf.center.x)*scale,ey=y-(saw.edge.z-kerf.center.z)*scale;
    arrow(g,ex-dx*20,ey-dy*20,dx,dy,40);
    text(g,'комель',220,36);
    return;
  }
  const stem=tree.shape.stems[point.stemIndex], a=point.azimuth, rx=-Math.cos(a), rz=-Math.sin(a);
  const across=stem.outline(a,point.y)+stem.outline(a+Math.PI,point.y);
  const scale=126/across, cx=91, cy=78;
  const toX = p => cx+((p.x-saw.origin.x)*rx+(p.z-saw.origin.z)*rz)*scale;
  // Профиль в вертикальной плоскости подачи. Светлые разрывы — реально удалённые кубики.
  const row=2, xFor=(x,y)=>v.set(saw.origin.x+rx*(x-cx)/scale,point.y+(cy-y)/scale,saw.origin.z+rz*(x-cx)/scale);
  let oldLeft,oldRight;
  for(let y=0;y<156;y+=row) {
    let l, r;
    for(let x=14;x<294;x+=row) {
      const p=xFor(x,y);
      if(!stem.contains(p.x,p.y,p.z)) continue;
      l ??= x; r=x;
      const solid=tree.voxels.solid(p);
      if(solid) {
        g.fillStyle=(x+y)%16<3?'#aab9a4':'#cbd4bf'; g.fillRect(x,y,row,row);
      } else {
        g.fillStyle='#75493a'; g.fillRect(x,y,row,row);
      }
    }
    g.strokeStyle=ink;g.lineWidth=.9;
    if(l!==undefined && oldLeft!==undefined) {segment(g,oldLeft,y-row,l,y);segment(g,oldRight,y-row,r,y);}
    oldLeft=l;oldRight=r;
  }
  const d=v.set(0,1,0).applyQuaternion(saw.q), dx=d.x*rx+d.z*rz,dy=-d.y;
  const edgeX=toX(saw.edge), edgeY=cy-(saw.edge.y-point.y)*scale;
  g.strokeStyle='#5e797a';g.setLineDash([4,3]);segment(g,21,cy,293,cy);g.setLineDash([]);
  g.strokeStyle=red;g.lineWidth=1.4;g.setLineDash([5,3]);
  segment(g,edgeX,edgeY,edgeX+dx*115,edgeY+dy*115);g.setLineDash([]);
  arrow(g,edgeX-dx*42,edgeY-dy*42,dx,dy,42);
  g.fillStyle=red;g.beginPath();g.arc(edgeX,edgeY,3,0,TAU);g.fill();
  g.strokeStyle=ink;g.lineWidth=1; const w=.05*scale;
  segment(g,16,139,16+w,139);segment(g,16,136,16,142);segment(g,16+w,136,16+w,142);text(g,'5 см',16,132);
}
