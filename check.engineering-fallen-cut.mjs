import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

class Element extends EventTarget {
  constructor() {
    super();
    this.style = {}; this.dataset = {}; this.children = []; this.textContent = '';
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    this.clientWidth = 1280; this.clientHeight = 800;
  }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  getAttribute(key) { return this[key]; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  remove() {}
  decode() { return Promise.resolve(); }
  matches() { return false; }
  querySelector() { return this.selected ??= new Element(); }
  querySelectorAll(selector) {
    if (selector === 'button') return Array.from({ length: 5 }, () => new Element());
    if (selector.includes('path') || selector.includes('eng-gap')) return [new Element(), new Element()];
    return [];
  }
  getContext() {
    return new Proxy({
      getImageData: (_, __, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, key) => target[key] ?? (() => {}) });
  }
  set src(value) {
    this._src = value; this.width = this.height = 64;
    queueMicrotask(() => this.dispatchEvent(new Event('load')));
  }
  get src() { return this._src; }
}
const elements = new Map(), events = new EventTarget();
const get = id => {
  if (!elements.has(id)) elements.set(id, new Element());
  return elements.get(id);
};
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.window = globalThis;
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element(), getElementById: get,
  querySelector: () => new Element(),
  createElement: () => new Element(), createElementNS: () => new Element(),
});
globalThis.Image = globalThis.Option = Element;
globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.AudioContext = class {
  state = 'running'; sampleRate = 100;
  createBuffer() { return { getChannelData: () => new Float32Array(35) }; }
  createBufferSource() { return { connect: () => ({ connect() {} }), start() {} }; }
  createGain() { return { gain: {} }; }
};
globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));

const { attachGame } = await import('./src/main.js');
const { engineeringBench, spatialNodes, chooseSpatialNeighbor } = await import('./src/engineering-bench.js');
const { makeAxis } = await import('./src/axis.js');
const { Limb } = await import('./src/limbs.js');
const { Body } = await import('./src/bodies.js');
const { pointAt, girth } = await import('./src/maple.js');
const { VOXEL } = await import('./src/trunk.js');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const assertPlayerCamera = () => {
  const player=game.probe().player;
  const eye=player.pos.clone().add(player.step).add(new THREE.Vector3(0,player.eye,0));
  assert.ok(camera.position.distanceTo(eye)<1e-8,'камера остаётся у игрока');
  assert.ok(game.active);
};
let falls = 0;
const study = {
  engineering: true, artisticCrown: () => true, fallLeavesTexture: new THREE.Texture(),
  onFall() { falls++; }, onImpact() {}, onLand() {},
};
const plots = [{ x: 0, z: 0, r: .20 }];
const game = await attachGame({
  scene, camera, ground: () => 0, groundNormal: (_, __, out) => out.set(0, 1, 0),
  walkable: () => true, treePlots: plots, study,
});
await game.regrow(() => 27 / 2 ** 32);
const tree = game.probe().trees[0];
const bench = engineeringBench({ game, camera, scene, canvas: get('scene'), reset: () => {}, obstacles: [] });
bench.start();
study.fell(new THREE.Vector3(1, 0, 0));
let now = 0;
for (let i = 0; i < 180 && !tree.done; i++) game.tick(now += 40, .04);
assert.ok(tree.done);
bench.landed();
const body = tree.world.bodies.find(item => item.logs?.length && item.limbs?.length);
assert.ok(body, 'падение создало общее тело комля и кроны');
assert.ok(body.capsules.every(c => Math.min(c.A.y, c.B.y) - c.r > -0.1),
  'форма оставшейся древесины не проникает глубоко в землю');
body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .22));
body.place();
body.position.y += Math.max(0, -Math.min(...body.capsules.map(c => Math.min(c.A.y, c.B.y) - c.r)));
body.place();
body.park();
tree.root.updateWorldMatrix(true, true);
const log = body.logs[0];
const initialNodes = spatialNodes(tree, game.engineeringAccessRange());
const nodes = initialNodes.filter(node => node.station.log === log);
assert.ok(nodes.length >= 2, 'точки комля получены из настоящих слоёв');
const occupied=Array.from({length:log.ny},(_,row)=>row)
  .filter(row=>[0,4,8,12].some(offset=>log.sums[row*16+offset]>0));
const step=Math.round(.5/VOXEL);
for(const node of nodes) {
  assert.equal((node.row-occupied[0])%step,0,'шаг отсчитывается от фактического торца');
  assert.ok(node.row-occupied[0]>=step && occupied.at(-1)-node.row>=step,'у свободных торцов нет новых точек');
}
assert.ok(nodes.every(node=>node.side===0 && node.station.topOnly),'точки комля только сверху');
const first = nodes.at(-1);
assert.ok(first,'найдена новая точка комля');
const axis = new THREE.Vector3(0, 1, 0).transformDirection(log.group.matrixWorld);
assert.ok(Math.abs(axis.y) > .05 && Math.abs(axis.y) < .95, 'ось имеет пространственный наклон');
const along = nodes.find(node => node.side === first.side && node.row !== first.row
  && Math.abs(node.point.s - first.point.s) <= .51);
