import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';


const requests = [];
class ImageMock {
  addEventListener() {}
  removeEventListener() {}
  set src(value) { requests.push(value); }
}
globalThis.document = { createElementNS: () => new ImageMock() };
globalThis.location = { search: '?stand=engineering' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async path => ({ json: async () => JSON.parse(await readFile(path, 'utf8')) });
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true });

const { createWoodyard, DROP_PAD, FIRE_POS, PAD_AT } = await import('./src/campfire.js');
const {dropMarks} = await import('./src/drop-marks.js');
document.createElement = () => ({getContext() {
  return new Proxy({canvas:this}, {get:(ctx,key)=>ctx[key] ?? (()=>{})});
}});
globalThis.Path2D = class {};
const yard = createWoodyard({scene:new THREE.Scene(), origin:new THREE.Vector3(13,0,1),
  yaw:-Math.PI/2, withFence:false, withPaving:false});
const update = dropMarks(yard);
const marks = yard.root.children.at(-1);
const camera = new THREE.PerspectiveCamera();
const show = (x,z,fitsPile=true) => update({
  worldPos:yard.root.localToWorld(new THREE.Vector3(x,0,z)), body:{wood:{fitsPile}}
}, camera);
assert.ok(!marks.visible);
show(PAD_AT.x, PAD_AT.z + DROP_PAD.z + .01);
assert.ok(marks.visible);
const [pad, pilePin, fire, firePin] = marks.children;
const pileIcon = pilePin.material.map, flame = firePin.material.map;
assert.notEqual(pileIcon, flame);
show(PAD_AT.x, PAD_AT.z + DROP_PAD.z - .01);
assert.equal(pad.material.opacity, 1);
assert.notEqual(pilePin.material.map, pileIcon);
show(PAD_AT.x, PAD_AT.z, false);
const burn = pilePin.material.map;
show(FIRE_POS.x, FIRE_POS.z, false);
assert.equal(fire.material.opacity, 1);
assert.ok(pad.material.opacity < 1);
assert.equal(firePin.material.map, burn);
assert.equal(pilePin.material.map, flame);
update(null,camera);
assert.ok(!marks.visible);
