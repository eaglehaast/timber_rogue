export function enterFirstPerson(enter, look, position, yaw, touch, capture, lookDown) {
  enter(position, yaw, touch, capture);
  if (lookDown) look(0, 0.85);
}

export function updateStandView(game, bench, orbit, dt) {
  if (game.active) {
    bench?.tick(dt);
    return;
  }
  orbit(dt);
}

export function updateCleanupVisibility(button, hasFallenWood) {
  button.hidden = !hasFallenWood();
}
