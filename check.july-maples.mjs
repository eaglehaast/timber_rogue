import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.location = { search: '' };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
globalThis.matchMedia = () => ({ matches: true });
globalThis.fetch = async file => ({ ok: true, json: async () => JSON.parse(await readFile(file)) });
const { decodeMaple, plantLimb, mapleRadii, variantsPerRadius, mapleZone } = await import('./src/maple-library.js');
const { mapleForm } = await import('./src/maple-form.js');

function verify(g) {
  for (const name of ['position','normal','uv','parentBark']) {
    const attr=g.getAttribute(name);
    assert.equal(attr.count,g.attributes.position.count);
    assert.ok(attr.array.every(Number.isFinite), name);
  }
}

for (const cm of mapleRadii) for (let i=0;i<variantsPerRadius;i++) {
  const bytes=gunzipSync(await readFile(`assets/maples/${cm}-${i}-engineering.bin.gz`));
  const m=decodeMaple(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),false);
  const dress=mapleForm(m), skin=[];
  skin.dressGeometry=dress;
  dress(m.plain.geometry);
  verify(m.plain.geometry);
  const original=m.plain.geometry.attributes.position.array.slice();
  mapleForm(m)(m.plain.geometry);
  assert.deepEqual(m.plain.geometry.attributes.position.array,original,'Повторная посадка изменила корни');
  for(const stem of m.stems) {
    for(const limb of [stem.crown,...stem.lows.map(l=>l.limb)]) {
      dress(limb.geometry[0],limb.parts);
      verify(limb.geometry[0]);
    }
  }
  const source=m.stems[0].crown;
  const limb=plantLimb(source,skin,0);
  assert.ok(limb.meshes[0].geometry.attributes.parentBark.array.some(v=>v!==0));
  const part=limb.parts.find(p=>p.axis.level===1);
  const tip=limb.split(part.axis,(part.from+part.to)/2).dress();
  limb.dress();
  for(const piece of [limb,tip]) verify(piece.meshes[0].geometry);
  assert.ok(Math.abs(limb.weight.mass+tip.weight.mass-source.weight.mass)<1e-7);
}
console.log('Июльские клёны: повторная посадка, развилки, отделение и масса проверены.');