assert.ok(along);
assert.ok(Math.abs(along.point.world.clone().sub(first.point.world).normalize().dot(axis)) > .95);
const neighbor = ['up', 'down', 'left', 'right']
  .map(direction => chooseSpatialNeighbor(first, nodes, direction, camera, 1))
  .find(node => node && node.row !== first.row);
assert.ok(neighbor, 'существующая навигация перемещает пилу вдоль наклонённой оси');
const lookingAlong=new THREE.PerspectiveCamera();
lookingAlong.lookAt(axis);
const endStation={...first.station,rows:[first.row,first.row+step]};
const endStart={...first,station:endStation};
const endOn={...first,station:endStation,row:first.row+step,point:{...first.point,s:first.point.s+.5,
  world:first.point.world.clone().addScaledVector(axis,.5)}};
assert.ok(chooseSpatialNeighbor(endStart,[endOn],'up',lookingAlong,1)===endOn,
  'движение вдоль оси доступно и когда она направлена прямо в камеру');
assert.ok(chooseSpatialNeighbor(endOn,[endStart],'down',lookingAlong,1)===endStart,
  'обратное движение вдоль оси доступно при взгляде вдоль неё');
const roots=initialNodes.filter(node=>node.station.body===body && node.station.kind==='branch'
  && node.station.axis.stem!==undefined && node.row===node.station.rows[0]);
const logEnd=nodes.filter(node=>node.row>=node.station.rows.at(-1)-15);
const directions=['up','down','left','right'];
assert.ok(logEnd.some(node=>directions.some(direction=>
  roots.some(root=>chooseSpatialNeighbor(node,initialNodes,direction,camera,1)?.station.axis===root.station.axis))),
'от комля можно перейти к оси ствола');
assert.ok(roots.some(node=>directions.some(direction=>
  chooseSpatialNeighbor(node,initialNodes,direction,camera,1)?.station.log===log)),
'от оси ствола можно вернуться к комлю');
assert.ok(initialNodes.filter(node=>node.station.body && node.station.kind==='branch')
  .every(node=>pointAt(node.station.axis,node.point.s).r>=.05),'мелкая древесина не предлагается');
let pos;
for(const node of nodes) {
  for(let i=0;i<8;i++) {
    const candidate=node.point.world.clone().add(new THREE.Vector3(Math.cos(i*Math.PI/4)*.7,0,Math.sin(i*Math.PI/4)*.7));
    candidate.y=0;
    const nearest=initialNodes.reduce((best,n)=>n.point.world.distanceToSquared(candidate)<best.point.world.distanceToSquared(candidate)?n:best);
    if(nearest.station.log===log) {pos=candidate;break;}
  }
  if(pos) break;
}
assert.ok(pos,'найден подход к поверхности комля');
game.setEngineeringPose(pos, 0, 0);
get('eng-approach').onclick();
assert.ok(game.probe().saw?.log === log, 'инженерный подход приложил пилу к комлю');
game.press();
for (let i = 0; i < 12; i++) game.tick(now += 20, .02);
game.release();
assert.ok(game.probe().saw.depth > 0, 'комель начал пилиться');
const partial = game.probe().saw, depth = partial.depth, row = partial.kerf.row;
const savedLength = partial.barLength;
assert.ok(savedLength > 0 && !partial.kerf.through);
assert.ok(log.cutRows.has(row));
get('eng-back').onclick();
get('eng-approach').onclick();
assert.ok(game.probe().saw === partial, 'повторный подход возвращает пилу в незавершённый пропил');
assert.equal(game.probe().saw.depth, depth);
assert.equal(game.probe().saw.barLength, savedLength);
const lower=nodes.find(node=>node.row<row-15);
assert.ok(lower,'найден другой участок того же комля');
const countRow=(wood,j)=>wood.data.subarray(j*wood.n*wood.m,(j+1)*wood.n*wood.m).reduce((sum,value)=>sum+value,0);
const lowerBefore=countRow(log,lower.row);
game.clearEngineeringCut();
game.setEngineeringCut({...lower.point,tilt:0});
game.press();
for(let i=0;i<12;i++) game.tick(now+=20,.02);
game.release();
const lowerSaw=game.probe().saw, lowerRow=lowerSaw.kerf.row, lowerAfter=countRow(log,lowerRow);
assert.ok(lowerSaw.depth>0 && lowerAfter>0 && lowerAfter<lowerBefore,'в другом слое начат незавершённый пропил');
game.clearEngineeringCut();
game.setEngineeringCut({...first.point,logRow:row,tilt:0,resume:partial});
const beforeBodies = tree.world.bodies.length;
game.press();
for (let i = 0; i < 250 && game.probe().saw; i++) game.tick(now += 40, .04);
game.release();
assert.ok(game.probe().saw === null, 'комель распилен насквозь');
assert.ok(tree.world.bodies.length > beforeBodies, 'комель разделён на самостоятельные тела');
const piece = tree.world.bodies.find(item => item.voxels && item.voxels !== log);
assert.ok(piece?.voxels.group.children.length, 'отделённый комель содержит геометрию');
assert.ok(piece.voxels.skin === log.skin, 'текстуры взяты из исходного комля');
const movedRow=lowerRow+log.floor-piece.voxels.floor;
assert.ok(piece.voxels.cutRows.has(movedRow),'незавершённый пропил перешёл на отделённый комель');
assert.equal(countRow(piece.voxels,movedRow),lowerAfter,'повреждение сохранилось в геометрии отделённого комля');
assert.ok(spatialNodes(tree,game.engineeringAccessRange()).some(node=>node.station.log===piece.voxels && node.row===movedRow),
  'сохранённый пропил доступен для продолжения после разделения');
