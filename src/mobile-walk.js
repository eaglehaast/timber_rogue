import {yardHeader} from './yard-panel.js';
import {woodAction} from './yard-targets.js';
import {bindStick} from './player.js';
export function walkingPanel(stand,game,$,interact,yard) {
 const dial=Array.from({length:48},(_,i)=>'<path transform="rotate('+i*7.5+' 60 60)" d="M60 4v'+(i%6?3:7)+'"/>').join('');
 const ring='<svg viewBox="0 0 120 120" aria-hidden="true"><g fill="none" stroke="currentColor"><circle cx="60" cy="60" r="58"/><circle cx="60" cy="60" r="49"/>'+dial+
 '<path stroke-width="2.7" d="M53 24l7-7 7 7M53 96l7 7 7-7M24 53l-7 7 7 7M96 53l7 7-7 7"/></g></svg>';
 stand.insertAdjacentHTML('beforeend',`
 <div class="walking"><div class="deck">
 <button class="act"></button>
 <div class="travel"><b>Ходьба</b></div>
 <div class="tools"><button aria-label="Пила"><img alt="" src="assets/hud/tool-long.webp">Пила</button><button aria-label="Свободные руки"><img alt="" src="assets/hud/tool-gloves.webp">Руки</button></div>
 <div class="camera"><b>Камера</b><div class="dial viewpad" aria-label="Камера"><span></span>${ring}</div>
 </div>
 <output></output></div></div>`);
 const find=c=>stand.querySelector('.'+c), deck=find('deck'), stick=document.getElementById('stick');
 deck.prepend(find('ms-wood').cloneNode(true));
 find('travel').append(stick);
 stick.classList.add('dial');stick.insertAdjacentHTML('beforeend',ring);
 const tilt=bindStick(find('viewpad'));
 const header=find('eng-head'),map=find('ms-map'),home=find('ms-top');
 const mass=document.createElement('strong');
 const count=yard && yardHeader(header,$('cleanup-all'));
 if(!yard)header.prepend(mass);
 stand.append($('cleanup-choice'));
 const [saw,hands]=find('tools').children, act=find('act'), msg=deck.querySelector('output');
 let timeout,inHeader=false,active=false,aim,tracking=false;
 function notify(text){
   clearTimeout(timeout);
   msg.textContent=text;
   timeout=setTimeout(()=>msg.textContent='',2100);
 }
 function refresh(){
   const {held,grasp,woodyard,trees}=game.probe(),free=held===2;
   if(saw.getAttribute('aria-pressed')!==String(!free)){
     saw.setAttribute('aria-pressed',!free);
     hands.setAttribute('aria-pressed',free);
   }
   const zone=grasp && woodyard.dropZoneAt(grasp.worldPos);
   const label=grasp ? zone==='paving' && (grasp.toPile ?? grasp.body.wood.fitsPile) ? 'В поленницу' : zone ? 'В костёр' : 'Отпустить'
     : !free ? 'Подойти →' : aim?.body ? woodAction(aim.body.wood) : 'Взять';
   if(act.textContent!==label)act.textContent=label;
   act.hidden=tracking && !grasp && (!aim || free!==(aim.type!=='saw'));
   act.dataset.tone=grasp?'hand':aim?.type??'';
   if(count)return count(trees);
   const kg=grasp?.mass ?? aim?.mass;
   const weight=!tracking ? $('value-a').textContent : kg==null ? free?'Руки':'Пила' : kg.toLocaleString('ru',{maximumFractionDigits:1})+' кг';
   if(mass.textContent!==weight)mass.textContent=weight;
 }
 saw.onclick=()=>{
   if(game.probe().grasp)return notify('Сначала отпусти древесину');
   game.selectEngineeringSaw();
   refresh();
 };
 hands.onclick=()=>$('hands').click();
 act.onclick=interact;
 // Малые отклонения нужны для точного наведения, полный ход — для разворота.
 const curve=v=>v*Math.abs(v);
 return {
   show(on,bucking=false){
     if(inHeader!==(on||bucking)){
       inHeader=on||bucking;
       (inHeader?header:home).append(map);
       map.setAttribute('aria-expanded','false');
     }
     if(active!==on){
       active=on;
       tilt.reset();
       game.engineeringStick.reset();
       msg.textContent='';
       document.body.classList.toggle('walking-mode',on);
     }
     if(on)refresh();
   },
   refresh,notify,
   target(next){
     const changed=!tracking || next?.body!==aim?.body || next?.tree!==aim?.tree || next?.type!==aim?.type;
     tracking=true;aim=next;
     if(changed) {msg.textContent='';refresh();}
   },
   tick(dt){
     if(tilt.side||tilt.ahead)game.look(curve(tilt.side)*2.1*dt,-curve(tilt.ahead)*1.45*dt);
   }
 };
}
