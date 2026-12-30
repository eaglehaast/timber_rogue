import * as T from 'three';

// Сглаживаем только видимые стыки граней. Координаты физической сетки остаются прежними.
function roundCuts(all, last) {
  if(all.length===last.size&&all.every(g=>last.get(g)===g.index))return
  last.clear()
  const pts=new Map(),key=(a,i)=>Math.round(a[i]*1e5)+','+Math.round(a[i+1]*1e5)+','+Math.round(a[i+2]*1e5)
  for(const g of all){
    last.set(g,g.index)
    const cut=g.groups[1],a=g.attributes.position.array
    if(!cut?.count)continue
    const idx=g.index.array
    for(let j=cut.start;j<cut.start+cut.count;j+=6){
      const corners=[]
      for(const off of [0,1,2,5]){
        const i=3*idx[j+off],id=key(a,i)
        let p=pts.get(id)
        if(!p){
          const v=new T.Vector3().fromArray(a,i)
          p={v,base:v.clone(),links:new Map(),next:new T.Vector3()};pts.set(id,p)
        }
        corners.push(p)
      }
      for(let k=0;k<4;k++){
        const p=corners[k],q=corners[(k+1)%4]
        if(p===q)continue
        p.links.set(q,(p.links.get(q)||0)+1);q.links.set(p,(q.links.get(p)||0)+1)
      }
    }
  }
  for(const p of pts.values()){
    const edge=[...p.links.keys()].filter(q=>p.links.get(q)===1)
    p.near=edge.length?edge.length===2?edge:[]:[...p.links.keys()]
  }
  for(let iter=0;iter<6;iter++){
    for(const p of pts.values()){
      if(!p.near.length)continue
      p.next.set(0,0,0)
      for(const q of p.near)p.next.add(q.v)
      p.next.multiplyScalar(1/p.near.length).lerp(p.v,.43).sub(p.base).clampLength(0,.013).add(p.base)
    }
    for(const p of pts.values())if(p.near.length)p.v.copy(p.next)
  }
  const done=new Map()
  for(const g of all){
    const src=g.attributes.position
    if(!done.has(src)){
      const a=src.array
      const shift=g.attributes.cutShift ?? new T.BufferAttribute(new Float32Array(a.length),3)
      const delta=shift.array.fill(0)
      if(pts.size)for(let i=0;i<a.length;i+=3){
        const p=pts.get(key(a,i))
        if(p){delta[i]=p.v.x-a[i];delta[i+1]=p.v.y-a[i+1];delta[i+2]=p.v.z-a[i+2]}
      }
      shift.needsUpdate=true
      done.set(src,shift)
    }
    g.setAttribute('cutShift',done.get(src))
  }
}

const attributes = `attribute float upperFace;
attribute vec3 cutShift;
varying float upperCut;
`;

