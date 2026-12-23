import {inclinometer} from './yard-panel.js';
import { strengthRuler } from './strength-ruler.js';
import { recall, keep } from './preferences.js';
import { brassExit, sawDisplay } from './mobile-saw-display.js';

// Доля предельной скорости. Ноль всегда останавливает подачу сразу.
const speeds = [0, .15, .3, .8];
const positions = [-72, -36, 0, 36];
export function effort(dy,current){
 if(dy>=28)return 3;
 if(dy<=-65)return 0;
 if(dy<=-28&&dy>=-55)return 1;
 if(Math.abs(dy)<=18)return 2;
 return current;
}

// Средняя скорость за кадр по интегралу разгона, одинаковая дистанция при разных FPS.
export function advanceFeed(control, dt){
  if(!control.feed || !dt)return 0;
  const tau=.085;
  const change=(control.feed-control.speed)*-Math.expm1(-dt/tau);
  control.speed+=change;
  return control.feed-change*tau/dt;
}

// За один проход ни один конец не отступает и не выходит из полосы выборки.
export function pressureTurn(current, side, step, length, voxel) {
  const max = Math.min(step, voxel) * 1.6 / length;
  return Math.max(-max, Math.min(max, side * Math.PI * 7 / 180 - current));
}

export function strengthDisplay(strength) {
  return strength === null
    ? { label: '—', width: '0%' }
    : { label: Math.round(strength.percent) + '%', width: strength.percent + '%' };
}

// Видимая часть офорта из этюда 05. Контуры строятся один раз при создании панели.
function endGrain() {
  const paths=[];
  function ring(r,width) {
    let d='';
    for(let i=0;i<=72;i++){
      const t=i*Math.PI/72;
      const u=r*(1+.032*Math.sin(3*t+r/87)+.015*Math.cos(8*t)+.009*Math.sin(17*t+r/19)+.004*Math.sin(49*t));
      const x=-8+8*r/94+u*Math.cos(t), y=12-12*r/94+u*.88*Math.sin(t);
      d+=(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);
    }
    paths.push(`<path d="${d}" stroke-width="${width}"/>`);
  }
  for(let i=9;i<=26;i++){
    const r=i*3.5+1.1*Math.sin(i*1.38);
    ring(r,i%4?.65:1.15);
    if(i%3===0)ring(r+.95,.38);
  }
  ring(92,1.4);
  return paths.join('');
}

