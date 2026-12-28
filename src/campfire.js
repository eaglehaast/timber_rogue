import { disposeOwnedGeometry } from './shared-geometry.js';
import * as THREE from 'three';
import { buildEmberBed, coalAtlasUV, coalEmission, isOnEmberBed } from './ember-bed.js';
import { decal, tiles, soften } from './surface.js';
import { classifyLimbBody } from './wood-handling.js';
import { generator } from './random.js';
import { PAVING_ENTRY_HALF, pavingMaterial, pavingTexture } from './paving.js';

export { classifyLimbBody, dragBranch, haulSpeed, HOLD_DROP_LOW, PICK_RANGE } from './wood-handling.js';
export const PAVING_POS = new THREE.Vector3(-1.6, 0, -2.1), PAVING_HALF = { x: 6.6, z: 4.6 };
export const PILE_POS = new THREE.Vector3(0, 0, -3.2), PILE_SIZE = { w: 2.4, d: 1.15, h: 1.85 };
export const FIRE_POS = new THREE.Vector3(3.2, 0, -2.3), FIRE_SIDE = 2.7;
// Тело игрока и половина размеров области приёмки дров у поленницы.
export const BODY_RADIUS = 0.35;
export const DROP_PAD = { x: 2.1, z: 1.0 };
// Центр площадки приёмки в локальных координатах хоздвора; x зеркалится стороной door.
export const PAD_AT = { x: PILE_POS.x, z: PILE_POS.z + PILE_SIZE.d / 2 + DROP_PAD.z + 0.15 };
// Картинку плитника грузим сами: makeDropPad вызывается и до списка общих текстур модуля.
// Площадка у поленницы — из той же картинки плитняка, но в два раза мельче: с высоты глаз её край
// читается по самой кладке — здесь место для сдачи дров, дальше — просто дорожка.
export function makeDropPad() {
  const map = pavingTexture();
  map.repeat.set(DROP_PAD.x, DROP_PAD.z);
  const mat = pavingMaterial(map);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(DROP_PAD.x * 2, DROP_PAD.z * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  // Полено лежит у лица рамки со стороны двора.
  mesh.position.set(PILE_POS.x, 0.017, PILE_POS.z + PILE_SIZE.d / 2 + DROP_PAD.z + 0.15);
  mesh.receiveShadow = true;
  return { mesh, mat };
}

function makeYardPavingShape() {
  const x = PAVING_HALF.x, z = PAVING_HALF.z;
  const shape = new THREE.Shape();
  shape.moveTo(-x, -z);
  shape.lineTo(-PAVING_ENTRY_HALF, -z);
  shape.lineTo(PAVING_ENTRY_HALF, -z);
  shape.lineTo(x, -z);
  shape.lineTo(x, z);
  shape.lineTo(-x, z);
  shape.lineTo(-x, -z);
  shape.closePath();
  return shape;
}

const yardPavingShape = makeYardPavingShape();
export const yardPavingOutline = yardPavingShape.extractPoints(16).shape.map((point) => ({ x: point.y, z: point.x }));
export function yardPavingContains(x, z) {
  let inside = false;
  for (let i = 0, j = yardPavingOutline.length - 1; i < yardPavingOutline.length; j = i++) {
    const a = yardPavingOutline[i], b = yardPavingOutline[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// Общая проверка границ хоздвора для игры и стенда: локальная точка root (без учёта его поворота) и список
// секций поленницы. Костёр и каждая рамка (пустая и заполненная — границы берёт pos рамки, поэтому новая
// секция получает их сразу, как появилась) останавливают спереди, сбоку и по диагонали; скольжение вдоль
// края даёт обход препятствия. radius — полуширина тела игрока.
export function blocksYard(local, piles, fire, radius = BODY_RADIUS) {
  const fireBlock = FIRE_SIDE * 0.46 + 0.35;
  if (Math.abs(local.x - fire.x) < fireBlock && Math.abs(local.z - fire.z) < fireBlock) return true;
  return piles.some((pile) => Math.abs(local.x - pile.pos.x) < PILE_SIZE.w / 2 + radius
    && Math.abs(local.z - pile.pos.z) < PILE_SIZE.d / 2 + radius);
}

const [ash, flames, paint, heat, ashCrust, fenceBoardMap] = tiles([
  'assets/textures/yard/campfire-ground-ash.webp',
  'assets/textures/yard/timber_yard_flames.png',
  'assets/textures/yard/coals-paint.webp',
  'assets/textures/yard/coals-heat.png',
  'assets/textures/yard/coals-ash.webp',
  'assets/textures/fence-board-1.jpg',
]);
ash.wrapS = ash.wrapT = flames.wrapS = flames.wrapT = THREE.ClampToEdgeWrapping;
paint.wrapS = paint.wrapT = heat.wrapS = heat.wrapT = ashCrust.wrapS = ashCrust.wrapT = THREE.ClampToEdgeWrapping;
heat.colorSpace = THREE.NoColorSpace;

const FENCE_COLOR = 'vec3(0.12, 0.11, 0.1)', FENCE_PAINT = 'vec3(0.067, 0.24, 0.63)';
const LOG_DROP_DURATION = 0.25, LOG_SETTLE_DURATION = 0.17, LOG_APPEAR_HEIGHT = 0.18, LOG_SETTLE_ANGLE = 0.035, LOG_DUST_DURATION = 0.32;
const FUEL_DROP_DURATION = 0.48, FUEL_APPEAR_HEIGHT = 0.42;
function makeFenceBoardMaterial() {
  const mat = new THREE.MeshLambertMaterial({ map: fenceBoardMap });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float fenceLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      diffuseColor.rgb = ${FENCE_COLOR} * fenceLuma / dot(${FENCE_PAINT}, vec3(0.299, 0.587, 0.114));`);
  };
  mat.customProgramCacheKey = () => 'woodpile-fence-board';
  return mat;
}
export const boardMat = makeFenceBoardMaterial();

export function makeBoardBox(sx, sy, sz) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const uv = geo.attributes.uv;
  const span = Math.max(sx, sy, sz);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i) * (span / 0.7));
  return geo;
}

export function makeYardPaving() {
  const geometry = new THREE.ShapeGeometry(yardPavingShape, 16);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / 2, -position.getZ(i) / 2);
  }
  const map = pavingTexture();
  map.repeat.set(1, 1);
  const mat = pavingMaterial(map);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(PAVING_POS.x, 0.015, PAVING_POS.z);
  mesh.receiveShadow = true;
  return { mesh, mat };
}

export function buildBackFence() {
  const group = new THREE.Group();
  const z = -4.25, startX = -9.2, endX = 5.2, step = 0.13;
  for (const h of [0.45, 1.35]) {
    const rail = new THREE.Mesh(makeBoardBox(endX - startX, 0.07, 0.04), boardMat);
    rail.position.set((startX + endX) / 2, h, z - 0.035);
    rail.castShadow = true;
    group.add(rail);
  }
  for (let x = startX; x <= endX; x += step) {
    const h = 1.75 + Math.sin(x * 3.7) * 0.04;
    const picket = new THREE.Mesh(makeBoardBox(0.10, h, 0.025), boardMat);
    picket.position.set(x, h / 2, z);
    picket.castShadow = picket.receiveShadow = true;
    group.add(picket);
  }
  return group;
}

export function buildWoodpileFrame(pos = PILE_POS) {
  const group = new THREE.Group();
  const { w: W, d: D, h: H } = PILE_SIZE, T = 0.045;
  const roofPitch = 0.08, roofMidY = H + 0.06;
  const roofYAt = (z) => roofMidY - z * Math.tan(roofPitch);
  const box = (w, h, d, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(makeBoardBox(w, h, d), boardMat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  box(W, 0.08, 0.1, 0, 0.04, -D * 0.38);
  box(W, 0.08, 0.1, 0, 0.04, D * 0.38);
  for (let i = -2; i <= 2; i++) box(W - 0.04, T, 0.19, 0, 0.08 + T / 2, i * 0.21);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const zPost = sz * (D / 2 - 0.045), hPost = roofYAt(zPost) - T * 0.5;
      box(0.09, hPost, 0.09, sx * (W / 2 - 0.045), hPost / 2, zPost);
    }
    for (let h = 0.26; h <= H - 0.12; h += 0.26) box(T, 0.16, D - 0.06, sx * (W / 2 - T / 2), h, 0);
    box(0.08, 0.07, D + 0.08, sx * (W / 2 - 0.045), roofMidY - 0.03, 0, roofPitch);
  }
  const zBackPost = -D / 2 + 0.045, hBackPost = roofYAt(zBackPost) - T * 0.5;
  box(0.09, hBackPost, 0.09, 0, hBackPost / 2, zBackPost);
  for (const h of [0.45, 0.95, 1.45, hBackPost - 0.08]) box(W, 0.14, T, 0, h, -D / 2 + T / 2);
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.23;
    box(W + 0.2, T, 0.24, 0, roofYAt(z), z, roofPitch);
  }
  group.position.copy(pos);
  return group;
}

export function buildCampfire(origin, side, rnd, { Smoke } = {}) {
  const group = new THREE.Group();
  group.position.copy(origin);
  const ashMaterial = decal(ash);
  ashMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float ashEdge = smoothstep(0.52, 1.02, length(vMapUv * 2. - 1.));
      diffuseColor.a *= 1. - 0.72 * ashEdge;`);
  };
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(side * 1.42, side * 1.31), ashMaterial);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = 0.009;
  apron.receiveShadow = true;
  const coals = buildEmberBed({ paint, heat, ash: ashCrust }, rnd);
  group.add(apron, coals.root);

  const vents = [[-0.52, 0.04], [0.21, -0.35], [0.47, 0.19], [-0.15, 0.33], [-0.29, -0.27], [0,0], [0,0], [0,0]];
  const tongues = vents.map(([x,z], i) => {
    const map = flames.clone();
    map.repeat.set(0.25, 0.5);
    map.offset.set(i % 4 * 0.25, i < 4 ? 0.5 : 0);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    flame.center.set(0.5, 0.09);
    group.add(flame);
    return { flame, x, z, phase: rnd(), speed: 0.31 + rnd() * 0.37, size: 0.19 + rnd() * 0.18 };
  });
  const smoke = Smoke ? new Smoke(new THREE.Vector3(0, 0.39, 0), rnd) : null;
  const light = new THREE.PointLight(0xff823a, 1.1, 4.3);
  light.position.set(0, 0.60, 0);
  if (smoke) group.add(smoke);
  group.add(light);

  // Искры живут одним коротким залпом, только при касании свежей ветки.
  const sparkCount = 9, coords = new Float32Array(sparkCount * 3);
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(coords, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', points);
  const sparkMaterial = new THREE.PointsMaterial({ size: 0.015, color: 0xffc476, transparent: true, depthWrite: false });
  const sparks = new THREE.Points(geometry, sparkMaterial);
  sparks.frustumCulled = false;
  sparks.visible = false;
  group.add(sparks);
  const velocities = Array.from({ length: sparkCount }, () => new THREE.Vector3());
  const landing = new THREE.Vector2();
  let boost = 0, sparkAge = 1;

  function ignite(x, z) {
    coals.ignite(x, z);
    landing.set(x, z);
    sparks.position.set(x, coals.heightAt(x, z), z);
    for (const v of velocities) v.set((rnd() - 0.5) * 0.50, 0.40 + rnd() * 0.77, (rnd() - 0.5) * 0.50);
    sparkAge = 0;
  }
  function tick(dt, time, burning) {
    coals.tick(dt, time);
    boost += ((burning ? 1 : 0) - boost) * -Math.expm1(-2.6 * dt);
    if (smoke) {
      smoke.top.set(landing.x * boost, coals.heightAt(landing.x * boost, landing.y * boost) + 0.06, landing.y * boost);
      smoke.tick(dt);
      for (const { sprite } of smoke.puffs) {
        sprite.material.opacity *= 0.12 + boost * 0.67;
        sprite.scale.multiplyScalar(0.49 + boost * 0.33);
        sprite.visible = sprite.material.opacity > 0.012;
      }
    }
    light.intensity = (0.90 + 0.10 * Math.sin(time * 2.8)) * (1 + 0.75 * boost);
    tongues.forEach(({ flame, x, z, phase, speed, size }, i) => {
      const fuel = i >= 5;
      if (fuel) {
        x = landing.x + (i - 6) * 0.12;
        z = landing.y + Math.sin(i * 4) * 0.09;
      }
      const cycle = (time * speed + phase) % 1, envelope = Math.sin(cycle * Math.PI) ** 1.4;
      const opacity = envelope * (fuel ? boost * 0.89 : 0.73);
      flame.visible = opacity > 0.07;
      if (!flame.visible) return;
      const h = size * (0.6 + envelope * 0.66) * (fuel ? 1.85 : 1 + 0.18 * boost);
      flame.position.set(x + 0.018 * Math.sin(time * 3.9 + i), coals.heightAt(x,z) - 0.026, z);
      flame.scale.set(h * (0.57 + 0.13 * Math.sin(time * 2.2 + i)), h, 1);
      flame.material.rotation = 0.09 + 0.12 * Math.sin(time * 2.1 + phase * 13);
      flame.material.opacity = opacity;
    });
    sparkAge += dt;
    sparks.visible = sparkAge < 0.78;
    if (sparks.visible) {
      velocities.forEach((v, i) => points.setXYZ(i, v.x * sparkAge, v.y * sparkAge - 0.42 * sparkAge ** 2, v.z * sparkAge));
      points.needsUpdate = true;
      sparkMaterial.opacity = 1 - sparkAge / 0.78;
    }
  }
  function reset() {
    coals.reset();
    boost = 0;
    sparkAge = 1;
    landing.set(0, 0);
  }
  return { group, heightAt: coals.heightAt, ignite, deposit: coals.deposit, tick, reset };
}

// Материалы на дереве и в поленнице общие. Обгорает только принятая ветка.
export function scorchLimb(limb, reach) {
  if (!limb) return { burn: { value: 0 }, dispose() {} };
  const burn = { value: 0 }, owned = [];
  const variety = Math.floor(17 * limb.weight.mass + limb.parts[0].from * 29);
  function coating(original, part) {
    const mat = original.clone(), leaf = part === 'leaf', end = part === 'end';
    mat.customProgramCacheKey = () => 'campfire-' + original.customProgramCacheKey() + '-' + part;
    mat.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer);
      shader.uniforms.woodBurn = burn;
      shader.uniforms.woodCenter = { value: limb.weight.com };
      shader.uniforms.woodRadius = { value: Math.max(0.01, reach) };
      shader.vertexShader = 'uniform vec3 woodCenter; uniform float woodRadius, woodBurn; varying float woodEdge; varying vec2 woodUV;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        woodEdge = min(1., length(position - woodCenter) / woodRadius);
        woodUV = ${end ? '0.5 + 0.47 * (1. - uv.y) * vec2(cos(uv.x * 6.283185), sin(uv.x * 6.283185))' : 'uv'};
        ${leaf ? `float leafShrink = 1. - 0.42 * smoothstep(0.13, 0.48, woodBurn);
          #ifdef USE_INSTANCING
            transformed *= leafShrink;
          #else
            transformed = woodCenter + (transformed - woodCenter) * leafShrink;
          #endif` : ''}`);
      shader.fragmentShader = 'uniform float woodBurn; varying float woodEdge; varying vec2 woodUV;\n' + shader.fragmentShader;
      if (leaf) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          float grain = sqrt(dot(diffuseColor.rgb, vec3(0.28, 0.53, 0.19)));
          if (woodBurn > 0.16 + grain * 0.75) discard;
          outgoingLight = mix(outgoingLight, vec3(0.019, 0.012, 0.014), smoothstep(0.03, 0.41, woodBurn));
          #include <opaque_fragment>`);
        return;
      }
      shader.uniforms.coalPaint = { value: paint };
      shader.uniforms.coalHeat = { value: heat };
      shader.uniforms.coalTile = { value: end ? 6 + variety % 4 : variety % 6 };
      shader.fragmentShader = 'uniform sampler2D coalPaint, coalHeat; uniform float coalTile;\n'
        + coalAtlasUV + coalEmission + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 st = ${end ? 'woodUV' : '1. - abs(mod(woodUV * vec2(1.25, 1.12), 2.) - 1.)'};
        vec2 at = coalCell(coalTile, st, vec2(4., 3.));
        vec3 chip = texture2D(coalPaint, at).rgb;
        float mask = texture2D(coalHeat, at).r;
        float grain = sqrt(dot(chip, vec3(0.28, 0.53, 0.19)));
        float remaining = 1.12 - 1.32 * smoothstep(0.52, 1., woodBurn);
        if (woodEdge + (0.28 - grain) * 0.25 > remaining) discard;
        float scorch = smoothstep(0.03, 0.59, woodBurn + (0.27 - grain) * 0.60);
        float opening = smoothstep(0.26, 0.77, woodBurn);
        outgoingLight = mix(outgoingLight, chip * 0.78 + opening * incandescence(mask, 0.27 + opening * 0.79), scorch);
        #include <opaque_fragment>`);
    };
    owned.push(mat);
    return mat;
  }
  const [wood, leaves] = limb.meshes;
  wood.material = Array.isArray(wood.material)
    ? wood.material.map((material, i) => coating(material, i === 1 ? 'end' : 'grain'))
    : coating(wood.material, 'grain');
  const foliage = limb.harvestFoliage ?? leaves;
  if (!foliage && limb.cards.length)
    throw new Error('scorchLimb: отсутствует листва отделённой ветви');
  foliage?.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(material => coating(material, 'leaf'))
      : coating(mesh.material, 'leaf');
    mesh.castShadow = false;
  });
  return { burn, dispose() { for (const m of owned) m.dispose(); } };
}

