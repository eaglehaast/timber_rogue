import * as THREE from 'three';
import { mapleRadii, variantsPerRadius } from './maple-library.js';
import { attachGame } from './main.js';
import { tiles, soften } from './surface.js';
import { blow, stepWind, wind } from './wind.js';
import { ringHeights, pointAzimuth, shortestPointDelta, trunkSurfacePoint } from './engineering-geometry.js';
import { pointAt, girth } from './maple.js';
import { engineeringStartAction, engineeringDragAction } from './engineering-input.js';

const $ = id => document.getElementById(id);
const floor = () => 0;
const [grass] = tiles(['assets/textures/grass-clover.jpg']);

function clearing(scene) {
  const sky = document.createElement('canvas');
  sky.width = 2; sky.height = 256;
  const ctx = sky.getContext('2d'), gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#b3cfd2');
  gradient.addColorStop(0.36, '#e0e4d4');
  gradient.addColorStop(1, '#e0e4d4');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 256);
  scene.background = new THREE.CanvasTexture(sky);
  scene.background.colorSpace = THREE.SRGBColorSpace;
  scene.fog = new THREE.Fog(0xe0e4d4, 24, 69);
  addLawn(scene,200);
  clearingLight(scene);
}

function addLawn(scene,size) {
  grass.repeat.set(size/2, size/2);
  const mat = soften(new THREE.MeshLambertMaterial({ map: grass, color: 0xd2c9af }), {
    cells: [5, 4], contrast: 0.50, saturation: 0.47, scales: [0.10, 0.44], low: [0.68, 0.73, 0.60], high: [1.04, 1.0, 0.88],
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

function clearingLight(scene) {
  const sun = new THREE.DirectionalLight(0xffedcc, 1.7);
  sun.position.set(-8, 15, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 15, bottom: -13, far: 48 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.00025;
  scene.add(sun, new THREE.HemisphereLight(0xfff5dd, 0x858e78, 1.23));
}

export async function startFallStand({ engineering = false } = {}) {
  const canvas = $('scene'), stand = $(engineering ? 'engineering-stand' : 'fall-stand'), action = $('fell-tree'), manual = $('fall-saw'), label = $('fall-state');
  canvas.setAttribute('aria-label', 'Один клён на поляне. Перетащи мышью, чтобы облететь дерево.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.07, 150);
  const compareCrowns = new URLSearchParams(location.search).has('crowns');
  let houseBounds;
  if (compareCrowns) {
    const [{planHouse,buildHouse},{makeWorld,RINGS},{driftClouds}] = await Promise.all([
      import('./house.js'),import('./world.js'),import('./sky.js')]);
    camera.far = 400;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const world = await makeWorld(renderer,scene,[RINGS.far],{raysEnabled:false});
    driftClouds(0);
    world.light(camera);
    addLawn(scene,2*RINGS.far[1]);
    const house = buildHouse(planHouse(1,{doorWall:'right'}));
    house.position.set(5,0,-11);
    house.rotation.y = -.35;
    scene.add(house);
    houseBounds = new THREE.Box3().setFromObject(house).expandByScalar(.3);
  } else {
    clearing(scene);
    if (engineering) {
      const [{ planHouse, buildHouse }, { makeFence }] = await Promise.all([import('./house.js'), import('./fence.js')]);
      const house = buildHouse(planHouse(1, { doorWall: 'right' }));
      house.position.set(5, 0, -11);
      house.rotation.y = -0.35;
      scene.add(house, makeFence({ open: () => false }));
    }
  }
  const query = new URLSearchParams(location.search);
  const supportFixture = query.has('support');
  let drawCrowns, sample;
  let radius = .12, seed = Number(query.get('seed') ?? 27) >>> 0;
  if (compareCrowns) {
    const picker = $('crown-sample');
    for (const cm of mapleRadii) for (let i=0;i<variantsPerRadius;i++) {
      picker.add(new Option(cm+' см · форма '+(i+1),cm+'-'+i));
    }
    picker.value = query.get('sample') ?? '12-0';
    if (!picker.value) throw new Error('Неизвестный образец клёна');
    const [cm,variant] = picker.value.split('-').map(Number);
    radius = cm/100;
    seed = 27 - (27 % variantsPerRadius) + variant;
    const {loadCrownSample,crownStudy} = await import('./crown-study.js');
    sample = await loadCrownSample(picker.value);
    const choices = ['crown-choice','leaf-palette','crown-view'];
    for (const id of choices) {
      const control = $(id);
      if ([...control.options].some(option => option.value === query.get(id))) control.value = query.get(id);
    }
    drawCrowns = await crownStudy(undefined,sample);
    picker.onchange = () => {
      const url = new URL(location.href);
      url.searchParams.set('sample',picker.value);
      for (const id of choices) url.searchParams.set(id,$(id).value);
      location.assign(url);
    };
    document.title = 'Мастерская кроны · Timber Rogue';
    stand.querySelector('h1').textContent = 'Мастерская кроны';
    $('crown-controls').hidden = false;
    $('crown-choice').onchange = () => { renderer.shadowMap.needsUpdate = true; };
    $('crown-view').onchange = () => {
      const value = $('crown-view').value;
      view.dist = value === 'trunk' ? 2.6 : value === 'shoot' ? .92 : value === 'under' ? 5 : Number(value);
      if (value === 'shoot') view.yaw = .12;
      view.pitch = value === 'under' ? -1.28 : 0.12;
    };
  }
  const view = { yaw: 0.12, pitch: 0.12, dist: 22.2, focus: new THREE.Vector3(0, 4.35, 0) };
  const target = view.focus.clone(), direction = new THREE.Vector3(1, 0, 0), fixtureDirection = new THREE.Vector3();
  let stage = 'ready', afterHit = -1, follow = 0, samples = null, maxBodies = 0, seeFall = false, broken = 0;
  const shootFocus = new THREE.Vector3().fromArray(sample?.focus ?? [0,0,0]);
  const trunkFocus = new THREE.Vector3(0,1.15,0);
  if (compareCrowns) $('crown-view').onchange();
  const study = {
    compareCrowns,
    engineering,
    onFall(u, separation) {
      direction.copy(u);
      stage = 'falling';
      if (engineering) {
        engineeringMarkers.visible = false;
        restoreEngineeringLeaves();
        stand.querySelector('.engineering-cut-controls').hidden = true;
        $('engineering-state').textContent = 'Дерево падает';
        $('engineering-description').textContent = 'Для нового опыта нажми «Сбросить стенд».';
      }
      if (compareCrowns && ['shoot','trunk'].includes($('crown-view').value)) {
        $('crown-view').value='20';
        $('crown-view').dispatchEvent(new Event('change'));
      }
      $('crown-cut').disabled = true;
      action.disabled = true;
      label.textContent = 'Дерево пошло';
      seeFall = game.active;
      if (seeFall) {
        // Из-под пилы переходим туда, откуда видна вся дуга настоящего падения.
        const side = Math.atan2(-u.z, u.x);
        view.yaw = Math.cos(side - view.yaw) >= 0 ? side : side + Math.PI;
      }
      follow = 0; afterHit = -1; maxBodies = 0;
      samples = { frames: [], peak: 0, separation };
    },
    onImpact(count) {
      afterHit = 0; broken = count;
      label.textContent = count === null ? 'Удар · ветви оседают' : 'Удар · разлетается листва';
    },
    onHold() {
      label.textContent = 'Клён завис на древесине соседа';
    },
    onResume() {
      label.textContent = 'Опора потеряна · клён продолжает падать';
    },
    onLand() {
      stage = 'down';
      action.disabled = false; action.textContent = 'Повторить падение';
      label.textContent = broken === null ? 'Ствол на земле' : 'Ствол на земле · отломилось ветвей: ' + broken;
    },
  };
  const game = attachGame({ scene, camera, ground: floor, groundNormal: (x, z, out) => out.set(0, 1, 0),
    walkable: (x, z) => Math.hypot(x, z) < 25 && !(houseBounds && x >= houseBounds.min.x && x <= houseBounds.max.x && z >= houseBounds.min.z && z <= houseBounds.max.z),
    treePlots: supportFixture ? [{ x: 0, z: 0, r: radius }, { x: 4.4, z: 10.7, r: 0.2 }] : [{ x: 0, z: 0, r: radius }], study });
  let engineeringPoints = [];
  let engineeringMarkers = null;
  let engineeringMarkerGeometry = null;
  let engineeringHitGeometry = null;
  const engineeringDimMaterials = new Map();
  let engineeringDimmedLeaves = new Map();
  let engineeringOcclusionKey = null;
  let engineeringStem = 0, engineeringRing = 7, engineeringPoint = 6, engineeringCameraPoint = 6;
  let engineeringBranchTarget = null, engineeringPhase = 'point', engineeringTilt = -30;
  let engineeringOrbit = null;
  let engineeringWalkFov = null;
  let engineeringMarkerCrouch = null;
  const engineeringMarkerPosition = new THREE.Vector3();
  let engineeringVisibility = 0, engineeringNear = false, engineeringPointer = null, engineeringHoverY = null, engineeringResetting = false;
  const engineeringCuts = new Map();
  const engineeringKey = point => point.kind === 'branch' ? point.key : `${point.stemIndex}:${point.ringIndex}:${point.pointIndex}`;
  const targetForSelection = () => engineeringBranchTarget ?? engineeringPoints.find(point =>
    point.kind !== 'branch' && point.stemIndex === engineeringStem && point.ringIndex === engineeringRing && point.pointIndex === engineeringPoint);
  const engineeringRingIndices = () => {
    const { min, max } = game.engineeringAccessRange();
    return ringHeights().flatMap((height, index) => height >= min && height <= max ? [index] : []);
  };
  function findEngineeringBranchTarget(tree) {
    let best = null;
    const { min, max } = game.engineeringAccessRange();
    for (const [stemIndex, stem] of tree.stems.entries()) {
      for (const [limbIndex, limb] of [stem.crown, ...stem.lows.map(low => low.limb)].entries()) {
        limb.group.updateWorldMatrix(true, false);
        const inverse = limb.group.matrixWorld.clone().invert();
        const localEye = camera.position.clone().applyMatrix4(inverse);
        for (const [axisIndex, part] of limb.parts.entries()) {
          const axis = part.axis;
          if (axis.level === 0) continue;
          const first = Math.max(part.from, limb.root(axis) + 0.06);
          const last = part.to - 0.06;
          if (last <= first) continue;
          for (let s = first; s <= last; s += 0.02) {
            const point = pointAt(axis, s);
            if (point.r < 0.035) continue;
            const toward = localEye.clone().sub(point.p);
            toward.addScaledVector(point.t, -toward.dot(point.t));
            if (toward.lengthSq() < 1e-8) toward.copy(point.n);
            else toward.normalize();
            const azimuth = Math.atan2(toward.dot(point.b), toward.dot(point.n));
            const radial = point.n.clone().multiplyScalar(Math.cos(azimuth))
              .addScaledVector(point.b, Math.sin(azimuth));
            const contact = point.p.clone().addScaledVector(radial, girth(axis, point, azimuth) + 0.006);
            const world = limb.group.localToWorld(contact.clone());
            const distance = world.distanceTo(camera.position);
            if (world.y < min || world.y > max || distance > 1.8) continue;
            const score = distance + Math.abs(world.y - 1.5) * 0.1;
            if (!best || score < best.score) best = {
              kind: 'branch', key: `branch:${stemIndex}:${limbIndex}:${axisIndex}:${s.toFixed(3)}:${azimuth.toFixed(3)}`,
              stemIndex, limb, axis, s, contact, world, y: world.y,
              azimuth, pointIndex: engineeringCameraPoint, score,
            };
          }
        }
      }
    }
    return best;
  }
  function updateEngineeringBranchTarget(target) {
    target.limb.group.updateWorldMatrix(true, false);
    target.world.copy(target.contact).applyMatrix4(target.limb.group.matrixWorld);
    target.marker.position.copy(target.world);
    target.hitTarget.position.copy(target.world);
  }
  function buildEngineeringMarkers() {
    engineeringMarkers?.traverse(object => {
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
      else object.material?.dispose();
    });
    engineeringMarkers?.removeFromParent();
    engineeringMarkerGeometry?.dispose();
    engineeringHitGeometry?.dispose();
    engineeringMarkers = new THREE.Group();
    engineeringMarkerGeometry = new THREE.SphereGeometry(0.018, 10, 8);
    engineeringHitGeometry = new THREE.SphereGeometry(0.065, 8, 6);
    engineeringPoints = [];
    engineeringBranchTarget = null;
    const tree = game.probe().trees[0];
    const heights = ringHeights();
    const { min, max } = game.engineeringAccessRange();
    for (const [stemIndex, stem] of tree.shape.stems.entries()) {
      for (const [ringIndex, y] of heights.entries()) {
        if (y < min || y > max) continue;
        const ringPoints = [];
        for (let pointIndex = 0; pointIndex < 8; pointIndex++) {
          const azimuth = pointAzimuth(pointIndex), outward = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
          const local = trunkSurfacePoint(stem, y, azimuth, 0.006);
          const material = new THREE.MeshBasicMaterial({ color: 0xe9e0c8, transparent: true, opacity: 0, depthTest: true, depthWrite: false });
          const marker = new THREE.Mesh(engineeringMarkerGeometry, material);
          marker.position.set(tree.base.x + local.x, tree.base.y + local.y, tree.base.z + local.z);
          const pointData = { stemIndex, ringIndex, pointIndex, y, azimuth };
          marker.userData.engineeringPoint = pointData;
          engineeringMarkers.add(marker);
          const hitTarget = new THREE.Mesh(engineeringHitGeometry, new THREE.MeshBasicMaterial({
            color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
          }));
          hitTarget.position.copy(marker.position);
          hitTarget.userData.engineeringPoint = pointData;
          engineeringMarkers.add(hitTarget);
          const point = pointData;
          engineeringPoints.push({ ...point, marker, world: marker.position.clone() });
          ringPoints.push(marker.position.clone());
        }
        const ringGeometry = new THREE.BufferGeometry().setFromPoints(ringPoints);
        const ring = new THREE.LineLoop(ringGeometry, new THREE.LineBasicMaterial({
          color: 0xead8af, transparent: true, opacity: 0, depthTest: true,
        }));
        engineeringMarkers.add(ring);
      }
    }
    const branch = game.active ? findEngineeringBranchTarget(tree) : null;
    if (branch) {
      branch.marker = new THREE.Mesh(engineeringMarkerGeometry, new THREE.MeshBasicMaterial({
        color: 0xe9e0c8, transparent: true, opacity: 0, depthTest: true, depthWrite: false,
      }));
      branch.hitTarget = new THREE.Mesh(engineeringHitGeometry, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      }));
      branch.marker.position.copy(branch.world);
      branch.hitTarget.position.copy(branch.world);
      branch.marker.userData.engineeringPoint = branch;
      branch.hitTarget.userData.engineeringPoint = branch;
      engineeringMarkers.add(branch.marker, branch.hitTarget);
      engineeringPoints.push(branch);
    }
    scene.add(engineeringMarkers);
    engineeringMarkerCrouch = game.probe().player.crouch;
    engineeringMarkerPosition.copy(game.probe().player.pos);
    updateEngineeringMarkers();
  }
  function updateEngineeringMarkers() {
    const selected = targetForSelection();
    for (const point of engineeringPoints) {
      const active = engineeringPhase === 'tilt' && point === selected;
      point.marker.scale.setScalar(active ? 1.65 : 1);
      point.marker.material.color.setHex(active ? 0xb93e2e : 0xe9e0c8);
    }
  }
  function fadeEngineeringMarkers(dt) {
    const player = game.probe().player, tree = game.probe().trees[0];
    const distance = Math.hypot(player.pos.x - tree.base.x, player.pos.z - tree.base.z);
    const near = distance < 1.8;
    const changed = near !== engineeringNear;
    if (near && engineeringPhase === 'point' &&
        (!engineeringNear || engineeringMarkerPosition.distanceToSquared(player.pos) > 0.09)) {
      buildEngineeringMarkers();
    }
    engineeringNear = near;
    if (changed && engineeringPhase === 'point') syncEngineeringUI();
    const target = engineeringPhase === 'tilt' ? 1 : THREE.MathUtils.clamp((1.8 - distance) / 0.6, 0, 1);
    engineeringVisibility += (target - engineeringVisibility) * (1 - Math.exp(-8 * dt));
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const pixelSize = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / canvas.clientHeight;
    const selected = engineeringPhase === 'tilt' ? targetForSelection() : null;
    for (const point of engineeringPoints) {
      const depth = point.world.clone().sub(camera.position).dot(forward);
      point.marker.scale.setScalar(Math.max(0, depth) * pixelSize * (point === selected ? 11 : 7) / 0.018);
    }
    engineeringMarkers.traverse(object => {
      if (!object.material || object.userData.engineeringPoint && object.geometry === engineeringHitGeometry) return;
      object.material.opacity = engineeringVisibility * (object.isLine ? 0.46 : 1);
    });
  }
  function updateEngineeringOcclusion() {
    if (!engineering || engineeringPhase !== 'tilt' || !engineeringOrbit || engineeringOrbit.elapsed < 1) return;
    const selected = targetForSelection();
    const key = selected.kind === 'branch' ? selected.key : `${selected.stemIndex}:${selected.ringIndex}:${selected.pointIndex}`;
    if (key === engineeringOcclusionKey) return;
    const tree = game.probe().trees[0], eye = camera.position;
    const ray = selected.world.clone().sub(eye), length = ray.length();
    ray.normalize();
    const raycaster = new THREE.Raycaster(eye, ray, 0, length);
    const leaves = tree.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)])
      .map(limb => limb.meshes[1]).filter(mesh => mesh.visible);
    const next = new Map();
    for (const hit of raycaster.intersectObjects(leaves, false)) {
      if (next.has(hit.object)) continue;
      const original = hit.object.userData.engineeringOriginalMaterial ?? hit.object.material;
      let faded = engineeringDimMaterials.get(original);
      if (!faded) {
        faded = original.clone();
        faded.transparent = true;
        faded.opacity = 0.16;
        faded.alphaTest = 0.01;
        faded.depthWrite = false;
        engineeringDimMaterials.set(original, faded);
      }
      hit.object.material = faded;
      hit.object.userData.engineeringOriginalMaterial = original;
      next.set(hit.object, original);
    }
    for (const [leaves, original] of engineeringDimmedLeaves) {
      if (next.has(leaves)) continue;
      leaves.material = original;
      delete leaves.userData.engineeringOriginalMaterial;
    }
    engineeringDimmedLeaves = next;
    engineeringOcclusionKey = key;
  }
  function restoreEngineeringLeaves() {
    for (const [leaves, original] of engineeringDimmedLeaves) {
      leaves.material = original;
      delete leaves.userData.engineeringOriginalMaterial;
    }
    engineeringDimmedLeaves.clear();
    engineeringOcclusionKey = null;
  }
  function beginEngineeringOrbit(target = targetForSelection()) {
    engineeringOcclusionKey = null;
    const tree = game.probe().trees[0], stem = tree.shape.stems[target.stemIndex];
    const cameraState = game.probe().player;
    const desiredAngle = pointAzimuth(engineeringCameraPoint);
    const startAngle = engineeringOrbit?.angle ?? Math.atan2(cameraState.pos.z - tree.base.z, cameraState.pos.x - tree.base.x);
    const startFocus = engineeringOrbit?.focus?.clone() ?? target.world.clone();
    if (!engineeringPoints.length) throw new Error('Стенд инженерного пиления не построил точки на коре');
    engineeringOrbit = {
      tree, stemIndex: target.stemIndex, y: target.y,
      fromAngle: startAngle, angle: startAngle,
      toAngle: startAngle + shortestPointDelta(startAngle / (Math.PI * 2 / 8), engineeringCameraPoint) * Math.PI / 4,
      fromRadius: Math.hypot(cameraState.pos.x - tree.base.x - stem.center(target.y).x, cameraState.pos.z - tree.base.z - stem.center(target.y).z),
      fromFocus: startFocus, toFocus: target.world.clone(), focus: startFocus,
      elapsed: 0,
    };
    if (!game.active) {
      engineeringOrbit.fromAngle = desiredAngle;
      engineeringOrbit.angle = desiredAngle;
      engineeringOrbit.toAngle = desiredAngle;
      engineeringOrbit.fromFocus.copy(target.world);
      engineeringOrbit.focus.copy(target.world);
    }
  }
  function stepEngineeringOrbit(dt) {
    const branchTarget = engineeringPoints.find(point => point.kind === 'branch');
    if (branchTarget) updateEngineeringBranchTarget(branchTarget);
    if (!engineeringOrbit || !game.active) return;
    const selected = targetForSelection();
    if (selected.kind === 'branch') {
      engineeringOrbit.toFocus.copy(selected.world);
    }
    engineeringOrbit.elapsed = Math.min(1, engineeringOrbit.elapsed + dt / 0.42);
    const t = 1 - (1 - engineeringOrbit.elapsed) ** 3;
    engineeringOrbit.angle = engineeringOrbit.fromAngle + (engineeringOrbit.toAngle - engineeringOrbit.fromAngle) * t;
    engineeringOrbit.focus.lerpVectors(engineeringOrbit.fromFocus, engineeringOrbit.toFocus, t);
    const center = engineeringOrbit.stemIndex >= 0
      ? engineeringOrbit.tree.shape.stems[engineeringOrbit.stemIndex].center(engineeringOrbit.y)
      : new THREE.Vector3();
    const radius = THREE.MathUtils.lerp(engineeringOrbit.fromRadius, 0.86, t);
    const position = new THREE.Vector3(
      engineeringOrbit.tree.base.x + center.x + Math.cos(engineeringOrbit.angle) * radius,
      0,
      engineeringOrbit.tree.base.z + center.z + Math.sin(engineeringOrbit.angle) * radius,
    );
    const direction = engineeringOrbit.focus.clone().sub(position.clone().setY(game.probe().player.eye));
    const horizontal = Math.hypot(direction.x, direction.z);
    const yaw = Math.atan2(-direction.x, -direction.z);
    const pitch = Math.atan2(direction.y, horizontal);
    game.setEngineeringPose(position, yaw, pitch);
  }
  function syncEngineeringUI() {
    const pointControls = stand.querySelector('.engineering-target-controls');
    const cutControls = stand.querySelector('.engineering-cut-controls');
    pointControls.hidden = engineeringPhase !== 'point';
    cutControls.hidden = engineeringPhase !== 'tilt';
    document.body.classList.toggle('engineering-working', engineeringPhase === 'tilt');
    $('engineering-state').textContent = engineeringPhase === 'point' ? (engineeringNear ? 'Выбери точку на коре' : 'Подойди к дереву') : 'Пила приложена к точке';
    const crouched = game.probe().player.crouch;
    $('engineering-crouch').textContent = crouched ? 'Встать' : 'Присесть';
    $('engineering-crouch').setAttribute('aria-pressed', String(crouched));
    const activeSaw = engineeringPhase === 'tilt' ? game.probe().saw : null;
    const savedCuts = engineeringPhase === 'tilt' ? engineeringCuts.get(engineeringKey(targetForSelection())) ?? [] : [];
    $('engineering-new-cut').disabled = !activeSaw || activeSaw.depth <= 0;
    $('engineering-previous-cut').hidden = !activeSaw || savedCuts.length === 0 || (savedCuts.length === 1 && savedCuts[0].saw === activeSaw);
    $('engineering-description').textContent = engineeringPhase === 'point'
      ? 'WASD / круг — ходить · перетащи двор, чтобы смотреть · нажми точку'
      : `${targetForSelection().kind === 'branch' ? 'Ветвь' : 'Ствол'} · глубина ${(activeSaw.depth * 100).toFixed(1)} см · наклон ${engineeringTilt.toFixed(1)}° · вверх/вниз — наклон · удерживай рядом — пилить · тяни кору — обойти`;
    updateEngineeringMarkers();
    const plan = $('engineering-plan');
    stand.querySelector('.engineering-plate').hidden = engineeringPhase !== 'tilt' || targetForSelection().kind === 'branch';
    plan.setAttribute('transform', `rotate(${-engineeringTilt} 122 77)`);
    stand.querySelector('.engineering-plate text:last-child').textContent = `прогноз ${engineeringTilt.toFixed(1)}°`;
  }
  function refreshEngineeringAccess() {
    const selectedBranch = Boolean(engineeringBranchTarget);
    const ringIndices = engineeringRingIndices();
    if (!ringIndices.length) throw new Error('В текущем положении игрока нет доступных колец инженерного стенда');
    if (!ringIndices.includes(engineeringRing)) {
      engineeringRing = ringIndices.reduce((nearest, index) =>
        Math.abs(ringHeights()[index] - ringHeights()[engineeringRing]) < Math.abs(ringHeights()[nearest] - ringHeights()[engineeringRing])
          ? index : nearest);
    }
    buildEngineeringMarkers();
    if (selectedBranch) engineeringBranchTarget = engineeringPoints.find(point => point.kind === 'branch') ?? null;
    engineeringCameraPoint = engineeringBranchTarget ? engineeringCameraPoint : engineeringPoint;
    syncEngineeringUI();
  }
  function toggleEngineeringCrouch() {
    if (engineeringPhase !== 'point') return;
    game.setEngineeringCrouch(!game.probe().player.crouch);
    refreshEngineeringAccess();
  }
  function confirmEngineeringPoint() {
    if (engineeringPhase !== 'point') return;
    engineeringWalkFov = camera.fov;
    engineeringPhase = 'tilt';
    const point = targetForSelection();
    const saved = engineeringCuts.get(engineeringKey(point))?.at(-1);
    engineeringTilt = saved?.tilt ?? -30;
    game.setEngineeringCut({ ...point, tilt: engineeringTilt, resume: saved?.saw });
    updateEngineeringFov();
    beginEngineeringOrbit(point);
    syncEngineeringUI();
  }
  function saveEngineeringCut() {
    const saw = game.probe().saw;
    if (!saw.depth) return;
    const key = engineeringKey(targetForSelection()), saved = engineeringCuts.get(key) ?? [];
    const existing = saved.findIndex(item => item.saw === saw);
    if (existing >= 0) saved.splice(existing, 1);
    saved.push({ saw, tilt: engineeringTilt });
    engineeringCuts.set(key, saved);
  }
  function setEngineeringTilt(degrees) {
    if (engineeringPhase !== 'tilt') return;
    const desired = THREE.MathUtils.clamp(degrees, -45, 45);
    const change = game.tiltEngineeringCut(desired - engineeringTilt);
    engineeringTilt = THREE.MathUtils.clamp(engineeringTilt + change, -45, 45);
    syncEngineeringUI();
    if (Math.abs(desired - engineeringTilt) > 0.05)
      $('engineering-description').textContent += ' · наклон ограничен положением шины и пропилом';
  }
  function canLeaveEngineeringCut() {
    if (!game.probe().saw.pinched) return true;
    $('engineering-description').textContent = 'Пила зажата в пропиле. Для нового опыта сбрось стенд.';
    return false;
  }
  function returnToEngineeringPoints() {
    if (stage !== 'ready' || !game.active || engineeringPhase !== 'tilt' || !canLeaveEngineeringCut()) return false;
    saveEngineeringCut();
    game.clearEngineeringCut();
    restoreEngineeringLeaves();
    engineeringPhase = 'point';
    camera.fov = engineeringWalkFov;
    camera.updateProjectionMatrix();
    engineeringOrbit = null;
    if (engineeringMarkerCrouch !== game.probe().player.crouch) {
      refreshEngineeringAccess();
      return true;
    }
    syncEngineeringUI();
    return true;
  }
  function engineeringHit(event) {
    const rect = canvas.getBoundingClientRect(), raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
    const tree = game.probe().trees[0];
    const leaves = new Set(tree.stems.flatMap(stem => [stem.crown, ...stem.lows.map(low => low.limb)]).map(limb => limb.meshes[1]));
    const hits = raycaster.intersectObjects([engineeringMarkers, tree.root], true).filter(hit =>
      !hit.object.isLine && !leaves.has(hit.object) &&
      (hit.object.userData.engineeringPoint || hit.object.material?.opacity !== 0));
    const wood = hits.find(hit => !hit.object.userData.engineeringPoint);
    let point = null, nearest = Infinity;
    for (const hit of hits) {
      const data = hit.object.userData.engineeringPoint;
      if (!data || (wood && hit.distance > wood.distance)) continue;
      const candidate = engineeringPoints.find(item => engineeringKey(item) === engineeringKey(data));
      if (wood && camera.position.distanceTo(candidate.world) > wood.distance + 0.025) continue;
      const projected = candidate.world.clone().project(camera);
      const x = rect.left + (projected.x + 1) * rect.width / 2;
      const y = rect.top + (1 - projected.y) * rect.height / 2;
      const distance = Math.hypot(event.clientX - x, event.clientY - y);
      if (distance < nearest) { nearest = distance; point = candidate; }
    }
    return { point, wood: Boolean(wood) };
  }
  function engineeringInCutZone(event) {
    const rect = canvas.getBoundingClientRect(), projected = targetForSelection().world.clone().project(camera);
    const x = rect.left + (projected.x + 1) * rect.width / 2;
    const y = rect.top + (1 - projected.y) * rect.height / 2;
    return Math.hypot(event.clientX - x, event.clientY - y) <= Math.max(90, Math.min(rect.width, rect.height) * 0.16);
  }
  function selectEngineeringPoint(point) {
    if (engineeringPhase === 'tilt' && !returnToEngineeringPoints()) return;
    engineeringStem = point.stemIndex;
    engineeringBranchTarget = point.kind === 'branch' ? point : null;
    if (!engineeringBranchTarget) {
      engineeringRing = point.ringIndex;
      engineeringPoint = point.pointIndex;
      engineeringCameraPoint = point.pointIndex;
    }
    confirmEngineeringPoint();
  }
  if (engineering) {
    $('engineering-crouch').addEventListener('click', toggleEngineeringCrouch);
    $('engineering-back').addEventListener('click', returnToEngineeringPoints);
    $('engineering-new-cut').addEventListener('click', () => {
      if (stage !== 'ready' || !game.active || engineeringPhase !== 'tilt' || game.probe().saw.depth <= 0 || !canLeaveEngineeringCut()) return;
      saveEngineeringCut();
      game.clearEngineeringCut();
      game.setEngineeringCut({ ...targetForSelection(), tilt: engineeringTilt });
      syncEngineeringUI();
      $('engineering-description').textContent += ' · новый пропил, предыдущий сохранён';
    });
    $('engineering-previous-cut').addEventListener('click', () => {
      if (stage !== 'ready' || !game.active || engineeringPhase !== 'tilt' || !canLeaveEngineeringCut()) return;
      const current = game.probe().saw, key = engineeringKey(targetForSelection());
      const saved = engineeringCuts.get(key) ?? [];
      const index = saved.findIndex(item => item.saw === current);
      const previous = index < 0 ? saved.at(-1) : saved[(index - 1 + saved.length) % saved.length];
      if (!previous || previous.saw === current) return;
      saveEngineeringCut();
      game.clearEngineeringCut();
      engineeringTilt = previous.tilt;
      game.setEngineeringCut({ ...targetForSelection(), tilt: engineeringTilt, resume: previous.saw });
      syncEngineeringUI();
    });
    $('engineering-reset').addEventListener('click', async () => {
      engineeringResetting = true;
      $('engineering-reset').disabled = true;
      if (engineeringPointer) clearTimeout(engineeringPointer.timer);
      engineeringPointer = null;
      if (engineeringPhase === 'tilt') game.release();
      try {
        await reset();
        engineeringStem = 0; engineeringRing = 7; engineeringPoint = 6;
        engineeringCameraPoint = 6; engineeringBranchTarget = null;
        engineeringPhase = 'point';
        engineeringOrbit = null;
        engineeringPointer = null; engineeringHoverY = null; engineeringVisibility = 0; engineeringNear = false;
        engineeringCuts.clear();
        game.enter({ x: 0, z: 2.4 }, 0, document.body.classList.contains('touch'), false);
        game.setEngineeringCrouch(false);
        buildEngineeringMarkers();
        syncEngineeringUI();
        engineeringResetting = false;
      } catch (error) {
        $('engineering-state').textContent = 'Не удалось сбросить стенд';
        $('engineering-description').textContent = `${error.message} · попробуй сбросить ещё раз`;
        throw error;
      } finally {
        $('engineering-reset').disabled = false;
      }
    });
    canvas.addEventListener('pointerdown', event => {
      if (engineeringResetting || stage !== 'ready' || event.button !== 0 || engineeringPointer) return;
      event.preventDefault();
      const { point, wood } = engineeringVisibility > 0.2 ? engineeringHit(event) : { point: null, wood: false };
      const action = engineeringStartAction({
        working: engineeringPhase === 'tilt',
        point: Boolean(point),
        selected: Boolean(point && engineeringPhase === 'tilt' && engineeringKey(point) === engineeringKey(targetForSelection())),
        inZone: engineeringPhase === 'tilt' && engineeringInCutZone(event),
        wood,
      });
      if (action === 'select') {
        selectEngineeringPoint(point);
        return;
      }
      if (action === 'ignore') return;
      engineeringPointer = { id: event.pointerId, action, wood, x: event.clientX, y: event.clientY,
        startX: event.clientX, startY: event.clientY, timer: null };
      if (action === 'pending') {
        const pointer = engineeringPointer;
        pointer.timer = setTimeout(() => {
          if (engineeringPointer !== pointer) return;
          pointer.action = 'cut';
          game.press();
        }, 180);
      }
      engineeringHoverY = null;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (stage !== 'ready' || !game.active) return;
      const pointer = engineeringPointer;
      if (pointer && pointer.id === event.pointerId) {
        const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
        pointer.x = event.clientX; pointer.y = event.clientY;
        if (pointer.action === 'pending') {
          const action = engineeringDragAction(event.clientX - pointer.startX, event.clientY - pointer.startY, pointer.wood);
          if (action !== 'pending') {
            clearTimeout(pointer.timer);
            pointer.action = action;
          }
        }
        if (pointer.action === 'look') game.look(dx * 0.006, dy * 0.004);
        else if (pointer.action === 'orbit') {
          engineeringOrbit.angle -= dx * 0.008;
          engineeringOrbit.fromAngle = engineeringOrbit.toAngle = engineeringOrbit.angle;
          engineeringOrbit.fromRadius = 0.86;
          engineeringOrbit.elapsed = 1;
          engineeringOcclusionKey = null;
        } else if ((pointer.action === 'cut' || pointer.action === 'tilt') && dy) setEngineeringTilt(engineeringTilt - dy * 0.25);
        return;
      }
      if (!engineeringResetting && stage === 'ready' && engineeringPhase === 'tilt' && event.pointerType === 'mouse' && engineeringInCutZone(event)) {
        if (engineeringHoverY !== null) setEngineeringTilt(engineeringTilt - (event.clientY - engineeringHoverY) * 0.25);
        engineeringHoverY = event.clientY;
      } else engineeringHoverY = null;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
      if (!engineeringPointer || engineeringPointer.id !== event.pointerId) return;
      clearTimeout(engineeringPointer.timer);
      if (engineeringPointer.action === 'cut') game.release();
      engineeringPointer = null;
      engineeringHoverY = null;
      if (stage === 'ready' && engineeringPhase === 'tilt' && game.active && game.probe().saw) syncEngineeringUI();
    });
    addEventListener('blur', () => {
      if (engineeringPointer) clearTimeout(engineeringPointer.timer);
      if (engineeringPointer?.action === 'cut') game.release();
      engineeringPointer = null;
      engineeringHoverY = null;
    });
  }
  function observe() {
    if (game.active) game.leave();
    manual.textContent = 'Взять пилу';
    stand.classList.remove('sawing');
    camera.fov = 40;
    camera.updateProjectionMatrix();
  }
  async function reset() {
    observe();
    restoreEngineeringLeaves();
    for (const material of engineeringDimMaterials.values()) material.dispose();
    engineeringDimMaterials.clear();
    stage = 'ready'; samples = null; afterHit = -1; seeFall = false; broken = 0; follow = 0;
    blow(0.3, compareCrowns ? 0.1 : 0, 0.8);
    wind.time = 0;
    await game.regrow(() => (supportFixture ? 0 : seed / 2 ** 32));
    if (engineering) buildEngineeringMarkers();
    if (supportFixture) {
      const [falling, neighbor] = game.probe().trees;
      fixtureDirection.copy(falling.com).setY(0).normalize();
      neighbor.root.rotation.y = -Math.atan2(fixtureDirection.z, fixtureDirection.x);
      neighbor.root.updateMatrixWorld(true);
    }
    renderer.shadowMap.needsUpdate = true;
    if (compareCrowns && $('crown-view').value==='shoot') view.focus.copy(shootFocus);
    else if (compareCrowns && $('crown-view').value==='trunk') view.focus.copy(trunkFocus);
    else view.focus.set(0, 4.35, 0);
    $('crown-cut').disabled = false;
    action.disabled = false; action.textContent = 'Повалить';
    label.textContent = 'Дерево стоит';
  }
  async function start() {
    if (stage === 'falling') return;
    if (stage === 'down') await reset();
    if (supportFixture) direction.copy(fixtureDirection).multiplyScalar(Number($('fall-direction').value));
    else direction.set(Number($('fall-direction').value), 0, 0);
    study.fell(direction.clone());
  }
  if (compareCrowns) $('crown-cut').onclick = () => {
    if (study.cutBranch()) label.textContent = 'Ветвь отделилась';
    $('crown-cut').disabled = true;
  };
  action.addEventListener('click', start);
  $('fall-reset').addEventListener('click', reset);
  manual.addEventListener('click', () => {
    if (game.active) { observe(); return; }
    const down = stage === 'down';
    const side = new THREE.Vector3(-direction.z, 0, direction.x);
    const at = down ? direction.clone().multiplyScalar(1.65).addScaledVector(side, 0.78) : new THREE.Vector3(0, 0, 0.82);
    game.enter(at, down ? Math.atan2(side.x, side.z) : 0, false);
    if (down) game.look(0, 0.85);
    stand.classList.add('sawing');
    manual.textContent = 'Вернуться к обзору · F';
  });
  addEventListener('keydown', e => {
    if (e.repeat || e.target.matches?.('select,input,textarea')) return;
    if (engineering) return;
    if (e.code === 'KeyF' && game.active) observe();
    if (e.code === 'KeyR') reset();
  });
  let pointer = null;
  canvas.addEventListener('pointerdown', e => {
    if (game.active || e.button !== 0) return;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove', e => {
    if (pointer !== e.pointerId || game.active) return;
    view.yaw -= e.movementX * 0.008;
    view.pitch = THREE.MathUtils.clamp(view.pitch + e.movementY * 0.006, -0.03, 1.25);
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = null; });
  canvas.addEventListener('wheel', e => {
    if (game.active) return;
    e.preventDefault();
    view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(e.deltaY * 0.001), compareCrowns ? .5 : 7, 36);
  }, { passive: false });
  const sight = new THREE.Ray(), obstruction = new THREE.Vector3();
  function orbit(dt) {
    if (stage !== 'ready') follow = Math.min(1, follow + dt / 2.4);
    const t = THREE.MathUtils.smoothstep(follow, 0, 1);
    const height = compareCrowns ? 6.7 : 4.35;
    target.copy(direction).multiplyScalar(4.5 * t).setY(height * (1-t) + 1.45*t);
    if (compareCrowns && stage==='ready' && $('crown-view').value==='shoot') target.copy(shootFocus);
    if (compareCrowns && stage==='ready' && $('crown-view').value==='trunk') target.copy(trunkFocus);
    view.focus.lerp(target, -Math.expm1(-7 * dt));
    const dist = view.dist * (1 - 0.14 * t) / Math.min(1, camera.aspect / 1.25);
    const pitch = view.pitch + 0.14 * t;
    const horizontal = Math.cos(pitch) * dist;
    camera.position.set(Math.sin(view.yaw) * horizontal, Math.sin(pitch) * dist, Math.cos(view.yaw) * horizontal).add(view.focus);
    camera.position.y = Math.max(0.65, camera.position.y);
    if (houseBounds) {
      sight.origin.copy(view.focus);
      sight.direction.copy(camera.position).sub(view.focus).normalize();
      if (sight.intersectBox(houseBounds,obstruction) && obstruction.distanceToSquared(view.focus)<camera.position.distanceToSquared(view.focus))
        camera.position.copy(obstruction).addScaledVector(sight.direction,-.2);
    }
    camera.lookAt(view.focus);
  }
  function saveResult() {
    samples.frames.sort((a, b) => a - b);
    const p95 = samples.frames[Math.ceil(samples.frames.length * 0.95) - 1];
    const row = $('fall-result');
    while (row.cells.length > 1) row.deleteCell(1);
    for (const value of [samples.separation.toFixed(1) + ' мс', samples.peak.toFixed(1) + ' мс', p95.toFixed(1) + ' мс', maxBodies]) row.insertCell().textContent = value;
    samples = null;
  }
  let width = 0, height = 0, last = 0, lastShadow = 0;
  function updateEngineeringFov() {
    if (!engineering || engineeringPhase !== 'tilt') return;
    camera.fov = Math.min(105, THREE.MathUtils.radToDeg(2 * Math.atan(
      Math.tan(THREE.MathUtils.degToRad(engineeringWalkFov / 2)) / Math.min(1, camera.aspect),
    )));
    camera.updateProjectionMatrix();
  }
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setPixelRatio(compareCrowns ? Math.min(devicePixelRatio, 2, 2048 / width) : Math.min(1, 800 / width, 460 / height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    updateEngineeringFov();
  }
  await reset();
  if (engineering) {
    document.title = 'Инженерное пиление · Timber Rogue';
    game.enter({ x: 0, z: 2.4 }, 0, document.body.classList.contains('touch'), false);
    buildEngineeringMarkers();
    syncEngineeringUI();
  }
  resize();
  if (engineering) stepEngineeringOrbit(0);
  else orbit(0);
  await renderer.compileAsync(scene, camera);
  stand.hidden = false;
  window.stand = { renderer, scene, camera, game, study, frame };
  function frame(now) {
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) resize();
    const elapsed = last ? now - last : 16.67;
    last = now;
    const dt = Math.min(0.05, elapsed / 1000);
    const begin = performance.now();
    stepWind(dt);
    game.tick(now, dt);
    if (drawCrowns) drawCrowns(study.limbs(),stage === 'down' ? wind.time*.14 : wind.time, study.trunkBark());
    const cost = performance.now() - begin;
    if (seeFall) { seeFall = false; observe(); }
    if (engineering && game.active && engineeringPhase === 'point' && engineeringMarkerCrouch !== game.probe().player.crouch)
      refreshEngineeringAccess();
    if (engineering && game.active && stage === 'ready') fadeEngineeringMarkers(dt);
    if (engineering && game.active && stage === 'ready') stepEngineeringOrbit(dt);
    else if (!game.active) orbit(dt);
    if (engineering && game.active && stage === 'ready') updateEngineeringOcclusion();
    const moving = study.movingBodies();
    if ((stage === 'falling' || moving || game.active || samples) && now - lastShadow >= 32) {
      renderer.shadowMap.needsUpdate = true;
      lastShadow = now;
    }
    if (samples) {
      samples.peak = Math.max(samples.peak, cost);
      samples.frames.push(elapsed);
      maxBodies = Math.max(maxBodies, moving);
      if (afterHit >= 0) {
        afterHit += dt;
        if (afterHit >= 3) saveResult();
      }
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

export function startEngineeringStand() {
  return startFallStand({ engineering: true });
}