assert.ok(tree.world.bodies.some(item => item.limbs?.length), 'крона осталась на другом теле');
assert.equal(falls, 1, 'разделка не запускает повторную валку');
assertPlayerCamera();

bench.landed();
const live = tree.world.bodies.find(item => item.limbs?.length);
live.park();
tree.root.updateWorldMatrix(true, true);
const all = spatialNodes(tree, game.engineeringAccessRange());
const branches = all.filter(node => node.station.body === live && node.station.kind === 'branch');
for(const node of branches) {
  assert.equal(node.side,0,'у лежащей ветви точка только сверху');
  if(node.station.axis.stem===undefined) {
    assert.ok(Math.abs(node.point.s-node.station.first)<1e-8,'боковая ветвь пилится у основания');
    assert.equal(branches.filter(other=>other.station.part===node.station.part).length,1,
      'у каждой боковой ветви одна точка');
    const tangent=pointAt(node.station.axis,node.point.s).t;
    assert.ok(Math.abs(tangent.dot(node.point.radial))<1e-8,'рез поперёк оси ветви');
  } else {
    assert.ok(node.point.s-node.station.first>=.5-1e-8 && node.station.part.to-node.point.s>=.5-1e-8,
      'точки ствола отстоят от торцов не менее чем на 50 см');
  }
}
const fork = branches.find(node => node.side === 0 && node.station.axis.level === 1
  && node.point.s <= node.station.first + .15
  && node.station.limb.parts.some(part=>part.axis.parent===node.station.axis && part.axis.attach>node.point.s)
  && branches.some(parent => parent.side === 0 && parent.station.axis === node.station.axis.parent
    && Math.abs(parent.point.s-node.station.axis.attach) <= .51
    && parent.point.world.distanceTo(node.point.world)<1));
assert.ok(fork, 'на настоящем теле найдена крупная ветвь рядом с родительской осью');
assert.ok(fork.station.axis.points[0].r >= .05);
{
  const parent = branches.find(node => node.side === 0 && node.station.axis === fork.station.axis.parent
    && Math.abs(node.point.s-fork.station.axis.attach) <= .51
    && node.point.world.distanceTo(fork.point.world)<1);
  const directions = ['up', 'down', 'left', 'right'];
  assert.ok(directions.some(d => chooseSpatialNeighbor(fork, [parent], d, camera, 1) === parent),
    'с ветви можно перейти на родительскую ось');
  assert.ok(directions.some(d => chooseSpatialNeighbor(parent, [fork], d, camera, 1) === fork),
    'с родительской оси можно перейти на ветвь');
  const parents=branches.filter(node=>node.station.axis===fork.station.axis.parent
    && Math.abs(node.point.s-fork.station.axis.attach)<=.51);
  const children=branches.filter(node=>node.station.axis===fork.station.axis && node.point.s<=node.station.first+.3);
  assert.ok(parents.some(p=>directions.some(d=>chooseSpatialNeighbor(p,all,d,camera,1)?.station.axis===fork.station.axis)),
    'переход на ветвь доступен среди всех точек');
  assert.ok(children.some(c=>directions.some(d=>{
    const next=chooseSpatialNeighbor(c,all,d,camera,1);
    return next?.station.axis===fork.station.axis.parent;
  })),'переход с ветви на ствол доступен среди всех точек');
}

