import * as THREE from 'three';

export async function crownStudy() {
  const base = new URL('../assets/crown-study/', import.meta.url);
  const response = await fetch(new URL('12-0.json', base));
  if (!response.ok) throw new Error('Не загрузились варианты клёна');
  const fragments = await response.json();
  const clock = { value: 0 };
  const materials = {};
  for (const style of Object.keys(fragments)) {
    const texture = await new THREE.TextureLoader().loadAsync(new URL(style+'.webp',base).href);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshLambertMaterial({map:texture, side:THREE.DoubleSide, alphaTest:.36,
      emissiveMap:texture, emissive:0xffffff, emissiveIntensity:style === 'wash' ? .48 : .22});
    material.onBeforeCompile = shader => {
      shader.uniforms.studyTime = clock;
      shader.vertexShader = 'uniform float studyTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.x += .025 * uv.y * sin(studyTime*1.5 + position.y + position.z*.6);');
    };
    materials[style] = material;
  }
  const select = document.querySelector('#crown-choice');
  const status = document.querySelector('#crown-count');
  const live = new Map();
  function geometry(parts, style) {
    const positions=[], coords=[], indices=[];
    const byAxis = new Map(parts.map(part=>[part.axis.id,part]));
    for (const frag of fragments[style]) {
      const part = byAxis.get(frag.axis);
      if (!part || frag.s <= part.from || frag.s > part.to) continue;
      const vertex = positions.length/3;
      positions.push(...frag.corners);
      const left = (frag.tile%2)/2, bottom = .5-Math.floor(frag.tile/2)/2;
      coords.push(left,bottom,left+.5,bottom,left+.5,bottom+.5,left,bottom+.5);
      indices.push(vertex,vertex+1,vertex+2,vertex,vertex+2,vertex+3);
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    result.setAttribute('uv',new THREE.Float32BufferAttribute(coords,2));
    result.setIndex(indices);
    result.computeVertexNormals();
    return result;
  }
  return function update(limbs,time) {
    clock.value = time;
    const mode = select.value;
    const seen = new Set();
    let triangles = 0;
    for (const limb of limbs) {
      const original = limb.meshes[1];
      seen.add(original);
      let entry = live.get(original);
      if (!entry || entry.mode !== mode) {
        if (entry?.art) { entry.art.removeFromParent(); entry.art.geometry.dispose(); }
        const art = mode==='detail' ? null : new THREE.Mesh(geometry(limb.parts,mode),materials[mode]);
        original.visible = !art;
        if (art) {
          art.castShadow = art.receiveShadow = true;
          limb.group.add(art);
        }
        entry = {art,mode};
        live.set(original,entry);
      }
      triangles += (entry.art ?? original).geometry.index.count / 3;
    }
    for (const [mesh,entry] of live) if (!seen.has(mesh)) {
      entry.art?.removeFromParent(); entry.art?.geometry.dispose(); live.delete(mesh);
    }
    if (status.dataset.count !== String(triangles)) {
      status.dataset.count = triangles;
      status.textContent = 'Листва · '+triangles.toLocaleString('ru')+' треугольников';
    }
  };
}
