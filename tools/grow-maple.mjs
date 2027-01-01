import * as THREE from 'three';
import { STEP, makeAxis, section, walk } from '../src/axis.js';
import { loadLeafAtlas, segments, trunkProfile } from '../src/maple.js';
import { random } from '../src/random.js';

const LEAVES = await loadLeafAtlas();
// Клён ясенелистный (американский) — сорняк: растёт быстро и как попало. Ствол тянется к свету,
// теряет вершину, и лидером становится боковая ветка — так набираются изгибы и смещённая вершина,
// на месте старой вершины остаётся сухой пенёк. Почти у половины деревьев ствол раздваивается.
// Ветви супротивные: парами, пара повёрнута к прошлой на четверть оборота, многие почки не трогаются.
// Ветви поникают. Больше их со светлой стороны, куда клонится ствол.
//
const LEAF_SHARE = 7 / 22; // листья к ветвям по массе (Silvics: ветви 22%, листья 7% надземной массы)
const UP = new THREE.Vector3(0, 1, 0);

const rand = (a, b) => a + random() * (b - a);
const flat = (az) => new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
const wobble = (d, k) => d.add(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(k)).normalize();

// Ветви на оси parent: узлы через 0.35–0.6 м, на узле пара супротивных почек, каждая трогается с вероятностью chance(out).
function branch(parent, from, axes) {
  const level = parent.level + 1;
  let turn = random() * Math.PI;
  for (let s = from + rand(0.2, 0.5); s < parent.len - 0.3; s += level === 1 ? rand(0.35, 0.6) : rand(0.2, 0.35)) {
    turn += Math.PI / 2;
    const at = section(parent, s);
    for (const side of [0, Math.PI]) {
      const out = around(at, turn + side + rand(-0.3, 0.3));
      if (random() > chance(parent, out, s)) continue;
      bud(parent, s, out, axes);
    }
  }
}

// Направление поперёк оси в сечении at под углом phi в его рамке.
const around = (at, phi) => at.frame[0].clone().multiplyScalar(Math.cos(phi)).addScaledVector(at.frame[1], Math.sin(phi));

// Ветвь из почки на оси parent на длине дуги s, наружу в сторону out, со всем, что на ней вырастет.
function bud(parent, s, out, axes) {
  const level = parent.level + 1;
  const at = section(parent, s);
  const el = level === 1 ? rand(0.6, 1.1) : rand(0.5, 1.0);
  const dir = at.tangent.clone().multiplyScalar(Math.cos(el)).addScaledVector(out, Math.sin(el)).normalize();
  const r0 = Math.min(at.r * rand(0.35, 0.65), level === 3 ? 0.012 : Infinity);
  const len = level === 1 ? rand(3, 6) * (1 - 0.6 * (s / parent.len)) : level === 2 ? rand(0.8, 2) * (1 - 0.4 * (s / parent.len)) : rand(0.3, 0.7);
  const droop = [0, 0.12, 0.15, 0.05][level];
  const ctrl = walk(at.center, dir, len, Math.min(0.3, len / 3), (d) => {
    wobble(d, 0.15).addScaledVector(UP, -droop).normalize();
  });
  const axis = makeAxis(ctrl, (q, l) => Math.max(0.004, r0 * (1 - q / l) ** 0.7), {
    parent, attach: s, level, joint: r0 / at.r < 0.35 ? 'twig' : 'collar',
  });
  axes.push(axis);
  if (level < 3) branch(axis, 0.3 * axis.len, axes);
  return axis;
}