const oldS=fork.point.s+.2, oldSection=pointAt(fork.station.axis,oldS);
assert.ok(oldS<fork.station.part.to,'старый пропил помещается на ветви');
const oldRadial=oldSection.n.clone();
game.setEngineeringCut({...fork.point,s:oldS,radial:oldRadial,
  contact:oldSection.p.clone().addScaledVector(oldRadial,girth(fork.station.axis,oldSection,0)),tilt:0});
game.press();
for(let i=0;i<12;i++) game.tick(now+=20,.02);
game.release();
const oldCut=game.probe().saw;
assert.ok(oldCut.depth>0,'начат пропил вне основания');
game.clearEngineeringCut();
const withOldCut=spatialNodes(tree,game.engineeringAccessRange());
const baseNode=withOldCut.find(node=>node.station.part===fork.station.part && node.point.s===fork.point.s);
const oldNode=withOldCut.find(node=>node.station.part===fork.station.part && node.point.s===oldS);
assert.ok(baseNode && oldNode,'основание и начатый пропил остаются доступны');
assert.ok(directions.some(d=>chooseSpatialNeighbor(baseNode,[oldNode],d,camera,1)===oldNode),
  'к начатому пропилу можно перейти от основания');
game.setEngineeringCut({...oldNode.point,tilt:0});
assert.equal(game.probe().saw.kerf,oldCut.kerf,'старый пропил найден для продолжения');
game.clearEngineeringCut();

let approach;
for (const node of branches.filter(n => n.station.axis === fork.station.axis)) {
  for (let i=0;i<8;i++) {
    const position = node.point.world.clone().add(new THREE.Vector3(Math.cos(i*Math.PI/4)*.7,0,Math.sin(i*Math.PI/4)*.7));
    position.y=0;
    const eligible=withOldCut.filter(n=>Math.hypot(n.point.world.x-position.x,n.point.world.z-position.z)<1.76);
    const nearest=eligible.reduce((best,n)=>n.point.world.distanceToSquared(position)<best.point.world.distanceToSquared(position)?n:best);
    if(nearest.station.axis===fork.station.axis) {approach={position,node:nearest};break;}
  }
  if(approach) break;
}
assert.ok(approach, 'крупная ветвь достижима отдельно от ствола');
game.setEngineeringPose(approach.position, 0, 0);
bench.tick(.3);
assert.ok(game.probe().saw?.limb === approach.node.station.limb,'автоматический подход выбрал ветвь');
assert.ok(game.probe().saw.kerf.axis === fork.station.axis,'автоматический подход выбрал ось ветви');
game.clearEngineeringCut();
game.setEngineeringCut({...baseNode.point,tilt:0});
game.press();
for(let i=0;i<12;i++) game.tick(now+=20,.02);
game.release();
const branchCut=game.probe().saw, branchDepth=branchCut.depth;
assert.ok(branchDepth>0 && branchCut.limb.kerfs.includes(branchCut.kerf));
assert.ok(Math.abs(branchCut.kerf.normal.dot(pointAt(fork.station.axis,fork.point.s).t))>.999999,
  'плоскость пропила перпендикулярна оси ветви');
get('eng-back').onclick();get('eng-approach').onclick();
assert.ok(game.probe().saw === branchCut,'пропил ветви возобновляется');
assert.equal(branchCut.depth,branchDepth);

THREE.TextureLoader.prototype.loadAsync=async()=>new THREE.Texture();
const { groupedTreeCrown } = await import('./src/crown-study.js');
const sample=JSON.parse(gunzipSync(await readFile('assets/crown-study/samples/20-0.json.gz')));
const crown=await groupedTreeCrown(sample);
crown(study.limbs(),0);
const beforeBranchBodies=tree.world.bodies.length;
const oldLimb=branchCut.limb;
game.press();
for(let i=0;i<250 && game.probe().saw;i++) game.tick(now+=40,.04);
game.release();
assert.ok(game.probe().saw === null,'ветвь перепилена насквозь');
assert.ok(tree.world.bodies.length>beforeBranchBodies);
const pieceBranch=tree.world.bodies.find(item=>item.limb && item.limb!==oldLimb && item.limb.parts.some(p=>p.axis===fork.station.axis));
assert.ok(pieceBranch,'отделённая ветвь стала самостоятельным телом');
assert.ok(pieceBranch.limb.parts.some(part=>part.axis.parent===fork.station.axis),
  'ответвления сохранились на отделённой ветви');
