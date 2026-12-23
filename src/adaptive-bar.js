export const BAR_RESERVE = 0.1;

const SECTION_SAMPLES = 96;
const WIDTH_DIRECTIONS = 180;
const treeBarCache = new WeakMap();

function projectedWidth(points) {
  if (!points.length) throw new Error('projectedWidth: геометрия сечения пуста');
  let width = 0;
  for (let i = 0; i < WIDTH_DIRECTIONS; i++) {
    const angle = (i * Math.PI) / WIDTH_DIRECTIONS;
    const x = Math.cos(angle), z = Math.sin(angle);
    let low = Infinity, high = -Infinity;
    for (const point of points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z))
        throw new Error(`projectedWidth: некорректная точка (${point.x}, ${point.z})`);
      const projection = point.x * x + point.z * z;
      low = Math.min(low, projection);
      high = Math.max(high, projection);
    }
    width = Math.max(width, high - low);
  }
  return width;
}

function barLength(width) {
  if (!Number.isFinite(width) || width < 0)
    throw new Error(`barLength: некорректная ширина сечения ${width}`);
  return Math.ceil((width + BAR_RESERVE - 1e-9) * 100) / 100;
}

export function adaptiveOutlineBar(outline) {
  if (!Array.isArray(outline) || outline.length < 3)
    throw new Error('adaptiveOutlineBar: нужно не менее трёх точек обвода');
  return barLength(projectedWidth(outline.map(([x, z]) => ({ x, z }))));
}

export function adaptiveLogBar(cut, cell) {
  if (!cut?.strips?.length || !Number.isFinite(cell) || cell <= 0)
    throw new Error('adaptiveLogBar: нет полос древесины или неверный размер клетки');
  const points = [];
  for (const strip of cut.strips) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      points.push({
        x: strip.x + x * strip.half,
        z: strip.z + z * cell / 2,
      });
    }
  }
  return barLength(projectedWidth(points));
}

export function adaptiveTrunkBar(shape, stemIndex, y, height, maxTilt, cell) {
  if (!shape?.stems?.length || !Number.isInteger(stemIndex) && stemIndex !== null
    || stemIndex !== null && !shape.stems[stemIndex]
    || ![y, height, maxTilt, cell].every(Number.isFinite) || height <= 0 || maxTilt < 0 || maxTilt >= Math.PI / 2 || cell <= 0)
    throw new Error('adaptiveTrunkBar: некорректная форма, точка или диапазон наклона');

  const layer = Math.floor(y / cell);
  const key = `${stemIndex ?? 'all'}/${layer}/${height}/${maxTilt}/${cell}`;
  let cache = treeBarCache.get(shape);
  if (!cache) treeBarCache.set(shape, cache = new Map());
  if (cache.has(key)) return cache.get(key);

  const centerY = Math.max(cell / 2, Math.min(height - cell / 2, (layer + 0.5) * cell));
  const stems = stemIndex !== null && shape.fork !== undefined && y >= shape.fork
    ? [shape.stems[stemIndex]]
    : shape.stems;
  const appendSection = (points, sectionY) => {
    for (const stem of stems) {
      const center = stem.center(sectionY);
      for (let i = 0; i < SECTION_SAMPLES; i++) {
        const angle = (i * Math.PI * 2) / SECTION_SAMPLES;
        const radius = stem.outline(angle, sectionY);
        points.push({
          x: center.x + Math.cos(angle) * radius,
          z: center.z + Math.sin(angle) * radius,
        });
      }
    }
  };

  let low = Math.floor(centerY / cell), high = low, points = [];
  appendSection(points, centerY);
  let width = projectedWidth(points);
  const tangent = Math.tan(maxTilt);
  while (true) {
    const reach = width * tangent + cell;
    const nextLow = Math.max(0, Math.floor((centerY - reach) / cell));
    const nextHigh = Math.min(Math.ceil(height / cell) - 1, Math.floor((centerY + reach) / cell));
    if (nextLow === low && nextHigh === high) break;
    for (let row = nextLow; row < low; row++)
      appendSection(points, (row + 0.5) * cell);
    for (let row = high + 1; row <= nextHigh; row++)
      appendSection(points, (row + 0.5) * cell);
    width = projectedWidth(points);
    low = nextLow;
    high = nextHigh;
  }

  const length = barLength(width);
  cache.set(key, length);
  return length;
}
