import * as THREE from 'three';
import { mode } from './device.js';
import { EYE } from './player.js';
import { makePanorama } from './panorama.js';
import { makeSky, sunlight, castShadows } from './sky.js';
import { Rays } from './rays.js';

// Небо светит в тень почти так же, как солнце на свету: тень на досках и стволах прозрачная, а не чёрная.
// Снизу в тень светит залитый солнцем луг. Тень облака гасит солнце там, где лежит (sky.js), а отсвет
// луга — там, где стоим: под облаком луг освещён только небом.
// Солнце низкое и сбоку — справа от взгляда со старта игры, чуть впереди: стволы освещены наполовину,
// длинные тени деревьев ложатся поперёк луга, а сквозь щели правого забора по траве тянутся полосы света.
const SUN_POWER = 2.2, MEADOW = new THREE.Color(0x8f8a66);
const SUN = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 22), THREE.MathUtils.degToRad(180 - 80));

// Окружение локации — два кольца внутри неба: средний план (луг, стога, сараи) сразу за полосой травы
// за забором и горы за ним. Самое красивое место гор — перед игроком на старте.
// far — как далеко изображённое: луг и сараи — в сотнях метров, горы — в километрах (по ним бегут тени облаков).
export const RINGS = { middle: ['tushna-mid', 45, 300], far: ['tushna', 140, 3000] };

// Свет, небо и панорамы rings — в scene. Возвращает лучи солнца (рисуются поверх кадра) и light(camera):
// перед кадром сколько солнца у камеры проходит сквозь облака (0..1) — по нему гаснет отсвет луга.
export async function makeWorld(renderer, scene, rings = Object.values(RINGS), { raysEnabled = true } = {}) {
  const skyLight = new THREE.HemisphereLight(0xb4ccec, MEADOW, 1.7);
  scene.add(skyLight);
  // Тень накрывает весь участок с забором: солнце стоит, поэтому тени не дрожат. Карта 4096 — около 1,7 см
  // на точку, мельче щелей штакетника: полосы света сквозь забор читаются.
  const sun = new THREE.DirectionalLight(0xffe2b8, SUN_POWER);
  sun.position.copy(SUN).multiplyScalar(60);
  sun.castShadow = true;
  // На телефоне карта 2048 (16 МБ памяти вместо 64): на маленьком экране щели штакетника и так мельче точки.
  sun.shadow.mapSize.setScalar(mode === 'game' ? 2048 : 4096);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -36;
  sun.shadow.camera.right = sun.shadow.camera.top = 36;
  sun.shadow.camera.far = 120;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  scene.add(await makeSky(SUN));
  const rays = raysEnabled ? new Rays(renderer, scene, SUN) : null;
  for (const [name, radius, far] of rings) {
    const ring = await makePanorama(name, { radius, far, eye: EYE });
    ring.rotation.y = Math.PI / 2;
    scene.add(ring);
  }

  return {
    rays,
    light(camera) {
      const light = sunlight(camera.position);
      skyLight.groundColor.copy(MEADOW).multiplyScalar(0.5 + 0.5 * light);
      castShadows(renderer);
      return light;
    },
  };
}
