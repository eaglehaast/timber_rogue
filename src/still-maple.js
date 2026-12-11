import * as THREE from 'three';
import { windUniforms, GUST_GLSL } from './wind.js';

// Нетронутая крона издали: кора дерева склеена из сеток его веток, листва — общей сеткой дальних деревьев.
// При приближении общая листва и кора склейки убираются, а ветви снова рисуются отдельно для пиления и ломки.
// Крона качается на сгибе ствола так же, как в stand (main.js), но в вершинном шейдере: угол — порыв в
// основании дерева (gust), делённый на плечо arm (высота центра тяжести над сгибом). У каждой вершины
// кроны в атрибуте pivot — сгиб её ствола (w = 1); у нижних ветвей w = 0, они стоят.
// Тень склейки не качается: кора её отбрасывает, а дальняя листва только принимает.

// crowns — по стволу: { pivot: Vector3 (сгиб в осях дерева), limbs }, lows — нижние ветви. Сетки веток —
// в осях дерева (корня), как их и рисуют группы веток в покое.
export function stillGeometry(crowns, lows) {
  const pieces = [
    ...crowns.flatMap(({ pivot, limbs }) => limbs.map((limb) => ({ limb, pivot, w: 1 }))),
    ...lows.map((limb) => ({ limb, pivot: new THREE.Vector3(), w: 0 })),
  ];
  const bark = glue(pieces.map(({ limb, pivot, w }) => ({ geometry: limb.meshes[0].geometry, pivot, w, bark: true })));
  const leaves = glue(pieces.map(({ limb, pivot, w }) => ({ geometry: limb.meshes[1].geometry, pivot, w, bark: false })));
  return [bark, leaves];
}

export function glueMaple(bark, base, arm, material) {
  const sway = { swayBase: { value: new THREE.Vector2(base.x, base.z) }, swayArm: { value: arm } };
  const barkMesh = new THREE.Mesh(bark, swaying(copyMaterial(material), sway, false));
  barkMesh.castShadow = barkMesh.receiveShadow = true;
  return barkMesh;
}

