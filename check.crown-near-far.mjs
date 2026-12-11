import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeGroupedMaterials } from './src/crown-study.js';

const folded = new THREE.MeshLambertMaterial();
folded.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\ntransformed.x += .025 * uv.y * sin(studyTime*1.5 + position.y + position.z*.6);');
};
const selectModel = shader => { shader.vertexShader = 'attribute float shootModel;\n' + shader.vertexShader; };
const { near, far } = makeGroupedMaterials(folded, selectModel);
const compile = material => {
  const shader = { uniforms: {}, vertexShader: 'void main() {\n#include <beginnormal_vertex>\n#include <begin_vertex>\n}' };
  material.onBeforeCompile(shader);
  return shader.vertexShader;
};

for (const kind of ['material', 'depth']) {
  const closeShader = compile(near[kind]), farShader = compile(far[kind]);
  assert.match(closeShader, /shootModel/);
  assert.doesNotMatch(closeShader, /bendPivot|swayArm|bendWeight/);
  assert.match(farShader, /bendPivot/);
  assert.match(farShader, /bendWeight \* gust\(swayBase\) \* windMax \/ swayArm/);
  assert.notEqual(near[kind].customProgramCacheKey(), far[kind].customProgramCacheKey());
}
assert.match(compile(near.material), /transformed\.x \+= \.025/);
assert.match(compile(far.material), /transformed = bendPivot \+ bendTurn/);
console.log('Ближние побеги используют сгиб дерева, дальние — собственный сгиб; тени разделены.');
