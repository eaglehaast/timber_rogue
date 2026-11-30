import * as THREE from 'three';

export async function crownStudy(fixedMode) {
  const base = new URL('../assets/crown-study/', import.meta.url);
  const response = await fetch(new URL('12-0.json', base));
  if (!response.ok) throw new Error('Не загрузились варианты клёна');
  const fragments = await response.json();
  const paintedResponse = await fetch(new URL('painted.json',base));
  if (!paintedResponse.ok) throw new Error('Не загрузились модели побегов');
  const painted = await paintedResponse.json();
  const lightModels = await (await fetch(new URL('painted-light.json?v=maple-palettes',base))).json();
  const buildModels = models => models.map(model => {
    const geometry = new THREE.BufferGeometry();
    for (const [attribute,key,size] of [['position','positions',3],['uv','uv',2],['normal','normal',3]])
      geometry.setAttribute(attribute,new THREE.Float32BufferAttribute(model[key],size));
    if (model.paintUv) geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(model.paintUv,2));
    if (model.twigSide) geometry.setAttribute('twigSide',new THREE.Float32BufferAttribute(model.twigSide,1));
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
  const wood = { value: new THREE.Color() };
  const woodStrength = { value: 0 };
  const barkPaper = { value: null };
  const grainStrength = { value: 0 };
  const grainShader = `uniform sampler2D barkPaper;
    uniform float grainStrength;
    float paperMark(vec2 coords) {
      return mix(1.0, .16 + 1.68 * texture2D(barkPaper,coords).r, grainStrength);
    }`;
  const twigInk = { value: null };
  const barkVariants = new WeakMap();
  function applyBark(limb) {
    if (!woodStrength.value) { limb.meshes[0].material = limb.skin; return; }
    if (!barkVariants.has(limb.skin)) {
      const [bark,...ends] = limb.skin;
      const tinted = bark.clone();
      tinted.onBeforeCompile = shader => {
        bark.onBeforeCompile(shader);
        Object.assign(shader.uniforms,{twigColor:wood, barkPaper, grainStrength});
        shader.fragmentShader = grainShader + '\nuniform vec3 twigColor;\n' + shader.fragmentShader.replace('#include <color_fragment>',
          `#include <color_fragment>
          float grain = dot(diffuseColor.rgb, vec3(.30,.59,.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, twigColor * (.65 + 2.0 * grain) * paperMark(vMapUv * 2.8), 1.0 - smoothstep(.8,2.0,vBlend));`);
      };
      tinted.customProgramCacheKey = () => bark.customProgramCacheKey() + '-twigPalette';
      barkVariants.set(limb.skin,[tinted,...ends]);
    }
    limb.meshes[0].material = barkVariants.get(limb.skin);
  }
  if (!fixedMode) {
    const buttons = [...document.querySelectorAll('#shoot-paints button')];
    barkPaper.value = await new THREE.TextureLoader().loadAsync(new URL('twig-paper.png',base).href);
    barkPaper.value.wrapS = barkPaper.value.wrapT = THREE.RepeatWrapping;
    barkPaper.value.anisotropy = 8;
    let textured = true;
    const grainControl = document.querySelector('#twig-grain');
    const twigSelect = document.querySelector('#twig-palette');
    const leafSelect = document.querySelector('#leaf-palette');
    const compare = document.querySelector('#original-applique');
    const names = [...buttons.map(button => button.dataset.paint), ...Array.from(leafSelect.options).slice(1).map(option => option.value)];
    const inks = new Map(await Promise.all(names.map(async name => {
      const texture = await new THREE.TextureLoader().loadAsync(new URL(name+'.webp',base).href);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      texture.channel = 1;
      return [name,texture];
    })));
    materials.trial = materials.painted.clone();
    materials.trial.onBeforeCompile = shader => {
      materials.painted.onBeforeCompile(shader);
      Object.assign(shader.uniforms,{twigInk, twigColor:wood, twigStrength:woodStrength, barkPaper, grainStrength});
      shader.vertexShader = 'attribute float twigSide; varying float vTwigSide; varying vec2 vBarkUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTwigSide = twigSide; vBarkUv = vec2(.04 * twigSide,position.y * 7.0) + instanceMatrix[3].xz;');
      shader.fragmentShader = grainShader + '\nvarying vec2 vBarkUv; uniform sampler2D twigInk; uniform vec3 twigColor; uniform float twigStrength; varying float vTwigSide;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vTwigSide < 1.5) {
          vec3 paper = texture2D(twigInk,vMapUv).rgb;
          vec3 woodFace = twigColor * paperMark(vBarkUv) * mix(.62,1.12,smoothstep(-.25,.05,vTwigSide));
          diffuseColor.rgb = mix(paper,woodFace,twigStrength);
          totalEmissiveRadiance = emissive * diffuseColor.rgb;
        }`);
    };
    let chosen = buttons.find(button => button.dataset.paint === 'gouache');
    let comparing = false;
    const woodColors = {ash:0x898379, umber:0x935e47, moss:0x727848};
    const showPaint = () => {
      const active = select.value === 'trial';
      for (const button of buttons) button.setAttribute('aria-pressed',String(active && button===chosen));
      const applique = active && chosen.dataset.paint === 'gouache';
      document.querySelector('#applique-palettes').hidden = !applique;
      compare.disabled = twigSelect.value === 'original' && leafSelect.value === 'original';
      compare.textContent = comparing ? 'Вернуть сочетание' : 'Показать исходную';
      const modified = applique && !comparing;
      const bark = modified && woodColors[twigSelect.value];
      woodStrength.value = bark ? 1 : 0;
      grainControl.disabled = !bark;
      grainStrength.value = bark && textured ? 1 : 0;
      grainControl.setAttribute('aria-pressed',String(Boolean(grainStrength.value)));
      grainControl.textContent = grainStrength.value ? 'Рисунок коры: вкл.' : 'Рисунок коры: выкл.';
      if (bark) wood.value.setHex(bark);
      const leaf = modified && leafSelect.value !== 'original' ? leafSelect.value : chosen.dataset.paint;
      twigInk.value = inks.get(chosen.dataset.paint);
      materials.trial.map = materials.trial.emissiveMap = inks.get(leaf);
      const palette = comparing ? 'Исходная аппликация' : 'Ветки: '+twigSelect.selectedOptions[0].text+' · Листья: '+leafSelect.selectedOptions[0].text;
      document.querySelector('#shoot-selection').textContent = applique ? palette : 'Выбрано: '+(active ? chosen.textContent : select.selectedOptions[0].text);
    };
    for (const button of buttons) button.onclick = () => {
      chosen = button;
      select.value = 'trial';
      select.dispatchEvent(new Event('change'));
    };
    grainControl.onclick = () => { textured = !textured; showPaint(); };
    for (const control of [twigSelect,leafSelect]) control.onchange = () => { comparing = false; showPaint(); };
    compare.onclick = () => { comparing = !comparing; showPaint(); };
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
      if (!fixedMode) applyBark(limb);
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
