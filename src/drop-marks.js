import * as THREE from 'three';
import { DROP_PAD, PAD_AT } from './campfire.js';
import { emberEdge } from './ember-bed.js';

const ink = '#203f37', paper = '#fff2cf';

function texture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function pin(fire, ready) {
  return texture(128, 128, c => {
    c.lineWidth = 5;
    c.strokeStyle = ready ? paper : ink;
    c.fillStyle = ready ? ink : paper;
    c.beginPath();
    c.moveTo(64, 122);
    c.arc(64, 55, 50, 1.86, 1.28);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = fire ? '#d26638' : '#d7a657';
    if (fire) {
      const flame = new Path2D('M64 90 C32 88 33 60 46 44 Q47 56 53 57 C50 38 70 36 64 19 C87 34 74 50 82 55 L88 44 Q105 83 64 90Z');
      c.fill(flame);
      c.stroke(flame);
    } else {
      for (const [x,y] of [[64,39],[46,70],[82,70]]) {
        c.beginPath();
        c.arc(x,y,17,0,2*Math.PI);
        c.fill();
        c.stroke();
        c.beginPath();
        c.arc(x,y,7,0,5);
        c.stroke();
      }
    }
    if (ready) {
      c.beginPath();
      c.arc(102,88,21,0,2*Math.PI);
      c.fillStyle = ink;
      c.fill();
      c.stroke();
      c.stroke(new Path2D('M91 88 l8 8 14 -17'));
    }
  });
}

function boundary(fire) {
  const x = fire ? 1.2 : DROP_PAD.x + .1, z = fire ? 1.1 : DROP_PAD.z + .1;
  const map = texture(Math.round(200*x), Math.round(200*z), c => {
    c.translate(c.canvas.width/2,c.canvas.height/2);
    c.scale(100,100);
    c.beginPath();
    if (fire) {
      for (let i=0; i<120; i++) c.lineTo(...emberEdge(i*Math.PI/60));
      c.closePath();
    } else c.rect(-DROP_PAD.x,-DROP_PAD.z,2*DROP_PAD.x,2*DROP_PAD.z);
    c.fillStyle = fire ? '#ea78363d' : '#efbc523d';
    c.fill();
    c.lineWidth = .085;
    c.strokeStyle = ink;
    c.stroke();
    c.setLineDash([.19,.055]);
    c.lineWidth = .048;
    c.strokeStyle = paper;
    c.stroke();
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2*x,2*z),
    new THREE.MeshBasicMaterial({map, transparent:true, depthWrite:false, toneMapped:false}));
  mesh.rotation.x = -Math.PI/2;
  return mesh;
}

export function dropMarks(yard) {
  const group = new THREE.Group();
  yard.root.add(group);
  group.visible = false;
  const at = new THREE.Vector3();
  let pins, marks;
  function add(zone, pos) {
    const edge = boundary(zone === 'embers');
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({depthWrite:false, toneMapped:false}));
    edge.position.set(pos.x,.032,pos.z);
    sign.position.set(pos.x,1.45,pos.z);
    group.add(edge, sign);
    return {zone, edge, sign};
  }
  return (grasp, camera) => {
    group.visible = !!grasp;
    if (!grasp) return;
    if (!pins) {
      pins = [pin(false,false),pin(false,true),pin(true,false),pin(true,true)];
      marks = [add('paving', PAD_AT), add('embers', yard.campfire.group.position)];
    }
    const zone = yard.dropZoneAt(grasp.worldPos);
    for (const {zone:name, edge, sign} of marks) {
      const ready = zone === name;
      const fire = name === 'embers' || !(grasp.toPile ?? grasp.body.wood.fitsPile);
      sign.material.map = pins[(fire ? 2 : 0) + Number(ready)];
      sign.getWorldPosition(at);
      const size = THREE.MathUtils.clamp(camera.position.distanceTo(at)*.065,.08,1.1);
      sign.scale.setScalar(ready ? size*1.2 : size);
      edge.material.opacity = ready ? 1 : .68;
    }
  };
}