assert.ok(pieceBranch.limb.meshes[0].geometry.index.count>0);
assert.ok(pieceBranch.limb.skin === oldLimb.skin,'кора и торцы сохранили материалы');
assert.ok(pieceBranch.limb.kerfs.includes(oldCut.kerf), 'незавершённый пропил остался на отделённой ветви');
crown(study.limbs(),1);
const placements=Map.groupBy(sample.placements,p=>p.axis);
for(const limb of [oldLimb,pieceBranch.limb]) {
  const expected=limb.parts.flatMap(part=>(placements.get(part.axis.id)??[])
    .filter(p=>p.s>part.from && p.s<=part.to));
  const art=limb.group.children.find(child=>child.isGroup && child.children.some(mesh=>mesh.isInstancedMesh));
  assert.equal(art?.children[0]?.count??0,expected.length,'побеги следуют за своими отделёнными осями');
  if(expected.length) assert.ok(art.children[0].material.map === crown.fallLeavesTexture);
}
assert.equal(falls,1,'разделение ветви не запускает валку или её камеру');
assertPlayerCamera();
const remaining = tree.world.bodies.find(item => item.limbs?.includes(oldLimb));
assert.ok(remaining?.lockOnSleep && pieceBranch.lockOnSleep, 'затронутые тела запущены на оседание');
function assertWalkThroughFragments() {
  for (const body of [remaining, pieceBranch]) {
    const cap = body.capsules.find(c => Math.hypot(c.A.x, c.A.z) > 2);
    assert.ok(cap, 'есть древесина вне зоны пня');
    assert.ok(game.canStand(tree.base.x + cap.A.x, tree.base.z + cap.A.z),
      'оседающие и улёгшиеся фрагменты не мешают игроку');
  }
}
assertWalkThroughFragments();
const pieceStart=pieceBranch.position.clone();
for (let i=0;i<1000 && (!remaining.asleep || !pieceBranch.asleep);i++) game.tick(now+=40,.04);
assert.ok(remaining.asleep && remaining.fixedPose && pieceBranch.asleep && pieceBranch.fixedPose,
  'оставшаяся древесина и отпил остановились и зафиксировались');
assert.ok(pieceBranch.position.y < pieceStart.y - .1
  && Math.min(...pieceBranch.capsules.map(c=>Math.min(c.A.y,c.B.y)-c.r))<.05,
  'отделённая ветвь упала к земле');
assert.ok(pieceBranch.limb.kerfs.includes(oldCut.kerf) && oldCut.kerf.mark.parent === pieceBranch.limb.group,
  'незавершённый пропил следует за отделённой ветвью');
assert.ok(spatialNodes(tree,game.engineeringAccessRange())
  .some(node=>node.station.limb===pieceBranch.limb && node.point.s===oldS),
  'точка незавершённого пропила следует за древесиной');
assertWalkThroughFragments();
const restingPosition=remaining.position.clone(), restingRotation=remaining.quaternion.clone();
for(let i=0;i<250;i++) game.tick(now+=40,.04);
assert.ok(remaining.asleep && remaining.position.equals(restingPosition) && remaining.quaternion.equals(restingRotation),
  'после остановки дерево не возобновляет вращение или дрожание');
const supportNode=spatialNodes(tree,game.engineeringAccessRange()).find(node=>
  node.station.body===remaining && node.station.axis?.level===1 && node.side===0);
assert.ok(supportNode, 'найдена другая доступная ветвь');
game.setEngineeringCut({...supportNode.point,tilt:0});
game.press();
for(let i=0;i<250 && game.probe().saw;i++) game.tick(now+=40,.04);
game.release();
assert.equal(game.probe().saw,null, 'следующая ветвь перепилена');
const resettling=tree.world.bodies.find(item=>item.upper===remaining.upper);
assert.ok(resettling && resettling!==remaining && resettling.lockOnSleep, 'следующий пропил заново запускает тело');
for(let i=0;i<1000 && !resettling.asleep;i++) game.tick(now+=40,.04);
assert.ok(resettling.asleep && resettling.fixedPose, 'повторное оседание завершилось');

