// Линейка учитывает доли работы, без прогноза оставшегося времени.
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

export function watchPictures(manager, report) {
  let done = 0, pending = Promise.resolve(), failure;
  let from = 5, to = 12, base = 0;
  // Three начинает новые серии при импортах и постройке двора. Счётчики сквозные.
  manager.onStart = () => { pending = new Promise(resolve => { manager.onLoad = resolve; }); };
  manager.onError = url => { failure = new Error('Не загрузился рисунок ' + url); };
  manager.onProgress = (_, loaded, total) => {
    done = loaded;
    if (to > from) report(from + (to - from) * (done - base) / (total - base));
  };
  return {
    batch(start, end) { base = done; from = start; to = end; },
    async ready() {
      await pending;
      if (failure) throw failure;
    },
    stop() { manager.onStart = manager.onLoad = manager.onError = manager.onProgress = undefined; },
  };
}

// Клёны приходят параллельно, каждый вносит свою долю независимо от порядка.
export function treeProgress(total, report) {
  const parts = new Float64Array(total);
  return (slot, fraction) => {
    parts[slot] = fraction;
    report(parts.reduce((sum, value) => sum + value, 0) / total);
  };
}

export function yardLoading(sheet) {
  const label = sheet.querySelector('span'), percent = sheet.querySelector('output');
  const fill = sheet.querySelector('#wash-fill'), pointer = sheet.querySelector('#wash-pointer');
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let shown = 0, earned = 0, raf = 0, draw, stopped = false;
  // Клавиши ходьбы и пиления слушаются на window, даже при закрытом игровом поле.
  const hold = event => event.stopImmediatePropagation();
  window.addEventListener('keydown', hold, true);

  function paint(value) {
    shown = value;
    percent.textContent = Math.floor(value) + '%';
    fill.setAttribute('width', value * 3.6);
    pointer.setAttribute('transform', 'translate(' + value * 3.6 + ' 0)');
    draw?.(value / 100);
  }
  function advance() {
    raf = 0;
    // Сглаживаем только уже сделанное. При остановке загрузки линейка тоже остановится.
    paint(smooth && earned - shown > .25 ? shown + (earned - shown) * .45 : earned);
    if (shown < earned) raf = requestAnimationFrame(advance);
  }
  function report(value, text) {
    if (stopped) return;
    if (text) label.textContent = text;
    earned = Math.max(earned, value);
    if (!raf && earned > shown) raf = requestAnimationFrame(advance);
  }
  async function stage(value, text) {
    report(value, text);
    await nextFrame();
  }
  return {
    report, stage,
    track(manager) { this.pictures = watchPictures(manager, report); },
    async illustrate() {
      const [art, times] = await Promise.all(['yard', 'wash'].map(async name => {
        const img = new Image();
        img.src = 'assets/loading/' + name + '.webp?v=watercolor-5';
        await img.decode();
        return img;
      }));
      if (stopped) return;
      draw = prepare(sheet.querySelector('canvas'), art, times);
      paint(shown);
      report(3);
    },
    models(total) {
      report(45, 'Загружаем клёны');
      return treeProgress(total, fraction => report(45 + 29 * fraction));
    },
    foliage(done, total) { report(74 + 7 * done / total, 'Распускаем листья'); },
    planted(done, total) { return stage(81 + 8 * done / total, 'Сажаем клёны · ' + done + ' из ' + total); },
    async firstFrame(gl, render) {
      await stage(96, 'Рисуем первый кадр');
      render();
      // render() отправляет команды. Ждём исполнения именно этого кадра на видеокарте.
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) throw new Error('Не удалось подготовить первый кадр');
      gl.flush();
      try {
        report(98);
        let status;
        do {
          await nextFrame();
          status = gl.clientWaitSync(fence, 0, 0);
        } while (status === gl.TIMEOUT_EXPIRED);
        if (status === gl.WAIT_FAILED || gl.isContextLost()) throw new Error('Не удалось вывести первый кадр');
      } finally {
        gl.deleteSync(fence);
      }
    },
    finish() {
      cancelAnimationFrame(raf);
      paint(100);
      label.textContent = 'Двор готов';
      sheet.style.pointerEvents = 'none';
      document.getElementById('desk').inert = false;
      if (smooth) sheet.animate([{ opacity: 1 }, { opacity: 0 }], 220).finished.then(() => sheet.remove());
      else sheet.remove();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      this.pictures?.stop();
      window.removeEventListener('keydown', hold, true);
      draw = undefined;
    },
  };
}

