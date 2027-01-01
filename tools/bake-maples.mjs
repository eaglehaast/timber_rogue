import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

globalThis.location = { search: '' };
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(new URL('../' + file, import.meta.url))) });

const { seed, random } = await import('../src/random.js');
const { trunkData, preparePlain } = await import('./prepare-trunk.mjs');
const { readTrunkShape } = await import('../src/trunk.js');
const { growMaple } = await import('./grow-maple.mjs');
const { Limb, combine } = await import('../src/limbs.js');
const { prepareCrown } = await import('../src/art-fall.js');
const { stillGeometry } = await import('../src/still-maple.js');
const { mapleRadii, variantsPerRadius, mapleZone: zone } = await import('../src/maple-library.js');

function geometry(mesh) {
  mesh.computeBoundingSphere();
  return { forks: mesh.userData.forks, attributes: Object.fromEntries(Object.entries(mesh.attributes).map(([name, { array, itemSize }]) =>
    [name, { array, itemSize }])), groups: mesh.groups, index: mesh.index.array,
    center: mesh.boundingSphere.center, radius: mesh.boundingSphere.radius };
}

function packLimb(limb) {
  const reference = ({ axis, ...item }) => ({ ...item, axis: axis.id });
  return { parts: limb.parts.map(reference), shape: limb.shape.map(reference), cloud: limb.cloud,
    cards: Float64Array.from(limb.cards.flatMap(card => [card.axis.id, card.s, card.cell, card.h, card.mass,
      ...card.at.toArray(), ...card.up.toArray(), ...card.face.toArray(), ...card.center.toArray()])),
    geometry: limb.meshes.map(mesh => geometry(mesh.geometry)), weight: limb.weight,
    tails: [...limb.tails].map(([axis, tail]) => [axis.id, tail]) };
}

function bake(cm, variant) {
  seed(937 + cm * 11 + variant);
  const trunk = trunkData(cm / 100, zone, random() * Math.PI * 2);
  const shape = readTrunkShape(trunk);
  const plain = preparePlain(shape, zone);
  const { skeleton, crowns } = growMaple(shape, zone, 12, zone - 0.03);
  const crownsForDrawing = [], lowLimbs = [];
  const stems = crowns.map((source, index) => {
    const materials = { cloud: source.cloud, zone, skin: [] };
    const { limb: crown, breaks } = prepareCrown(source, materials);
    const lows = source.lows.map(low => ({ limb: new Limb(low.parts, low.cards, { ...materials, cloud: low.cloud }).dress(), y: low.y }));
    lowLimbs.push(...lows.map(low => low.limb));
    crownsForDrawing.push({ pivot: shape.stems[index].center(zone).setY(zone - 0.03), limbs: [crown, ...breaks.map(low => low.limb)] });
    lows.push(...breaks);
    return { crown: packLimb(crown), knots: source.knots, lows: lows.map(low => ({ ...low, limb: packLimb(low.limb) })),
      weight: combine([crown, ...lows.map(low => low.limb)].map(limb => limb.weight)) };
  });
  const axes = skeleton.axes.map(({ parent, children, profile, points, ...axis }) => ({ ...axis, parent: parent?.id ?? null,
    points: Float64Array.from(points.flatMap(point => [point.s, point.r, ...point.p.toArray(), ...point.t.toArray(), ...point.n.toArray(), ...point.b.toArray()])) }));
  const still = stillGeometry(crownsForDrawing, lowLimbs).map(geometry);
  const ordered = [...stems.flatMap(stem => [stem.crown, ...stem.lows.filter(low => low.crownBranch).map(low => low.limb)]),
    ...stems.flatMap(stem => stem.lows.filter(low => !low.crownBranch).map(low => low.limb))];
  still.forEach((combined, meshIndex) => {
    let vertex = 0;
    for (const limb of ordered) {
      const attributes = limb.geometry[meshIndex].attributes;
      const count = attributes.position.array.length / 3;
      for (const [name, attribute] of Object.entries(attributes)) {
        const size = attribute.itemSize;
        attribute.array = combined.attributes[name].array.subarray(vertex * size, (vertex + count) * size);
      }
      vertex += count;
    }
  });
  return { version: 1, trunk, plain: { ...plain, geometry: geometry(plain.geometry) }, axes, stems,
    still };
}

function encode(data) {
  const chunks = [];
  const offsets = new Map();
  let offset = 0;
  const header = Buffer.from(JSON.stringify(data, (_, value) => {
    if (value?.isVector3) return { vector: value.toArray() };
    if (value?.isMatrix3) return { inertiaMatrix: value.toArray() };
    if (!ArrayBuffer.isView(value)) return value;
    if (!offsets.has(value.buffer)) {
      const padding = (8 - offset % 8) % 8;
      chunks.push(Buffer.alloc(padding), Buffer.from(value.buffer));
      offset += padding;
      offsets.set(value.buffer, offset);
      offset += value.buffer.byteLength;
    }
    return { arrayType: value.constructor.name, offset: offsets.get(value.buffer) + value.byteOffset, count: value.length };
  }));
  const prefix = Buffer.alloc(Math.ceil((4 + header.length) / 8) * 8);
  prefix.writeUInt32LE(header.length);
  header.copy(prefix, 4);
  return gzipSync(Buffer.concat([prefix, ...chunks]));
}

const directory = new URL('../assets/maples/', import.meta.url);
await mkdir(directory, { recursive: true });
const engineering = process.argv.slice(2);
const engineeringSamples = Object.fromEntries(mapleRadii.flatMap(cm =>
  Array.from({ length: variantsPerRadius }, (_, variant) => [`--engineering-${cm}-${variant}`, [cm, variant]])));
if (engineering.length && (engineering.length !== 1 || !Object.hasOwn(engineeringSamples, engineering[0])))
  throw new Error('Неизвестные параметры bake-maples: ' + engineering.join(' '));
for (const cm of engineering.length ? [engineeringSamples[engineering[0]][0]] : mapleRadii) {
  for (const variant of engineering.length ? [engineeringSamples[engineering[0]][1]] : Array.from({ length: variantsPerRadius }, (_, i) => i)) {
    const data = bake(cm, variant);
    if (engineering.length) {
      data.version = 2;
      for (const stem of data.stems) {
        for (const limb of [stem.crown, ...stem.lows.map(low => low.limb)]) {
          if (limb.geometry.length !== 2) throw new Error('bake-maples: ожидались сетки древесины и листвы');
          limb.geometry.pop();
        }
      }
      if (data.still.length !== 2) throw new Error('bake-maples: ожидались дальние сетки древесины и листвы');
      data.still.pop();
    }
    const name = cm + '-' + variant + (engineering.length ? '-engineering' : '') + '.bin.gz';
    const bytes = encode(data);
    await writeFile(new URL(name, directory), bytes);
    console.log(name, bytes.length);
  }
}
