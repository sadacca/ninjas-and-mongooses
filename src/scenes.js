// Scene flow: Title -> Character Select -> Gameplay -> (Paused / Stage Clear
// / Game Over) -> Victory (§3 Commit 27). This module owns character-select
// state and every non-gameplay screen's drawing; main.js owns the gameplay
// world itself (camera/stage/entities) and the scene transitions between
// these states, since those are already tightly coupled to its game loop.

import { justPressed } from './input.js';
import { CHARACTERS } from './data.js';

export const Scene = {
  TITLE: 'title',
  SELECT: 'select',
  GAMEPLAY: 'gameplay',
  PAUSED: 'paused',
  STAGE_CLEAR: 'stageClear',
  GAME_OVER: 'gameOver',
  VICTORY: 'victory',
};

export const CONTINUE_SECONDS = 10;
export const MAX_CONTINUES = 3;
export const STAGE_CLEAR_FRAMES = 180; // 3s pause on the "STAGE CLEAR" banner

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

function centeredText(ctx, text, x, y, color, font = '8px monospace') {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

export function drawTitle(ctx, screenW, screenH, blinkTimer, highScore = 0) {
  centeredText(ctx, 'NINJAS & MONGOOSES', screenW / 2, 70, '#68c8f0', 'bold 12px monospace');
  centeredText(ctx, 'vs. THE SNAKE ARMY', screenW / 2, 86, '#f08030');
  centeredText(ctx, `HIGH SCORE: ${highScore}`, screenW / 2, 110, '#f8d848');
  if (blinkTimer < 40) centeredText(ctx, 'PRESS START', screenW / 2, 140, '#f4f4f4');
  centeredText(ctx, 'ARROWS/WASD MOVE   ./F ATTACK   //G JUMP', screenW / 2, 180, '#9090a8');
  centeredText(ctx, ',/R SPECIAL   M/T SUPER   ENTER START', screenW / 2, 190, '#9090a8');
}

function drawCharCard(ctx, x, y, charId, label, locked) {
  const stats = CHARACTERS[charId];
  ctx.strokeStyle = locked ? '#4ca832' : '#68c8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, 60, 76);
  centeredText(ctx, label, x + 30, y + 10, '#f4f4f4');
  centeredText(ctx, stats.name.toUpperCase(), x + 30, y + 34, '#f8d848');
  centeredText(ctx, stats.subtitle.toUpperCase(), x + 30, y + 44, '#9090a8');
  centeredText(ctx, locked ? 'READY' : '< > TO PICK', x + 30, y + 64, locked ? '#4ca832' : '#9090a8');
}

export function drawSelect(ctx, screenW, screenH, state) {
  centeredText(ctx, 'CHOOSE YOUR FIGHTER', screenW / 2, 30, '#68c8f0', 'bold 10px monospace');
  drawCharCard(ctx, screenW / 2 - 68, 50, state.p1Char, 'P1', state.p1Locked);

  if (state.p2Joined) {
    drawCharCard(ctx, screenW / 2 + 8, 50, state.p2Char, 'P2', state.p2Locked);
  } else if (state.p1Locked) {
    centeredText(ctx, 'P2: PRESS START TO JOIN', screenW / 2, 150, '#9090a8');
  }

  if (state.p1Locked) centeredText(ctx, 'P1 PRESS START TO BEGIN', screenW / 2, 190, '#f4f4f4');
}

export function drawPauseOverlay(ctx, screenW, screenH) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'PAUSED', screenW / 2, screenH / 2 - 4, '#f4f4f4', 'bold 12px monospace');
  centeredText(ctx, 'PRESS START TO RESUME', screenW / 2, screenH / 2 + 12, '#9090a8');
}

export function drawStageClear(ctx, screenW, screenH, stageName) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'STAGE CLEAR', screenW / 2, screenH / 2 - 4, '#f8d848', 'bold 12px monospace');
  centeredText(ctx, stageName.toUpperCase(), screenW / 2, screenH / 2 + 12, '#f4f4f4');
}

export function drawGameOver(ctx, screenW, screenH, continuesLeft, secondsLeft) {
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'GAME OVER', screenW / 2, screenH / 2 - 12, '#d03030', 'bold 14px monospace');
  if (continuesLeft > 0) {
    centeredText(ctx, `CONTINUE? ${secondsLeft}`, screenW / 2, screenH / 2 + 6, '#f4f4f4');
    centeredText(ctx, `PRESS START (${continuesLeft} LEFT)`, screenW / 2, screenH / 2 + 18, '#9090a8');
  } else {
    centeredText(ctx, 'NO CONTINUES LEFT', screenW / 2, screenH / 2 + 6, '#9090a8');
  }
}

export function drawVictory(ctx, screenW, screenH) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, screenW, screenH);
  centeredText(ctx, 'VICTORY!', screenW / 2, screenH / 2 - 4, '#f8d848', 'bold 14px monospace');
  centeredText(ctx, 'THE SNAKE ARMY IS DEFEATED', screenW / 2, screenH / 2 + 12, '#f4f4f4');
  centeredText(ctx, 'PRESS START', screenW / 2, screenH / 2 + 26, '#9090a8');
}
