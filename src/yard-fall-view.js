import { Box3, Line3, MathUtils, Quaternion, Vector3 } from 'three';

// Камера смотрит вдоль падения в портретном кадре и поперёк в широком.
// Точка наблюдения следует за серединой ствола, включая отклонение при ударе.
export function yardFallView({round, trees}, eye) {
  const {fall, upper} = round;
  const origin = fall.pivot.getWorldPosition(new Vector3());
  const box = new Box3().setFromObject(upper);
  const height = box.max.y - origin.y;
  const width = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  const center = box.getCenter(new Vector3()).setY(origin.y + height * .5);
  const local = fall.pivot.worldToLocal(center);
  const side = new Vector3(-fall.u.z, 0, fall.u.x);
  if (side.dot(eye.clone().sub(origin)) < 0) side.negate();
  const back = fall.u.clone().negate();
  const eyes = new Vector3(), target = new Vector3(), position = new Vector3(), rotation = new Quaternion();
  let landed = false, elapsed = 0, framed = false;

  // Выбираем сторону только один раз, чтобы камера не перескакивала через ствол.
  function chooseSide(across) {
    const crowns = trees.filter(tree => tree !== round && tree.standing && !tree.done).map(tree => {
      const bounds = new Box3().setFromObject(tree.upper);
      const size = bounds.getSize(new Vector3());
      const at = bounds.getCenter(new Vector3()).setY(bounds.max.y - .28 * size.y);
      return {at, radius: .5 * Math.max(size.x, size.z)};
    });
    const sight = new Line3(), point = new Vector3();
    function blocked(sign) {
      const offset = back.clone().lerp(side.clone().multiplyScalar(sign), .26 + .6 * across).normalize();
      let score = 0;
      for (const k of [0, .5, 1]) {
        sight.start.copy(origin).addScaledVector(fall.u, height * .5 * k);
        sight.end.copy(sight.start).addScaledVector(offset, 12).y += 12 * (1.05 + .85 * k);
        for (const {at, radius} of crowns) {
          const d = sight.closestPointToPoint(at, true, point).distanceTo(at);
          score += Math.max(0, radius + 1 - d);
        }
      }
      return score;
    }
    if (blocked(-1) < blocked(1)) side.negate();
    framed = true;
  }

  return {
    fall,
    land() { landed = true; },
    // К началу каждого кадра игра уже выставила вид из глаз игрока.
    frame(camera, dt, aspect) {
      if (landed) elapsed += dt;
      const t = MathUtils.smoothstep(elapsed, .18, .72);
      if (t === 1) return false;
      const across = MathUtils.smoothstep(aspect, .65, 1.55);
      if (!framed) chooseSide(across);
      const span = Math.max(height * .68, width * .58,
        height * (.25 + .4 * across) / aspect, width * .56 / aspect);
      const distance = span / Math.tan(MathUtils.degToRad(camera.fov * .5));
      fall.pivot.localToWorld(target.copy(local));
      position.copy(back).lerp(side, .26 + .6 * across).normalize().setY(1.05 + .85 * Math.sin(fall.angle))
        .setLength(distance).add(target);
      rotation.copy(camera.quaternion);
      eyes.copy(camera.position);
      camera.position.copy(position);
      camera.lookAt(target);
      camera.position.lerp(eyes, t);
      camera.quaternion.slerp(rotation, t);
      return true;
    },
  };
}
