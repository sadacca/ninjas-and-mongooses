// Boot, canvas setup, fixed-timestep game loop.

import { drawSprite } from './gfx.js';
import { SHURIKEN_TEST } from './sprites.js';
import { tickInput, isDown, getActionState } from './input.js';

const SCREEN_W = 256;
const SCREEN_H = 224;
const LOGIC_HZ = 60;
const LOGIC_STEP = 1 / LOGIC_HZ;
const MAX_FRAME_TIME = 0.25; // clamp huge pauses (tab switch, debugger)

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

function update(dt) {
  tickInput();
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

// Stress test: redraw the cached shuriken sprite many times per frame to
// prove decodeSprite() only pays the pixel-loop cost once (Commit 2).
const STRESS_DRAW_COUNT = 500;

function render() {
  ctx.fillStyle = '#10102a';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  for (let i = 0; i < STRESS_DRAW_COUNT; i++) {
    const x = (i * 37) % SCREEN_W;
    const y = (i * 23) % SCREEN_H;
    drawSprite(ctx, SHURIKEN_TEST, x, y, (i & 1) === 0);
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
