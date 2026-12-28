import * as THREE from 'three';
import { pointAt } from './maple.js';
import { logStem } from './log-cut.js';
import { VOXEL } from './trunk.js';

export const HOLD_DROP_LOW = -0.32, PICK_RANGE = 3.6;
export const WOODPILE_MIN_CM = 50, WOODPILE_MAX_CM = 150;
// Предел с запасом выше измеренной массы кроны с ветвями: 1 014,2 кг.
export const MAX_DRAG_MASS_KG = 1200;
// Предмет на земле должен быть виден при горизонтальном взгляде и оставаться в пределах подбора.
const GROUND_DISTANCE = 3.1, FORK_DRAG_MAX_CM = 300;
const BRANCH_DRAG_LENGTH_CM = 100;
const MIN_DETACHED_LENGTH = 0.5;
export const FALLEN_STEM_STEP = 0.5;
const pileLengthText = `${WOODPILE_MIN_CM}–${WOODPILE_MAX_CM} см`;

function assessWoodpile(radius, cm, hasMajorFork) {
  const thickEnough = radius >= 0.055;
  return {
    fitsPile: thickEnough && !hasMajorFork && cm >= WOODPILE_MIN_CM && cm <= WOODPILE_MAX_CM,
    needsCutting: thickEnough && (cm > WOODPILE_MAX_CM || hasMajorFork),
  };
}

export function fitsWoodpile(radius, cm, hasMajorFork) {
  return assessWoodpile(radius, cm, hasMajorFork).fitsPile;
}

export function limbWoodpile(part, sideParts) {
  const radius = (pointAt(part.axis, part.from).r + pointAt(part.axis, part.to).r) / 2;
  const hasMajorFork = sideParts.some((p) => p.axis.joint === 'codominant' || (p.to - p.from) > 0.45 || pointAt(p.axis, p.from).r > 0.028);
  const cm = Math.round((part.to - part.from) * 100);
  return { radius, hasMajorFork, ...assessWoodpile(radius, cm, hasMajorFork) };
}

export function voxelWoodpile(size) {
  const maxCross = Math.max(size.x, size.z), minCross = Math.max(0.04, Math.min(size.x, size.z));
  const isTwinBase = maxCross > minCross * 1.45 && maxCross > 0.42;
  const radius = Math.max(0.05, (size.x + size.z) / 4);
  const cm = Math.round(size.y * 100);
  return { radius, cm, isTwinBase, ...assessWoodpile(radius, cm, isTwinBase) };
}

export function haulSpeed(wood) {
  return wood?.canDrag ? THREE.MathUtils.clamp(1 / (1 + wood.mass / 70), 0.3, 0.85) : 1;
}

export function isFallenSideBranch(body, limb, axis) {
  if (!body || axis.stem !== undefined) return false;
  if (limb.parts[0].axis !== axis || body.logs?.length) return true;
  for (let child = axis; child.parent; child = child.parent) {
    if (body.limbs?.some(other => other.parts.some(part =>
      part.axis === child.parent && child.attach >= part.from && child.attach <= part.to))) return true;
  }
  return false;
}

export function limbSawCandidates(body, limb, requiresCutting, selectedPart) {
  const separate = Boolean(body.limb || body.limbs && !body.logs?.length);
  const candidates = [];
  for (const part of limb.parts) {
    if (selectedPart && selectedPart !== part) continue;
    const { axis } = part, first = Math.max(limb.root ? limb.root(axis) : part.from, part.from), points = [];
    const stem = axis.stem !== undefined;
    const short = body.limb && body.limb.parts[0].to - body.limb.parts[0].from < MIN_DETACHED_LENGTH;
    const sideBranch = isFallenSideBranch(body, limb, axis);
    const main = separate && part === limb.parts[0] && !sideBranch;
    if ((stem && !short) || main) {
      for (let s = first + FALLEN_STEM_STEP; s <= part.to - MIN_DETACHED_LENGTH + 1e-6; s += FALLEN_STEM_STEP) {
        points.push(s);
      }
      if (main && !points.length && part.to - first > 2 * VOXEL && requiresCutting) {
        points.push((first + part.to) / 2);
      }
    } else if (!stem && !short && (sideBranch || !part.cutFrom) && first < part.to) {
      points.push(first);
    }
    for (const kerf of limb.kerfs ?? []) {
      if (kerf.axis === axis && kerf.s >= part.from && kerf.s < part.to) points.push(kerf.s);
    }
    for (const s of [...new Set(points)].sort((a, b) => a - b)) {
      const started = limb.kerfs?.some(kerf => kerf.axis === axis && kerf.s === s) ?? false;
      const q = pointAt(axis, s);
      if (q.r < 0.05 && !started) continue;
      if (stem && !started && !limb.shape?.some(c => c.axis === axis && s >= c.from - c.r && s <= c.to + c.r)) continue;
      candidates.push({ axis, s });
    }
  }
  return candidates;
}

