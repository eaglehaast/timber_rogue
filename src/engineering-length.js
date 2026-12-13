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

function connectedStem(log, body, row, high, center) {
  if (!body.limbs?.length) return null;
  const top = (log.floor + high + 1) * VOXEL;
  const candidates = [];
  for (const limb of body.limbs) for (const part of limb.parts) {
    if (part.axis.stem === undefined || part.cutFrom) continue;
    const first = Math.max(part.from, limb.root(part.axis));
    const root = pointAt(part.axis, first).p;
    if (Math.abs(root.y - top) > VOXEL * 2) continue;
    const closest = part.axis.points.reduce((best, point) =>
      Math.abs(point.p.y - (log.floor + row + .5) * VOXEL) < Math.abs(best.p.y - (log.floor + row + .5) * VOXEL) ? point : best);
    candidates.push({ limb, part, first, distance: Math.hypot(closest.p.x - center.x, closest.p.z - center.z) });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0] ?? null;
}

function result(length, assessment) {
  return { ...assessment, cm: Math.round(length * 100) };
}

export function woodLengths(station, row) {
  if (!station.body) return null;
  if (station.kind === 'log') {
    const { log, body } = station, { low, high } = logBounds(log);
    const below = logSize(log, low, row - 1), above = logSize(log, row + 1, high);
    const stem = connectedStem(log, body, row, high, station.sections.get(row).center);
    const base = (log.floor + low) * VOXEL, cutLow = (log.floor + row) * VOXEL;
    const cutHigh = (log.floor + row + 1) * VOXEL;
    const nearLength = stem ? axisSAtHeight(stem.part.axis, cutLow) - axisSAtHeight(stem.part.axis, base) : below?.y ?? 0;
    const farLength = stem ? stem.part.to - axisSAtHeight(stem.part.axis, cutHigh) : above?.y ?? 0;
    const nearAssessment = below ? voxelWoodpile(below) : { fitsPile: false, needsCutting: false };
    const farAssessment = above ? voxelWoodpile(above) : { fitsPile: false, needsCutting: false };
    if (body.limbs) Object.assign(farAssessment, { fitsPile: false, needsCutting: true });
    return [
      result(nearLength, nearAssessment),
      result(farLength, farAssessment),
    ];
  }
  if (station.kind !== 'branch' || station.axis.stem === undefined) return null;
  const { limb, part, axis, body } = station;
  const first = Math.max(part.from, limb.root(axis)), past = beyond(axis, row);
  const other = limb.parts.filter(piece => piece !== part);
  const near = { ...part, from: first, to: row }, far = { ...part, from: row, to: part.to };
  const nearParts = other.filter(piece => !past(piece.axis));
  const farParts = other.filter(piece => past(piece.axis));
  const attached = body.logs?.find(log => {
    const { high } = logBounds(log);
    return !part.cutFrom && Math.abs(pointAt(axis, first).p.y - (log.floor + high + 1) * VOXEL) <= VOXEL * 2;
  });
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
