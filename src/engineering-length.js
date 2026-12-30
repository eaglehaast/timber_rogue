import { DENSITY, pointAt, segments } from './maple.js';
import { beyond } from './limbs.js';
import { logStem, logTipLimbs } from './log-cut.js';
import { VOXEL } from './trunk.js';
import { limbWoodpile, voxelWoodpile, MAX_DRAG_MASS_KG, isFallenSideBranch } from './wood-handling.js';

function logBounds(log) {
  let low = log.ny, high = -1;
  for (let row = 0; row < log.ny; row++) {
    if ([0, 4, 8, 12].some(offset => log.sums[row * 16 + offset] > 0)) {
      low = Math.min(low, row);
      high = row;
    }
  }
  if (high < low) throw new Error('engineering-length: древесина не содержит занятых слоёв');
  return { low, high };
}

function logSize(log, first, last, stem) {
  let count = 0, top = first;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let row = first; row <= last; row++) {
    for (let k = 0; k < log.m; k++) for (let i = 0; i < log.n; i++) {
      if (!log.at(i, row, k) || (stem !== undefined && logStem(log, row, i, k) !== stem)) continue;
      count++;
      top = row;
      minX = Math.min(minX, i); maxX = Math.max(maxX, i);
      minZ = Math.min(minZ, k); maxZ = Math.max(maxZ, k);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { mass: count * VOXEL ** 3 * DENSITY, x: (maxX - minX + 1) * VOXEL, y: (top - first + 1) * VOXEL, z: (maxZ - minZ + 1) * VOXEL };
}

function axisSAtHeight(axis, y) {
  for (let i = 1; i < axis.points.length; i++) {
    const a = axis.points[i - 1], b = axis.points[i];
    if (y >= Math.min(a.p.y, b.p.y) && y <= Math.max(a.p.y, b.p.y) && a.p.y !== b.p.y)
      return a.s + (b.s - a.s) * (y - a.p.y) / (b.p.y - a.p.y);
  }
  throw new Error(`engineering-length: высота ${y} вне оси ствола ${axis.id}`);
}

function stemRow(log, stem, start, end, step) {
  if (!log.shape?.inside) throw new Error('engineering-length: у многоствольного комля нет маски стволов');
  for (let row = start; step > 0 ? row <= end : row >= end; row += step) {
    const y = (log.floor + row + .5) * VOXEL;
    for (let k = 0; k < log.m; k++) for (let i = 0; i < log.n; i++) {
      if (log.at(i, row, k) && (log.shape.inside(log.x(i), y, log.z(k)) & (1 << stem))) return row;
    }
  }
  return null;
}

function connectedStems(log, body, high) {
  if (!body.limbs?.length) return [];
  const top = (log.floor + high + 1) * VOXEL;
  const stems = [];
  for (const limb of body.limbs) for (const part of limb.parts) {
    if (part.axis.stem === undefined) continue;
    if (part.cutFrom) throw new Error(`engineering-length: ось ствола ${part.axis.stem} отделена от комля`);
    const first = Math.max(part.from, limb.root(part.axis));
    const root = pointAt(part.axis, first).p;
    if (Math.abs(root.y - top) > VOXEL * 2)
      throw new Error(`engineering-length: ось ствола ${part.axis.stem} начинается на ${root.y}, торец комля на ${top}`);
    if (stems.some(stem => stem.part.axis.stem === part.axis.stem))
      throw new Error(`engineering-length: повторная ось ствола ${part.axis.stem}`);
    stems.push({ part, first });
  }
  return stems.sort((a, b) => a.part.axis.stem - b.part.axis.stem);
}

function result(length, assessment) {
  return { ...assessment, cm: Math.round(length * 100) };
}

export function formatWoodLength(fragment) {
  if (!fragment.ends) return fragment.cm + ' см';
  return fragment.ends.map(end => `${end.stem + 1}: ${end.cm}`).join(' · ') + ' см';
}

export function woodLengths(station, row, dimension = false) {
  if (!station.body) return null;
  if (station.kind === 'log') {
    const { log, body } = station, { low, high } = logBounds(log);
    const below = logSize(log, low, row - 1), above = logSize(log, row + 1, high, station.stemIndex);
    const stems = connectedStems(log, body, high)
      .filter(({part}) => station.stemIndex === undefined || part.axis.stem === station.stemIndex);
    const ends = stems.map(({ part, first: root }) => {
      let first = row + 1;
      if (stems.length > 1) {
        const topRow = stemRow(log, part.axis.stem, high, row + 1, -1);
        first = stemRow(log, part.axis.stem, row + 1, high, 1);
        if (topRow === null || first === null ||
          Math.abs(pointAt(part.axis, root).p.y - (log.floor + topRow + 1) * VOXEL) > VOXEL * 2)
          throw new Error(`engineering-length: нет древесины у основания оси ствола ${part.axis.stem}`);
      }
      const start = (log.floor + first) * VOXEL;
      // Схема измеряет целую деталь, оценка поленьев исключает слой, который снимет цепь.
      const origin = dimension ? (log.floor + low) * VOXEL : start;
      return { stem: part.axis.stem, cm: Math.round((part.to - axisSAtHeight(part.axis, origin)) * 100) };
    });
    const nearAssessment = below ? voxelWoodpile(below) : { fitsPile: false, needsCutting: false };
    const farAssessment = above ? voxelWoodpile(above) : { fitsPile: false, needsCutting: false };
    const tipLimbs = logTipLimbs(log, row, station.stemIndex, body.limbs ?? [], station.stems);
    if (tipLimbs.length) Object.assign(farAssessment, { fitsPile: false, needsCutting: true });
    const fork = station.stemIndex !== undefined && (body.limbs?.some(limb => limb.stem !== station.stemIndex)
      || stemRow(log, 1 - station.stemIndex, row, high, 1) !== null);
    if (fork) Object.assign(nearAssessment, { fitsPile: false, needsCutting: true });
    const near = result(below ? below.y : 0, nearAssessment);
    // Без осей ствола в теле выше комля есть только боковые ветви, не его продолжение.
    const far = result(stems.length ? ends[0].cm / 100 : above ? above.y : 0, farAssessment);
    if (dimension) {
      near.cm = Math.round((row - low) * VOXEL * 100);
      for (const end of ends) end.cm -= near.cm;
      far.cm = (ends[0]?.cm ?? Math.round((high - low + 1) * VOXEL * 100) - near.cm);
    }
    if (ends.length > 1) far.ends = ends;
    const baseMass = fork ? 1 / body.invMass - (above?.mass ?? 0)
      - tipLimbs.reduce((mass, limb) => mass + limb.weight.mass, 0) : below?.mass ?? 0;
    return handling(body, near, far, baseMass);
  }
  if (station.kind !== 'branch' || !station.part) return null;
  const { limb, part, axis, body } = station;
  const first = Math.max(part.from, limb.root(axis)), past = beyond(axis, row);
  const other = limb.parts.filter(piece => piece !== part);
  const near = { ...part, from: first, to: row }, far = { ...part, from: row, to: part.to };
  const nearParts = other.filter(piece => !past(piece.axis));
  const farParts = other.filter(piece => past(piece.axis));
  const side = isFallenSideBranch(body, limb, axis);
  const attachedLogs = axis.stem === undefined ? [] : (body.logs ?? []).filter(log =>
    connectedStems(log, body, logBounds(log).high).some(stem => stem.part === part));
  if ((axis.stem !== undefined && body.logs?.length && !attachedLogs.length) || attachedLogs.length > 1)
    throw new Error(`engineering-length: для оси ствола ${axis.stem} найдено комлей: ${attachedLogs.length}`);
  const attached = attachedLogs[0];
  const start = attached ? axisSAtHeight(axis, (attached.floor + logBounds(attached).low) * VOXEL) : first;
  const moved = (body.limbs ?? []).filter(otherLimb => {
    if (otherLimb === limb || !past(otherLimb.parts[0].axis)) return false;
    let parent = otherLimb.group.parent;
    while (parent && parent !== limb.group) parent = parent.parent;
    return Boolean(parent);
  });
  const nearAssessment = limbWoodpile(near, nearParts), farAssessment = limbWoodpile(far, farParts);
  if (attached || body.limbs?.some(l => l !== limb && !moved.includes(l))) Object.assign(nearAssessment, { fitsPile: false, needsCutting: true });
  if (moved.length) Object.assign(farAssessment, { fitsPile: false, needsCutting: true });
  // У бокового сучка на ближней стороне остаётся родитель, а не отдельное полено.
  const base = result(row - start, nearAssessment);
  if (side) Object.assign(base, { attached: true, fitsPile: false, needsCutting: true });
  const tip = result(part.to - row, farAssessment);
  if (dimension) tip.cm = Math.round((part.to - start) * 100) - base.cm;
  const total = 1 / body.invMass;
  let tipMass = 0;
  // Если всё дерево легче предела, взвешивать будущие части по отдельности незачем.
  if (total > MAX_DRAG_MASS_KG) {
    for (const piece of [far, ...farParts]) segments(piece, limb.zone, mass => { tipMass += mass; });
    for (const card of limb.cards) if (past(card.axis, card.s)) tipMass += card.mass;
    for (const other of moved) tipMass += other.weight.mass;
  }
  return handling(body, base, tip, total - tipMass);
}

function handling(body, base, tip, baseMass) {
  const total = 1 / body.invMass;
  for (const fragment of [base, tip]) {
    const mass = fragment === base ? baseMass : total - baseMass;
    fragment.movable = !fragment.attached && !(mass > MAX_DRAG_MASS_KG && fragment.needsCutting);
  }
  return [base, tip];
}
