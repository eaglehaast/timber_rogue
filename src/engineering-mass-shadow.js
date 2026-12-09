import * as THREE from 'three';

export function engineeringMassShadow(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,.65)');
  gradient.addColorStop(.55, 'rgba(255,255,255,.3)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const geometry = new THREE.PlaneGeometry(2, 2);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: 0x303a2c, map: new THREE.CanvasTexture(canvas), transparent: true, opacity: .42, depthWrite: false,
  }));
  mesh.name = 'engineering-mass-shadow';
  scene.add(mesh);
  const center = new THREE.Vector3();
  let x, z, baseX, baseY, baseZ;
  return {
    update(tree) {
      center.copy(tree.com).applyQuaternion(tree.upper.quaternion).add(tree.upper.position).applyQuaternion(tree.root.quaternion);
      const base = tree.base;
      mesh.visible = true;
      if (x === center.x && z === center.z && baseX === base.x && baseY === base.y && baseZ === base.z) return;
      x = center.x; z = center.z; baseX = base.x; baseY = base.y; baseZ = base.z;
      const offset = Math.hypot(x, z);
      mesh.position.set(base.x + x * .4, base.y + .012, base.z + z * .4);
      mesh.rotation.y = -Math.atan2(z, x);
      mesh.scale.set(.85 + offset * .65, 1, .85);
    },
    hide() { mesh.visible = false; },
  };
}
