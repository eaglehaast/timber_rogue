// Диапазон клеток, чьи центры могут попасть в полосу движения кромки.
export function cutSpan(origin, along, side, normal, from, to, halfBar, halfThickness, gridStart, cell, count) {
  const extent = halfBar * Math.abs(side) + halfThickness * Math.abs(normal);
  const low = origin + Math.min(from * along, to * along) - extent;
  const high = origin + Math.max(from * along, to * along) + extent;
  const tolerance = 1e-9;
  return [
    Math.max(0, Math.ceil((low - gridStart) / cell - 0.5 - tolerance)),
    Math.min(count - 1, Math.floor((high - gridStart) / cell - 0.5 + tolerance)),
  ];
}

// Ограничение одной координаты сечения по скалярному произведению; вторая координата остаётся в сетке.
export function projectedSpan(origin, otherOrigin, coefficient, otherCoefficient, from, to, gridStart, cell, count) {
  const first = gridStart + cell / 2 - otherOrigin;
  const last = gridStart + (count - 0.5) * cell - otherOrigin;
  const a = first * otherCoefficient, b = last * otherCoefficient;
  const low = from - Math.max(a, b), high = to - Math.min(a, b);
  if (coefficient === 0) return low <= 0 && high >= 0 ? [0, count - 1] : [0, -1];
  return cutSpan(origin, 1, 0, 0, low / coefficient, high / coefficient, 0, 0, gridStart, cell, count);
}