export function mergeStillLeaves(entries, material) {
  if (!entries.length) throw new Error('mergeStillLeaves: нужен хотя бы один дальний клён');
  const names = Object.keys(entries[0].geometry.attributes);
  if (!names.includes('pivot')) throw new Error('mergeStillLeaves: у листвы нет атрибута pivot');
  const vertices = entries.reduce((sum, entry) => sum + entry.geometry.attributes.position.count, 0);
  const indices = entries.reduce((sum, entry) => sum + entry.geometry.index.count, 0);
  const attributes = Object.fromEntries(names.map((name) => {
    const first = entries[0].geometry.attributes[name];
    return [name, { size: first.itemSize, array: new Float32Array(vertices * first.itemSize) }];
  }));
  const swayBase = new Float32Array(vertices * 2), swayArm = new Float32Array(vertices);
  const index = new Uint32Array(indices);
  let vertex = 0, indexOffset = 0;
  for (const [tree, entry] of entries.entries()) {
    const { geometry, base, arm } = entry;
    for (const name of names) {
      const source = geometry.attributes[name], target = attributes[name];
      if (!source || source.itemSize !== target.size || source.isInterleavedBufferAttribute) {
        throw new Error(`mergeStillLeaves: у клёна ${tree} атрибут ${name} отличается от первого`);
      }
      const values = source.array;
      if (name === 'position' || name === 'pivot') {
        const size = source.itemSize;
        const xyz = name === 'position' ? 3 : 4;
        for (let i = 0; i < source.count; i++) {
          const at = i * size;
          target.array.set(values.subarray(at, at + size), (vertex + i) * size);
          target.array[ (vertex + i) * size] += base.x;
          target.array[ (vertex + i) * size + 1] += base.y;
          target.array[ (vertex + i) * size + 2] += base.z;
          if (size !== xyz) throw new Error(`mergeStillLeaves: у атрибута ${name} неожиданный размер ${size}`);
        }
      } else {
        target.array.set(values.subarray(0, source.count * source.itemSize), vertex * source.itemSize);
      }
    }
    swayBase.fill(base.x, vertex * 2, (vertex + geometry.attributes.position.count) * 2);
    for (let i = 0; i < geometry.attributes.position.count; i++) {
      swayBase[(vertex + i) * 2 + 1] = base.z;
      swayArm[vertex + i] = arm;
    }
    for (let i = 0; i < geometry.index.count; i++) index[indexOffset + i] = geometry.index.array[i] + vertex;
    vertex += geometry.attributes.position.count;
    indexOffset += geometry.index.count;
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes))
    geometry.setAttribute(name, new THREE.BufferAttribute(attribute.array, attribute.size));
  geometry.setAttribute('swayBase', new THREE.BufferAttribute(swayBase, 2));
  geometry.setAttribute('swayArm', new THREE.BufferAttribute(swayArm, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  const leaves = new THREE.Mesh(geometry, swaying(copyMaterial(material), {}, true, true));
  leaves.name = 'maple-far-leaves';
  leaves.castShadow = false;
  leaves.receiveShadow = true;
  return leaves;
}

function copyMaterial(material) {
  const copy = material.clone();
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  return copy;
}

// Сетки одного вида в одну. У коры берём только саму кору (первую группу): торцы у нетронутых веток —
// только на стыках кроны с её отломными ветвями (art-fall.js), внутри коры, их не видно.
function glue(list) {
  const names = Object.keys(list[0].geometry.attributes);
  const ranges = list.map(({ geometry }) => {
    const index = geometry.index.array;
    const g = geometry.groups[0];
    return { index, start: g ? g.start : 0, count: g ? g.count : index.length };
  });
  const verts = list.reduce((n, { geometry }) => n + geometry.attributes.position.count, 0);
  const count = ranges.reduce((n, r) => n + r.count, 0);
  const attributes = Object.fromEntries(names.map((name) => {
    const size = list[0].geometry.attributes[name].itemSize;
    return [name, { size, array: new Float32Array(verts * size) }];
  }));
  const pivot = new Float32Array(verts * 4), index = new Uint32Array(count);
  let v = 0, i = 0;
  list.forEach(({ geometry, pivot: p, w }, n) => {
    for (const name of names) {
      const from = geometry.attributes[name];
      if (!from || from.itemSize !== attributes[name].size || from.isInterleavedBufferAttribute) {
        throw new Error(`glueMaple: у сетки ${n} атрибут ${name} не такой, как у первой`);
      }
      attributes[name].array.set(from.array.subarray(0, from.count * from.itemSize), v * from.itemSize);
    }
    const k = geometry.attributes.position.count;
    for (let q = 0; q < k; q++) pivot.set([p.x, p.y, p.z, w], (v + q) * 4);
    const { index: from, start, count: c } = ranges[n];
    for (let q = 0; q < c; q++) index[i++] = from[start + q] + v;
    v += k;
  });
  const geometry = new THREE.BufferGeometry();
  for (const name of names) geometry.setAttribute(name, new THREE.BufferAttribute(attributes[name].array, attributes[name].size));
  geometry.setAttribute('pivot', new THREE.BufferAttribute(pivot, 4));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

// Поворот вокруг оси UP × направление ветра (как setFromAxisAngle в stand) по формуле Родрига.
const SWAY_GLSL = (perVertex) => `
  attribute vec4 pivot;
  ${perVertex ? 'attribute vec2 swayBase;\n  attribute float swayArm;' : 'uniform vec2 swayBase;\n  uniform float swayArm;'}
  vec3 swayTurn(vec3 v) {
    float a = pivot.w * gust(swayBase) * windMax / swayArm;
    vec3 k = vec3(windDir.y, 0.0, -windDir.x);
    return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a));
  }`;

function swaying(material, sway, hasGust, perVertex = false) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, windUniforms, sway);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${hasGust ? '' : GUST_GLSL}
        ${SWAY_GLSL(perVertex)}
        void main() {`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = swayTurn(objectNormal);`)
      .replace('#include <project_vertex>', `transformed = pivot.xyz + swayTurn(transformed - pivot.xyz);
        #include <project_vertex>`);
  };
  material.customProgramCacheKey = () => `${key()}-still${perVertex ? '-merged' : ''}`;
  return material;
}
