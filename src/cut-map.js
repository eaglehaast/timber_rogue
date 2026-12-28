import {isFallenSideBranch} from './wood-handling.js';
import {pointAt} from './maple.js';
import {formatWoodLength,woodLengths} from './engineering-length.js';

const paper='#fff3cc', bark='#654726', red='#b43e1e';
const path=(d,fill,stroke='none',w=1)=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const leaf=`<g stroke="${bark}" stroke-width=".6"><path d="M0 0Q1 -4 0 -12" fill="none"/>
  ${[[2,-70],[3,65],[8,-45],[8,46],[11,0]].map(([y,a])=>`<g transform="translate(0 -${y}) rotate(${a})">
  <path d="M0 0Q-3 -1 -2.5 -5L-3 -6Q-1 -7 0 -11Q2 -8 3 -7L2.5 -6Q4 -2 0 0Z" fill="${a<0?'#819844':'#b6b957'}"/>
  <path d="M0 0L0 -8" stroke="#f2dda3"/></g>`).join('')}</g>`;
const sideBranch=({station:s})=>s.kind==='branch'&&isFallenSideBranch(s.body,s.limb,s.axis);
const clamp=x=>Math.max(0,Math.min(1,x));

// Ветку отмечаем на высоте крепления. Координата s боковой оси начинается заново.
function level(node){
  let {axis}=node.station, s=node.point.s;
  while(axis?.parent && axis.stem===undefined){s=axis.attach;axis=axis.parent;}
  return axis ? pointAt(axis,s).p.y : s;
}

export function cutLayout(nodes,current,lengths,history){
  const local=nodes.filter(n=>n.station.body===current.station.body);
  if(!local.some(n=>n.id===current.id))local.push(current);
  const base=sideBranch(current)?local.find(n=>!sideBranch(n))??current:current;
  const [near,far]=base===current?lengths:woodLengths(base.station,base.row);
  const total=near.cm+far.cm, origin=level(base);
  const points=local.map(node=>{
    const same=node.station.axis===base.station.axis && node.station.log===base.station.log;
    const delta=same?node.point.s-base.point.s:level(node)-origin;
    const t=total?clamp((near.cm+100*delta)/total):.5;
    return {node,t,branch:sideBranch(node),saved:history.has(node.id),selected:node.id===current.id};
  }).sort((a,b)=>a.t-b.t);
  let count=0;
  for(const p of points){
    const sign=p.branch?(count++%2?1:-1):0;
    p.x=48-6*Math.cos(4*p.t)+sign*13;
    p.y=94-71*p.t-(p.branch?5:0);
    p.rx=22+316*p.t;
    p.ry=p.branch?62:73;
  }
  // Развилка даёт несколько резов на одном расстоянии. Разводим только отметки.
  for(const group of Map.groupBy(points,p=>p.branch).values()){
    const step=Math.min(9,296/group.length);
    let last=24-step;
    for(const p of group)last=p.rx=Math.max(last+step,p.rx);
    last=336+step;
    for(const p of group.toReversed())last=p.rx=Math.min(last-step,p.rx);
    for(let i=1;i<group.length;i++){
      const p=group[i],prev=group[i-1];
      if(Math.abs(p.y-prev.y)<4&&!p.branch)p.x=prev.x<48?51:45;
    }
  }
  return {points,dimensions:[near,far]};
}

function dot(p,x,y,r){
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${p.saved?'#d57933':p.branch?'#386248':paper}" stroke="${p.branch||p.saved?paper:'#483924'}" stroke-width="1"/>`;
}
function miniature(points,crown){
  let wood=path('M38 94Q39 69 49 48L52 22L55 48Q46 71 46 94Z','#bc8446',bark);
  if(crown)wood+='<g transform="translate(53 23) scale(.87)">'+leaf+'</g><g transform="translate(51 26) rotate(-57) scale(.72)">'+leaf+'</g>';
  let marks='';
  for(const p of points){
    const {x,y}=p,s=x>48?1:-1;
    if(p.branch){
      const arm=path('M-13 7Q3 5 16 -9Q5 1 -13 3Z','#ab773e',bark);
      wood+=`<g transform="translate(${x} ${y}) scale(${s} 1)">${arm}<g transform="translate(15 -9) rotate(32) scale(.79)">${leaf}</g><g transform="translate(10 -4) rotate(76) scale(.62)">${leaf}</g></g>`;
    }
    const slash=p.branch?`M${x-3*s} ${y-5}l${s*6} 10`:`M${x-7} ${y}h14`;
    marks+=p.selected?path(slash,'none',paper,4.5)+path(slash,'none',red,2.6):dot(p,x,y,1.65);
  }
  return wood+marks;
}

