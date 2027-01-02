import * as THREE from 'three';
import { YARD } from './fence.js';
import { generator, smoothNoise } from './random.js';
import { tiles, makeLawn } from './surface.js';

const smooth = THREE.MathUtils.smoothstep;
const street = YARD.d / 2 + 4.5;
const outside = (x, z) => Math.max(Math.abs(x) - YARD.w / 2, Math.abs(z) - YARD.d / 2);

export function villageHeight(x, z) {
  const across = Math.abs(z - street);
  const rise = 1.38 * smooth(Math.hypot(x, z), 23.8, 37);
  return rise * smooth(across, 2.6, 13) - .085 * (1 - smooth(across, 1.3, 2.9));
}

// Обе колеи и заезды к воротам сведены в одну маску по плану из road.js.
// Подмешиваем чернозём прямо в материал луга, без второго полотна и геометрии луж.
function addTracks(material, size, wear) {
  const [soil, marks] = tiles(['assets/textures/road-base.jpg', 'assets/village/street.png']);
  marks.colorSpace = THREE.NoColorSpace;
  marks.wrapS = marks.wrapT = THREE.ClampToEdgeWrapping;
  const soften = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/village/${size}`;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nuniform sampler2D soil, marks, yardWear;');
    soften(shader);
    Object.assign(shader.uniforms, {
      soil: { value: soil }, marks: { value: marks }, yardWear: { value: wear },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `
        vec2 yard = (vMapUv * 2.0 - ${(size / 2).toFixed(1)}) * vec2(1., -1.);
        vec2 road = yard - vec2(0., ${street.toFixed(1)});
        if (abs(road.y) < 5.25 && abs(road.x) < 56.) {
          float tracks = texture2D(marks, road / vec2(112., -10.5) + .5).r;
          vec3 earth = softTile(soil, yard * .25, 0., 8., vec2(4., 2.)).rgb;
          diffuseColor.rgb *= mix(vec3(1.), vec3(1.32, 1.06, .87), smoothstep(.0, .54, tracks));
          diffuseColor.rgb = mix(diffuseColor.rgb, earth * vec3(1.75, 1.39, 1.), tracks);
        }
        ${shader.turf ? '' : `vec2 wearUv = yard / vec2(40., 25.) + .5;
        float inYard = step(abs(yard.x), 20.) * step(abs(yard.y), 12.5);
        float wearAmount = texture2D(yardWear, wearUv).r * inYard;
        vec3 yardSoil = softTile(soil, yard * .25, 0., 8., vec2(4., 2.)).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, yardSoil * vec3(1.35, 1.18, .95),
          smoothstep(.03, .92, wearAmount));`}
        #include <color_fragment>`);
  };
}

// Все куртины рисуются одним объектом. Каждая пара пересекающихся плоскостей
// получает один из сорока рисунков и затемнение внизу.
function clumps(shadeRoots) {
  const pos = [], uv = [], colors = [], index = [], normals = [];
  const rnd = generator(14);
  function plant(x, z, h) {
    const y = villageHeight(x, z) - .035, a = rnd() * Math.PI, k = Math.floor(rnd() * 40);
    const u = k % 7 / 7, v = 1 - Math.floor(k / 7) / 6;
    shadeRoots(x, z);
    for (const angle of [a, a + Math.PI / 2]) {
      const dx = Math.cos(angle) * h * .55, dz = Math.sin(angle) * h * .55, start = pos.length / 3;
      pos.push(x-dx,y,z-dz, x+dx,y,z+dz, x+dx,y+h,z+dz, x-dx,y+h,z-dz);
      uv.push(u,v-1/6, u+1/7,v-1/6, u+1/7,v, u,v);
      for (let j = 0; j < 4; j++) {
        normals.push(0, 1, 0);
        const t = j < 2 ? .27 : .78;
        colors.push(t, t * .94, t * .63);
      }
      for (const j of [0,1,2, 0,2,3, 2,1,0, 3,2,0]) index.push(start + j);
    }
  }
  for (let n = 0; n < 116; n++) {
    const side = n % 4, sign = n % 2 ? 1 : -1;
    const alongX = n < 38 || side < 2;
    let x, z;
    if (n < 38) {
      x = (rnd() - .5) * 60;
      z = street + sign * (2.1 + (sign > 0 ? 6.6 : 1.7) * rnd());
    } else if (alongX) {
      x = (rnd() - .5) * 48;
      z = sign * (YARD.d / 2 + .5 + rnd() * 11.5);
    } else {
      x = sign * (YARD.w / 2 + .45 + 8.1 * rnd());
      z = (rnd() - .5) * 29;
    }
    const size = .26 + rnd() * .31;
    for (let i = 0; i < 8; i++) {
      const px = x + (rnd() - .5) * (alongX ? 2.65 : 1.45);
      const pz = z + (rnd() - .5) * (alongX ? 1.45 : 2.65);
      if (outside(px, pz) < .35 || Math.abs(pz - street) < 1.86 || (Math.abs(px) < 4.8 && pz > 12 && pz < 16)) continue;
      plant(px, pz, size * (.58 + rnd() * .62));
    }
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', pos, 3], ['uv', uv, 2], ['normal', normals, 3], ['color', colors, 3]])
    geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  geo.setIndex(index);
  const [map] = tiles(['assets/village/tufts.webp']);
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: .29, alphaToCoverage: true }));
}

