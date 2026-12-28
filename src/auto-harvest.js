import { pointAt } from './maple.js';
import { fitsWoodpile, WOODPILE_MIN_CM, WOODPILE_MAX_CM } from './wood-handling.js';

const LOG_MIN = WOODPILE_MIN_CM / 100, LOG_TARGET = 0.8, LOG_MAX = WOODPILE_MAX_CM / 100;
const FIRE_AXIS_MAX = 2.5, STUB_MAX = 0.3, STUB_MASS_MAX = 0.5, DISCARD_LIMIT = 0.02;

export function planAutoLogLengths(length) {
  if (!Number.isFinite(length) || length <= 0)
    throw new Error(`planAutoLogLengths: некорректная длина ${length}`);
  if (length < LOG_MIN) return [length];

  const minCount = Math.ceil(length / LOG_MAX - 1e-9);
  const maxCount = Math.floor(length / LOG_MIN + 1e-9);
  const preferredCount = Math.round(length / LOG_TARGET + 1e-9);
  const count = Math.max(minCount, Math.min(maxCount, preferredCount));
  const piece = length / count;
  if (piece < LOG_MIN - 1e-9 || piece > LOG_MAX + 1e-9)
    throw new Error(`planAutoLogLengths: не удалось распределить ${length} м`);
  return Array(count).fill(piece);
}

export function planAutoLogLayerRanges(first, end, voxel) {
  if (!Number.isInteger(first) || !Number.isInteger(end) || end <= first || !Number.isFinite(voxel) || voxel <= 0)
    throw new Error(`planAutoLogLayerRanges: некорректные границы ${first}–${end} при шаге ${voxel}`);

  const rows = end - first;
  const minRows = Math.ceil(LOG_MIN / voxel - 1e-9);
  const maxRows = Math.floor(LOG_MAX / voxel + 1e-9);
  if (minRows < 1 || maxRows < 1)
    throw new Error(`planAutoLogLayerRanges: шаг ${voxel} м несовместим с длиной полена`);
  const minCount = Math.ceil(rows / maxRows);
  const maxCount = Math.floor(rows / minRows);
  if (maxCount < minCount) return [[first, end]];

  const preferredCount = Math.round(rows * voxel / LOG_TARGET + 1e-9);
  const count = Math.max(minCount, Math.min(maxCount, preferredCount));
  const baseRows = Math.floor(rows / count), extraRows = rows % count;
  const ranges = [];
  let start = first;
  for (let i = 0; i < count; i++) {
    const next = start + baseRows + Number(i < extraRows);
    ranges.push([start, next]);
    start = next;
  }
  return ranges;
}

export function occupiedAutoLogLayerRanges(data, layerSize) {
  if (!Number.isInteger(layerSize) || layerSize < 1 || data.length % layerSize)
    throw new Error(`occupiedAutoLogLayerRanges: сетка длиной ${data.length} не делится на слой ${layerSize}`);

  const rows = data.length / layerSize;
  const occupied = row => data.subarray(row * layerSize, (row + 1) * layerSize).some(Boolean);
  const ranges = [];
  let row = 0;
  while (row < rows) {
    while (row < rows && !occupied(row)) row++;
    const first = row;
    while (row < rows && occupied(row)) row++;
    if (row > first) ranges.push([first, row]);
  }
  return ranges;
}

export function autoHarvestDiscardBudget(mass) {
  if (!Number.isFinite(mass) || mass <= 0)
    throw new Error(`autoHarvestDiscardBudget: некорректная масса ${mass}`);
  return { mass: 0, limit: mass * DISCARD_LIMIT };
}

export function partitionAutoHarvestLimb(limb) {
  return partitionAutoHarvestWithBudget(limb, autoHarvestDiscardBudget(limb.weigh().mass));
}

export function partitionAutoHarvestWithBudget(limb, discard) {
  if (!limb.parts.length) throw new Error('partitionAutoHarvestLimb: ветвь не содержит осей');
  const expectedMass = limb.weigh().mass;
  const discardedBefore = discard.mass;
  const result = partitionLimb(limb, discard);
  const discardedMass = discard.mass - discardedBefore;
  const actualMass = [...result.logs, ...result.branches].reduce((mass, piece) => mass + piece.weight.mass, 0);
  if (discard.mass > discard.limit || Math.abs(actualMass + discardedMass - expectedMass) > Math.max(1e-6, expectedMass * 1e-7))
    throw new Error(`partitionAutoHarvestLimb: масса ${expectedMass}, сохранено ${actualMass}, исключено ${discardedMass}`);
  return { ...result, discardedMass };
}

