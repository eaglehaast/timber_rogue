const LOG_MIN = 0.5, LOG_TARGET = 0.8, LOG_MAX = 1;

export function planAutoLogLengths(length) {
  if (!Number.isFinite(length) || length <= 0)
    throw new Error(`planAutoLogLengths: некорректная длина ${length}`);
  if (length < LOG_MIN) return [length];

  const minCount = Math.ceil(length / LOG_MAX - 1e-9);
  const maxCount = Math.floor(length / LOG_MIN + 1e-9);
  const preferredCount = Math.round(length / LOG_TARGET);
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

  const preferredCount = Math.round(rows * voxel / LOG_TARGET);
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

export function partitionAutoHarvestLimb(limb) {
  if (!limb.parts.length) throw new Error('partitionAutoHarvestLimb: ветвь не содержит осей');
  const expectedMass = limb.weigh().mass;
  const result = partitionLimb(limb);
  const actualMass = [...result.logs, ...result.branches].reduce((mass, piece) => mass + piece.weight.mass, 0);
  if (Math.abs(actualMass - expectedMass) > Math.max(1e-6, expectedMass * 1e-7))
    throw new Error(`partitionAutoHarvestLimb: масса изменилась с ${expectedMass} на ${actualMass}`);
  return result;
}

function partitionLimb(limb) {
  if (!limb.parts.length) return { logs: [], branches: [] };
  const mainAxis = limb.parts[0].axis;
  const otherStem = limb.parts.find(part => part.axis !== mainAxis && part.axis.stem !== undefined);
  if (otherStem) {
    const detached = limb.split(otherStem.axis, otherStem.from);
    if (!detached.parts.length) throw new Error('partitionAutoHarvestLimb: не отделилась дополнительная ось ствола');
    return combinePartitions(partitionLimb(limb), partitionLimb(detached));
  }

  if (mainAxis.stem === undefined) {
    limb.dress();
    return { logs: [], branches: [limb] };
  }

  const branches = [];
  let trunk = limb;
  for (;;) {
    const branchPart = trunk.parts.find(part => part.axis !== mainAxis);
    if (!branchPart) break;
    const branch = trunk.split(branchPart.axis, branchPart.from);
    if (!branch.parts.length) throw new Error('partitionAutoHarvestLimb: не отделилась боковая ось');
    branches.push(branch);
  }

  const mainPart = trunk.parts.find(part => part.axis === mainAxis);
  if (!mainPart) throw new Error('partitionAutoHarvestLimb: основная ось ствола потеряна');
  if (trunk.parts.some(part => part.axis !== mainAxis))
    throw new Error('partitionAutoHarvestLimb: на основной оси остались боковые части');
  const logs = [];
  let remaining = trunk;
  for (const length of planAutoLogLengths(mainPart.to - mainPart.from).slice(0, -1)) {
    const part = remaining.parts.find(piece => piece.axis === mainAxis);
    if (!part) throw new Error('partitionAutoHarvestLimb: основная ось потеряна при нарезке');
    remaining = remaining.split(mainAxis, part.from + length);
    logs.push(trunk);
    trunk = remaining;
  }
  logs.push(trunk);
  branches.forEach(branch => branch.dress());
  logs.forEach(log => log.dress());
  return { logs, branches };
}

function combinePartitions(a, b) {
  return { logs: [...a.logs, ...b.logs], branches: [...a.branches, ...b.branches] };
}
