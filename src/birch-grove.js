import { planLand } from './land.js';
import { BANK_START, groveRelief, remapDepth } from './birch-floor.js';
import { GROVE_DEPTH } from './birch-tree-study.js';

export const GROVE_SETTINGS = Object.freeze({
  treeDensity: 1.70,
  depth: 22,
  grassDensity: 1.35,
  grassHeight: 1.65,
  hills: 0.7,
  cuts: 1.2,
});

export function planGrove(seed) {
  const plan = planLand(seed, () => BANK_START);
  const move = part => ({ ...part, z: remapDepth(part.z, GROVE_DEPTH, GROVE_SETTINGS.depth) });
  return {
    ...plan,
    dug: groveRelief(seed, plan.dug, GROVE_SETTINGS),
    fallen: plan.fallen.map(move),
    cut: plan.cut.map(move),
  };
}
