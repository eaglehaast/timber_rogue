import * as THREE from 'three';

export async function loadCrownSample(key) {
  const url = new URL('../assets/crown-study/samples/'+key+'.json.gz',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Не загрузилась крона '+key);
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if (data.key !== key) throw new Error('Крона не соответствует образцу '+key);
  return data;
}

// Оси принадлежат общему ресурсу формы. Два дерева одного образца читают одну расстановку.
export async function mixedYardCrowns() {
  const axisPlacements = new WeakMap(), samples = new Map();
  const update = await crownStudy('trial',{fragments:{},placements:[]},axisPlacements);
  return {
    update,
    prepare(resource,key) {
      if (!samples.has(key)) {
        const load = loadCrownSample(key).then(sample => {
          for (const [id,list] of Map.groupBy(sample.placements,p=>p.axis))
            axisPlacements.set(resource.skeleton.axes[id],list);
        });
        samples.set(key,load.catch(error => { samples.delete(key); throw error; }));
      }
      return samples.get(key);
    },
  };
}

export async function crownStudy(fixedMode,sample,axisPlacements) {
  const yard = fixedMode === 'trial';
  sample ??= await loadCrownSample('12-0');
  const base = new URL('../assets/crown-study/', import.meta.url);
  const {fragments,placements} = sample;
  let models = [];
  if (!yard) {
    const response = await fetch(new URL('painted-models.json',base));
    if (!response.ok) throw new Error('Не загрузились модели побегов');
    models = await response.json();
  }
  const lightModels = await (await fetch(new URL('painted-light.json?v=maple-palettes',base))).json();
  const buildModels = models => models.map(model => {
    const geometry = new THREE.BufferGeometry();
    for (const [attribute,key,size] of [['position','positions',3],['uv','uv',2],['normal','normal',3]])
      if (model[key]) geometry.setAttribute(attribute,new THREE.Float32BufferAttribute(model[key],size));
    if (model.paintUv) geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(model.paintUv,2));
    if (model.twigSide) geometry.setAttribute('twigSide',new THREE.Float32BufferAttribute(model.twigSide,1));
    geometry.setIndex(model.index);
    if (!model.normal) geometry.computeVertexNormals();
    return geometry;
  });
  const shoots = { painted:buildModels(models), light:buildModels(lightModels) };
  if (!fixedMode) {
    const response = await fetch(new URL('folded.json',base));
    if (!response.ok) throw new Error('Не загрузились складки побега');
    shoots.folded = buildModels(await response.json());
    const cornerResponse = await fetch(new URL('corner.json',base));
    if (!cornerResponse.ok) throw new Error('Не загрузился малополигональный контур побега');
    shoots.corner = buildModels(await cornerResponse.json());
    const tightResponse = await fetch(new URL('tight.json',base));
    if (!tightResponse.ok) throw new Error('Не загрузился плотный контур побега');
    shoots.tight = buildModels(await tightResponse.json());
  }
  const byAxis = Map.groupBy(placements,placement=>placement.axis);
  const clock = { value: 0 };
  const materials = {};
  for (const style of [...Object.keys(fragments),'painted',...(!fixedMode ? ['folded'] : [])]) {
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
  function reuseFoldedSample(shader) {
    const emissiveChunk = '#include <emissivemap_fragment>';
    if (shader.fragmentShader.split(emissiveChunk).length !== 2)
      throw new Error('Не найден одиночный канал свечения побега');
    shader.fragmentShader = shader.fragmentShader.replace(emissiveChunk,
      'totalEmissiveRadiance *= sampledDiffuseColor.rgb;');
    if (shader.fragmentShader.includes(emissiveChunk) ||
        !shader.fragmentShader.includes('totalEmissiveRadiance *= sampledDiffuseColor.rgb;'))
      throw new Error('Не удалось переиспользовать выборку рисунка побега');
  }
  let groupedDepth, groupedBounds, cornerDepth, cornerBounds, tightDepth, tightBounds;
  if (shoots.folded) {
    // Все формы имеют одинаковые индексы. Номер побега выбирает его вершины и рисунок.
    const corners = shoots.folded[0].attributes.position.count;
    const table = {};
    let declarations = 'attribute float shootModel;\n';
    let lookup = '';
    for (const [name,type] of [['position','vec3'],['normal','vec3'],['uv','vec2']]) {
      const field = 'folded_' + name;
      table[field] = {value:Float32Array.from(shoots.folded.flatMap(g=>Array.from(g.attributes[name].array)))};
      declarations += `uniform ${type} ${field}[${corners*shoots.folded.length}];\n`;
      lookup += `${type} ${name} = ${field}[corner];\n`;
    }
    function selectModel(shader) {
      Object.assign(shader.uniforms,table);
      shader.vertexShader = declarations + shader.vertexShader.replace('void main() {',
        `void main() {\nint corner = int(shootModel)*${corners} + gl_VertexID;\n${lookup}`);
    }
    materials.grouped = materials.folded.clone();
    const groupedTexture = materials.grouped.map;
    if (!groupedTexture || groupedTexture !== materials.grouped.emissiveMap)
      throw new Error('Побег должен использовать одну текстуру цвета и свечения');
    const mapSamples = THREE.ShaderChunk.map_fragment.match(/texture2D\s*\(/g) ?? [];
    const emissiveSamples = THREE.ShaderChunk.emissivemap_fragment.match(/texture2D\s*\(/g) ?? [];
    if (mapSamples.length !== 1 || emissiveSamples.length !== 1)
      throw new Error('Изменился ожидаемый рисунок выборок шейдера побега');
    materials.grouped.emissiveMap = null;
    materials.grouped.onBeforeCompile = shader => {
      materials.folded.onBeforeCompile(shader);
      selectModel(shader);
      reuseFoldedSample(shader);
    };
    groupedDepth = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,
      map:materials.folded.map, alphaTest:materials.folded.alphaTest, side:THREE.DoubleSide});
    groupedDepth.onBeforeCompile = shader => {
      materials.folded.onBeforeCompile(shader);
      selectModel(shader);
    };
    const box = new THREE.Box3();
    for (const shape of shoots.folded) {
      shape.computeBoundingBox();
      box.union(shape.boundingBox);
    }
    groupedBounds = box.expandByScalar(.025).getBoundingSphere(new THREE.Sphere());
  }
  if (shoots.corner) {
    for (const [model,geometry] of shoots.corner.entries()) {
      if (geometry.index.count % 3 || geometry.index.count < 24 || geometry.index.count > 36 ||
          geometry.attributes.position.count !== geometry.attributes.uv.count ||
          geometry.attributes.position.count !== geometry.attributes.normal.count)
        throw new Error('Некорректная геометрия малополигонального контура: '+model);
    }
    materials.corner = materials.grouped.clone();
    materials.corner.onBeforeCompile = shader => {
      materials.folded.onBeforeCompile(shader);
      reuseFoldedSample(shader);
    };
    const box = new THREE.Box3();
    for (const shape of shoots.corner) {
      shape.computeBoundingBox();
      box.union(shape.boundingBox);
    }
    cornerBounds = box.expandByScalar(.025).getBoundingSphere(new THREE.Sphere());
    cornerDepth = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,
      map:materials.folded.map, alphaTest:materials.folded.alphaTest, side:THREE.DoubleSide});
    cornerDepth.onBeforeCompile = materials.folded.onBeforeCompile;
  }
  if (shoots.tight) {
    const corners = shoots.tight[0].attributes.position.count;
    const data = new Float32Array(corners * shoots.tight.length * 3 * 4);
    for (const [model,geometry] of shoots.tight.entries()) {
      if (geometry.attributes.position.count !== corners ||
          geometry.index.count !== shoots.tight[0].index.count ||
          geometry.index.array.some((value,i)=>value !== shoots.tight[0].index.array[i]))
        throw new Error('Формы плотного контура имеют разную топологию: '+model);
      for (const [row,name] of ['position','normal','uv'].entries()) {
        const attribute = geometry.attributes[name];
        for (let i=0;i<corners;i++)
          for (let component=0;component<attribute.itemSize;component++)
            data[((model*3+row)*corners+i)*4+component] = attribute.array[i*attribute.itemSize+component];
      }
    }
    const texture = new THREE.DataTexture(data,corners,shoots.tight.length*3,THREE.RGBAFormat,THREE.FloatType);
    texture.needsUpdate = true;
    const table = {tightShapes:{value:texture}};
    const declarations = 'attribute float shootModel;\nuniform highp sampler2D tightShapes;\n';
    const lookup = `
      int row = int(shootModel)*3;
      vec3 position = texelFetch(tightShapes,ivec2(gl_VertexID,row),0).xyz;
      vec3 normal = texelFetch(tightShapes,ivec2(gl_VertexID,row+1),0).xyz;
      vec2 uv = texelFetch(tightShapes,ivec2(gl_VertexID,row+2),0).xy;
    `;
    function selectTightModel(shader) {
      Object.assign(shader.uniforms,table);
      shader.vertexShader = declarations + shader.vertexShader.replace('void main() {',
        `void main() {\n${lookup}`);
    }
    materials.tight = materials.folded.clone();
    materials.tight.onBeforeCompile = shader => {
      materials.folded.onBeforeCompile(shader);
      selectTightModel(shader);
    };
    tightDepth = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,
      map:materials.folded.map, alphaTest:materials.folded.alphaTest, side:THREE.DoubleSide});
    tightDepth.onBeforeCompile = selectTightModel;
    const box = new THREE.Box3();
    for (const shape of shoots.tight) {
      shape.computeBoundingBox();
      box.union(shape.boundingBox);
    }
    tightBounds = box.expandByScalar(.025).getBoundingSphere(new THREE.Sphere());
  }
  const select = document.querySelector('#crown-choice');
  const status = document.querySelector('#crown-count');
  const wood = { value: new THREE.Color(0x898379) };
  let painting = false;
  const barkPaper = { value: null };
  const paperRange = { value: new THREE.Vector2() };
  const grainShader = `uniform sampler2D barkPaper;
    uniform vec2 paperRange;
    float paperMark(vec2 coords) {
      return paperRange.x + paperRange.y * texture2D(barkPaper,coords).r;
    }`;
  const trunkStrength = { value: 0 };
  const trunkShader = grainShader + `
    uniform float trunkStrength;
    uniform vec3 twigColor;
    vec3 trunkSurface(vec3 original, vec2 uv) {
      return mix(original, original * paperMark(uv), trunkStrength);
    }`;
  const dressedTrunks = new WeakSet();
  function dressTrunk(material) {
    if (dressedTrunks.has(material)) return;
    dressedTrunks.add(material);
    const original = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = shader => {
      original(shader);
      Object.assign(shader.uniforms,{twigColor:wood, barkPaper, paperRange, trunkStrength});
      shader.fragmentShader = trunkShader + '\n' + shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = trunkSurface(diffuseColor.rgb, vMapUv);');
    };
    material.customProgramCacheKey = () => key + '-trunkPaper';
    material.needsUpdate = true;
  }
  const barkVariants = new WeakMap();
  function applyBark(limb) {
    if (!painting) { limb.meshes[0].material = limb.skin; return; }
    if (!barkVariants.has(limb.skin)) {
      const [bark,...ends] = limb.skin;
      const tinted = bark.clone();
      tinted.onBeforeCompile = shader => {
        bark.onBeforeCompile(shader);
        Object.assign(shader.uniforms,{twigColor:wood, barkPaper, paperRange, trunkStrength});
        shader.fragmentShader = trunkShader + '\n' + shader.fragmentShader.replace('#include <color_fragment>',
          `#include <color_fragment>
          float grain = dot(diffuseColor.rgb, vec3(.30,.59,.11));
          vec3 branchColor = mix(twigColor * (.65 + 2.0 * grain), diffuseColor.rgb, trunkStrength);
          diffuseColor.rgb = mix(trunkSurface(diffuseColor.rgb,vMapUv), branchColor * paperMark(vMapUv * 2.8), 1.0 - smoothstep(.8,2.0,vBlend));`);
      };
      tinted.customProgramCacheKey = () => bark.customProgramCacheKey() + '-twigPalette';
      bark.addEventListener('dispose',() => tinted.dispose());
      barkVariants.set(limb.skin,[tinted,...ends]);
    }
    limb.meshes[0].material = barkVariants.get(limb.skin);
  }
  if (!fixedMode || yard) {
    const twigSelect = document.querySelector('#twig-palette');
    const leafSelect = document.querySelector('#leaf-palette');
    const compare = document.querySelector('#original-applique');
    const papers = new Map(await Promise.all((yard ? ['facets'] : Array.from(twigSelect.options,option=>option.value)).map(async name => {
      const file = name === 'base' ? 'twig-paper.png' : 'bark-'+name+'.webp';
      const texture = await new THREE.TextureLoader().loadAsync(new URL(file,base).href);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      return [name,texture];
    })));
    const paletteNames = yard ? ['deep-fold'] :
      ['deep-fold','ochre-tip','straw-edge','june','summer','silver','sunlit','dust'];
    const inks = new Map(await Promise.all(paletteNames.flatMap(name=>{
      const sources = ['deep-fold',...(yard ? [] : ['folded'])];
      return sources.map(async source=>{
        const file = name === 'deep-fold' ? source :
          ['june','summer','silver','sunlit','dust'].includes(name) ? source+'-'+name :
          name;
        const texture = await new THREE.TextureLoader().loadAsync(new URL(file+'.webp',base).href);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        texture.channel = source === 'folded' ? 0 : 1;
        return [source+':'+name,texture];
      });
    })));
    materials.trial = materials.painted.clone();
    materials.trial.onBeforeCompile = shader => {
      materials.painted.onBeforeCompile(shader);
      Object.assign(shader.uniforms,{twigColor:wood, barkPaper, paperRange});
      shader.vertexShader = 'attribute float twigSide; varying float vTwigSide; varying vec2 vBarkUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTwigSide = twigSide; vBarkUv = vec2(.04 * twigSide,position.y * 7.0) + instanceMatrix[3].xz;');
      shader.fragmentShader = grainShader + '\nvarying vec2 vBarkUv; uniform vec3 twigColor; varying float vTwigSide;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vTwigSide < 1.5) {
          vec3 woodFace = twigColor * paperMark(vBarkUv) * mix(.62,1.12,smoothstep(-.25,.05,vTwigSide));
          diffuseColor.rgb = woodFace;
          totalEmissiveRadiance = emissive * diffuseColor.rgb;
        }`);
    };
    let comparing = false;
    const showPaint = () => {
      const folded = !yard && (select.value === 'folded' || select.value === 'grouped' || select.value === 'corner' || select.value === 'tight');
      painting = yard || folded || select.value === 'trial';
      if (!yard) document.querySelector('#applique-palettes').hidden = !painting || folded;
      const bark = yard || folded ? 'facets' : comparing ? 'base' : twigSelect.value;
      const leaf = yard ? 'deep-fold' : comparing ? 'green' : leafSelect.value;
      barkPaper.value = papers.get(bark);
      trunkStrength.value = painting && bark === 'facets' ? 1 : 0;
      // Для побегов берём средний цвет прежней коры ветвей; на стволе цвет даёт сама кора.
      wood.value.setHex(bark === 'facets' ? 0x89826a : 0x898379);
      if (bark === 'base') paperRange.value.set(.16,1.68);
      else if (bark === 'facets') paperRange.value.set(.62,.68); // среднее рисунка 0.56 даёт множитель 1
      else paperRange.value.set(.14,2.05);
      const trialTexture = inks.get('deep-fold:'+leaf) ?? inks.get('deep-fold:deep-fold');
      materials.trial.map = materials.trial.emissiveMap = trialTexture;
      if (yard) return;
      const foldedTexture = inks.get('folded:'+leaf) ?? inks.get('folded:deep-fold');
      materials.folded.map = materials.folded.emissiveMap = foldedTexture;
      materials.grouped.map = foldedTexture;
      groupedDepth.map = foldedTexture;
      if (materials.corner) {
        materials.corner.map = foldedTexture;
        cornerDepth.map = foldedTexture;
      }
      if (materials.tight) {
        materials.tight.map = materials.tight.emissiveMap = foldedTexture;
      }
      compare.disabled = twigSelect.value === 'base' && leafSelect.value === 'green';
      compare.textContent = comparing ? 'Вернуть сочетание' : 'Сравнить с образцом';
      const palette = comparing ? 'Образец · Пепельно-серые · Зелень с охрой'
        : twigSelect.selectedOptions[0].text+' · '+leafSelect.selectedOptions[0].text;
      document.querySelector('#shoot-selection').textContent = folded ? 'Бумажные пластины · Тень у черешка' : painting ? palette : select.selectedOptions[0].text;
    };
    if (!yard) {
      for (const control of [twigSelect,leafSelect]) control.onchange = () => { comparing = false; showPaint(); };
      compare.onclick = () => { comparing = !comparing; showPaint(); };
      select.addEventListener('change',showPaint);
    }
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
  function groupedShoots(placements) {
    const group = new THREE.Group();
    if (!placements.length) return group;
    const geometry = shoots.folded[0].clone();
    geometry.boundingSphere = groupedBounds;
    const models = Uint8Array.from(placements,p=>p.model);
    geometry.setAttribute('shootModel',new THREE.InstancedBufferAttribute(models,1));
    const batch = new THREE.InstancedMesh(geometry,materials.grouped,placements.length);
    batch.customDepthMaterial = groupedDepth;
    const matrix = new THREE.Matrix4();
    placements.forEach((p,index)=>batch.setMatrixAt(index,matrix.fromArray(p.matrix)));
    batch.castShadow = batch.receiveShadow = true;
    group.add(batch);
    return group;
  }
  function cornerShoots(placements) {
    const group = new THREE.Group();
    if (!placements.length) return group;
    for (const [model,list] of Map.groupBy(placements,p=>p.model)) {
      const geometry = shoots.corner[model].clone();
      geometry.boundingSphere = cornerBounds;
      const batch = new THREE.InstancedMesh(geometry,materials.corner,list.length);
      batch.customDepthMaterial = cornerDepth;
      const matrix = new THREE.Matrix4();
      list.forEach((p,index)=>batch.setMatrixAt(index,matrix.fromArray(p.matrix)));
      batch.castShadow = batch.receiveShadow = true;
      group.add(batch);
    }
    return group;
  }
  function tightShoots(placements) {
    const group = new THREE.Group();
    if (!placements.length) return group;
    const geometry = shoots.tight[0].clone();
    geometry.boundingSphere = tightBounds;
    const models = Uint8Array.from(placements,p=>p.model);
    geometry.setAttribute('shootModel',new THREE.InstancedBufferAttribute(models,1));
    const batch = new THREE.InstancedMesh(geometry,materials.tight,placements.length);
    batch.customDepthMaterial = tightDepth;
    const matrix = new THREE.Matrix4();
    placements.forEach((p,index)=>batch.setMatrixAt(index,matrix.fromArray(p.matrix)));
    batch.castShadow = batch.receiveShadow = true;
    group.add(batch);
    return group;
  }
  function plantShoots(parts, mode) {
    const placements = parts.flatMap(part=>((yard ? axisPlacements.get(part.axis) : byAxis.get(part.axis.id)) ?? []).filter(p=>p.s>part.from && p.s<=part.to));
    if (mode === 'grouped') return groupedShoots(placements);
    if (mode === 'corner') return cornerShoots(placements);
    if (mode === 'tight') return tightShoots(placements);
    const group = new THREE.Group();
    for(const [model,list] of Map.groupBy(placements,p=>p.model)) {
      const trial = mode === 'trial';
      const batch = new THREE.InstancedMesh(shoots[trial ? 'light' : mode][model],materials[mode] ?? materials.painted,list.length);
      list.forEach((p,index)=>batch.setMatrixAt(index,new THREE.Matrix4().fromArray(p.matrix)));
      batch.castShadow=batch.receiveShadow=true;
      group.add(batch);
    }
    return group;
  }
  function release(art) {
    if (!art) return;
    art.removeFromParent();
    if (art.isGroup) art.children.forEach(batch=>{
      if (batch.material === materials.grouped || batch.material === materials.corner || batch.material === materials.tight) batch.geometry.dispose();
      batch.dispose();
    });
    else art.geometry.dispose();
  }
  return function update(limbs,time,trunk) {
    if (yard && trunk) { for (const material of trunk) dressTrunk(material); }
    else if (trunk) dressTrunk(trunk);
    clock.value = time;
    const mode = fixedMode ?? select.value;
    const seen = new Set();
    let triangles = 0;
    for (const limb of limbs) {
      if (painting || !fixedMode) applyBark(limb);
      const original = limb.meshes[1];
      seen.add(original);
      let entry = live.get(original);
      if (!entry || entry.mode !== mode) {
        release(entry?.art);
        const art = (mode==='trial' || mode==='grouped' || mode==='corner' || mode==='tight' || shoots[mode]) ? plantShoots(limb.parts,mode) : mode==='detail' ? null : new THREE.Mesh(geometry(limb.parts,mode),materials[mode]);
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
    if (!yard && status.dataset.count !== String(triangles)) {
      status.dataset.count = triangles;
      status.textContent = 'Листва · '+triangles.toLocaleString('ru')+' треугольников';
    }
  };
}
