// Stage data, camera, and parallax scrolling (§3 Commits 21-22, 28).
//
// A Stage is a width (world px), a list of parallax layers (each a
// repeating strip of 16x16 tiles drawn at a fraction of camera speed), and
// a list of enemy waves gating progress through the stage. The floor
// itself scrolls at full camera speed (§1's screenX = x - camera.x) via
// Entity.screenPos(), same as every entity.

import { CAMERA, FLOOR, WORLD_SCALE } from './data.js';
import { drawSprite } from './gfx.js';
import {
  ROOFTOP_TILE, ROOFTOP_TILE_WINDOW, ROOFTOP_CHIMNEY_TILE, ROOFTOP_ANTENNA_TILE, ROOFTOP_LAUNDRY_TILE,
  SKY_TILE, FLOOR_TILE, FLOOR_TILE_CRACKED, CRATE, BARREL,
  DUSK_SKY_TILE, BAMBOO_STALK_TILE, BAMBOO_LANTERN_TILE, FOREST_FLOOR_TILE, FOREST_FLOOR_MOSS_TILE,
  TEMPLE_WALL_TILE, TEMPLE_TORCH_TILE, TEMPLE_PILLAR_TILE, TEMPLE_PILLAR_CARVED_TILE,
  TEMPLE_FLOOR_TILE, TEMPLE_FLOOR_CRACKED_TILE,
  LAVA_GLOW_TILE, FORTRESS_WALL_TILE, FORTRESS_SPIKE_TILE, FORTRESS_FLOOR_TILE, FORTRESS_FLOOR_GLOW_TILE,
} from './sprites.js';

// Matches every stage tile sprite's 16x16 canvas (sprites.js) — must move
// together with sprite-canvas scaling (§4 Phase 5 Step 5), same coupling
// as entity.js's Breakable/Pickup defaults.
const TILE_SIZE = 16 * WORLD_SCALE;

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
    width: 1200 * WORLD_SCALE,
    name: 'Moonlit Rooftops',
    layers: [
      // Far sky: stars, barely moves (0.25x camera speed).
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: TILE_SIZE * 4,
        drawTile(ctx, screenX) {
          drawSprite(ctx, SKY_TILE, screenX, 4 * WORLD_SCALE);
          drawSprite(ctx, SKY_TILE, screenX + TILE_SIZE * 2, 24 * WORLD_SCALE);
        },
      },
      // Mid rooftops: the skyline silhouette (0.5x camera speed). Chimneys/
      // antennae/a laundry line break up the repeat instead of a uniform
      // ROOFTOP_TILE grid (§4 Environment art pass).
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: TILE_SIZE * 3,
        drawTile(ctx, screenX, i) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) {
            let tile = ROOFTOP_TILE;
            if (row === 0 && i % 5 === 2) tile = ROOFTOP_CHIMNEY_TILE;
            else if (row === 0 && i % 7 === 4) tile = ROOFTOP_ANTENNA_TILE;
            else if (row === 1 && i % 3 === 0) tile = ROOFTOP_TILE_WINDOW;
            else if (row === 2 && i % 4 === 1) tile = ROOFTOP_LAUNDRY_TILE;
            drawSprite(ctx, tile, screenX, top + row * TILE_SIZE);
          }
        },
      },
      // Floor: full camera speed, tiled rooftop surface the fight happens
      // on. A cracked variant scatters in so it doesn't read as a debug
      // grid (§4).
      {
        speedMult: CAMERA.FLOOR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX, i) {
          for (let row = 0; row < 4; row++) {
            const tile = (i + row) % 6 === 0 ? FLOOR_TILE_CRACKED : FLOOR_TILE;
            drawSprite(ctx, tile, screenX, FLOOR.TOP + row * TILE_SIZE);
          }
        },
      },
    ],
    waves: [
      { at: 220 * WORLD_SCALE, enemies: ['viperGrunt', 'viperGrunt'], lock: true },
      { at: 600 * WORLD_SCALE, enemies: ['viperGrunt', 'sidewinder', 'spittingCobra'], lock: true },
      { at: 980 * WORLD_SCALE, enemies: ['constrictor', 'mambaNinja'], lock: false },
    ],
    boss: { typeId: 'fang', at: 1150 * WORLD_SCALE, name: 'Fang' },
    breakables: [
      { x: 160 * WORLD_SCALE, z: 16 * WORLD_SCALE, dropType: 'sushi', sprite: CRATE },
      { x: 400 * WORLD_SCALE, z: 32 * WORLD_SCALE, dropType: 'scroll', sprite: BARREL },
      { x: 750 * WORLD_SCALE, z: 20 * WORLD_SCALE, dropType: 'coin', sprite: CRATE },
    ],
  });
}