function discardStub(limb, discard) {
  const part = limb.parts[0];
  if (part.axis.stem !== undefined || limb.parts.length !== 1 || limb.kerfs.length ||
      part.to - part.from > STUB_MAX) return false;
  const mass = limb.weigh().mass;
  if (mass > STUB_MASS_MAX || discard.mass + mass > discard.limit) return false;
  discard.mass += mass;
  return true;
}

function stemFitsWoodpile(axis, from, to) {
  const radius = (pointAt(axis, from).r + pointAt(axis, to).r) / 2;
  return fitsWoodpile(radius, Math.round((to - from) * 100), false);
}

function stemRanges(part) {
  const { axis, from, to } = part;
  const lengths = planAutoLogLengths(to - from);
  const fits = (a, b) => stemFitsWoodpile(axis, a, b);
  const ranges = [];
  let start = from;
  for (const [index, length] of lengths.entries()) {
    const end = index === lengths.length - 1 ? to : start + length;
    const previous = ranges.at(-1);
    if (previous && !fits(previous[0], previous[1]) && !fits(start, end)
        && end - previous[0] <= FIRE_AXIS_MAX && !fits(previous[0], end)) previous[1] = end;
    else ranges.push([start, end]);
    start = end;
  }
  return ranges;
}

function yieldsLogs(part) {
  return part.to - part.from >= LOG_MIN &&
    stemRanges(part).some(([a,b]) => stemFitsWoodpile(part.axis,a,b));
}

export function canStock(body) {
  return body.wood.fitsPile || body.limbs?.some(limb => limb.parts.some(yieldsLogs)) ||
    body.limb?.parts.some(yieldsLogs) || !!body.logs?.length ||
    !!(body.voxels && body.wood.cm >= WOODPILE_MIN_CM && body.wood.radius >= .055);
}

function partitionLimb(limb, discard) {
  if (!limb.parts.length) return { logs: [], branches: [] };
  const mainAxis = limb.parts[0].axis;
  const otherAxis = limb.parts.find(part => part.axis !== mainAxis && (part.axis.stem !== undefined || yieldsLogs(part)));
  if (otherAxis) {
    const detached = limb.split(otherAxis.axis, otherAxis.from);
    if (!detached.parts.length) throw new Error('partitionAutoHarvestLimb: не отделилась дополнительная ось ствола');
    return combinePartitions(partitionLimb(limb, discard), partitionLimb(detached, discard));
  }

  if (mainAxis.stem === undefined && !yieldsLogs(limb.parts[0])) {
    if (discardStub(limb, discard)) return { logs: [], branches: [] };
    limb.dress();
    return { logs: [], branches: [limb] };
  }

  const mainPart = limb.parts.find(part => part.axis === mainAxis);
  if (!mainPart) throw new Error('partitionAutoHarvestLimb: основная ось ствола потеряна');
  const ranges = stemRanges(mainPart), logs = [], branches = [];
  let remaining = limb;
  for (const [index, [from, to]] of ranges.entries()) {
    const next = index < ranges.length - 1 ? remaining.split(mainAxis, to) : null;
    if (stemFitsWoodpile(mainAxis, from, to)) {
      for (;;) {
        const branchPart = remaining.parts.find(part => part.axis !== mainAxis);
        if (!branchPart) break;
        const branch = remaining.split(branchPart.axis, branchPart.from);
        if (!branch.parts.length) throw new Error('partitionAutoHarvestLimb: не отделилась боковая ось');
        if (mainAxis.stem === undefined || !discardStub(branch, discard)) branches.push(branch.dress());
      }
      logs.push(remaining.dress());
    } else {
      branches.push(remaining.dress());
    }
    remaining = next;
  }
  return { logs, branches };
}

function combinePartitions(a, b) {
  return { logs: [...a.logs, ...b.logs], branches: [...a.branches, ...b.branches] };
}
