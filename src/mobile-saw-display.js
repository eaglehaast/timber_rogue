const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
function gear(n,r,h){
 const pt=(i,d)=>[Math.cos(i*2*Math.PI/n)*d,Math.sin(i*2*Math.PI/n)*d].map(v=>v.toFixed(2)).join(',');
 return '<polygon points="'+repeat(n,i=>[pt(i,r),pt(i+.14,r+h),pt(i+.55,r+h),pt(i+.69,r)].join(' ')+' ')+'"/>';
}
const ink='#304942',paper='#fff5db',red='#a44528',gold='#e1b46c';

const box=(x,y,w,h,r,c,s=ink)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" stroke="${s}" stroke-width="1.6"/>`;
const dot=(x,y,r,c,s=ink)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${s}" stroke-width="1.5"/>`;
const txt=(x,y,t,size,c=ink,font='Georgia')=>`<text x="${x}" y="${y}" fill="${c}" font-family="${font}" font-size="${size}" font-weight="bold" text-anchor="middle">${t}</text>`;
const at=(x,y,a,body)=>`<g transform="translate(${x} ${y}) rotate(${a})">${body}</g>`;
const rotor=(x,y,r,n,c)=>at(x,y,0,`<g class="ms-wheel" stroke="${ink}" stroke-linejoin="round" stroke-width="1.5" fill="${c}">${gear(n,r-5,5)}${dot(0,0,r-7,ink)}${repeat(6,i=>at(0,0,i*60,dot(0,10-r,1.45,paper,'none')))}</g>`);
const arrow=(x,y,c)=>at(x,y,0,`<path d="M-9 0H9M-2 -7L-9 0L-2 7" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
function dial(level){
 const y=42,r=30;
 const angle=i=>(i-1.5)*46;
 return at(87,y,0,
  repeat(25,i=>at(0,0,angle(i/8),box(-.8,-r,1.6,i%8?i%4?3:6:9,.6,i>19?red:ink,'none')))+
  repeat(4,i=>{const a=angle(i)*Math.PI/180;return txt((r+9)*Math.sin(a),5-(r+9)*Math.cos(a),i,14,level===i?red:ink)})+
  at(0,0,angle(level),`<path d="M-2.4 1L0 -${r-1}L2.4 1Z" fill="${red}"/>`)+dot(0,0,4,ink)+dot(0,0,1.5,gold,'none'))
}
function instrument(level,active){
 const x=87,y=101,r=41;
 const label=active?(level?'Пилим':'Пауза'):'Пилить';
 const gauge=dial(level);
 const rim=rotor(x,y,50,20,'#d7bd85');
 const cap=dot(0,0,r,'url(#glaze)','#743519')+dot(0,0,r-3,'none','#df9363');
 return '<defs><linearGradient id="glaze" x2="0" y2="1"><stop stop-color="#ce6c43"/><stop offset="1" stop-color="#91391f"/></linearGradient></defs>'+gauge+rim+at(x,y+(active?2:0),0,cap+txt(0,6,label,17,paper))
}
export const brassExit = box(2,3,106,42,7,'#dbbd85')+box(5,6,100,36,5,'none','#fff1cf')+arrow(20,24,ink)+txt(68,30,'Отойти',16,ink,'Arial');

export function sawDisplay(stand){
 const machine=stand.querySelector('.ms-machine');
 const bar=stand.querySelector('.ms-bar');
 const chainCanvas=stand.querySelector('.ms-chain'),plateCanvas=stand.querySelector('.ms-plate');
 const ctx=chainCanvas.getContext('2d'),plate=plateCanvas.getContext('2d');
 const radius=12.4,turn=Math.PI*radius,baseRun=167,basePitch=2*(baseRun+turn)/84;
 let run=baseRun,loop=2*(run+turn),links=84,length=.7;
  let offset=0;
  function resize(){
   const width=Math.ceil((run+34)*4);
   for(const canvas of [chainCanvas,plateCanvas]){
    canvas.width=width;
    canvas.height=136;
   }
   ctx.setTransform(4,0,0,4,0,0);
   plate.setTransform(4,0,0,4,0,0);
  }
  function pose(d){
   if(d<run)return [15.5+run-d,4.6,Math.PI];
   d-=run;
   if(d<turn){const a=d/radius;return [15.5-radius*Math.sin(a),17-radius*Math.cos(a),Math.PI-a]}
   d-=turn;
   if(d<run)return [15.5+d,29.4,0];
   const a=(d-run)/radius;return [15.5+run+radius*Math.sin(a),17+radius*Math.cos(a),-a]
  }
  function chain(offset){
   ctx.clearRect(0,0,chainCanvas.width/4,34);
   ctx.save();ctx.translate(15.5+run,17);ctx.rotate(-offset*links*Math.PI/8/loop);
    ctx.strokeStyle='#49392d';ctx.lineWidth=1.3;ctx.fillStyle='#b89a65';
    ctx.beginPath();
    for(let k=0;k<64;k++){
     const a=k*Math.PI/32,r=k%4<2?12:9.6;
     ctx.lineTo(r*Math.cos(a),r*Math.sin(a))
    }
    ctx.closePath();ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);ctx.fillStyle='#504c3f';ctx.fill();
    ctx.beginPath();ctx.arc(0,0,3.8,0,Math.PI*2);ctx.fillStyle='#f0d7a3';ctx.fill();
    ctx.fillStyle='#49392d';ctx.fillRect(-3,-.8,6,1.6);ctx.restore()
   for(let i=0;i<links;i++){
    const [x,y,a]=pose((offset+i*loop/links)%loop);
    ctx.save();ctx.translate(x,y);ctx.rotate(a);
    ctx.lineWidth=.57;ctx.strokeStyle='#30271f';
    if(i%4===0){
     ctx.beginPath();ctx.moveTo(-2,1);ctx.lineTo(-.7,3.55);ctx.lineTo(3.45,3.55);ctx.lineTo(1.7,1);ctx.closePath();
     ctx.fillStyle='#b9ac96';ctx.fill();ctx.stroke();
     ctx.beginPath();ctx.moveTo(-.4,3);ctx.lineTo(2.4,3);ctx.strokeStyle='#fff7d9';ctx.stroke()
    }
    ctx.beginPath();ctx.arc(0,0,1.34,0,Math.PI*2);ctx.fillStyle=i%2?'#a79378':'#736451';ctx.fill();ctx.strokeStyle='#322922';ctx.stroke();
    ctx.fillStyle='#fff0cd';ctx.fillRect(-.65,-.65,1.05,1.05);ctx.restore()
   }
  }
  function drawPlate(){
   const body=15.5+run;
   plate.clearRect(0,0,plateCanvas.width/4,34);
   plate.beginPath();plate.roundRect(3.1,4.6,run+2*radius,24.8,radius);
   plate.fillStyle='#b9c0bd';plate.fill();
   plate.strokeStyle='#352e26';plate.lineWidth=3.3;plate.stroke();
   plate.strokeStyle='#e6e1d1';plate.lineWidth=1.2;plate.stroke();
   plate.save();plate.clip();
   plate.strokeStyle='#71808055';plate.lineWidth=.55;
   for(let x=25;x<body-30;x+=5){
    plate.beginPath();plate.moveTo(x,7);plate.lineTo(x+11,27);plate.stroke();
   }
   plate.beginPath();plate.moveTo(body-43,3);plate.lineTo(body-27,3);
   plate.lineTo(body-45,31);plate.lineTo(body-61,31);plate.closePath();
   plate.fillStyle='#d9a632';plate.fill();
   plate.restore();
   plate.beginPath();plate.arc(15.5,17,7,0,Math.PI*2);
   plate.fillStyle='#504c3f';plate.fill();
   plate.beginPath();plate.arc(15.5,17,3.8,0,Math.PI*2);
   plate.fillStyle='#f0d7a3';plate.fill();
   plate.beginPath();plate.roundRect(body-28,15.4,17,3.2,1.6);
   plate.fillStyle='#34302b';plate.fill();
   plate.strokeStyle='#eee5d1';plate.lineWidth=.8;plate.stroke();
   for(const y of [10,24]){
    plate.beginPath();plate.arc(body-7,y,1.7,0,Math.PI*2);
    plate.fillStyle='#d9d6c8';plate.fill();
    plate.strokeStyle='#403a31';plate.lineWidth=.8;plate.stroke();
   }
   plate.beginPath();plate.moveTo(body-8,10);plate.lineTo(body-6,10);
   plate.moveTo(body-8,24);plate.lineTo(body-6,24);plate.stroke();
   plate.beginPath();plate.roundRect(3.1,4.6,run+2*radius,24.8,radius);
   plate.strokeStyle='#ad9d82';plate.lineWidth=1.1;plate.stroke();
  }
  resize();drawPlate();chain(0);
 let depth=0,rotation=0,wheel;
 function spin(){
   wheel.setAttribute('transform','rotate('+rotation+')');
 }
 return {
   setLength(value){
    if(!Number.isFinite(value)||value<=0)throw new Error(`sawDisplay.setLength: неверная длина шины ${value}`);
    if(length===value)return;
    length=value;
    run=baseRun*length/.7;
    loop=2*(run+turn);
    links=Math.max(1,Math.round(loop/basePitch));
    bar.style.setProperty('--bar-width',(47.44*length/.7)+'%');
    bar.style.left=`calc(70.26% - var(--bar-width))`;
    resize();drawPlate();chain(offset%loop);
   },
   draw(level,active){
     machine.innerHTML=instrument(level,active);
     wheel=machine.querySelector('.ms-wheel');
     spin();
     if(!active){
       depth=0;
       bar.style.translate='';
       bar.style.setProperty('--side-input','');
     }
   },
   move(dt,speed,angle,step){
     if(!speed)return;
     const delta=65*dt*speed;
     offset=(offset+delta)%loop;
     rotation=(rotation-delta*1.6)%360;
     chain(offset);
     spin();
     const side=angle*180/(7*Math.PI);
     bar.style.setProperty('--side-input',side);
     if(!step)return;
     const target=14-2.42*Math.abs(side);
     depth+=Math.sign(target-depth)*Math.min(Math.abs(target-depth),dt*target/.3);
     bar.style.translate='0 '+(-depth*100/34)+'%';
   }
 };
}
