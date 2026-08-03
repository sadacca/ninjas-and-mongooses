// On-screen touch controls for mobile playtesting. Wires the buttons in
// #touch-controls (index.html) to input.js through setTouchInput() — same
// down/justPressed/isBuffered path a keyboard or gamepad feeds, so Player 1
// plays identically whether the input came from a finger or a key. CSS shows
// the overlay only on coarse-pointer (touchscreen) devices; on desktop these
// elements exist but stay display:none, and this module simply does nothing.
// Player 2 has no touch controls — local co-op on one phone isn't practical
// to hold, and keyboard/gamepad remain available for a second player.

import { setTouchInput } from './input.js';

const PLAYER = 1;

function bind(el) {
  const action = el.dataset.action;
  if (!action) return;

  // A button can be pressed by more than one pointer in quick succession
  // (finger lift racing a new touch) — track how many are currently down so
  // we only release the action once the last one lets go.
  const activePointers = new Set();

  const press = (e) => {
    e.preventDefault();
    activePointers.add(e.pointerId);
    el.setPointerCapture(e.pointerId);
    el.classList.add('touch-active');
    setTouchInput(PLAYER, action, true);
  };

  const release = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size > 0) return;
    el.classList.remove('touch-active');
    setTouchInput(PLAYER, action, false);
  };

  el.addEventListener('pointerdown', press);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
}

const controls = document.getElementById('touch-controls');
if (controls) {
  for (const el of controls.querySelectorAll('[data-action]')) bind(el);
}
