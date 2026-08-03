// Keyboard/gamepad -> per-player action state, with an N-frame input buffer.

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

// Two input sources (keyboard events, polled gamepad state) both feed the
// same per-player/action truth table; `down` is always their OR, recomputed
// on every change (§3 Commit 27). `buffer`/`pressedThisFrame` key off that
// combined edge, so a combo doesn't care which device pressed the button.
const keyboardDown = { 1: makeActionState(), 2: makeActionState() };
const gamepadDown = { 1: makeActionState(), 2: makeActionState() };
// Synthetic is a third source, driven by attract.js's demo bot (§3 Commit 33)
// instead of a real device — same edge-detected path as keyboard/gamepad so
// the bot's presses behave identically to a real player's.
const syntheticDown = { 1: makeActionState(), 2: makeActionState() };
// Touch is a fourth source, driven by the on-screen buttons in touch.js for
// mobile playtesting — player 1 only (§ mobile touch controls).
const touchDown = { 1: makeActionState(), 2: makeActionState() };
const down = { 1: makeActionState(), 2: makeActionState() };
const buffer = { 1: {}, 2: {} };
const pressedThisFrame = { 1: makeActionState(), 2: makeActionState() };

for (const a of ACTIONS) {
  buffer[1][a] = 0;
  buffer[2][a] = 0;
}

function setInputState(sourceTable, player, action, isDownNow) {
  const before = down[player][action];
  sourceTable[player][action] = isDownNow;
  const after = keyboardDown[player][action] || gamepadDown[player][action] || syntheticDown[player][action] || touchDown[player][action];
  down[player][action] = after;
  if (after && !before) {
    pressedThisFrame[player][action] = true;
    buffer[player][action] = INPUT_BUFFER_FRAMES;
    return true; // rising edge
  }
  return false;
}

// True for the one frame a *real* device (keyboard/gamepad) pressed
// something — never set by setSynthetic(), so attract.js's demo bot can't
// accidentally "press a key" and skip its own demo (§3 Commit 33). Used for
// the title screen's idle timer and to let a real player interrupt the demo.
let realInputThisFrame = false;
export function hasRealInputThisFrame() {
  return realInputThisFrame;
}

// Drives a player's input as if a device pressed it — attract.js's demo bot
// uses this so it can steer a real Player through the exact same code path
// (justPressed/isBuffered semantics included) a real device would.
export function setSynthetic(player, action, isDownNow) {
  setInputState(syntheticDown, player, action, isDownNow);
}

// Drives a player's input from an on-screen touch button (touch.js). Counts
// as real input (unlike setSynthetic) so it wakes the title screen from its
// idle timer and interrupts the attract-mode demo same as a keypress would.
export function setTouchInput(player, action, isDownNow) {
  if (setInputState(touchDown, player, action, isDownNow)) realInputThisFrame = true;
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
    if (setInputState(keyboardDown, player, action, true)) realInputThisFrame = true;
  }
  e.preventDefault();
});

window.addEventListener('keyup', (e) => {
  const mapped = resolveKey(e);
  if (!mapped) return;
  for (const [player, action] of mapped) setInputState(keyboardDown, player, action, false);
  e.preventDefault();
});

// --- Gamepad support (§3 Commit 27) ------------------------------------------
// Standard gamepad mapping: A=jump, B=attack, X=special, Y=super, dpad or
// left stick for movement, Start/Menu to start/pause. Gamepad 0 -> player 1,
// gamepad 1 -> player 2. Optional: no-ops entirely if nothing is connected.
const GAMEPAD_BUTTON_MAP = {
  0: 'jump',
  1: 'attack',
  2: 'special',
  3: 'super',
  9: 'start',
};
const GAMEPAD_AXIS_DEADZONE = 0.35;

function buttonPressed(pad, index) {
  const b = pad.buttons[index];
  return !!b && (typeof b === 'object' ? b.pressed : b === 1);
}

// Call once per rendered frame (gamepad state is only meaningful polled,
// there's no event for it) — main.js does this before the fixed-timestep
// loop so its results are visible to that frame's logic steps.
export function pollGamepads() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (let i = 0; i < 2; i++) {
    const player = i + 1;
    const pad = pads[i];
    if (!pad) {
      for (const a of ACTIONS) if (gamepadDown[player][a]) setInputState(gamepadDown, player, a, false);
      continue;
    }
    for (const [btnIndex, action] of Object.entries(GAMEPAD_BUTTON_MAP)) {
      if (setInputState(gamepadDown, player, action, buttonPressed(pad, btnIndex))) realInputThisFrame = true;
    }
    const axisX = pad.axes[0] || 0;
    const axisY = pad.axes[1] || 0;
    if (setInputState(gamepadDown, player, 'left', buttonPressed(pad, 14) || axisX < -GAMEPAD_AXIS_DEADZONE)) realInputThisFrame = true;
    if (setInputState(gamepadDown, player, 'right', buttonPressed(pad, 15) || axisX > GAMEPAD_AXIS_DEADZONE)) realInputThisFrame = true;
    if (setInputState(gamepadDown, player, 'up', buttonPressed(pad, 12) || axisY < -GAMEPAD_AXIS_DEADZONE)) realInputThisFrame = true;
    if (setInputState(gamepadDown, player, 'down', buttonPressed(pad, 13) || axisY > GAMEPAD_AXIS_DEADZONE)) realInputThisFrame = true;
  }
}

// Call once per logic frame (60 Hz) to age the input buffer.
export function tickInput() {
  for (const player of [1, 2]) {
    for (const a of ACTIONS) {
      if (buffer[player][a] > 0) buffer[player][a]--;
      pressedThisFrame[player][a] = false;
    }
  }
  realInputThisFrame = false;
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
