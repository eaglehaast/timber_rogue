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

// «Перо и кисть». Цвет берём до приглушения материала, сохраняя рисунок коры и травы.
function watercolor(grass) {
  return `
    vec3 pigment = diffuseColor.rgb / diffuse;
    vec2 p = vMapUv * ${grass ? 'vec2(.54, .85)' : 'vec2(1.3, .67)'};
    float broad = softNoise(p + .26*softNoise(p*3.3));
    float stain = .62*broad + .26*softNoise(p*3.8) + .12*softNoise(p*12.0);
    float value = dot(pigment, vec3(.28,.61,.11));
    float lightWash = smoothstep(.26,.73,stain);
    ${grass ? `
      vec3 wash = mix(vec3(.056,.119,.059),vec3(.56,.51,.124),lightWash);
      float grassInk = smoothstep(.13,.58,value);
      vec3 dry = mix(vec3(.57,.61,.51),vec3(1.52,1.42,1.38),grassInk);
      vec3 field = mix(wash,pigment*.87,.29)*dry;
      float pool = smoothstep(.47,.69,.52*stain+.32*softNoise(p*7.+stain)+.16*grassInk);
      field *= mix(vec3(.52,.66,.69),vec3(1.42,1.24,1.1),pool);
      diffuseColor.rgb = field + vec3(.39,.29,.12)*smoothstep(.52,.78,value)*lightWash;
    ` : `
      vec3 wash = mix(vec3(.088,.092,.106),vec3(.42,.258,.115),lightWash);
      float ink = smoothstep(.032,.18,value);
      vec3 wood = mix(wash,pigment,.43)*mix(.16,1.17,ink);
      wood += vec3(.31,.23,.13)*smoothstep(.21,.44,value)*(.33+.67*lightWash);
      float spot = softNoise(p*vec2(2.7,4.4) + .27*softNoise(p*15.));
      float sun = smoothstep(.48,.65,.46*stain+.36*spot+.18*ink);
      wood *= mix(vec3(.66,.77,.89),vec3(2.65,2.12,1.36),sun);
      diffuseColor.rgb = wood + vec3(.22,.14,.055)*sun*smoothstep(.16,.29,value);
    `}`;
}

export function yardNoon(scene, house, lawn) {
  const [logs, seams] = house.children;
  const warm = new THREE.Color(1.92, 1.67, 1.41);
  for (const material of [...logs.material, seams.material]) material.color.multiply(warm);
  const canopyMap = {value: canopy()}, breeze = {value: new THREE.Vector4()};
  const coated = new WeakSet();
  const washes = {grass: watercolor(true), bark: watercolor(false)};

  function coat(material, kind = 'plain') {
    if (!material?.isMeshLambertMaterial || material.transparent || material.alphaTest || coated.has(material)) return;
    coated.add(material);
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '/noon/' + kind;
    material.onBeforeCompile = function(shader, renderer) {
      shader.wash = washes[kind];
      if (kind === 'grass') shader.tileScale = .72;
      compile.call(this, shader, renderer);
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
  coat(lawn, 'grass');
  scene.traverseVisible(o => {
    if (Array.isArray(o.material)) for (const m of o.material) coat(m);
    else coat(o.material);
  });

  return {
    trees(trees) {
      for (const tree of trees) {
        coat(tree.bark[0], 'bark');
        coat(tree.skin[0], 'bark');
        coat(tree.still?.material, 'bark');
      }
    },
    move(t) {
      breeze.value.set(.004*Math.sin(.91*t)+.002*Math.sin(1.7*t),.003*Math.sin(1.13*t),
        .085*Math.sin(t*1.8),.065*Math.sin(t*1.27));
    }
  };
}
