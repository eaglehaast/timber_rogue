function expect(condition, message) {
  if (!condition) throw new Error(`Этап 10: ${message}`);
}

function sameItems(actual, expected) {
  return actual.length === expected.length && expected.every((item, i) => actual[i] === item);
}

function ticks(game, count) {
  for (let i = 0; i < count; i++) game.tick(performance.now() + i * 20, 0.02);
}

function standTransition(game) {
  expect(!game.active, 'стенд должен начинать с обзора');
  document.querySelector('#fall-saw').click();
  expect(game.active, 'стенд не вошёл в ходьбу');
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f' }));
  expect(!game.active, 'стенд не вернулся к обзору');
  document.querySelector('#fall-saw').click();
  expect(game.active, 'стенд не вернулся к ходьбе');
}

export function checkYard() {
  const game = window.stand.game;
  const button = document.querySelector('#walk');
  const trees = game.probe().trees.slice();
  expect(!game.active && trees.length === 3, 'нужен новый двор с тремя клёнами в облёте');
  const original = trees.map(tree => ({
    tree, wood: tree.voxels, world: tree.world, seed: tree.seed, standing: tree.standing,
    bodies: tree.world.bodies.slice(),
  }));
  button.click();
  expect(game.active, 'двор не вошёл в ходьбу');
  button.click();
  expect(!game.active, 'двор не вернулся в облёт');
  button.click();
  expect(game.active, 'двор не вернулся к ходьбе');
  expect(original.every((state, i) => {
    const tree = game.probe().trees[i];
    return tree === state.tree && tree.voxels === state.wood && tree.world === state.world
      && tree.seed === state.seed && tree.standing === state.standing && sameItems(tree.world.bodies, state.bodies);
  }), 'целые деревья изменились при переходе');

  const tree = trees[1];
  game.enter({ x: tree.base.x + 1.1, z: tree.base.z }, Math.PI / 2, false, false);
  game.look(0, 0.35);
  ticks(game, 1);
  game.press();
  expect(game.probe().saw?.tree === tree && !game.probe().saw.limb, 'пила не наведена на ствол');
  game.press();
  ticks(game, 20);
  game.release();
  expect(tree.cuts.length === 1 && tree.cuts[0].depth > 0, 'пропил не создан');
  const wood = tree.voxels, data = wood.data.slice(), cuts = tree.cuts.slice(), depth = cuts[0].depth;
  button.click();
  expect(!game.active, 'двор не вернулся в облёт после пропила');
  button.click();
  expect(game.active, 'двор не вернулся к ходьбе после пропила');
  expect(game.probe().trees[1] === tree && tree.voxels === wood && sameItems(tree.cuts, cuts)
    && cuts[0].depth === depth && data.every((value, i) => wood.data[i] === value),
  'пропил или древесина изменились при переходе');

  const fallen = trees[0];
  game.enter({ x: fallen.base.x - 1.1, z: fallen.base.z }, -Math.PI / 2, false, false);
  game.look(0, 0.35);
  ticks(game, 1);
  game.press();
  expect(game.probe().saw?.tree === fallen && !game.probe().saw.limb, 'пила не наведена на второй ствол');
  game.press();
  for (let i = 0; i < 500 && !fallen.fall && !game.probe().saw?.chewed; i++) ticks(game, 1);
  game.release();
  if (!fallen.fall && game.probe().saw?.chewed) {
    game.press();
    for (let i = 0; i < 500 && !fallen.fall; i++) ticks(game, 1);
    game.release();
  }
  expect(fallen.fall, 'дерево не начало падать');
  for (let i = 0; i < 1200 && !fallen.done && !fallen.fall.motion.waiting; i++) ticks(game, 1);
  expect(fallen.done, 'дерево не достигло земли');
  const fallenWorld = fallen.world, fall = fallen.fall, upper = fallen.upper;
  const fallenWood = fallen.voxels, fallenData = fallenWood.data.slice();
  const bodies = fallenWorld.bodies.slice();
  const poses = bodies.map(body => ({
    position: body.position.clone(), rotation: body.quaternion.clone(), parent: body.object.parent,
    limb: body.limb, limbs: body.limbs?.slice(), cards: body.limb?.cards.slice(),
    parts: body.limb?.parts.slice(), capsules: body.capsules.slice(),
  }));
  const grouped = bodies.find(body => body.limbs?.length);
  const detached = bodies.filter(body => body.limb);
  expect(grouped && detached.length > 0 && detached.every(body =>
    body.object.children.includes(body.limb.group) && body.capsules.every(capsule => capsule.src.limb === body.limb)),
  'нет ожидаемых связей поваленного дерева и отделённых ветвей');
  button.click();
  expect(!game.active, 'двор не вернулся в облёт после падения');
  button.click();
  expect(game.active, 'двор не вернулся к ходьбе после падения');
  expect(game.probe().trees[0] === fallen && fallen.done && fallen.world === fallenWorld
    && fallen.fall === fall && fallen.upper === upper && fallen.voxels === fallenWood
    && fallenData.every((value, i) => fallenWood.data[i] === value)
    && sameItems(fallenWorld.bodies, bodies) && bodies.every((body, i) => {
      const state = poses[i];
      return body.position.equals(state.position) && body.quaternion.equals(state.rotation)
        && body.object.parent === state.parent && body.limb === state.limb
        && sameItems(body.capsules, state.capsules)
        && (!state.limbs || sameItems(body.limbs, state.limbs))
        && (!state.limb || (body.object.children.includes(state.limb.group)
          && sameItems(state.limb.cards, state.cards) && sameItems(state.limb.parts, state.parts)
          && body.capsules.every(capsule => capsule.src.limb === state.limb)));
    }), 'поваленное дерево, отделённые ветви или их связи изменились при переходе');
  return {
    intactTrees: trees.length, cutDepth: depth, voxelCount: data.length,
    fallenBodies: bodies.length, fallenLimbs: grouped.limbs.length,
    detachedBranches: detached.length, fallenVoxels: fallenData.length, fallAngle: fall.angle,
  };
}

