export function mapleYardOptions(search, mode) {
  const params = new URLSearchParams(search);
  const useMainDefaults = mode === 'game'
    && ['maples', 'planting', 'canopy'].every(name => !params.has(name));
  return {
    maples: params.get('maples') ?? (useMainDefaults ? '30' : null),
    planting: params.get('planting') ?? (useMainDefaults ? 'library' : null),
    canopy: params.get('canopy') ?? (useMainDefaults ? 'grouped' : null),
  };
}
