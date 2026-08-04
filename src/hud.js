// Per-player HUD: portrait, name, health bar (with a lagging "damage taken"
// ghost bar), lives, super meter, score, and combo counter (§3 Commit 25).
//
// Panels sit in the left/right 36px margins of the 256px-wide screen — the
// same margins the boss health bar (main.js) leaves clear at barX=40 — so
// the two never overlap.

import { SCREEN, SUPER, FEEL, CHARACTERS, HUD, SCORE, WORLD_SCALE } from './data.js';

const ACCENT = { 1: '#68c8f0', 2: '#f08030' };

const PANEL_W = 34 * WORLD_SCALE;

// Portraits are hand/AI-authored reference art (cropped 'READY' frames from
// the Kaze/Mongo sprite sheets), not the procedural in-game sprite — loaded
// as real PNGs instead of decoded through gfx.js's string-grid pipeline.
// PORTRAIT_H matches the previous bust-crop height; each portrait's draw
// width is derived from its own natural aspect ratio (portraitDrawW()
// below) rather than a shared constant, since Kage's and Rikki's crops
// aren't the same shape.
const PORTRAIT_H = 18 * WORLD_SCALE;
const FONT_SIZE = 8 * WORLD_SCALE; // canvas text doesn't scale with anything else automatically

function loadPortrait(fileName) {
  const img = new Image();
  img.src = new URL(`./assets/${fileName}`, import.meta.url).href;
  return img;
}

const PORTRAITS = {
  kage: loadPortrait('kage_portrait.png'),
  rikki: loadPortrait('rikki_portrait.png'),
};

// Falls back to a square box before the PNG has decoded (naturalWidth is 0
// for the first frame or two) so the panel frame still has a sane size.
function portraitDrawW(img) {
  if (!img.naturalWidth || !img.naturalHeight) return PORTRAIT_H;
  return Math.round(PORTRAIT_H * (img.naturalWidth / img.naturalHeight));
}

// Ghost bar lags behind real HP, draining toward it slowly so a big hit
// reads as "damage taken" before the bar catches up (classic SoR feel).
// Healing (sushi pickups) snaps the ghost bar up instantly.
const ghostHp = new WeakMap();

function tickGhost(player) {
  let g = ghostHp.get(player);
  if (g === undefined || g < player.hp) g = player.hp;
  else if (g > player.hp) g = Math.max(player.hp, g - HUD.GHOST_DRAIN_PER_FRAME);
  ghostHp.set(player, g);
  return g;
}

// Combo counter (§2.9): hits landed within FEEL.COMBO_CHAIN_WINDOW_FRAMES of
// each other chain. Call registerComboHit() from combat resolution whenever
// a player's attack connects, and tickCombos() once per logic frame.
const comboState = new WeakMap(); // player -> { count, timer }

export function registerComboHit(player) {
  const s = comboState.get(player) || { count: 0, timer: 0 };
  s.count++;
  s.timer = FEEL.COMBO_CHAIN_WINDOW_FRAMES;
  comboState.set(player, s);
}

// The score multiplier a kill should use right now (§3 Commit 30): highest
// combo tier whose threshold the player's current chain has reached.
export function getComboMultiplier(player) {
  const s = comboState.get(player);
  const count = s ? s.count : 0;
  for (const tier of SCORE.COMBO_TIERS) {
    if (count >= tier.count) return tier.multiplier;
  }
  return 1;
}

export function tickCombos(players) {
  for (const p of players) {
    if (!p) continue;
    const s = comboState.get(p);
    if (!s) continue;
    if (s.timer > 0) s.timer--;
    else s.count = 0;
  }
}

// Framed bar with end-caps (§4 Juice/FX polish): a black frame, a squat
// end-cap post at each side taller than the fill track, and a 1px highlight
// on the fill's top edge so it reads as a lit bevel instead of a flat rect.
// x/y/w/h (the bar's own layout) scale with WORLD_SCALE via the caller;
// the 1-2px frame/bevel thicknesses below are deliberately left as literal
// hairlines (pixel-art chrome, not a world-space distance) — same category
// as outlineSilhouette()'s always-1px outline in sprites.js. Revisit
// alongside real art refinement (Step 7), not by blind multiplication.
function drawBar(ctx, x, y, w, h, pct, ghostPct, fillColor, ghostColor) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = '#68686f';
  ctx.fillRect(x - 2, y - 1, 1, h + 2);
  ctx.fillRect(x + w + 1, y - 1, 1, h + 2);
  ctx.fillStyle = '#241018';
  ctx.fillRect(x, y, w, h);
  if (ghostPct > pct) {
    ctx.fillStyle = ghostColor;
    ctx.fillRect(x, y, Math.max(0, w * ghostPct), h);
  }
  const fillW = Math.max(0, w * pct);
  ctx.fillStyle = fillColor;
  ctx.fillRect(x, y, fillW, h);
  if (fillW > 0 && h > 2) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x, y, fillW, 1);
  }
}

function drawPanel(ctx, player, playerNum, panelX) {
  const stats = CHARACTERS[player.charId];
  const accent = ACCENT[playerNum];
  const portrait = PORTRAITS[player.charId];
  const portraitW = portraitDrawW(portrait);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1;
  ctx.strokeRect(panelX - 1, 1, portraitW + 1, PORTRAIT_H + 1);
  // Guard against the PNG not being decoded yet on the very first frame(s).
  if (portrait.complete && portrait.naturalWidth > 0) {
    ctx.drawImage(portrait, panelX, 2 * WORLD_SCALE, portraitW, PORTRAIT_H);
  }
  if (!player.alive) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(panelX, 2 * WORLD_SCALE, portraitW, PORTRAIT_H);
  }

  ctx.font = `${FONT_SIZE}px monospace`;
  ctx.fillStyle = accent;
  ctx.textAlign = 'left';
  ctx.fillText(stats.name.toUpperCase(), panelX, 30 * WORLD_SCALE);

  const ghost = tickGhost(player);
  drawBar(ctx, panelX, 33 * WORLD_SCALE, PANEL_W, 4 * WORLD_SCALE, player.hp / player.maxHp, ghost / player.maxHp, '#d03030', '#f08888');
  drawBar(ctx, panelX, 39 * WORLD_SCALE, PANEL_W, 3 * WORLD_SCALE, player.superMeter / SUPER.METER_MAX, 0, '#f8d848', '#f8d848');

  ctx.fillStyle = '#f4f4f4';
  ctx.fillText(`x${player.lives}  ${player.score}`, panelX, 50 * WORLD_SCALE);

  const combo = comboState.get(player);
  if (combo && combo.count >= 2) {
    ctx.fillStyle = combo.count >= FEEL.COMBO_MULTIPLIER_THRESHOLD ? '#f8d848' : '#f4f4f4';
    ctx.fillText(`${combo.count} HITS`, panelX, 58 * WORLD_SCALE);
  }
}

// Draws both players' panels. Either player may be null (not yet joined).
export function drawHud(ctx, player1, player2) {
  if (player1) drawPanel(ctx, player1, 1, 2 * WORLD_SCALE);
  if (player2) drawPanel(ctx, player2, 2, SCREEN.W - 2 * WORLD_SCALE - PANEL_W);
}
