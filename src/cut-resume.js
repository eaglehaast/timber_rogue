export function findResumableCut(cuts, candidate, basis, snapCos, snapDist) {
  const fresh = basis(candidate);
  for (const cut of cuts) {
    if (cut.pinched) continue;
    const { normal, along } = basis(cut);
    if (
      normal.dot(fresh.normal) > snapCos
      && along.dot(fresh.along) > snapCos
      && Math.abs(candidate.origin.clone().sub(cut.origin).dot(normal)) < snapDist
    ) return cut;
  }
  return candidate;
}
