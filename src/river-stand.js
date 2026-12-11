import * as THREE from 'three';
import { YARD } from './fence.js';
import { atlas, makeGround, makeTufts } from './grass.js';
import { buildPier, planPier } from './pier.js';
import { EYE, eyeCamera, makePlayer, turnHead } from './player.js';
import { generator } from './random.js';
import { buildRiver, makeRiverStones, planRiver } from './river.js';
import { RIVER_BED_MATERIALS } from './river-bed-material.js';
import { makeRiverWaterStyles } from './river-watercolor.js';
import { groundAt, shapeGround } from './terrain.js';
import { blow, stepWind } from './wind.js';
import { makeWorld, RINGS } from './world-light.js';

const BANKS = 90;
const LOOK_DRAG = 0.006;
const ARROWS = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };

function makeStudyCobbles(river, seed) {
  // Крупные камни лежат группами по обе стороны уреза в пределах голого берега и отмели.
  const rnd = generator(seed + 137), placements = [];
  for (const stone of river.stones) {
    if (rnd() > 0.54) continue;
    const x = stone.x + 0.55 * (rnd() - 0.5);
    const side = Math.sign(river.across(stone.x, stone.z));
    const z = stone.z + side * (0.42 - 1.56 * rnd());
    if (river.bare(x, z) < 0.55) continue;
    placements.push({ ...stone, x, z, scale: 1.55 + 1.2 * rnd() });
  }
  return makeRiverStones(placements, groundAt);
}

function bindWater(controls, water) {
  const style = controls.querySelector('#river-water-style'), settings = controls.querySelector('#river-water-settings');
  const speed = settings.querySelector('#river-current'), darkness = settings.querySelector('#river-darkness');
  const speedValue = settings.querySelector('output[for="river-current"]');
  const darknessValue = settings.querySelector('output[for="river-darkness"]');
  const styles = makeRiverWaterStyles(), previous = water.material;
  const format = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
  const storageKey = () => `timber-river-water-${style.value}`;
  let active = null;

  function sync(save) {
    active.settings = { speed: speed.valueAsNumber, darkness: darkness.valueAsNumber };
    active.material.uniforms.darkness.value = active.settings.darkness / 100;
    speedValue.value = `${format.format(active.settings.speed)} м/с`;
    darknessValue.value = `${active.settings.darkness}%`;
    speed.setAttribute('aria-valuetext', speedValue.value);
    darkness.setAttribute('aria-valuetext', darknessValue.value);
    if (save) {
      try { localStorage.setItem(storageKey(), JSON.stringify(active.settings)); } catch {}
    }
  }

  function selectWater() {
    active = styles[style.value];
    water.material = active?.material ?? previous;
    settings.hidden = !active;
    if (!active) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(storageKey())); } catch {}
    speed.value = Number.isFinite(saved?.speed) ? saved.speed : active.settings?.speed ?? active.speed;
    darkness.value = Number.isFinite(saved?.darkness) ? saved.darkness : active.settings?.darkness ?? active.darkness ?? 50;
    sync(false);
  }

  style.addEventListener('change', selectWater);
  settings.addEventListener('input', () => sync(true));
  settings.querySelector('#river-reset-water').addEventListener('click', () => {
    speed.value = active.speed;
    darkness.value = active.darkness ?? 50;
    sync(true);
  });
  selectWater();
  return dt => {
    if (active) active.material.uniforms.flowDistance.value += dt * active.settings.speed;
  };
}

export async function startRiverStand() {
  const canvas = document.querySelector('#scene'), controls = document.querySelector('#river-controls');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(54, 1, 0.1, 340);

  const seed = Number(new URLSearchParams(location.search).get('seed')) || 1;
  const river = planRiver({ seed, back: -YARD.d / 2 });
  shapeGround(seed, [], YARD.w, YARD.d, { dug: river.dug, calm: river.calm, rows: river.rows });
  scene.add(makeGround(2 * RINGS.far[1]));
  const riverScene = buildRiver(river, BANKS, { previousWater: true });
  const pier = planPier(river, seed);
  scene.add(riverScene, buildPier(pier));
  const [world, bankGrass] = await Promise.all([
    makeWorld(renderer, scene, [RINGS.far], { raysEnabled: false }), atlas('grass-tufts'),
  ]);
  scene.add(makeTufts(bankGrass, Math.round(10 * BANKS * BANKS), BANKS, (x, z) => {
    if (Math.abs(z + 32) > 16) return 0;
    const distance = Math.min(Math.abs(z - river.shore(x)), Math.abs(z - river.shore(x, -1)));
    return 0.82 * river.grass(x, z) * (1 - THREE.MathUtils.smoothstep(distance, 2.8, 7.5));
  }, { trodden: river.trodden }));

  const water = riverScene.getObjectByName('river-water');
  const advanceWater = bindWater(controls, water);
  const floor = riverScene.getObjectByName('river-bed');
  const cobbles = makeStudyCobbles(river, seed);
  riverScene.add(cobbles);
  const bed = controls.querySelector('#river-bed-style');
  function selectBed() {
    floor.material = RIVER_BED_MATERIALS[bed.value];
    cobbles.visible = bed.value === 'cobbles';
    renderer.shadowMap.needsUpdate = true;
  }
  bed.addEventListener('change', selectBed);
  selectBed();

  const player = makePlayer();
  const bankView = (x, setback, eye, targetX, across) => ({ x, z: river.shore(x) + setback, eye, targetX, across });
  const pierView = pier.start.clone().addScaledVector(pier.along, pier.length - 0.55);
  const pierTargetX = pierView.x - 3;
  const pierTargetAcross = river.shore(pierTargetX) - river.center(pierTargetX) - 0.75;
  // С мостков видно переход от галечной отмели к глубокому руслу.
  const views = {
    bank: bankView(-1, 2.15, EYE, 3.2, -1.25),
    current: bankView(-10.5, 0.55, 1.15, 10.5, 0.5),
    high: bankView(-4.5, 6.8, 12.8, 0, -1.5),
    pier: { x: pierView.x, z: pierView.y, y: pier.top, eye: EYE, targetX: pierTargetX, across: pierTargetAcross },
  };
  const viewButtons = [...controls.querySelectorAll('[data-river-view]')];
  function useView(view) {
    const { x, z, y = groundAt(x, z), eye, targetX, across } = views[view];
    player.pos.set(x, y, z);
    player.eye = eye;
    const dx = targetX - x, dz = river.center(targetX) + across - z;
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(river.level(targetX) - player.pos.y - eye, Math.hypot(dx, dz));
    for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.riverView === view));
  }
  for (const button of viewButtons) button.addEventListener('click', () => useView(button.dataset.riverView));
  useView('bank');
  eyeCamera(camera, player);
  world.light(camera);
  renderer.shadowMap.needsUpdate = true;
  blow(0.4, 0.16, 2.5);

  let drag = null;
  canvas.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    turnHead(player, (event.clientX - drag.x) * LOOK_DRAG, (event.clientY - drag.y) * LOOK_DRAG);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => { if (event.pointerId === drag?.id) drag = null; });
  }
  canvas.addEventListener('keydown', event => {
    const direction = ARROWS[event.key];
    if (!direction) return;
    event.preventDefault();
    turnHead(player, ...direction);
  });

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(resize).observe(canvas);
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    stepWind(dt);
    advanceWater(dt);
    eyeCamera(camera, player);
    renderer.render(scene, camera);
  });
  controls.hidden = false;
}