// Единый контроллер хоздвора (плитняк + поленница + костёр) — работает одинаково на стенде (wood-stand.js) и в игре (main.js).
export function createWoodyard({ scene, origin = new THREE.Vector3(), yaw = 0, withFence = true, withPaving = true, Smoke, rnd = generator(42), onNotice = () => {}, onPileCount = () => {} }) {
  const root = new THREE.Group();
  root.position.copy(origin);
  root.rotation.y = yaw;
  scene.add(root);

  const paving = withPaving ? makeYardPaving() : null;
  if (paving) root.add(paving.mesh);
  const pad = withPaving ? makeDropPad() : null;
  const padPosition = { ...PAD_AT };
  if (pad) root.add(pad.mesh);
  if (withFence) root.add(buildBackFence());

  const campfire = buildCampfire(FIRE_POS, FIRE_SIDE, generator(394), { Smoke });
  root.add(campfire.group);
  const fire = campfire.group.position;
  let pileDirection = 1;

  function placeByGate(center, side, yaw = -Math.PI / 2) {
    if (!paving) throw new Error('placeByGate: площадка не создана для этой сцены');
    root.rotation.y = yaw;
    pileDirection = side;
    paving.mesh.position.x = PAVING_POS.x * side;
    fire.x = FIRE_POS.x * side;
    padPosition.x = PAD_AT.x * side;
    pad.mesh.position.x = padPosition.x;
    const offset = new THREE.Vector3(paving.mesh.position.x, 0, paving.mesh.position.z)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    root.position.set(center.x - offset.x, center.y, center.z - offset.z);
    root.updateMatrixWorld(true);
  }

  const PILE_COLS = 10, PILE_ROWS = 8, SLOT_R = 0.105;
  const piles = [], flyingLogs = [], burningItems = [], stackedObjects = [], dustPuffs = [];
  const fuelStaging = new THREE.Group();
  fuelStaging.visible = false;
  root.add(fuelStaging);
  const acceptedWood = new WeakSet();
  let flyingLog = null, burningFuel = null;

  function updateCount() {
    const count = piles.reduce((sum, pile) => sum + pile.count, 0);
    onPileCount(count, piles.length);
  }

  function addNewWoodpile() {
    const idx = piles.length, pos = PILE_POS.clone();
    pos.x -= pileDirection * idx * (PILE_SIZE.w + 0.22);
    const frame = buildWoodpileFrame(pos);
    root.add(frame);
    const slots = [], innerLeft = pos.x - PILE_SIZE.w / 2 + 0.15 + SLOT_R;
    const baseY = 0.125 + SLOT_R, rowDy = SLOT_R * 1.74, zCenter = pos.z;
    for (let r = 0; r < PILE_ROWS; r++) {
      const odd = r % 2 === 1, cols = odd ? PILE_COLS - 1 : PILE_COLS, xOff = odd ? SLOT_R : 0;
      for (let c = 0; c < cols; c++) {
        slots.push({ x: innerLeft + xOff + c * (SLOT_R * 2.02), y: baseY + r * rowDy, zCenter });
      }
    }
    const pile = { index: idx + 1, pos, frame, slots, count: 0 };
    piles.push(pile);
    return pile;
  }

  function removeWood(object) {
    object.removeFromParent();
    object.traverse((child) => {
      disposeOwnedGeometry(child.geometry);
      if (child.isInstancedMesh) child.dispose();
    });
  }

  function removeFuel(fuel) {
    removeWood(fuel.object);
    fuel.coatings?.forEach(layer => layer.dispose());
  }

  function makeDustPuff(position) {
    const count = 9, positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = rnd() * Math.PI * 2, radius = rnd() * 0.075;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = rnd() * 0.025;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xc3a77f, size: 0.028, transparent: true, opacity: 0.64, depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.position.copy(position);
    root.add(points);
    dustPuffs.push({ points, age: 0 });
  }

  function reset() {
    while (piles.length) removeWood(piles.pop().frame);
    while (stackedObjects.length) removeWood(stackedObjects.pop());
    while (burningItems.length) burningItems.pop().forEach(removeFuel);
    for (const { points } of dustPuffs) {
      points.removeFromParent();
      points.geometry.dispose();
      points.material.dispose();
    }
    dustPuffs.length = 0;
    flyingLog = burningFuel = null;
    campfire.reset();
    flyingLogs.length = 0;
    addNewWoodpile();
    updateCount();
  }
  reset();

  function dropZoneAt(worldPos) {
    root.updateMatrixWorld();
    const local = root.worldToLocal(worldPos.clone());
    if (isOnEmberBed(local.x - fire.x, local.z - fire.z)) return 'embers';
    if (Math.abs(local.x - padPosition.x) <= DROP_PAD.x && Math.abs(local.z - padPosition.z) <= DROP_PAD.z) return 'paving';
    return null;
  }

  function canWalk(wx, wz) {
    root.updateMatrixWorld();
    const local = root.worldToLocal(new THREE.Vector3(wx, root.position.y, wz));
    return !blocksYard(local, piles, fire);
  }

  function clampPlayer(pos) {
    root.updateMatrixWorld();
    const local = root.worldToLocal(pos.clone());
    const push = (center, block) => {
      const dx = local.x - center.x, dz = local.z - center.z;
      if (!(Math.abs(dx) < block && Math.abs(dz) < block)) return;
      if (block - Math.abs(dx) < block - Math.abs(dz)) local.x = center.x + (dx >= 0 ? block : -block);
      else local.z = center.z + (dz >= 0 ? block : -block);
    };
    push(fire, FIRE_SIDE * 0.46 + 0.35);
    for (const pile of piles) push(pile.pos, Math.max(PILE_SIZE.w, PILE_SIZE.d) / 2 + BODY_RADIUS);
    pos.copy(root.localToWorld(local));
  }

  function observationPoint() {
    root.updateMatrixWorld(true);
    const pile = piles[0];
    const position = root.localToWorld(pile.pos.clone().add(new THREE.Vector3(
      PAD_AT.x - PILE_POS.x, 0, PAD_AT.z - PILE_POS.z,
    )));
    const front = root.localToWorld(pile.pos.clone().add(new THREE.Vector3(0, 0, PILE_SIZE.d / 2)));
    const fire = campfire.group.getWorldPosition(new THREE.Vector3());
    const target = front.add(fire).multiplyScalar(0.5);
    return { position, target };
  }

  function sendToCampfire(body, customNotice = null) {
    if (!body.items && !body.wood) classifyLimbBody(body);
    const items = body.items ?? [body];
    if (!Array.isArray(items) || !items.length) throw new Error('sendToCampfire: нет древесины для сжигания');
    const objects = new Set();
    for (const item of items) {
      if (!item.object?.isObject3D || !item.wood || !Number.isFinite(item.wood.mass) || item.wood.mass <= 0)
        throw new Error('sendToCampfire: некорректное тело или масса древесины');
      if ((item.wood.kind === 'branch' || item.wood.kind === 'twig') && !item.limb && !item.limbs?.length)
        throw new Error('sendToCampfire: ветвь должна сохранить исходную геометрию Limb');
      if (objects.has(item.object) || acceptedWood.has(item.object))
        throw new Error('sendToCampfire: древесина уже принята');
      objects.add(item.object);
    }
    const small = [];
    root.updateMatrixWorld(true);
    for (const item of items) {
      acceptedWood.add(item.object);
      const local = new THREE.Vector2((rnd() - 0.5) * 0.62, (rnd() - 0.5) * 0.50).clampLength(0, 0.34);
      const support = campfire.heightAt(local.x, local.y);
      const targetPos = new THREE.Vector3(fire.x + local.x, support + item.wood.radius, fire.z + local.y);
      const yaw = rnd() * Math.PI * 2;
      const targetQuat = new THREE.Quaternion().setFromUnitVectors(
        item.wood.cutDir, new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)),
      );
      fuelStaging.attach(item.object);
      const fuel = {
        object: item.object, limbs: item.limbs ?? [item.limb], wood: item.wood, local, yaw,
        mass: item.wood.mass, length: item.wood.length, reach: item.reach ?? item.wood.length / 2,
        targetPos, targetQuat, baseScale: item.object.scale.clone(),
        flyT: 0, burnT: 0, flyDuration: FUEL_DROP_DURATION,
        burnDuration: item.wood.kind === 'twig' ? 4.2 : 6.8,
        coatings: null, deposited: false,
      };
      if (fuel.mass < 1.5 && fuel.length <= 1.5) small.push(fuel);
      else burningItems.push([fuel]);
    }
    // Делим поровну, чтобы в конце не горел один прутик.
    const bundles = Array.from({length: Math.ceil(small.length / 8)}, () => []);
    small.forEach((fuel,i) => bundles[i % bundles.length].push(fuel));
    burningItems.push(...bundles);
    if (body.items) body.object.removeFromParent();
    onNotice(customNotice ?? (body.items ? `В костёр отправлено частей древесины: ${items.length}` : `В костёр: ${body.wood.title}`));
  }

  function acceptLogIntoWoodpile(body, notify = true) {
    if (!body.wood) classifyLimbBody(body);
    if (acceptedWood.has(body.object)) throw new Error('acceptLogIntoWoodpile: древесина уже принята');
    acceptedWood.add(body.object);
    root.updateMatrixWorld();
    root.attach(body.object);
    // Если полено толще ячейки поленницы (например, толстый комель у корня), аккуратно подгоняем его поперечник под соту SLOT_R,
    // чтобы оно не проваливалось сквозь настил и не пересекало соседние брёвна
    if (body.wood.radius > SLOT_R * 1.04) {
      const s = SLOT_R / body.wood.radius;
      const d = body.wood.cutDir;
      body.object.scale.set(
        Math.abs(d.x) > 0.7 ? 1 : s,
        Math.abs(d.y) > 0.7 ? 1 : s,
        Math.abs(d.z) > 0.7 ? 1 : s,
      );
    }

    let pile = piles[piles.length - 1];
    if (pile.count >= pile.slots.length) pile = addNewWoodpile();
    const slot = pile.slots[pile.count++];
    const spawnedNext = pile.count >= pile.slots.length;
    if (spawnedNext) addNewWoodpile();

    const targetPos = new THREE.Vector3(slot.x, slot.y, slot.zCenter);
    const alignToZ = new THREE.Quaternion().setFromUnitVectors(body.wood.cutDir, new THREE.Vector3(0, 0, 1));
    const rollQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (rnd() - 0.5) * Math.PI * 2);
    const targetQuat = rollQuat.multiply(alignToZ);

    stackedObjects.push(body.object);
    body.object.removeFromParent();
    flyingLogs.push({
      object: body.object,
      fromPos: targetPos.clone().add(new THREE.Vector3(0, LOG_APPEAR_HEIGHT, 0)),
      toPos: targetPos,
      toQuat: targetQuat,
      t: 0, landed: false,
    });

    updateCount();
    if (notify) {
      onNotice(
        spawnedNext
          ? `Поленница #${pile.index} заполнена! Рядом появилась новая поленница #${pile.index + 1}`
          : `Полено ${body.wood.cm} см уложено в поленницу #${pile.index} срезом к нам`,
      );
    }
  }

  function acceptDroppedBody(body, zone) {
    if (!body.wood) classifyLimbBody(body);
    if (zone === 'paving' && body.wood.fitsPile) acceptLogIntoWoodpile(body, true);
    else sendToCampfire(body);
  }

  let elapsed = 0;
  function tick(dt) {
    elapsed += dt;
    for (let i = dustPuffs.length - 1; i >= 0; i--) {
      const puff = dustPuffs[i];
      puff.age += dt;
      const progress = Math.min(1, puff.age / LOG_DUST_DURATION);
      puff.points.position.y += dt * 0.12;
      puff.points.scale.setScalar(1 + progress * 0.8);
      puff.points.material.opacity = 0.64 * (1 - progress);
      if (progress >= 1) {
        puff.points.removeFromParent();
        puff.points.geometry.dispose();
        puff.points.material.dispose();
        dustPuffs.splice(i, 1);
      }
    }

    if (!flyingLog && flyingLogs.length) {
      flyingLog = flyingLogs[0];
      root.add(flyingLog.object);
      flyingLog.object.position.copy(flyingLog.fromPos);
      flyingLog.object.quaternion.copy(flyingLog.toQuat);
    }
    if (flyingLog) {
      const f = flyingLog;
      f.t = Math.min(LOG_DROP_DURATION + LOG_SETTLE_DURATION, f.t + dt);
      const ease = THREE.MathUtils.smoothstep(f.t, 0, LOG_DROP_DURATION);
      f.object.position.lerpVectors(f.fromPos, f.toPos, ease);
      if (!f.landed && f.t >= LOG_DROP_DURATION) {
        f.landed = true;
        makeDustPuff(f.toPos);
      }
      if (f.landed) {
        const settle = Math.min(1, (f.t - LOG_DROP_DURATION) / LOG_SETTLE_DURATION);
        const angle = LOG_SETTLE_ANGLE * Math.sin(settle * Math.PI * 3) * (1 - settle);
        f.object.quaternion.copy(f.toQuat).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle));
      }
      if (f.t >= LOG_DROP_DURATION + LOG_SETTLE_DURATION) {
        f.object.position.copy(f.toPos);
        f.object.quaternion.copy(f.toQuat);
        flyingLogs.shift();
        flyingLog = null;
      }
    }

    let lit = false;
    if (!burningFuel && burningItems.length) {
      burningFuel = burningItems[0];
      const mass = burningFuel.reduce((sum,b) => sum + b.mass, 0);
      for (const b of burningFuel) {
        if (burningFuel.length > 1) b.burnDuration = Math.min(6.8, 4.2 + .5 * mass);
        b.targetPos.y = campfire.heightAt(b.local.x, b.local.y) + b.wood.radius;
        root.add(b.object);
        b.object.position.copy(b.targetPos).add(new THREE.Vector3(0, FUEL_APPEAR_HEIGHT, 0));
        b.object.quaternion.copy(b.targetQuat);
      }
    }
    if (burningFuel) for (const b of burningFuel) {
      if (b.flyT < 1) {
        b.flyT = Math.min(1, b.flyT + dt / b.flyDuration);
        const ease = THREE.MathUtils.smoothstep(b.flyT, 0, 1);
        b.object.position.y = b.targetPos.y + FUEL_APPEAR_HEIGHT * (1 - ease);
      } else {
        b.burnT += dt / b.burnDuration;
        const p = Math.min(1, b.burnT);
        if (!b.coatings) {
          b.coatings = b.limbs.map(limb => scorchLimb(limb, b.reach));
          campfire.ignite(b.local.x, b.local.y);
        }
        lit = true;
        for (const layer of b.coatings) layer.burn.value = p;
        const collapse = THREE.MathUtils.smoothstep(p, 0.62, 1);
        const scale = 1 - 0.82 * collapse;
        b.object.scale.copy(b.baseScale).multiplyScalar(scale);
        b.object.position.y = b.targetPos.y - collapse * 0.095;
        if (!b.deposited && p >= 1) {
          campfire.deposit(b.local.x, b.local.y, b.mass, b.yaw, b.length);
          b.deposited = true;
        }
      }
    }
    if (burningFuel?.every(b => b.deposited)) {
      burningItems.shift().forEach(removeFuel);
      burningFuel = null;
      onNotice('Древесина прогорела. На месте излома осели свежие угли.', 2700);
    }

    campfire.tick(dt, elapsed, lit);
  }

  return {
    root,
    paving,
    pad,
    campfire,
    piles,
    placeByGate,
    observationPoint,
    dropZoneAt,
    canWalk,
    clampPlayer,
    sendToCampfire,
    acceptLogIntoWoodpile,
    acceptDroppedBody,
    tick,
    reset,
  };
}
