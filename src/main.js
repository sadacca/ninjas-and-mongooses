// Boot, canvas setup, fixed-timestep game loop.

import { tickInput, getActionState } from './input.js';
import { depthSort } from './entity.js';
import { SCREEN, LOGIC_STEP, MAX_FRAME_TIME, FLOOR } from './data.js';
import { Player } from './player.js';
import { drawSprite } from './gfx.js';

const camera = { x: 0 };

const canvas = document.getElementById('game');
canvas.width = SCREEN.W;
canvas.height = SCREEN.H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let accumulator = 0;
let lastTime = performance.now();

// Rolling FPS measurement based on real render calls per second.
let fpsFrameCount = 0;
let fpsLastSample = performance.now();
let fpsDisplay = 0;

const player1 = new Player('kage', 1, { x: 120, z: 24 });
const entities = [player1];

// Exposed for local debugging/inspection only; not used by game logic.
window.__game = { player1, entities };

function update(dt) {
  // tickInput() ages the buffer and clears justPressed()'s one-frame flag;
  // it must run after entities have had a chance to read this frame's
  // input, not before, or justPressed() would always read false.
  for (const e of entities) e.update(dt);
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

function render() {
  ctx.fillStyle = '#10102a';
  ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);

  // Floor band guide.
  ctx.strokeStyle = '#404058';
  ctx.strokeRect(0, FLOOR.TOP, SCREEN.W, FLOOR.Z_MAX);

  for (const e of depthSort(entities)) {
    const pos = e.screenPos(camera, FLOOR.TOP);
    const flip = e.facing < 0;
    drawSprite(ctx, e.getSprite(), pos.x - e.w / 2, pos.y - e.h, flip);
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