let yardSupportState = null;
let yardTickTime = 0;

function yardTicks(game, count) {
  let time = Math.max(performance.now(), yardTickTime);
  for (let i = 0; i < count; i++) {
    time += 20;
    game.tick(time, 0.02);
    yardTickTime = time;
  }
}

function lookAtTree(game, target, pitch) {
  const { player } = game.probe();
  const dx = target.base.x - player.pos.x, dz = target.base.z - player.pos.z;
  const yaw = Math.atan2(-dx, -dz);
  game.look(player.yaw - yaw, player.pitch - pitch);
}

export async function beginYardSupport() {
  const game = window.stand.game;
  const { blow } = await import('/src/wind.js');
  const trees = game.probe().trees;
  expect(!yardSupportState && !game.active && trees.length === 30,
    'нужен новый двор с 30 клёнами в облёте');
  const tree = trees[5], neighbor = trees[1];
  const walkButton = document.querySelector('#walk');
  blow(0.7, 0, 0);
  walkButton.click();
  expect(game.active, 'двор не вошёл в ходьбу');

  game.touchWalk(-3.394584, 14.521787);
  expect(Math.hypot(game.probe().player.pos.x - tree.base.x,
    game.probe().player.pos.z - tree.base.z) < 0.6, 'маршрут не привёл к пятому дереву');
  lookAtTree(game, tree, -0.35);
  yardTicks(game, 1);
  game.press();
  expect(game.probe().saw?.tree === tree && !game.probe().saw.limb,
    'длинная пила не наведена на пятый ствол');
  game.press();
  let firstCutSteps = 0;
  for (; firstCutSteps < 400 && !game.probe().saw?.chewed && !tree.fall; firstCutSteps++) yardTicks(game, 1);
  game.release();
  expect(!tree.fall && game.probe().saw?.chewed && tree.cuts[0]?.depth > 0,
    'не воспроизведено зажатие первой пилы');

  document.querySelector('#slot-short').click();
  expect(game.probe().held === 1, 'короткая пила не выбрана');
  game.enter({ x: tree.base.x, z: tree.base.z - 1.08 }, Math.PI, false, false);
  game.touchWalk(0, 0.35);
  lookAtTree(game, tree, -0.54);
  yardTicks(game, 1);
  game.press();
  expect(game.probe().saw?.tree === tree && !game.probe().saw.limb,
    'короткая пила не наведена на пятый ствол');
  game.press();
  let stepsToFall = 0;
  for (; stepsToFall < 100 && !tree.fall; stepsToFall++) yardTicks(game, 1);
  game.release();
  expect(tree.fall, 'короткая пила не начала валку');
  let stepsToSupport = 0;
  for (; stepsToSupport < 1500 && !tree.fall.motion.waiting && !tree.done; stepsToSupport++) yardTicks(game, 1);
  const fall = tree.fall, motion = fall.motion, support = motion.support;
  expect(motion.waiting && support.tree === neighbor && support.limb,
    'клён не завис на ветви соседнего дерева');

  yardSupportState = {
    game, tree, neighbor, walkButton, fall, motion, support, firstCutSteps, stepsToFall, stepsToSupport,
  };
  return {
    firstCutDepth: tree.cuts[0].depth, firstCutSteps, stepsToFall, stepsToSupport,
    supportTree: neighbor.slot, supportAxis: support.axis.id,
  };
}