// В wash.webp у каждой точки своё время появления цвета. Чем светлее, тем позже.
function prepare(canvas, art, times) {
  const W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d');
  const clamp = value => Math.min(1, Math.max(0, value));
  function read(image) {
    ctx.drawImage(image, 0, 0, W, H);
    return ctx.getImageData(0, 0, W, H).data;
  }
  // Оттенки карты задают этапы. Интерполяция на стыке травы и пламени даёт светлую кайму.
  ctx.imageSmoothingEnabled = false;
  const clock = read(times), paint = read(art);
  const frame = ctx.createImageData(W, H), ink = frame.data;
  const size = W * H, light = new Uint8Array(size), pencil = new Uint8Array(size);
  const order = new Uint32Array(size), start = new Uint32Array(257);
  // Переводим цвет бумаги оригинала в белый для наложения на фон обложки.
  for (let j = 0; j < paint.length; j += 4) {
    paint[j] *= 1.027;
    paint[j+1] *= 1.092;
    paint[j+2] *= 1.18;
  }
  // Под пламенем видна трава, пока не разгорятся дрова.
  const sparks = [];
  for (let y = 1040; y < 1232; y++) for (let x = 748; x < 924; x++) {
    const j = (y * W + x) * 4;
    if (clock[j] < 237) continue;
    const cover = Math.min(1, (clock[j] - 237) / 10);
    const behind = j - (15 * W + 143) * 4;
    sparks.push(j, Math.max(243, clock[j]), paint[j], paint[j+1], paint[j+2]);
    for (let c = 0; c < 3; c++) paint[j+c] += (paint[behind+c] - paint[j+c]) * cover;
    clock[j] = clock[behind];
  }
  // Группируем точки один раз, чтобы на каждом шаге менять только нужные.
  for (let i = 0, j = 0; i < size; i++, j += 4) {
    light[i] = (paint[j] * 3 + paint[j+1] * 6 + paint[j+2]) / 10;
    start[clock[j] + 1]++;
  }
  for (let k = 1; k < start.length; k++) start[k] += start[k-1];
  const next = start.slice();
  for (let i = 0, j = 0; i < size; i++, j += 4) {
    order[next[clock[j]]++] = i;
    const a = light[i];
    const near = i > 3*W && i < size - 3*W
      ? (light[i-3] + light[i+3] + light[i-3*W] + light[i+3*W] + light[i+W+1] + light[i-W-1]) / 6 : a;
    const line = Math.max(0, near - a) * 1.9 + Math.max(0, 221 - a) * .27;
    pencil[i] = 255 - Math.min(222, line);
    ink[j] = ink[j+1] = ink[j+2] = pencil[i];
    ink[j+3] = 255;
  }
  const blend = u => u * u * (3 - 2 * u);
  let last = 0;
  return fraction => {
    // 256 оттенков карты, переход от карандаша к цвету занимает 12 делений.
    const t = fraction * 267, lo = Math.max(0, Math.floor(last - 12)), hi = Math.min(256, Math.ceil(t));
    for (let k = lo; k < hi; k++) {
      const alpha = blend(clamp((t - k) / 12));
      for (let m = start[k]; m < start[k+1]; m++) {
        const i = order[m], j = i * 4, p = pencil[i] * (1 - alpha);
        for (let c = 0; c < 3; c++) ink[j+c] = p + paint[j+c] * alpha;
      }
    }
    if (t > 242) {
      for (let m = 0; m < sparks.length; m += 5) {
        const j = sparks[m];
        if (t < clock[j] + 12) continue;
        const a = blend(clamp((t - sparks[m+1]) / 12));
        for (let c = 0; c < 3; c++) ink[j+c] = paint[j+c] * (1 - a) + sparks[m+2+c] * a;
      }
    }
    ctx.putImageData(frame, 0, 0);
    last = t;
  };
}
