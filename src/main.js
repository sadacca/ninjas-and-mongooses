// Boot, canvas setup, fixed-timestep game loop.

import { tickInput, isDown, getActionState } from './input.js';
import { Entity, depthSort } from './entity.js';

const SCREEN_W = 256;
const SCREEN_H = 224;
const LOGIC_HZ = 60;
const LOGIC_STEP = 1 / LOGIC_HZ;
const MAX_FRAME_TIME = 0.25; // clamp huge pauses (tab switch, debugger)
const FLOOR_TOP = 120;

const camera = { x: 0 };

const canvas = document.getElementById('game');
canvas.width = SCREEN_W;
canvas.height = SCREEN_H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let accumulator = 0;
let lastTime = performance.now();

// Rolling FPS measurement based on real render calls per second.
let fpsFrameCount = 0;
let fpsLastSample = performance.now();
let fpsDisplay = 0;

// --- Commit 4 debug scene: three boxes at different z, one controllable. ---
const debugBoxes = [
  Object.assign(new Entity({ x: 100, z: 10, w: 16, h: 24 }), { color: '#d03030', label: 'z=10' }),
  Object.assign(new Entity({ x: 120, z: 24, w: 16, h: 24 }), { color: '#4ca832', label: 'z=24' }),
  Object.assign(new Entity({ x: 140, z: 40, w: 16, h: 24 }), { color: '#3050c8', label: 'z=40' }),
];
const controlled = debugBoxes[0]; // P1 arrows: left/right move x, up/down move z

function update(dt) {
  tickInput();

  controlled.vx = 0;
  controlled.vz = 0;
  if (isDown(1, 'left')) controlled.vx = -1.4;
  if (isDown(1, 'right')) controlled.vx = 1.4;
  if (isDown(1, 'up')) controlled.vz = -1.4;
  if (isDown(1, 'down')) controlled.vz = 1.4;

  for (const box of debugBoxes) box.update(dt);
}

const ACTIONS_ORDER = ['left', 'right', 'up', 'down', 'attack', 'jump', 'special', 'super', 'start'];

function renderInputDebug() {
  ctx.font = '8px monospace';
  for (const player of [1, 2]) {
    const state = getActionState(player);
    const active = ACTIONS_ORDER.filter((a) => state[a]);
    ctx.fillStyle = player === 1 ? '#68c8f0' : '#f08030';
    ctx.fillText(`P${player}: ${active.join(',')}`, 4, 20 + player * 10);
  }
}

function render() {
  ctx.fillStyle = '#10102a';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // Floor band guide.
  ctx.strokeStyle = '#404058';
  ctx.strokeRect(0, FLOOR_TOP, SCREEN_W, 48);

  for (const box of depthSort(debugBoxes)) {
    const pos = box.screenPos(camera, FLOOR_TOP);
    ctx.fillStyle = box.color;
    ctx.fillRect(pos.x - box.w / 2, pos.y - box.h, box.w, box.h);
    ctx.fillStyle = '#fff';
    ctx.font = '6px monospace';
    ctx.fillText(box.label, pos.x - box.w / 2, pos.y - box.h - 2);
  }

  ctx.font = '8px monospace';
  ctx.fillStyle = '#00ff00';
  ctx.fillText(`FPS: ${fpsDisplay}`, 4, 10);

  renderInputDebug();
}

function frame(now) {
  requestAnimationFrame(frame);

  let frameTime = (now - lastTime) / 1000;
  lastTime = now;
  if (frameTime > MAX_FRAME_TIME) frameTime = MAX_FRAME_TIME;
  accumulator += frameTime;

  while (accumulator >= LOGIC_STEP) {
    update(LOGIC_STEP);
    accumulator -= LOGIC_STEP;
  }

  render();

  fpsFrameCount++;
  if (now - fpsLastSample >= 1000) {
    fpsDisplay = fpsFrameCount;
    fpsFrameCount = 0;
    fpsLastSample = now;
  }
}

requestAnimationFrame(frame);