export function mobileSaw(stand, {begin, release, withdraw, changeTilt}) {
  stand.insertAdjacentHTML('beforeend', `
    <div class="ms-top">
      <div class="ms-strength" role="img"><span>Прочность</span><strong>—</strong><canvas width="600" height="204" aria-hidden="true"></canvas></div>
      <div class="ms-lengths" hidden></div>
      <div class="ms-angle" aria-label="Наклон дерева">
        <span>Наклон дерева</span>${inclinometer}<strong></strong>
      </div>
      <button class="ms-map" aria-label="Увеличить или уменьшить карту" aria-expanded="false"><canvas width="624" height="380"></canvas>
        <span class="ms-map-key"><b></b><i></i>У пилы<i></i>Второй ствол</span>
      </button>
    </div>
    <div class="ms-controls">
      <div class="ms-adjust">
        <button class="ms-out" aria-label="Отойти"><svg viewBox="0 0 110 48">${brassExit}</svg></button>
        <svg class="ms-wood" aria-hidden="true" viewBox="0 0 390 202" preserveAspectRatio="none">
          <g transform="translate(181.5 -32.46) scale(1.03)" fill="none" stroke="#745634" opacity=".29">${endGrain()}</g>
        </svg>
        <div class="ms-pitch">
          <b>Наклон шины</b>
          <div class="ms-angles"><span>+45°</span><span>0°</span><span>−45°</span></div>
          <input aria-label="Наклон шины" type="range" min="-45" max="45" step="45" value="0">
        </div>
        <div class="ms-left"><output role="status"></output>
          <div class="ms-mouse"><i></i>Зажми у реза<i></i>Отойти</div>
        </div>
        <div class="ms-track" data-tilt="0">
          <div class="ms-bar" aria-hidden="true"><div class="ms-roll">
            <div class="ms-art ms-nose"><div class="ms-original"><i></i><i></i><i></i></div></div>
            <div class="ms-art ms-middle"><div class="ms-original"><i></i><i></i><i></i></div></div>
            <div class="ms-art ms-heel"><div class="ms-original"><i></i><i></i><i></i></div></div>
            <canvas class="ms-chain" width="804" height="136"></canvas>
          </div></div>
          <label for="ms-bias">Нажим</label>
          <div class="ms-stops"><span>Левый</span><span>Вся шина</span><span>Правый</span></div>
          <input type="range" id="ms-bias" min="-1" max="1" step="1" value="0">
        </div>
      </div><div class="ms-right">
        <svg class="ms-machine" aria-hidden="true" viewBox="0 0 140 152"></svg>
        <input class="ms-speed" type="range" min="0" max="3" step="1" value="2" aria-label="Скорость пиления">
        <button class="ms-trigger" aria-label="Пилить, вести вверх сильнее, вниз слабее"></button>
      </div>
    </div>`);
  const el = selector => stand.querySelector('.ms-'+selector);
  const ruler = strengthRuler(el('strength'),strengthDisplay);
  const map=el('map'), legend=el('map-key b'), trigger=el('trigger'), gauge=el('speed'), slider=el('track input');
  const pitch=el('pitch input');
  const display=sawDisplay(stand);
  let pointer=null, startY, startX, lastY, lateral=false, level, active=false;
  let preferred=recall('saw-speed',[2,1,3]);
  let preferredBias=0, restrictedCut=false, tiltLocked=false;
  const control={feed:0,speed:0,bias:0,pressureTurn,advance:dt=>advanceFeed(control,dt),move:display.move};
  pitch.oninput=()=>{if(!restrictedCut)changeTilt(pitch.valueAsNumber);};
  function select(value){
    // Ноль приостанавливает текущий рез, сохраняя рабочую ступень.
    if(value && value!==preferred){
      preferred=value;
      keep('saw-speed',value);
    }
    level=value;
    gauge.value=String(level);
    gauge.setAttribute('aria-valuetext',['Пауза','Осторожный','Базовый','Сильный'][level]);
    control.feed=active?speeds[level]:0;
    if(!control.feed)control.speed=0;
    display.draw(level,active);
  }
  function start(){
    active=true;
    select(level);
  }
  gauge.oninput=()=>{
    select(gauge.valueAsNumber);
    if(pointer!==null)startY=lastY+positions[level];
  };
  select(preferred);
  function drawBias() {
    el('track').style.setProperty('--side-input',control.bias);
    const labels=el('stops').children;
    for(let i=0;i<3;i++) labels[i].classList.toggle('selected',i===control.bias+1);
    slider.setAttribute('aria-valuetext',labels[control.bias+1].textContent);
  }
  function bias() {
    if(restrictedCut)return;
    control.bias=slider.valueAsNumber;
    preferredBias=control.bias;
    drawBias();
  }
  function fallenWoodCut(active) {
    restrictedCut=active;
    slider.disabled=active;
    pitch.disabled=active || tiltLocked;
    el('track').setAttribute('aria-disabled',String(active));
    el('pitch').setAttribute('aria-disabled',String(active));
    control.bias=active ? 0 : preferredBias;
    slider.valueAsNumber=control.bias;
    drawBias();
  }
  slider.oninput=bias;
  bias();
  map.onclick=()=>map.setAttribute('aria-expanded',String(map.getAttribute('aria-expanded')!=='true'));
  el('out').onclick=withdraw;
  trigger.oncontextmenu=e=>e.preventDefault();
  trigger.onpointerdown=e=>{
    if(e.button!==0 || pointer!==null)return;
    e.preventDefault();
    if(!begin(e.pointerId))return;
    trigger.setPointerCapture(e.pointerId);
    pointer=e.pointerId;
    lastY=e.clientY;
    startY=lastY+positions[level];
    startX=e.clientX;
    lateral=false;
  };
  trigger.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    lastY=e.clientY;
    const dx=e.clientX-startX,dy=startY-lastY;
    if(Math.abs(dx)>=20)lateral=true;
    if(lateral && !restrictedCut){
      const side=Math.abs(dx)<10?0:Math.abs(dx)>=20?Math.sign(dx):control.bias;
      if(side!==control.bias){slider.valueAsNumber=side;bias()}
      if(!side)lateral=false;
    }
    const value=effort(dy,level);
    if(value!==level)select(value);
  };
  for(const event of ['pointerup','pointercancel','lostpointercapture'])
    trigger.addEventListener(event,e=>{if(pointer===e.pointerId)release();});
  return {
    control, plan:map.querySelector('canvas'), setLength:display.setLength,
    forkLegend(forecast){
      const label=forecast.tips?'Общее основание':forecast.other?'Раздельные стволы':'';
      if(legend.textContent!==label)legend.textContent=label;
    },
    start,
    stop(){pointer=null;active=false;select(preferred);},
    show(open){
      stand.classList.toggle('ms-open',open);
      document.body.classList.toggle('mobile-cut',open);
      map.setAttribute('aria-expanded','false');
      if(!open){ruler.reset();fallenWoodCut(false);select(preferred);}
    },
    tilt(value,locked){
      tiltLocked=locked;
      pitch.value=String(value);
      pitch.disabled=locked || restrictedCut;
      pitch.setAttribute('aria-valuetext',value===0?'Горизонтально':value>0?'Сверху вниз':'Снизу вверх');
      const angles=el('angles').children;
      for(let i=0;i<3;i++) angles[i].classList.toggle('selected',value===45-45*i);
      el('track').dataset.tilt=value;
    },
    fallenWoodCut,
    read(strength,angle,warning,lengths,fallen,tree){
      el('strength').hidden=fallen;
      el('map').hidden=fallen;
      el('angle').hidden=fallen;
      el('lengths').hidden=!lengths;
      if(lengths) el('lengths').textContent=lengths.map((fragment,index)=>
        `${index ? 'К вершине' : 'К комлю'}: ${fragment.display} · ${fragment.fitsPile ? 'в поленницу' : fragment.needsCutting ? 'разделать' : 'не подходит'}`).join(' / ');
      if(fallen) ruler.reset();
      else ruler.update(tree,strength);
      const degrees=parseFloat(angle), magnitude=Math.abs(degrees);
      el('angle strong').textContent=angle;
      el('angle').style.color=magnitude<=6?'#316448':magnitude<=11?'#996308':'#af3824';
      el('needle').setAttribute('transform','rotate('+Math.sign(degrees)*Math.min(33,magnitude*1.8+4)+')');
      el('left output').textContent=warning;
    }
  };
}