// Низ ствола, в зоне пиления, до длины дуги above: клён и здесь не голый. Редкие нижние ветви и волчки — пучки тонких побегов из спящих почек, торчащие вверх: чаще у земли,
// где ствол раздаётся. Каждая такая ветвь помечена low: при валке она уходит с тем, на чём растёт.
function low(trunk, above, axes) {
  for (let n = Math.floor(rand(0, 3.5)); n > 0; n--) {
    const s = rand(0.9, above - 0.2);
    bud(trunk, s, around(section(trunk, s), random() * Math.PI * 2), axes).low = true;
  }
  for (let n = Math.floor(rand(0, 3.5)); n > 0; n--) {
    const s0 = 0.1 + (above - 0.3) * random() ** 2;
    const phi = random() * Math.PI * 2;
    for (let k = 2 + Math.floor(random() * 4); k > 0; k--) {
      const s = s0 + rand(-0.05, 0.05);
      const at = section(trunk, s);
      const el = rand(0.25, 0.6);
      const dir = at.tangent.clone().multiplyScalar(Math.cos(el)).addScaledVector(around(at, phi + rand(-0.5, 0.5)), Math.sin(el)).normalize();
      const r0 = rand(0.005, 0.014), len = rand(0.4, 1.4);
      const shoot = makeAxis(walk(at.center, dir, len, len / 3, (d) => wobble(d, 0.12).addScaledVector(UP, 0.05).normalize()),
        (q, l) => Math.max(0.003, r0 * (1 - q / l) ** 0.7), { parent: trunk, attach: s, level: 2, joint: 'twig' });
      shoot.low = true;
      axes.push(shoot);
      branch(shoot, 0.4 * len, axes);
    }
  }
}

// Какая доля почек на оси трогается: у ствола больше со светлой стороны, к концу ветви — меньше.
function chance(parent, out, s) {
  if (parent.level === 0) return 0.55 + 0.25 * out.clone().setY(0).normalize().dot(parent.light);
  return parent.level === 1 ? 0.6 : 0.65 * (1 - 0.4 * (s / parent.len));
}

// Лидер — ствол дерева. stem — его низ (ствол формы trunkShape): ниже zone ось идёт точно по нему,
// выше растёт сама до высоты height: тянется к свету, всё слабее, и вверх; иногда теряет вершину —
// новый лидер уходит вбок, старая вершина остаётся сухим пеньком. split — где он раздваивается выше зоны.
function leader(stem, index, zone, height, split, axes, parent = null) {
  const R = stem.radius * stem.scale(zone);
  const light = flat(stem.leanAz);
  const ctrl = [];
  for (let y = 0; y < zone; y += STEP) ctrl.push(stem.center(y).setY(y));
  const stubs = [];
  const pull = rand(0.02, 0.1);
  const top = walk(stem.center(zone).setY(zone), stem.axis(zone), height - zone, 0.4, (d, f) => {
    // От зоны ствол уходит плавно, а не изломом: увод к свету и шатание набирают силу за первые метры.
    const ease = THREE.MathUtils.smoothstep(f, 0, 0.25);
    wobble(d, 0.06 * ease).addScaledVector(light, pull * ease * (1 - f)).addScaledVector(UP, 0.04).normalize();
    if (f > 0.2 && f < 0.85 && random() < 0.05) {
      stubs.push({ f, dir: d.clone() });
      const side = new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize();
      d.addScaledVector(side, rand(0.4, 0.8)).normalize();
    }
  });
  ctrl.push(...top);
  const ground = (s) => stem.radius * stem.scale(s);
  const trunkR = (s, len) => (s < zone ? ground(s) : Math.max(0.01, R * (1 - (s - zone) / (len - zone)) ** 1.2 * (s > split ? 0.8 : 1)));
  // Второй ствол двойного дерева растёт от общего комля: сидит на первом у земли, как равный.
  const trunk = makeAxis(ctrl, trunkR, parent ? { parent, joint: 'codominant' } : {});
  trunk.stem = index;
  // Сечение ствола: внизу — профиль ствола формы (по азимуту на местности), выше зоны за полтора метра круглеет.
  trunk.profile = trunkProfile(trunk, stem, zone);
  trunk.light = light;
  axes.push(trunk);
  // Кривая ствола внизу идёт почти по вертикали, поэтому длина дуги до зоны — почти высота.
  const above = trunk.points.find((q) => q.p.y >= zone).s;
  // Кора ствола ложится так же, как на кубиках: по кругу — азимут на местности на радиус низа, вдоль — высота.
  trunk.bark = { radius: stem.radius, s: above, y: zone };
  low(trunk, above, axes);
  for (const { f, dir } of stubs) {
    const s = above + f * (height - zone);
    const at = section(trunk, s);
    const r0 = at.r * 0.8;
    axes.push(makeAxis(walk(at.center, dir, rand(0.15, 0.4), 0.1, () => {}), (q, l) => r0 * (1 - 0.3 * q / l),
      { parent: trunk, attach: s, joint: 'collar', level: 1, dead: true }));
  }
  return { trunk, above };
}

