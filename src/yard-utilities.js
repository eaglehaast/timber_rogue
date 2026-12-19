import * as THREE from 'three';
import { planGas, buildGas } from './gas.js';
import { planPower, buildPower, powerTap } from './power.js';
import { buildGaragePower } from './garage-power.js';
import { GATES, WICKET, YARD } from './fence.js';

export function buildYardUtilities({ seed, housePlan, house, garage }) {
  const utilityPlan = { ...housePlan, seed };
  const at = { x: house.position.x, y: house.position.y, z: house.position.z };
  const gas = planGas(utilityPlan, at, { fence: YARD.d / 2, gate: GATES.at });
  const power = planPower(utilityPlan, at, gas, { fence: YARD.d / 2, keep: [WICKET, GATES] });
  const gasObject = buildGas(gas, { collision: true }), powerObject = buildPower(power, { collision: true });
  const groups = [gasObject, powerObject];
  let garagePower;
  if (garage) {
    const center = garage.group.getWorldPosition(new THREE.Vector3());
    const pole = power.poles.reduce((best, candidate, index) => {
      const distance = (candidate.x - center.x) ** 2 + (candidate.z - center.z) ** 2;
      return distance < best.distance ? { index, distance } : best;
    }, { index: -1, distance: Infinity });
    const garageCable = buildGaragePower(power, garage, powerTap(power, pole.index), { collision: true });
    garagePower = garageCable.userData.plan;
    groups.push(garageCable);
  }
  const fallObstacles = groups.flatMap(root => root.userData.fallObstacles.map(obstacle => ({ ...obstacle, root })));
  const previewRoutes = groups.flatMap(root => root.userData.previewRoutes);
  return {
    groups,
    plans: { gas, power, garagePower },
    fallObstacles,
    previewRoutes: previewRoutes.map(route => ({ kind: 'utility', ...route })),
    playerObstacles: fallObstacles.filter(obstacle => obstacle.blocksPlayer),
  };
}
