import { Vector3 } from 'three';


const ink = '#253b42', blue = '#2c6579', red = '#af422c', paper = '#f5efdf';
const v = new Vector3();
const TAU = Math.PI * 2;
const segment = (g, x, y, x1, y1) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke(); };
function text(g, label, x, y, color = ink) { g.fillStyle = color; g.fillText(label, x, y); }
function arrow(g, x, y, dx, dy, length) {
  g.strokeStyle = red; g.fillStyle = red; g.lineWidth = 2;
  const ex = x + dx * length, ey = y + dy * length;
  segment(g, x, y, ex, ey);
  g.beginPath(); g.moveTo(ex, ey);
  g.lineTo(ex - 8 * dx + 3 * dy, ey - 8 * dy - 3 * dx);
  g.lineTo(ex - 8 * dx - 3 * dy, ey - 8 * dy + 3 * dx); g.fill();
}

// Размер поля берём из оставшейся древесины выбранного падающего тела.
export function crownEnvelope(tree) {
  const traces = [];
  let height = 0, spread = 0;
  tree.stems.forEach((stem, i) => {
    if (!(tree.body & (1 << i))) return;
    for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)]) {
      for (const part of limb.parts) {
        const points = part.axis.points.filter(q => q.s >= part.from && q.s <= part.to);
        for (const { p } of points) {
          height = Math.max(height, p.y);
          spread = Math.max(spread, Math.hypot(p.x, p.z));
        }
        if (part.axis.level <= 2 && points.length) traces.push(points.map(q => q.p));
      }
    }
  });
  return { height, spread, traces };
}

export function paintDrawing(canvas, draw) {
  const g = canvas.getContext('2d'), w = 320, h = 156;
  g.setTransform(canvas.width/w, 0, 0, canvas.height/h, 0, 0);
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#b2bdac55'; g.lineWidth = .55;
  g.beginPath();
  for (let x=0; x<w; x+=12) { g.moveTo(x,0); g.lineTo(x,h); }
  for (let y=0; y<h; y+=12) { g.moveTo(0,y); g.lineTo(w,y); }
  g.stroke();
  g.font = '11px ui-monospace, Menlo, monospace'; g.lineJoin = 'round';
  draw(g);
}

export function drawPlan(g, tree, envelope, forecast, player, obstacles, trees) {
  const { dir, reach, half } = forecast, scale = 66 / Math.max(reach, envelope.spread, 1);
  const x = 138, y = 81;
  const at = (px, pz) => [x + (px - tree.base.x)*scale, y + (pz - tree.base.z)*scale];
  g.strokeStyle = '#526b64'; g.lineWidth = 1.4;
  for (const obstacle of obstacles) {
    let points;
    if (obstacle.kind === 'house') {
      const {x: hx, z: hz, w, d, yaw} = obstacle, c = Math.cos(yaw), s = Math.sin(yaw);
      points = [[-w/2,-d/2], [w/2,-d/2], [w/2,d/2], [-w/2,d/2], [-w/2,-d/2]]
        .map(([a,b]) => [hx + a*c + b*s, hz - a*s + b*c]);
    } else if (obstacle.kind === 'fence') points = obstacle.points;
    else throw new Error(`drawPlan: неизвестное препятствие ${obstacle.kind}`);
    g.beginPath();
    points.forEach(([px,pz],i) => g[i ? 'lineTo' : 'moveTo'](...at(px,pz)));
    g.stroke();
  }
  for (const other of trees) {
    if (other === tree) continue;
    const [ox,oz] = at(other.base.x,other.base.z);
    g.beginPath(); g.arc(ox,oz,other.shape.radius*scale,0,TAU); g.stroke();
  }
  g.strokeStyle = '#6f837980'; g.lineWidth = .75;
  for (const line of envelope.traces) {
    g.beginPath(); line.forEach((p,i) => g[i ? 'lineTo' : 'moveTo'](x+p.x*scale, y+p.z*scale)); g.stroke();
  }
  g.strokeStyle = '#455f615c'; g.setLineDash([3,4]);
  segment(g, x-84, y, x+84, y); segment(g,x,y-70,x,y+70); g.setLineDash([]);
  const a = Math.atan2(dir.z, dir.x), r = reach*scale;
  if (dir.lengthSq()) {
    g.beginPath(); g.moveTo(x,y); g.arc(x,y,r,a-half,a+half); g.closePath();
    g.fillStyle='#bc634326'; g.fill(); g.strokeStyle='#ad523d'; g.stroke();
    g.save(); g.clip(); g.strokeStyle='#a54f3460';
    for (let i=x-160;i<x+160;i+=7) segment(g,i,y+80,i+100,y-80);
    g.restore(); arrow(g,x,y,dir.x,dir.z,r);
  }
  g.fillStyle=ink; g.beginPath(); g.arc(x,y,3,0,TAU); g.fill();
  const mx=x+tree.com.x*scale, my=y+tree.com.z*scale;
  g.strokeStyle=red; g.lineWidth=1.2; g.beginPath(); g.arc(mx,my,3.8,0,TAU); g.stroke();
  segment(g,mx+3,my-3,210,29); text(g,'центр масс',213,29,red);
  const px=x+(player.pos.x-tree.base.x)*scale, py=y+(player.pos.z-tree.base.z)*scale;
  g.save(); g.translate(px,py); g.rotate(-player.yaw); g.fillStyle=blue;
  g.beginPath(); g.moveTo(0,-5); g.lineTo(3.5,4); g.lineTo(-3.5,4); g.closePath(); g.fill(); g.restore();
  g.strokeStyle=ink; g.lineWidth=1; segment(g,13,137,13+2*scale,137);
  for (const at of [13,13+2*scale]) segment(g,at,134,at,140);
  text(g,'2 м',15,130); text(g,'С ↑',278,18);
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
