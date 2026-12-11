import * as THREE from 'three';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gunzipSync,gzipSync} from 'node:zlib';
import {crownFragments} from './crown-study.mjs';
globalThis.location = {search:''};
globalThis.document = {createElementNS:()=>({addEventListener(){},removeEventListener(){}})};
globalThis.fetch = async file=>({json:async()=>JSON.parse(await readFile(file))});
const {decodeMaple,mapleRadii,variantsPerRadius} = await import('../src/maple-library.js');
const vec = (x,y,z)=>new THREE.Vector3(x,y,z);
const rounded = value=>Number(value.toFixed(6));
const paintings = [[194,231,37,145,34],[412,139,520,20,37],[478,328,577,492,45],[161,410,35,592,46]];
function shoot(count, turn, light = false) {
  const positions=[],uv=[],paintUv=[],twigSide=[],index=[];
  function vertex(point,x,y,u=.5,v=.06,side=2) {
    positions.push(...point.toArray().map(rounded));
    uv.push(x/1254,1-y/1254);
    if (light) { paintUv.push(rounded(u),rounded(v)); twigSide.push(side); }
  }
  function rachis(t) {return vec(.029*Math.sin(t*2+turn)*t,.31*t,-.059*t*t);}
  for (let row=0;row<=8;row++) {
    const at=rachis(row/8),width=.0023*(1-row/10);
    for(const side of [-1,1]) vertex(at.clone().add(vec(side*width,0,0)),261,570,.5,.06,side);
    if(row) {const start=(row-1)*2;index.push(start,start+1,start+2,start+1,start+3,start+2);}
  }
  function blade(at,direction,widthAxis,length,paint) {
    const [bx,by,tx,ty,radius]=paint, distance=Math.hypot(tx-bx,ty-by);
    const across=widthAxis.clone().addScaledVector(direction,-widthAxis.dot(direction)).normalize();
    const normal=direction.clone().cross(across).normalize(), first=positions.length/3;
    const rows = light ? 3 : 6;
    for(let row=0;row<=rows;row++) {
      const t=row/rows, taper=Math.sin(t*Math.PI)**.84*(1-.16*t);
      const bend=Math.sin(Math.PI*t)*.10-t*t*.15;
      const sides = light && (row===0 || row===rows) ? [0] : [-1,0,1];
      for (const side of sides) {
        const width=side*taper*(row%2?.97:1);
        const point=at.clone().addScaledVector(direction,length*t)
          .addScaledVector(across,length*(width*.253+.036*Math.sin(2*Math.PI*t)))
          .addScaledVector(normal,length*(bend-Math.abs(width)*.075));
        vertex(point,bx+(tx-bx)*t-width*radius*(ty-by)/distance,by+(ty-by)*t+width*radius*(tx-bx)/distance,
          .5+width*.47,.04+t*.92);
      }
      if (light && row === 1) index.push(first,first+2,first+1,first,first+3,first+2);
      else if (light && row === rows) index.push(first+4,first+5,first+7,first+5,first+6,first+7);
      else if(row) for(const col of [0,1]) {const base=first+(row-1)*3+col-(light?2:0);index.push(base,base+1,base+3,base+1,base+4,base+3);}
    }
  }
  for(let pair=0;pair<count;pair++) {
    const t=count===1?.58:.36+.35*pair;
    for(const sign of [-1,1]) {
      const angle=turn+pair*.44+sign*.18;
      const direction=vec(sign*.84*Math.cos(angle),.50,sign*.84*Math.sin(angle)-.19).normalize();
      blade(rachis(t),direction,vec(-.35*sign,1,.25*sign),.17-pair*.025,paintings[(pair+(sign+1))%4]);
    }
  }
  blade(rachis(1),vec(.14,1,-.24).normalize(),vec(1,0,.28),.18,paintings[1]);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(index);geometry.computeVertexNormals();
  return {positions,uv,index,normal:Array.from(geometry.attributes.normal.array,rounded),...(light ? {paintUv,twigSide} : {})};
}
const shapes = [[1,-.28],[2,.34],[2,-.52],[1,.63]];
const models = shapes.map(([count,turn])=>shoot(count,turn));
const lightModels = shapes.map(([count,turn])=>shoot(count,turn,true));
await writeFile('assets/crown-study/painted-light.json',JSON.stringify(lightModels));
await writeFile('assets/crown-study/painted-models.json',JSON.stringify(models));
function placeShoots(tree) {
  const placements=[];
  for (const stem of tree.stems) for(const limb of [stem.crown,...stem.lows.map(low=>low.limb)]) {
    for(const [axis,cards] of Map.groupBy(limb.cards,card=>card.axis)) {
      let previous=-1, node=0;
      for(const card of cards) {
        if(card.s!==previous){node++;previous=card.s;}
        if(node%3!==1) continue;
        const right=card.up.clone().cross(card.face).normalize();
        const matrix=new THREE.Matrix4().makeBasis(right,card.up,card.face).scale(vec(1,1,1).multiplyScalar(.64+card.h*.85)).setPosition(card.at);
        placements.push({axis:axis.id,s:card.s,model:(axis.id+node)%4,matrix:matrix.elements.map(rounded)});
      }
    }
  }
  return placements;
}
const folder = 'assets/crown-study/samples';
await mkdir(folder,{recursive:true});
for (const cm of mapleRadii) for (let variant=0;variant<variantsPerRadius;variant++) {
  const key = cm+'-'+variant;
  const bytes = gunzipSync(await readFile('assets/maples/'+key+'.bin.gz'));
  const tree = decodeMaple(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const placements = placeShoots(tree);
  const front = placements.reduce((best,p) => p.matrix[14] > best.matrix[14] ? p : best);
  const focus = key === '12-0' ? [.36,4.86,4.96] : front.matrix.slice(12,15);
  const sample = { key, placements, focus, fragments:crownFragments(tree) };
  await writeFile(folder+'/'+key+'.json.gz',gzipSync(JSON.stringify(sample),{level:9}));
  console.log(key,placements.length);
}
