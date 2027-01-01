import * as THREE from 'three';
import { readTrunkShape } from './trunk.js';
import { trunkProfile, getLeafMaterial } from './maple.js';
import { Limb } from './limbs.js';
import { shareGeometry } from './shared-geometry.js';

export const mapleRadii = [10, 12, 20, 30];
export const variantsPerRadius = 3;
export const mapleZone = 3.2;
const radiusClass = radius => mapleRadii.reduce((near, cm) =>
  Math.abs(radius * 100 - cm) < Math.abs(radius * 100 - near) ? cm : near);
const types = { Float32Array, Float64Array, Uint16Array, Uint32Array };

export function decodeMaple(buffer, legacyLeaves) {
  const headerSize = new DataView(buffer).getUint32(0, true);
  const start = Math.ceil((4 + headerSize) / 8) * 8;
  const header = new TextDecoder().decode(new Uint8Array(buffer, 4, headerSize));
  const data = JSON.parse(header, (_, value) => {
    if (value?.arrayType) return new types[value.arrayType](buffer, start + value.offset, value.count);
    if (value?.vector) return new THREE.Vector3(...value.vector);
    if (value?.inertiaMatrix) return new THREE.Matrix3().fromArray(value.inertiaMatrix);
    return value;
  });
  if (![1, 2].includes(data.version) || data.trunk.height !== mapleZone) throw new Error('Несовместимый формат клёна');
  const geometryCount = data.version === 1 ? 2 : 1;
  if (data.still.length !== geometryCount || data.stems.some(stem =>
    [stem.crown, ...stem.lows.map(low => low.limb)].some(limb => limb.geometry.length !== geometryCount)))
    throw new Error('Несовместимая геометрия клёна версии ' + data.version);
  if (legacyLeaves === true && geometryCount !== 2)
    throw new Error('decodeMaple: в модели отсутствует геометрия старой листвы');
  const keepLeaves = legacyLeaves ?? geometryCount === 2;
  const readGeometry = source => (keepLeaves ? source : source.slice(0, 1)).map(geometry);
  const shape = readTrunkShape(data.trunk);
  const axes = data.axes.map(({ points, ...axis }) => {
    const samples = [];
    for (let offset = 0; offset < points.length; offset += 14) {
      const vec = shift => new THREE.Vector3().fromArray(points, offset + shift);
      samples.push({ s: points[offset], r: points[offset + 1], p: vec(2), t: vec(5), n: vec(8), b: vec(11) });
    }
    return { ...axis, points: samples, children: [] };
  });
  for (const axis of axes) {
    axis.parent = axis.parent === null ? null : axes[axis.parent];
    axis.parent?.children.push(axis);
    if (axis.stem !== undefined) axis.profile = trunkProfile(axis, shape.stems[axis.stem], mapleZone);
  }
  const geometry = source => {
    const result = new THREE.BufferGeometry();
    for (const [name, { array, itemSize }] of Object.entries(source.attributes))
      result.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
    result.setIndex(new THREE.BufferAttribute(source.index, 1));
    result.groups = source.groups;
    result.userData.forks = source.forks;
    result.boundingSphere = new THREE.Sphere(source.center, source.radius);
    return shareGeometry(result);
  };
  const readLimb = limb => {
    for (const item of [...limb.parts, ...limb.shape]) item.axis = axes[item.axis];
    const cards = [];
    for (let offset = 0; offset < limb.cards.length; offset += 17) {
      const values = limb.cards;
      const vec = shift => new THREE.Vector3().fromArray(values, offset + shift);
      cards.push({ axis: axes[values[offset]], s: values[offset + 1], cell: values[offset + 2],
        h: values[offset + 3], mass: values[offset + 4], at: vec(5), up: vec(8), face: vec(11), center: vec(14) });
    }
    return { ...limb, cards, geometry: readGeometry(limb.geometry),
      tails: new Map(limb.tails.map(([id, tail]) => [axes[id], tail])) };
  };
  const stems = data.stems.map(stem => ({ ...stem, crown: readLimb(stem.crown),
    lows: stem.lows.map(low => ({ ...low, limb: readLimb(low.limb) })) }));
  return { shape, skeleton: { axes, trunk: axes[0], zone: mapleZone }, stems,
    plain: { stems: data.plain.stems, geometry: geometry(data.plain.geometry) }, still: readGeometry(data.still) };
}

export function plantLimb(resource, skin, stem, legacyLeaves = resource.geometry.length === 2) {
  const limb = new Limb(resource.parts, resource.cards, { skin, cloud: resource.cloud, zone: mapleZone, legacyLeaves });
  Object.assign(limb, { stem, weight: resource.weight, shape: resource.shape, tails: resource.tails });
  limb.meshes = [new THREE.Mesh(resource.geometry[0], skin)];
  if (legacyLeaves) {
    if (resource.geometry.length !== 2) throw new Error('plantLimb: отсутствует сетка старой листвы');
    limb.meshes.push(new THREE.Mesh(resource.geometry[1], getLeafMaterial()));
  }
  limb.group.add(...limb.meshes);
  return limb;
}

const resources = new Map();

export const mapleKey = (radius, seed) => radiusClass(radius) + '-' + (seed % variantsPerRadius);

export function loadMaple(radius, seed, engineering = false, legacyLeaves, onBytes) {
  const sample = mapleKey(radius,seed);
  const key = engineering ? sample + '-engineering' : sample;
  const resourceKey = key + ':' + legacyLeaves;
  if (!resources.has(resourceKey)) {
    const load = async () => {
      const response = await fetch(new URL('../assets/maples/' + key + '.bin.gz', import.meta.url));
      if (!response.ok) throw new Error('Не удалось загрузить клён ' + key + ' (' + response.status + ')');
      const size = onBytes && Number(response.headers.get('content-length'));
      let body = response.body;
      if (size > 0) {
        let received = 0;
        body = body.pipeThrough(new TransformStream({
          transform(chunk, controller) {
            received += chunk.byteLength;
            onBytes(Math.min(1, received / size));
            controller.enqueue(chunk);
          },
        }));
      }
      const stream = body.pipeThrough(new DecompressionStream('gzip'));
      return decodeMaple(await new Response(stream).arrayBuffer(), legacyLeaves);
    };
    resources.set(resourceKey, load().catch(error => { resources.delete(resourceKey); throw error; }));
  }
  return resources.get(resourceKey);
}