await game.regrow(() => 29 / 2 ** 32);
bench.start();
const nextTree=game.probe().trees[0];
study.fell(new THREE.Vector3(1,0,0));
for(let i=0;i<180 && !nextTree.done;i++) game.tick(now+=40,.04);
assert.ok(nextTree.done);
bench.landed();
const whole=nextTree.world.bodies.find(item=>item.limbs?.length && item.logs?.length);
whole.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),.22));
whole.place();whole.fixedPose=true;whole.park();
nextTree.root.updateWorldMatrix(true,true);
const nestedNodes=spatialNodes(nextTree,game.engineeringAccessRange());
let nested;
for(const parent of whole.limbs) for(const child of whole.limbs) {
  let group=child.group.parent;
  while(group && group!==parent.group) group=group.parent;
  if(!group) continue;
  for(let axis=child.parts[0].axis;axis.parent;axis=axis.parent) {
    const candidates=nestedNodes.filter(node=>node.station.body===whole && node.station.limb===parent
      && node.station.axis===axis.parent && node.point.s<axis.attach).sort((a,b)=>b.point.s-a.point.s);
    if(candidates.length) {nested={parent,child,candidates};break;}
  }
  if(nested) break;
}
assert.ok(nested,'найдена действительно вложенная ветвь выше доступного пропила');
const nestedSample=JSON.parse(gunzipSync(await readFile('assets/crown-study/samples/20-2.json.gz')));
const nestedCrown=await groupedTreeCrown(nestedSample);
nestedCrown(study.limbs(),0);
nextTree.root.updateWorldMatrix(true,true);
const childFrame=nested.parent.group.matrixWorld.clone().invert().multiply(nested.child.group.matrixWorld);
const nestedCut=nested.candidates[0];
game.setEngineeringCut({...nestedCut.point,tilt:0});
game.press();
for(let i=0;i<250 && game.probe().saw;i++) game.tick(now+=40,.04);
game.release();
assert.ok(game.probe().saw === null,'ствол перед вложенной ветвью перепилен');
const carrying=nextTree.world.bodies.find(item=>item.limbs?.includes(nested.child));
assert.ok(carrying && carrying!==whole,'вложенная ветвь перешла на отделённое тело');
const carrier=carrying.limbs.find(limb=>limb!==nested.child && limb.parts.some(part=>part.axis===nestedCut.station.axis));
assert.ok(carrier);
nextTree.root.updateWorldMatrix(true,true);
const carriedFrame=carrier.group.matrixWorld.clone().invert().multiply(nested.child.group.matrixWorld);
assert.ok(childFrame.elements.every((value,index)=>Math.abs(value-carriedFrame.elements[index])<1e-6),
  'вложенная ветвь сохраняет положение относительно отделённой древесины');
nestedCrown(study.limbs(),1);
assert.ok(study.limbs().includes(nested.child),'художественная крона продолжает видеть вложенную ветвь');
const nestedPlacements=Map.groupBy(nestedSample.placements,p=>p.axis);
const expectedNested=nested.child.parts.flatMap(part=>(nestedPlacements.get(part.axis.id)??[])
  .filter(p=>p.s>part.from && p.s<=part.to));
const nestedArt=nested.child.group.children.find(child=>child.isGroup && child.children.some(mesh=>mesh.isInstancedMesh));
assert.ok(expectedNested.length>0,'вложенная ветвь содержит художественные побеги');
assert.equal(nestedArt?.children[0]?.count,expectedNested.length);
assert.ok(nestedArt.children[0].material.map===nestedCrown.fallLeavesTexture);
assert.equal(falls,2,'повторного запуска валки при разделке не было');
assertPlayerCamera();
for(let i=0;i<1000 && nextTree.world.bodies.some(b=>b.settlingGroup);i++) game.tick(now+=40,.04);
assert.ok(!nextTree.world.bodies.some(b=>b.settlingGroup), 'вложенные части закончили совместное оседание');

const stumpNodes=spatialNodes(nextTree,game.engineeringAccessRange());
let stumpPosition;
for(const node of stumpNodes.filter(n=>n.station.kind==='trunk')) {
  for(let i=0;i<8;i++) {
    const position=node.point.world.clone().add(new THREE.Vector3(Math.cos(i*Math.PI/4)*.7,0,Math.sin(i*Math.PI/4)*.7));
    position.y=0;
    const nearest=stumpNodes.reduce((best,n)=>n.point.world.distanceToSquared(position)<best.point.world.distanceToSquared(position)?n:best);
    if(nearest.station.kind==='trunk') {stumpPosition=position;break;}
  }
  if(stumpPosition) break;
}
assert.ok(stumpPosition,'у пня осталась доступная точка');
game.setEngineeringPose(stumpPosition,0,0);
get('eng-approach').onclick();
assert.ok(game.probe().saw && !game.probe().saw.kerf,'пень использует прежний рез стоящего ствола');
const stumpVersion=nextTree.voxels.version;
const existing = new Set(nextTree.world.bodies);
const stumpCut = game.probe().saw;
const push = new THREE.Vector3(0,1,0).applyQuaternion(stumpCut.q).setY(0).normalize();
const offcut = () => nextTree.world.bodies.find(b => !existing.has(b) && b.voxels);
game.press();
for(let i=0;i<12;i++) game.tick(now+=20,.02);
game.release();
assert.ok(nextTree.voxels.version>stumpVersion,'пень по-прежнему пилится');
assert.ok(!offcut(), 'недопил остаётся на пне');
bench.tick(.02);
assert.equal(get('engineering-stand').dataset.phase,'work');
game.press();
for(let i=0;i<400 && !offcut();i++) game.tick(now+=20,.02);
game.release();
const detached = offcut();
assert.ok(detached, 'верх пня отделился');
bench.tick(.02);
assert.equal(get('engineering-stand').dataset.phase,'survey','после отделения верхушки пня возвращаемся к ходьбе');
assert.ok(!game.probe().saw);
assert.ok(!spatialNodes(nextTree,game.engineeringAccessRange()).some(n=>n.station.kind==='trunk'),'у основания нет точек в воздухе');
const start = detached.position.clone();
for(let i=0;i<250 && !detached.asleep;i++) game.tick(now+=20,.02);
assert.ok(detached.position.y < start.y, 'отпил сошёл с пня');
assert.ok(detached.position.clone().sub(start).dot(push)>.2,'отпил соскользнул вперёд');
assert.ok(detached.asleep, 'отпил остановился');
assert.equal(falls,2);

