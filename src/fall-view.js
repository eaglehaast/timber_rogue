import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

function visible(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

export function makeFallView(camera, ground, obstacles) {
  let tree, center, offset, radius, aspect;
  const focus = new THREE.Vector3(), position = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3();

  function distance() {
    const vertical = THREE.MathUtils.degToRad(camera.fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
    return radius * 1.1 / Math.sin(Math.min(vertical, horizontal) / 2);
  }

  function place(target, side, out) {
    out.copy(target).addScaledVector(side, distance()).addScaledVector(UP, distance() * 0.2);
    out.y = Math.max(out.y, ground(out.x, out.z) + 0.65);
    return out;
  }

  function choose() {
    aspect = camera.aspect;
    const pivot = tree.fall.pivot.getWorldPosition(new THREE.Vector3());
    const start = tree.fall.pivot.localToWorld(center.clone());
    const end = pivot.clone().addScaledVector(tree.fall.u, Math.max(0, start.y - pivot.y)).setY(pivot.y);
    const side = UP.clone().cross(tree.fall.u).normalize();
    const boxes = obstacles(tree).filter(visible)
      .map(object => new THREE.Box3().setFromObject(object))
      .filter(box => !box.isEmpty());
    let best = Infinity;
    for (const sign of [1, -1]) for (const angle of [0, Math.PI / 8, -Math.PI / 8, Math.PI / 4, -Math.PI / 4]) {
      const candidate = side.clone().multiplyScalar(sign).applyAxisAngle(UP, angle);
      let score = 0;
      for (const target of [start, end]) {
        place(target, candidate, position);
        const direction = target.clone().sub(position);
        ray.origin.copy(position);
        ray.direction.copy(direction).normalize();
        const distanceSquared = direction.lengthSq();
        for (const box of boxes) {
          const point = ray.intersectBox(box, hit);
          if (point && point.distanceToSquared(position) < distanceSquared) score++;
        }
      }
      if (score < best) {
        best = score;
        offset = candidate;
      }
    }
  }

  return {
    start(falling) {
      tree = falling;
      tree.upper.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(tree.upper);
      center = tree.fall.pivot.worldToLocal(box.getCenter(new THREE.Vector3()));
      radius = box.getSize(new THREE.Vector3()).length() / 2;
      choose();
    },
    frame() {
      if (camera.aspect !== aspect) choose();
      tree.fall.pivot.localToWorld(focus.copy(center));
      place(focus, offset, camera.position);
      camera.lookAt(focus);
    },
  };
}
