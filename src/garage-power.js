import * as THREE from 'three';
import { curve, sag, tube } from './pipe.js';
import { merge } from './surface.js';
import { powerWireMaterial } from './power.js';
import { boxesAlongPath } from './utility-collision.js';

const steel = new THREE.MeshPhongMaterial({ color: 0x272720, specular: 0x39362e, shininess: 18 });
const porcelain = new THREE.MeshPhongMaterial({ color: 0x44362b, specular: 0x66645c, shininess: 38 });
const UP = new THREE.Vector3(0, 1, 0);

// От существующего домашнего ввода до приёмного кронштейна гаража. Все точки — в координатах двора.
export function planGaragePower(power, garage, source = power.house.anchor.clone().add(new THREE.Vector3(power.house.out * 0.12, 0, 0))) {
  const connection = garage.powerConnection(source);
  const span = source.distanceTo(connection.anchor);
  return { source: source.clone(), ...connection, sag: Math.min(0.16, span * 0.025) };
}

export function buildGaragePower(power, garage, source, { collision = false } = {}) {
  const plan = planGaragePower(power, garage, source), { source: start, base, tip, anchor, inlet, normal } = plan;
  const group = new THREE.Group();
  group.name = 'garage-power';
  group.userData.plan = plan;
  const fallObstacles = [], previewRoutes = [];
  const cable = [], mounting = [], insulators = [];
  const cablePath = sag(start, anchor, plan.sag, 40);
  if (collision) {
    fallObstacles.push(...boxesAlongPath(cablePath.map(point => point.p), 0.007, 'power', { step: 0.75 }));
    previewRoutes.push({ utility: 'power', points: cablePath.map(point => [point.p.x, point.p.z]) });
  }
  cable.push(tube(cablePath, 0.007, { sides: 6 }));

  // Кабель остаётся снаружи края крыши; капельная петля снизу поднимается в боковой ввод под свесом.
  const tail = new THREE.CatmullRomCurve3([
    anchor,
    anchor.clone().addScaledVector(normal, 0.07).addScaledVector(UP, -0.10),
    inlet.clone().addScaledVector(normal, 0.15).addScaledVector(UP, -0.12),
    inlet.clone().addScaledVector(normal, 0.06).addScaledVector(UP, -0.035),
    inlet,
  ]);
  const tailPath = curve(tail.getPoints(32));
  if (collision) fallObstacles.push(...boxesAlongPath(tailPath.map(point => point.p), 0.007, 'power'));
  cable.push(tube(tailPath, 0.007, { sides: 6 }));
  const supportPath = curve([base, tip]);
  if (collision) fallObstacles.push(...boxesAlongPath(supportPath.map(point => point.p), 0.014, 'power', { blocksPlayer: true }));
  mounting.push(tube(supportPath, 0.014, { sides: 10 }));
  const elbow = new THREE.Vector3(tip.x, anchor.y, tip.z);
  const armPath = curve([elbow, anchor]);
  if (collision) fallObstacles.push(...boxesAlongPath(armPath.map(point => point.p), 0.01, 'power'));
  mounting.push(tube(armPath, 0.01, { sides: 8 }));
  for (const rise of [0.045, 0.24]) {
    const at = base.clone().addScaledVector(UP, rise);
    const foot = at.clone().addScaledVector(normal, -0.095);
    const bracketPath = curve([foot, at]);
    if (collision) fallObstacles.push(...boxesAlongPath(bracketPath.map(point => point.p), 0.01, 'power'));
    mounting.push(tube(bracketPath, 0.01, { sides: 8 }));
    const clip = new THREE.BoxGeometry(0.012, 0.065, 0.075);
    clip.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), normal));
    clip.translate(foot.x, foot.y, foot.z);
    mounting.push(clip);
  }
  const profile = [[0.006, -0.044], [0.021, -0.044], [0.029, -0.034], [0.029, -0.026],
    [0.017, -0.019], [0.017, 0.008], [0.026, 0.018], [0.026, 0.027], [0.012, 0.036], [0.006, 0.036]];
  const insulator = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 16);
  insulator.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal));
  const porcelainAt = anchor.clone().addScaledVector(normal, -0.043);
  insulator.translate(porcelainAt.x, porcelainAt.y, porcelainAt.z);
  insulators.push(insulator);

  // Вводная втулка в стене: виден только небольшой тёмный колпачок, без дополнительного большого щита.
  const gland = new THREE.CylinderGeometry(0.017, 0.021, 0.025, 12);
  gland.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal));
  const glandAt = inlet.clone().addScaledVector(normal, 0.008);
  gland.translate(glandAt.x, glandAt.y, glandAt.z);
  mounting.push(gland);
  group.userData.fallObstacles = fallObstacles;
  group.userData.previewRoutes = previewRoutes;
  for (const [parts, material, name] of [[cable, powerWireMaterial, 'garage-power-cable'],
    [mounting, steel, 'garage-power-mounting'], [insulators, porcelain, 'garage-power-insulator']]) {
    const mesh = new THREE.Mesh(merge(parts), material);
    for (const geometry of parts) geometry.dispose();
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