// --- Stage 2: Bamboo Forest (§3 Commit 28) ----------------------------------
// Difficulty ramps by enemy mix, not HP (per §3's instruction): more
// Sidewinders/Cobras than Stage 1, and everything appears together by the
// final wave.

export function buildStage2() {
  return new Stage({
    width: 1200 * WORLD_SCALE,
    name: 'Bamboo Forest',
    layers: [
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX) {
          drawSprite(ctx, DUSK_SKY_TILE, screenX, 0);
        },
      },
      // A lantern hangs in occasionally instead of a uniform stalk repeat (§4).
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: TILE_SIZE * 2,
        drawTile(ctx, screenX, i) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) {
            const tile = row === 0 && i % 4 === 2 ? BAMBOO_LANTERN_TILE : BAMBOO_STALK_TILE;
            drawSprite(ctx, tile, screenX, top + row * TILE_SIZE);
          }
        },
      },
      // Moss patches scatter into the floor repeat (§4).
      {
        speedMult: CAMERA.FLOOR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX, i) {
          for (let row = 0; row < 4; row++) {
            const tile = (i + row) % 5 === 0 ? FOREST_FLOOR_MOSS_TILE : FOREST_FLOOR_TILE;
            drawSprite(ctx, tile, screenX, FLOOR.TOP + row * TILE_SIZE);
          }
        },
      },
    ],
    waves: [
      { at: 220 * WORLD_SCALE, enemies: ['sidewinder', 'sidewinder'], lock: true },
      { at: 600 * WORLD_SCALE, enemies: ['viperGrunt', 'spittingCobra', 'spittingCobra'], lock: true },
      { at: 980 * WORLD_SCALE, enemies: ['constrictor', 'mambaNinja', 'sidewinder'], lock: false },
    ],
    boss: { typeId: 'twinVipers', at: 1150 * WORLD_SCALE, name: 'Twin Vipers' },
    breakables: [
      { x: 180 * WORLD_SCALE, z: 30 * WORLD_SCALE, dropType: 'sushi', sprite: CRATE },
      { x: 420 * WORLD_SCALE, z: 12 * WORLD_SCALE, dropType: 'scroll', sprite: BARREL },
      { x: 760 * WORLD_SCALE, z: 36 * WORLD_SCALE, dropType: 'coin', sprite: CRATE },
    ],
  });
}

// --- Stage 3: Serpent Temple (§3 Commit 28) ---------------------------------
// Torch-lit stone interior. Denser, more mixed waves than Stage 2 — up to
// SPAWN.MAX_ACTIVE (4) types at once by the final wave.

