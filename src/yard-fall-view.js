import { Box3, Line3, MathUtils, Quaternion, Vector3 } from 'three';

// Камера смотрит вдоль падения в портретном кадре и поперёк в широком.
// Точка наблюдения следует за серединой ствола, включая отклонение при ударе.
export function yardFallView({round, trees}, eye, pictures) {
  const {fall, upper} = round;
  const origin = fall.pivot.getWorldPosition(new Vector3());
  const box = new Box3().setFromObject(upper);
  const height = box.max.y - origin.y;
  const width = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  const center = box.getCenter(new Vector3()).setY(origin.y + height * .5);
  const local = fall.pivot.worldToLocal(center.clone());
  const side = new Vector3(-fall.u.z, 0, fall.u.x);
  if (side.dot(eye.clone().sub(origin)) < 0) side.negate();
  const back = fall.u.clone().negate();
  const eyes = new Vector3(), target = new Vector3(), position = new Vector3(), rotation = new Quaternion();
  let landed = false, elapsed = 0, framed = false, lift = 0, along = false;

  // Выбираем сторону только один раз, чтобы камера не перескакивала через ствол.
  function chooseSide(across, distance, camera) {
    const crowns = trees.filter(tree => tree !== round && tree.standing && !tree.done).map(tree => {
      const bounds = new Box3().setFromObject(tree.upper);
      const size = bounds.getSize(new Vector3());
      const at = bounds.getCenter(new Vector3()).setY(bounds.max.y - .28 * size.y);
      return {at, radius: .5 * Math.max(size.x, size.z)};
    });
    const sight = new Line3(), point = new Vector3();
    // Примеряем кадр по сетке самих рисунков, включая изгибы и высоту крыш.
    const samples = [];
    pictures?.updateWorldMatrix(true,true);
    for (const mesh of pictures?.children ?? []) {
      const vertices = mesh.geometry.attributes.position;
      const stride = Math.max(1, Math.floor(vertices.count / 100));
      for (let i=0; i<vertices.count; i+=stride) {
        const p = new Vector3().fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld);
        if (p.y >= 0) samples.push(p);
      }
    }
    const preview = camera.clone(false);
    const axis = new Vector3(fall.u.z,0,-fall.u.x);
    function score(offset, rise) {
      let cost = rise * .25;
      for (const angle of [0, Math.PI/4, Math.PI/2]) {
        sight.start.copy(center).sub(origin).applyAxisAngle(axis,angle).add(origin);
        sight.end.copy(offset).setY(1.05 + rise + .85*Math.sin(angle)).setLength(distance).add(sight.start);
        for (const {at, radius} of crowns) {
          const d = sight.closestPointToPoint(at, true, point).distanceTo(at);
          cost += Math.max(0, radius + 1 - d);
        }
        preview.position.copy(sight.end);
        preview.lookAt(sight.start);
        preview.updateMatrixWorld();
        for (const p of samples) {
          point.copy(p).project(preview);
          const edge = Math.max(Math.abs(point.x),Math.abs(point.y));
          if (Math.abs(point.z)<1 && edge<1.05) cost += 1.05-edge;
        }
      }
      return cost;
    }
    let best = Infinity, flip = 1, flank = 1;
    const normal = .26 + .6 * across;
    // В широком окне длинная сторона кадра может захватить соседний двор.
    for (const mix of across > .5 ? [normal,.26] : [normal])
    for (const rise of [0,.65,1.5]) for (const sign of [1,-1]) for (const sideSign of [1,-1]) {
      const offset = back.clone().multiplyScalar(sign)
        .lerp(side.clone().multiplyScalar(sideSign), mix).normalize();
      const cost = score(offset,rise) + (mix === normal ? 0 : .5);
      if (cost < best) {
        best = cost;
        flip = sign;
        flank = sideSign;
        lift = rise;
        along = mix !== normal;
      }
    }
    back.multiplyScalar(flip);
    side.multiplyScalar(flank);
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
      const span = Math.max(height * .68, width * .58,
        height * (.25 + .4 * across) / aspect, width * .56 / aspect);
      const distance = span / Math.tan(MathUtils.degToRad(camera.fov * .5));
      if (!framed) chooseSide(across, distance, camera);
      fall.pivot.localToWorld(target.copy(local));
      position.copy(back).lerp(side, along ? .26 : .26 + .6 * across).normalize().setY(1.05 + lift + .85 * Math.sin(fall.angle))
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
