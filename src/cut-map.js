import {isFallenSideBranch} from './wood-handling.js';
import {pointAt} from './maple.js';
import {formatWoodLength,woodLengths} from './engineering-length.js';

const paper='#fff3cc', ink='#294539';
const path=(d,fill,stroke='none',w=1)=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const sideBranch=({station:s})=>s.kind==='branch'&&isFallenSideBranch(s.body,s.limb,s.axis);
const clamp=x=>Math.max(0,Math.min(1,x));

// Ветку отмечаем на высоте крепления. Координата s боковой оси начинается заново.
function level(node){
  let {axis}=node.station, s=node.point.s;
  while(axis?.parent && axis.stem===undefined){s=axis.attach;axis=axis.parent;}
  return axis ? pointAt(axis,s).p.y : s;
}

export function cutLayout(nodes,current,lengths,history,available=nodes){
  const local=nodes.filter(n=>n.station.body===current.station.body);
  if(!local.some(n=>n.id===current.id))local.push(current);
  const base=sideBranch(current)?local.find(n=>!sideBranch(n))??current:current;
  const [near,far]=base===current?lengths:woodLengths(base.station,base.row,true);
  const total=near.cm+far.cm, origin=level(base);
  const points=local.map(node=>{
    const same=node.station.axis===base.station.axis && node.station.log===base.station.log;
    const delta=same?node.point.s-base.point.s:level(node)-origin;
    const t=total?clamp((near.cm+100*delta)/total):.5;

    const saved=history.get(node.id)?.at(-1)?.saw
    return {node,t,enabled:available.includes(node)||node.id===current.id,branch:sideBranch(node),depth:saved?.depthPercent/100 || 0,selected:node.id===current.id}
  }).sort((a,b)=>a.t-b.t)
  const span=Math.min(600,total)||1,L=258*total/span
  const selected=points.find(p=>p.selected)
  const pan=Math.max(0,Math.min(L-258,selected.t*L-129))
  // Разводим совпадающие проекции, сохраняя числовые размеры реза.
  for(const group of Map.groupBy(points,p=>p.branch).values()){
    const step=Math.min(14,(L-28)/Math.max(1,group.length-1))
    let x=14-step
    for(const [i,p] of group.entries()){
      p.u=x=Math.max(x+step,L*p.t)
      p.side=p.branch?(i%2?-1:1):0
    }
    x=L-14+step
    for(const p of group.toReversed())p.u=x=Math.min(x-step,p.u)
  }
  return {points,selected,L,pan,near,far,branch:sideBranch(current)?lengths[1]:null}
}

