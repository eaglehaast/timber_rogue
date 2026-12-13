import { pointAt } from './maple.js';
import { beyond } from './limbs.js';
import { VOXEL } from './trunk.js';
import { limbWoodpile, voxelWoodpile } from './wood-handling.js';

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

function logSize(log, first, last) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let row = first; row <= last; row++) {
    for (let k = 0; k < log.m; k++) for (let i = 0; i < log.n; i++) {
      if (!log.at(i, row, k)) continue;
      minX = Math.min(minX, i); maxX = Math.max(maxX, i);
      minZ = Math.min(minZ, k); maxZ = Math.max(maxZ, k);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: (maxX - minX + 1) * VOXEL, y: (last - first + 1) * VOXEL, z: (maxZ - minZ + 1) * VOXEL };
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

export function woodLengths(station, row) {
  if (!station.body) return null;
  if (station.kind === 'log') {
    const { log, body } = station, { low, high } = logBounds(log);
    const below = logSize(log, low, row - 1), above = logSize(log, row + 1, high);
    const stems = connectedStems(log, body, high);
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
      return { stem: part.axis.stem, cm: Math.round((part.to - axisSAtHeight(part.axis, start)) * 100) };
    });
    const nearAssessment = below ? voxelWoodpile(below) : { fitsPile: false, needsCutting: false };
    const farAssessment = above ? voxelWoodpile(above) : { fitsPile: false, needsCutting: false };
    if (body.limbs) Object.assign(farAssessment, { fitsPile: false, needsCutting: true });
    const near = result(below ? below.y : 0, nearAssessment);
    // Без осей ствола в теле выше комля есть только боковые ветви, не его продолжение.
    const far = result(stems.length ? ends[0].cm / 100 : above ? above.y : 0, farAssessment);
    if (ends.length > 1) far.ends = ends;
    return [near, far];
  }
  if (station.kind !== 'branch' || station.axis.stem === undefined) return null;
  const { limb, part, axis, body } = station;
  const first = Math.max(part.from, limb.root(axis)), past = beyond(axis, row);
  const other = limb.parts.filter(piece => piece !== part);
  const near = { ...part, from: first, to: row }, far = { ...part, from: row, to: part.to };
  const nearParts = other.filter(piece => !past(piece.axis));
  const farParts = other.filter(piece => past(piece.axis));
  const attachedLogs = (body.logs ?? []).filter(log =>
    connectedStems(log, body, logBounds(log).high).some(stem => stem.part === part));
  if ((body.logs?.length && !attachedLogs.length) || attachedLogs.length > 1)
    throw new Error(`engineering-length: для оси ствола ${axis.stem} найдено комлей: ${attachedLogs.length}`);
  const attached = attachedLogs[0];
  const start = attached ? axisSAtHeight(axis, (attached.floor + logBounds(attached).low) * VOXEL) : first;
  const moved = (body.limbs ?? []).some(otherLimb => {
    if (otherLimb === limb || !past(otherLimb.parts[0].axis)) return false;
    let parent = otherLimb.group.parent;
    while (parent && parent !== limb.group) parent = parent.parent;
    return Boolean(parent);
  });
  const nearAssessment = limbWoodpile(near, nearParts), farAssessment = limbWoodpile(far, farParts);
  if (body.limbs) Object.assign(nearAssessment, { fitsPile: false, needsCutting: true });
  if (moved) Object.assign(farAssessment, { fitsPile: false, needsCutting: true });
  return [result(row - start, nearAssessment), result(part.to - row, farAssessment)];
}
