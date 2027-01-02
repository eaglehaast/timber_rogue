import { yardInk } from './yard-ink.js';
import { mapleForm, terrain, rimPoint } from './maple-form.js';
import * as THREE from 'three';
import {generator} from './random.js';

// За один проход готовим бесшовное пятно и два независимых рисунка мелкой листвы.
function canopy(){
  const size=256, pixels=new Uint8Array(size*size*4), random=generator(85);
  const grid=n=>{
    const values=Float32Array.from({length:n*n},()=>random());
    return (x,y)=>{
      const u=x*n/size,v=y*n/size,i=Math.floor(u),j=Math.floor(v);
      const a=i+n*j,b=(i+1)%n+n*j,c=(j+1)%n*n;
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(values[a],values[b],u-i),
        THREE.MathUtils.lerp(values[i+c],values[(i+1)%n+c],u-i),v-j);
    };
  };
  const layers=[4,9,18,42,85,120].map(grid);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4;
    pixels[i]=255*(.41*layers[0](x,y)+.35*layers[1](x,y)+.24*layers[2](x,y));
    pixels[i+1]=255*layers[3](x,y);
    pixels[i+2]=255*(.6*layers[4](x,y)+.4*layers[5](x,y));
    pixels[i+3]=255;
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// По парам краёв каждого участка мощения восстанавливаем ось тропы один раз.
function tracks(geometry){
  const c=document.createElement('canvas');
  c.width=1024; c.height=640;
  const ctx=c.getContext('2d'), p=geometry.attributes.position;
  ctx.translate(512,320);
  ctx.scale(24,24);
  ctx.lineWidth=.85;
  ctx.lineCap=ctx.lineJoin='round';
  ctx.strokeStyle='white';
  ctx.filter='blur(4px)';
  for(let i=0;i<p.count;i+=6){
    for(const j of [i,i+4]){
      const x=(p.getX(j)+p.getX(j+1))*.5, z=(p.getZ(j)+p.getZ(j+1))*.5;
      if(j===i)ctx.moveTo(x,z);else ctx.lineTo(x,z);
    }
  }
  ctx.stroke();
  const map=new THREE.CanvasTexture(c);
  map.flipY=false;
  return map;
}

function turf(shader,atlas,route){
  Object.assign(shader.uniforms,{meadowMap:atlas,pathMask:route});
  shader.fragmentShader=`
      uniform sampler2D meadowMap,pathMask;

      vec3 sampleAt(vec2 tile,vec2 cell,vec2 dx,vec2 dy){
        vec2 st=(cell+.014+.972*tile)/vec2(3.,2.);
        return textureGrad(meadowMap,st,dx,dy).rgb;
      }
      // Перекрываем соседние полосы только на стыках. Направление штрихов сохраняется.
      vec3 patchColor(vec2 uv,vec2 cell){
        vec2 p=fract(uv)*.84, k=smoothstep(vec2(0.),vec2(.16),p);
        vec2 dx=dFdx(uv)*vec2(.28,.42), dy=dFdy(uv)*vec2(.28,.42);
        vec3 c=sampleAt(p,cell,dx,dy);
        if(p.x<.16)c=mix(sampleAt(p+vec2(.84,0.),cell,dx,dy),c,k.x);
        if(p.y<.16){
          vec3 b=sampleAt(p+vec2(0.,.84),cell,dx,dy);
          if(p.x<.16)b=mix(sampleAt(p+.84,cell,dx,dy),b,k.x);
          c=mix(b,c,k.y);
        }
        return c;
      }
    `+shader.fragmentShader
      .replace('vec2 road = yard',`
      vec2 uvField=mat2(.93,.37,-.37,.93)*yard;
      float stain=softNoise(yard*.72);
      vec2 patchUV=uvField*.47+vec2(stain,softNoise(uvField*1.1))*.12;
      vec3 dry=patchColor(patchUV,vec2(0.,0.));
      vec3 grass=patchColor(patchUV*.67+.38,vec2(0.,1.));
      vec3 field=mix(grass,dry,smoothstep(.22,.74,stain));
      diffuseColor.rgb=mix(vec3(.225,.265,.085),field,.84)*mix(.83,1.15,stain);
      vec3 pathSoil=patchColor(uvField*.57,vec2(2.,0.));
      float w=texture2D(pathMask,.5+yard*vec2(24./1024.,24./640.)).a;
      float wear=w+(stain-.5)*.37+(softNoise(yard*6.)-.5)*.26+(pathSoil.g-.4)*.68;
      float bare=smoothstep(.24,.89,wear)*smoothstep(.0,.24,w);
      diffuseColor.rgb=mix(diffuseColor.rgb,pathSoil*vec3(.92,.9,.8)*mix(.76,1.08,stain),bare);
      vec2 road = yard`);
}

