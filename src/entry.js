import { yardLoading } from './yard-loading.js';
import { mode, PHONE } from './device.js';
import { addBenchArt } from './hud-bench-art.js';
import { performanceMonitor as perf, showPerformancePanel } from './performance.js';
import { loadingProgress, finishLoading } from './loading-progress.js';

if (PHONE && mode !== 'game' && mode !== 'engineering') {
  location.replace('./#stands');
} else {
  document.body.dataset.mode = mode;
  const portrait = mode === 'engineering' && new URLSearchParams(location.search).get('ui') === 'mobile';
  document.body.classList.toggle('portrait-stand', portrait);
  document.body.classList.toggle('touch', PHONE || portrait);
  document.querySelector('#orientation').hidden = !PHONE;
  const loading = document.querySelector('#loading');
  if (mode === 'game') {
    loading.querySelector('.loading-progress').hidden = false;
    await loadingProgress('Готовим игру…', 0);
  }
  const performancePanel = mode === 'game' || mode === 'fly' ? showPerformancePanel() : null;
  const sheet = document.querySelector('#yard-loading');
  const intro = sheet.hidden ? null : yardLoading(sheet);
  try {
    intro?.report(1, 'Готовим инструмент');
    const [hud, three] = await Promise.all([
      perf.measureAsync('hud', async () => {
        const { setupHud } = await import('./hud-layout.js');
        return setupHud();
      }),
      intro && import('three'),
      intro?.illustrate(),
    ]);
    addBenchArt(hud.base);
    if (mode === 'game') await loadingProgress('Собираем двор…', 1);
    if (mode === 'hud') {
      document.title = 'Редактор HUD · Timber Rogue';
      const { startEditor } = await import('./hud-editor.js');
      await startEditor(hud);
    } else if (mode === 'fall') {
      document.title = 'Падение клёна · Timber Rogue';
      loading.firstElementChild.textContent = 'Выращиваем клён…';
      for (const id of Object.keys(hud.base.elements)) hud.apply(hud.base, id);
      const { startFallStand } = await import('./fall-stand.js');
      await startFallStand();
    } else if (mode === 'engineering') {
      document.title = 'Инженерное пиление · Timber Rogue';
      loading.firstElementChild.textContent = 'Готовим стенд…';
      for (const id of Object.keys(hud.base.elements)) hud.apply(hud.base, id);
      if (intro) {
        intro.report(5);
        intro.track(three.DefaultLoadingManager);
      }
      const { startEngineeringStand } = await import('./fall-stand.js');
      await startEngineeringStand(intro);
    } else if (mode === 'wood') {
      document.title = 'Костёр и поленница · Timber Rogue';
      for (const id of ['back', 'help', 'stick', 'touch-saw']) hud.apply(hud.base, id);
      const { startWoodStand } = await import('./wood-stand.js');
      await startWoodStand();
    } else {
      for (const id of Object.keys(hud.base.elements)) hud.apply(hud.base, id);
      if (mode === 'fly') {
        document.title = 'Летающая камера · Timber Rogue';
        Object.assign(document.querySelector('#back'), { href: './stands.html#stands', textContent: '← Стенды' });
        document.querySelector('#scene').setAttribute('aria-label', 'Облёт двора');
      }
      loading.firstElementChild.textContent = 'Загружаем двор…';
      // Модели двора начинают читать рисунки уже при импорте. Последняя группа загрузок
      // может закончиться как до постройки участка, так и после неё.
      const { DefaultLoadingManager: images } = await import('three');
      let loaded = Promise.resolve(), failed;
      images.onStart = () => { loaded = new Promise(resolve => { images.onLoad = resolve; }); };
      images.onError = url => { failed = url; };
      images.onProgress = (_, done, total) => {
        if (mode !== 'game') loading.firstElementChild.textContent = `Загружаем двор · ${done} / ${total}`;
        if (done === total) images.onLoad?.();
      };
      const { startYard } = await perf.measureAsync('modules', () => import('./house-view.js'));
      perf.textureWaitTimedOut = await perf.measureAsync('textures', () => mode === 'game' ? loaded.then(() => false) : new Promise(resolve => {
        const timer = setTimeout(() => resolve(true), 5000);
        loaded.then(() => { clearTimeout(timer); resolve(false); });
      }));
      images.onStart = images.onLoad = images.onError = images.onProgress = undefined;
      if (failed) throw new Error(`Не загрузился рисунок ${failed}`);
      await perf.measureAsync('images', () => Promise.all([...document.querySelectorAll('.hud-art img')].map(img => img.decode())));
      loading.firstElementChild.textContent = 'Готовим первый кадр…';
      if (mode === 'game') await loadingProgress('Готовим первый кадр…', 83);
      await startYard();
      performancePanel.ready();
      if (mode === 'game') {
        await loadingProgress('Двор готов', 100);
        finishLoading();
      }
    }
    loading.hidden = true;
    intro?.finish();
  } catch (error) {
    loading.firstElementChild.textContent = 'Не удалось открыть сцену. ' + error.message;
    throw error;
  } finally {
    intro?.stop();
  }
}
