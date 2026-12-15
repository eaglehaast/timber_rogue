import * as THREE from 'three';
import { merge, tiles } from './surface.js';
import { groundAt } from './terrain.js';
import { brickMaterial } from './roof.js';
import { Faces } from './window.js';

const WIDTH = 3.8, DEPTH = 6, BASE = 0.08;
export const GAME_GARAGE = Object.freeze({ variant: 'arched', color: 'ochre' });
export const GARAGE_VARIANTS = {
  welded: { label: '1 · Низкий сварной', description: 'Широкие ворота со срезанными плечами, пологая крыша, суриковая краска и мягкие прогибы листов.',
    roof: 'gable', eave: 2.18, ridge: 2.62, doorWidth: 3.44, doorTop: 2.32, seam: -0.045, finish: 0 },
  workshop: { label: '2 · Гараж-мастерская', description: 'Односкатная крыша, оцинкованные листы, отдельная калитка в створке и небольшое боковое окно.',
    roof: 'shed', eave: 2.28, ridge: 2.63, doorWidth: 3.20, doorTop: 2.10, seam: 0.34, finish: 1 },
  arched: { label: '3 · Старый арочный', description: 'Округлая крыша, сборные листы, тёплая выцветшая эмаль и потёртые края. Более мягкий, приземистый силуэт.',
    roof: 'arch', eave: 2.04, ridge: 2.76, doorWidth: 3.20, doorTop: 2.02, seam: 0.025, finish: 2 },
};
export const GARAGE_COLORS = {
  sage: { label: 'Приглушённый зелёный', color: 0x7c8970 },
  blue: { label: 'Серо-голубой', color: 0x7d9298 },
  ochre: { label: 'Выцветшая охра', color: 0xa59a72 },
  clay: { label: 'Красно-коричневый', color: 0x926f5b },
};
const recess = new THREE.MeshLambertMaterial({ color: 0x252b29 });
const windowGlass = new THREE.MeshPhongMaterial({ color: 0x77969c, specular: 0xc9d6d7, shininess: 65 });
const bricks = brickMaterial();
const [sheetMap] = tiles(['assets/textures/garage-finishes.png']);

export function planGarage(yardWidth, house) {
  const leftFence = -yardWidth / 2, houseLeft = house.x - house.w / 2;
  return {
    x: (leftFence + houseLeft) / 2,
    z: house.z + house.d / 2 - DEPTH / 2,
    w: WIDTH,
    d: DEPTH,
    angle: Math.PI,
  };
}

// Вход и прямой подход к нему поворачиваются вместе с воротами.
export function garageEntrance(site, variantName = GAME_GARAGE.variant) {
  const front = distance => ({ x: site.x + Math.sin(site.angle) * distance,
    z: site.z + Math.cos(site.angle) * distance });
  const variant = GARAGE_VARIANTS[variantName];
  return { ...front(DEPTH / 2), guide: front(DEPTH / 2 + 1.6),
    width: variant.doorWidth, angle: site.angle, seam: variant.seam };
}

// Четверти кругов описывают непрерывный поворот каждой створки наружу до 90°.
export function garageSwingBlocked(door, x, z, margin) {
  const sine = Math.sin(door.angle), cosine = Math.cos(door.angle);
  const dx = x - door.x, dz = z - door.z;
  const across = cosine * dx - sine * dz;
  const forward = sine * dx + cosine * dz - 0.007;
  return [-1, 1].some(side => {
    const hinge = side * (door.width / 2 - 0.006);
    const inward = -side * (across - hinge);
    const radius = door.width / 2 - side * door.seam;
    let u = Math.max(0, inward), v = Math.max(0, forward);
    const length = Math.hypot(u, v);
    if (length > radius) { u *= radius / length; v *= radius / length; }
    return Math.hypot(inward - u, forward - v) <= margin;
  });
}

export function garageBlocks(site, x, z, margin = 0) {
  const cosine = Math.cos(site.angle), sine = Math.sin(site.angle);
  const localX = cosine * (x - site.x) - sine * (z - site.z);
  const localZ = sine * (x - site.x) + cosine * (z - site.z);
  return Math.abs(localX) <= WIDTH / 2 + margin && Math.abs(localZ) <= DEPTH / 2 + margin;
}