// В отдельном проходе оставляем только нижние поверхности. Прозрачный пиксель означает кору.
export function cutInspection(renderer, camera, canvas) {
  const film = new T.WebGLRenderTarget(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
  const centerY={value:-1}, strength={value:0}, size={value:new T.Vector2()};
  const center=new T.Vector3(), clear=new T.Color(), last=new Map();
  const pass=new T.Scene(), pool=[], skip=new T.MeshBasicMaterial();
  skip.visible=false;
  const face=new T.ShaderMaterial({
    uniforms:{rings:{value:null}}, side:T.DoubleSide,
    vertexShader:attributes+`varying vec2 ringUV;
    void main(){
      upperCut=upperFace;
      ringUV=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position+.55*cutShift,1.);
    }`,
    fragmentShader:`varying float upperCut;
    uniform sampler2D rings;
    varying vec2 ringUV;
    void main(){
      if(upperCut>.5)discard;
      vec3 wood=texture2D(rings,ringUV,-.65).rgb;
      vec3 weights=vec3(.299,.587,.114);
      float avg=dot(textureLod(rings,ringUV,4.).rgb,weights);
      float grain=clamp((dot(wood,weights)-avg)/max(.18,avg),-.65,.24);
      gl_FragColor=vec4(wood*(1.+grain),1.);
    }`
  });

  const lining=new T.MeshLambertMaterial({side:T.BackSide});
  lining.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{cutStrength:strength,cutCenter:centerY,cutSize:size})
    shader.fragmentShader='uniform float cutStrength,cutCenter;uniform vec2 cutSize;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    float band=1.-smoothstep(.19,.435,abs(gl_FragCoord.y/cutSize.y-cutCenter));
    float stroke=1.-step(cutStrength*band,fract(dot(gl_FragCoord.xy,vec2(.25))));
    vec3 backBark=mix(vec3(.067,.048,.031),diffuseColor.rgb,.52);
    outgoingLight=mix(backBark,vec3(.445,.367,.237),.68*stroke);
    #include <opaque_fragment>`)
  }

  const installed=new WeakMap();
  function install(tree){
    const active={value:false};
    tree.bark.forEach((mat,index)=>{
     const prepare=mat.onBeforeCompile,key=mat.customProgramCacheKey()
     mat.customProgramCacheKey=()=>key+'-cut'+index
     mat.onBeforeCompile=function(s,r){
     prepare.call(this,s,r)

        s.vertexShader=attributes+'uniform bool inspecting;\n'+s.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n upperCut=upperFace; if(inspecting) transformed+=.55*cutShift;');
        Object.assign(s.uniforms,{inspecting:active,cutStrength:strength,cutCenter:centerY,cutSize:size,cutFilm:{value:film.texture}});
        s.fragmentShader=`uniform bool inspecting;
        varying float upperCut;
        uniform float cutStrength,cutCenter;
        uniform vec2 cutSize;
        uniform sampler2D cutFilm;
        vec4 cutSample(vec2 p,vec2 dp){
          vec4 cell=texture2D(cutFilm,p);
          if(cell.a>.5)return cell;
          vec4 total=vec4(0.);
          for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)
            total+=texture2D(cutFilm,p+vec2(float(i),float(j))*dp);
          return total.a>=6.?total/total.a:cell;
        }
        `+s.fragmentShader.replace('#include <opaque_fragment>',`
        if(inspecting){
          vec2 px=1./cutSize;
          vec2 screenUV=gl_FragCoord.xy*px;
          float zone=1.-smoothstep(.19,.435,abs(screenUV.y-cutCenter));
          vec4 f=cutSample(screenUV,px);
             if(f.a>.5 && zone>.01){
            float rim=1.;

            for(int k=0;k<4;k++){
              vec2 dir=k==0?vec2(1.,0.):k==1?vec2(-1.,0.):k==2?vec2(0.,1.):vec2(0.,-1.);
              vec2 p=screenUV+px*dir;
              vec4 nb=cutSample(p,px);
              if(nb.a<.5)rim=0.;
            }
            vec3 finish=mix(f.rgb,vec3(.043,.023,.012),1.-rim);
            outgoingLight=mix(outgoingLight,finish,smoothstep(.01,.24,zone));
            }else if(upperCut>.5)discard;
       else if(${index===0?'true':'false'} && fract(dot(gl_FragCoord.xy,vec2(.25)))<cutStrength*zone)discard;
       }
     #include <opaque_fragment>`)
     }
 mat.needsUpdate=true
})

    installed.set(tree,active);
    return active;
  }

  let current=null, back=null;
  return function update(saw,dt){
    const tree=saw?.contact && !saw.fallenWoodCut && !saw.kerf && !saw.tree?.done && !saw.tree?.fall ? saw.tree : null;
    if(current!==tree){
      if(current)installed.get(current).value=false;
      back?.removeFromParent();
      last.clear();
      current=tree;
      strength.value=0;
      if(tree){
        const active=installed.get(tree) ?? install(tree);
        active.value=true;
        face.uniforms.rings.value=tree.bark[1].map;
        lining.map=tree.bark[0].map;
        back=new T.Mesh(tree.plain.group.geometry,lining);
        back.renderOrder=1;
        tree.root.add(back);
      }
    }
    if(!tree)return;
    tree.root.updateWorldMatrix(true,true);
    camera.updateMatrixWorld();
    size.value.set(canvas.width,canvas.height);
    centerY.value=.5+.5*center.copy(saw.contact).applyMatrix4(tree.root.matrixWorld).project(camera).y;
    strength.value=T.MathUtils.damp(strength.value,.15,12,dt);
    const all=[];
    let i=0;
    const collect=obj=>{
      if(!obj.isMesh||obj.material?.[1]!==tree.bark[1]||!obj.geometry.attributes.position)return;
      all.push(obj.geometry);
      if(!obj.geometry.groups[1]?.count)return;
      if(!pool[i]){
        const copy=new T.Mesh(obj.geometry,[skip,face])
        copy.matrixAutoUpdate=false;pool.push(copy);pass.add(copy)
      }
      const copy=pool[i++];copy.visible=true;copy.geometry=obj.geometry
      copy.matrix.copy(obj.matrixWorld);copy.matrixWorldNeedsUpdate=true

    };
    if(tree.voxels!==tree.plain){
      tree.voxels.group.traverseVisible(collect);
      tree.voxels.lift.traverseVisible(collect);
    }
    roundCuts(all,last);
    for(;i<pool.length;i++)pool[i].visible=false;
    film.setSize(canvas.width,canvas.height);
    const target=renderer.getRenderTarget(), alpha=renderer.getClearAlpha();
    renderer.getClearColor(clear);
    renderer.setClearColor(0,0);
    renderer.setRenderTarget(film);
    const shadows=renderer.shadowMap.enabled;
    renderer.shadowMap.enabled=false;
    renderer.render(pass,camera);
    renderer.shadowMap.enabled=shadows;
    renderer.setRenderTarget(target);
    renderer.setClearColor(clear,alpha);
  };
}