export function transitionAndReleaseYardSupport() {
  const state = yardSupportState;
  expect(state, 'сначала запусти beginYardSupport() на свежем дворе');
  const { game, tree, neighbor, walkButton, fall, motion, support } = state;
  const angle = fall.angle, position = tree.upper.position.clone(), rotation = tree.upper.quaternion.clone();
  const replans = fall.replans;
  walkButton.click();
  expect(!game.active && game.probe().trees[5] === tree && motion.support === support,
    'облёт не сохранил обычный двор и его опору');
  walkButton.click();
  expect(game.active && game.probe().trees[5] === tree && motion.waiting && motion.support === support
    && support.tree === neighbor && fall.angle === angle
    && tree.upper.position.equals(position) && tree.upper.quaternion.equals(rotation),
  'ходьба не восстановила опору или позу');
  yardTicks(game, 250);
  expect(motion.waiting && motion.support === support && fall.angle === angle && fall.replans === replans,
    'опора перестала удерживать после перехода');

  game.enter({ x: neighbor.base.x + 1.1, z: neighbor.base.z }, Math.PI / 2, false, false);
  lookAtTree(game, neighbor, -0.35);
  game.touchWalk(0, 0.35);
  ticks(game, 1);
  game.press();
  expect(game.probe().saw?.tree === neighbor && !game.probe().saw.limb,
    'короткая пила не наведена на дерево-опору');
  game.press();
  let releaseSteps = 0;
  for (; releaseSteps < 200 && motion.waiting && motion.support === support; releaseSteps++) yardTicks(game, 1);
  const releaseAngle = fall.angle, releaseCutDepth = neighbor.cuts.at(-1)?.depth;
  game.release();
  expect((!motion.waiting || motion.support !== support) && releaseCutDepth > 0,
    'пропил дерева-опоры не освободил падающий клён');
  state.replans = replans;
  state.releaseSteps = releaseSteps;
  state.releaseAngle = releaseAngle;
  state.releaseCutDepth = releaseCutDepth;
  return { releaseSteps, releaseCutDepth, releaseAngle, supportTree: neighbor.slot, supportAxis: support.axis.id };
}

export function finishYardSupportRelease() {
  const state = yardSupportState;
  expect(state?.releaseAngle !== undefined, 'сначала выполни переход и пропил дерева-опоры');
  const { game, tree, neighbor, fall, motion, support, releaseAngle } = state;
  let stepsAfterRelease = 0;
  for (; stepsAfterRelease < 200 && !tree.done && !motion.waiting; stepsAfterRelease++) yardTicks(game, 1);
  expect(fall.angle > releaseAngle && motion.waiting && motion.support !== support,
    'после освобождения клён не продолжил падение и не нашёл новую опору');
  const result = {
    supportTree: neighbor.slot, originalAxis: support.axis.id, replans: state.replans,
    releaseCutDepth: state.releaseCutDepth, releaseSteps: state.releaseSteps, releaseAngle,
    angleAfterRelease: fall.angle, replacementAxis: motion.support.axis.id, stepsAfterRelease,
  };
  yardSupportState = null;
  return result;
}