// Ствол и всё, что на нём. shape — низ дерева (trunkShape), один или два ствола: каждый — свой лидер.
// height — высота дерева; второй ствол двойного чуть ниже первого. У одиночного ствол раздваивается
// выше зоны почти у половины деревьев.
export function growSkeleton(shape, zone, height) {
  const axes = [];
  const twin = shape.stems.length > 1;
  const split = !twin && random() < 0.45 ? zone + rand(1.5, 4) : Infinity;
  const { trunk, above } = leader(shape.stems[0], 0, zone, height, split, axes);
  for (let i = 1; i < shape.stems.length; i++) {
    const other = leader(shape.stems[i], i, zone, height * rand(0.8, 0.95), Infinity, axes, trunk);
    branch(other.trunk, other.above + 0.3, axes);
  }

  if (split < Infinity) {
    // Второй лидер выходит из развилки. При узком угле в развилке зажимается кора.
    const s = above + (split - zone);
    const at = section(trunk, s);
    const side = new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize();
    const angle = rand(0.3, 0.8);
    const dir = at.tangent.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)).normalize();
    const len = (height - split) * rand(0.75, 0.95);
    const r0 = at.r * 0.8;
    const other = makeAxis(walk(at.center, dir, len, 0.4, (d, f) => wobble(d, 0.06).addScaledVector(UP, 0.05 * f).normalize()),
      (q, l) => Math.max(0.01, r0 * (1 - q / l) ** 0.75),
      { parent: trunk, attach: s, joint: 'codominant', included: angle < 0.55 ? rand(0.3, 0.8) : 0, includedTo: rand(0.2, 0.6) });
    other.light = trunk.light;
    axes.push(other);
    branch(other, 0.5, axes);
  }
  branch(trunk, above + 0.3, axes);
  axes.forEach((a, i) => { a.id = i; });
  return { axes, trunk, zone };
}

// Длина кадра листа (м) по виду: отдельный листочек, тройчатый, из пяти листочков. Сам лист — около 0,8 кадра.
const LEAF_FRAME = [0.15, 0.26, 0.33];
const NODE = [0.035, 0.06]; // м между парами листьев вдоль веточки

// «Разлёт». Ветвь приподнимается и уходит вбок, сохраняя конец в кроне.
// Перестраиваем до расчёта массы и резов, с прежним числом колец.
function spread(a, main) {
  const { points, parent, len } = a;
  const { tangent: up, r } = section(parent, a.attach);
  const span = Math.min(len * .87, 1.16 + r);
  const strength = Math.min(1, span / .72) * (1 - THREE.MathUtils.smoothstep(points[0].t.dot(up), .49, .98));
  const lateral = up.clone().cross(section(a, r + .21).center.sub(points[0].p)).normalize();
  if (main) a.attach -= Math.min(r + .48 * points[0].r, .34 * span) * .82 * strength;
  const shift = section(parent, a.attach).center.sub(points[0].p);
  const ctrl = points.map(({ p, s }) => {
    const u = Math.min(1, s / span);
    if (!main) return p.clone().addScaledVector(shift, 1 - THREE.MathUtils.smoothstep(u, 0, 1));
    const bow = 16 * u * u * (1 - u) ** 2 * strength * span;
    return p.clone().addScaledVector(shift, (1 - u) ** 2 * (1 + .8 * u))
      .addScaledVector(up, .08 * bow).addScaledVector(lateral, (a.id % 2 ? .16 : -.16) * bow);
  });
  const next = makeAxis(ctrl, (s, length) => section(a, s * len / length).r, { samples: points.length });
  a.points = next.points;
  a.len = next.len;
  if (main) {
    const { n, b } = a.points[0];
    a.spread = { span, angle: Math.atan2(up.dot(b), up.dot(n)) };
  }
  // Расстояние до почки меняется вместе с длиной дуги до неё.
  const distances = [0];
  for (let i = 1; i < ctrl.length; i++) distances.push(distances[i-1] + ctrl[i].distanceTo(ctrl[i-1]));
  for (const child of a.children) {
    const x = child.attach / len * (ctrl.length - 1);
    const i = Math.min(Math.floor(x), ctrl.length - 2);
    child.attach = THREE.MathUtils.lerp(distances[i], distances[i+1], x-i) * a.len / distances.at(-1);
    spread(child, false);
  }
}