await game.regrow(() => 27 / 2 ** 32);
bench.start();
const supportTree=game.probe().trees[0], v=(x,y,z)=>new THREE.Vector3(x,y,z);
const testStem=makeAxis([v(0,0,0),v(0,2.6,0)],()=>.1,{});
testStem.stem=0;
function testBranch(s,length,up=false) {
  const start=pointAt(testStem,s).p;
  return makeAxis([start,start.clone().add(v(up?-length:length,up?0:-length*.6,0))],()=>.1,
    {parent:testStem,attach:s,level:1});
}
const testLeft=testBranch(.3,.8), testRight=testBranch(2.3,.8),
  testMiddle=testBranch(1.65,.6), testTop=testBranch(1.3,.3,true);
const feet=[testLeft,testRight,testMiddle].flatMap(parent=>[-1,1].map(sign=>{
  const s=parent.len-.01, start=pointAt(parent,s).p;
  return makeAxis([start,start.clone().add(v(0,0,sign*.4))],()=>.08,{parent,attach:s,level:2});
}));
const testLimb=new Limb([testStem,testLeft,testRight,testMiddle,testTop,...feet].map(axis=>({axis,from:0,to:axis.len})),
  [],{skin:supportTree.stems[0].crown.skin,cloud:v(0,0,0),zone:-100,legacyLeaves:false}).dress();
const com=testLimb.weight.com, turn=new THREE.Quaternion().setFromAxisAngle(v(0,0,1),-Math.PI/2);
const supportObject=new THREE.Group(), supportUpper=new THREE.Group();
supportUpper.position.copy(com).negate();
supportUpper.add(testLimb.group);supportObject.add(supportUpper);supportTree.root.add(supportObject);
const supportBody=new Body(supportObject,{
  mass:testLimb.weight.mass,inertia:testLimb.weight.inertia,
  position:v(30,.9,0).add(com.clone().applyQuaternion(turn)),quaternion:turn,
  capsules:testLimb.shape.map(c=>({a:c.a.clone().sub(com),b:c.b.clone().sub(com),r:c.r,src:{limb:testLimb,capsule:c}})),
});
Object.assign(supportBody,{upper:supportUpper,limbs:[testLimb],logs:[],fallBranch:true,fixedPose:true});
supportTree.world.add(supportBody);supportBody.park();
function cutTestBranch(axis) {
  const before=testLimb.group.localToWorld(v(0,1.3,0)), point=pointAt(axis,.25), radial=point.n.clone();
  game.setEngineeringCut({kind:'branch',limb:testLimb,axis,s:.25,
    contact:point.p.clone().addScaledVector(radial,point.r),radial,tilt:0});
  const length = game.probe().saw.barLength;
  assert.ok(length > 0 && length < .4, "для тонкой ветви нужна короткая шина");
  game.press();
  for(let i=0;i<500 && game.probe().saw;i++) game.tick(now+=40,.04);
  game.release();
  assert.equal(game.probe().saw,null,'ветвь перепилена настоящей пилой');
  const current=supportTree.world.bodies.find(b=>b.limbs?.includes(testLimb));
  assert.ok(current?.lockOnSleep,'оставшаяся древесина запущена на оседание');
  for(let i=0;i<1000 && !current.asleep;i++) game.tick(now+=40,.04);
  assert.ok(current.asleep && current.fixedPose,'все части пропила остановились');
  const after=testLimb.group.localToWorld(v(0,1.3,0));
  return {distance:after.distanceTo(before),height:after.y};
}
const topResult=cutTestBranch(testTop);
assert.ok(topResult.distance<.01,'удаление неопорной ветви не сдвигает устойчивое дерево');
const rightResult=cutTestBranch(testRight);
assert.ok(rightResult.height<topResult.height-.05,'после первого опорного пропила дерево осело');
const middleResult=cutTestBranch(testMiddle);
assert.ok(middleResult.height<rightResult.height-.05,'после второго опорного пропила дерево осело ниже');
assert.equal(falls,2,'последовательная разделка не запускает повторную валку');
console.log('Наклонённый комель и крупная ветвь: подход, развилка, возобновление, разделение и листва проверены.');