function bark(shader,atlas){
  shader.uniforms.barkMap=atlas;
  shader.vertexShader='attribute vec3 parentBark; varying vec3 vParent;\n'+shader.vertexShader
    .replace('#include <uv_vertex>',`#include <uv_vertex>
      vParent=vec3((mapTransform*vec3(parentBark.xy,1.)).xy*parentBark.z,parentBark.z);`);
  shader.fragmentShader='varying vec3 vParent; uniform sampler2D barkMap;\n'+shader.fragmentShader
    .replace('#include <map_pars_fragment>',`#include <map_pars_fragment>
      vec3 julyBark(vec2 uv,vec3 source,float age){
        vec2 f=uv*vec2(.55,.53);
        f.x+=.035*softNoise(f*2.);
        vec3 pigment=textureGrad(barkMap,.015+.97*abs(mod(f,2.)-1.),dFdx(f),dFdy(f)).rgb*vec3(.82,.84,.9);
        pigment=mix(vec3(.29,.215,.14),pigment,.35+.65*smoothstep(0.,1.8,age));
        float grain=dot(source,vec3(.3,.6,.1));
        float shade=smoothstep(.24,.74,softNoise(f*vec2(4.,1.4)));
        return mix(pigment,source,.18)*mix(vec3(.48,.54,.58),vec3(1.37,1.12,.84),shade)
          *(.73+.42*smoothstep(.03,.24,grain));
      }`);
}
const woodWash=`
  vec3 toneB=julyBark(vMapUv,diffuseColor.rgb/diffuse,AGE);
  if(vParent.z>.001){
    vec2 puv=vParent.xy/vParent.z;
    vec3 src=softTile(map,puv,0.,20.,vec2(5.,4.)).rgb;
    toneB=mix(toneB,julyBark(puv,src,2.),smoothstep(.08,.94,vParent.z));
  }
  diffuseColor.rgb=toneB;`;

export async function yardNoon(scene, house, ground, yard) {
  const loader=new THREE.TextureLoader();
  const [field,wood]=await Promise.all(['turf','maple-july'].map(async name=>{
    const value=await loader.loadAsync('assets/'+name+'.jpg');
    value.colorSpace=THREE.SRGBColorSpace;
    return {value};
  }));
  const paths=scene.getObjectByName('yard-paths');
  const route={value:tracks(paths.children[0].geometry)};
  paths.visible=false;
  const ink=yardInk(yard,house);
  let planted=false;
  const [logs, seams] = house.children;
  const warm = new THREE.Color(1.92, 1.67, 1.41).multiplyScalar(1.22);
  for (const material of [...logs.material, seams.material]) material.color.multiply(warm);
  const canopyMap = {value: canopy()}, breeze = {value: new THREE.Vector4()};
  const coated = new WeakSet();


  function coat(material, kind = 'plain') {
    if (!material?.isMeshLambertMaterial || material.transparent || material.alphaTest || coated.has(material)) return;
    coated.add(material);
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '/noon/' + kind;
    material.onBeforeCompile = function(shader, renderer) {
      if(kind==='bark'||kind==='limb') shader.wash=woodWash.replace('AGE',kind==='limb'?'vBlend':'2.');
      if(kind==='grass') shader.turf=true;
      compile.call(this, shader, renderer);
      if(kind==='grass'){turf(shader,field,route);ink.compile(shader);}
      if(kind==='bark'||kind==='limb')bark(shader,wood);
      Object.assign(shader.uniforms, {canopyMap, breeze});
      shader.vertexShader = 'varying vec2 leafUV;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec3 yardPoint = (vec4(mvPosition.xyz, 0.) * viewMatrix).xyz + cameraPosition;
        leafUV = (yardPoint.xz + yardPoint.y * vec2(-.78,.44)) * .064;
      `);
      shader.fragmentShader = `
        uniform sampler2D canopyMap;
        uniform vec4 breeze;
        varying vec2 leafUV;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 leaves = texture2D(canopyMap,leafUV + breeze.xy).rgb;
        float sunPool = dot(leaves,vec3(.62,.23,.15)) + dot(leaves.gb-.5,breeze.zw);
        float beam = smoothstep(.37,.52,sunPool);
        vec3 sunTint = mix(vec3(.39,.52,.68),vec3(1.34,1.20,1.02),beam);
        outgoingLight *= mix(vec3(1.),sunTint,.99);
        #include <opaque_fragment>
      `);
    };
  }
  coat(ground.material, 'grass');
  scene.traverseVisible(o => {
    if (Array.isArray(o.material)) for (const m of o.material) coat(m);
    else coat(o.material);
  });

  return {
    ink,
    trees(trees) {
      if(!planted)terrain(ground.geometry,trees);
      planted=true;
      for (const tree of trees) {
        const dress=mapleForm(tree);
        tree.bark.rimPoint=rimPoint;
        tree.bark[0].defaultAttributeValues={parentBark:[0,0,0]};
        tree.skin.dressGeometry=dress;
        dress(tree.plain.group.geometry);
        for(const stem of tree.stems){
          for(const limb of [stem.crown,...stem.lows.map(low=>low.limb)])
            dress(limb.meshes[0].geometry,limb.parts);
        }
        coat(tree.bark[0], 'bark');
        coat(tree.skin[0], 'limb');
      }
    },
    move(t) {
      breeze.value.set(.004*Math.sin(.91*t)+.002*Math.sin(1.7*t),.003*Math.sin(1.13*t),
        .085*Math.sin(t*1.8),.065*Math.sin(t*1.27));
    }
  };
}
