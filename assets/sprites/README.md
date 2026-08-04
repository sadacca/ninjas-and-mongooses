# Pixel-art authoring spec

This folder is where hand-authored pixel art drops in to replace the
procedurally-generated placeholder sprites. Nothing here is required —
`src/sprites.js` falls back to its existing procedural builders for any
animation with no entry in `manifest.json`, so art can land one animation
at a time with the game always in a working state. See
`TODO_PIXEL_ART_TRANSITION.md` at the repo root for the full migration plan
this folder is step 0 of.

## How it works

1. Draw a **grid sheet**: one PNG per entity, containing every frame of
   every animation for that entity, laid out in a grid of equal-size cells.
   Empty cells are fine (transparent).
2. Add an entry to `manifest.json` naming which cells belong to which
   animation, in playback order. The sheet's pixel content can't say this on
   its own — cell (2, 0) doesn't know it's "attack frame 3" versus "walk
   frame 3" — so the manifest is the required sidecar metadata.
3. Reload the game. `src/assets.js` loads `manifest.json` and every sheet it
   references at boot, before gameplay starts; `src/sprites.js` swaps in the
   real frames for any animation with a manifest entry and keeps the
   procedural fallback for everything else.

Frame **timing** (how many logic-frames to hold each pose) is not part of
the manifest — it stays driven by the engine's existing per-animation hold
constants (e.g. `WALK_FRAME_HOLD` in `player.js`/`enemy.js`), same as the
procedural frames today. This keeps one system controlling gameplay-visible
timing instead of splitting it across code and data. If a specific
animation later needs per-frame hold overrides (e.g. a held anticipation
frame), that's a small, deliberate manifest extension to make when a real
case demands it — not something to speculatively add now.

## File format

- **PNG**, RGBA, transparent background (no matte color) — the engine draws
  with `ctx.imageSmoothingEnabled = false` and CSS `image-rendering:
  pixelated`, so soft/anti-aliased edges will look wrong at the hard pixel
  boundaries the rest of the game uses. Draw at 1 source pixel = 1 game
  pixel; do not pre-scale the art.
- Any color palette is fine — the engine's built-in `PALETTE` (`src/gfx.js`)
  only backs the procedural builders. Authored art carries its own colors
  baked into the PNG.
- **Facing**: draw every frame facing **right**. The engine flips left-facing
  poses at draw time via a canvas transform (see `facing` in `entity.js`,
  `flip` in `main.js`) — do not author separate left-facing frames.
- **Anchor**: every sprite is drawn anchored at **bottom-center** of its
  hitbox (`pos.x - w/2, pos.y - h`). Keep feet/base touching the bottom edge
  of the cell and the silhouette horizontally centered, so floor contact
  stays synced with the physics hitbox with no code changes.

## Cell size per entity

Cell size **must** match the entity's current hitbox exactly (real pixels,
already `WORLD_SCALE`-multiplied — currently `WORLD_SCALE = 3` in
`src/data.js`) or the frame will be cropped/misaligned in-engine. A
mismatch is logged to the console at load time but doesn't block the art
from being used — check the console after adding a new sheet.

| Entity | Cell size (px) | Source of truth |
|---|---|---|
| Kage | 54 x 78 | `PLAYER_SIZE.kage`, `player.js` |
| Rikki | 66 x 90 | `PLAYER_SIZE.rikki`, `player.js` |
| Snake Army grunts (viper grunt, sidewinder, spitting cobra, mamba ninja) | 66 x 90 | `Enemy` default `w`/`h`, `enemy.js` |
| Twin Vipers (boss) | 66 x 90 | `TwinVipers` `w`/`h` override, `enemy.js` |
| Fang / Naga Priestess / General Ouroboros (bosses) | 132 x 180 | boss `w`/`h` overrides, `enemy.js` |
| Training dummy | 48 x 72 | `TrainingDummy`, `entity.js` |
| Crate / barrel (breakables) | 48 x 48 | `Breakable`, `entity.js` |
| Pickups (sushi/scroll/coin) | 24 x 24 | `Pickup`, `entity.js` |

If `WORLD_SCALE` changes later, every cell size above scales with it —
re-check this table (or `resolveFrames()`'s `expected` argument at each call
site in `sprites.js`, which is the actual live source of truth) rather than
trusting stale numbers here.

## `manifest.json` format

```json
{
  "kage.idle": {
    "sheet": "assets/sprites/kage.png",
    "cell": { "w": 54, "h": 78 },
    "frames": [
      { "col": 0, "row": 0 },
      { "col": 1, "row": 0 }
    ]
  },
  "kage.walk": {
    "sheet": "assets/sprites/kage.png",
    "cell": { "w": 54, "h": 78 },
    "frames": [
      { "col": 0, "row": 1 },
      { "col": 1, "row": 1 },
      { "col": 2, "row": 1 },
      { "col": 3, "row": 1 }
    ]
  }
}
```

- Key = `"<entity>.<animation>"`. See `TODO_PIXEL_ART_TRANSITION.md` for the
  full list of animation-tag names each entity needs as migration reaches
  it (idle/walk first, then attacks/hurt/knockdown/etc.).
- `sheet` = path to the PNG, relative to the repo root (matches how
  `index.html`/`main.js` are served).
- `cell` = the grid's fixed cell size in pixels — must match the table
  above for that entity.
- `frames` = an ordered list of `{ col, row }` cell coordinates (0-indexed
  from the sheet's top-left), one per animation frame, in playback order.
  The same sheet can be reused across multiple manifest entries (as above),
  and cells can be reused across entries too if a pose is shared.

## Validating a sheet before wiring it in

```
node tools/validate-art.mjs
```

Checks every `manifest.json` entry: the referenced sheet file exists, its
pixel dimensions are large enough to contain every referenced cell, and the
declared `cell` size matches the entity's expected size from the table
above (kept in sync with `tools/validate-art.mjs`'s own copy of that table —
update both if `WORLD_SCALE` or a hitbox size changes). Run it after adding
or editing a manifest entry, before loading the game.
