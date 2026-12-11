// Одна команда задаёт один шаг сетки независимо от языка раскладки.
export const pointKeys = Object.freeze({ KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right',
  ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' });

export function stepAngle(current, direction) {
  const stops = [-45, -30, 0, 30, 45];
  return direction > 0 ? stops.find(angle => angle > current + .01) ?? 45
    : stops.findLast(angle => angle < current - .01) ?? -45;
}