// Те же клёны с прямым попаданием в ствол и с касанием только кроны.
async function testCrownBrush(z) {
  plots.push({ x: 6, z, r: .20, seed: 27 });
  await game.regrow(() => 27 / 2 ** 32);
  game.setEngineeringPose({x:0,z:2},0,0);
  game.tick(now+=40,.04);
  const [source, neighbour] = game.probe().trees;
  const bend = neighbour.stems[0].bend, rest = bend.quaternion.clone();
  study.fell(new THREE.Vector3(1, 0, 0));
  const heading = source.fall.u.clone();
  let pushes = 0, last, peak = 0, leaves = 0;
  for (let i = 0; i < 180; i++) {
    game.tick(now += 40, .04);
    if (neighbour.shake && neighbour.shake !== last) pushes++;
    last = neighbour.shake;
    peak = Math.max(peak, rest.angleTo(bend.quaternion));
    if (!source.done) leaves = Math.max(leaves, scene.children.filter(o => o.name === 'maple-first-leaves' && o.visible).length);
  }
  assert.ok(source.done && !neighbour.top, 'сосед остаётся на корню');
  assert.equal(pushes, 1);
  assert.ok(peak > 0.01 && rest.angleTo(bend.quaternion) < 1e-6, 'покачивание затухло');
  assert.ok(leaves >= 3, 'листья летят до удара о землю');
  assert.equal(neighbour.world.bodies.length, z === 0 ? 1 : 0);
  if (z === 0) assert.ok(Math.abs(heading.z) > 0);
  else assert.ok(heading.equals(new THREE.Vector3(1, 0, 0)));
  plots.pop();
}
await testCrownBrush(0);
await testCrownBrush(4);

// Два ствола клёна 20-2 расходятся в пределах одной сетки комля.
{
  await game.regrow(() => 29 / 2 ** 32);
  bench.start();
  const tree = game.probe().trees[0];
  study.fell(new THREE.Vector3(1,0,0));
  for(let i=0;i<180 && !tree.done;i++) game.tick(now+=40,.04);
  bench.landed();
  const log = tree.world.bodies.find(b=>b.logs?.length).logs[0];
  const nodes = () => spatialNodes(tree,game.engineeringAccessRange()).filter(n=>n.station.log===log);
  const row = Math.max(...nodes().map(n=>n.row));
  const pair = nodes().filter(n=>n.row===row);
  assert.deepEqual(pair.map(n=>n.station.stemIndex).sort(),[0,1]);
  const { woodLengths } = await import('./src/engineering-length.js');
  const first = pair.find(n=>n.station.stemIndex===0);
  game.setEngineeringCut({...first.point,tilt:0});
  const saved = game.probe().saw;
  game.press();
  for(let i=0;i<10;i++) game.tick(now+=20,.02);
  game.release();
  assert.ok(saved.depth>0 && !saved.separated);
  game.clearEngineeringCut();
  for (const stem of [1,0]) {
    const node = nodes().find(n=>n.row===row && n.station.stemIndex===stem);
    assert.ok(node);
    const [,tip] = woodLengths(node.station,row);
    assert.ok(tip.cm>0 && !tip.ends);
    const before = log.data.slice();
    game.setEngineeringCut({...node.point,tilt:0,resume:stem===0?saved:undefined});
    const cut = game.probe().saw;
    if (stem===0) assert.equal(cut,saved);
    assert.ok(cut.barLength < .5);
    game.press();
    for(let i=0;i<400 && !cut.separated;i++) game.tick(now+=20,.02);
    game.release();
    assert.ok(cut.separated && cut.depth < .4);
    const tipBody = tree.world.bodies.find(b=>b.limbs?.includes(tree.stems[stem].crown));
    assert.ok(tipBody.logs.length && !tipBody.logs.includes(log));
    assert.ok(tipBody.limbs.every(l=>l.stem===stem));
    if (stem===1) {
      for(let j=row;j<log.ny;j++) for(let k=0;k<log.m;k++) for(let i=0;i<log.n;i++) {
        const id=(j*log.m+k)*log.n+i;
        if(before[id] && log.shape.of(log.x(i),(log.floor+j+.5)*VOXEL,log.z(k))===0)
          assert.ok(log.data[id], 'соседний ствол остался целым');
      }
    }
    game.clearEngineeringCut();
  }
}
