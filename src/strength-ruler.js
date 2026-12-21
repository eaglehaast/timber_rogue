const step=10;
const tones={green:'#2e6943',ochre:'#805c0a',red:'#a52e25'};
function texture(){
  const wood=document.createElement('canvas');wood.width=600;wood.height=48;
  const w=wood.getContext('2d');w.scale(3,3);
  const stain=w.createLinearGradient(0,0,0,16);
  ['#fff0b6','#e6b670','#f3ce8c','#d69a53','#a76b34'].forEach((c,i)=>stain.addColorStop(i/4,c));
  w.fillStyle=stain;w.fillRect(0,0,200,16);
  for(let i=0;i<34;i++){
   let x=i*37%200,y=i*11%16;
   w.strokeStyle=i%3?'#79431242':'#fff1bd99';w.lineWidth=.23;
   w.beginPath();w.moveTo(x-32,y);w.bezierCurveTo(x,y-2,x+6,y+2,x+54,y-.4);w.stroke()
  }
  w.strokeStyle='#644629';w.lineWidth=1;w.strokeRect(.5,.5,199,15);
  for(let x=5;x<200;x+=5)w.fillStyle='#483922',w.fillRect(x-.45,0,.9,x%25?x%10?3:5:8);
  return wood;
}
// Один контур для торца линейки и ответной стороны щепки.
function edge(p){
 const x=2*p;
 if(p<=0||p>=100)return [[x,0],[x,16]];
 const d=(p/step)%2?1:-1;
 return [[x,0],[x-1*d,4],[x+4*d,6],[x-3*d,7],[x+2*d,10],[x-4*d,12],[x+d,13],[x,16]]
}

function paint(c,wood,p,tone,fall){
 const x=2*p;
 c.setTransform(3,0,0,3,0,96);
 c.clearRect(0,-32,200,68);
 c.strokeStyle=tone;c.lineWidth=1;
  c.beginPath();for(const u of [.6,Math.min(199.4,x)]){c.moveTo(u,-19);c.lineTo(u,-2);c.moveTo(u-3,-9);c.lineTo(u+3,-15)}
  c.moveTo(0,-12);c.lineTo(x,-12);c.stroke();


 c.fillStyle='#826a4625';c.fillRect(0,0,200,16);
 c.fillStyle='#77644b55';for(let i=0;i<200;i+=10)c.fillRect(i,0,.75,i%50?4:7);
 function piece(a,b){
  c.beginPath();for(const [x,y] of [...edge(a),...edge(b).reverse()])c.lineTo(x,y);
  c.closePath();c.save();c.clip();c.drawImage(wood,0,0,200,16);
  c.strokeStyle='#684023';c.lineWidth=1.2;c.stroke();c.restore()
 }
 const end=Math.ceil(p/step)*step;
 if(end){
  piece(0,end);
  const depth=(end-p)/step, crack=end===step?edge(step).map(([x,y])=>[x-step,y]):edge(end-step);
  if(depth>0){
   c.save();c.beginPath();c.rect(0,0,200,16*depth);c.clip();
   c.beginPath();for(const [x,y] of crack)c.lineTo(x,y);
   c.moveTo(crack[3][0],7);c.lineTo(crack[3][0]-5,8);c.lineTo(crack[3][0]-8,7.5);
   c.strokeStyle='#512d1c';c.lineWidth=.6+depth;c.stroke();c.restore()
  }
 }
 if(fall){
  const {a,t}=fall;c.save();c.globalAlpha=1-t*t;
  c.translate(2*a+step+4*t,8+20*t*t);c.rotate(.42*t);c.translate(-2*a-step,-8);
  piece(a,a+step);c.restore()
 }
}

export function strengthRuler(root,format){
  const canvas=root.querySelector('canvas'), label=root.querySelector('strong');
  const c=canvas.getContext('2d'), wood=texture();
  let target, percent, frame, chip, tone;
  function reset(){
    cancelAnimationFrame(frame);
    chip=target=percent=undefined;
  }
  function render(now){
    if(chip){
      chip.t=(now-chip.start)/320;
      if(chip.t>=1) chip=undefined;
      else frame=requestAnimationFrame(render);
    }
    paint(c,wood,percent,tone,chip);
  }
  function update(tree,strength){
    const next=strength?.percent ?? null;
    if(target===tree && percent===next) return;
    if(target!==tree || next===null || percent===null || next>percent) reset();
    const readout=format(strength);
    label.textContent=readout.label;
    root.setAttribute('aria-label','Прочность '+readout.label);
    root.style.setProperty('--remaining',readout.width);
    canvas.hidden=next===null;
    tone=label.style.color=strength ? tones[strength.color] : '#294340';
    const now=performance.now(), end=Math.ceil(next/step)*step;
    if(percent!==undefined && percent>end && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      chip={a:end,start:now};
    target=tree;
    percent=next;
    cancelAnimationFrame(frame);
    if(next!==null) render(now);
  }
  return {reset,update};
}
