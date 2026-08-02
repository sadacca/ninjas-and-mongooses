// Keyboard -> per-player action state, with an N-frame input buffer.

const INPUT_BUFFER_FRAMES = 8;

const ACTIONS = ['left', 'right', 'up', 'down', 'attack', 'jump', 'special', 'super', 'start'];

// Each key maps to a *list* of [player, action] targets — Start/Pause is
// bound to Enter for both players (§1.5), so a single keydown needs to
// reach both of them.
const KEY_MAP = {
  // Player 1
  ArrowLeft: [[1, 'left']],
  ArrowRight: [[1, 'right']],
  ArrowUp: [[1, 'up']],
  ArrowDown: [[1, 'down']],
  '.': [[1, 'attack']],
  '/': [[1, 'jump']],
  ',': [[1, 'special']],
  'm': [[1, 'super']],
  // Player 2
  'a': [[2, 'left']],
  'd': [[2, 'right']],
  'w': [[2, 'up']],
  's': [[2, 'down']],
  'f': [[2, 'attack']],
  'g': [[2, 'jump']],
  'r': [[2, 'special']],
  't': [[2, 'super']],
  // Shared
  'Enter': [[1, 'start'], [2, 'start']],
};

function makeActionState() {
  const state = {};
  for (const a of ACTIONS) state[a] = false;
  return state;
}

// down[player][action] = currently held
// buffer[player][action] = frames remaining since last press (for justPressed-with-grace)
const down = { 1: makeActionState(), 2: makeActionState() };
const buffer = { 1: {}, 2: {} };
const pressedThisFrame = { 1: makeActionState(), 2: makeActionState() };

for (const a of ACTIONS) {
  buffer[1][a] = 0;
  buffer[2][a] = 0;
}

function resolveKey(e) {
  // Letter keys arrive lowercase already unless shift is held; normalize.
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return KEY_MAP[key];
}

window.addEventListener('keydown', (e) => {
  const mapped = resolveKey(e);
  if (!mapped) return;
  for (const [player, action] of mapped) {
    if (!down[player][action]) {
      pressedThisFrame[player][action] = true;
      buffer[player][action] = INPUT_BUFFER_FRAMES;
    }
    down[player][action] = true;
  }
  e.preventDefault();
});

window.addEventListener('keyup', (e) => {
  const mapped = resolveKey(e);
  if (!mapped) return;
  for (const [player, action] of mapped) {
    down[player][action] = false;
  }
  e.preventDefault();
});

// Call once per logic frame (60 Hz) to age the input buffer.
export function tickInput() {
  for (const player of [1, 2]) {
    for (const a of ACTIONS) {
      if (buffer[player][a] > 0) buffer[player][a]--;
      pressedThisFrame[player][a] = false;
    }
  }
}

// True while the action is physically held.
export function isDown(player, action) {
  return !!down[player][action];
}

// True only on the exact frame the key transitioned from up to down.
export function justPressed(player, action) {
  return !!pressedThisFrame[player][action];
}

// True if the action was pressed within the last INPUT_BUFFER_FRAMES frames
// and hasn't been consumed yet. Combat code should call consumeBuffered()
// once it acts on the input so it doesn't fire twice.
export function isBuffered(player, action) {
  return buffer[player][action] > 0;
}

export function consumeBuffered(player, action) {
  buffer[player][action] = 0;
}

export function getActionState(player) {
  return down[player];
}
