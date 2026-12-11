import * as THREE from 'three';

export function crownFragments(model) {
  const result = { branch: [], wash: [] };
  for (const stem of model.stems) for (const limb of [stem.crown,...stem.lows.map(low=>low.limb)]) {
    for (const style of Object.keys(result)) {
      const groups = new Map();
      for (const card of limb.cards) {
        const parent = style === 'wash' && card.axis.level > 2 ? card.axis.parent : card.axis;
        const key = parent.id + '/' + Math.floor((parent===card.axis ? card.s : card.axis.attach)/(style==='wash'?1.25:.85));
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(card);
      }
      for (const cards of groups.values()) {
        const owner = cards[Math.floor(cards.length/2)];
        const bounds = new THREE.Box3().setFromPoints(cards.map(card=>card.center));
        const center = bounds.getCenter(new THREE.Vector3());
        const span = bounds.getSize(new THREE.Vector3()).length();
        const axis = owner.axis;
        const up = axis.points.at(-1).p.clone().sub(axis.points[0].p).normalize();
        const side = new THREE.Vector3().crossVectors(up,owner.face).normalize();
        const corners = [];
        for (const [horizontal,vertical] of [[-1,-1],[1,-1],[1,1],[-1,1]])
          corners.push(...center.clone().addScaledVector(side,horizontal*(span+.32)*.58).addScaledVector(up,vertical*(span+.35)*.63).toArray().map(v=>+v.toFixed(5)));
        result[style].push({ axis:axis.id,s:owner.s,tile:axis.id%4,corners });
      }
    }
  }
  return result;
}
