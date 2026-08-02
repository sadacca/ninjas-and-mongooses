// Stage data, camera, and parallax scrolling (§3 Commits 21-22, 28).
//
// A Stage is just a width (world px) plus a list of parallax layers, each
// a repeating strip of tiles drawn at a fraction of the camera's speed —
// slower for layers meant to read as "further away". The floor itself
// isn't a layer here: entities already draw at speedMult 1 (full camera
// speed) via Entity.screenPos(), so the floor "layer" is implicit.

import { CAMERA, FLOOR } from './data.js';

export class Stage {
  constructor({ width, name, layers = [] }) {
    this.width = width;
    this.name = name;
    this.layers = layers; // [{ speedMult, tileWidth, drawTile(ctx, screenX, tileIndex) }]
    this.arenaLocked = false; // true while a wave gate holds the camera (Commit 22)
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

// A simple placeholder "Moonlit Rooftops" backdrop used until Commit 22
// builds the real tile-based stage — proves the parallax math reads as
// depth even with flat silhouettes.
export function buildPlaceholderStage(width = 800) {
  return new Stage({
    width,
    name: 'Moonlit Rooftops (placeholder)',
    layers: [
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: 64,
        drawTile(ctx, screenX) {
          ctx.fillStyle = '#1a1a3a';
          ctx.fillRect(screenX, 20, 40, FLOOR.TOP - 20);
          ctx.fillStyle = '#f8d848';
          ctx.fillRect(screenX + 10, 30, 3, 3); // lit window
          ctx.fillRect(screenX + 22, 45, 3, 3);
        },
      },
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: 48,
        drawTile(ctx, screenX) {
          ctx.fillStyle = '#26264a';
          ctx.fillRect(screenX, 60, 32, FLOOR.TOP - 60);
        },
      },
    ],
  });
}