export function buildStage3() {
  return new Stage({
    width: 1200 * WORLD_SCALE,
    name: 'Serpent Temple',
    layers: [
      // A large lit torch scatters into the wall repeat (§4).
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX, i) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) {
            const tile = row === 1 && i % 6 === 3 ? TEMPLE_TORCH_TILE : TEMPLE_WALL_TILE;
            drawSprite(ctx, tile, screenX, top + row * TILE_SIZE);
          }
        },
      },
      // Alternates plain/carved pillars instead of one column stamped
      // identically at every spacing (§4).
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: TILE_SIZE * 4,
        drawTile(ctx, screenX, i) {
          const tile = i % 2 === 0 ? TEMPLE_PILLAR_CARVED_TILE : TEMPLE_PILLAR_TILE;
          drawSprite(ctx, tile, screenX, FLOOR.TOP - TILE_SIZE * 3);
        },
      },
      // Cracked flagstones scatter into the floor repeat (§4).
      {
        speedMult: CAMERA.FLOOR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX, i) {
          for (let row = 0; row < 4; row++) {
            const tile = (i + row) % 7 === 0 ? TEMPLE_FLOOR_CRACKED_TILE : TEMPLE_FLOOR_TILE;
            drawSprite(ctx, tile, screenX, FLOOR.TOP + row * TILE_SIZE);
          }
        },
      },
    ],
    waves: [
      { at: 220 * WORLD_SCALE, enemies: ['mambaNinja', 'mambaNinja'], lock: true },
      { at: 600 * WORLD_SCALE, enemies: ['constrictor', 'constrictor'], lock: true },
      { at: 980 * WORLD_SCALE, enemies: ['spittingCobra', 'mambaNinja', 'sidewinder'], lock: false },
    ],
    boss: { typeId: 'nagaPriestess', at: 1150 * WORLD_SCALE, name: 'Naga Priestess' },
    breakables: [
      { x: 200 * WORLD_SCALE, z: 20 * WORLD_SCALE, dropType: 'sushi', sprite: BARREL },
      { x: 440 * WORLD_SCALE, z: 34 * WORLD_SCALE, dropType: 'scroll', sprite: CRATE },
      { x: 780 * WORLD_SCALE, z: 14 * WORLD_SCALE, dropType: 'coin', sprite: BARREL },
    ],
  });
}

// --- Stage 4: The Coil Fortress (§3 Commit 28) ------------------------------
// Red/black, lava glow — the final approach. Every Snake Army type shows up
// before General Ouroboros.

export function buildStage4() {
  return new Stage({
    width: 1200 * WORLD_SCALE,
    name: 'The Coil Fortress',
    layers: [
      {
        speedMult: CAMERA.FAR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) drawSprite(ctx, LAVA_GLOW_TILE, screenX, top + row * TILE_SIZE);
        },
      },
      // A hanging spiked chain scatters into the wall repeat (§4).
      {
        speedMult: CAMERA.MID_LAYER_SPEED,
        tileWidth: TILE_SIZE * 3,
        drawTile(ctx, screenX, i) {
          const top = FLOOR.TOP - TILE_SIZE * 3;
          for (let row = 0; row < 3; row++) {
            const tile = row === 0 && i % 5 === 1 ? FORTRESS_SPIKE_TILE : FORTRESS_WALL_TILE;
            drawSprite(ctx, tile, screenX, top + row * TILE_SIZE);
          }
        },
      },
      // Brighter pulsing runes scatter into the floor repeat (§4).
      {
        speedMult: CAMERA.FLOOR_LAYER_SPEED,
        tileWidth: TILE_SIZE,
        drawTile(ctx, screenX, i) {
          for (let row = 0; row < 4; row++) {
            const tile = (i + row) % 6 === 0 ? FORTRESS_FLOOR_GLOW_TILE : FORTRESS_FLOOR_TILE;
            drawSprite(ctx, tile, screenX, FLOOR.TOP + row * TILE_SIZE);
          }
        },
      },
    ],
    waves: [
      { at: 220 * WORLD_SCALE, enemies: ['mambaNinja', 'constrictor', 'sidewinder'], lock: true },
      { at: 600 * WORLD_SCALE, enemies: ['spittingCobra', 'spittingCobra', 'mambaNinja'], lock: true },
      { at: 980 * WORLD_SCALE, enemies: ['constrictor', 'mambaNinja', 'sidewinder', 'spittingCobra'], lock: false },
    ],
    boss: { typeId: 'generalOuroboros', at: 1150 * WORLD_SCALE, name: 'General Ouroboros' },
    breakables: [
      { x: 220 * WORLD_SCALE, z: 28 * WORLD_SCALE, dropType: 'sushi', sprite: CRATE },
      { x: 460 * WORLD_SCALE, z: 16 * WORLD_SCALE, dropType: 'sushi', sprite: BARREL },
      { x: 800 * WORLD_SCALE, z: 32 * WORLD_SCALE, dropType: 'scroll', sprite: CRATE },
    ],
  });
}
