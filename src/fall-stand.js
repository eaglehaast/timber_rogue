import { dropMarks } from './drop-marks.js';
import * as THREE from 'three';
import { mapleKey, mapleRadii, variantsPerRadius } from './maple-library.js';
import { attachGame } from './main.js';
import { makeLawn } from './surface.js';
import { blow, stepWind, wind } from './wind.js';
import { BODY_RADIUS, createWoodyard } from './campfire.js';
import { enterFirstPerson, updateStandView } from './stand-view.js';
import { engineeringYardPlots } from './engineering-yard.js';
import { blocksUtilityPlayer } from './utility-collision.js';
const $ = id => document.getElementById(id);
const floor = () => 0;

function clearingSky(scene, yardScene) {
  const sky = document.createElement('canvas');
  sky.width = 2; sky.height = 256;
  const ctx = sky.getContext('2d'), gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#b3cfd2');
  gradient.addColorStop(0.36, '#e0e4d4');
  gradient.addColorStop(1, '#e0e4d4');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 256);
  const map = new THREE.CanvasTexture(sky);
  map.colorSpace = THREE.SRGBColorSpace;
  if (!yardScene) {
    scene.background = map;
    return;
  }
  // Светлая полоса остаётся у горизонта, даже когда игрок поднимает взгляд к облакам.
  const geometry = new THREE.SphereGeometry(1, 32, 24);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, Math.min(1, .64 + .62 * position.getY(i)));
  const dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, side: THREE.BackSide, depthWrite: false, toneMapped: false,
  }));
  dome.renderOrder = -1;
  scene.add(dome);
  return dome;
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

