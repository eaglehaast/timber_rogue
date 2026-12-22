import * as T from 'three';
import assert from 'node:assert/strict';
// Настоящие обработчики стенда и камера. Только окружение страницы и движок заменены для запуска без браузера.
globalThis.location={search:'?stand=engineering&ui=mobile'};
T.TextureLoader.prototype.load=()=>new T.Texture();
globalThis.cancelAnimationFrame=()=>{};
globalThis.matchMedia=()=>({matches:true});
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]??(()=>{})});
const elements=new Map(), listeners={};
const savedValues=new Map();
globalThis.localStorage={getItem:k=>savedValues.get(k),setItem:(k,v)=>savedValues.set(k,String(v))};
function el(key){
 if(elements.has(key))return elements.get(key);
 const e={clientWidth:400,clientHeight:540,
   prepend(){},append(){},cloneNode(){return el(key+"-copy")},firstElementChild:{style:{}},getBoundingClientRect:()=>({left:0,top:0,width:400,height:540}),
   style:{setProperty(){}},dataset:{},
   children:[0,1,2].map(()=>({getAttribute(){},setAttribute(){},classList:{toggle(){}}})),
   classList:{toggle(k,v){this[k]=v},add(){},remove(){},contains(){return false}},
   addEventListener(k,f){const old=this[k];this[k]=e=>{old?.(e);f(e)}},
   getContext:()=>ctx,querySelector:el,
   querySelectorAll:s=>s.startsWith('.eng-gap')?[el(s+1),el(s+2)]:[],
   insertAdjacentHTML(){},setPointerCapture(){},setAttribute(){},valueAsNumber:0};
 elements.set(key,e);return e;
}
globalThis.window={devicePixelRatio:2};globalThis.document={body:el('body'),getElementById:el,createElement:el,addEventListener(){}};
globalThis.addEventListener=(k,f)=>listeners[k]=f;
const {engineeringBench}=await import('./src/engineering-bench.js');
const tree={body:1,stumps:[],standing:1,world:{bodies:[]},
   stems:[{crown:{parts:[],group:new T.Group()},lows:[]}],
   base:new T.Vector3(),upper:new T.Group(),root:new T.Group(),com:new T.Vector3(.2,4,0),sway:new T.Vector3(),
   shape:{radius:.2,stems:[{center:()=>new T.Vector3(),outline:()=>.2,radius:.2,contains:()=>true}]},
   voxels:{solid:()=>true,cutHigh:-1,version:0},mass:200};
const state={round:tree,trees:[tree],player:{pos:new T.Vector3(0,0,4),yaw:0},held:0},camera=new T.PerspectiveCamera(),scene=new T.Scene();
let control=null,pressed=false;
const game={probe:()=>state,enter(){},clearEngineeringCut(){state.saw=null},
   engineeringBarEnd(){return new T.Vector3()},
   setEngineeringPose(pos,yaw,pitch,eye=1.6){state.player.pos.copy(pos);camera.position.copy(pos).setY(eye);camera.rotation.set(pitch,yaw,0,'YXZ')},
   engineeringAccessRange:()=>({min:0,max:2,reach:3}),hasFallenWood:()=>false,
   setEngineeringCut(point){state.saw=point.resume??{target:point,depth:0,q:new T.Quaternion(),edge:point.world,origin:point.world}},
   engineeringStick:{side:0,ahead:0,reset(){}},engineeringCameraHeight:()=>1.6,engineeringBar:()=>({length:.46,width:.05}),
   setEngineeringControl(c){control=c},press(){pressed=true},release(){pressed=false}};
const bench=engineeringBench({game,camera,canvas:el('canvas'),scene,obstacles:[]});
bench.start();el('eng-approach').onclick();
assert.ok(control);
const btn=el('.ms-trigger');
btn.onpointerdown({button:0,preventDefault(){},pointerId:8,clientX:200,clientY:130});
bench.tick(1);
assert.ok(pressed);assert.equal(control.feed,.3);
btn.onpointermove({pointerId:8,clientX:200,clientY:34});assert.equal(control.feed,.8);
const speed=el('.ms-speed');
assert.equal(savedValues.get('saw-speed'),'3');
const tap=value=>{speed.valueAsNumber=value;speed.oninput()};
tap(0);assert.equal(savedValues.get('saw-speed'),'3');
assert.equal(control.feed,0);
assert.ok(pressed);
tap(1);
assert.equal(control.feed,.15);
btn.onpointermove({pointerId:8,clientX:225,clientY:34});
assert.equal(control.bias,1);
assert.equal(control.feed,.15);
btn.onpointermove({pointerId:8,clientX:200,clientY:34});
assert.equal(control.bias,0);
btn.onpointermove({pointerId:8,clientX:175,clientY:34});
assert.equal(control.bias,-1);
el('.ms-track input').valueAsNumber=-1;el('.ms-track input').oninput();assert.equal(control.bias,-1);
btn.pointercancel({pointerId:8});assert.ok(!pressed);assert.equal(control.feed,0);

