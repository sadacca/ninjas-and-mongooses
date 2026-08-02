// Stage data, camera, and parallax scrolling (§3 Commits 21-22, 28).
//
// A Stage is a width (world px), a list of parallax layers (each a
// repeating strip of 16x16 tiles drawn at a fraction of camera speed), and
// a list of enemy waves gating progress through the stage. The floor
// itself scrolls at full camera speed (§1's screenX = x - camera.x) via
// Entity.screenPos(), same as every entity.

import { CAMERA, FLOOR } from './data.js';
import { drawSprite } from './gfx.js';
import { ROOFTOP_TILE, ROOFTOP_TILE_WINDOW, SKY_TILE, FLOOR_TILE, CRATE, BARREL } from './sprites.js';

const TILE_SIZE = 16;

export class Stage {
  constructor({ width, name, layers = [], waves = [], boss = null, breakables = [] }) {
    this.width = width;
    this.name = name;
    this.layers = layers; // [{ speedMult, tileWidth, drawTile(ctx, screenX, tileIndex) }]
    this.waves = waves;   // [{ at, enemies: [typeId, ...], lock }]
    this.boss = boss;     // { typeId, at, name } — triggered after the last wave (§3 Commit 24)
    // { x, z, dropType, sprite } — spawned fresh every time main.js loads this
    // stage (§3 Commit 27), so a restart/continue/next-stage never carries a
    // stale Breakable over from a previous playthrough.
    this.breakables = breakables;
    this.arenaLocked = false; // true while a wave gate or boss fight holds the camera
    this.lockedCameraX = 0;
  }
}

// Eases the camera toward whichever alive player is furthest along the
// stage (the "leading" player), clamped to the stage bounds. Does nothing
// while an arena lock is in effect.
export function updateCamera(camera, stage, players, screenW) {
  if (stage.arenaLocked) {
    camera.x = stage.lockedCameraX;
    return;
  }

  const alive = players.filter((p) => p && p.alive);
  if (alive.length === 0) return;

  const leadX = Math.max(...alive.map((p) => p.x));
  const maxCameraX = Math.max(0, stage.width - screenW);
  const targetX = Math.max(0, Math.min(maxCameraX, leadX - screenW / 2));

  camera.x += (targetX - camera.x) * CAMERA.LERP;
}

// Locks the camera at its current position (start of an arena fight).
export function lockCamera(stage, camera) {
  stage.arenaLocked = true;
  stage.lockedCameraX = camera.x;
}

export function unlockCamera(stage) {
  stage.arenaLocked = false;
}

export function drawParallaxLayer(ctx, cameraX, layer, screenW, screenH) {
  const offset = cameraX * layer.speedMult;
  const startTile = Math.floor(offset / layer.tileWidth) - 1;
  const endTile = Math.floor((offset + screenW) / layer.tileWidth) + 1;
  for (let i = startTile; i <= endTile; i++) {
    const screenX = i * layer.tileWidth - offset;
    layer.drawTile(ctx, screenX, i, screenH);
  }
}

export function drawStage(ctx, stage, cameraX, screenW, screenH) {
  for (const layer of stage.layers) {
    drawParallaxLayer(ctx, cameraX, layer, screenW, screenH);
  }
}

// --- Stage 1: Moonlit Rooftops (§3 Commit 22) -------------------------------
// 3 scrolling segments separated by 2 locked arena fights, per the design
// doc's stage pattern: `{ at: worldX, enemies: [...], lock: bool }`.

export function buildStage1() {
  return new Stage({
    width: 1200,
    name: 'Moonlit Rooftops',
    layers: [
      // Far sky: stars, barely moves (0.25x camera speed).
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: TILE_SIZE * 4,
        drawTile(ctx, screenX) {
          drawSprite(ctx, SKY_TILE, screenX, 4);
          drawSprite(ctx, SKY_TILE, screenX + TILE_SIZE * 2, 24);
        },
      },
      // Mid rooftops: the skyline silhouette (0.5x camera speed).
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: TILE_SIZE * 3,
        drawTile(ctx, screenX, i) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) {
            const tile = row === 1 && i % 3 === 0 ? ROOFTOP_TILE_WINDOW : ROOFTOP_TILE;
            drawSprite(ctx, tile, screenX, top + row * TILE_SIZE);
          }
        },
      },
      // Floor: full camera speed, tiled rooftop surface the fight happens on.
      {
        speedMult: CAMERA.FLOOR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX) {
          for (let row = 0; row < 4; row++) {
            drawSprite(ctx, FLOOR_TILE, screenX, FLOOR.TOP + row * TILE_SIZE);
          }
        },
      },
    ],
    waves: [
      { at: 220, enemies: ['viperGrunt', 'viperGrunt'], lock: true },
      { at: 600, enemies: ['viperGrunt', 'sidewinder', 'spittingCobra'], lock: true },
      { at: 980, enemies: ['constrictor', 'mambaNinja'], lock: false },
    ],
    boss: { typeId: 'fang', at: 1150, name: 'Fang' },
    breakables: [
      { x: 160, z: 16, dropType: 'sushi', sprite: CRATE },
      { x: 400, z: 32, dropType: 'scroll', sprite: BARREL },
      { x: 750, z: 20, dropType: 'coin', sprite: CRATE },
    ],
  });
}
