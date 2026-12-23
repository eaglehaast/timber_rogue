// Две размерные линии сходятся в плоскости реза. Это схема, а не масштабная линейка.
const gloves = '<image href="assets/hud/tool-gloves.webp" x="-19" y="-13" width="38" height="26"/>';
const saw = '<image href="assets/hud/tool-long.webp" x="-21" y="-12" width="42" height="24"/>';
const pile = `<g stroke="#69432b" stroke-width="1.2" fill="#c38c49" stroke-linejoin="round">
  ${[[-7,5],[4,5],[-1,-4]].map(([x,y]) => `<g transform="translate(${x} ${y})">
    <path d="M-4 -4L2 -7L8 -5L9 0L4 4H-4Z"/><path fill="#ffe2ab" d="M-5 -2L-2 -5L3 -4L5 0L2 5L-4 4Z"/>
    <circle r="2" fill="none" stroke-width=".8"/></g>`).join('')}</g>`;
const fire = `<g stroke-linecap="round" stroke-linejoin="round">
  <path stroke="#684627" stroke-width="3" d="M-10 7L10 11M-10 11L10 7"/>
  <path stroke="#923a20" fill="#ce572c" d="M0 7Q-11 6 -7 -6L-4 -2Q1 -6 -1 -13Q6 -9 5 -3L8 -5Q11 6 0 7Z"/>
  <path fill="#ffce6a" d="M0 6Q-5 4 0 -4Q6 4 0 6Z"/></g>`;

function half(fragment, title, x) {
  const { fitsPile, needsCutting, movable, attached, display } = fragment;
  const label = attached ? 'На стволе' : needsCutting ? 'Разделать' : fitsPile ? 'Поленница' : 'Костёр';
  const icon = attached ? '<path d="M-10 9L6 -10M-3 1L10 -1" stroke="#795236" stroke-width="5" stroke-linecap="round"/>' :
    needsCutting ? saw : fitsPile ? pile : fire;
  const ink = needsCutting ? '#873a20' : '#234d42';
  const size = display.length > 16 ? 13 : display.length > 9 ? 15 : 20;
  const w = Math.min(78, display.length * size * .25 + 10);
  return `<g transform="translate(${x} 0)">
    <text y="13" font-size="11" font-weight="bold" letter-spacing="1.35">${title}</text>
    <g stroke="#50695e" fill="#50695e">
      <path d="M-87 22V42M87 22V42M-87 30H-${w}M87 30H${w}" fill="none"/>
      <path d="M-86 30l7 -2v4ZM86 30l-7 -2v4Z"/>
    </g>
    <text y="37" font-family="Georgia,serif" font-size="${size}" font-weight="bold">${display}</text>
    <path fill="#edd7af" stroke="#816942" d="M-87 45H87V73H-87Z"/>
    <path fill="none" stroke="#b4925c" stroke-width=".8" d="M-86 48h18m-17 5q7 -4 15 -1M-86 69h15M71 48h15M69 69q8 -4 17 -3"/>
    ${movable ? `<g transform="translate(-59 59)"><title>Можно перемещать руками</title>${gloves}</g>` : ''}
    <g transform="translate(${movable ? -20 : -40} 59)">${icon}</g>
    <text x="${movable ? 39 : 20}" y="63.5" font-size="12" font-weight="bold" fill="${ink}">${label}</text>
  </g>`;
}

export function woodDrawing(lengths, reverse, branch) {
  const labels = branch ? ['К ОСНОВАНИЮ', 'К КОНЦУ'] : ['К КОМЛЮ', 'К ВЕРШИНЕ'];
  const left = reverse ? 1 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 80" role="img"
    aria-label="Размеры после пропила" font-family="Arial,sans-serif" text-anchor="middle" fill="#203d39">
    ${half(lengths[left], labels[left], 98)}${half(lengths[1-left], labels[1-left], 292)}
    <g fill="#ac412a" stroke="#ac412a"><path d="M195 11V78" stroke-width="2" stroke-dasharray="5 2"/>
      <path d="M189 3H201L195 11Z"/><path d="M189 45V73M201 45V73" stroke-width="2"/></g>
  </svg>`;
}
