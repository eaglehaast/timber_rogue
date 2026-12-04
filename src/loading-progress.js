import { mode } from './device.js';

let active = mode === 'game';
let value = 0;

export async function loadingProgress(message, percent) {
  if (!active) return;
  if (!Number.isFinite(percent) || percent < value || percent > 100) {
    throw new Error(`Неверный ход загрузки: ${percent}, было ${value}`);
  }
  value = percent;
  const loading = document.querySelector('#loading');
  loading.firstElementChild.textContent = message;
  const progress = loading.querySelector('progress');
  progress.value = percent;
  loading.querySelector('output').textContent = `${Math.floor(percent)}%`;
  await new Promise(resolve => setTimeout(resolve, 0));
}

export function finishLoading() {
  active = false;
}
