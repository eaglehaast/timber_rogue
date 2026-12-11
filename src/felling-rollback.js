import { disposeOwnedGeometry } from './shared-geometry.js';
import { TrunkVoxels } from './trunk.js';

const copy = (value) => {
  if (value?.isVector3 || value?.isQuaternion) return value.clone();
  if (Array.isArray(value)) return value.slice();
  return value;
};

function cutState(cut) {
  return Object.fromEntries(Object.entries(cut).map(([key, value]) => [key, copy(value)]));
}

function treeNodes(tree) {
  return new Set([
    tree.upper,
    tree.voxels.group,
    tree.voxels.lift,
    ...tree.stems.flatMap((stem) => [
      stem.bend,
      stem.crown?.group,
      ...stem.lows.map((low) => low.limb.group),
    ]),
  ].filter(Boolean));
}

export function captureFellingAttempt(tree, cut, held, under) {
  if (cut.tree !== tree || cut.limb || cut.log) {
    throw new Error('captureFellingAttempt: нужен пропил ствола целевого дерева');
  }
  if (tree.voxels !== tree.plain && !(tree.voxels instanceof TrunkVoxels)) {
    throw new Error(`captureFellingAttempt: у дерева ${tree.slot} неожиданная сетка ствола`);
  }
  const fields = [
    'upper', 'standing', 'body', 'sway', 'gap', 'squeeze', 'sec', 'secVersion', 'lean', 'supportInput',
    'mass', 'com', 'weight', 'spin', 'top', 'slide', 'fall', 'done', 'said', 'stumps',
  ];
  const nodes = [...treeNodes(tree)].map((object) => ({
    object,
    parent: object.parent,
    position: object.position.clone(),
    quaternion: object.quaternion.clone(),
    scale: object.scale.clone(),
    visible: object.visible,
  }));
  return {
    tree,
    cut,
    cutState: cutState(cut),
    held,
    under,
    fields: Object.fromEntries(fields.map((key) => [
      key,
      key === 'said' ? { ...tree.said } : copy(tree[key]),
    ])),
    voxels: tree.voxels,
    voxelState: tree.voxels instanceof TrunkVoxels ? tree.voxels.snapshot() : null,
    cuts: tree.cuts.slice(),
    bodies: new Set(tree.world.bodies),
    nodes,
  };
}

export function failedAttemptMatches(checkpoint, tree, cut, kit, held) {
  if (!checkpoint || checkpoint.tree !== tree || checkpoint.cut !== cut || checkpoint.held !== held) return false;
  const saws = kit.filter((item) => item.bar);
  return saws.length > 0 && saws.every((item) => item.stuck || kit.indexOf(item) === held);
}

export function restoreFellingAttempt(checkpoint, uncarve) {
  const { tree } = checkpoint;
  if (tree.voxels !== checkpoint.voxels) {
    if (checkpoint.voxels !== tree.plain || !(tree.voxels instanceof TrunkVoxels)) {
      throw new Error(`restoreFellingAttempt: сетка ствола дерева ${tree.slot} неожиданно заменена`);
    }
    uncarve(tree);
  }
  if (checkpoint.voxels instanceof TrunkVoxels) checkpoint.voxels.restore(checkpoint.voxelState);

  for (const body of [...tree.world.bodies]) {
    if (checkpoint.bodies.has(body)) continue;
    tree.world.remove(body);
    body.object.removeFromParent();
    body.object.traverse((object) => disposeOwnedGeometry(object.geometry));
  }
  Object.assign(tree, checkpoint.fields, {
    voxels: checkpoint.voxels,
    cuts: checkpoint.cuts.slice(),
  });
  tree.stumps = checkpoint.fields.stumps.slice();
  tree.said = { ...checkpoint.fields.said };

  for (const { object, parent, position, quaternion, scale, visible } of checkpoint.nodes) {
    if (object.parent !== parent) {
      if (parent) parent.add(object);
      else object.removeFromParent();
    }
    object.position.copy(position);
    object.quaternion.copy(quaternion);
    object.scale.copy(scale);
    object.visible = visible;
  }
  for (const key of Object.keys(checkpoint.cut)) {
    if (!(key in checkpoint.cutState)) delete checkpoint.cut[key];
  }
  Object.assign(checkpoint.cut, checkpoint.cutState);
  return checkpoint.cut;
}
