import * as THREE from 'three';
import { mapleRadii, variantsPerRadius } from './maple-library.js';
import { attachGame } from './main.js';
import { tiles, soften } from './surface.js';
import { blow, stepWind, wind } from './wind.js';
import { ringHeights, pointAzimuth, shortestPointDelta, wrapPointIndex, trunkSurfacePoint } from './engineering-geometry.js';
import { pointAt, girth } from './maple.js';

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
  let engineeringMarkerCrouch = null;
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
      for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)]) {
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
              kind: 'branch', key: `branch:${stemIndex}:${axisIndex}:${s.toFixed(3)}`,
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
          const material = new THREE.MeshBasicMaterial({ color: 0xe9e0c8, depthTest: true, depthWrite: false });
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
          color: 0xead8af, transparent: true, opacity: 0.46, depthTest: true,
        }));
        engineeringMarkers.add(ring);
      }
    }
    const branch = game.active ? findEngineeringBranchTarget(tree) : null;
    if (branch) {
      branch.marker = new THREE.Mesh(engineeringMarkerGeometry, new THREE.MeshBasicMaterial({
        color: 0xe9e0c8, depthTest: true, depthWrite: false,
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
      $('engineering-branch').disabled = false;
    } else {
      $('engineering-branch').disabled = true;
    }
    scene.add(engineeringMarkers);
    engineeringMarkerCrouch = game.probe().player.crouch;
    updateEngineeringMarkers();
  }
  function updateEngineeringMarkers() {
    const selected = targetForSelection();
    for (const point of engineeringPoints) {
      const active = point === selected;
      point.marker.scale.setScalar(active ? 1.65 : 1);
      point.marker.material.color.setHex(active ? 0xb93e2e : 0xe9e0c8);
    }
  }
  function updateEngineeringOcclusion() {
    if (!engineering || engineeringPhase !== 'point' || !engineeringOrbit || engineeringOrbit.elapsed < 1) return;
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
    const position = new THREE.Vector3(
      engineeringOrbit.tree.base.x + center.x + Math.cos(engineeringOrbit.angle) * 0.86,
      0,
      engineeringOrbit.tree.base.z + center.z + Math.sin(engineeringOrbit.angle) * 0.86,
    );
    const direction = engineeringOrbit.focus.clone().sub(position.clone().setY(1.7));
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
    $('engineering-confirm').textContent = 'Зафиксировать точку';
    $('engineering-state').textContent = engineeringPhase === 'point' ? 'Выбери точку на коре' : 'Пила приложена к точке';
    const crouched = game.probe().player.crouch;
    $('engineering-crouch').textContent = crouched ? 'Встать' : 'Присесть';
    $('engineering-crouch').setAttribute('aria-pressed', String(crouched));
    $('engineering-description').textContent = engineeringPhase === 'point'
      ? targetForSelection().kind === 'branch'
        ? `${targetForSelection().y.toFixed(2)} м · точка на ветви · сторона ${engineeringCameraPoint + 1} из 8`
        : `${targetForSelection().y.toFixed(2)} м · ${engineeringPoint + 1} из 8 · кольцо через 15 см`
      : `Контакт остаётся в той же точке · наклон шины ${engineeringTilt}°`;
    for (const button of stand.querySelectorAll('[data-engineering-angle]'))
      button.setAttribute('aria-pressed', String(Number(button.dataset.engineeringAngle) === engineeringTilt));
    updateEngineeringMarkers();
    const plan = $('engineering-plan');
    plan.setAttribute('transform', `rotate(${-engineeringTilt} 122 77)`);
    stand.querySelector('.engineering-plate text:last-child').textContent = `прогноз ${engineeringTilt}°`;
    const ringIndices = engineeringRingIndices(), ringPosition = ringIndices.indexOf(engineeringRing);
    if (ringPosition < 0) throw new Error(`Выбранное кольцо ${engineeringRing} недоступно в текущем положении игрока`);
    $('engineering-up').disabled = Boolean(engineeringBranchTarget) || ringPosition === ringIndices.length - 1;
    $('engineering-down').disabled = Boolean(engineeringBranchTarget) || ringPosition === 0;
  }
  function moveEngineeringPoint(delta) {
    if (engineeringPhase !== 'point') return;
    engineeringCameraPoint = wrapPointIndex(engineeringCameraPoint, delta);
    if (!engineeringBranchTarget) engineeringPoint = engineeringCameraPoint;
    beginEngineeringOrbit();
    syncEngineeringUI();
  }
  function moveEngineeringRing(delta) {
    if (engineeringPhase !== 'point') return;
    engineeringBranchTarget = null;
    const ringIndices = engineeringRingIndices(), ringPosition = ringIndices.indexOf(engineeringRing);
    if (ringPosition < 0) throw new Error(`Выбранное кольцо ${engineeringRing} недоступно в текущем положении игрока`);
    engineeringRing = ringIndices[THREE.MathUtils.clamp(ringPosition + delta, 0, ringIndices.length - 1)];
    engineeringCameraPoint = engineeringPoint;
    beginEngineeringOrbit();
    syncEngineeringUI();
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
    beginEngineeringOrbit();
    syncEngineeringUI();
  }
  function toggleEngineeringCrouch() {
    if (engineeringPhase !== 'point') return;
    game.setEngineeringCrouch(!game.probe().player.crouch);
    refreshEngineeringAccess();
  }
  function selectEngineeringBranch() {
    if (engineeringPhase !== 'point') return;
    const target = engineeringPoints.find(point => point.kind === 'branch');
    if (!target) throw new Error('Стенд инженерного пиления не нашёл доступную точку на ветви');
    engineeringBranchTarget = target;
    beginEngineeringOrbit();
    syncEngineeringUI();
  }
  function confirmEngineeringPoint() {
    if (engineeringPhase !== 'point') return;
    engineeringPhase = 'tilt';
    engineeringTilt = -30;
    const point = targetForSelection();
    game.setEngineeringCut({ ...point, tilt: engineeringTilt });
    syncEngineeringUI();
  }
  function setEngineeringTilt(degrees) {
    if (engineeringPhase !== 'tilt') return;
    engineeringTilt = degrees;
    game.setEngineeringCut({ ...targetForSelection(), tilt: degrees });
    syncEngineeringUI();
  }
  function returnToEngineeringPoints() {
    if (engineeringPhase !== 'tilt') return;
    game.clearEngineeringCut();
    engineeringPhase = 'point';
    if (engineeringMarkerCrouch !== game.probe().player.crouch) {
      refreshEngineeringAccess();
      return;
    }
    syncEngineeringUI();
  }
  function selectVisibleEngineeringPoint(event) {
    if (!engineering || engineeringPhase !== 'point' || event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    const pointerId = event.pointerId;
    const finish = (up) => {
      canvas.removeEventListener('pointerup', finish);
      if (up.pointerId !== pointerId || Math.hypot(up.clientX - start.x, up.clientY - start.y) > 10) return;
      const rect = canvas.getBoundingClientRect();
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(
        ((up.clientX - rect.left) / rect.width) * 2 - 1,
        -((up.clientY - rect.top) / rect.height) * 2 + 1,
      ), camera);
      const hits = raycaster.intersectObjects([engineeringMarkers, game.probe().trees[0].root], true);
      const point = hits[0]?.object.userData.engineeringPoint;
      if (!point) return;
      engineeringStem = point.stemIndex;
      if (point.kind === 'branch') {
        engineeringBranchTarget = point;
      } else {
        engineeringBranchTarget = null;
        engineeringRing = point.ringIndex;
        engineeringPoint = point.pointIndex;
        engineeringCameraPoint = point.pointIndex;
      }
      beginEngineeringOrbit();
      syncEngineeringUI();
    };
    canvas.addEventListener('pointerup', finish, { once: true });
  }
  if (engineering) {
    $('engineering-left').addEventListener('click', () => moveEngineeringPoint(-1));
    $('engineering-right').addEventListener('click', () => moveEngineeringPoint(1));
    $('engineering-up').addEventListener('click', () => moveEngineeringRing(1));
    $('engineering-down').addEventListener('click', () => moveEngineeringRing(-1));
    $('engineering-branch').addEventListener('click', selectEngineeringBranch);
    $('engineering-crouch').addEventListener('click', toggleEngineeringCrouch);
    $('engineering-confirm').addEventListener('click', confirmEngineeringPoint);
    $('engineering-back').addEventListener('click', returnToEngineeringPoints);
    $('engineering-reset').addEventListener('click', async () => {
      await reset();
      engineeringStem = 0; engineeringRing = 7; engineeringPoint = 6;
      engineeringCameraPoint = 6; engineeringBranchTarget = null;
      engineeringPhase = 'point';
      engineeringOrbit = null;
      game.enter({ x: 0, z: -0.86 }, Math.PI, false, false);
      buildEngineeringMarkers();
      beginEngineeringOrbit();
      syncEngineeringUI();
    });
    for (const button of stand.querySelectorAll('[data-engineering-angle]'))
      button.addEventListener('click', () => setEngineeringTilt(Number(button.dataset.engineeringAngle)));
    const cutButton = $('engineering-cut');
    let cutPointer = null;
    cutButton.addEventListener('pointerdown', (event) => {
      if (engineeringPhase !== 'tilt' || cutPointer !== null) return;
      event.preventDefault();
      cutPointer = event.pointerId;
      cutButton.setPointerCapture(cutPointer);
      game.press();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) cutButton.addEventListener(type, (event) => {
      if (event.pointerId !== cutPointer) return;
      cutPointer = null;
      game.release();
    });
    cutButton.addEventListener('click', (event) => {
      if (event.detail !== 0 || engineeringPhase !== 'tilt') return;
      game.press();
      setTimeout(() => game.release(), 240);
    });
    canvas.addEventListener('pointerdown', selectVisibleEngineeringPoint);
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
    for (const [leaves, original] of engineeringDimmedLeaves) {
      leaves.material = original;
      delete leaves.userData.engineeringOriginalMaterial;
    }
    engineeringDimmedLeaves.clear();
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
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setPixelRatio(compareCrowns ? Math.min(devicePixelRatio, 2, 2048 / width) : Math.min(1, 800 / width, 460 / height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  await reset();
  if (engineering) {
    document.title = 'Инженерное пиление · Timber Rogue';
    game.enter({ x: 0, z: -0.86 }, Math.PI, false, false);
    buildEngineeringMarkers();
    beginEngineeringOrbit();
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
    if (engineering && engineeringPhase === 'point' && engineeringMarkerCrouch !== game.probe().player.crouch)
      refreshEngineeringAccess();
    if (engineering) stepEngineeringOrbit(dt);
    else if (!game.active) orbit(dt);
    if (engineering) updateEngineeringOcclusion();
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
