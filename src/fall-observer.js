export function playerSquashed(screenMode, playing, along, length, side) {
  return screenMode !== 'game' && playing && along > 0 && along < length && Math.abs(side) < 1;
}

export function createFallObserver({ begin, end }) {
  let current = null, deadline = null;
  const pending = new Set(), held = new Set();
  return {
    get active() { return current !== null; },
    get tree() { return current; },
    start(tree) {
      if (current === tree || pending.has(tree) || held.has(tree)) return;
      if (current) {
        pending.add(tree);
        return;
      }
      current = tree;
      deadline = null;
      begin(tree, false);
    },
    hold(tree) {
      if (current !== tree) {
        pending.delete(tree);
        held.add(tree);
        return;
      }
      held.add(tree);
      current = null;
      deadline = null;
      end();
    },
    resume(tree) {
      if (!pending.delete(tree) && !held.delete(tree)) return;
      held.delete(tree);
      if (current === tree) return;
      const switching = current !== null;
      if (current) pending.add(current);
      current = tree;
      deadline = null;
      begin(tree, switching);
    },
    land(tree, now) {
      held.delete(tree);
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
      held.clear();
      if (current) end();
      current = null;
      deadline = null;
    },
  };
}