function line(s,c=ink,w=1){return `<path d="${s}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linejoin="round"/>`}
function text(x,y,s,z=21,c=ink){return `<text x="${x}" y="${y}" text-anchor="middle" font-size="${z}" fill="${c}">${s}</text>`}
const g=(t,s)=>'<g transform="'+t+'">'+s+'</g>'
const tr=(x,y,s)=>g('translate('+x+' '+y+')',s)
function nose(y,H,f){
 const tip=y+2*H*f, ink='#252c29',R=12,lift=3.7,count=10,w=3.2
 // Движение вокруг носа. У торцов видна стойка, в середине — верхняя пластина.
 const teeth=[]
 for(let i=0;i<count;i++){
  const a=(i+f*count*1.5)*2*Math.PI/count,depth=Math.cos(a),h=Math.sin(a),s=i%2?1:-1
  if(depth<-.55)continue
  const Y=R*h,Z=(R+lift)*h,wide=w+1,span=Math.max(.32,1.8*depth)
  let tooth=path('M-'+w+' '+Y+'L-'+wide+' '+Z+'H'+(wide*.5)+'L'+w+' '+Y+'Z','#899184',ink,.65)
  if(depth>0){
    tooth+=path('M-'+wide+' '+(Z-span)+'L'+(wide*.53)+' '+(Z-.62*span)+'L'+(wide*.3)+' '+(Z+span)+'H-'+wide+'Z','#e4e0ce',ink,.6)
    tooth+=line('M-'+(wide-.35)+' '+(Z+span-.35)+'h'+(wide*1.19),'#fff4d8',.75)
  }
  teeth.push({depth,art:g('scale('+s+' 1)',tooth)})
 }
 let base=path('M-'+w+' -'+R+'H'+w+'V'+R+'H-'+w+'Z',ink,ink,.45)

 const row=teeth.sort((a,b)=>a.depth-b.depth).map(t=>t.art).join('')
 return tr(0,tip,tr(0,-R-lift,base+row))
}
function measure({near,far,branch},x,cy,left,right){
 const a=near.cm,b=far.cm,total=a+b
 const cm=n=>n+' см'
 const dim='#56634d',thin='#897c5d'
 const arrow=(x,y,dir,c=dim)=>tr(x,y,g('scale('+dir+' 1)',path('M0 0L9 -2.6L7 0L9 2.6Z',c)))
 const pair=(x,title,v,c=ink)=>text(x,17,title,13,c)+text(x,40,v,21,c)
 const divide=line('M292 8v36',thin,.7)
 const full=far.ends?divide+text(345,16,"Стволы",13)+far.ends.map((e,i)=>text(345,31+14*i,cm(a+e.cm),13)).join(""):divide+pair(345,'Ствол',cm(total))
 const section=(l,r,y,v,size)=>text(Math.max(48,Math.min(244,(l+r)/2)),y,v,size)
 const span=(l,r,y,openL,openR)=>{
  let result=line('M'+l+' '+y+'H'+r,dim,1.1)
  for(const [u,sign,open] of [[l,1,openL],[r,-1,openR]]){
   result+=open?tr(u,y,g('scale('+sign+' 1)',line('M6 -4L0 0L6 4M11 -4L5 0L11 4',dim,1.2))):g('translate('+u+' '+y+') scale('+Math.min(1,(r-l)/20)+' 1)',arrow(0,0,sign))
  }
  return result
 }
 const along=s=>tr(146,cy,g('rotate(-6)',tr(-146,0,s)))
 if(branch)return divide+pair(345,'Ветка',cm(branch.cm))
 const y=34
 function length(l,r,n){
  const mid=(l+r)/2
  let s=span(l,r,y,l===17&&left,r===275&&right)
  if(l===17&&!left)s+=line('M17 18V39',thin,.85)
  if(r===275&&!right)s+=line('M275 11V39',thin,.85)
  if(r===275&&far.ends)return s+section(l,r,y+16,formatWoodLength(far),11)
  if(r-l>93)s+=tr(mid,y,'<rect x="-35" y="-10" width="70" height="20" fill="#f7efdc"/>'+text(0,6,cm(n),17))
  else s+=section(l,r,y+19,cm(n),17)
  return s
 }
 return along(length(17,x, a)+length(x,275,b)+line('M'+x+' 27v14','#191916',1.8))+full
}