export function voxelSawSections(body, log, requiresCutting) {
  let low = log.ny, high = -1;
  for (let row = 0; row < log.ny; row++) {
    if (![0, 4, 8, 12].some(offset => log.sums[row * 16 + offset] > 0)) continue;
    low = Math.min(low, row);
    high = row;
  }
  if (high < low) return [];
  const candidates = new Set(log.cutRows?.keys());
  const step = Math.round(FALLEN_STEM_STEP / VOXEL);
  for (let row = low + step; row <= high - step; row += step) candidates.add(row);
  if (body.voxels === log && high - low >= 2 && high - low < 2 * step && requiresCutting) {
    const middle = (low + high) / 2;
    const interior = [];
    for (let row = low + 1; row < high; row++) {
      if ([0, 4, 8, 12].some(offset => log.sums[row * 16 + offset] > 0)) interior.push(row);
    }
    interior.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    if (interior.length) candidates.add(interior[0]);
  }
  const sections = [];
  for (const row of [...candidates].sort((a, b) => a - b)) {
    const bounds = new Map();
    for (let k = 0; k < log.m; k++) for (let i = 0; i < log.n; i++) {
      if (!log.at(i, row, k)) continue;
      const stemIndex = logStem(log, row, i, k), x = log.x(i), z = log.z(k);
      const box = bounds.get(stemIndex);
      if (!box) bounds.set(stemIndex, { row, stemIndex, minX:x, maxX:x, minZ:z, maxZ:z });
      else {
        box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x);
        box.minZ = Math.min(box.minZ, z); box.maxZ = Math.max(box.maxZ, z);
      }
    }
    for (const box of bounds.values()) {
      const width = box.maxX - box.minX + VOXEL, depth = box.maxZ - box.minZ + VOXEL;
      if (Math.min(width, depth) < 0.1 && !log.cutRows?.get(row)?.has(box.stemIndex)) continue;
      sections.push({ ...box, radius: Math.max(width, depth) / 2 });
    }
  }
  return sections;
}

function hasSawableGeometry(body, requiresCutting) {
  const limbs = body.limbs ?? (body.limb ? [body.limb] : []);
  if (limbs.some(limb => limbSawCandidates(body, limb, requiresCutting).length > 0)) return true;
  const logs = body.voxels ? [body.voxels] : body.logs ?? [];
  return logs.some(log => voxelSawSections(body, log, requiresCutting).length > 0);
}

function assertDragWhenUncuttable(canSaw, canDrag, mass) {
  if (!canSaw && !canDrag) {
    throw new Error(`classifyLimbBody: ${mass} кг нельзя ни распилить по геометрии, ни перетащить`);
  }
}

// Ветка волочится по рельефу. Высоту задаёт нижняя точка её сучьев, даже если игрок смотрит вверх.
export function dragBranch(body, world, feet, forward, dt) {
  const blend = -Math.expm1(-8 * dt);
  const offset = world.root.position;
  const target = feet.clone().addScaledVector(forward, body.wood.holdDist).sub(offset);
  body.position.x = THREE.MathUtils.lerp(body.position.x, target.x, blend);
  body.position.z = THREE.MathUtils.lerp(body.position.z, target.z, blend);
  const axis = body.wood.cutDir.clone().applyQuaternion(body.quaternion);
  const heading = forward.clone().multiplyScalar(axis.dot(forward) < 0 ? -1 : 1);
  const turn = new THREE.Quaternion().setFromUnitVectors(axis, heading).multiply(body.quaternion);
  body.quaternion.slerp(turn, blend);
  const point = new THREE.Vector3();
  let support = -Infinity;
  for (const capsule of body.capsules) {
    for (const end of [capsule.a, capsule.b]) {
      point.copy(end).applyQuaternion(body.quaternion);
      const floor = world.height(offset.x + body.position.x + point.x, offset.z + body.position.z + point.z);
      support = Math.max(support, floor - offset.y - point.y + capsule.r);
    }
  }
  body.position.y = support;
  body.place();
}

