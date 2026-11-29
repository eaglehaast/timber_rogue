import * as THREE from 'three';
import { weathered } from './attic.js';
import { merge, tiles } from './surface.js';
import { height } from './terrain.js';
import { nettleTufts } from './grass.js';
import { generator } from './random.js';

// Конёк идёт вдоль z. Дверь обращена к дому и воротам.
const X = 1.5, Z = 2.5, SILL = 0.17, EAVE = 1.55, RIDGE = 2.20;
const UP = new THREE.Vector3(0, 1, 0);
export const greenhouseSite = { x: 6.5, z: -8.5, w: 2 * X, d: 2 * Z };

export function greenhouseBlocks(x, z, margin = 0) {
  return Math.abs(x - greenhouseSite.x) <= X + margin && Math.abs(z - greenhouseSite.z) <= Z + margin;
}

const names = ['steel-paint', 'glass-dust', 'glass-crack', 'tomato-ties', 'dry-stems', 'bed-soil', 'enamel-mug'];
const [paint, dust, crack, ties, stems, soil, enamel] = tiles(names.map(name => `assets/textures/greenhouse/${name}.webp`));
const [wood, masonry, concrete] = tiles(['fence-board-1.jpg', 'house-brick.jpg', 'power-concrete.jpg'].map(name => 'assets/textures/' + name));
const matte = (map, color) => new THREE.MeshLambertMaterial({ map, color });
const cutout = (map, alphaTest) => new THREE.MeshLambertMaterial({ map, alphaTest, side: THREE.DoubleSide });
const metal = matte(paint, 0xe6e7dc), timber = weathered(wood, new THREE.Color(0x827661));
const footing = matte(concrete, 0xc3bcad);
const dryBed = matte(soil, 0xc7b39c), dampBed = matte(soil, 0x817e66), brick = matte(masonry, 0xddd2c4);
brick.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    float clay = dot(diffuseColor.rgb, vec3(.30,.59,.11));
    diffuseColor.rgb = mix(clay * vec3(1.23,1.04,.87), diffuseColor.rgb, .37);`);
};
const iron = new THREE.MeshLambertMaterial({ color: 0x5d5144 });
const mug = matte(enamel, 0xfff4df), blueLip = new THREE.MeshLambertMaterial({ color: 0x465775 });
const cord = cutout(ties, 0.18), straw = cutout(stems, 0.22), nettles = cutout(nettleTufts.material.map, 0.45);
const scratch = new THREE.MeshBasicMaterial({ map: crack, transparent: true, side: THREE.DoubleSide, depthWrite: false });
const glass = new THREE.MeshPhongMaterial({ map: dust, transparent: true, depthWrite: false,
  side: THREE.DoubleSide, specular: 0x293632, shininess: 25 });
// Стекло спереди почти прозрачное. Вдоль стены виден отсвет неба; пыль лежит у замазки.
glass.forceSinglePass = scratch.forceSinglePass = true;
glass.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    vec4 dirt = texture2D(map, vMapUv);
    vec3 eyeDir = normalize(vViewPosition);
    vec3 sheetNormal = normalize(vNormal);
    if (dot(sheetNormal, eyeDir) < 0.) sheetNormal *= -1.;
    float grazing = pow(1. - abs(dot(sheetNormal, eyeDir)), 2.5);
    vec3 reflected = inverseTransformDirection(reflect(-eyeDir, sheetNormal), viewMatrix);
    vec3 sky = mix(vec3(.22,.30,.21), vec3(.55,.72,.79), smoothstep(-.22,.32,reflected.y));
    diffuseColor.rgb = mix(sky, dirt.rgb, dirt.a * .78);
    diffuseColor.a = .12 + .31 * grazing + .48 * dirt.a;
  `);
};

function remap(geo, u, v, w, h) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u + uv.getX(i) * w, v + uv.getY(i) * h);
  return geo;
}

