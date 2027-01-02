import * as THREE from 'three';

// Статичные контуры двора. Сечение на 71 см проходит по стенам ниже окон.
function yardContours(yard,house){
  const pad=document.createElement('canvas');
  pad.width=1536;pad.height=1024;
  const pen=pad.getContext('2d');
  pen.fillStyle='black';pen.fillRect(0,0,1536,1024);pen.setTransform(32,0,0,32,768,512);
  pen.lineCap=pen.lineJoin='round';
  const solid=new Path2D(), thin=new Path2D();
  function line(path,x,z,u,v){path.moveTo(x,z);path.lineTo(u,v)}
  function route(points,path){
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[u,v]=points[i];
      line(path,x,z,u,v);
    }
  }
  route(yard.fence,solid);
  for(const r of yard.utilities.previewRoutes)route(r.points,thin);
  for(const root of [house,...yard.buildings.objects]){
    root.updateMatrixWorld(true);
    const abc=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
    root.traverseVisible(mesh=>{
      if(!mesh.isMesh)return;
      const {index,attributes:{position:p}}=mesh.geometry;
      for(let j=0;j<(index?index.count:p.count);j+=3){
        for(let t=0;t<3;t++)abc[t].fromBufferAttribute(p,index?index.getX(j+t):j+t).applyMatrix4(mesh.matrixWorld);
        let first;
        for(let t=0;t<3;t++){
          const a=abc[t],b=abc[(t+1)%3];
          if((a.y<.71)===(b.y<.71))continue;
          const q=a.clone().lerp(b,(.71-a.y)/(b.y-a.y)).setY(0);
          if(first)line(solid,first.x,first.z,q.x,q.z);
          first=q;
        }
      }
    });
  }
  function stroke(path,w,c){pen.strokeStyle=c;pen.lineWidth=w;pen.stroke(path)}
  for(let i=16;i>=1;i--)stroke(solid,.53+i*.11,'rgb('+Math.round(110*(1-i/17)**1.5)+',0,0)');
  stroke(solid,.54,'red');stroke(solid,.30,'#640000');
  stroke(thin,.13,'red');
  const tex=new THREE.CanvasTexture(pad);tex.flipY=false;tex.generateMipmaps=false;tex.minFilter=THREE.LinearFilter;
  return tex;
}

export function yardInk(yard,house){
  const origin=new THREE.Vector2();
  const fans=[new THREE.Vector4(),new THREE.Vector4()];
  const uniforms={wallDepth:{value:yardContours(yard,house)},beat:{value:0},
    inkBase:{value:origin},inkFans:{value:fans},inkCount:{value:0},inkCut:{value:false}};
  function set(i,{dir,reach,half}){
    fans[i].set(dir.x,dir.z,reach,half);
  }
  return {
    update(active,tree,plan){
      uniforms.inkCount.value=0;
      if(!plan?.dir.lengthSq())return;
      origin.set(tree.base.x,tree.base.z);
      uniforms.inkCut.value=active;
      set(0,plan);
      if(plan.other)set(1,plan.other);
      uniforms.inkCount.value=plan.other ? 2 : 1;
    },
    pulse(now){
      if(uniforms.inkCount.value) uniforms.beat.value=.5-.5*Math.cos(now*Math.PI/1000);
    },
    compile(shader){
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader=code+shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(inkCount>0){
          vec2 offsetInk=yard-inkBase;
          float pixelInk=clamp(length(fwidth(offsetInk))*.5,.004,.14);
          if(inkCount==2 && inkFans[1].z>0.) drawInk(outgoingLight,offsetInk,pixelInk,inkFans[1],true);
          drawInk(outgoingLight,offsetInk,pixelInk,inkFans[0],false);
        }
        #include <opaque_fragment>`);
    }
  };
}
const code=`
uniform int inkCount;
uniform bool inkCut;
uniform float beat;
uniform sampler2D wallDepth;
uniform vec2 inkBase;
uniform vec4 inkFans[2];

void drawInk(inout vec3 color,vec2 p,float px,vec4 fan,bool second){
  float r=length(p);
  if(r>fan.z+4.*px+.12)return;
  float lateral=abs(dot(p,vec2(-fan.y,fan.x)));
  float d=max(r-fan.z,lateral*cos(fan.w)-dot(p,fan.xy)*sin(fan.w));
  if(d>4.*px+.12)return;
  vec3 light=color*vec3(1.74,1.09,.69)+vec3(.052,.021,.004);
  float amount=.61*.9*(inkCut ? 1. : .5);
  color=mix(color,light,(second ? .65 : 1.)*amount*(1.-smoothstep(-px,px,d)));
  if(d<=0.){
    float trace=textureLod(wallDepth,(p+inkBase)/vec2(48.,32.)+.5,0.).r;
    float strength=min(1.,1.82*trace)*(.29+.71*beat);
    color=mix(color,vec3(1.,.105,.014),strength);
  }
  float dist=abs(d)-.009;
  if(second && abs(r-fan.z)>.08 && fract(r*2.)>=.64)return;
  color=mix(color,vec3(.014,.042,.036),.92*(1.-smoothstep(.9*px,2.5*px,dist)));
  color=mix(color,vec3(1.,.42,.13),1.-smoothstep(-.35*px,1.05*px,dist));
}
`;