// Листья на концевых веточках осей axes: где сидит (ось и длина дуги s, точка at), куда идёт черешок (up),
// куда смотрит лицо (face), какая клетка атласа и длина кадра h. Центр листа — center.
function placeCards(axes, trunk) {
  const { base, kind } = LEAVES;
  const cards = [];
  for (const a of axes) {
    if (a.dead || a.level < 2) continue;
    let turn = random() * Math.PI;
    for (let s = 0.3 * a.len; s <= a.len; s += rand(...NODE), turn += Math.PI / 2) {
      const at = section(a, s);
      const outward = at.center.clone().sub(section(trunk, Math.min(trunk.len, at.center.y)).center).setY(0).normalize();
      const across = new THREE.Vector3().crossVectors(at.tangent, Math.abs(at.tangent.y) > 0.9 ? outward : UP).normalize();
      for (const side of [0, Math.PI]) {
        const out = across.clone().applyAxisAngle(at.tangent, turn + side + rand(-0.3, 0.3));
        const up = at.tangent.clone().multiplyScalar(0.6).add(out).addScaledVector(UP, rand(0, 0.4)).normalize();
        const face = UP.clone().addScaledVector(outward, 0.5).add(new THREE.Vector3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3)));
        face.addScaledVector(up, -face.dot(up)).normalize();
        const cell = Math.floor(random() * base.length), h = LEAF_FRAME[kind[cell]] * rand(0.85, 1.15);
        cards.push({ axis: a, s, at: at.center, up, face, cell, h, center: at.center.clone().addScaledVector(up, h * 0.45) });
      }
    }
  }
  return cards;
}

// Клён выше зоны пиления — куски скелета, из которых игра собирает отпиливаемые ветки (limbs.js):
// у каждого ствола крона, у неё — нижние ветви и волчки, каждая своим куском (y — на какой высоте она
// сидит на стволе). Кусок — оси parts ({ axis, from, to }), листья cards и cloud — середина его листвы.
// Кора ствола начинается кольцом ниже from: трубка заходит внутрь кубиков и при качании не открывает щель.
// Масса листьев — доля LEAF_SHARE от массы ветвей — поровну на карточки. Узлы ствола (knots — точки на оси
// с радиусом) — по ним падающее дерево ложится на землю. Стволы двойного дерева падают порознь.
export function growMaple(shape, zone, height, from) {
  const skeleton = growSkeleton(shape, zone, height);
  const { axes, trunk } = skeleton;
  for (const axis of axes) {
    if (axis.parent?.bark && axis.level === 1 && !axis.dead && !axis.low && axis.points[0].r > .024) spread(axis, true);
  }
  const stemOf = (a) => (a.stem !== undefined ? a.stem : stemOf(a.parent));
  const lowOf = (a) => (a.low ? a : a.parent && lowOf(a.parent));
  const part = (a) => ({ axis: a, from: a.stem !== undefined ? a.points[a.points.findIndex((q) => q.p.y >= from) - 1].s : 0, to: a.len });
  const piece = (own) => {
    const cards = placeCards(own, trunk);
    const cloud = cards.reduce((c, k) => c.add(k.at), new THREE.Vector3()).divideScalar(Math.max(1, cards.length));
    return { parts: own.map(part), cards, cloud };
  };
  const lows = axes.filter((a) => a.low).map((root) => ({
    root, ...piece(axes.filter((a) => lowOf(a) === root)), y: section(root.parent, root.attach).center.y,
  }));
  const crowns = shape.stems.map((_, i) => ({
    ...piece(axes.filter((a) => stemOf(a) === i && !lowOf(a))), knots: [],
    lows: lows.filter((l) => stemOf(l.root) === i).map(({ parts, cards, cloud, y }) => ({ parts, cards, cloud, y })),
  }));
  const cards = [...crowns, ...lows].flatMap((c) => c.cards);
  let branches = 0;
  for (const a of axes) if (a.level > 0) segments({ axis: a }, zone, (m) => { branches += m; });
  for (const card of cards) card.mass = (LEAF_SHARE * branches) / cards.length;
  for (const a of axes.filter((x) => x.level === 0 || x.joint === 'codominant')) {
    for (let s = 0; s <= a.len; s += 0.5) {
      const at = section(a, s);
      if (at.center.y >= zone) crowns[stemOf(a)].knots.push({ at: at.center, r: at.r });
    }
  }
  return { skeleton, crowns };
}