function shade(x, z, r, { plots, vehicle }) {
  if (r < 21 || r > 57) return 1;
  const angle = Math.atan2(x, -z);
  const dx = Math.max(0, Math.abs(x - vehicle.x) - vehicle.length * .38), dz = z - vehicle.z;
  let darkness = 1.66 * Math.exp(-dx * dx * 2.7 - dz * dz * 1.52);
  for (const plot of plots) {
    const dr = r - plot.radius;
    if (Math.abs(dr) > 6) continue;
    const delta = THREE.MathUtils.euclideanModulo(angle - plot.angle + Math.PI, 2 * Math.PI) - Math.PI;
    const end = Math.max(0, Math.abs(delta) - plot.half + .06) * r;
    darkness = Math.max(darkness, Math.exp(-(dr * dr + end * end) / 8));
  }
  return 1 - darkness * .43;
}

export function buildVillageGround(plan, size, wear) {
  // У обочин шаг 40 см, за ними сетка разрежается. Тени и пятна цвета считаются один раз.
  const steps = 200, mid = steps / 2, cell = .4;
  const geo = new THREE.PlaneGeometry(size, size, steps, steps);
  const { position, uv } = geo.attributes;
  const color = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  const roots = new Float32Array(position.count);
  const grass = clumps((px, pz) => {
    const x = px / cell + mid, z = pz / cell + mid;
    for (let b = Math.floor(z) - 1; b <= z + 2; b++) for (let a = Math.floor(x) - 1; a <= x + 2; a++) {
      const j = b * (steps + 1) + a;
      roots[j] = Math.max(roots[j], Math.exp(-((x - a) ** 2 + (z - b) ** 2) * .74));
    }
  });
  const noise = smoothNoise(generator(47));
  const distance = n => n * cell + Math.sign(n) * (size / 2 - mid * cell) * (Math.max(0, Math.abs(n) - 85) / 15) ** 2;
  for (let i = 0; i < position.count; i++) {
    const x = distance(i % (steps + 1) - mid), z = distance(Math.floor(i / (steps + 1)) - mid);
    position.setXYZ(i, x, -z, villageHeight(x, z));
    uv.setXY(i, .5 + x / size, .5 - z / size);
    const r = Math.hypot(x, z), t = smooth(r, 21, 49);
    const dry = smooth(outside(x, z), .25, 2.4) * (.59 * noise(.25 * x, .25 * z) + .41 * noise(.96 * x, .96 * z) - .46);
    const k = (1 - .49 * roots[i]) * shade(x, z, r, plan);
    color.setXYZ(i, k * (1 + .48*t + .96*dry), k * (1 + .32*t + .46*dry), k * (1 + .17*t - .08*dry));
  }
  geo.setAttribute('color', color);
  geo.computeVertexNormals();
  const ground = makeLawn(size, geo);
  addTracks(ground.material, size, wear);
  return { ground, grass };
}
