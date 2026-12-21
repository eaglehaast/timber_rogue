import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAxis } from './src/axis.js';

globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({matches:true});
globalThis.document = {createElementNS:()=>({addEventListener(){}})};
const { classifyLimbBody, dragBranch, PICK_RANGE } = await import('./src/wood-handling.js');
const { createWoodyard } = await import('./src/campfire.js');
const v = (z=0) => new THREE.Vector3(0,0,z);
function limb(level,length) {
  const axis = makeAxis([v(),v(length)],()=>.1,{level});
  if (!level) axis.stem = 0;
  const group = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
  group.add(mesh);
  return {group, parts:[{axis,from:0,to:length}], weight:{mass:60,com:v()}, meshes:[mesh], cards:[]};
}
const object = new THREE.Group(), limbs = [limb(0,2),limb(1,4)];
object.add(...limbs.map(l=>l.group));
const body = {object, limbs, invMass:1/120, reach:3, position:object.position, quaternion:object.quaternion,
  capsules:[{a:v(-1),b:v(1),r:.1}], place(){}};
assert.ok(classifyLimbBody({...body,logs:[{}]}).wood.tooHeavy);
assert.ok(classifyLimbBody(body).wood.canDrag);
assert.equal(body.wood.mass,120);
assert.ok(!body.wood.fitsPile);
const log = classifyLimbBody({limb:limb(0,1)});
assert.ok(log.wood.canRoll);
assert.equal(log.wood.holdDist,body.wood.holdDist);
for(let i=0;i<60;i++) dragBranch(body,{root:{position:v()},height:()=>0},v(),v(1),1/30);
assert.ok(body.position.z>3 && body.position.distanceTo(new THREE.Vector3(0,1.6,0))<PICK_RANGE);
const yard=createWoodyard({scene:new THREE.Scene(),withFence:false,withPaving:false});
yard.acceptDroppedBody(body,'embers');
for(let i=0;i<200;i++)yard.tick(.05);
assert.equal(object.parent,null);
