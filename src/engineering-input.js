export function engineeringStartAction({ working, point, selected, inZone, wood }) {
  if (point && (!working || !selected)) return 'select';
  if (!working) return 'look';
  if (point || inZone) return 'pending';
  return wood ? 'orbit' : 'ignore';
}

export function engineeringDragAction(dx, dy, wood) {
  if (Math.hypot(dx, dy) < 6) return 'pending';
  return wood && Math.abs(dx) > Math.abs(dy) ? 'orbit' : 'tilt';
}