function ruler(points,f){
  const selected=points.find(p=>p.selected),c=selected.rx;
  const h=selected.branch?0:6.5*f*(.65+.35*f),y=58-h;
  const half=sign=>{
    const len=sign<0?c-22:338-c;
    const at=(x,z)=>`${c+sign*x} ${58+z-h*(1-x/len)**1.35}`;
    const arc=z=>`M${at(0,z)}Q${at(len*.45,z+1)} ${at(len,z)}`;
    const gap=Math.min(9,len*.4)*f;
    const shape=`M${at(0,0)}Q${at(len*.45,1)} ${at(len,0)}V82Q${at(len*.45,25)} ${at(0,24)}Z`;
    let art=path(shape,'url(#cut-wood)',bark);
    for(const z of [10,14,19])art+=path(arc(z),'none',z===14?'#af713b':'#fff1bb',.7);
    let ticks='';
    for(let x=6;x<len;x+=6)ticks+='M'+at(x,0)+'v'+(x%30?4:7);
    art+=path(ticks,'none',bark,.85);

    if(f&&!selected.branch)art+=path(`M${c} ${y-1}h${sign*(gap+1.6)}Q${c+sign*1.6} ${y+6*f} ${c+sign*1.6} ${y+24*f}H${c}`,'var(--paper)');
    for(const p of points)if(!p.selected&&(p.rx<c?-1:1)===sign){
      p.hitY=p.ry-h*(1-Math.abs(p.rx-c)/len)**1.35;
      art+=dot(p,p.rx,p.hitY,3);
    }
    return `<g style="--shift:${sign*7}px">${art}</g>`;
  };
  selected.hitY=selected.ry-h;
  return half(-1)+half(1)+(f===1?'':path(`M${c} ${y}v${f?24*f:24}`,'none',red,f?3:1.6));
}

function title(piece,x,label){
  return `<text x="${x}" y="18" font-size="13">${label}</text>
    <text x="${x}" y="40" font-size="${piece.ends?11:20}">${formatWoodLength(piece)}</text>`;
}

export function cutMap(el,choose){
  let points,percent,gesture;
  function at(e){
    const box=el.getBoundingClientRect(),scale=Math.min(box.width/452,box.height/104);
    const x=(e.clientX-box.left-box.width/2)/scale+226,y=(e.clientY-box.top-box.height/2)/scale+52;
    if(!gesture){
      if(x>98&&y<46)return;
      gesture={id:e.pointerId,mini:x<=98};
      el.setPointerCapture(e.pointerId);
    }
    if(gesture.id!==e.pointerId)return;
    const dist=p=>gesture.mini?Math.hypot(x-p.x,y-3-p.y):Math.hypot(x-97-p.rx,y-5-p.hitY);
    gesture.target=points.reduce((a,b)=>dist(a)<dist(b)?a:b);
    const p=gesture.target;
    const preview=el.querySelector('.cut-preview');
    preview.setAttribute('cx',gesture.mini?p.x:97+p.rx);
    preview.setAttribute('cy',gesture.mini?p.y+3:p.hitY+5);
  }
  el.onpointerdown=e=>{if(!gesture&&points&&e.button===0)at(e);};
  el.onpointermove=e=>{if(gesture)at(e);};
  el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{
    if(gesture?.id!==e.pointerId)return;
    const p=gesture.target;
    gesture=null;
    el.querySelector('.cut-preview').setAttribute('cx',-20);
    if(e.type==='pointerup'&&!p.selected)choose(p.node);
  };
  function update(value){
    if(!points||percent===value)return;
    percent=value;
    el.querySelector('.cut-percent').textContent=value+'%';
    el.querySelector('.cut-ruler').innerHTML=ruler(points,value/100);
  }
  return {
    show(nodes,current,lengths,history){
      gesture=null;
      percent=null;
      const layout=cutLayout(nodes,current,lengths,history);
      points=layout.points;
      const [near,far]=layout.dimensions;
      const branch=sideBranch(current);
      const crown=current.station.body.limbs?.some(l=>l.cards?.length)||current.station.body.limb?.cards?.length;
      el.innerHTML=`<svg viewBox="0 0 452 104" fill="#284338" font-family="Georgia,serif" font-weight="bold" text-anchor="middle">
        <defs><linearGradient id="cut-wood" x2="0" y2="1"><stop stop-color="#d09855"/><stop offset=".36" stop-color="#f9daa0"/><stop offset=".71" stop-color="#f0c480"/><stop offset="1" stop-color="#c48b50"/></linearGradient></defs>
        <g transform="translate(0 3)">${miniature(points,crown)}</g><path d="M98 10V94" stroke="#b8ac8c"/>
        <g transform="translate(97 5)">${title(near,73,'К основанию')}${title(far,287,'К вершине')}
        ${branch?`<text x="180" y="14" font-size="11">Ветка · ${lengths[1].cm} см</text>`:''}
        <text class="cut-percent" x="180" y="36" font-size="20" fill="${red}"></text><g class="cut-ruler"></g></g>
        <circle class="cut-preview" cx="-20" r="6" stroke="${red}" fill="none" stroke-width="2"/></svg>`;
      update(0);
    },
    update,
    finish(){
      update(100);
      const svg=el.firstElementChild;
      svg.querySelector('linearGradient').id='cut-previous';
      for(const shape of svg.querySelectorAll('[fill="url(#cut-wood)"]'))shape.setAttribute('fill','url(#cut-previous)');
      svg.classList.add('cut-finished');
      points=gesture=null;
      return svg;
    }
  };
}
