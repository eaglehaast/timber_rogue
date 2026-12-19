import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as T from 'three';
import { forkWindow } from './src/engineering-fork.js';

globalThis.location = {search:''};
T.TextureLoader.prototype.load = () => new T.Texture();
const { decodeMaple, mapleZone } = await import('./src/maple-library.js');
const { TrunkVoxels } = await import('./src/trunk.js');
const { crownEnvelope, fallPlan, drawPlan } = await import('./src/engineering-drawing.js');
const bytes = gunzipSync(await readFile('assets/maples/30-0-engineering.bin.gz'));
const {shape} = decodeMaple(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
const y = 1.85;
assert.ok(shape.fork < y);

// Одним проходом перекрываем всю развилку. Соседняя половина должна остаться целой.
for (const stemMask of [1,2]) {
  const wood = new TrunkVoxels(shape, mapleZone, []);
  const result = wood.carveSweep({
    origin:new T.Vector3(0,y,0), along:new T.Vector3(1,0,0),
    normal:new T.Vector3(0,1,0), side:new T.Vector3(0,0,1), stemMask,
  }, -2, 2, 4);
  assert.ok(result.volume > 0);
  assert.ok(wood.removed.every(id => wood.owner[id] === stemMask));
  assert.equal(wood.cutStems(3), stemMask);
}

const stems = [-1,1].map(x => {
  const p = new T.Vector3(x*2,12,1);
  const axis = {points:[{s:1,p}]};
  return {com:p.clone(), crown:{parts:[{axis,from:0,to:1}]}, lows:[]};
});
const tree = {shape,stems,base:new T.Vector3(),body:3,standing:3,voxels:{cutHigh:-1},
  sway:new T.Vector3(),com:new T.Vector3(0,6,1)};
const envelope = crownEnvelope(tree);
const paired = fallPlan(tree,envelope,{stemIndex:0,stemMask:0},1);
assert.deepEqual(paired.tips.map(p=>p.toArray()),[[-2,0,11],[2,0,11]]);
assert.equal(paired.other,undefined);
const separate = fallPlan(tree,envelope,{stemIndex:1,stemMask:2},y);
assert.ok(separate.dir.x>0 && separate.other.dir.x<0);
const arcs = [];
const g = new Proxy({arc:(...args)=>arcs.push(args)}, {get:(g,k)=>g[k]??(()=>{})});
drawPlan(g,tree,envelope,separate,{pos:new T.Vector3(1,0,0)},[],[tree],true);
assert.equal(arcs.filter(a=>a[2]>20).length,2);
tree.standing=tree.body=1;
const single = fallPlan(tree,crownEnvelope(tree),null,0);
assert.ok(!single.tips && !single.other);

// Оба материала используют одну область просвета. Уход от дерева отключает её.
const bark = new T.MeshLambertMaterial(), end = new T.MeshLambertMaterial();
const focus = forkWindow([bark,end],shape.stems,tree.base);
const shaders = [bark,end].map(material=>{
  const shader={...T.ShaderLib.lambert, uniforms:{}};
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/forkDivider/);
  return shader.uniforms;
});
focus({stemIndex:0, y, world:shape.stems[0].center(y).setY(y)});
assert.equal(shaders[0].forkFocus.value.w,1);
assert.equal(shaders[0].forkFocus.value,shaders[1].forkFocus.value);
const side = i => new T.Vector4().copy(shape.stems[i].center(y).setY(y)).setW(1).dot(shaders[0].forkDivider.value);
assert.ok(side(0)<0 && side(1)>0);
focus(null);
assert.equal(shaders[1].forkFocus.value.w,0);
console.log('Две макушки, выбор ствола, раздельные секторы, просвет и снятие подсветки проверены.');