assert.equal(speed.value,'1');
tap(3);
assert.equal(control.feed,0);
assert.ok(!pressed);
btn.onpointerdown({button:0,preventDefault(){},pointerId:9,clientX:200,clientY:130});
assert.equal(control.feed,.8);
btn.pointerup({pointerId:9});
assert.equal(control.feed,0);
assert.equal(control.speed,0);
assert.equal(speed.value,'3');
btn.onpointerdown({button:0,preventDefault(){},pointerId:10,clientX:200,clientY:130});
assert.equal(control.feed,.8);
btn.onpointermove({pointerId:10,clientX:200,clientY:202});
assert.equal(control.feed,.15);
btn.pointerup({pointerId:10});
assert.equal(speed.value,'1');
assert.equal(savedValues.get('saw-speed'),'1');

// Одна и та же выбранная скорость для кнопки, клавиатуры и работы у метки.
const view=el('canvas'), mouse={button:0,pointerType:'mouse',pointerId:13,preventDefault(){},clientX:200,clientY:270};
const key=code=>({code,target:{matches:()=>false},preventDefault(){}});
bench.tick(.3);
view.pointerdown(mouse);bench.tick(.08);view.pointerup({...mouse,type:'pointerup'});
assert.ok(!pressed);
view.pointerdown(mouse);bench.tick(.2);
assert.ok(pressed);assert.equal(control.feed,.15);
view.pointerup({...mouse,type:'pointerup'});assert.ok(!pressed);assert.equal(control.feed,0);
view.pointerdown({...mouse,pointerType:'touch'});bench.tick(.3);
assert.ok(!pressed);view.pointercancel(mouse);
view.pointerdown(mouse);bench.tick(.2);assert.ok(pressed);
view.lostpointercapture(mouse);assert.ok(!pressed);
listeners.keydown(key('Space'));assert.ok(pressed);assert.equal(control.feed,.15);
listeners.keyup(key('Space'));assert.ok(!pressed);
view.contextmenu(mouse);assert.equal(control,null);
el('eng-approach').onclick();bench.tick(1);
// Выбранный угол не меняется при проходе через запил с другим наклоном.
const pitch=el('.ms-pitch input');
const angle=n=>{pitch.valueAsNumber=n;pitch.oninput()};
const swipe=(dx,dy,event='pointerup')=>{
 const view=el('canvas'), e={button:0,pointerType:'mouse',pointerId:22,preventDefault(){},clientX:200,clientY:270};
 view.pointerdown(e); e.clientX+=dx;e.clientY+=dy;view.pointermove(e);
 assert.ok(control.preview);bench.tick(.24);assert.ok(!pressed);view[event]({...e,type:event});bench.tick(.5);
 assert.equal(control.preview,null);
};
angle(45);
const first=state.saw;
swipe(74,0);
assert.notEqual(first.target.azimuth,state.saw.target.azimuth);
assert.equal(state.saw.target.tilt,45);
const second=state.saw;
second.depth=.02;
swipe(0,-60);assert.equal(state.saw.target.tilt,45);
angle(-45);swipe(0,60);
assert.equal(state.saw,second);
assert.equal(pitch.disabled,true);
angle(0);assert.equal(state.saw,second);
swipe(-74,0);
assert.equal(state.saw.target.tilt,-45);
assert.equal(pitch.disabled,false);
const saved=state.saw;
swipe(74,0,'pointercancel');assert.equal(state.saw,saved);
swipe(8*74,0);assert.equal(state.saw,saved);
el('.ms-out').onclick();assert.equal(control,null);
el('eng-approach').onclick();assert.equal(speed.value,'1');bench.finish('Падение');assert.equal(control,null);
console.log('Проверены обход, высота, восстановление запила, отмена жеста и подача.');
