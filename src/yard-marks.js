import * as THREE from 'three';

const tones = { saw: '#f4c271', hand: '#78d7bd', heavy: '#f08262' };
const ink = '#243e39', paper = '#fff3d5';
function wash(tone, strong) {
  return new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
    uniforms:{ sawMark:{value:tone===tones.saw}, tint:{value:new THREE.Color(tone)}, strength:{value:strong ? 1 : .6} },
    vertexShader:`
      varying float edge, height;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        height = (modelMatrix * vec4(position, 1.)).y;
        edge = 1. - abs(dot(normalize(normalMatrix * normal), normalize(view.xyz)));
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader:`
      varying float edge, height;
      uniform vec3 tint;
      uniform bool sawMark;
      uniform float strength;
      void main() {
        float rim = smoothstep(.27, .86, edge);
        float fade = 1. - smoothstep(1.8, 3., height);
        vec3 hue=tint;
        float alpha=.18+.62*rim;
        if(sawMark){
          hue=vec3(1.,.42,.13);
          float border=smoothstep(.55,.9,edge);
          alpha=.26+.56*rim;
          hue=mix(hue,vec3(1.,.95,.78),.68*border);
        }
        gl_FragColor = vec4(hue, strength * fade * alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// Подкрашиваем только существующие поверхности древесины. Крона и невидимая сторона остаются нетронутыми.
export function surfaces({tree, body}, visit) {
  function part(group) {
    group.updateWorldMatrix(true, true);
    group.traverseVisible(m => {
      if (m.isMesh && m.geometry.attributes.position?.count) visit(m);
    });
  }
  if (!body) {
    part(tree.voxels.group);
    if (!tree.done && tree.voxels.lift) part(tree.voxels.lift);
    return;
  }
  if (body.voxels) part(body.voxels.group);
  for (const log of body.logs ?? []) part(log.group);
  for (const limb of body.limbs ?? (body.limb ? [body.limb] : [])) part(limb.meshes[0]);
}

// Примеряем полку выноски с обеих сторон и сверху/снизу, оставляя другие отметки открытыми.
function labelBox({x,y}, targets, w, h) {
  const length=116;
  let best, penalty=Infinity;
  for(const dy of [-47,19]) for(const side of [1,-1]) {
    const left=side>0 ? x+25 : x-25-length, right=left+length;
    if(left<5 || right>w-5) continue;
    const top=Math.max(5,Math.min(h-68,y+dy));
    let cost=Math.abs(y+dy-top);
    for(const t of targets) {
      if(t.x>left-14 && t.x<right+14 && t.y>top-14 && t.y<top+42) cost+=100;
    }
    if(cost<penalty) {best={left,right,top,start:side>0?left:right};penalty=cost;}
  }
  return best;
}

function marker(g, target, focus, targets, width, height) {
  const {x,y,type} = target, tone = tones[type], r = focus ? 10 : 6;
  g.lineJoin = 'round';
  if (focus) target.label=labelBox(target,targets,width,height);
  if (target.label) {
    const label = target.name, measure = target.distance.toFixed(1).replace('.',',') + ' м';
    const {left,right,top,start}=target.label;
    g.beginPath(); g.moveTo(x,y); g.lineTo(start,top+14);
    g.strokeStyle=ink; g.lineWidth=3; g.stroke();
    g.strokeStyle=paper; g.lineWidth=1; g.stroke();
    g.beginPath(); g.roundRect(left,top,right-left,28,4);
    g.fillStyle=paper; g.fill(); g.strokeStyle=ink; g.lineWidth=1.5; g.stroke();
    g.fillStyle=tone; g.fillRect(left+4,top+4,4,20);
    g.textBaseline='middle'; g.textAlign='left'; g.fillStyle=ink;
    g.font='bold 14px Georgia,serif'; g.fillText(label,left+13,top+14,56);
    g.font='bold 12px Arial,sans-serif'; g.textAlign='right'; g.fillText(measure,right-7,top+14);
  }
  g.beginPath(); g.arc(x,y,r,0,2*Math.PI);
  g.fillStyle=ink; g.fill(); g.strokeStyle=ink; g.lineWidth=4; g.stroke();
  g.strokeStyle=focus ? paper : tone; g.lineWidth=1.6; g.stroke();
  g.beginPath();
  const s = focus ? 4 : 3;
  if(type==='heavy') {
    g.moveTo(x-s,y-s);g.lineTo(x+s,y+s);g.moveTo(x-s,y+s);g.lineTo(x+s,y-s);
  } else if(type==='hand') {
    g.moveTo(x-s,y);g.lineTo(x-1,y+s*.8);g.lineTo(x+s,y-s);
  } else {
    g.moveTo(x-s,y+s*.5);g.lineTo(x+s,y-s*.5);
  }
  g.strokeStyle=tone;g.lineWidth=2.3;g.stroke();
}

export function yardMarks(scene, view, canvas) {
  const overlay=document.createElement('canvas');
  overlay.className='ms-points';
  view.append(overlay);
  const g=overlay.getContext('2d'), group = new THREE.Group();
  scene.add(group);
  const colors=Object.fromEntries(Object.entries(tones).map(([key,tone])=>[key,[wash(tone,false),wash(tone,true)]]));
  const ray = new THREE.Raycaster();
  let shown=[];
  function clear() {
    if(overlay.hidden)return;
    shown=[]; group.clear(); overlay.hidden=true;
  }
  function paint(targets) {
    if(!targets.length) return clear();
    const w=canvas.clientWidth, h=canvas.clientHeight, dpr=Math.min(2,window.devicePixelRatio);
    shown=targets;overlay.hidden=false;
    if(overlay.width!==Math.round(w*dpr)||overlay.height!==Math.round(h*dpr)){
      overlay.width=Math.round(w*dpr);overlay.height=Math.round(h*dpr);
    }
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
    let count=0;
    for(let i=targets.length-1;i>=0;i--){
      const t=targets[i], mat=colors[t.type][Number(!i)];
      surfaces(t,source=>{
        let mesh=group.children[count++];
        if(!mesh){
          mesh=new THREE.Mesh(source.geometry,mat);mesh.matrixAutoUpdate=false;
          group.add(mesh);
        }
        mesh.geometry=source.geometry;mesh.material=mat;
        mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;
        mesh.userData.target=t;
      });
      t.marked=!targets.some((other,j)=>j<i && Math.hypot(t.x-other.x,t.y-other.y)<26);
      if(t.marked)marker(g,t,!i,targets,w,h);
    }
    while(group.children.length>count)group.remove(group.children.at(-1));
  }
  function pick(x,y,camera) {
    const label=shown[0]?.label;
    if(label && x>=label.left && x<=label.right && y>=label.top-6 && y<=label.top+34)return shown[0];
    let nearest, radius=24;
    for(const t of shown){
      const d=Math.hypot(t.x-x,t.y-y);
      if(t.marked && d<radius){nearest=t;radius=d;}
    }
    if(radius<12)return nearest;
    const p=new THREE.Vector2(2*x/canvas.clientWidth-1,1-2*y/canvas.clientHeight);
    ray.setFromCamera(p,camera);
    const first=ray.intersectObjects(group.children,false)[0];
    if(!first || first.point.y>=3)return nearest;
    const target=first.object.userData.target;
    if(!target.points)return target;
    // На длинном стволе касание коры определяет ещё и место начала разделки.
    const distance=n=>n.point.world.distanceToSquared(first.point);
    const node=target.points.reduce((a,b)=>distance(a)<distance(b)?a:b);
    return {...target,node};
  }
  return {paint,clear,pick};
}
