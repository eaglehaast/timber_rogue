import * as THREE from 'three';

export async function crownStudy(fixedMode) {
  const base = new URL('../assets/crown-study/', import.meta.url);
  const response = await fetch(new URL('12-0.json', base));
  if (!response.ok) throw new Error('Не загрузились варианты клёна');
  const fragments = await response.json();
  const paintedResponse = await fetch(new URL('painted.json',base));
  if (!paintedResponse.ok) throw new Error('Не загрузились модели побегов');
  const painted = await paintedResponse.json();
  const lightModels = await (await fetch(new URL('painted-light.json?v=5eb58de',base))).json();
  const buildModels = models => models.map(model => {
    const geometry = new THREE.BufferGeometry();
    for (const [attribute,key,size] of [['position','positions',3],['uv','uv',2],['normal','normal',3]])
      geometry.setAttribute(attribute,new THREE.Float32BufferAttribute(model[key],size));
    if (model.paintUv) geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(model.paintUv,2));
    geometry.setIndex(model.index);
    return geometry;
  });
  const shoots = { painted:buildModels(painted.models), light:buildModels(lightModels) };
  const byAxis = Map.groupBy(painted.placements,placement=>placement.axis);
  const clock = { value: 0 };
  const materials = {};
  for (const style of [...Object.keys(fragments),'painted']) {
    const texture = await new THREE.TextureLoader().loadAsync(new URL(style+'.webp',base).href);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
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
  if (!fixedMode) {
    const buttons = [...document.querySelectorAll('#shoot-paints button')];
    const inks = new Map(await Promise.all(buttons.map(async button => {
      const name = button.dataset.paint;
      const texture = await new THREE.TextureLoader().loadAsync(new URL(name+'.webp',base).href);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      texture.channel = 1;
      return [name,texture];
    })));
    materials.trial = materials.painted.clone();
    materials.trial.onBeforeCompile = materials.painted.onBeforeCompile;
    let chosen = buttons[0];
    const showPaint = () => {
      const active = select.value === 'trial';
      for (const button of buttons) button.setAttribute('aria-pressed',String(active && button===chosen));
      document.querySelector('#shoot-selection').textContent = active ? 'Выбрано: '+chosen.textContent : 'Выбрано: '+select.selectedOptions[0].textContent;
      materials.trial.map = materials.trial.emissiveMap = inks.get(chosen.dataset.paint);
    };
    for (const button of buttons) button.onclick = () => {
      chosen = button;
      select.value = 'trial';
      select.dispatchEvent(new Event('change'));
    };
    select.addEventListener('change',showPaint);
    showPaint();
  }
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
  function plantShoots(parts, mode) {
    const placements = parts.flatMap(part=>(byAxis.get(part.axis.id)??[]).filter(p=>p.s>part.from && p.s<=part.to));
    const group = new THREE.Group();
    for(const [model,list] of Map.groupBy(placements,p=>p.model)) {
      const trial = mode === 'trial';
      const batch = new THREE.InstancedMesh(shoots[trial ? 'light' : mode][model],trial ? materials.trial : materials.painted,list.length);
      list.forEach((p,index)=>batch.setMatrixAt(index,new THREE.Matrix4().fromArray(p.matrix)));
      batch.castShadow=batch.receiveShadow=true;
      group.add(batch);
    }
    return group;
  }
  function release(art) {
    if (!art) return;
    art.removeFromParent();
    if (art.isGroup) art.children.forEach(batch=>batch.dispose());
    else art.geometry.dispose();
  }
  return function update(limbs,time) {
    clock.value = time;
    const mode = fixedMode ?? select.value;
    const seen = new Set();
    let triangles = 0;
    for (const limb of limbs) {
      const original = limb.meshes[1];
      seen.add(original);
      let entry = live.get(original);
      if (!entry || entry.mode !== mode) {
        release(entry?.art);
        const art = (mode==='trial' || shoots[mode]) ? plantShoots(limb.parts,mode) : mode==='detail' ? null : new THREE.Mesh(geometry(limb.parts,mode),materials[mode]);
        original.visible = !art;
        if (art) {
          art.castShadow = art.receiveShadow = true;
          limb.group.add(art);
        }
        entry = {art,mode};
        live.set(original,entry);
      }
      triangles += entry.art?.isGroup ? entry.art.children.reduce((sum,batch)=>sum+batch.count*batch.geometry.index.count/3,0) : (entry.art ?? original).geometry.index.count/3;
    }
    for (const [mesh,entry] of live) if (!seen.has(mesh)) {
      release(entry.art); live.delete(mesh);
    }
    if (status.dataset.count !== String(triangles)) {
      status.dataset.count = triangles;
      status.textContent = 'Листва · '+triangles.toLocaleString('ru')+' треугольников';
    }
  };
}
