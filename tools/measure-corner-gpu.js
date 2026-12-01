// Запускать через import() в консоли открытой мастерской.
export async function measureCornerGPU({device, operatingSystem} = {}) {
  const result = {
    status: 'running',
    startedAt: new Date().toISOString(),
    environment: {},
    preflight: [],
    passes: [],
  };
  const stand = window.stand;
  const controls = Object.fromEntries(
    ['crown-choice', 'crown-view', 'crown-sample', 'leaf-palette', 'fall-state']
      .map(id => [id, document.getElementById(id)])
  );
  const requireState = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  let wind, windDescriptor, savedChoice, savedView;
  const save = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], {type: 'application/json'});
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = 'maple-corner-gpu-' + result.startedAt.replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const frame = () => new Promise((resolve, reject) => {
    if (document.visibilityState !== 'visible') return reject(new Error('Вкладка скрыта'));
    const timeout = setTimeout(() => reject(new Error('Кадр не пришёл за 3 секунды')), 3000);
    requestAnimationFrame(() => { clearTimeout(timeout); resolve(); });
  });
  const waitFrames = async n => { for (let i = 0; i < n; i++) await frame(); };
  const select = (control, value) => {
    requireState([...control.options].some(option => option.value === value),
      'Не найден вариант ' + value);
    control.value = value;
    control.dispatchEvent(new Event('change', {bubbles: true}));
  };
  const leafMeshes = () => {
    const objects = new Set();
    for (const limb of stand.study.limbs()) {
      limb.group.traverse(object => {
        if (object.isInstancedMesh && object.customDepthMaterial && object.visible)
          objects.add(object);
      });
    }
    return [...objects];
  };
  const describeLeaves = () => leafMeshes().map(object => ({
    instances: object.count,
    vertices: object.geometry.attributes.position.count,
    indices: object.geometry.index.count,
    attributes: Object.keys(object.geometry.attributes),
    colorTexture: object.material.map?.image?.currentSrc || object.material.map?.image?.src || null,
    colorChannel: object.material.map?.channel ?? null,
    emissiveTexture: Boolean(object.material.emissiveMap),
    shadowTexture: object.customDepthMaterial.map?.image?.currentSrc ||
      object.customDepthMaterial.map?.image?.src || null,
    shadowChannel: object.customDepthMaterial.map?.channel ?? null,
  }));
  const snapshot = () => ({
    position: stand.camera.position.toArray(),
    quaternion: stand.camera.quaternion.toArray(),
    viewport: [innerWidth, innerHeight],
    canvas: [stand.renderer.domElement.width, stand.renderer.domElement.height],
  });
  const sameSnapshot = (a, b) => ['position', 'quaternion'].every(key =>
    a[key].every((x, i) => Math.abs(x - b[key][i]) < 0.0001)) &&
    ['viewport', 'canvas'].every(key => a[key].every((x, i) => x === b[key][i]));
  const counterRender = () => {
    const renderer = stand.renderer;
    const autoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    try {
      renderer.info.reset();
      renderer.render(stand.scene, stand.camera);
      return {commands: renderer.info.render.calls, triangles: renderer.info.render.triangles};
    } finally {
      renderer.info.autoReset = autoReset;
    }
  };

  try {
    requireState(device && operatingSystem, 'Укажите устройство и операционную систему');
    requireState(stand && Object.values(controls).every(Boolean), 'Мастерская не загрузилась');
    requireState(controls['crown-sample'].value === '12-0', 'Нужен образец 12-0');
    requireState(controls['leaf-palette'].value === 'dust', 'Нужна палитра dust');
    requireState(controls['fall-state'].textContent === 'Дерево стоит', 'Дерево не стоит');
    requireState(document.visibilityState === 'visible', 'Вкладка скрыта');
    const gl = stand.renderer.getContext();
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    result.environment = {
      device, operatingSystem, userAgent: navigator.userAgent, url: location.href,
      webgl: gl.getParameter(gl.VERSION),
      renderer: gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      timerAvailable: Boolean(timer),
      devicePixelRatio,
      canvasCss: [stand.renderer.domElement.clientWidth, stand.renderer.domElement.clientHeight],
      shadowEnabled: stand.renderer.shadowMap.enabled,
      shadowAutoUpdate: stand.renderer.shadowMap.autoUpdate,
      shadowPolicy: 'статичная карта теней; обновление при смене режима',
      lights: [],
      interval: 'TIME_ELAPSED_EXT вокруг одного renderer.render всей сцены',
      sample: '12-0', palette: 'dust', windTime: 0,
    };
    stand.scene.traverse(object => {
      if (object.isLight) result.environment.lights.push({
        type: object.type, intensity: object.intensity, color: object.color.getHex(),
        position: object.position.toArray(), castShadow: object.castShadow,
      });
    });
    savedChoice = controls['crown-choice'].value;
    savedView = controls['crown-view'].value;
    wind = (await import('../src/wind.js')).wind;
    result.environment.wind = {
      max: wind.max, phase: wind.phase, direction: wind.dir.toArray(),
    };
    windDescriptor = Object.getOwnPropertyDescriptor(wind, 'time');
    requireState(windDescriptor && windDescriptor.configurable, 'Нельзя зафиксировать время ветра');
    Object.defineProperty(wind, 'time', {
      configurable: true, enumerable: true, get: () => 0, set: () => {},
    });

    for (const mode of ['grouped', 'corner']) {
      select(controls['crown-choice'], mode);
      await waitFrames(30);
      const meshes = describeLeaves();
      result.preflight.push({mode, meshes, counts: counterRender()});
      requireState(meshes.length > 0, mode + ': не найдена листва');
    }
    const issues = [];
    for (const {mode, meshes} of result.preflight) {
      for (const mesh of meshes) {
        if (!mesh.colorTexture?.endsWith('/folded-dust.webp'))
          issues.push(mode + ': неправильная текстура');
        if (mesh.colorTexture !== mesh.shadowTexture || mesh.colorChannel !== mesh.shadowChannel)
          issues.push(mode + ': изображение и тень используют разные текстуры');
        if (mesh.colorChannel !== 0 && !mesh.attributes.includes('uv' + mesh.colorChannel))
          issues.push(mode + ': отсутствуют координаты uv' + mesh.colorChannel);
      }
    }
    if (result.preflight[0].meshes[0].emissiveTexture !==
        result.preflight[1].meshes[0].emissiveTexture)
      issues.push('grouped и corner используют разное чтение рисунка для свечения');
    if (stand.renderer.domElement.clientWidth / stand.renderer.domElement.clientHeight < 1.25)
      issues.push('поле рисования уже 1,25:1, расстояния 4 и 20 м не соответствуют названиям');
    if (!timer) issues.push('EXT_disjoint_timer_query_webgl2 недоступен');
    requireState(issues.length === 0, [...new Set(issues)].join('; '));

    const permutations = [
      ['detail', 'grouped', 'corner'], ['detail', 'corner', 'grouped'],
      ['grouped', 'detail', 'corner'], ['grouped', 'corner', 'detail'],
      ['corner', 'detail', 'grouped'], ['corner', 'grouped', 'detail'],
    ];
    const querySample = async () => {
      requireState(document.visibilityState === 'visible', 'Вкладка скрыта');
      const query = gl.createQuery();
      requireState(query, 'Не удалось создать запрос таймера');
      let active = false;
      try {
        gl.getParameter(timer.GPU_DISJOINT_EXT);
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        active = true;
        const counts = counterRender();
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        active = false;
        const deadline = performance.now() + 3000;
        while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
          requireState(document.visibilityState === 'visible', 'Вкладка скрыта');
          if (performance.now() >= deadline) return {discarded: 'unfinished', ...counts};
          await new Promise(resolve => setTimeout(resolve, 16));
        }
        if (gl.getParameter(timer.GPU_DISJOINT_EXT)) return {discarded: 'disjoint', ...counts};
        return {gpuNanoseconds: gl.getQueryParameter(query, gl.QUERY_RESULT), ...counts};
      } finally {
        if (active) gl.endQuery(timer.TIME_ELAPSED_EXT);
        gl.deleteQuery(query);
      }
    };
    for (const view of ['4', '20']) {
      select(controls['crown-view'], view);
      await waitFrames(120);
      const camera = snapshot();
      const actualDistance = Math.hypot(
        camera.position[0], camera.position[1] - 6.7, camera.position[2]
      );
      requireState(Math.abs(actualDistance - Number(view)) < 0.01,
        view + ': фактическое расстояние камеры ' + actualDistance + ' м');
      for (const order of permutations) {
        for (const mode of order) {
          select(controls['crown-choice'], mode);
          await waitFrames(60);
          requireState(sameSnapshot(camera, snapshot()), view + '/' + mode + ': камера изменилась');
          requireState(controls['fall-state'].textContent === 'Дерево стоит', 'Состояние дерева изменилось');
          const pass = {view, order, mode, warmupFrames: 60, camera, raw: []};
          result.passes.push(pass);
          for (let i = 0; i < 10; i++) {
            await frame();
            requireState(sameSnapshot(camera, snapshot()), view + '/' + mode + ': камера изменилась');
            pass.raw.push(await querySample());
          }
        }
      }
    }
    result.status = 'complete';
  } catch (error) {
    result.status = 'error';
    result.error = error.message;
  } finally {
    if (windDescriptor) Object.defineProperty(wind, 'time', windDescriptor);
    if (savedChoice) select(controls['crown-choice'], savedChoice);
    if (savedView) select(controls['crown-view'], savedView);
    result.finishedAt = new Date().toISOString();
    save();
  }
  console.log('Результат сохранён:', result);
  return result;
}
