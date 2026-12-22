import {treeCounts} from './src/yard-panel.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location={search:'?stand=engineering&ui=mobile'};
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const {formatTreeTilt,remainingStrength}=await import('./src/engineering-bench.js');
const {strengthDisplay}=await import('./src/mobile-saw.js');

assert.equal(formatTreeTilt(0),'0°');
assert.equal(formatTreeTilt(THREE.MathUtils.degToRad(12)),'12°');

const intact={
  standing:1,
  stems:[{}],
  voxels:{cutHigh:-1},
  lean:null,
  sec:null,
};
assert.deepEqual(remainingStrength(intact),{percent:100,color:'green'});
assert.deepEqual(strengthDisplay(remainingStrength(intact)),{label:'100%',width:'100%'});
assert.equal(remainingStrength({...intact,voxels:{cutHigh:0}}),null);
assert.equal(remainingStrength({...intact,standing:0}),null);
assert.deepEqual(strengthDisplay(null),{label:'—',width:'0%'});

assert.deepEqual(treeCounts([{standing:3},{standing:1},{standing:1,done:true},{standing:0}]),[2,2]);
console.log('Наклон и прочность в HUD проверены.');