export function checkSupport() {
  const game = window.stand.game;
  const [tree, neighbor] = game.probe().trees;
  expect(!game.active && neighbor && !tree.fall, 'нужен новый стенд с опорой');
  document.querySelector('#fell-tree').click();
  let steps = 0;
  while (steps < 500 && !tree.fall?.motion.waiting && !tree.done) {
    ticks(game, 1);
    steps++;
  }
  const fall = tree.fall, motion = fall?.motion, support = motion?.support;
  expect(motion?.waiting && support.tree === neighbor && support.limb, 'клён не завис на древесине соседа');
  const angle = fall.angle, position = tree.upper.position.clone(), rotation = tree.upper.quaternion.clone();
  standTransition(game);
  expect(game.probe().trees[0] === tree && tree.fall === fall && fall.motion === motion
    && motion.waiting && motion.support === support && support.tree === neighbor
    && fall.angle === angle && tree.upper.position.equals(position) && tree.upper.quaternion.equals(rotation),
  'опора или поза изменились при переходе');
  const replans = fall.replans;
  ticks(game, 250);
  expect(motion.waiting && motion.support === support && fall.angle === angle && fall.replans === replans,
    'опора перестала удерживать после перехода');
  return { stepsToSupport: steps, angle, axis: support.axis.id, supportTree: neighbor.slot, replans };
}

export function checkFallenAndBranch() {
  const game = window.stand.game, tree = game.probe().trees[0];
  expect(!game.active && tree.world.bodies.length === 0 && !tree.fall, 'нужен новый стенд кроны');
  document.querySelector('#crown-cut').click();
  expect(tree.world.bodies.length === 1, 'ветвь не отделилась');
  const world = tree.world, body = world.bodies[0], limb = body.limb;
  const cards = limb.cards.slice(), parts = limb.parts.slice(), capsules = body.capsules.slice();
  const position = body.position.clone(), rotation = body.quaternion.clone();
  expect(body.object.children.includes(limb.group) && capsules.every(capsule => capsule.src.limb === limb),
    'нет связи отделённой древесины с телом');
  standTransition(game);
  expect(game.probe().trees[0] === tree && tree.world === world && world.bodies.includes(body)
    && body.limb === limb && body.object.children.includes(limb.group)
    && body.position.equals(position) && body.quaternion.equals(rotation)
    && sameItems(limb.cards, cards) && sameItems(limb.parts, parts)
    && sameItems(body.capsules, capsules) && capsules.every(capsule => capsule.src.limb === limb),
  'отделённая ветвь или её связи изменились при переходе');

  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f' }));
  expect(!game.active, 'стенд не вернулся к обзору перед валкой');
  document.querySelector('#fell-tree').click();
  let steps = 0;
  while (steps < 1200 && !tree.done) {
    ticks(game, 1);
    steps++;
  }
  const fall = tree.fall, upper = tree.upper, wood = tree.voxels, data = wood.data.slice();
  const bodies = world.bodies.slice();
  const poses = bodies.map(item => ({
    position: item.position.clone(), rotation: item.quaternion.clone(), parent: item.object.parent,
    limb: item.limb, limbs: item.limbs?.slice(),
  }));
  const grouped = bodies.find(item => item.limbs?.length);
  expect(tree.done && grouped, 'ствол с ветвями не лёг на землю');
  standTransition(game);
  expect(game.probe().trees[0] === tree && tree.done && tree.fall === fall && tree.upper === upper
    && tree.voxels === wood && data.every((value, i) => wood.data[i] === value)
    && sameItems(world.bodies, bodies) && bodies.every((item, i) => {
      const state = poses[i];
      return item.position.equals(state.position) && item.quaternion.equals(state.rotation)
        && item.object.parent === state.parent && item.limb === state.limb
        && (!state.limbs || sameItems(item.limbs, state.limbs));
    }), 'поваленное дерево или его части изменились при переходе');
  return {
    branchParts: parts.length, branchCards: cards.length, branchCapsules: capsules.length,
    stepsToLand: steps, fallenBodies: bodies.length, fallenLimbs: grouped.limbs.length,
    fallenVoxels: data.length,
  };
}
