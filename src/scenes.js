// Scene flow: Title -> Character Select -> Gameplay -> (Paused / Stage Clear
// / Game Over) -> Victory (§3 Commit 27). This module owns character-select
// state and every non-gameplay screen's drawing; main.js owns the gameplay
// world itself (camera/stage/entities) and the scene transitions between
// these states, since those are already tightly coupled to its game loop.

import { justPressed } from './input.js';
import { CHARACTERS, WORLD_SCALE } from './data.js';

export const Scene = {
  TITLE: 'title',
  SELECT: 'select',
  GAMEPLAY: 'gameplay',
  PAUSED: 'paused',
  STAGE_CLEAR: 'stageClear',
  GAME_OVER: 'gameOver',
  VICTORY: 'victory',
  ATTRACT: 'attract',
  CREDITS: 'credits',
};

export const CONTINUE_SECONDS = 10;
export const MAX_CONTINUES = 3;
export const STAGE_CLEAR_FRAMES = 180; // 3s pause on the "STAGE CLEAR" banner

// Attract mode and credits (§3 Commit 33).
export const ATTRACT_IDLE_FRAMES = 20 * 60; // 20s idle on the title screen
export const ATTRACT_MAX_FRAMES = 45 * 60; // demo runs at most 45s before returning to title
export const CREDITS_AUTO_ADVANCE_FRAMES = 12 * 60; // auto-return to title after 12s

const CHAR_IDS = Object.keys(CHARACTERS); // ['kage', 'rikki']
const toggleChar = (id) => (id === CHAR_IDS[0] ? CHAR_IDS[1] : CHAR_IDS[0]);

export function createSelectState() {
  return { p1Char: 'kage', p1Locked: false, p2Joined: false, p2Char: 'rikki', p2Locked: false };
}

// Returns true the instant P1 (locked in) presses Start to launch the game.
// P2 is optional here — they may still join mid-stage the way they always
// could (§3 Commit 20) if they skip the select screen entirely.
export function updateSelect(state) {
  if (!state.p1Locked) {
    if (justPressed(1, 'left') || justPressed(1, 'right')) state.p1Char = toggleChar(state.p1Char);
    if (justPressed(1, 'attack') || justPressed(1, 'start')) state.p1Locked = true;
    return false;
  }

  if (!state.p2Joined) {
    if (justPressed(2, 'start')) state.p2Joined = true;
  } else if (!state.p2Locked) {
    if (justPressed(2, 'left') || justPressed(2, 'right')) state.p2Char = toggleChar(state.p2Char);
    if (justPressed(2, 'attack') || justPressed(2, 'start')) state.p2Locked = true;
  }

  return justPressed(1, 'start');
}

// Canvas text doesn't scale with anything else automatically (§4 Phase 5
// Step 4) — every font size in this file is expressed as pt * WORLD_SCALE
// via this helper instead of a bare 'Npx monospace' literal.
function scaledFont(pt, bold = false) {
  return `${bold ? 'bold ' : ''}${pt * WORLD_SCALE}px monospace`;
}

function centeredText(ctx, text, x, y, color, font = scaledFont(8)) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

export function drawTitle(ctx, screenW, screenH, blinkTimer, highScore = 0) {
  centeredText(ctx, 'NINJAS & MONGOOSES', screenW / 2, 70 * WORLD_SCALE, '#68c8f0', scaledFont(12, true));
  centeredText(ctx, 'vs. THE SNAKE ARMY', screenW / 2, 86 * WORLD_SCALE, '#f08030');
  centeredText(ctx, `HIGH SCORE: ${highScore}`, screenW / 2, 110 * WORLD_SCALE, '#f8d848');
  if (blinkTimer < 40) centeredText(ctx, 'PRESS START', screenW / 2, 140 * WORLD_SCALE, '#f4f4f4');
  centeredText(ctx, 'ARROWS/WASD MOVE   ./F ATTACK   //G JUMP', screenW / 2, 180 * WORLD_SCALE, '#9090a8');
  centeredText(ctx, ',/R SPECIAL   M/T SUPER   ENTER START', screenW / 2, 190 * WORLD_SCALE, '#9090a8');
}

function drawCharCard(ctx, x, y, charId, label, locked) {
  const stats = CHARACTERS[charId];
  ctx.strokeStyle = locked ? '#4ca832' : '#68c8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, 60 * WORLD_SCALE, 76 * WORLD_SCALE);
  centeredText(ctx, label, x + 30 * WORLD_SCALE, y + 10 * WORLD_SCALE, '#f4f4f4');
  centeredText(ctx, stats.name.toUpperCase(), x + 30 * WORLD_SCALE, y + 34 * WORLD_SCALE, '#f8d848');
  centeredText(ctx, stats.subtitle.toUpperCase(), x + 30 * WORLD_SCALE, y + 44 * WORLD_SCALE, '#9090a8');
  centeredText(ctx, locked ? 'READY' : '< > TO PICK', x + 30 * WORLD_SCALE, y + 64 * WORLD_SCALE, locked ? '#4ca832' : '#9090a8');
}

