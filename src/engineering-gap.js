import * as THREE from 'three';
import { VOXEL } from './trunk.js';

// Прирост вертикальной щели по текущему положению верхней части, в метрах.
export function gapSides(tree, saw, barLength, barWidth) {
  if (!saw || saw.limb || !saw.depth || !tree.sec || !tree.lean) return [null, null];
  const { voxels, upper } = tree;
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(saw.q);
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(saw.q);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(saw.q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(upper.quaternion);
  const halfT = VOXEL * (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z)) / 2;
  const p = new THREE.Vector3(), offset = new THREE.Vector3(), top = new THREE.Vector3();
  const layer = voxels.n * voxels.m, reach = barLength / 2 + barWidth + VOXEL;
  const selected = [null, null];
  for (const f of tree.sec.all) {
    if (!f.gap) continue;
    if (Math.abs(f.x - saw.edge.x) > reach || Math.abs(f.z - saw.edge.z) > reach) continue;
    const low = voxels.gapLow[f.col], high = voxels.gapHigh[f.col];
    if (f.gap !== high - low + 1 || low < 1 || high + 1 >= voxels.ny) continue;
    const below = (low - 1) * layer + f.col, above = (high + 1) * layer + f.col;
    if (!voxels.data[below] || !voxels.data[above] || !voxels.held(above)) continue;
    if (Math.abs(f.normal[0]*normal.x + f.normal[1]*normal.y + f.normal[2]*normal.z) < .999) continue;
    const y = (voxels.floor + (low + high + 1) / 2) * VOXEL;
    p.set(f.x, y, f.z); offset.copy(p).sub(saw.edge);
    const w = offset.dot(side), s = offset.dot(along);
    if (Math.abs(offset.dot(normal)) > halfT || Math.abs(w) > barLength / 2 || s < -barWidth || s > 0) continue;
    const index = w < 0 ? 0 : 1;
    const score = Math.abs(Math.abs(w) - barLength / 4) + Math.abs(s + barWidth / 2);
    if (selected[index] && selected[index].score <= score) continue;
    top.set(f.x, (voxels.floor + high + 1) * VOXEL, f.z).applyQuaternion(upper.quaternion).add(upper.position);
    const topY = top.y - (up.x * (f.x - top.x) + up.z * (f.z - top.z)) / up.y;
    selected[index] = { score, point: p.clone(), change: topY - (voxels.floor + high + 1) * VOXEL };
  }
  return selected;
}
