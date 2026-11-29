const shared = new WeakSet();

export function shareGeometry(geometry) {
  shared.add(geometry);
  return geometry;
}

export function disposeOwnedGeometry(geometry) {
  if (geometry && !shared.has(geometry)) geometry.dispose();
}
