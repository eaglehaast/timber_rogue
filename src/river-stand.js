import * as THREE from 'three';
import { YARD } from './fence.js';
import { atlas, makeGround, makeTufts } from './grass.js';
import { EYE, eyeCamera, makePlayer, turnHead } from './player.js';
import { buildRiver, planRiver } from './river.js';
import { watercolorWater } from './river-watercolor.js';
import { groundAt, shapeGround } from './terrain.js';
import { blow, stepWind } from './wind.js';
import { makeWorld, RINGS } from './world-light.js';

const BANKS = 90;
const LOOK_DRAG = 0.006;
const ARROWS = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };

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
  const riverScene = buildRiver(river, BANKS);
  scene.add(riverScene);
  const [world, bankGrass] = await Promise.all([
    makeWorld(renderer, scene, [RINGS.far], { raysEnabled: false }), atlas('grass-tufts'),
  ]);
  scene.add(makeTufts(bankGrass, Math.round(10 * BANKS * BANKS), BANKS, (x, z) => {
    if (Math.abs(z + 32) > 16) return 0;
    const distance = Math.min(Math.abs(z - river.shore(x)), Math.abs(z - river.shore(x, -1)));
    return 0.82 * river.grass(x, z) * (1 - THREE.MathUtils.smoothstep(distance, 2.8, 7.5));
  }, { trodden: river.trodden }));

  const water = riverScene.getObjectByName('river-water');
  const materials = { game: water.material, painted: watercolorWater() };
  const waterButtons = [...controls.querySelectorAll('[data-water]')];
  function useWater(look) {
    water.material = materials[look];
    for (const button of waterButtons) button.setAttribute('aria-pressed', String(button.dataset.water === look));
  }
  for (const button of waterButtons) button.addEventListener('click', () => useWater(button.dataset.water));
  useWater('painted');

  const player = makePlayer();
  // Три места для проверки бликов, мелководья и цветовых пятен в середине русла.
  const views = {
    bank: { x: -1, setback: 2.15, eye: EYE, targetX: 3.2, across: -1.25 },
    current: { x: -10.5, setback: 0.55, eye: 1.15, targetX: 10.5, across: 0.5 },
    high: { x: -4.5, setback: 6.8, eye: 12.8, targetX: 0, across: -1.5 },
  };
  const viewButtons = [...controls.querySelectorAll('[data-river-view]')];
  function useView(view) {
    const { x, setback, eye, targetX, across } = views[view];
    const z = river.shore(x) + setback;
    player.pos.set(x, groundAt(x, z), z);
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
    stepWind(Math.min(0.05, clock.getDelta()));
    eyeCamera(camera, player);
    renderer.render(scene, camera);
  });
  controls.hidden = false;
}