function polygon(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  const uv = points.length === 3 ? [0, 0, 1, 0, 0.5, 1] : [0, 0, 1, 0, 1, 1, 0, 1];
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(points.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildGreenhouse(seed) {
  const group = new THREE.Group(), batches = new Map(), random = generator(seed + 7129);
  group.name = 'greenhouse';
  group.position.set(greenhouseSite.x, height(greenhouseSite.x, greenhouseSite.z), greenhouseSite.z);
  function add(material, geometry) {
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(geometry);
  }
  function box(material, x, y, z, w, h, d) {
    add(material, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  }
  function bar(a, b, width = .046, material = metal, depth = width) {
    const start = new THREE.Vector3(...a), delta = new THREE.Vector3(...b).sub(start);
    const length = delta.length(), midpoint = delta.clone().multiplyScalar(.5).add(start);
    const geometry = new THREE.BoxGeometry(width, length, depth);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, delta.normalize());
    add(material, geometry.applyQuaternion(q).translate(midpoint.x, midpoint.y, midpoint.z));
  }
  // Отдельная поверхность для каждой стороны: ближнее стекло рисуется поверх дальнего при обходе.
  function glazing(panes) {
    const mesh = new THREE.Mesh(merge(panes), glass);
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  for (const sign of [-1, 1]) {
    const x = sign * X;
    box(footing, x, .055, 0, .13, .23, 2 * Z + .12);
    for (const y of [SILL, .76, EAVE]) bar([x,y,-Z], [x,y,Z], y === .76 ? .024 : .046);
    const walls = [], roof = [];
    for (let i = 0; i <= 5; i++) {
      const z = -Z + i;
      bar([x,SILL,z], [x,EAVE,z]);
      bar([x,EAVE,z], [0,RIDGE,z], .042);
      if (i === 5) break;
      const next = z + 1;
      const repaired = sign < 0 && i === 3;
      if (repaired) bar([x,.76,z+.46], [x,EAVE,z+.46], .025, timber);
      for (const [a,b,base,top] of [[z,next,SILL,.76], ...(repaired
        ? [[z,z+.46,.76,EAVE],[z+.46,next,.76,EAVE]] : [[z,next,.76,EAVE]])]) {
        walls.push(polygon([[x,base,a],[x,base,b],[x,top,b],[x,top,a]]));
      }
      // Одна пустая ячейка над влажной грядкой. Форточка на противоположном скате
      // держится на верхних петлях, нижний край приподнят относительно соседнего стекла.
      if (sign > 0 && i === 1) continue;
      const vent = sign < 0 && i === 2;
      const edgeX = vent ? sign * 1.54 : x, edgeY = EAVE + (vent ? .19 : 0);
      const points = [[edgeX,edgeY,z],[edgeX,edgeY,next],[0,RIDGE,next],[0,RIDGE,z]];
      roof.push(polygon(points));
      if (vent) {
        for (let j=0; j<4; j++) bar(points[j], points[(j+1)%4], .035);
        bar([x,EAVE,z+.78], [edgeX,edgeY,z+.78], .014, iron);
      }
    }
    const braceZ = sign < 0 ? -Z : Z-1;
    bar([x,SILL,braceZ], [x,EAVE,braceZ+1], .023);
    glazing(walls);
    glazing(roof);
  }
  bar([0,RIDGE,-Z], [0,RIDGE,Z], .056);
  const jamb = .415, lintel = 1.90;
  const roofY = x => RIDGE - Math.abs(x) / X * (RIDGE - EAVE);
  for (const z of [-Z,Z]) {
    const front = z === Z, gable = [];
    if (front) {
      for (const sign of [-1,1]) box(footing, sign*(X+jamb)/2,.055,z,X-jamb,.23,.13);
      box(footing,0,.04,z,2*jamb,.10,.16);
    } else box(footing,0,.055,z,2*X,.23,.13);
    for (const [a,b] of [[-X,-jamb],[-jamb,jamb],[jamb,X]]) {
      const isDoor = front && a === -jamb;
      if (!isDoor) {
        for (const [low,high] of [[SILL,.76],[.76,EAVE]]) {
          gable.push(polygon([[a,low,z],[b,low,z],[b,high,z],[a,high,z]]));
          bar([a,low,z],[b,low,z], low === .76 ? .024 : .04);
        }
      }
      const base = isDoor ? lintel : EAVE;
      bar([a,base,z],[b,base,z], .04);
      if (a === -jamb) {
        gable.push(polygon([[a,base,z],[b,base,z],[b,roofY(b),z],[a,roofY(a),z]]));
        gable.push(polygon([[a,roofY(a),z],[b,roofY(b),z],[0,RIDGE,z]]));
      } else {
        const apex = Math.abs(a) < Math.abs(b) ? a : b;
        gable.push(polygon([[a,base,z],[b,base,z],[apex,roofY(apex),z]]));
      }
    }
    for (const x of [-jamb,jamb]) bar([x,SILL,z],[x,roofY(x),z], .055);
    glazing(gable);
  }
  const doorWidth = .76, angle = .13;
  const door = (u,y) => [-jamb+.03+u*Math.cos(angle), y, Z+.009+u*Math.sin(angle)];
  const doorPanes = [];
  for (const u of [0,doorWidth]) bar(door(u,.10),door(u,1.86),.043);
  for (const y of [.11,.80,1.84]) bar(door(0,y),door(doorWidth,y),.043);
  for (const [lo,hi] of [[.11,.8],[.8,1.84]]) doorPanes.push(polygon([door(0,lo),door(doorWidth,lo),door(doorWidth,hi),door(0,hi)]));
  glazing(doorPanes);
  const repairedPane = new THREE.Mesh(polygon([door(.014,.82),door(.744,.82),door(.744,1.82),door(.014,1.82)]), scratch);
  repairedPane.renderOrder = 2;
  group.add(repairedPane);
  const [hx,hy,hz] = door(.66,.93);
  box(iron,hx,hy,hz+.044,.026,.075,.065);
  box(iron,hx-.043,hy+.024,hz+.08,.11,.025,.023);
  for (const y of [.43,1.48]) box(iron,-jamb+.011,y,Z+.038,.039,.10,.041);

  // Две дощатые грядки и короткая кирпичная дорожка, которую видно с порога.
  for (const side of [-1,1]) {
    const bedX = side * .91;
    box(timber,side*.407,.137,0,.036,.18,4.84);
    for (const z of [-2.39,2.39]) box(timber,bedX,.137,z,1.02,.18,.035);
    const surface = new THREE.PlaneGeometry(1.015,4.74).rotateX(-Math.PI/2).translate(bedX,.193,0);
    add(side < 0 ? dryBed : dampBed, remap(surface,0,0,1.1,4.8));
  }
  box(dampBed,0,.015,0,.80,.10,4.95);
  for (let row=0; row<24; row++) {
    const z=-2.35+row*.205;
    for (const [a,b] of (row%2 ? [[-.385,-.195],[-.195,.19],[.19,.385]] : [[-.385,0],[0,.385]])) {
      const geom = new THREE.BoxGeometry(b-a-.012,.048,.195)
        .rotateY((random()-.5)*.017).translate((a+b)/2,.076+random()*.008,z);
      add(brick,remap(geom,(1+Math.floor(random()*15))*.052,.36,.037,.085));
    }
  }
  function card(material,x,y,z,w,h,turn,cell) {
    const geometry = new THREE.PlaneGeometry(w,h).rotateY(turn).translate(x,y+h/2,z);
    if (cell) remap(geometry,...cell);
    add(material,geometry);
  }
  for (const [x,z,h,turn] of [[-.90,1.05,.57,.72],[-.84,-.54,.73,-.83],[-1.17,-1.54,.46,1.61]]) {
    card(straw,x,.185,z,h*1.094,h,turn);
  }
  for (let i=0;i<17;i++) {
    const x=.94+(random()-.5)*.84, z=-.96+(random()-.5)*2.0;
    const h=.38+random()*.51, cell=Math.floor(random()*nettleTufts.heights.length);
    const { cols,rows,aspect }=nettleTufts;
    const uv=[(cell%cols)/cols,1-(Math.floor(cell/cols)+1)/rows,1/cols,1/rows];
    const angle=random()*Math.PI;
    card(nettles,x,.18,z,h*aspect,h,angle,uv);
    card(nettles,x,.18,z,h*aspect,h,angle+Math.PI/2,uv);
  }
  // Подвязки продолжают натянутую вдоль грядки проволоку.
  const wireX=-.90, wireY=1.77;
  for (const [a,b] of [[-Z,-1.05],[1.05,Z]]) bar([wireX,wireY,a],[wireX,wireY,b],.009,iron);
  for (const z of [-Z,Z]) bar([wireX,wireY,z],[wireX,roofY(wireX),z],.013,iron);
  card(cord,wireX,wireY-.99,0,2.12,1.06,Math.PI/2);

  // Полка и объёмная эмалированная кружка. Для её стенок берём участок эмали с исходного рисунка.
  box(timber,.96,.80,2.26,.94,.033,.25);
  for (const x of [.62,1.31]) bar([x,.58,2.45],[x,.78,2.17],.028,iron);
  const cx=.69, cy=.82, cz=2.23;
  const profile=[[.0001,0],[.036,0],[.047,.094],[.044,.094],[.033,.008],[.0001,.008]];
  const cup=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),24);
  const cupUV=cup.attributes.uv;
  for (let i=0;i<cupUV.count;i++) cupUV.setXY(i,.38+.16*Math.sin(cupUV.getX(i)*Math.PI*2),.22+.32*cup.attributes.position.getY(i)/.094);
  add(mug,cup.translate(cx,cy,cz));
  add(blueLip,new THREE.TorusGeometry(.046,.0028,6,32).rotateX(Math.PI/2).translate(cx,cy+.094,cz));
  const handle=new THREE.CatmullRomCurve3([[.042,.075],[.063,.078],[.077,.067],[.074,.045],[.040,.027]]
    .map(([x,y])=>new THREE.Vector3(cx+x,cy+y,cz)));
  add(mug,remap(new THREE.TubeGeometry(handle,14,.0048,6,false),.3,.32,.17,.2));

  for (const [material,parts] of batches) {
    const mesh=new THREE.Mesh(merge(parts),material);
    mesh.castShadow = [metal,timber,iron].includes(material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