export function drawSelect(ctx, screenW, screenH, state) {
  centeredText(ctx, 'CHOOSE YOUR FIGHTER', screenW / 2, 30 * WORLD_SCALE, '#68c8f0', scaledFont(10, true));
  drawCharCard(ctx, screenW / 2 - 68 * WORLD_SCALE, 50 * WORLD_SCALE, state.p1Char, 'P1', state.p1Locked);

  if (state.p2Joined) {
    drawCharCard(ctx, screenW / 2 + 8 * WORLD_SCALE, 50 * WORLD_SCALE, state.p2Char, 'P2', state.p2Locked);
  } else if (state.p1Locked) {
    centeredText(ctx, 'P2: PRESS START TO JOIN', screenW / 2, 150 * WORLD_SCALE, '#9090a8');
  }

  if (state.p1Locked) centeredText(ctx, 'P1 PRESS START TO BEGIN', screenW / 2, 190 * WORLD_SCALE, '#f4f4f4');
}

export function drawPauseOverlay(ctx, screenW, screenH) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'PAUSED', screenW / 2, screenH / 2 - 4 * WORLD_SCALE, '#f4f4f4', scaledFont(12, true));
  centeredText(ctx, 'PRESS START TO RESUME', screenW / 2, screenH / 2 + 12 * WORLD_SCALE, '#9090a8');
}

export function drawStageClear(ctx, screenW, screenH, stageName) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'STAGE CLEAR', screenW / 2, screenH / 2 - 4 * WORLD_SCALE, '#f8d848', scaledFont(12, true));
  centeredText(ctx, stageName.toUpperCase(), screenW / 2, screenH / 2 + 12 * WORLD_SCALE, '#f4f4f4');
}

export function drawGameOver(ctx, screenW, screenH, continuesLeft, secondsLeft) {
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'GAME OVER', screenW / 2, screenH / 2 - 12 * WORLD_SCALE, '#d03030', scaledFont(14, true));
  if (continuesLeft > 0) {
    centeredText(ctx, `CONTINUE? ${secondsLeft}`, screenW / 2, screenH / 2 + 6 * WORLD_SCALE, '#f4f4f4');
    centeredText(ctx, `PRESS START (${continuesLeft} LEFT)`, screenW / 2, screenH / 2 + 18 * WORLD_SCALE, '#9090a8');
  } else {
    centeredText(ctx, 'NO CONTINUES LEFT', screenW / 2, screenH / 2 + 6 * WORLD_SCALE, '#9090a8');
  }
}

export function drawVictory(ctx, screenW, screenH) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'VICTORY!', screenW / 2, screenH / 2 - 4 * WORLD_SCALE, '#f8d848', scaledFont(14, true));
  centeredText(ctx, 'THE SNAKE ARMY IS DEFEATED', screenW / 2, screenH / 2 + 12 * WORLD_SCALE, '#f4f4f4');
  centeredText(ctx, 'PRESS START', screenW / 2, screenH / 2 + 26 * WORLD_SCALE, '#9090a8');
}

// Shown after Victory, before returning to the title screen (§3 Commit 33).
export function drawCredits(ctx, screenW, screenH) {
  ctx.fillStyle = '#10102a';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'NINJAS & MONGOOSES', screenW / 2, 40 * WORLD_SCALE, '#68c8f0', scaledFont(12, true));
  centeredText(ctx, 'vs. THE SNAKE ARMY', screenW / 2, 54 * WORLD_SCALE, '#f08030');

  centeredText(ctx, 'GAME DESIGN & PROGRAMMING', screenW / 2, 90 * WORLD_SCALE, '#f4f4f4');
  centeredText(ctx, 'CLAUDE CODE', screenW / 2, 102 * WORLD_SCALE, '#9090a8');

  centeredText(ctx, 'STARRING', screenW / 2, 126 * WORLD_SCALE, '#f4f4f4');
  centeredText(ctx, 'KAGE THE NINJA', screenW / 2, 138 * WORLD_SCALE, '#68c8f0');
  centeredText(ctx, 'RIKKI THE MONGOOSE', screenW / 2, 150 * WORLD_SCALE, '#f08030');

  centeredText(ctx, 'THANKS FOR PLAYING', screenW / 2, 180 * WORLD_SCALE, '#4ca832');
  centeredText(ctx, 'PRESS START', screenW / 2, 196 * WORLD_SCALE, '#9090a8');
}

// Small watermark so attract mode reads as a demo, not a stuck/broken game.
export function drawDemoLabel(ctx, screenW) {
  centeredText(ctx, 'DEMO PLAY — PRESS ANY KEY', screenW / 2, 12 * WORLD_SCALE, '#f8d848');
}
