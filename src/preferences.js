// Первое значение списка используется до первого выбора игрока.
export const recall = (key, list) => {
  try { return list.find((v) => String(v) === localStorage.getItem(key)) ?? list[0]; } catch { return list[0]; }
};
export const keep = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
