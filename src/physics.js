import * as THREE from 'three';
import { VOXEL } from './trunk.js';

// Жёсткий верх опирается на целые колонки около пропила. Их вторые моменты задают сопротивление
// наклону, а момент веса — нагрузку. Это условная локальная модель, не симуляция волокон.

const THIN = 3;               // столько выпиленных кубиков в колонке — тонкий пропил, а не вырез (для косого среза)
// Числа — сырой клён ясенелистный (Acer negundo): справочник Alden, колонка Green. Трение и разрыв
// для этого вида не измерены — это пробные значения из исследования, а не справочник.
export const FRICTION = 0.6;  // трение сырого спила о спил: круче atan(0.6) ≈ 31° верх соскальзывает
export const SLIDING = 0.45;  // а когда уже поехал, трение слабее: сорвавшийся верх разгоняется
// Н: держит колонка 1×1 см вдоль волокон: разрыв ≈40 МПа (не подтверждено), сжатие 16,3 МПа.
const TENSION = 4000;
const CRUSH = 1630;
// Па — то же на квадратный метр: у ветки сечение не из колонок, а из клеток (limbs.js).
export const TENSILE = TENSION / VOXEL ** 2, COMPRESSIVE = CRUSH / VOXEL ** 2;
export const SHEAR = 6.5e6;          // Па: на скалывание вдоль волокон древесина держит в разы слабее
export const E = 6e9;                // Па: модуль упругости вдоль волокон (у твёрдого клёна 10–11 ГПа)
export const SPLIT_MIN = 0.02;       // м: отщеп короче этого — волосяная трещина, её не видно и она ничего не меняет

// Срез ствола по колонкам: все и целые волокна, центр целых. Перерезанный насквозь ствол оседает на самую узкую щель (sink, м),
// у каждой колонки open — сколько её щели осталось после этого.
export function section(voxels) {
  const state = sectionState(voxels);
  if (state.section) return state.section;
  const { n, members, summary } = state;
  const all = [...members.values()];
  const intact = all.filter((f) => !f.gap);
  const sink = intact.length ? 0 : Math.min(...all.map((f) => f.gap)) * VOXEL;
  for (const f of all) f.open = f.gap * VOXEL - sink;
  state.section = {
    n, all, intact, sink,
    x0: summary.intactCount ? summary.intactX / summary.intactCount : 0,
    z0: summary.intactCount ? summary.intactZ / summary.intactCount : 0,
    summary,
  };
  return state.section;
}

export function sectionSummary(voxels) {
  return sectionState(voxels).summary;
}

function sectionState(voxels) {
  const { n, m } = voxels;
  const layer = n * m;
  let state = voxels.sectionState;
  if (!state || state.body !== voxels.body || state.middle !== voxels.middle) {
    const missing = new Uint16Array(layer);
    if (voxels.cutHigh >= 0) {
      for (let j = voxels.cutLow; j <= voxels.cutHigh; j++) {
        for (let col = 0; col < layer; col++) if (!voxels.data[j * layer + col]) missing[col]++;
      }
    }
    state = {
      n, m, body: voxels.body, middle: voxels.middle, low: voxels.cutLow, high: voxels.cutHigh,
      active: voxels.cutHigh >= 0, missing, members: new Map(),
      summary: {
        allCount: 0, allX: 0, allZ: 0, intactCount: 0, intactX: 0, intactZ: 0,
        intactXX: 0, intactXZ: 0, intactZZ: 0, slopeX: 0, slopeY: 0, slopeZ: 0,
      },
      section: null,
    };
    state.summary.fibres = state.members;
    state.add = (col) => {
      const gap = voxels.gap[col], k = Math.floor(col / n), i = col - k * n;
      const f = {
        col, x: voxels.x(i), z: voxels.z(k), gap,
        mid: ((voxels.gapLow[col] + voxels.gapHigh[col] + 1) / 2) * VOXEL,
        normal: voxels.normals.subarray(col * 3, col * 3 + 3),
        slopeNormal: voxels.normals.slice(col * 3, col * 3 + 3),
      };
      state.members.set(col, f);
      state.summary.allCount++;
      state.summary.allX += f.x;
      state.summary.allZ += f.z;
      if (!gap) {
        state.summary.intactCount++;
        state.summary.intactX += f.x;
        state.summary.intactZ += f.z;
        addMoment(state.summary, f, 1);
      } else addSlope(state.summary, f, 1);
    };
    state.remove = (f) => {
      state.summary.allCount--;
      state.summary.allX -= f.x;
      state.summary.allZ -= f.z;
      if (!f.gap) {
        state.summary.intactCount--;
        state.summary.intactX -= f.x;
        state.summary.intactZ -= f.z;
        addMoment(state.summary, f, -1);
      } else addSlope(state.summary, f, -1);
      state.members.delete(f.col);
    };
    state.sync = (col) => {
      const through = voxels.gap[col] > 0 || state.missing[col] === 0;
      const held = state.active && voxels.held(state.middle * layer + col);
      const current = state.members.get(col);
      if ((!through || !held) && current) state.remove(current);
      else if (through && held && !current) state.add(col);
    };
    state.rangeChanged = (oldLow, oldHigh, newLow, newHigh) => {
      const changed = new Set();
      const include = (j) => {
        for (let col = 0; col < layer; col++) {
          if (voxels.data[j * layer + col]) continue;
          if (state.missing[col]++ === 0) changed.add(col);
        }
      };
      if (oldHigh < 0) {
        for (let j = newLow; j <= newHigh; j++) include(j);
      } else {
        for (let j = newLow; j < oldLow; j++) include(j);
        for (let j = oldHigh + 1; j <= newHigh; j++) include(j);
      }
      const oldMiddle = state.middle;
      state.low = newLow;
      state.high = newHigh;
      state.active = true;
      state.middle = voxels.middle;
      if (state.middle !== oldMiddle || oldHigh < 0) {
        for (let col = 0; col < layer; col++) state.sync(col);
      } else {
        for (const col of changed) state.sync(col);
      }
      state.section = null;
    };
    state.fibreCut = (col, oldGap, id) => {
      const current = state.members.get(col);
      if (current) state.remove(current);
      const j = Math.floor(id / layer);
      if (state.active && j >= state.low && j <= state.high) state.missing[col]++;
      state.sync(col);
      state.section = null;
    };
    for (let col = 0; col < layer; col++) state.sync(col);
    voxels.sectionState = state;
  }
  return state;
}

