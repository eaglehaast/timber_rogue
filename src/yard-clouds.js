import * as THREE from 'three';
import { texture } from './device.js';
import { generator } from './random.js';
import { windUniforms } from './wind.js';

// Два ряда силуэтов и ряд видов снизу. У пар в одном столбце похожие очертания.
// Оставляем поля между рисунками, чтобы при уменьшении не проступал соседний край.
const sides = [3, 4, 1, 7, 16, 14, 10, 18];
const bottoms = [6, 9, 13, 16];
const grid = 11;

export async function yardClouds() {
  const files = [...sides.map(i => 'cloud-' + i), ...bottoms.map(i => 'cloud-below-' + i)];
  const loader = new THREE.ImageLoader();
  const images = await Promise.all(files.map(name => loader.loadAsync(texture(`assets/textures/${name}.webp`))));
  const sheet = document.createElement('canvas');
  sheet.width = 2048;
  sheet.height = 768;
  const ctx = sheet.getContext('2d');
  images.forEach((image, i) => ctx.drawImage(image, i % 4 * 512 + 8, Math.floor(i / 4) * 256 + 8, 496, 240));
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;

  // Одна плоскость на облако, общая отрисовка для всего слоя. По одному облаку
  // со случайным смещением в ячейке, чтобы в зените тоже были облака.
  const plane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.attributes.position);
  geometry.setAttribute('uv', plane.attributes.uv);
  const rnd = generator(30), origins = [], pictures = [];
  for (let i = 0; i < grid * grid; i++) {
    const col = i % grid, row = Math.floor(i / grid);
    const x = (col + .08 + .84 * rnd()) / grid;
    const z = (row + .08 + .84 * rnd()) / grid;
    // Сдвигаем выбор рисунка на три в каждом ряду, чтобы соседи не повторялись.
    const side = (col + 3 * row + 1) % sides.length;
    const bottom = sides.length + side % bottoms.length;
    origins.push(x, z, 1150 + 550 * rnd(), 660 + 935 * rnd());
    pictures.push(side % 4, Math.floor(side / 4), images[side].height / images[side].width,
      images[bottom].height / images[bottom].width);
  }
  geometry.instanceCount = grid * grid;
  geometry.setAttribute('origin', new THREE.InstancedBufferAttribute(new Float32Array(origins), 4));
  geometry.setAttribute('picture', new THREE.InstancedBufferAttribute(new Float32Array(pictures), 4));

  const { windDir, windTime } = windUniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: { windDir, windTime, atlas: { value: map } },
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute vec4 origin, picture;
      uniform vec2 windDir;
      uniform float windTime;
      varying vec3 coord;
      flat varying float opacity, blend;
      void main() {
        // Ветер несёт слой со скоростью 10 м/с. До переноса на другой край облако уже растаяло.
        vec2 p = (fract(origin.xy + windDir * (windTime * 10.0 / 16000.0)) - 0.5) * 16000.0;
        vec3 center = vec3(p.x, origin.z, p.y);
        vec3 direction = normalize(center);
        opacity = 1.0 - smoothstep(4500.0, 8000.0, length(p));
        if (opacity == 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // Между 40° и 62° оба рисунка занимают одну плоскость. Она ложится горизонтально
        // вдоль ветра. Сторона пролёта постоянна, поэтому в зените нет разворота на 180°.
        blend = smoothstep(0.643, 0.883, direction.y);
        vec3 across = vec3(-p.y, 0.0, p.x) / max(length(p), 1.0);
        vec3 axis = vec3(windDir.x, 0.0, windDir.y);
        if (dot(across, axis) < 0.0) axis = -axis;
        vec3 right = normalize(mix(across, axis, blend));
        vec3 up = cross(right, mix(direction, vec3(0., 1., 0.), blend));
        float height = mix(picture.z, picture.w, blend);
        vec3 point = center + origin.w * (position.x * right + position.y * height * up);
        vec2 cell = (8.0 + uv * vec2(496., 240.)) / vec2(512., 256.);
        coord = vec3((picture.x + cell.x) / 4., (2.0 - picture.y + cell.y) / 3., cell.y / 3.);
        // Только поворот камеры. Облака всегда за холмами, даже из дальнего угла двора.
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * point, 1.0);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec3 coord;
      flat varying float opacity, blend;
      void main() {
        // Второй рисунок нужен только на переходе. Прозрачные поля не затемняют края.
        vec4 color = texture2D(atlas, blend == 1.0 ? coord.xz : coord.xy);
        if (blend > 0.0 && blend < 1.0) {
          vec4 bottom = texture2D(atlas, coord.xz);
          float a = color.a * (1.0 - blend), b = bottom.a * blend;
          color = vec4((color.rgb * a + bottom.rgb * b) / max(a + b, 0.0001), a + b);
        }
        gl_FragColor = vec4(color.rgb, color.a * opacity);
        #include <colorspace_fragment>
      }`,
  });
  const layer = new THREE.Mesh(geometry, material);
  layer.frustumCulled = false;
  layer.renderOrder = -1;
  return layer;
}