export function garageCorners(site, margin = 0) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([side, end]) => {
    const localX = side * (WIDTH / 2 + margin), localZ = end * (DEPTH / 2 + margin);
    return { x: site.x + Math.cos(site.angle) * localX + Math.sin(site.angle) * localZ,
      z: site.z - Math.sin(site.angle) * localX + Math.cos(site.angle) * localZ };
  });
}

export function garageIntersects(site, rectangle, margin = 0) {
  const garage = garageCorners(site, margin);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([side, end]) => ({
    x: rectangle.x + side * rectangle.w / 2, z: rectangle.z + end * rectangle.d / 2,
  }));
  const axes = [[1, 0], [0, 1], [Math.cos(site.angle), -Math.sin(site.angle)], [Math.sin(site.angle), Math.cos(site.angle)]];
  return axes.every(([alongX, alongZ]) => {
    const first = garage.map(point => point.x * alongX + point.z * alongZ);
    const second = corners.map(point => point.x * alongX + point.z * alongZ);
    return Math.max(...first) >= Math.min(...second) && Math.max(...second) >= Math.min(...first);
  });
}

function paintedMetal(finish, brightness = 1) {
  const tint = { value: 0 };
  const material = new THREE.MeshPhongMaterial({
    map: sheetMap, specular: finish === 1 ? 0x85939b : 0x626768, shininess: finish === 1 ? 48 : 27,
    color: new THREE.Color().setScalar(brightness),
  });
  material.userData = { tint, brightness };
  material.onBeforeCompile = shader => {
    shader.uniforms.garageTint = tint;
    const sample = THREE.ShaderChunk.map_fragment
      .replace('texture2D( map, vMapUv )', 'texture2D( map, vec2((' + finish.toFixed(1)
        + ' + clamp(fract(vMapUv.x), 0.008, 0.992)) / 3.0, clamp(vMapUv.y, 0.008, 0.992)))')
      .replace('diffuseColor *= sampledDiffuseColor;',
        'float grey = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n'
        + 'sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(grey * 1.35), garageTint);\n'
        + 'diffuseColor *= sampledDiffuseColor;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float garageTint;')
      .replace('#include <map_fragment>', sample);
  };
  material.customProgramCacheKey = () => 'garage-hand-painted-metal-' + finish;
  return material;
}