function addSlope(summary, f, sign) {
  if (!f.gap || f.gap > THIN) return;
  const ny = f.slopeNormal[1] < 0 ? -1 : 1;
  summary.slopeX += sign * ny * f.slopeNormal[0];
  summary.slopeY += sign * ny * f.slopeNormal[1];
  summary.slopeZ += sign * ny * f.slopeNormal[2];
}

function addMoment(summary, f, sign) {
  summary.intactXX += sign * f.x * f.x;
  summary.intactXZ += sign * f.x * f.z;
  summary.intactZZ += sign * f.z * f.z;
}

const along = (f, u) => f.x * u.x + f.z * u.z;

// Рез с той стороны, куда клонится дерево: щель над шиной смыкается целиком, когда пропил прошёл такую долю
// пути до падения. Дальше вес лежит на шине.
export const SEAT = 0.9;
// Рез с обратной стороны: перед самым падением верх раскрывает щель на такой угол вокруг недопила.
export const OPEN_TILT = THREE.MathUtils.degToRad(2.5);

// weight — вес в Н, c — место приложения веса с учётом ветра и тяги. После исключения осадки
// центральные вторые моменты опоры связывают наклон с моментом веса. Конечная ширина колонки
// входит в её собственный второй момент; даже одна колонка не превращается в точечную опору.
export function leaning(sec, c, weight, details = true) {
  const stats = sec.summary ?? sectionSummaryFrom(sec);
  if (!stats.allCount) throw new Error('leaning: в срезе нет ни одной колонки');
  if (!(weight > 0) || !Number.isFinite(weight)) throw new Error(`leaning: неверный вес ${weight} Н`);
  const n = stats.intactCount;
  let cx = n ? stats.intactX / n : 0, cz = n ? stats.intactZ / n : 0, contactGap = Infinity;
  if (!n) {
    for (const f of stats.fibres.values()) contactGap = Math.min(contactGap, f.gap);
    let contacts = 0;
    for (const f of stats.fibres.values()) {
      if (f.gap !== contactGap) continue;
      cx += f.x; cz += f.z; contacts++;
    }
    cx /= contacts; cz /= contacts;
  }
  const ex = c.x - cx, ez = c.z - cz, lever = Math.hypot(ex, ez);
  // Только погрешность суммирования координат, не порог игрового наклона.
  const roundoff = Number.EPSILON * stats.allCount * Math.max(Math.abs(c.x), Math.abs(c.z), Math.abs(cx), Math.abs(cz), VOXEL);
  const balanced = lever <= roundoff;
  const u = new THREE.Vector3();
  let load = 0;
  if (n) {
    const own = n * VOXEL ** 2 / 12;
    const xx = stats.intactXX - stats.intactX * cx + own;
    const xz = stats.intactXZ - stats.intactX * cz;
    const zz = stats.intactZZ - stats.intactZ * cz + own;
    const determinant = xx * zz - xz * xz;
    if (!(determinant > 0)) throw new Error(`leaning: вырожденная опора (${xx}, ${xz}, ${zz}), колонок ${n}`);
    const vx = balanced ? 0 : (zz * ex - xz * ez) / determinant;
    const vz = balanced ? 0 : (xx * ez - xz * ex) / determinant;
    if (!balanced) u.set(vx, 0, vz).normalize();
    const edge = VOXEL / 2 * (Math.abs(vx) + Math.abs(vz));
    for (const f of stats.fibres.values()) {
      if (f.gap) continue;
      const bending = vx * (f.x - cx) + vz * (f.z - cz);
      load = Math.max(load,
        weight * (1 / n + bending + edge) / CRUSH,
        -weight * (1 / n + bending - edge) / TENSION);
    }
  } else if (!balanced) {
    // Без связных волокон верх уже сел на спил: опора держит только сжатие.
    u.set(ex, 0, ez).normalize();
    let reach = 0;
    for (const f of stats.fibres.values()) {
      if (f.gap === contactGap) reach = Math.max(reach, (f.x - cx) * u.x + (f.z - cz) * u.z);
    }
    reach += VOXEL / 2 * (Math.abs(u.x) + Math.abs(u.z));
    load = lever / reach;
  }
  const state = { u, lever, load, balanced };
  if (!details) return state;
  if (balanced) return { ...state, front: false, p: 0, tilt: 0 };
  if (!n && load < 1) return { ...state, front: false, p: cx * u.x + cz * u.z, tilt: 0 };
  const cut = sec.all.filter((f) => f.gap);
  const front = cut.length > 0 && cut.reduce((s, f) => s + along(f, u), 0) / cut.length
    > stats.allX / stats.allCount * u.x + stats.allZ / stats.allCount * u.z;
  const hinge = (n ? sec.intact : sec.all.filter(f => f.gap === contactGap)).map((f) => along(f, u));
  if (front) {
    const p = Math.min(...hinge);
    const reach = Math.max(VOXEL, ...cut.map((f) => along(f, u) - p));
    return { ...state, front, p, tilt: (seated(load) * VOXEL) / reach };
  }
  return { ...state, front, p: Math.max(...hinge), tilt: OPEN_TILT * Math.min(1, load) ** 2 };
}

