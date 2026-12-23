import { Box3, Quaternion, Vector3 } from 'three';
import { planFall, loadBearingCapsules } from './art-fall.js';
import { pointAzimuth, trunkSurfacePoint } from './engineering-geometry.js';
import { DENSITY, pointAt } from './maple.js';
import { fallDirection, leaning, section } from './physics.js';
import { TrunkVoxels, VOXEL } from './trunk.js';

export const SITE_CUT_HEIGHT = 1.1;
const UP = new Vector3(0, 1, 0);
const samples = new WeakMap();

export function yardFellingCuts(resource) {
  if (samples.has(resource)) return samples.get(resource);
  const { shape, skeleton, stems } = resource;
  const standing = (1 << stems.length) - 1;
  const cuts = [];
  for (let side = 0; side < 8; side++) {
    const azimuth = pointAzimuth(side);
    const point = trunkSurfacePoint(shape.stems[0], SITE_CUT_HEIGHT, azimuth);
    const outward = new Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    const voxels = new TrunkVoxels(shape, skeleton.zone, []);
    voxels.standing = true;
    const basis = { origin: new Vector3(point.x, point.y, point.z),
      along: outward.clone().negate(), side: UP.clone().cross(outward), normal: UP };
    // Горизонтальный пропил начальной пилой: та же древесина и тот же порог разрушения недопила.
    voxels.carveSweep(basis, -VOXEL, 2 * shape.radius + .12, .7, () => {
      voxels.body = voxels.cutStems(standing);
      if (voxels.body !== standing) return false;
      const { volume, center } = voxels.measure(standing, voxels.middle);
      let mass = volume * DENSITY;
      const moment = center.multiplyScalar(mass);
      for (const stem of stems) {
        for (const limb of [stem.crown, ...stem.lows.filter(low => low.y >= 1.65).map(low => low.limb)]) {
          if (!limb.weight.mass) continue;
          mass += limb.weight.mass;
          moment.addScaledVector(limb.weight.com, limb.weight.mass);
        }
      }
      const sec = section(voxels);
      const lean = leaning(sec, moment.divideScalar(mass), mass * 9.8);
      if (lean.balanced || lean.load < 1) return true;
      const direction = fallDirection(lean);
      const pivot = direction.clone().multiplyScalar(lean.p).setY(voxels.middle * VOXEL);
      const cutCenter = pivot.clone().addScaledVector(UP, VOXEL / 2);
      const q = new Quaternion().setFromAxisAngle(UP.clone().cross(direction), lean.tilt);
      const tilted = point => point.clone().sub(cutCenter).applyQuaternion(q).add(cutCenter).addScaledVector(UP, -sec.sink);
      const chains = stems.flatMap(({ crown }) => crown.parts.flatMap(({ axis, from, to }) => {
        if (axis.level !== 0) return [];
        const nodes = Array.from({ length: 7 }, (_, i) => {
          const { p, r } = pointAt(axis, from + (to - from) * i / 6);
          return { p: tilted(p), r };
        });
        if (axis.stem !== undefined) nodes.unshift({ p: pivot, r: voxels.radius });
        return [nodes];
      }));
      const branches = stems.flatMap(({ crown, lows }) =>
        [crown, ...lows.filter(low => low.y >= 1.65).map(low => low.limb)]
          .flatMap(loadBearingCapsules)
          .filter(({ axis }) => axis.level !== 0)
          .map(({ a, b, r }) => ({ a: tilted(a), b: tilted(b), r })));
      cuts.push({ side, pivot, direction, radius: voxels.radius, chains, branches });
      return false;
    });
  }
  samples.set(resource, cuts);
  return cuts;
}

const floor = () => 0;
const coarseBounds = new Box3(), pose = new Vector3();

export function clearYardFall(cut, base, obstacles) {
  const { pivot, radius, chains, branches, direction } = cut;
  const origin = pivot.clone().add(base);
  const world = chains.map(chain => chain.map(({ p, r }) => ({ p: p.clone().add(base), r })));
  const plan = planFall(origin, direction, radius, world, floor);
  const moving = [...branches, ...chains.flatMap(chain => chain.slice(1).map(({ p, r }, i) => ({
    a: chain[i].p, b: p, r: Math.max(chain[i].r, r),
  })))].map(({ a, b, r }) => ({ a: a.clone().sub(pivot), b: b.clone().sub(pivot), r }));
  const reach = 1 + Math.max(...moving.map(({ a, b }) => Math.max(a.length(), b.length())));
  const nearby = obstacles.filter(({ box }) => box.distanceToPoint(origin) < reach);
  const q = new Quaternion(), oldPose = origin.clone(), oldQ = new Quaternion();
  const step = Math.PI / 36;
  // При первом касании земли ветвь может сломаться, и ствол продолжит падать.
  for (let angle = step; angle <= 19 * step + 1e-6; angle += step) {
    plan.pose(angle, pose, q);
    for (const { a, b, r } of moving) {
      coarseBounds.setFromPoints([
        a.clone().applyQuaternion(oldQ).add(oldPose), b.clone().applyQuaternion(oldQ).add(oldPose),
        a.clone().applyQuaternion(q).add(pose), b.clone().applyQuaternion(q).add(pose),
      ]).expandByScalar(r + .03);
      if (nearby.some(({ box }) => coarseBounds.intersectsBox(box))) return false;
    }
    oldPose.copy(pose);
    oldQ.copy(q);
  }
  return true;
}
