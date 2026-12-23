export const BAR_RESERVE = 0.1;

const treeBarCache = new WeakMap();
const treeStartCache = new WeakMap();

function hull(points) {
  if (!points.length) throw new Error('projectedWidth: геометрия сечения пуста');
  const sorted = points.slice().sort((a, b) => a.x - b.x || a.z - b.z);
  const cross = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const half = (input) => {
    const result = [];
    for (const p of input) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z))
        throw new Error(`hull: некорректная точка (${p.x}, ${p.z})`);
      while (result.length > 1 && cross(result[result.length - 2], result[result.length - 1], p) <= 0) result.pop();
      result.push(p);
    }
    result.pop();
    return result;
  };
  if (sorted.length === 1) return sorted;
  return [...half(sorted), ...half(sorted.slice().reverse())];
}

function diameter(points) {
  let squared = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = 0; j < i; j++) {
      squared = Math.max(squared, (points[i].x - points[j].x) ** 2 + (points[i].z - points[j].z) ** 2);
    }
  }
  return Math.sqrt(squared);
}

function barLength(width) {
  if (!Number.isFinite(width) || width < 0)
    throw new Error(`barLength: некорректная ширина сечения ${width}`);
  return Math.ceil((width + BAR_RESERVE - 1e-9) * 100) / 100;
}

export function adaptiveOutlineBar(outline) {
  if (!Array.isArray(outline) || outline.length < 3)
    throw new Error('adaptiveOutlineBar: нужно не менее трёх точек обвода');
  return barLength(diameter(hull(outline.map(([x, z]) => ({ x, z })))));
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
  return barLength(diameter(hull(points)));
}

function trunkBarGeometry(shape, stemIndex, y, height, maxTilt, cell) {
  if (!shape?.stems?.length || !Number.isInteger(stemIndex) && stemIndex !== null
    || stemIndex !== null && !shape.stems[stemIndex]
    || ![y, height, maxTilt, cell].every(Number.isFinite) || height <= 0 || maxTilt < 0 || maxTilt >= Math.PI / 2 || cell <= 0)
    throw new Error('adaptiveTrunkBar: некорректная форма, точка или диапазон наклона');

  const layer = Math.floor(y / cell);
  const mask = stemIndex !== null && shape.fork !== undefined && y >= shape.fork ? 1 << stemIndex : 0;
  const key = `${stemIndex ?? 'all'}/${mask}/${layer}/${height}/${maxTilt}/${cell}`;
  let cache = treeBarCache.get(shape);
  if (!cache) treeBarCache.set(shape, cache = new Map());
  if (cache.has(key)) return cache.get(key);

  const centerY = Math.max(cell / 2, Math.min(height - cell / 2, (layer + 0.5) * cell));
  const n = Math.ceil(2 * shape.reach.x / cell), m = Math.ceil(2 * shape.reach.z / cell);
  const x0 = shape.mid.x - n * cell / 2, z0 = shape.mid.z - m * cell / 2;
  const sections = [];
  const appendSection = (points, sectionY) => {
    const start = points.length;
    for (let k = 0; k < m; k++) {
      const z = z0 + (k + 0.5) * cell;
      let first = -1, last = -1;
      for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) * cell;
        if (!shape.contains(x, sectionY, z) || (mask && !(shape.inside(x, sectionY, z) & mask))) continue;
        if (first < 0) first = i;
        last = i;
      }
      if (first >= 0) {
        points.push({ x: x0 + (first + 0.5) * cell, z });
        if (last !== first) points.push({ x: x0 + (last + 0.5) * cell, z });
      }
    }
    if (stemIndex === null && points.length > start)
      sections.push({ y: sectionY, rim: hull(points.slice(start)) });
  };

  let low = Math.floor(centerY / cell), high = low, points = [];
  appendSection(points, centerY);
  let outline = hull(points), width = diameter(outline);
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
    outline = hull(points);
    width = diameter(outline);
    low = nextLow;
    high = nextHigh;
  }

  // При свободном крене сравниваем обводы разных высот. Только пары,
  // помещающиеся в одну наклонную полосу цепи, задают нужную длину.
  let span2 = width * width;
  for (let i = 0; i < sections.length; i++) for (let j = 0; j < i; j++) {
    const a = sections[i], b = sections[j], dy = Math.abs(a.y - b.y);
    let d2 = 0;
    for (const p of a.rim) for (const q of b.rim)
      d2 = Math.max(d2, (p.x - q.x) ** 2 + (p.z - q.z) ** 2);
    if (dy <= Math.sqrt(d2) * tangent + cell * (1 + Math.SQRT2 * tangent))
      span2 = Math.max(span2, d2 + dy * dy);
  }
  const geometry = { length: barLength(Math.sqrt(span2)), outline };
  cache.set(key, geometry);
  return geometry;
}

export function adaptiveTrunkBar(shape, stemIndex, y, height, maxTilt, cell) {
  return trunkBarGeometry(shape, stemIndex, y, height, maxTilt, cell).length;
}

export function trunkBarOffset(shape, stemIndex, y, height, maxTilt, cell, origin, side) {
  const { outline, length } = trunkBarGeometry(shape, stemIndex, y, height, maxTilt, cell);
  let low = 0, high = 0;
  for (const point of outline) {
    const w = (point.x - origin.x) * side.x + (point.z - origin.z) * side.z;
    low = Math.min(low, w);
    high = Math.max(high, w);
  }
  if (high - low > length) throw new Error(`trunkBarOffset: ширина ${high - low} превышает длину ${length}`);
  return (low + high) / 2;
}

export function trunkBarBounds(shape, stemIndex, y, height, cell, origin, along, normal) {
  const key = [stemIndex, y, height, cell, origin.x, origin.y, origin.z,
    along.x, along.y, along.z, normal.x, normal.y, normal.z].join('/');
  const cached = treeStartCache.get(shape);
  if (cached?.key === key) return cached.value;
  const mask = stemIndex !== null && shape.fork !== undefined && y >= shape.fork ? 1 << stemIndex : 0;
  const n = Math.ceil(2 * shape.reach.x / cell), m = Math.ceil(2 * shape.reach.z / cell);
  const x0 = shape.mid.x - n * cell / 2, z0 = shape.mid.z - m * cell / 2;
  const halfT = cell / 2 * (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z));
  const up = normal.y < 0 ? -1 : 1, nx = normal.x * up, ny = normal.y * up, nz = normal.z * up;
  const layers = 2 * halfT / (ny * cell), rows = Math.round(height / cell);
  const side = along.clone().cross(normal);
  let first = Infinity, left = Infinity, right = -Infinity;
  for (let k = 0; k < m; k++) for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (k + 0.5) * cell;
    const dx = x - origin.x, dz = z - origin.z;
    const t = (origin.y - (halfT + dx * nx + dz * nz) / ny) / cell - 0.5;
    const low = Math.max(0, Math.ceil(t)), high = Math.min(rows - 1, Math.ceil(t + layers) - 1);
    for (let j = low; j <= high; j++) {
      const yy = (j + 0.5) * cell;
      if (!shape.contains(x, yy, z) || (mask && !(shape.inside(x, yy, z) & mask))) continue;
      const w = dx * side.x + (yy - origin.y) * side.y + dz * side.z;
      left = Math.min(left, w);
      right = Math.max(right, w);
      first = Math.min(first, dx * along.x + (yy - origin.y) * along.y + dz * along.z);
    }
  }
  const value = first === Infinity ? null : { first: Math.min(0, first), center: (left + right) / 2 };
  treeStartCache.set(shape, { key, value });
  return value;
}
