import * as THREE from 'three';

// Прогноз задан в горизонтальной плоскости. Подсветка на стене показывает
// пересечение в плане, а не столкновение отдельной ветви на данной высоте.
export function markFallArea(group, obstacles) {
  const [fan,outline,axis]=group.children;
  const ordinary=fan.material;
  const hatch=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 ground;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        ground=p.xz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 ground;
      void main(){
        float p=dot(ground,vec2(4.,3.));
        float w=max(.001,fwidth(p));
        float line=1.-smoothstep(.015,.055+w,abs(fract(p)-.5));
        line*=1.-smoothstep(.35,1.,w);
        gl_FragColor=mix(vec4(.83,.57,.23,.30),vec4(.10,.024,.011,.85),line);
        #include <colorspace_fragment>
      }`
  });
  const ink=new THREE.LineBasicMaterial({color:0x57281d});
  const dashed=new THREE.LineDashedMaterial({color:0x57281d,dashSize:.043,gapSize:.014});
  axis.computeLineDistances();
  const origin={value:new THREE.Vector2()}, direction={value:new THREE.Vector2()};
  const radius={value:0}, cosine={value:1};
  const materials=new Set();
  for(const obstacle of obstacles) if(obstacle.kind==='house'){
    obstacle.object.traverse(child=>{
      if(child.isMesh)for(const m of [child.material].flat())materials.add(m);
    });
  }
  for(const material of materials){
    const prepare=material.onBeforeCompile, key=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>key+'-fall-area';
    material.onBeforeCompile=function(shader,renderer){
      prepare.call(this,shader,renderer);
      Object.assign(shader.uniforms,{fallOrigin:origin,fallDirection:direction,fallRadius:radius,fallCos:cosine});
      shader.vertexShader='varying vec2 fallXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        fallXZ = cameraPosition.xz + (vec4(mvPosition.xyz,0.) * viewMatrix).xz;`);
      shader.fragmentShader=`varying vec2 fallXZ;
        uniform vec2 fallOrigin,fallDirection;
        uniform float fallRadius,fallCos;
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        #include <opaque_fragment>
        vec2 deltaXZ=fallXZ-fallOrigin;
        float rangeXZ=length(deltaXZ);
        if(rangeXZ<fallRadius && dot(deltaXZ,fallDirection)>=fallCos*rangeXZ)
          gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.75,.008,.004),.64);`);
    };
    material.needsUpdate=true;
  }
  const oldInk=outline.material;
  return (active,tree,{dir,reach,half})=>{
    fan.material=active?hatch:ordinary;
    outline.material=active?ink:oldInk;
    axis.material=active?dashed:oldInk;
    radius.value=active && dir.lengthSq()?reach:0;
    origin.value.set(tree.base.x,tree.base.z);
    direction.value.set(dir.x,dir.z).normalize();
    cosine.value=Math.cos(half);
  };
}