function illustration(layout,j){
 const {points,selected,L,pan,branch}=layout,C=selected.u,deg=Math.PI/180
 const end=selected.node.station.body.limbs?.length || selected.node.station.kind==='branch'
 const [outline,wood,shade,pale]=['#543f29','#e7cca0','#9e7851','#fff1c9']
 const slope=-6,cs=Math.cos(slope*deg),sn=Math.sin(slope*deg)
 const cy=78
 const masks='<linearGradient id="fog'+j+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="black"/><stop offset=".19" stop-color="white"/><stop offset=".81" stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><linearGradient id="end'+j+'"><stop stop-color="black"/><stop offset=".085" stop-color="white"/><stop offset=".915" stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><mask maskUnits="userSpaceOnUse" x="0" y="0" width="293" height="180" id="v'+j+'"><rect y="0" width="293" height="180" fill="url(#fog'+j+')"/></mask><mask maskUnits="userSpaceOnUse" x="0" y="0" width="293" height="180" id="h'+j+'"><rect y="0" width="293" height="180" fill="url(#end'+j+')"/></mask>'
 const rot=(a,body)=>g('rotate('+a+')',body)
 const stroke=(d,w=1,c=outline)=>line(d,c,w)
 // Три сечения вдоль каждого рукава. Края и блик следуют одному изгибу.
 function arm(points){
  const rows=points.map(([x,y,r],i)=>{
   const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)]
   const angle=Math.atan2(b[1]-a[1],b[0]-a[0])
   return q=>[x-Math.sin(angle)*q*r,y+Math.cos(angle)*q*r]
  })
  function edge(q,back){
   const a=rows.map(row=>row(q))
   if(back)a.reverse()
   return a[0]+' C'+a.slice(1).join(' ')
  }
  const ribbon=(a,b,c)=>path('M'+edge(a)+' L'+edge(b,true)+'Z',c)
  return ribbon(-1,1,outline)+ribbon(-.76,.76,wood)+ribbon(.24,.77,shade)+ribbon(-.7,-.34,pale)
 }
 function crown(t){
  const root=36,y=t.axis(root)
  return [{x:root,art:arm([[root,y,4.5],[root+21,y+4,4],[58,56,3],[142,76,.2]])}]
 }
 function timber(len,small){
  const axis=u=>{
   const t=u/len
   if(small)return len*(.43*t*t-.08*t)
   if(!end)return 1.4*Math.sin(6*t)
   return 3*Math.sin(t*6)-2*t
  }
  const radius=u=>small?1.1+6.3*(1-u/len):14-(end?9:2)*u/len
  const p=(u,q)=>u.toFixed(2)+' '+(axis(u)+radius(u)*q).toFixed(2)
  const edge=q=>Array.from({length:small?30:45},(_,i)=>p(len*i/(small?29:44),q))
  const band=(a,b)=>'M'+edge(a).concat(edge(b).reverse()).join('L')+'Z'
  let art=path(band(-1,1),wood,outline,1.4)+path(band(.36,.94),shade)
  art+=path(band(-.86,-.53),pale)
  const n=small?9:36
  for(let i=0;i<n;i++){
   const u=len*(.015+((i*47+(small?1:0))%97)/130),q=((i*37)%17-8)/12
   const v=Math.min(len-.5,u+len*(.07+.17*(i%5)/5))
   art+=stroke('M'+p(u,q)+'Q'+p((u+v)/2,q+.17)+' '+p(v,q-.08),.64,i%3?outline:pale)
  }
  if(!small){
   for(let u=3;u<len-6;u+=3.3)art+=stroke('M'+p(u,.8)+'L'+p(u+4,.35),.59)
   art+=tr(0,axis(0),'<ellipse rx="3.3" ry="'+radius(0)+'" fill="'+pale+'" stroke="'+outline+'" stroke-width="1.2"/><ellipse rx="1.6" ry="8" fill="none" stroke="'+shade+'"/>')
  }
  return {axis,radius,art}
 }

 const trunk=timber(L,false)
 let cuts=''
 // Неглубокая выемка в том же слое, что и волокна древесины.
 function notch(t,u,p,i){
  if(p.selected||!p.depth)return
  const f=p.depth,r=t.radius(u),w=Math.min(5.6,3+3*f,u*.8)
  const rim=x=>t.axis(x)-t.radius(x)
  const tip=rim(u)+Math.min(1.35*r,4+10*f)
  const edge=sign=>{
   const x=u+w*sign,y=rim(x)
   return 'M'+x+' '+(y-.45)+'V'+y+' C'+(u+sign*w*.34)+' '+(y+1)+' '+(u+sign*1.2)+' '+tip+' '+u+' '+tip
  }
  const a=u-w,b=u+w
  const slot=edge(-1)+' C'+(u+1.2)+' '+tip+' '+(u+w*.34)+' '+(rim(b)+1)+' '+b+' '+rim(b)+'V-40H'+a+'Z'
  const key='kerf'+j+'-'+i
  cuts+='<clipPath id="'+key+'"><path clip-rule="evenodd" d="M-12 -60H'+(L+12)+'V200H-12Z '+slot+'"/></clipPath>'
  t.art='<g clip-path="url(#'+key+')">'+t.art+'</g>'+stroke(edge(-1)+edge(1),1.25,outline)
 }

 for(const [i,p] of points.entries()){
  if(!p.branch){notch(trunk,p.u,p,i);continue}
  const {axis,part}=p.node.station
  const len=140*Math.pow(Math.max(.7,(part.to-p.node.row)/4),.32)
  p.arm=timber(len,true)
  p.fork=crown(p.arm)
  notch(p.arm,22,p,i)
  p.angle=axis.parent?70:64
 }
 const labels=measure(layout,17+C-pan,cy,pan>0,pan+258<L)
 return function render(F){
  let marker='',pins='',defs=masks+cuts
  const done=F===1,bend=F*F*(3-2*F)
  function section(t,cutX,small,active,items){
   if(!active)return items.map(i=>i.art).join('')+t.art
   const y=t.axis(cutX),h=t.radius(cutX),pivot=y+h
   const lift=(small?1.6:3.4)*bend,top=y-h,tip=top+2*h*F
   const width=(small?14:19)*Math.pow(F,.68),neck=(small?4:5.4)*Math.min(1,5*F)
   if(!F){marker=tr(cutX,0,nose(top,h,0));return items.map(i=>i.art).join("")+t.art}
   let result=''
   for(const sign of [-1,1]){
    const id='slice'+j+(sign<0?'a':'b')
    const X=x=>cutX+sign*x
    const mouth=t.axis(X(width))-t.radius(X(width))
    const curve='M'+cutX+' '+tip+' C'+X(neck)+' '+tip+' '+X(neck*1.1)+' '+(mouth+.035*(tip-mouth))+' '+X(width)+' '+mouth
    const mask=curve+'L'+X(width+3)+' -230H'+X(800)+'V230H'+cutX+'Z'
    defs+='<clipPath id="'+id+'">'+path(mask,'black')+'</clipPath>'
    const a=sign*bend*(small?4:1.18)
    const move=s=>tr(0,-lift,g('rotate('+a+' '+cutX+' '+pivot+')',s))
    let part=items.filter(i=>sign===(i.x<cutX?-1:1)).map(i=>i.art).join('')
    part+='<g clip-path="url(#'+id+')">'+t.art+stroke(curve,2.2,outline)+'</g>'
    if(done&&(!small||sign>0))part='<g class="snap" style="--slide:'+sign*13+'px;--spin:'+sign*9+'deg;--hinge:'+cutX+'px '+pivot+'px">'+part+'</g>'
    result+=move(part)
   }
   if(!done)marker=tr(cutX,-lift,nose(top,h,F))
   return result
  }
  const attachments=[]
  const world=body=>tr(146,cy,rot(slope,tr(-129-pan,0,body)))
  function pin(p,x,y,angle=0){
   const d=x-129-pan,X=146+d*cs-y*sn,Y=cy+d*sn+y*cs
   p.x=X;p.y=Y;p.angleHit=angle+(p.side||1)*slope
   if(p.enabled&&!p.selected&&!done&&!p.depth)pins+='<circle cx="'+x+'" cy="'+y+'" r="3.15" fill="'+(p.branch?'#386248':paper)+'" stroke="'+(p.branch?paper:'#483924')+'"/>'

  }
  function position(u,v){
   if(branch)return [u,v]
   const a=Math.sign(u-C)*1.18*bend*deg,p=trunk.axis(C)+trunk.radius(C)
   return [C+(u-C)*Math.cos(a)-(v-p)*Math.sin(a),p+(u-C)*Math.sin(a)+(v-p)*Math.cos(a)-3.4*bend]
  }

  for(const p of points){
   const u=p.u,v=trunk.axis(u)
   if(!p.branch){pin(p,...position(u,v));continue}
   const t=p.arm,q=22,A=p.angle
   const wrap=s=>tr(u,v,g('scale(1 '+(-p.side)+') rotate(-'+A+')',s))
   attachments.push({x:u,art:wrap(section(t,q,true,p.selected,p.fork))})
   if(p.selected)marker=wrap(marker)
   const a=A*deg,d=t.axis(q)-(p.selected?1.6*bend:0)
   const [bx,by]=position(u,v),b=a+p.side*(branch?0:Math.sign(u-C)*1.18*bend*deg)
   pin(p,bx+q*Math.cos(b)+d*Math.sin(b),by+p.side*(q*Math.sin(b)-d*Math.cos(b)),b/deg)
  }
  const stem=section(trunk,C,false,!branch,attachments)
  let drawing=world(stem)
  if(!branch){
   const top=-92,bottom=28
   defs+='<mask id="axis'+j+'" maskUnits="userSpaceOnUse" x="0" y="0" width="293" height="180">'+tr(146,cy,rot(slope,'<rect x="-170" y="'+top+'" width="340" height="'+(bottom-top)+'" fill="url(#fog'+j+')"/>'))+'</mask>'
   drawing='<g mask="url(#axis'+j+')">'+drawing+'</g>'
  }
  return '<svg viewBox="0 0 400 180" font-family="Georgia,serif" font-weight="bold" fill="'+ink+'"><defs>'+defs+'</defs><g mask="url(#v'+j+')"><g mask="url(#h'+j+')">'+drawing+'</g></g>'+world(marker+pins)+labels+'</svg>'
 }
}

