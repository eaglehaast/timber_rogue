import * as THREE from 'three';
import { curve, sag, tube } from './pipe.js';
import { merge } from './surface.js';
import { powerWireMaterial } from './power.js';

const steel = new THREE.MeshPhongMaterial({ color: 0x272720, specular: 0x39362e, shininess: 18 });
const porcelain = new THREE.MeshPhongMaterial({ color: 0x44362b, specular: 0x66645c, shininess: 38 });
const UP = new THREE.Vector3(0, 1, 0);

// От существующего домашнего ввода до приёмного кронштейна гаража. Все точки — в координатах двора.
export function planGaragePower(power, garage) {
  const source = power.house.anchor.clone().add(new THREE.Vector3(power.house.out * 0.12, 0, 0));
  const connection = garage.powerConnection(source);
  const span = source.distanceTo(connection.anchor);
  return { source, ...connection, sag: Math.min(0.16, span * 0.025) };
}

export function buildGaragePower(power, garage) {
  const plan = planGaragePower(power, garage), { source, base, tip, anchor, inlet, normal } = plan;
  const group = new THREE.Group();
  group.name = 'garage-power';
  group.userData.plan = plan;
  const cable = [], mounting = [], insulators = [];
  cable.push(tube(sag(source, anchor, plan.sag, 40), 0.007, { sides: 6 }));

  // Кабель остаётся снаружи края крыши; капельная петля снизу поднимается в боковой ввод под свесом.
  const tail = new THREE.CatmullRomCurve3([
    anchor,
    anchor.clone().addScaledVector(normal, 0.07).addScaledVector(UP, -0.10),
    inlet.clone().addScaledVector(normal, 0.15).addScaledVector(UP, -0.12),
    inlet.clone().addScaledVector(normal, 0.06).addScaledVector(UP, -0.035),
    inlet,
  ]);
  cable.push(tube(curve(tail.getPoints(32)), 0.007, { sides: 6 }));
  mounting.push(tube(curve([base, tip]), 0.014, { sides: 10 }));
  const elbow = new THREE.Vector3(tip.x, anchor.y, tip.z);
  mounting.push(tube(curve([elbow, anchor]), 0.01, { sides: 8 }));
  for (const rise of [0.045, 0.24]) {
    const at = base.clone().addScaledVector(UP, rise);
    const foot = at.clone().addScaledVector(normal, -0.095);
    mounting.push(tube(curve([foot, at]), 0.01, { sides: 8 }));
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