export async function startFallStand({ engineering = false, intro } = {}) {
  const canvas = $('scene'), stand = $(engineering ? 'engineering-stand' : 'fall-stand'), action = $('fell-tree'), manual = $('fall-saw'), label = $('fall-state');
  canvas.setAttribute('aria-label', engineering ? 'Клён и разметка места пропила' : 'Один клён на поляне. Перетащи мышью, чтобы облететь дерево.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.07, 150);
  const compareCrowns = new URLSearchParams(location.search).has('crowns');
  const supportFixture = new URLSearchParams(location.search).has('support');
  const yardScene = engineering && !compareCrowns && !supportFixture;
  const query = new URLSearchParams(location.search);
  let seed = engineering && !supportFixture ? 27 : Number(query.get('seed') ?? 27) >>> 0;
  if (yardScene && query.has('seed')) {
    const value = query.get('seed');
    if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) throw new RangeError(`Неверное зерно двора: ${value}`);
    seed = Number(value);
  }
  let houseBounds, dome;
  let buildings, blocksBuildings;
  let utilityPlayerObstacles = [];
  let utilityFallObstacles = [];
  const utilityHits = [];
  const obstacles = [], staticBoxes = [];
  if (compareCrowns) {
    const [{planHouse,buildHouse},{makeWorld,RINGS},{driftClouds}] = await Promise.all([
      import('./house.js'),import('./world.js'),import('./sky.js')]);
    const Smoke = engineering ? undefined : (await import('./smoke.js')).Smoke;
    camera.far = 400;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const world = await makeWorld(renderer,scene,[RINGS.far],{raysEnabled:false});
    driftClouds(0);
    world.light(camera);
    scene.add(makeLawn(2 * RINGS.far[1]));
    const plan = planHouse(1,{doorWall:'right'});
    const house = buildHouse(plan, { Smoke });
    house.position.set(5,0,-11);
    house.rotation.y = -.35;
    scene.add(house);
    obstacles.push({ kind: 'house', object: house, x: house.position.x, z: house.position.z, yaw: house.rotation.y, w: plan.w, d: plan.d });
    houseBounds = new THREE.Box3().setFromObject(house).expandByScalar(.3);
  } else {
    dome = clearingSky(scene, yardScene);
    clearingLight(scene);
    if (!yardScene) {
      scene.fog = new THREE.Fog(0xe0e4d4, 24, 69);
      scene.add(makeLawn(200));
    }
    if (engineering) {
      intro?.pictures.batch(14, 19);
      await intro?.stage(14, 'Собираем сруб');
      const [{ planHouse, buildHouse }, { makeFence, YARD }] = await Promise.all([import('./house.js'), import('./fence.js')]);
      const plan = planHouse(1, { doorWall: 'right' });
      const house = buildHouse(plan);
      house.position.set(yardScene ? -13 : 5, 0, yardScene ? 0 : -11);
      house.rotation.y = yardScene ? 0 : -0.35;
      await intro?.stage(21, 'Ставим забор');
      scene.add(house, yardScene ? makeFence() : makeFence({ open: () => false }));
      obstacles.push({ kind: 'house', object: house, x: house.position.x, z: house.position.z, yaw: house.rotation.y, w: plan.w, d: plan.d });
      if (yardScene) {
        // Из дальнего угла двора должно быть видно всё кольцо радиусом 140 м.
        camera.far = 200;
        intro?.pictures.batch(25, 38);
        await intro?.stage(25, 'Рисуем облака и холмы');
        const [{ buildMainYardBuildings, blocksYardBuildings }, { buildVillage }, { yardClouds }, { buildYardUtilities }] = await Promise.all([
          import('./main-yard-buildings.js'), import('./village.js'), import('./yard-clouds.js'), import('./yard-utilities.js'),
        ]);
        const [structures, village, clouds] = await Promise.all([buildMainYardBuildings(seed), buildVillage(seed), yardClouds()]);
        intro?.pictures.batch(0, 0);
        await intro?.stage(39, 'Обустраиваем двор');
        buildings = structures;
        blocksBuildings = blocksYardBuildings;
        scene.add(...buildings.objects, village, clouds);
        staticBoxes.push(...buildings.boxes);
        houseBounds = new THREE.Box3().setFromObject(house);
        staticBoxes.push({ root: house, box: houseBounds.clone() });
        const x = YARD.w / 2, z = YARD.d / 2, h = 1.9, t = .16;
        const box = (minX, minZ, maxX, maxZ) => new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(maxX, h, maxZ));
        staticBoxes.push(...[
          box(-x-t,-z-t,x+t,-z+t), box(-x-t,z-t,x+t,z+t),
          box(-x-t,-z,-x+t,z), box(x-t,-z,x+t,z),
        ].map(box => ({ box })));
        const utilities = buildYardUtilities({ seed, housePlan: plan, house, garage: structures.garage });
        scene.add(...utilities.groups);
        staticBoxes.push(...utilities.fallObstacles);
        utilityFallObstacles = utilities.fallObstacles;
        obstacles.push(...utilities.previewRoutes);
        utilityPlayerObstacles = utilities.playerObstacles;
        for (const obstacle of utilities.fallObstacles) {
          obstacle.onHit = point => utilityHits.push({ utility: obstacle.utility, point });
        }
        obstacles.push({ kind: 'fence', points: [[-x,-z],[x,-z],[x,z],[-x,z],[-x,-z]] });
      } else {
        obstacles.push({ kind: 'fence', points: [
          [-YARD.w/2, 0], [-YARD.w/2, YARD.d/2], [YARD.w/2, YARD.d/2], [YARD.w/2, 0],
        ] });
      }
    }
  }
  let drawCrowns, sample, yardCrowns;
  let radius = engineering && !supportFixture ? .20 : .12;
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
  if (yardScene) {
    intro?.report(41, 'Готовим кроны');
    const { mixedYardCrowns } = await import('./crown-study.js');
    yardCrowns = await mixedYardCrowns('grouped', { lightweight: true });
  } else if (engineering) {
    const { loadCrownSample, groupedTreeCrown } = await import('./crown-study.js');
    drawCrowns = await groupedTreeCrown(await loadCrownSample(mapleKey(radius, supportFixture ? 0 : seed)));
    if (!drawCrowns.fallLeavesTexture) throw new Error('Для осыпания художественной кроны нужен её рисунок');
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
    utilityHits,
    artisticCrown: yardScene ? () => true : engineering ? slot => slot === 0 : undefined,
    captureCrown: drawCrowns?.capture,
    fallLeavesTexture: engineering ? (yardCrowns ?? drawCrowns).fallLeavesTexture : undefined,
    query: yardScene ? bounds => staticBoxes.filter(item => item.box.intersectsBox(bounds)) : undefined,
    onFall(u, separation) {
      direction.copy(u);
      stage = 'falling';
      bench?.finish('Дерево падает');
      if (compareCrowns && ['shoot','trunk'].includes($('crown-view').value)) {
        $('crown-view').value='20';
        $('crown-view').dispatchEvent(new Event('change'));
      }
      $('crown-cut').disabled = true;
      action.disabled = true;
      label.textContent = 'Дерево пошло';
      seeFall = game.active && !yardScene;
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
      label.textContent = count === null ? 'Ствол соприкоснулся с опорой' : 'Удар · крупных ветвей отломилось: ' + count;
    },
    onLand() {
      stage = 'down';
      if (engineering) bench?.landed();
      else bench?.finish('Дерево на земле');
      action.disabled = false; action.textContent = 'Повторить падение';
      label.textContent = broken === null ? 'Ствол на земле' : 'Ствол на земле · отломилось ветвей: ' + broken;
    },
    onPlayerResume() {
      stand.classList.add('sawing');
      manual.textContent = engineering ? 'Вернуться к обзору' : 'Вернуться к обзору · F';
    },
  };
  intro?.report(43, 'Готовим поленницу');
  const game = await attachGame({ scene, camera, ground: floor, groundNormal: (x, z, out) => out.set(0, 1, 0),
    walkable: (x, z) => yardScene
      ? Math.abs(x) < 19.49 && Math.abs(z) < 11.99 && !(x >= houseBounds.min.x - .35 && x <= houseBounds.max.x + .35 && z >= houseBounds.min.z - .35 && z <= houseBounds.max.z + .35)
        && !blocksBuildings(buildings.boxes, x, z) && !blocksUtilityPlayer(utilityPlayerObstacles, x, z, BODY_RADIUS)
      : Math.hypot(x, z) < 25 && !(houseBounds && x >= houseBounds.min.x && x <= houseBounds.max.x && z >= houseBounds.min.z && z <= houseBounds.max.z),
    createWoodyard: engineering ? createWoodyard : undefined,
    woodyardOptions: yardScene ? { origin: new THREE.Vector3(13, 0, 1), yaw: -Math.PI / 2 }
      : engineering ? { Smoke: (await import('./smoke.js')).Smoke } : undefined,
    treePlots: yardScene ? engineeringYardPlots : supportFixture ? [{ x: 0, z: 0, r: radius }, { x: 4.4, z: 10.7, r: 0.2 }] : [{ x: 0, z: 0, r: radius }],
    study, crowns: yardCrowns });
  const markDrop = yardScene && dropMarks(game.probe().woodyard);
  function resumePlayer(down, tree) {
    const side = new THREE.Vector3(-direction.z, 0, direction.x);
    const at = down ? direction.clone().multiplyScalar(1.65).addScaledVector(side, 0.78) : new THREE.Vector3(0, 0, 0.82);
    if (yardScene && down) at.add(tree.base);
    const touch = engineering && document.body.classList.contains('touch');
    enterFirstPerson(game.enter, game.look, at, down ? Math.atan2(side.x, side.z) : 0, touch, engineering ? false : undefined, down);
    study.onPlayerResume();
  }
  const bench = engineering ? (await import('./engineering-bench.js')).engineeringBench({
    game, camera, canvas, scene, reset, obstacles, resumeAtTree: tree => resumePlayer(true, tree), spawn: yardScene ? { x: 0, z: 0 } : undefined,
    utilityObstacles: utilityFallObstacles,
    buildings: yardScene ? [houseBounds, ...buildings.objects.map(root => new THREE.Box3().setFromObject(root))] : undefined,
  }) : null;
  function observe() {
    if (game.active) game.leave();
    manual.textContent = 'Взять пилу';
    stand.classList.remove('sawing');
    camera.fov = 40;
    camera.updateProjectionMatrix();
  }
  async function reset(firstLoad) {
    observe();
    stage = 'ready'; samples = null; afterHit = -1; seeFall = false; broken = 0; follow = 0;
    blow(0.3, compareCrowns ? 0.1 : 0, 0.8);
    wind.time = 0;
    await game.regrow(() => (supportFixture ? 0 : seed / 2 ** 32), firstLoad?.planted, firstLoad);
    if (drawCrowns) drawCrowns(study.limbs(), wind.time, compareCrowns ? study.trunkBark() : undefined);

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
  $('fall-reset').addEventListener('click', () => reset());
  manual.addEventListener('click', () => {
    if (game.active) { observe(); return; }
    resumePlayer(stage === 'down', game.probe().round);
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
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setPixelRatio(compareCrowns || engineering ? Math.min(devicePixelRatio, 2, 2048 / width) : Math.min(1, 800 / width, 460 / height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

  }
  await reset(intro);
  if (engineering) {
    document.title = 'Инженерное пиление · Timber Rogue';
    bench.start();
  }
  resize();
  if (!engineering) orbit(0);
  if (intro) {
    intro.report(90, 'Готовим управление');
    const icons = stand.querySelectorAll('.walking img[src]');
    await Promise.all([intro.pictures.ready(), ...Array.from(icons, img => img.decode())]);
    await intro.stage(92, 'Разжигаем костёр');
  }
  await renderer.compileAsync(scene, camera);
  stand.hidden = false;
  window.stand = { renderer, scene, camera, game, study, frame };
  function render(now) {
    const elapsed = last ? now - last : 16.67;
    last = now;
    const dt = Math.min(0.05, elapsed / 1000);
    const begin = performance.now();
    stepWind(dt);
    game.tick(now, dt);
    if (yardScene) markDrop(game.probe().grasp, camera);
    if (drawCrowns) drawCrowns(study.limbs(),stage === 'down' ? wind.time*.14 : wind.time,
      compareCrowns ? study.trunkBark() : undefined);
    const cost = performance.now() - begin;
    if (seeFall) { seeFall = false; observe(); }
    updateStandView(game, bench, orbit, dt);
    // Смена режима меняет размеры поля прямо в этом кадре.
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) resize();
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
    if (dome) dome.position.copy(camera.position);
    renderer.render(scene, camera);
  }

  function frame(now) {
    render(now);
    requestAnimationFrame(frame);
  }

  if (intro) await intro.firstFrame(renderer.getContext(), () => render(performance.now()));
  requestAnimationFrame(frame);
}

export function startEngineeringStand(intro) {
  return startFallStand({ engineering: true, intro });
}