export function cutMap(el,choose,begin,release){
 let layout,render,percent,gesture,serial=0
 function cancel(notify=true){
  if(!gesture)return
  clearTimeout(gesture.hold)
  const {running,id}=gesture
  gesture=null
  if(running&&notify)release(id)
 }
 function target(e){
  const box=el.getBoundingClientRect(),scale=Math.min(box.width/400,box.height/180)
  const x=(e.clientX-box.left-box.width/2)/scale+200,y=(e.clientY-box.top-box.height/2)/scale+90
  let best=null,min=22
  for(const p of layout.points){
   if(!p.enabled||p.x<0||p.x>288)continue
   const dx=x-p.x,dy=y-p.y,a=p.angleHit*Math.PI/180
   const u=dx*Math.cos(a)+(p.side||1)*dy*Math.sin(a)
   const v=p.branch?dx*Math.sin(a)-p.side*dy*Math.cos(a):-dx*Math.sin(a)+dy*Math.cos(a)
   const reach=p.selected?28:p.depth?(p.branch?7:14):0
   const d=Math.hypot(u,v-Math.max(-reach,Math.min(0,v)))
   if(d<min){min=d;best=p}
  }
  return best
 }
 el.oncontextmenu=e=>e.preventDefault()
 el.onpointerdown=e=>{
  if(!layout||gesture||e.button!==0)return
  const p=target(e)
  if(!p)return
  el.setPointerCapture(e.pointerId)
  const g=gesture={id:e.pointerId,p,x:e.clientX,y:e.clientY}
  if(p.selected)g.hold=setTimeout(()=>{g.running=begin(g.id)},260)
 }
 el.onpointermove=e=>{
  const g=gesture
  if(!g||g.id!==e.pointerId||g.running||Math.hypot(e.clientX-g.x,e.clientY-g.y)<6)return
  clearTimeout(g.hold)
  g.p=target(e)
 }
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{
  if(gesture?.id!==e.pointerId)return
  const {p,running}=gesture
  cancel()
  if(!running&&p&&!p.selected&&e.type==='pointerup')choose(p.node)
 }
 function update(value){
  if(!layout||value===percent)return
  percent=value
  el.innerHTML=render(value/100)
 }
 return {
  cancel,update,
  show(nodes,current,lengths,history,available){
   cancel()
   layout=cutLayout(nodes,current,lengths,history,available)
   render=illustration(layout,++serial)
   percent=null
   update(Math.min(99,Math.floor(layout.selected.depth*100)))
  },
  finish(){
   cancel()
   update(100)
   const svg=el.firstElementChild
   svg.classList.add('cut-finished')
   layout=render=null
   return svg
  }
 }
}