export function buildGarage(site, variantName = 'arched', { ground = groundAt } = {}) {
  const variant = GARAGE_VARIANTS[variantName] ?? GARAGE_VARIANTS.welded;
  const group = new THREE.Group();
  group.name = 'garage';
  group.userData.variant = variantName;
  const halfWidth = WIDTH / 2, halfDepth = DEPTH / 2;
  const body = [], roofing = [], edges = [], ironwork = [], shadows = [], panes = [], repairs = [], doorSheets = [];
  const paint = paintedMetal(variant.finish), roofPaint = paintedMetal(variant.finish, 1.04);
  const edgePaint = paintedMetal(variant.finish, 0.84), repairPaint = paintedMetal(variant.finish, 1.12);
  const iron = paintedMetal(2, 0.075);
  iron.specular.setHex(0x37332a);
  iron.shininess = 16;
  const paints = [paint, roofPaint, edgePaint, repairPaint];
  const topAt = (x, z) => {
    if (variant.roof === 'shed') return variant.eave + (variant.ridge - variant.eave) * (halfDepth - z) / DEPTH;
    if (variant.roof === 'arch') return variant.eave + (variant.ridge - variant.eave) * Math.cos(x / halfWidth * Math.PI / 2);
    return variant.eave + (variant.ridge - variant.eave) * (1 - Math.abs(x) / halfWidth);
  };
  const doorHalf = variant.doorWidth / 2, gateZ = halfDepth - 0.035;
  const doorTop = x => Math.min(variant.doorTop, topAt(x, halfDepth) - 0.115);
  let sheetCount = 0;
  function steelBox(width, tall, depth) {
    const geometry = new THREE.BoxGeometry(width, tall, depth), uv = geometry.attributes.uv;
    const sizes = [[depth, tall], [depth, tall], [width, depth], [width, depth], [width, tall], [width, tall]];
    for (let index = 0; index < uv.count; index++) {
      const [across, rise] = sizes[Math.floor(index / 4)];
      uv.setXY(index, uv.getX(index) * across / 1.15 + 0.17, 0.1 + uv.getY(index) * rise / 2.65);
    }
    return geometry;
  }
  function box(parts, width, tall, depth, x, y, z) {
    parts.push(steelBox(width, tall, depth).translate(x, y, z));
  }
  function beam(parts, start, finish, width, depth = width) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...finish);
    const direction = b.clone().sub(a), middle = a.add(b).multiplyScalar(0.5);
    const geometry = steelBox(width, direction.length(), depth);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    parts.push(geometry.translate(middle.x, middle.y, middle.z));
  }
  function rod(points, radius = 0.012) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal');
    ironwork.push(new THREE.TubeGeometry(curve, 14, radius, 6, false));
  }
  function sheet(parts, start, end, low, high, normal, depth = 0.016) {
    const width = Math.hypot(end[0] - start[0], end[1] - start[1]), phase = ++sheetCount * 1.73;
    const geometry = new THREE.PlaneGeometry(width, 1, Math.max(2, Math.ceil(width / 0.13)), 20);
    const positions = geometry.attributes.position, uv = geometry.attributes.uv;
    const directionX = (end[0] - start[0]) / width, directionZ = (end[1] - start[1]) / width;
    for (let index = 0; index < positions.count; index++) {
      const across = uv.getX(index), rise = uv.getY(index);
      const x = start[0] + directionX * across * width, z = start[1] + directionZ * across * width;
      const bottom = typeof low === 'function' ? low(x, z) : low;
      const top = typeof high === 'function' ? high(x, z) : high;
      const bend = Math.sin(Math.PI * across) * Math.sin(Math.PI * rise)
        * (depth * Math.sin(across * 5.4 + phase) * Math.cos(rise * 3.8 + phase)
          - 0.013 * Math.exp(-(((across - 0.57) / 0.24) ** 2) - ((rise - 0.39) / 0.26) ** 2));
      const y = bottom + (top - bottom) * rise;
      positions.setXYZ(index, x + normal[0] * bend, y, z + normal[2] * bend);
      uv.setXY(index, across * width / 1.15 + phase * 0.13, (y - BASE) / 2.65);
    }
    if (-directionZ * normal[0] + directionX * normal[2] < 0) {
      const indices = geometry.index.array;
      for (let index = 0; index < indices.length; index += 3) [indices[index], indices[index + 1]] = [indices[index + 1], indices[index]];
    }
    geometry.computeVertexNormals();
    parts.push(geometry);
    return geometry;
  }

  function doorSheet(start, end, bottom, top, depth) {
    const geometry = sheet([], start, end, bottom, top, [0, 0, 1], depth);
    const pos = geometry.attributes.position, rises = [];
    for (let i = 0; i < pos.count; i++) {
      const high = typeof top === 'function' ? top(pos.getX(i)) : top;
      rises.push((pos.getY(i) - bottom) / (high - bottom));
    }
    doorSheets.push({ geometry, rises, top });
  }

  // Каждая стенка собрана из отдельных слегка поведённых листов: стыки плоские, без наружных рёбер.
  for (const side of [-1, 1]) {
    const x = side * halfWidth;
    for (let panel = 0; panel < 4; panel++) {
      const a = -halfDepth + panel * DEPTH / 4, b = a + DEPTH / 4;
      sheet(body, [x, a], [x, b], BASE, topAt, [side, 0, 0]);
      if (panel) beam(edges, [x + side * 0.003, BASE + 0.04, a], [x + side * 0.003, topAt(x, a) - 0.025, a], 0.0045);
      if (variant.roof === 'arch') {
        for (const y of [0.28, 1.72]) ironwork.push(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 6)
          .rotateZ(Math.PI / 2).translate(x + side * 0.011, y, a + 0.025));
      }
    }
  }
  sheet(body, [-halfWidth, -halfDepth], [halfWidth, -halfDepth], BASE, topAt, [0, 0, -1]);
  sheet(body, [-halfWidth, halfDepth], [-doorHalf, halfDepth], BASE, topAt, [0, 0, 1]);
  sheet(body, [doorHalf, halfDepth], [halfWidth, halfDepth], BASE, topAt, [0, 0, 1]);
  sheet(body, [-doorHalf, halfDepth], [doorHalf, halfDepth], x => doorTop(x) - 0.018, topAt, [0, 0, 1], 0.008);
  const headerReturn = new Faces();
  for (let part = 0; part < 32; part++) {
    const a = -doorHalf + variant.doorWidth * part / 32, b = -doorHalf + variant.doorWidth * (part + 1) / 32;
    headerReturn.face([[a, doorTop(a) - 0.018, halfDepth], [b, doorTop(b) - 0.018, halfDepth],
      [b, doorTop(b) - 0.018, gateZ - 0.07], [a, doorTop(a) - 0.018, gateZ - 0.07]], [0, -1, 0]);
  }
  edges.push(headerReturn.mesh(edgePaint).geometry);

  // Тёмная глубина проёма остаётся видна в зазорах. Рама за листами ворот, а не накладная широкая окантовка.
  sheet(shadows, [-doorHalf, gateZ - 0.085], [doorHalf, gateZ - 0.085], BASE, x => doorTop(x) + 0.015, [0, 0, 1], 0);
  for (const x of [-doorHalf, doorHalf]) box(edges, 0.042, doorTop(x) - BASE, 0.085, x, (doorTop(x) + BASE) / 2, gateZ - 0.002);
  const leaves = [[-doorHalf + 0.024, variant.seam - 0.0035], [variant.seam + 0.0035, doorHalf - 0.024]];
  for (const [index, [left, right]] of leaves.entries()) {
    const z = gateZ + index * 0.007, bottom = BASE + 0.025 + index * 0.008;
    const top = x => doorTop(x) - 0.012 - index * 0.008;
    if (variant.roof === 'shed' && index === 1) {
      // Калитка стоит в настоящем вырезе створки: под ней нет второго листа, который пересекал бы прогибы.
      const wicketLeft = 0.99 - 0.69 / 2 - 0.012, wicketRight = 0.99 + 0.69 / 2 + 0.012;
      doorSheet([left, z], [wicketLeft, z], bottom, top, 0.014);
      doorSheet([wicketRight, z], [right, z], bottom, top, 0.014);
      doorSheet([wicketLeft, z], [wicketRight, z], bottom, 0.99 - 1.66 / 2 - 0.012, 0.003);
      sheet(body, [wicketLeft, z], [wicketRight, z], 0.99 + 1.66 / 2 + 0.012, top, [0, 0, 1], 0.006);
    } else {
      doorSheet([left, z], [right, z], bottom, top, 0.024);
    }
    // Загнутый торец листа ловит узкий блик; низ остаётся без наружной планки.
    for (const x of [left, right]) box(edges, 0.009, doorTop(x) - bottom - 0.02, 0.033, x, (doorTop(x) + bottom) / 2, z - 0.013);
    const segments = 8;
    for (let part = 0; part < segments; part++) {
      const a = left + (right - left) * part / segments, b = left + (right - left) * (part + 1) / segments;
      beam(edges, [a, doorTop(a) - 0.012, z - 0.01], [b, doorTop(b) - 0.012, z - 0.01], 0.009, 0.025);
    }
  }

  function hinge(x, y, z, size = 1) {
    ironwork.push(new THREE.CylinderGeometry(0.032 * size, 0.032 * size, 0.18 * size, 12).translate(x, y, z));
    ironwork.push(new THREE.TorusGeometry(0.0325 * size, 0.003 * size, 4, 12).rotateX(Math.PI / 2).translate(x, y, z));
    // Короткие сварные прихватки, без плоских крестообразных накладок.
    for (const sign of [-1, 1]) beam(ironwork, [x + sign * 0.028 * size, y - 0.045 * size, z - 0.016],
      [x + sign * 0.035 * size, y + 0.04 * size, z - 0.016], 0.008 * size);
  }
  for (const side of [-1, 1]) for (const y of [0.43, 1.73]) hinge(side * (doorHalf - 0.006), y, gateZ + 0.042);
  for (const x of [variant.seam - 0.145, variant.seam + 0.145]) {
    rod([[x, 1.02, gateZ + 0.014], [x, 1.035, gateZ + 0.075], [x, 1.175, gateZ + 0.075], [x, 1.19, gateZ + 0.014]]);
  }
  // Две раздельные приваренные проушины: отверстия соосны, дужка проходит сквозь оба, общей планки нет.
  const eye = new THREE.Shape();
  eye.moveTo(0, -0.028).lineTo(0.044, -0.028).quadraticCurveTo(0.064, -0.028, 0.064, 0)
    .quadraticCurveTo(0.064, 0.028, 0.044, 0.028).lineTo(0, 0.028).closePath();
  const hole = new THREE.Path();
  hole.absarc(0.043, 0, 0.0105, 0, Math.PI * 2, true);
  eye.holes.push(hole);
  const eyeBasis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));
  for (const side of [-1, 1]) {
    const geometry = new THREE.ExtrudeGeometry(eye, { depth: 0.006, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 1, curveSegments: 12 });
    geometry.translate(0, 0, -0.003).applyMatrix4(eyeBasis).translate(variant.seam + side * 0.015, 0.996, gateZ + 0.01);
    ironwork.push(geometry);
    box(ironwork, 0.044, 0.056, 0.006, variant.seam + side * 0.038, 0.996, gateZ + 0.008);
  }
  const lockZ = gateZ + 0.053;
  ironwork.push(new THREE.TorusGeometry(0.028, 0.0048, 8, 20, Math.PI).translate(variant.seam, 0.974, lockZ));
  for (const side of [-1, 1]) ironwork.push(new THREE.CylinderGeometry(0.0048, 0.0048, 0.024, 10)
    .translate(variant.seam + side * 0.028, 0.962, lockZ));
  const lockBody = new THREE.Shape();
  lockBody.moveTo(-0.029, -0.032).lineTo(0.029, -0.032).quadraticCurveTo(0.042, -0.032, 0.042, -0.019)
    .lineTo(0.042, 0.018).quadraticCurveTo(0.042, 0.032, 0.028, 0.032).lineTo(-0.028, 0.032)
    .quadraticCurveTo(-0.042, 0.032, -0.042, 0.018).lineTo(-0.042, -0.019).quadraticCurveTo(-0.042, -0.032, -0.029, -0.032);
  ironwork.push(new THREE.ExtrudeGeometry(lockBody, { depth: 0.028, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 8 })
    .translate(variant.seam, 0.931, lockZ - 0.014));
  shadows.push(new THREE.CircleGeometry(0.004, 12).translate(variant.seam, 0.932, lockZ + 0.0175));
  box(shadows, 0.003, 0.01, 0.001, variant.seam, 0.925, lockZ + 0.0175);

  if (variant.roof === 'shed') {
    // Калитка встроена в правую створку, со своим притвором и маленькими цилиндрическими петлями.
    const x = 0.99, y = 0.99, w = 0.69, h = 1.66, z = gateZ + 0.012;
    sheet(repairs, [x - w / 2, z], [x + w / 2, z], y - h / 2, y + h / 2, [0, 0, 1], 0.008);
    for (const at of [0.44, 1.54]) hinge(x + w / 2, at, z + 0.028, 0.65);
    rod([[x - 0.23, 0.99, z + 0.02], [x - 0.23, 1.00, z + 0.063], [x - 0.23, 1.10, z + 0.063], [x - 0.23, 1.11, z + 0.02]], 0.008);
    // Небольшое высокое окно мастерской, с непрозрачным тёмным нутром и двумя стёклами.
    const xSide = halfWidth + 0.012, zSide = -0.55, windowY = 1.72;
    box(shadows, 0.014, 0.35, 0.88, xSide, windowY, zSide);
    for (const offset of [-0.215, 0.215]) box(panes, 0.012, 0.285, 0.38, xSide + 0.008, windowY, zSide + offset);
    for (const zEdge of [-0.45, 0, 0.45]) box(edges, 0.03, 0.38, 0.025, xSide + 0.017, windowY, zSide + zEdge);
    for (const yEdge of [-0.19, 0.19]) box(edges, 0.035, 0.025, 0.93, xSide + 0.017, windowY + yEdge, zSide);
  } else if (variant.roof === 'arch') {
    sheet(repairs, [-halfWidth - 0.009, -1.95], [-halfWidth - 0.009, -1.42], 0.34, 0.63, [-1, 0, 0], 0.004);
  }

  // Кровля имеет толщину загиба на срезе. На скатах только плоские стыки, без выступающих рёбер.
  const roofW = WIDTH + 0.14, roofD = DEPTH + 0.12;
  const roofGeometry = new THREE.PlaneGeometry(roofW, roofD, 32, 40);
  const roofPositions = roofGeometry.attributes.position, roofUV = roofGeometry.attributes.uv;
  for (let index = 0; index < roofPositions.count; index++) {
    const u = roofUV.getX(index), v = roofUV.getY(index), x = (u - 0.5) * roofW, z = (v - 0.5) * roofD;
    const warp = 0.006 * Math.sin(z * 3.4 + 0.8) * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    roofPositions.setXYZ(index, x, topAt(x, z) + 0.012 + warp, z);
    roofUV.setXY(index, (x + halfWidth) / 1.15 + 0.3, 0.06 + v * 0.87);
  }
  const roofIndices = roofGeometry.index.array;
  for (let i = 0; i < roofIndices.length; i += 3) [roofIndices[i], roofIndices[i + 1]] = [roofIndices[i + 1], roofIndices[i]];
  roofGeometry.computeVertexNormals();
  roofing.push(roofGeometry);
  const roofFold = new Faces();
  for (const sign of [-1, 1]) {
    const z = sign * roofD / 2;
    for (let part = 0; part < 32; part++) {
      const a = -roofW / 2 + roofW * part / 32, b = -roofW / 2 + roofW * (part + 1) / 32;
      roofFold.face([[a, topAt(a, z) + 0.012, z], [b, topAt(b, z) + 0.012, z],
        [b, topAt(b, z) - 0.03, z], [a, topAt(a, z) - 0.03, z]], [0, 0, sign]);
      const inside = sign * (halfDepth - 0.01);
      roofFold.face([[a, topAt(a, z) - 0.03, z], [b, topAt(b, z) - 0.03, z],
        [b, topAt(b, inside) - 0.006, inside], [a, topAt(a, inside) - 0.006, inside]], [0, -1, 0]);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * roofW / 2;
    const inside = side * (halfWidth - 0.01);
    roofFold.face([[x, topAt(x, -roofD / 2) + 0.012, -roofD / 2], [x, topAt(x, roofD / 2) + 0.012, roofD / 2],
      [x, topAt(x, roofD / 2) - 0.03, roofD / 2], [x, topAt(x, -roofD / 2) - 0.03, -roofD / 2]], [side, 0, 0]);
    roofFold.face([[x, topAt(x, -roofD / 2) - 0.03, -roofD / 2], [x, topAt(x, roofD / 2) - 0.03, roofD / 2],
      [inside, topAt(inside, roofD / 2) - 0.006, roofD / 2], [inside, topAt(inside, -roofD / 2) - 0.006, -roofD / 2]], [0, -1, 0]);
  }
  edges.push(roofFold.mesh(edgePaint).geometry);
  if (variant.roof === 'gable') {
    beam(edges, [0, variant.ridge + 0.02, -roofD / 2], [0, variant.ridge + 0.02, roofD / 2], 0.015, 0.045);
  }
  for (const z of [-1, 1]) {
    for (let part = 0; part < 24; part++) {
      const a = -WIDTH / 2 + WIDTH * part / 24, b = -WIDTH / 2 + WIDTH * (part + 1) / 24;
      beam(edges, [a, topAt(a, z) + 0.016, z], [b, topAt(b, z) + 0.016, z], 0.0035, 0.0035);
    }
  }

  for (const [parts, material, name] of [[body, paint, 'steel-sheets'], [roofing, roofPaint, 'steel-roof'],
    [edges, edgePaint, 'folded-edges'], [ironwork, iron, 'welded-hardware'], [shadows, recess, 'recesses'],
    [panes, windowGlass, 'workshop-window'], [repairs, repairPaint, 'replacement-sheet']]) {
    if (!parts.length) continue;
    const geometry = merge(parts);
    for (const part of parts) part.dispose();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const { geometry } of doorSheets) {
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.name = 'garage-door-sheet';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const supportGeometry = new THREE.BoxGeometry(0.26, 0.065, 0.13);
  const supportUV = supportGeometry.attributes.uv;
  for (let index = 0; index < supportUV.count; index++) supportUV.setXY(index, supportUV.getX(index) * 0.5, supportUV.getY(index) / 6);
  const supports = new THREE.InstancedMesh(supportGeometry, bricks, 128);
  supports.name = 'garage-brick-supports';
  supports.castShadow = supports.receiveShadow = true;
  group.add(supports);
  const feet = [-1, 1].flatMap(side => [-1, 0, 1].map(end => ({ x: side * (halfWidth - 0.10), z: end * (halfDepth - 0.12) })));
  function place(nextSite) {
    const cosine = Math.cos(nextSite.angle), sine = Math.sin(nextSite.angle);
    const grounds = feet.map(foot => ground(nextSite.x + cosine * foot.x + sine * foot.z,
      nextSite.z - sine * foot.x + cosine * foot.z));
    const top = Math.max(...grounds) + 0.14;
    group.position.set(nextSite.x, top - BASE, nextSite.z);
    group.rotation.y = nextSite.angle;
    for (const door of doorSheets) {
      const pos = door.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const worldX = nextSite.x + cosine * x + sine * z;
        const worldZ = nextSite.z - sine * x + cosine * z;
        const bottom = ground(worldX, worldZ) - group.position.y - 0.02;
        const high = typeof door.top === 'function' ? door.top(x) : door.top;
        pos.setY(i, bottom + (high - bottom) * door.rises[i]);
      }
      pos.needsUpdate = true;
      door.geometry.computeVertexNormals();
      door.geometry.computeBoundingSphere();
      door.geometry.computeBoundingBox();
    }
    let count = 0;
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), position = new THREE.Vector3();
    for (const [index, foot] of feet.entries()) {
      const gap = top - grounds[index], courses = Math.ceil(gap / 0.07), tall = gap / courses;
      for (let course = 0; course < courses; course++) {
        position.set(foot.x + (course % 2) * 0.012, BASE - course * tall - tall / 2, foot.z);
        matrix.compose(position, rotation, new THREE.Vector3(1, tall / 0.065, 1));
        supports.setMatrixAt(count++, matrix);
      }
    }
    supports.count = count;
    supports.instanceMatrix.needsUpdate = true;
    supports.computeBoundingSphere();
    supports.computeBoundingBox();
  }
  place(site);
  function setColor(name) {
    const custom = GARAGE_COLORS[name];
    for (const material of paints) {
      const { tint, brightness } = material.userData;
      tint.value = custom ? 1 : 0;
      if (custom) material.color.setHex(custom.color).multiplyScalar(brightness);
      else material.color.setScalar(brightness);
    }
  }
  setColor('original');
  return {
    group, setColor, place,
    powerConnection(source) {
      const local = group.worldToLocal(source.clone());
      const side = local.x < 0 ? -1 : 1, z = THREE.MathUtils.clamp(local.z, -halfDepth + 0.65, halfDepth - 0.65);
      const top = topAt(side * halfWidth, z);
      const world = (x, y, depth = z) => group.localToWorld(new THREE.Vector3(x, y, depth));
      const normal = new THREE.Vector3(side, 0, 0).transformDirection(group.matrixWorld);
      return { normal, base: world(side * (halfWidth + 0.10), top - 0.32),
        tip: world(side * (halfWidth + 0.10), top + 0.62),
        anchor: world(side * (halfWidth + 0.22), top + 0.52),
        inlet: world(side * (halfWidth + 0.02), top - 0.26, z + 0.12) };
    },
    dispose() {
      supports.dispose();
      group.traverse(part => part.geometry?.dispose());
      for (const material of paints) material.dispose();
      iron.dispose();
    },
  };
}