// Анализирует любое игровое тело отпила (и ветки/верхушки с body.limb, и воксельные чурбаки/клинья из dropPiece в main.js).
export function classifyLimbBody(body) {
  const limb = body.limb ?? body.limbs?.[0];
  // Целое дерево с комлем и длинный ствол требуют разделки. Отдельная
  // развилка может состоять из нескольких связанных частей без комля.
  if (body.limbs && (body.logs?.length || !limb || body.limbs.some(l =>
    l.parts.some(p => p.axis.stem !== undefined && Math.round((p.to - p.from) * 100) > FORK_DRAG_MAX_CM)))) {
    const actualMass = 1 / body.invMass;
    const mass = Math.round(actualMass * 10) / 10;
    const canSaw = hasSawableGeometry(body, true);
    const tooHeavy = actualMass > MAX_DRAG_MASS_KG && canSaw;
    const canDrag = !tooHeavy;
    assertDragWhenUncuttable(canSaw, canDrag, mass);
    body.wood = {
      kind: 'tree', length: 3, cm: 300, radius: 0.2, mass, cutDir: new THREE.Vector3(0, 0, 1),
      twigs: 0, fitsPile: false, canDrag, canRoll: false, canSaw,
      requiresCutting: true, tooHeavy, holdDist: GROUND_DISTANCE,
      title: `Поваленное дерево (${mass} кг)`,
      verdict: tooHeavy
        ? `Масса превышает ${MAX_DRAG_MASS_KG} кг — распили дерево на части`
        : 'Можно тащить по земле прямо к костру',
    };
    return body;
  }
  if (limb) {
    const mainPart = limb.parts[0];
    const p0 = pointAt(mainPart.axis, mainPart.from), p1 = pointAt(mainPart.axis, mainPart.to);
    const cutVec = p1.p.clone().sub(p0.p);
    const length = mainPart.to - mainPart.from;
    const cutDir = cutVec.lengthSq() > 1e-6 ? cutVec.normalize() : new THREE.Vector3(0, 0, 1);
    if (body.limbs) {
      const local = body.object.getWorldQuaternion(new THREE.Quaternion()).invert();
      cutDir.applyQuaternion(limb.group.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(local);
    }
    const actualMass = body.limbs ? 1 / body.invMass : limb.weight.mass;
    const mass = Math.round(actualMass * 10) / 10;
    const cm = Math.round(length * 100);

    const sideParts = limb.parts.slice(1);
    const profile = limbWoodpile(mainPart, sideParts);
    const radius = profile.radius;
    const hasMajorFork = profile.hasMajorFork || body.limbs?.length > 1;
    const fitsPile = profile.fitsPile && !hasMajorFork;
    const isThickStem = radius >= 0.055;
    const isLog = isThickStem && !hasMajorFork;
    const minorTwigs = isLog ? sideParts.length : 0;

    // Сохраняем геометрические места пропила отдельно от допуска к ручной переноске.
    const needsBranchTrim = isThickStem && hasMajorFork;
    const fromBranch = mainPart.axis.level > 0 && mainPart.axis.stem === undefined;
    const requiresCutting = !fromBranch && isThickStem && cm > (hasMajorFork ? FORK_DRAG_MAX_CM : WOODPILE_MAX_CM);
    const canSaw = hasSawableGeometry(body, requiresCutting);
    const tooHeavy = actualMass > MAX_DRAG_MASS_KG && canSaw;
    const canRoll = !tooHeavy && canSaw && !requiresCutting && isLog && cm <= WOODPILE_MAX_CM && mass > 30;
    const canDrag = !tooHeavy && !canRoll &&
      (cm > WOODPILE_MAX_CM || !isLog && cm > BRANCH_DRAG_LENGTH_CM || mass > 30 || !canSaw);
    assertDragWhenUncuttable(canSaw, canDrag, mass);
    const kind = !isLog || canDrag ? (cm <= 40 && mass < 2.5 ? 'twig' : 'branch') : 'log';

    const title = tooHeavy
      ? `Массивная древесина (${cm} см, ${mass} кг)`
      : canRoll
        ? `Тяжёлое бревно (${cm} см, ${mass} кг)`
        : kind === 'twig'
          ? `Откушенная мелкая ветка с листвой (${cm} см)`
          : kind === 'branch'
            ? (needsBranchTrim ? `Ветвь с развилкой (${cm} см, ${mass} кг)` : `Ветвь клёна с листвой (~${cm} см, ${mass} кг)`)
            : minorTwigs > 0
              ? `Бревно с веточками (${cm} см, ${mass} кг)`
              : `Бревно (${cm} см, ${mass} кг)`;

    const verdict = tooHeavy
      ? `Масса превышает ${MAX_DRAG_MASS_KG} кг — распили древесину на части`
      : canDrag ? 'Можно тащить по земле прямо к костру'
      : fitsPile
        ? (canRoll
          ? `В поленницу (${pileLengthText}) · тяжёлое — катим по земле как колесо`
          : minorTwigs > 0 ? `В поленницу (${pileLengthText}) · мелкие веточки и листва останутся на полене` : `Подходит в поленницу (${pileLengthText})`)
        : needsBranchTrim
          ? 'С развилкой в поленницу не ляжет — отпили сук или брось в костёр'
          : kind === 'twig'
            ? 'Мелкая ветка от полена → в костёр'
            : kind === 'branch'
              ? `Крупная ветка (${mass} кг) → в костёр (горит с дымом)`
              : `Короткий чурбак (${cm} см < ${WOODPILE_MIN_CM} см) → пойдёт в костёр`;

    body.wood = {
      kind, length, cm, radius, mass, cutDir,
      twigs: minorTwigs, fitsPile, tooHeavy, canRoll, canDrag, canSaw, requiresCutting, needsBranchTrim,
      holdDist: canRoll || canDrag ? GROUND_DISTANCE : kind === 'branch' ? THREE.MathUtils.clamp(1.6 + body.reach * 0.45, 1.7, 2.45) : 1.65,
      title, verdict,
    };
    return body;
  }

  // Воксельный кусок низа ствола (клин из подпила или отпиленный чурбак комля из dropPiece в main.js)
  body.object.updateMatrixWorld(true);
  const localBox = new THREE.Box3();
  body.object.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    child.geometry.computeBoundingBox();
    if (child.geometry.boundingBox) {
      const b = child.geometry.boundingBox.clone();
      b.min.add(child.position);
      b.max.add(child.position);
      localBox.union(b);
    }
  });
  const size = localBox.isEmpty() ? new THREE.Vector3(0.3, 0.5, 0.3) : localBox.getSize(new THREE.Vector3());
  // На стоящем комле волокна идут вдоль Y, а ширина и глубина сечения — X и Z
  const length = size.y;
  const { radius, cm, isTwinBase, fitsPile } = voxelWoodpile(size);
  const cutDir = new THREE.Vector3(0, 1, 0);
  const actualMass = 1 / body.invMass;
  const mass = Math.round(actualMass * 10) / 10;
  const requiresCutting = isTwinBase || cm > WOODPILE_MAX_CM;
  const canSaw = hasSawableGeometry(body, requiresCutting);
  const tooHeavy = actualMass > MAX_DRAG_MASS_KG && canSaw;
  const canRoll = !tooHeavy && canSaw && !requiresCutting && cm <= WOODPILE_MAX_CM && mass > 30;
  const canDrag = !tooHeavy && !canRoll && (cm > WOODPILE_MAX_CM || mass > 30 || !canSaw);
  assertDragWhenUncuttable(canSaw, canDrag, mass);
  const kind = fitsPile ? 'log' : 'chunk';
  const title = isTwinBase
    ? `Сдвоенный комель (${cm} см, ${mass} кг)`
    : tooHeavy
      ? `Массивный комель (${cm} см, ${mass} кг)`
      : canRoll
        ? `Тяжёлый комель (${cm} см, ${mass} кг)`
        : fitsPile
          ? `Бревно комля (${cm} см, ${mass} кг)`
          : `Обрезок ствола (${cm} см, ${mass} кг)`;
  const verdict = tooHeavy
    ? `Масса превышает ${MAX_DRAG_MASS_KG} кг — распили древесину на части`
    : canDrag
      ? 'Можно тащить по земле прямо к костру'
      : fitsPile
        ? (canRoll ? `В поленницу (${pileLengthText}) · тяжёлое — катим как колесо` : `Подходит в поленницу (${pileLengthText})`)
        : `Короткий кусок (${cm} см < ${WOODPILE_MIN_CM} см) → пойдёт в костёр`;

  body.wood = {
    kind, length, cm, radius, mass, cutDir,
    twigs: 0, fitsPile, tooHeavy, canRoll, canDrag, canSaw, requiresCutting,
    holdDist: canRoll || canDrag ? GROUND_DISTANCE : 1.65,
    title, verdict,
  };
  return body;
}
