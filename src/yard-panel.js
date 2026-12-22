const maple = `<path fill="currentColor" d="M-6 0Q0 -3 -2 -16L-12 -29L-2 -20L0 -39L2 -23L13 -34L2 -18Q0 -4 6 0Z"/>
<path d="M-12 -18Q-23 -24 -15 -33Q-16 -42 -6 -41Q0 -50 7 -42Q18 -42 16 -32Q23 -21 12 -18L7 -17M-6 -16L-12 -18" stroke="currentColor" stroke-width="2.5" fill="#98a37755"/>`;
const stump = '<path d="M-6 0Q-3 -1 -3 -7H3Q3 -1 6 0Z M-3 -6H3" stroke="#96642f" fill="#dfb474"/>';
export const inclinometer = `<svg viewBox="-40 -60 80 66" aria-hidden="true" fill="none">
 <path d="M-22 0H22M-13 3H9M-35 -35Q0 -68 35 -35" stroke="#294340"/>
 <path d="M0 0V-55" stroke="#a44125" stroke-dasharray="3 2"/>
 ${Array.from({length:17},(_,i)=>`<path transform="rotate(${(i-8)*5})" d="M0 -52v${i%4?3:7}" stroke="#294340"/>`).join('')}
 <g class="ms-needle">${maple}</g><circle r="2.5" fill="currentColor"/></svg>`;
export function treeCounts(trees){
  const standing=trees.filter(t=>t.standing && !t.done).length;
  return [standing,trees.length-standing];
}
export function yardHeader(header,button){
  const row=document.createElementNS('http://www.w3.org/2000/svg','svg');
  row.setAttribute('role','img');
  row.classList.add('yard-count');
  header.prepend(row);
  button.innerHTML=`<svg viewBox="0 0 121 42" aria-hidden="true">
    <g transform="translate(18 21)" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">
      <path fill="#c38b4c" d="M-13 8L-8 -8L0 -12L-2 5Z M1 5L4 -10L13 -4L10 11Z"/>
      <path fill="#ffe2a3" d="M-13 8L-2 5L-6 12ZM1 5L10 11L2 12Z"/>
      <path d="M-9 3L-6 -6M-5 1L-4 -4M5 5L7 -4M8 6L10 -2" stroke-width=".9"/>
    </g></svg><div>Убрать<small>ветки и дрова</small></div>`;
  let last='';
  return trees=>{
    const [up,down]=treeCounts(trees),label=`Стоят — ${up}, свалено — ${down}`;
    if(last===label)return;
    last=label;
    row.setAttribute('aria-label',label);
    const cols=Math.max(5,Math.ceil(trees.length/2));
    row.setAttribute('viewBox',`0 0 ${24*cols} 62`);
    row.innerHTML=trees.map((_,i)=>`<g transform="translate(${12+i%cols*24} ${27+31*Math.floor(i/cols)}) scale(${i<down?1:.48})">${i<down?stump:maple}</g>`).join('');
  };
}
