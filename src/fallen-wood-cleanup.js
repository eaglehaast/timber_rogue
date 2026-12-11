export const isWoodBody = (body) => Boolean(body.limb || body.limbs?.length || body.logs?.length || body.voxels);

export function eligibleFallenTrees(trees, grasp) {
  return trees.filter((tree) => tree.done && tree.fall && !(tree.standing & ~tree.body)
    && (tree.world.bodies.some(isWoodBody) || grasp?.tree === tree && isWoodBody(grasp.body)));
}

export function harvestFallenTreeBodies(tree, harvestBody, disposeOwnedGeometry) {
  const bodies = tree.world.bodies.filter(isWoodBody);
  for (const body of bodies) {
    tree.world.remove(body);
    harvestBody(tree, body);
    body.object.removeFromParent();
    body.object.traverse((child) => { if (child.isMesh) disposeOwnedGeometry(child.geometry); });
  }
  return bodies.length;
}