// Прогноз текущего пропила и запуск падения получают один горизонтальный единичный вектор.
export function fallDirection(lean) {
  if (lean.balanced) throw new Error('fallDirection: равновесие не задаёт направления падения');
  const { u } = lean;
  if (!u?.isVector3 || !Number.isFinite(u.lengthSq()) || Math.abs(u.y) > 1e-6 || Math.abs(u.lengthSq() - 1) > 1e-6) {
    throw new Error(`fallDirection: ожидался горизонтальный единичный вектор, получено ${u}`);
  }
  return u.clone();
}

// Насколько верх сел на пропил спереди: 0 — щель как выпилили, 1 — сомкнулась.
const seated = (load) => Math.min(1, load / SEAT);

// Щель (м) над точкой x пропила. Спереди она сужается вся сразу — верх сел на шину; сзади раскрывается
// тем шире, чем дальше от оси. Перерезанный насквозь ствол ещё и осел на sec.sink.
export function kerfGap(sec, lean, x) {
  if (lean.balanced) return Math.max(0, VOXEL - sec.sink);
  const gap = lean.front ? VOXEL * (1 - seated(lean.load)) : VOXEL + lean.tilt * (lean.p - along(x, lean.u));
  return Math.max(0, gap - sec.sink);
}

// Волокна, которые падающее дерево рвёт, а не мнёт: недопил позади его переднего края.
// Отщеп (split, м) тем длиннее, чем шире недопил по ходу падения.
export function torn(sec, lean) {
  if (!sec.intact.length) return { fibres: [], split: 0 };
  const a = sec.intact.map((f) => along(f, lean.u));
  const edge = Math.max(...a), width = edge - Math.min(...a);
  return { fibres: sec.intact.filter((f, i) => a[i] < edge - VOXEL), split: width < SPLIT_MIN ? 0 : Math.min(0.15, width / 2) };
}

// Наклон поверхности, на которой стоит перерезанный верх: средняя нормаль тонких пропилов.
export function slope(sec) {
  if (sec.summary) {
    const { slopeX: x, slopeY: y, slopeZ: z } = sec.summary;
    const flat = Math.hypot(x, z);
    return { tilt: Math.atan2(flat, y), dir: new THREE.Vector3(x / flat, 0, z / flat) };
  }
  const m = new THREE.Vector3();
  for (const f of sec.all) {
    if (!f.gap || f.gap > THIN) continue;
    const sign = f.normal[1] < 0 ? -1 : 1;
    m.x += sign * f.normal[0];
    m.y += sign * f.normal[1];
    m.z += sign * f.normal[2];
  }
  const flat = Math.hypot(m.x, m.z);
  return { tilt: Math.atan2(flat, m.y), dir: new THREE.Vector3(m.x / flat, 0, m.z / flat) };
}

function sectionSummaryFrom(sec) {
  const summary = {
    allCount: sec.all.length, allX: 0, allZ: 0,
    intactCount: sec.intact.length, intactX: 0, intactZ: 0,
    intactXX: 0, intactXZ: 0, intactZZ: 0, fibres: sec.all,
  };
  for (const f of sec.all) {
    summary.allX += f.x;
    summary.allZ += f.z;
    if (!f.gap) {
      summary.intactX += f.x;
      summary.intactZ += f.z;
      addMoment(summary, f, 1);
    }
  }
  return summary;
}
