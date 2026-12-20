export function playerSquashed(screenMode, playing, along, length, side) {
  return screenMode !== 'game' && playing && along > 0 && along < length && Math.abs(side) < 1;
}

export function createFallObserver({ begin, end }) {
  let current = null, deadline = null;
  const pending = new Set();
  return {
    get active() { return current !== null; },
    get tree() { return current; },
    start(tree) {
      if (current === tree || pending.has(tree)) return;
      if (current) {
        pending.add(tree);
        return;
      }
      current = tree;
      deadline = null;
      begin(tree, false);
    },
    land(tree, now) {
      if (current !== tree) {
        pending.delete(tree);
        return;
      }
      if (current === tree) deadline = now + 1000;
    },
    update(now) {
      if (deadline !== null && now >= deadline) {
        deadline = null;
        const next = pending.values().next().value;
        if (next) {
          pending.delete(next);
          current = next;
          begin(next, true);
        } else {
          current = null;
          end();
        }
      }
    },
    clear() {
      pending.clear();
      if (current) end();
      current = null;
      deadline = null;
    },
  };
}
