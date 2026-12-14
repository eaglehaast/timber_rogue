// Координаты жеста непрерывны, скорость и оба индикатора меняются одним шагом.
export function feedPercent(startY, y) {
  return Math.max(0, Math.min(10, 2 + Math.round((startY-y)/12))) * 10;
}

// За один проход ни один конец не отступает и не выходит из полосы выборки.
export function pressureTurn(current, side, step, length, voxel) {
  const max = Math.min(step, voxel) * 1.6 / length;
  return Math.max(-max, Math.min(max, side * Math.PI * 7 / 180 - current));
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
      <div class="ms-strength">Прочность <strong>—</strong><div><i></i></div></div>
      <div class="ms-lengths" hidden></div>
      <div class="ms-angle" aria-label="Наклон дерева">
        <svg viewBox="0 0 42 40" aria-hidden="true">
          <path d="M15 35V4" stroke="#718378" stroke-dasharray="2 2"/>
          <path d="M15 10Q20 9 25 12" stroke="#a04528" stroke-width="1.7" fill="none"/>
          <g transform="rotate(22 15 35)" stroke="#294340" stroke-linecap="round">
            <path fill="#d2dcc5" stroke-width="1.6" d="M8 22Q2 18 8 12Q8 5 15 5Q22 5 22 12Q28 19 21 22Q15 25 8 22Z"/>
            <path d="M15 35V13M15 20L11 16M15 18L19 14" stroke-width="2" fill="none"/>
          </g><path d="M4 36H36" stroke="#294340"/>
        </svg><strong></strong>
      </div>
      <button class="ms-map" aria-label="Увеличить или уменьшить карту" aria-expanded="false"><canvas width="480" height="360"></canvas></button>
    </div>
    <button class="ms-out"><svg width="24" height="24" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 4H28V28H17M21 16H3L10 9M3 16L10 23"/></svg>Отойти</button>
    <div class="ms-controls">
      <div class="ms-adjust">
        <svg class="ms-wood" aria-hidden="true" viewBox="0 0 390 202" preserveAspectRatio="none">
          <g transform="translate(181.5 -48.22) scale(1.21)" fill="none" stroke="#745634" opacity=".29">${endGrain()}</g>
        </svg>
        <div class="ms-pitch">
          <b>Наклон</b>
          <div class="ms-angles"><span>+45°</span><span>0°</span><span>−45°</span></div>
          <input aria-label="Наклон шины" type="range" min="-45" max="45" step="45" value="0">
        </div>
        <div class="ms-left"><output role="status"></output></div>
        <div class="ms-track" data-tilt="0">
          <div class="ms-bar" aria-hidden="true"><div class="ms-roll"><i></i><i></i><i></i></div></div>
          <label for="ms-bias">Нажим</label>
          <div class="ms-stops"><span>Левый</span><span>Вся шина</span><span>Правый</span></div>
          <input type="range" id="ms-bias" min="-1" max="1" step="1" value="0">
        </div>
      </div><div class="ms-right">
        <output hidden>Сильнее ↑<strong></strong>Слабее ↓</output>
        <button class="ms-trigger" aria-label="Пилить, вести вверх сильнее, вниз слабее">Пилить</button>
      </div>
    </div>`);
  const el = selector => stand.querySelector('.ms-'+selector);
  const map=el('map'), trigger=el('trigger'), gauge=el('right output'), slider=el('track input');
  const pitch=el('pitch input');
  pitch.oninput=()=>changeTilt(pitch.valueAsNumber);
  let startY, pointer=null;
  const control={feed:0, bias:0, pressureTurn};
  function showFeed(value) {
    control.feed=value/100;
    gauge.hidden=pointer===null;
    gauge.querySelector('strong').textContent=value+'%';
    trigger.textContent=gauge.hidden?'Пилить':'Пилим';
    el('right').style.setProperty('--feed',value+'%');
  }
  function bias() {
    control.bias=slider.valueAsNumber;
    el('track').style.setProperty('--side-input',control.bias);
    const labels=el('stops').children;
    for(let i=0;i<3;i++) labels[i].classList.toggle('selected',i===control.bias+1);
    slider.setAttribute('aria-valuetext',labels[control.bias+1].textContent);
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
    startY=e.clientY;
    pointer=e.pointerId;
    showFeed(20);
  };
  trigger.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    const value=feedPercent(startY,e.clientY);
    if(value!==Math.round(control.feed*100))showFeed(value);
  };
  for(const event of ['pointerup','pointercancel','lostpointercapture'])
    trigger.addEventListener(event,e=>{if(pointer===e.pointerId)release();});
  return {
    control, plan:map.querySelector('canvas'),
    stop(){pointer=null;showFeed(0);},
    show(open){
      stand.classList.toggle('ms-open',open);
      document.body.classList.toggle('mobile-cut',open);
      map.setAttribute('aria-expanded','false');
      if(!open){slider.value='0';bias();}
    },
    tilt(value,locked){
      pitch.value=String(value);
      pitch.disabled=locked;
      pitch.setAttribute('aria-valuetext',value===0?'Горизонтально':value>0?'Сверху вниз':'Снизу вверх');
      const angles=el('angles').children;
      for(let i=0;i<3;i++) angles[i].classList.toggle('selected',value===45-45*i);
      el('track').dataset.tilt=value;
    },
    read(strength,angle,warning,lengths,fallen){
      el('strength').hidden=fallen;
      el('map').hidden=fallen;
      el('angle').hidden=Boolean(lengths);
      el('lengths').hidden=!lengths;
      if(lengths) el('lengths').textContent=lengths.map((fragment,index)=>
        `${index ? 'К вершине' : 'К комлю'}: ${fragment.display} · ${fragment.fitsPile ? 'в поленницу' : fragment.needsCutting ? 'разделать' : 'не подходит'}`).join(' / ');
      el('strength strong').textContent=strength?Math.round(strength.percent)+'%':'—';
      el('strength i').style.width=(strength?.percent??0)+'%';
      el('angle strong').textContent=angle;
      el('left output').textContent=warning;
    }
  };
}
