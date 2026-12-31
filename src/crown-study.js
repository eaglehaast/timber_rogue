import * as THREE from 'three';
import { windUniforms, GUST_GLSL } from './wind.js';

export async function loadCrownSample(key) {
  const url = new URL('../assets/crown-study/samples/'+key+'.json.gz',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Не загрузилась крона '+key);
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if (data.key !== key) throw new Error('Крона не соответствует образцу '+key);
  return data;
}

export function crownSiteBounds({ fragments }) {
  const point = new THREE.Vector3();
  return Object.values(fragments).flatMap(cards => cards.filter(card => card.corners).map(({ corners }) => {
    const box = new THREE.Box3();
    for (let i = 0; i < corners.length; i += 3) box.expandByPoint(point.fromArray(corners, i));
    return box;
  }));
}

// Оси принадлежат общему ресурсу формы. Два дерева одного образца читают одну расстановку.
export async function mixedYardCrowns(choice = 'grouped', { lightweight = false, july = false } = {}) {
  const axisPlacements = new WeakMap(), samples = new Map();
  const update = await crownStudy(choice,{fragments:{},placements:[]},axisPlacements,{groupedTree:lightweight,july});
  return {
    grouped: choice === 'grouped' && !lightweight,
    update,
    capture: update.capture,
    fallLeavesTexture: update.fallLeavesTexture,
    prepare(resource,key) {
      if (!samples.has(key)) {
        const load = loadCrownSample(key).then(sample => {
          for (const [id,list] of Map.groupBy(sample.placements,p=>p.axis))
            axisPlacements.set(resource.skeleton.axes[id],list);
          if (lightweight) return crownSiteBounds(sample);
        });
        samples.set(key,load.catch(error => { samples.delete(key); throw error; }));
      }
      return samples.get(key);
    },
  };
}

function groupedSway(shader, flutter) {
  Object.assign(shader.uniforms, windUniforms);
  shader.vertexShader = `
    attribute vec3 bendPivot, bendAxis;
    attribute vec2 swayBase;
    attribute float swayArm, bendWeight;
    ${GUST_GLSL}
    vec3 bendTurn(vec3 v, vec3 axis, float angle) {
      return v * cos(angle) + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - cos(angle));
    }
  ` + shader.vertexShader
    .replace('void main() {', `void main() {
      float bendAngle = bendWeight * gust(swayBase) * windMax / swayArm;`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      objectNormal = bendTurn(objectNormal, bendAxis, bendAngle);`)
    .replace(flutter
      ? 'transformed.x += .025 * uv.y * sin(studyTime*1.5 + position.y + position.z*.6);'
      : '#include <begin_vertex>', flutter
      ? `transformed.x += .025 * uv.y * sin(studyTime*1.5 + position.y + position.z*.6);
      transformed = bendPivot + bendTurn(transformed - bendPivot, bendAxis, bendAngle);`
      : `#include <begin_vertex>
      transformed = bendPivot + bendTurn(transformed - bendPivot, bendAxis, bendAngle);`);
}

export function makeGroupedMaterials(folded, selectModel) {
  const make = far => {
    const material = folded.clone();
    material.onBeforeCompile = shader => {
      folded.onBeforeCompile(shader);
      selectModel(shader);
      if (far) groupedSway(shader, true);
    };
    material.customProgramCacheKey = () => folded.customProgramCacheKey() + (far ? '-grouped-far' : '-grouped-near');
    const depth = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,
      map:folded.map, alphaTest:folded.alphaTest, side:THREE.DoubleSide});
    depth.onBeforeCompile = shader => {
      selectModel(shader);
      if (far) groupedSway(shader, false);
    };
    depth.customProgramCacheKey = () => far ? 'grouped-depth-far' : 'grouped-depth-near';
    return { material, depth };
  };
  return { near: make(false), far: make(true) };
}

export function makeGroupedBatch(sources, geometry, material, depthMaterial) {
  const count = sources.reduce((sum, source) => sum + source.mesh.count, 0);
  if (!count) return null;
  const models = new Uint8Array(count), pivots = new Float32Array(count * 3);
  const axes = new Float32Array(count * 3), bases = new Float32Array(count * 2);
  const arms = new Float32Array(count), weights = new Float32Array(count), matrices = new Float32Array(count * 16);
  let offset = 0;
  const local = new THREE.Matrix4(), sourceParent = new THREE.Matrix4(), neutralParent = new THREE.Matrix4();
  const world = new THREE.Matrix4(), inverse = new THREE.Matrix4();
  const rootInverse = new THREE.Matrix4(), bendLocal = new THREE.Matrix4(), resetPivot = new THREE.Matrix4();
  const pivot = new THREE.Vector3(), point = new THREE.Vector3(), direction = new THREE.Vector3();
  const axis = new THREE.Vector3(windUniforms.windDir.value.y, 0, -windUniforms.windDir.value.x);
  const base = new THREE.Vector3();
  for (const entry of sources) {
    const { mesh } = entry;
    const attribute = mesh.geometry.getAttribute('shootModel');
    if (!attribute || attribute.count < mesh.count) {
      throw new Error('makeGroupedBatch: у grouped-сетки нет модели для каждого побега');
    }
    models.set(attribute.array.subarray(0, mesh.count), offset);
    mesh.updateWorldMatrix(true, false);
    sourceParent.copy(mesh.matrixWorld);
    if (entry.bend) {
      if (!entry.root || !entry.pivot || !(entry.arm > 0)) {
        throw new Error('makeGroupedBatch: сгибу нужны корень, ось и плечо дерева');
      }
      entry.root.updateWorldMatrix(true, false);
      entry.bend.updateWorldMatrix(true, false);
      rootInverse.copy(entry.root.matrixWorld).invert();
      resetPivot.makeTranslation(-entry.pivot.x, -entry.pivot.y, -entry.pivot.z);
      bendLocal.multiplyMatrices(entry.bend.matrix, resetPivot).invert();
      neutralParent.multiplyMatrices(entry.root.matrixWorld, bendLocal).multiply(rootInverse).multiply(mesh.matrixWorld);
      pivot.copy(entry.pivot).applyMatrix4(entry.root.matrixWorld);
      entry.root.getWorldPosition(base);
    } else {
      pivot.set(0, 0, 0);
      base.set(0, 0, 0);
    }
    for (let instance = 0; instance < mesh.count; instance++) {
      local.fromArray(mesh.instanceMatrix.array, instance * 16);
      world.multiplyMatrices(entry.bend ? neutralParent : sourceParent, local);
      matrices.set(world.elements, (offset + instance) * 16);
      if (entry.bend) {
        inverse.copy(world).invert();
        point.copy(pivot).applyMatrix4(inverse);
        direction.copy(axis).transformDirection(inverse);
        const vectorOffset = (offset + instance) * 3, baseOffset = (offset + instance) * 2;
        pivots[vectorOffset] = point.x;
        pivots[vectorOffset + 1] = point.y;
        pivots[vectorOffset + 2] = point.z;
        axes[vectorOffset] = direction.x;
        axes[vectorOffset + 1] = direction.y;
        axes[vectorOffset + 2] = direction.z;
        bases[baseOffset] = base.x;
        bases[baseOffset + 1] = base.z;
        arms[offset + instance] = entry.arm;
        weights[offset + instance] = 1;
      } else {
        arms[offset + instance] = 1;
      }
    }
    offset += mesh.count;
  }
  const merged = geometry.clone();
  merged.setAttribute('shootModel', new THREE.InstancedBufferAttribute(models, 1));
  merged.setAttribute('bendPivot', new THREE.InstancedBufferAttribute(pivots, 3));
  merged.setAttribute('bendAxis', new THREE.InstancedBufferAttribute(axes, 3));
  merged.setAttribute('swayBase', new THREE.InstancedBufferAttribute(bases, 2));
  merged.setAttribute('swayArm', new THREE.InstancedBufferAttribute(arms, 1));
  merged.setAttribute('bendWeight', new THREE.InstancedBufferAttribute(weights, 1));
  const batch = new THREE.InstancedMesh(merged, material, count);
  batch.name = 'maple-far-grouped';
  batch.customDepthMaterial = depthMaterial;
  batch.castShadow = batch.receiveShadow = true;
  batch.instanceMatrix.array.set(matrices);
  batch.instanceMatrix.needsUpdate = true;
  batch.computeBoundingSphere();
  batch.boundingSphere.radius += 2;
  return batch;
}

export async function crownStudy(fixedMode,sample,axisPlacements,{groupedTree = false, july = false} = {}) {
  const yard = Boolean(axisPlacements);
  if (groupedTree && fixedMode !== 'grouped') {
    throw new Error('crownStudy: художественная крона дерева требует grouped');
  }
  sample ??= await loadCrownSample('12-0');
  const base = new URL('../assets/crown-study/', import.meta.url);
  const {fragments,placements} = sample;
  let models = [];
  if (!yard && !groupedTree) {
    const response = await fetch(new URL('painted-models.json',base));
    if (!response.ok) throw new Error('Не загрузились модели побегов');
    models = await response.json();
  }
  const lightModels = (!yard && !groupedTree) || fixedMode === 'trial'
    ? await (await fetch(new URL('painted-light.json?v=maple-palettes',base))).json()
    : [];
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
  if (groupedTree || !fixedMode || fixedMode === 'grouped') {
    const response = await fetch(new URL('folded.json',base));
    if (!response.ok) throw new Error('Не загрузились складки побега');
    shoots.folded = buildModels(await response.json());
  }
  const byAxis = Map.groupBy(placements,placement=>placement.axis);
  const clock = { value: 0 };
  const materials = {};
  const styles = groupedTree ? ['folded'] : [...Object.keys(fragments)];
  if (!groupedTree && (!yard || fixedMode === 'trial')) styles.push('painted');
  if (!groupedTree && (!fixedMode || fixedMode === 'grouped')) styles.push('folded');
  if (!groupedTree && !fixedMode) styles.push('wash-green','wash-dry','wash-green-dry');
  for (const style of styles) {
    const file = groupedTree && style === 'folded' ? 'folded-dust' : style;
    const texture = await new THREE.TextureLoader().loadAsync(new URL(july?'../maple-sprays.png':file+'.webp',base).href);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshLambertMaterial({map:texture, side:THREE.DoubleSide, alphaTest:.36,
      emissiveMap:texture, emissive:0xffffff, emissiveIntensity:style.startsWith('wash') ? .48 : .22});
    material.onBeforeCompile = shader => {
      shader.uniforms.studyTime = clock;
      shader.vertexShader = 'uniform float studyTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.x += .025 * uv.y * sin(studyTime*1.5 + position.y + position.z*.6);');
    };
    materials[style] = material;
  }
  let groupedDepth, farGrouped, groupedBounds;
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
    const grouped = makeGroupedMaterials(materials.folded, selectModel);
    if(july){
      // Тот же размах побега в освещении и в тени, без дополнительных листьев.
      for(const m of [grouped.near.material,grouped.near.depth]){
        const before=m.onBeforeCompile,key=m.customProgramCacheKey();
        m.customProgramCacheKey=()=>key+'/july';
        m.onBeforeCompile=shader=>{
          before(shader);
          shader.vertexShader='varying float patchLight;\n'+shader.vertexShader
            .replace('#include <begin_vertex>',`#include <begin_vertex>
              vec3 center=(modelMatrix*instanceMatrix[3]).xyz;
              float cloud=sin(dot(center,vec3(2.4,1.3,-1.7))) + .6*sin(dot(center,vec3(-1.3,3.8,.9)));
              patchLight=smoothstep(-1.2,1.3,cloud + .055*(center.y-5.));
              transformed.x *= 1.65 + .22*cloud;
              transformed.z *= 1.18;`);
          if(m.isMeshDepthMaterial)return;
          shader.fragmentShader='varying float patchLight;\n'+shader.fragmentShader
            .replace('#include <opaque_fragment>',`
              float v=dot(diffuseColor.rgb,vec3(.27,.63,.1));
              float light=smoothstep(.0,.91,.72*v+.38*patchLight+.025);
              vec3 foliage=mix(vec3(.034,.079,.043),vec3(.52,.59,.14),light*light);
              outgoingLight=mix(outgoingLight*vec3(.70,.89,.76),foliage,.85);
              #include <opaque_fragment>`);
        };
      }
    }
    materials.grouped = grouped.near.material;
    groupedDepth = grouped.near.depth;
    farGrouped = grouped.far;
    const box = new THREE.Box3();
    for (const shape of shoots.folded) {
      shape.computeBoundingBox();
      box.union(shape.boundingBox);
    }
    groupedBounds = box.expandByScalar(.025).getBoundingSphere(new THREE.Sphere());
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
    const leafSelect = document.querySelector('#leaf-palette');
    const paper = await new THREE.TextureLoader().loadAsync(new URL('bark-facets.webp',base).href);
    paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
    paper.anisotropy = 8;
    barkPaper.value = paper;
    paperRange.value.set(.62,.68);
    wood.value.setHex(0x89826a);
    const textures = new Map();
    if (!yard) textures.set('folded',Promise.resolve(materials.folded.map));
    function leafTexture(name) {
      if (!textures.has(name)) {
        const load = new THREE.TextureLoader().loadAsync(new URL(name+'.webp',base).href).then(texture=>{
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 8;
          texture.channel = name.startsWith('deep-fold') ? 1 : 0;
          return texture;
        });
        textures.set(name,load.catch(error=>{ textures.delete(name); throw error; }));
      }
      return textures.get(name);
    }
    if (fixedMode === 'trial' || !fixedMode) {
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
    }

    let request = 0;
    async function showPaint() {
      const current = ++request;
      const mode = fixedMode ?? select.value;
      painting = ['trial','folded','grouped'].includes(mode);
      trunkStrength.value = painting ? 1 : 0;
      const status = document.querySelector('#shoot-selection');
      if (!yard) document.querySelector('#leaf-controls').hidden = !painting;
      if (!painting) { status.textContent = select.selectedOptions[0].text; return; }
      const palette = yard ? (mode === 'trial' ? 'deep-fold' : 'dust') : leafSelect.value;
      const source = mode === 'trial' ? 'deep-fold' : 'folded';
      const file = palette === 'deep-fold' ? source : source+'-'+palette;
      if (!yard) status.textContent = 'Загрузка цвета…';
      const texture = july ? materials.folded.map : await leafTexture(file);
      if (current !== request) return;
      if (materials[mode].map.channel !== texture.channel) materials[mode].needsUpdate = true;
      if (mode === 'grouped' && farGrouped.material.map.channel !== texture.channel) farGrouped.material.needsUpdate = true;
      materials[mode].map = materials[mode].emissiveMap = texture;
      if (mode === 'grouped') {
        groupedDepth.map = farGrouped.depth.map = texture;
        farGrouped.material.map = farGrouped.material.emissiveMap = texture;
      }
      if (!yard) status.textContent = 'Кора · Бумажные пластины';
    }
    if (!yard) {
      const change = () => showPaint().catch(error=>{
        document.querySelector('#shoot-selection').textContent = 'Не удалось загрузить цвет листьев';
        console.error(error);
      });
      select.addEventListener('change',change);
      leafSelect.addEventListener('change',change);
    }
    await showPaint();
  }
  const live = new Map();
  let farBatch = null, farSignature = '';
  function updateFarGrouped(far, scene) {
    const sources = [];
    for (const [original, transform] of far) {
      const art = live.get(original)?.art;
      if (!art) continue;
      art.visible = false;
      for (const mesh of art.children) if (mesh.isInstancedMesh && mesh.count) sources.push({ mesh, ...transform });
    }
    const signature = sources.map(({ mesh }) => `${mesh.uuid}:${mesh.count}`).join('|');
    if (signature !== farSignature) {
      farBatch?.removeFromParent();
      farBatch?.geometry.dispose();
      farBatch?.dispose();
      farBatch = null;
      farSignature = signature;
      if (sources.length) {
        if (!scene) throw new Error('crownStudy: для дальней grouped-кроны нужна сцена');
        farBatch = makeGroupedBatch(sources, shoots.folded[0], farGrouped.material, farGrouped.depth);
        scene.add(farBatch);
      }
    }
    if (farBatch) farBatch.visible = sources.length > 0;
  }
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
  function plantShoots(parts, mode) {
    const placements = parts.flatMap(part=>((yard ? axisPlacements.get(part.axis) : byAxis.get(part.axis.id)) ?? []).filter(p=>p.s>part.from && p.s<=part.to));
    if (mode === 'grouped') return groupedShoots(placements);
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
      if (batch.material === materials.grouped) batch.geometry.dispose();
      batch.dispose();
    });
    else art.geometry.dispose();
  }
  function makeArt(parts, mode) {
    return (mode === 'trial' || mode === 'grouped' || shoots[mode])
      ? plantShoots(parts, mode)
      : mode === 'detail' ? null
        : new THREE.Mesh(geometry(parts, mode.startsWith('wash-') ? 'wash' : mode), materials[mode]);
  }
  update.capture = limb => {
    const mode = fixedMode ?? select.value;
    if (painting || !fixedMode) applyBark(limb);
    for (const [mesh, entry] of live) if (entry.art?.parent === limb.group) {
      release(entry.art);
      live.delete(mesh);
    }
    const art = makeArt(limb.parts, mode);
    if (!art) return null;
    art.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (mesh.isInstancedMesh && mesh.material !== materials.grouped) mesh.geometry = mesh.geometry.clone();
    });
    const leaf = limb.meshes[1];
    if (leaf) leaf.visible = false;
    limb.group.add(art);
    return art;
  };
  function update(limbs,time,trunk,groupedContext) {
    const mode = fixedMode ?? select.value;
    const usesFarGrouped = yard && !groupedTree && mode === 'grouped';
    if (usesFarGrouped && (!groupedContext || !(groupedContext.far instanceof Map))) {
      throw new Error('crownStudy: для дальней grouped-кроны нужна карта источников');
    }
    if (yard && trunk) { for (const material of trunk) dressTrunk(material); }
    else if (trunk) dressTrunk(trunk);
    clock.value = time;
    const seen = new Set();
    let triangles = 0;
    for (const limb of limbs) {
      if (painting || !fixedMode) applyBark(limb);
      const leaf = limb.meshes[1];
      const original = leaf ?? (groupedTree ? limb.meshes[0] : undefined);
      if (!original) throw new Error('crownStudy: у ветви отсутствует сетка листвы');
      seen.add(original);
      let entry = live.get(original);
      if (!entry || entry.mode !== mode) {
        release(entry?.art);
        const art = makeArt(limb.parts, mode);
        if (art) {
          art.castShadow = art.receiveShadow = true;
          limb.group.add(art);
        }
        entry = {art,mode};
        live.set(original,entry);
      }
      if (leaf) leaf.visible = !entry.art;
      if (usesFarGrouped) entry.art.visible = !groupedContext.far.has(original);
      triangles += entry.art?.isGroup ? entry.art.children.reduce((sum,batch)=>sum+batch.count*batch.geometry.index.count/3,0) : (entry.art ?? original).geometry.index.count/3;
    }
    for (const [mesh,entry] of live) if (!seen.has(mesh)) {
      release(entry.art); live.delete(mesh);
    }
    if (usesFarGrouped) updateFarGrouped(groupedContext.far, groupedContext.scene);
    if (!yard && status.dataset.count !== String(triangles)) {
      status.dataset.count = triangles;
      status.textContent = 'Листва · '+triangles.toLocaleString('ru')+' треугольников';
    }
  }
  if (groupedTree) update.fallLeavesTexture = materials.folded.map;
  return update;
}

export function groupedTreeCrown(sample) {
  return crownStudy('grouped',sample,undefined,{groupedTree:true});
}
