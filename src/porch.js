import * as THREE from 'three';
import { generator } from './random.js';
import { Planks, boardMaterials, TONES, GLOOM } from './attic.js';
import { Faces, TULLES, tulleMaterial, PAINTS as TRIM_PAINTS } from './window.js';
import { trimColor } from './carving.js';
import { buildCover } from './roof.js';
import { KIT, atlas, cell, repaint, strip } from './kit.js';

// Крыльцо у двери и обналичка двери — из тех же досок забора (attic.js: Planks), только крашеные.
// Крыльцо: площадка перед дверью вровень с порогом, лестница от неё наружу почти во всю её ширину; под площадкой
// и под лестницей по бокам — обшивка досками стоймя. Перила всегда, обычно с одной стороны.
// На ступенях и площадке тон истёрт посередине — там, где ходят, а к краям остаётся.
// Дверь в дом — картинка Никиты: обитая дверь с ручкой, 4 рисунка под перекраску, крашеная кодом в цвет обивки. У перил — балясины, картинки на прозрачном
// (5 рисунков), две крест-накрест, чтобы точёная балясина была объёмной, и столбы с шапками (5 рисунков).
// Площадка — ширина вдоль стены и глубина от стены, м: открытая и под тамбуром (тамбур просторнее: в нём разуваются,
// ставят вёдра и обувь).
const LANDINGS = { open: [1.8, 1.1], tambour: [2.4, 1.8] };
export const porchWidth = (tambour) => LANDINGS[tambour ? 'tambour' : 'open'][0];
const STAIR = { width: 1.6, run: 0.3, rise: 0.18 }; // ширина, проступь, желаемая высота ступени
export const porchStairWidth = (tambour) => tambour ? porchWidth(true) : STAIR.width;
export const porchReach = (tambour, top) => LANDINGS[tambour ? 'tambour' : 'open'][1]
  + (Math.max(2, Math.round(top / STAIR.rise)) - 1) * STAIR.run;
