import * as THREE from 'three';
import { texture as sized } from './device.js';

// Поверхности из бесшовных фотографий: кора, трава. Картинки ложатся плиткой в мировом масштабе.
const loader = new THREE.TextureLoader();
export const tiles = (files) => files.map((file) => {
  const texture = loader.load(sized(file));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
});

// Фотографическая текстура в игре слишком резкая и пёстрая: мелкая контрастная рябь мерцает и укачивает,
// а повтор плитки бросается в глаза. Поэтому фактуру смягчаем к среднему цвету картинки (его даёт
// самый мелкий мип-уровень), гасим насыщенность и кладём поверх крупные пятна тона — плавный шум
// по координатам текстуры двух размеров, scales — сколько ячеек шума на плитку. Пятна нигде
// не повторяются и разбивают плитку.
// cells = [столбцов, строк] — картинка не одна плитка, а набор плиток с общими краями: каждая клетка
// поверхности берёт из набора свою плитку по хешу номера клетки, так что узор не повторяется.
// blend = { map, scale, groups, cells } — вторая картинка, её плитки поделены на группы подряд (groups — сколько
// плиток в каждой), сетка плиток — cells, если не та же, что у map. Атрибут blend геометрии ведёт вершину по ступеням: 0 — плитки первой
// группы, 1 — второй, …, groups.length — первая картинка map; между ступенями — смесь соседних.
// Координаты второй картинки — координаты map, умноженные на scale.
export function soften(material, { contrast, saturation, scales: [a, b], low, high, cells, blend }) {
  const vec3 = (c) => `vec3(${c.map((v) => v.toFixed(2)).join(', ')})`;
  const count = cells ? cells[0] * cells[1] : 1;
  // Номер плитки скачет на краю клетки, поэтому мип-уровень берём по производным непрерывных координат.
  // Плитку берём из [first, first + n) по хешу номера клетки. Плитки нумеруются, как лежат в картинке: слева
  // направо и сверху вниз, — а v в текстуре растёт снизу, поэтому ряд считаем от верха.
  const tile = cells ? `
    vec4 softTile(sampler2D image, vec2 uv, float first, float n, vec2 N) {
      float k = first + floor(softHash(floor(uv)) * n);
      // Не ближе полутекселя (на своём мип-уровне) к краю клетки: иначе сглаживание подмешивает соседнюю плитку
      // атласа, и на стыках клеток тонкая линия.
      vec2 texels = vec2(textureSize(image, 0)) / N, step = max(abs(dFdx(uv)), abs(dFdy(uv))) * texels;
      vec2 edge = min(vec2(0.25), 0.5 * exp2(max(0.0, log2(max(step.x, step.y)))) / texels);
      vec2 at = (vec2(mod(k, N.x), N.y - 1.0 - floor(k / N.x)) + clamp(fract(uv), edge, 1.0 - edge)) / N;
      return textureGrad(image, at, dFdx(uv) / N, dFdy(uv) / N);
    }` : `
    vec4 softTile(sampler2D image, vec2 uv, float first, float n, vec2 N) { return texture2D(image, uv); }`;
  const grid = (c) => (c ? `vec2(${c.map((v) => v.toFixed(1)).join(', ')})` : 'vec2(1.0)');
  const own = `softTile(map, vMapUv, 0.0, ${count.toFixed(1)}, ${grid(cells)})`;
  const second = blend ? `vMapUv * vec2(${blend.scale.map((v) => v.toFixed(3)).join(', ')})` : '';
  const steps = blend ? blend.groups.map((n, i) => {
    const first = blend.groups.slice(0, i).reduce((x, y) => x + y, 0);
    const tex = `softTile(blendMap, ${second}, ${first.toFixed(1)}, ${n.toFixed(1)}, ${grid(blend.cells ?? cells)})`;
    return i ? `c = mix(c, ${tex}, softStep(${(i - 1).toFixed(1)}));` : `vec4 c = ${tex};`;
  }).join('\n      ') : '';
  const pick = blend ? `
    float softStep(float i) { return clamp(vBlend - i, 0.0, 1.0); }
    vec4 softPick() {
      ${steps}
      return mix(c, ${own}, softStep(${(blend.groups.length - 1).toFixed(1)}));
    }` : '';
  const last = blend ? `softStep(${(blend.groups.length - 1).toFixed(1)})` : '';
  const mean = blend ? `mix(textureLod(blendMap, ${second}, 12.0), textureLod(map, vMapUv, 12.0), ${last})` : 'textureLod(map, vMapUv, 12.0)';
  const sample = THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', blend ? 'softPick()' : own);
  material.onBeforeCompile = (shader) => {
    if (blend) {
      shader.uniforms.blendMap = { value: blend.map };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float blend;\nvarying float vBlend;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlend = blend;');
    }
    // Обработка двора заменяет приглушение. Дорожные колеи используют исходные координаты.
    const { wash, tileScale } = shader;
    const layer = tileScale ? sample.replace('softTile(map, vMapUv,', `softTile(map, vMapUv / ${tileScale},`) : sample;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        float softHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float softNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(softHash(i), softHash(i + vec2(1, 0)), f.x),
                     mix(softHash(i + vec2(0, 1)), softHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>${blend ? '\nuniform sampler2D blendMap;\nvarying float vBlend;' : ''}${tile}${pick}`)
      .replace('#include <map_fragment>', `${layer}
        #ifdef USE_MAP
          ${wash ?? `vec3 softMean = ${mean}.rgb * diffuse;
          diffuseColor.rgb = mix(softMean, diffuseColor.rgb, ${contrast.toFixed(2)});
          float softLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(vec3(softLuma), diffuseColor.rgb, ${saturation.toFixed(2)});
          float tone = 0.6 * softNoise(vMapUv * ${a.toFixed(2)}) + 0.4 * softNoise(vMapUv * ${b.toFixed(2)} + 7.0);
          diffuseColor.rgb *= mix(${vec3(low)}, ${vec3(high)}, tone);`}
        #endif`);
  };
  // Three.js узнаёт готовую программу по тексту onBeforeCompile, а он у всех вызовов soften один:
  // без своего ключа два материала с разными настройками получили бы одну и ту же программу.
  const key = JSON.stringify([contrast, saturation, a, b, low, high, cells, blend?.scale, blend?.cells, blend?.groups]);
  material.customProgramCacheKey = () => key;
  return material;
}

export function makeLawn(size, geometry = new THREE.PlaneGeometry(size, size)) {
  const [grass] = tiles(['assets/textures/grass-clover.jpg']);
  grass.repeat.set(size / 2, size / 2);
  const mat = soften(new THREE.MeshLambertMaterial({ map: grass, color: 0xd2c9af, vertexColors: geometry.hasAttribute('color') }), {
    cells: [5, 4], contrast: 0.50, saturation: 0.47, scales: [0.10, 0.44], low: [0.68, 0.73, 0.60], high: [1.04, 1.0, 0.88],
  });
  const ground = new THREE.Mesh(geometry, mat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}

// Развёртки труб и опор — набор картинок rows штук столбиком, с общими краями: каждая клетка uv берёт свою.
// Нарисованы под игру, поэтому не смягчаем. И картинка на земле или на стене поверх поверхности (decal):
// с прозрачностью, сдвинута к камере, чтобы не мерцать с тем, на чём лежит.
export const strips = (file, rows, more = {}) => soften(new THREE.MeshLambertMaterial({ map: tiles([`assets/textures/${file}`])[0], ...more }),
  { contrast: 1, saturation: 1, scales: [0.3, 1], low: [1, 1, 1], high: [1, 1, 1], cells: [1, rows] });
export const decal = (map, more = {}) => new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, ...more });

// Детали одной картинки сливаем в одну геометрию: тысяча досок — один вызов отрисовки.
export function merge(parts) {
  parts = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const arrays = parts.map((g) => g.attributes[name].array);
    const data = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    arrays.reduce((at, a) => (data.set(a, at), at + a.length), 0);
    merged.setAttribute(name, new THREE.BufferAttribute(data, parts[0].attributes[name].itemSize));
  }
  return merged;
}