const BOARD_W = 0.1, GAP = 0.006;              // доска и щель между досками
const SIDE = { thick: 0.022, above: 0.05 };    // обшивка боков лестницы: толщина, выше носков ступеней на
const POST = 0.11, RAIL = { height: 0.9, size: 0.06, both: 0.12 }; // столб; перила, доля крылец с перилами с двух сторон
const BALUSTER = 0.2;                         // м — шаг балясин
const ROOF_BOARD = 0.14;                      // м — доска тёса на крыше тамбура
const DUSK = 0.06;                            // сумрак сеней — от внутренней стороны стенок тамбура, за тюлем
const DOOR_INSET = 0.08;                      // м — дверь утоплена в проём от лица стены
// Обналичка двери: ширина боковых досок и верхней, заход за край проёма, отступ от лица стены (поверх брёвен).
const TRIM = { side: 0.12, top: 0.15, overlap: 0.05, out: 0.02 };
const WOOD = new THREE.Color(0.2, 0.18, 0.16); // дерево под стёртой краской — серое
// Крыльцо и обналичка — цвета среза брёвен (Никита, 2026-11-07: без лишних цветов, но разное): тон среза
// (house-endgrain.jpg, приглушённый, как на срубе), темнее и светлее-серее.
const PAINTS = [[0.18, 0.12, 0.1], [0.13, 0.085, 0.065], [0.2, 0.15, 0.12]];
// Обивка двери — дерматин: коричневый, бордовый, чёрный (зелёный выбивался из дома). Картинка двери — без прозрачной каймы (INSET).
const DOOR_PAINTS = [[0.14, 0.08, 0.05], [0.12, 0.035, 0.03], [0.09, 0.085, 0.08]]; // чёрный чуть светлее: иначе дверь читается как пустой проём
const INSET = [4 / 512, 4 / 1024];
// Тамбур — остеклённые холодные сени на площадке крыльца: чтобы холод не шёл в дом сразу с улицы. Стенки
// из досок стоймя: внизу глухие на skirt, выше полоса окон высотой glaze (картинки окон веранды, рамы белые,
// стекло полупрозрачное), за стеклом тюль на тёмных сенях, над окнами доски до односкатной крыши. Крыша — шифер
// по тёсу, у стены дома выше на rise, свес over; в передней стенке дверь из набора шириной door, высотой до верха окон.
// Лестница — во всю ширину тамбура, перила с обеих сторон (Никита, 2026-11-08: там они скорее для красоты).
const TAMBOUR = { skirt: 0.85, glaze: 1.0, top: 2.05, rise: 0.3, over: 0.25, door: 0.8, tulle: 0.6 };
const THICK = 0.022;                           // м — доска
// Рамы окон тамбура — в цвет наличников (как резьба: средний цвет рамы — краска наличника); стекло не крашено.
const verandaMaterials = TRIM_PAINTS.map((paint) => {
  const material = new THREE.MeshLambertMaterial({ map: atlas('veranda'), color: repaint('veranda', trimColor(paint)), transparent: true, alphaTest: 0.01 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
        diffuseColor.rgb = mix(sampledDiffuseColor.rgb, diffuseColor.rgb, step(0.75, sampledDiffuseColor.a));
      #endif`);
  };
  material.customProgramCacheKey = () => 'veranda glass';
  return material;
});

// Крыльцо и дверь для проёма door. walls — как в house.js; base — верх цоколя; face — лицо стены от её оси.
export function buildPorch(seed, door, wall, { base, face, tambour, tulle, trim: trimPaint }) {
  const rnd = generator(seed + 3);
  const paint = PAINTS[Math.floor(rnd() * PAINTS.length)];
  const side = Math.sign(wall.at);
  // Точка крыльца: a — вдоль стены вправо (для того, кто смотрит на дверь снаружи), q — от лица стены наружу, y — вверх.
  const c = wall.along === 'x' ? new THREE.Vector3(door.at, 0, wall.at) : new THREE.Vector3(wall.at, 0, door.at);
  const n = wall.along === 'x' ? new THREE.Vector3(0, 0, side) : new THREE.Vector3(side, 0, 0);
  const s = wall.along === 'x' ? new THREE.Vector3(side, 0, 0) : new THREE.Vector3(0, 0, -side);
  const up = new THREE.Vector3(0, 1, 0);
  const P = (a, q, y) => c.clone().addScaledVector(n, face + q).addScaledVector(s, a).setY(y);
  const plane = (o, X, Y) => ({ o, X, Y });
  const centre = P(0, 0, 0);
  const worn = new Planks(boardMaterials(WOOD, { color: paint, wear: { centre: centre.toArray(), across: s.toArray(), half: STAIR.width / 2 } }));
  const coat = boardMaterials(WOOD, { color: paint });
  const painted = new Planks(coat), rails = new Planks(coat, RAIL.size), balusters = new Faces(), posts = new Faces();
  const dir = (x, y) => [x / Math.hypot(x, y), y / Math.hypot(x, y)];
  const rect = (a0, a1, b0, b1) => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
  // Доски вдоль along по полосе [from, to] поперёк, шириной BOARD_W: ряд прямоугольников в плоскости frame.
  const row = (planks, frame, normal, a0, a1, from, to, alongA) => {
    const count = Math.max(1, Math.round((to - from) / BOARD_W)), wd = (to - from) / count;
    for (let i = 0; i < count; i++) {
      const b0 = from + i * wd, b1 = b0 + wd - GAP;
      planks.add(alongA ? rect(a0, a1, b0, b1) : rect(b0, b1, a0, a1), frame, normal, alongA ? [1, 0] : [0, 1], wd - GAP, rnd);
    }
  };

  // Площадка вровень с порогом (верх нижнего бревна под дверью); доски вдоль стены.
  const [width, L] = LANDINGS[tambour ? 'tambour' : 'open'], top = base + door.bottom, W = width / 2;
  row(worn, plane(P(0, 0, top - 0.022), s, n), up, -W, W, 0, L, true);

  // Лестница: ступени от площадки наружу, проступь из досок, подступёнки из двух досок.
  const steps = Math.max(2, Math.round(top / STAIR.rise)), rise = top / steps, w = porchStairWidth(tambour) / 2, run = STAIR.run;
  for (let k = 1; k <= steps; k++) {
    const q = L + (k - 1) * run, y = top - k * rise;
    if (k < steps) row(worn, plane(P(0, q, y - 0.022), s, n), up, -w, w, 0, run, true);
    // Подступёнок под передним краем ступени выше.
    row(painted, plane(P(0, q - 0.03, y), s, up), n, -w, w, 0, rise - 0.022, true);
  }
  // Бока лестницы зашиты досками стоймя от земли до линии носков ступеней (чуть выше неё), до нижнего подступёнка.
  const nose = (q) => top - ((q - L) / run) * rise, qLow = porchReach(tambour, top);
  const count = Math.round((qLow - L) / BOARD_W), wd = (qLow - L) / count;
  for (const a of [-w - SIDE.thick, w]) {
    for (let i = 0; i < count; i++) {
      const q0 = L + i * wd, q1 = q0 + wd - GAP;
      painted.add([[q0, 0], [q1, 0], [q1, nose(q1) + SIDE.above], [q0, nose(q0) + SIDE.above]], plane(P(a, 0, 0), n, up), s, [0, 1], wd - GAP, rnd);
    }
  }
  // Обшивка площадки снизу: по бокам и спереди по обе стороны лестницы.
  if (!tambour) for (const a of [-W, W - 0.022]) row(painted, plane(P(a, 0, 0), n, up), s, 0, top - 0.03, 0.05, L, false);
  for (const [a0, a1] of [[-W, -w - SIDE.thick], [w + SIDE.thick, W]]) if (a1 - a0 > 0.05) row(painted, plane(P(0, L - 0.03, 0), s, up), n, 0, top - 0.03, a0, a1, false);

  // Перила — у каждого крыльца (в таких домах живут старики): обычно с одной стороны, изредка с двух.
  // Столбы у края площадки и внизу лестницы, брус по площадке от стены и по лестнице вниз, между ними балясины.
  // Столбы, брус и балясины заподлицо снаружи с обшивкой бока лестницы (и со стенкой тамбура), брус по лестнице
  // параллелен носкам ступеней.
  // С тамбуром площадка внутри, перила — только у лестницы, с обеих сторон: первый столб у передней стенки тамбура.
  const sides = tambour || rnd() < RAIL.both ? [-1, 1] : [rnd() < 0.5 ? -1 : 1];
  const [u0, v0, u1, v1] = cell('baluster', Math.floor(rnd() * KIT.baluster.count)), uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const newel = Math.floor(rnd() * KIT.newel.count);
  const floor = (q) => (q < L ? top : nose(q) + SIDE.above);
  const railAt = (q) => nose(q) + RAIL.height, railTop = railAt(L), railLow = railAt(qLow), r = RAIL.size;
  for (const sign of sides) {
    const edge = w + SIDE.thick, a = sign * (edge - r / 2);
    const first = tambour ? L + THICK + POST / 2 : L - POST / 2;
    for (const q of [first, qLow]) newelPost(posts, newel, P(sign * (edge - POST / 2), q, 0), s, n, railAt(q) + 0.12);
    const frame = plane(P(a - r / 2, 0, 0), n, up), from = tambour ? first : L - POST;
    if (!tambour) rails.add(rect(0, L - POST, railTop - r, railTop), frame, s, [1, 0], r, rnd);
    rails.add([[from, railAt(from)], [qLow, railLow], [qLow, railLow - r], [from, railAt(from) - r]], frame, s, dir(qLow - L, railLow - railTop), r, rnd);
    // Балясины от настила (на лестнице — от обшивки бока) до бруса: две картинки крест-накрест, ширина — четверть высоты.
    for (let q = (tambour ? first : 0) + BALUSTER; q < qLow - POST; q += BALUSTER) {
      if (Math.abs(q - first) < POST) continue; // столб
      const y0 = floor(q), y1 = (q < L ? railTop : railAt(q)) - r, half = (y1 - y0) / 8;
      balusters.face([P(a - half, q, y0), P(a + half, q, y0), P(a + half, q, y1), P(a - half, q, y1)].map((p) => p.toArray()), n.toArray(), uv);
      balusters.face([P(a, q - half, y0), P(a, q + half, y0), P(a, q + half, y1), P(a, q - half, y1)].map((p) => p.toArray()), s.toArray(), uv);
    }
  }

  // Тамбур: стенки по краям площадки (бока — от стены дома до передней стенки), окна, тюль, дверь, крыша.
  function buildTambour() {
    const { skirt, glaze, rise, over } = TAMBOUR, high = top + TAMBOUR.top, band = [top + skirt, top + skirt + glaze];
    const front = L, depth = front + THICK, slope = rise / depth;
    const roofAt = (q) => high + rise - q * slope;
    const glass = new Faces(), curtains = new Faces(), gloom = new Faces();
    const kind = Math.floor(rnd() * KIT.veranda.count), [x, y, cw, ch, pw, ph] = KIT.veranda.rects[kind];
    const [cu0, cv0, cu1, cv1] = cell('veranda', kind), size = 768;
    const win = [cu0 + (x / size) * (cu1 - cu0), cv1 - ((y + ch) / size) * (cv1 - cv0), cu0 + ((x + cw) / size) * (cu1 - cu0), cv1 - (y / size) * (cv1 - cv0)];
    const natural = (glaze * pw) / ph, gauze = [tulle / TULLES, 0, (tulle + 1) / TULLES, 1];
    // Полоса окон стенки: point(t, h) — точка на лице стенки (t вдоль, h — от низа полосы до верха), out — наружу.
    const glazing = (length, point, out) => {
      const count = Math.max(1, Math.round(length / natural)), piece = length / count;
      for (let k = 0; k < count; k++) {
        const [a0, a1] = [k * piece, (k + 1) * piece].map((t) => point(t, 0, 0.003));
        const [b0, b1] = [k * piece, (k + 1) * piece].map((t) => point(t, 1, 0.003));
        glass.face([a0, a1, b1, b0].map((p) => p.toArray()), out.toArray(), [[win[0], win[1]], [win[2], win[1]], [win[2], win[3]], [win[0], win[3]]]);
      }
      // Тюль — за стеклом, внутри сеней, полотнами по TAMBOUR.tulle.
      strip(curtains, gauze, length, TAMBOUR.tulle, (t, h) => point(t, h, -0.06).toArray(), out.toArray());
    };
    for (const sign of [-1, 1]) {
      const out = s.clone().multiplyScalar(sign), frame = plane(P(sign * W, 0, 0), n, up);
      row(painted, frame, out, 0, band[0], 0, depth, false);
      const count = Math.round(depth / BOARD_W), wd = depth / count;
      for (let i = 0; i < count; i++) {
        const q0 = i * wd, q1 = q0 + wd - GAP;
        painted.add([[q0, band[1]], [q1, band[1]], [q1, roofAt(q1)], [q0, roofAt(q0)]], frame, out, [0, 1], wd - GAP, rnd);
      }
      glazing(depth, (t, h, d) => P(sign * (W + THICK + d), t, band[0] + h * glaze), out);
      // Сумрак сеней за тюлем: в щелях между досками и за стеклом — темнота, как в окнах дома.
      const g = sign * (W - DUSK);
      gloom.face([P(g, 0, 0), P(g, depth, 0), P(g, depth, roofAt(depth)), P(g, 0, roofAt(0))].map((p) => p.toArray()), out.toArray());
    }
    // Передняя стенка: доски шире на толщину с каждого края — закрывают торцы боковых; в середине дверь.
    const face = plane(P(0, front, 0), s, up), half = TAMBOUR.door / 2, edge = W + THICK;
    for (const [a0, a1] of [[-edge, -half], [half, edge]]) {
      row(painted, face, n, top, band[0], a0, a1, false);
      glazing(a1 - a0, (t, h, d) => P(a0 + t, front + THICK + d, band[0] + h * glaze), n);
    }
    row(painted, face, n, band[1], high, -edge, edge, false);
    gloom.face([P(-W, front - DUSK, top), P(W, front - DUSK, top), P(W, front - DUSK, high), P(-W, front - DUSK, high)].map((p) => p.toArray()), n.toArray());
    kitDoor(front - 0.01, -half, half, top, band[1]);
    // Крыша — тёс вдоль ската, от стены дома до свеса над передней стенкой, по нему шифер (roof.js, один скат).
    const roof = new Planks(boardMaterials(TONES.roof)), length = (depth + over) * Math.hypot(1, slope);
    const X = n.clone().addScaledVector(up, -slope).normalize(), normal = up.clone().addScaledVector(n, slope).normalize();
    const reach = edge + over / 2;
    for (let b = -reach; b < reach - 0.01; b += ROOF_BOARD) {
      roof.add(rect(0, length, b, Math.min(b + ROOF_BOARD + 0.01, reach)), { o: P(0, 0, roofAt(0)), X, Y: s }, normal, [1, 0], ROOF_BOARD, rnd);
    }
    // Шифер строится в своих осях (x — вниз по скату, z — вдоль стены, гребень на высоте ridge над x = 0);
    // переносим их на крыльцо: x → от стены, z — вдоль неё, начало — лицо стены у земли.
    const slate = buildCover('slate', { ridge: roofAt(0), pitch: Math.atan(slope), length, zEnd: reach, sides: [1] }, rnd);
    slate.matrix.makeBasis(n, up, n.clone().cross(up)).setPosition(P(0, 0, 0));
    slate.matrixAutoUpdate = false;
    return [...roof.meshes(), slate, glass.mesh(verandaMaterials[trimPaint]), curtains.mesh(tulleMaterial), gloom.mesh(GLOOM)];
  }

  // Дверь утоплена в проём; обсада проёма от лица стены до двери.
  const dw = door.width / 2, dTop = base + door.top;
  const at = (a, q, y) => P(a, q, y).toArray();
  // Дверь из набора — обитая, в цвет обивки: в плоскости q от лица стены, от a0 до a1 и от y0 до y1. У дома и у тамбура
  // обивка одна, рисунок у каждой двери свой.
  const cover = DOOR_PAINTS[Math.floor(rnd() * DOOR_PAINTS.length)], leaves = new Faces();
  const kitDoor = (q, a0, a1, y0, y1) => {
    const [du0, dv0, du1, dv1] = cell('door', Math.floor(rnd() * KIT.door.count)), [iu, iv] = INSET;
    leaves.face([at(a0, q, y0), at(a1, q, y0), at(a1, q, y1), at(a0, q, y1)], n.toArray(),
      [[du0 + iu, dv0 + iv], [du1 - iu, dv0 + iv], [du1 - iu, dv1 - iv], [du0 + iu, dv1 - iv]]);
  };
  kitDoor(-DOOR_INSET, -dw, dw, top, dTop);
  const lining = new Faces();
  lining.face([at(-dw, 0, top), at(-dw, 0, dTop), at(-dw, -DOOR_INSET, dTop), at(-dw, -DOOR_INSET, top)], s.toArray());
  lining.face([at(dw, 0, top), at(dw, 0, dTop), at(dw, -DOOR_INSET, dTop), at(dw, -DOOR_INSET, top)], s.clone().negate().toArray());
  lining.face([at(-dw, 0, dTop), at(dw, 0, dTop), at(dw, -DOOR_INSET, dTop), at(-dw, -DOOR_INSET, dTop)], [0, -1, 0]);
  // Порог — доска от лица стены до двери вровень с площадкой: под ней бревно-порог, между ними иначе видна щель.
  lining.face([at(-dw, 0, top), at(dw, 0, top), at(dw, -DOOR_INSET, top), at(-dw, -DOOR_INSET, top)], [0, 1, 0]);
  // Обналичка двери: доски по бокам и сверху на лице стены, поверх торцов брёвен у проёма.
  const trim = plane(P(0, TRIM.out, 0), s, up), edge = dw + TRIM.overlap;
  for (const sign of [-1, 1]) {
    const a0 = sign > 0 ? edge - TRIM.side : -edge, a1 = a0 + TRIM.side;
    painted.add(rect(a0, a1, top, dTop + TRIM.top), trim, n, [0, 1], TRIM.side, rnd);
  }
  painted.add(rect(-edge, edge, dTop, dTop + TRIM.top), plane(P(0, TRIM.out + 0.022, 0), s, up), n, [1, 0], TRIM.top, rnd);
  const extras = tambour ? buildTambour() : [];
  const doors = leaves.mesh(new THREE.MeshLambertMaterial({ map: atlas('door'), color: repaint('door', cover) }));
  const liningMesh = lining.mesh(new THREE.MeshLambertMaterial({ color: new THREE.Color(...paint).multiplyScalar(0.8) }));
  return new THREE.Group().add(...worn.meshes(), ...painted.meshes(), ...rails.meshes(), liningMesh, doors, ...extras,
    balusters.mesh(new THREE.MeshLambertMaterial({ map: atlas('baluster'), color: repaint('baluster', paint), alphaTest: 0.5, side: THREE.DoubleSide })),
    posts.mesh(new THREE.MeshLambertMaterial({ map: atlas('newel'), color: repaint('newel', paint), alphaTest: 0.5 })));
}

// Та же герметичная дверь с обсадой и наличником для отдельного входа бани.
export function buildDoor(seed, door, wall, { base, face }) {
  const rnd = generator(seed + 3), paint = PAINTS[Math.floor(rnd() * PAINTS.length)];
  const side = Math.sign(wall.at), c = wall.along === 'x'
    ? new THREE.Vector3(door.at, 0, wall.at)
    : new THREE.Vector3(wall.at, 0, door.at);
  const n = wall.along === 'x' ? new THREE.Vector3(0, 0, side) : new THREE.Vector3(side, 0, 0);
  const s = wall.along === 'x' ? new THREE.Vector3(side, 0, 0) : new THREE.Vector3(0, 0, -side);
  const up = new THREE.Vector3(0, 1, 0), P = (a, q, y) => c.clone().addScaledVector(n, face + q).addScaledVector(s, a).setY(y);
  const doorHalf = door.width / 2, top = base + door.bottom, dTop = base + door.top;
  const leaves = new Faces(), [du0, dv0, du1, dv1] = cell('door', Math.floor(rnd() * KIT.door.count)), [iu, iv] = INSET;
  leaves.face([P(-doorHalf, -DOOR_INSET, top), P(doorHalf, -DOOR_INSET, top),
    P(doorHalf, -DOOR_INSET, dTop), P(-doorHalf, -DOOR_INSET, dTop)].map((p) => p.toArray()), n.toArray(),
  [[du0 + iu, dv0 + iv], [du1 - iu, dv0 + iv], [du1 - iu, dv1 - iv], [du0 + iu, dv1 - iv]]);
  const lining = new Faces(), at = (a, q, y) => P(a, q, y).toArray();
  lining.face([at(-doorHalf, 0, top), at(-doorHalf, 0, dTop), at(-doorHalf, -DOOR_INSET, dTop), at(-doorHalf, -DOOR_INSET, top)], s.toArray());
  lining.face([at(doorHalf, 0, top), at(doorHalf, 0, dTop), at(doorHalf, -DOOR_INSET, dTop), at(doorHalf, -DOOR_INSET, top)], s.clone().negate().toArray());
  lining.face([at(-doorHalf, 0, dTop), at(doorHalf, 0, dTop), at(doorHalf, -DOOR_INSET, dTop), at(-doorHalf, -DOOR_INSET, dTop)], [0, -1, 0]);
  lining.face([at(-doorHalf, 0, top), at(doorHalf, 0, top), at(doorHalf, -DOOR_INSET, top), at(-doorHalf, -DOOR_INSET, top)], [0, 1, 0]);
  const painted = new Planks(boardMaterials(WOOD, { color: paint })), trim = { o: P(0, TRIM.out, 0), X: s, Y: up };
  const edge = doorHalf + TRIM.overlap, rect = (a0, a1, y0, y1) => [[a0, y0], [a1, y0], [a1, y1], [a0, y1]];
  for (const sign of [-1, 1]) {
    const a0 = sign > 0 ? edge - TRIM.side : -edge;
    painted.add(rect(a0, a0 + TRIM.side, top, dTop + TRIM.top), trim, n, [0, 1], TRIM.side, rnd);
  }
  painted.add(rect(-edge, edge, dTop, dTop + TRIM.top), { ...trim, o: P(0, TRIM.out + 0.022, 0) }, n, [1, 0], TRIM.top, rnd);
  return new THREE.Group().add(...painted.meshes(), lining.mesh(new THREE.MeshLambertMaterial({ color: new THREE.Color(...paint).multiplyScalar(0.8) })),
    leaves.mesh(new THREE.MeshLambertMaterial({ map: atlas('door'), color: repaint('door', DOOR_PAINTS[Math.floor(rnd() * DOOR_PAINTS.length)]) })));
}

// Столб перил: брус POST × POST от base до base.y + height, грани — картинка столба index (набор house-newel.webp — тело
// столба с шапкой, без свеса шапки). Низ и шапка картинки — в своём масштабе (по ширине столба), середина тянется
// по высоте. s, n — оси столба вдоль стены и от неё, base — середина низа.
const NEWEL = { foot: 0.05, cap: 0.16 }; // доли высоты картинки: низ и шапка, которые не тянутся
function newelPost(faces, index, base, s, n, height) {
  const [u0, v0, u1, v1] = cell('newel', index), [, , , , pw, ph] = KIT.newel.rects[index];
  const natural = (POST * ph) / pw, foot = NEWEL.foot * natural, cap = NEWEL.cap * natural;
  const v = (f) => v0 + f * (v1 - v0);
  // Пояса по высоте: [низ, верх, доля картинки снизу, доля сверху].
  const bands = [[0, foot, 0, NEWEL.foot], [foot, height - cap, NEWEL.foot, 1 - NEWEL.cap], [height - cap, height, 1 - NEWEL.cap, 1]];
  const h = POST / 2, corner = (i, j, y) => base.clone().addScaledVector(s, i * h).addScaledVector(n, j * h).setY(base.y + y).toArray();
  // Четыре грани: [угол слева, угол справа, наружу] для того, кто смотрит на грань снаружи.
  const sides = [[[-1, 1], [1, 1], n], [[1, 1], [1, -1], s], [[1, -1], [-1, -1], n.clone().negate()], [[-1, -1], [-1, 1], s.clone().negate()]];
  for (const [[ai, aj], [bi, bj], out] of sides) {
    for (const [y0, y1, f0, f1] of bands) {
      faces.face([corner(ai, aj, y0), corner(bi, bj, y0), corner(bi, bj, y1), corner(ai, aj, y1)], out.toArray(),
        [[u0, v(f0)], [u1, v(f0)], [u1, v(f1)], [u0, v(f1)]]);
    }
  }
  // Верх шапки — цветом шапки.
  const lid = [u0 + (u1 - u0) / 2, v(1 - NEWEL.cap / 2)];
  faces.face([corner(-1, -1, height), corner(1, -1, height), corner(1, 1, height), corner(-1, 1, height)], [0, 1, 0], [lid, lid, lid, lid]);
}

// Перила отдельно от лестницы, но из тех же резных столбов, балясин и досок, что у крыльца.
export function buildRailSegments(seed, segments) {
  const rnd = generator(seed + 3), paint = PAINTS[Math.floor(rnd() * PAINTS.length)];
  const rails = new Planks(boardMaterials(WOOD, { color: paint }), RAIL.size), balusters = new Faces(), posts = new Faces();
  const [u0, v0, u1, v1] = cell('baluster', Math.floor(rnd() * KIT.baluster.count));
  const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], newel = Math.floor(rnd() * KIT.newel.count);
  for (const { from, to, normal, postAt = [0], spacing = BALUSTER, floorAt, structuralPosts = [] } of segments) {
    const axis = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const length = axis.length();
    if (length < 0.05) continue;
    axis.normalize();
    const outward = normal.clone().setY(0).normalize(), frame = { o: from, X: axis, Y: new THREE.Vector3(0, 1, 0) };
    const rise = to.y - from.y, railTop = RAIL.height;
    rails.add([[0, railTop], [length, railTop + rise], [length, railTop - RAIL.size + rise], [0, railTop - RAIL.size]],
      frame, outward, [1, 0], RAIL.size, rnd);
    const overlapsSupport = (distance, margin = POST) => structuralPosts.some((support) =>
      Math.abs(support.distance - distance) < (support.radius ?? 0) + margin);
    for (const distance of postAt) {
      if (overlapsSupport(distance)) continue;
      const t = THREE.MathUtils.clamp(distance / length, 0, 1), base = from.clone().lerp(to, t);
      newelPost(posts, newel, base, axis, outward, RAIL.height + 0.12);
    }
    for (let distance = spacing; distance < length - POST; distance += spacing) {
      if (postAt.some((post) => Math.abs(post - distance) < POST)) continue;
      const t = distance / length, base = from.clone().lerp(to, t), top = base.y + RAIL.height - RAIL.size;
      if (floorAt) base.y = floorAt(distance);
      const half = (top - base.y) / 8;
      if (overlapsSupport(distance, half)) continue;
      const along = (offset, y) => base.clone().addScaledVector(axis, offset).setY(y).toArray();
      const across = (offset, y) => base.clone().addScaledVector(outward, offset).setY(y).toArray();
      balusters.face([along(-half, base.y), along(half, base.y), along(half, top), along(-half, top)], outward.toArray(), uv);
      balusters.face([across(-half, base.y), across(half, base.y), across(half, top), across(-half, top)], axis.toArray(), uv);
    }
  }
  return new THREE.Group().add(...rails.meshes(),
    balusters.mesh(new THREE.MeshLambertMaterial({ map: atlas('baluster'), color: repaint('baluster', paint), alphaTest: 0.5, side: THREE.DoubleSide })),
    posts.mesh(new THREE.MeshLambertMaterial({ map: atlas('newel'), color: repaint('newel', paint), alphaTest: 0.5 })));
}
