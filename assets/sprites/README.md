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

## Ingesting a reference-style sheet

Real-world reference art rarely arrives as a clean uniform grid. `kage.png`
in this folder was produced from exactly that kind of source —
`reference/kage-ninja-reference-sheet.png`, a labeled mockup sheet
("STANDING (IDLE)", "WALKING", etc., numbered frames, non-uniform cell
sizes per section) — and has three problems a manifest-ready sheet can't
have:

1. **No real alpha transparency.** The "transparent" background is a baked
   -in checkerboard pattern (common for reference mockups and AI-generated
   sheets), not actual alpha — used as-is, it would render as a gray
   checkered box around every character.
2. **Non-uniform layout.** Each labeled section has its own cell size and
   frame count (5 STANDING/READY frames, 6 WALKING, 5 JUMPING, 4 SWINGING A
   SWORD, 3+1 THROWING A STAR) rather than one consistent grid — and
   `manifest.json`'s `{col, row}` addressing assumes a uniform grid per
   entry.
3. **Arbitrary native resolution.** Frame content is drawn at whatever size
   the source sheet used, unrelated to any entity's hitbox-derived cell
   size from the table above.

`tools/ingest-reference-sheet.py` handles all three: it crops named
regions you specify, removes the checkerboard via a flood-fill anchored to
each crop's border (so only background-connected pixels clear — a
character's own dark outline or light highlight pixels are never
mistaken for background unless they're actually contiguous with it),
drops any small leftover blob (a stray frame-number label, an fx sprite
clipped at the crop edge), then nearest-neighbor-scales every requested
frame by **one shared scale factor** (so a character's size stays visually
consistent across animations, rather than each frame being independently
stretched to fill its cell) and bottom-center-anchors each result onto the
target cell size, and packs everything into one clean uniform grid PNG —
ready for `manifest.json` exactly as documented above.

Finding a new sheet's crop boundaries by eye is unreliable at the pixel
level, so the script has two scan modes that reproduce the measurement
technique used to import Kage: `--scan-row Y0,Y1` finds a section's
top/bottom border (a sharp dip in average row brightness), and
`--scan-cols Y0,Y1` finds the vertical dividers within it (columns that are
both dark *and* low-variance top-to-bottom — a solid border line, as
opposed to a character silhouette column, which is dark but high-variance
since it alternates with skin/highlight pixels as y changes). Cross-check
scan output against the actual image before trusting it; the checkerboard
in this style of sheet is noisy enough that it isn't fully automatic.

Worked example — this is the actual command that produced the current
`kage.png`, all 9 rows (idle, walk, jumpRise, jumpFall, land, attack1-3,
cast) from the reference sheet in one pass:

```
python3 tools/ingest-reference-sheet.py \
  --source assets/sprites/reference/kage-ninja-reference-sheet.png \
  --out assets/sprites/kage.png \
  --cell 54x78 \
  --scale-rows idle,walk \
  --row "idle:99,195:15,176,344,511" \
  --row "walk:222,316:15,93,176,259,344,426,511" \
  --row "jumpRise:222,316:699,806" \
  --row "jumpFall:222,316:806,905" \
  --row "land:222,316:905,1008" \
  --row "attack1:346,447:15,136" \
  --row "attack2:346,447:136,255" \
  --row "attack3:346,447:255,375" \
  --row "cast:449,555:648,768"
```

Each `--row` is `"name:y0,y1:x0,x1,...,xN"` — the row's y-span in the
source, then N+1 x-boundaries delimiting N frames; a row with 2 x-values
(one frame) is how a single-pose animation like `jumpRise` gets pulled from
a multi-pose source section (Kage's reference sheet has 5 JUMPING frames;
only one — the most airborne-looking pose — is used here). The script
prints ready-to-paste `manifest.json` entries (minus the `<entity>.` key
prefix) after saving the sheet.

**`--scale-rows idle,walk`** locks the shared scale factor to those two
rows instead of recomputing it across every row given. This matters once a
sheet has both idle/walk (already shipped, established scale) and newly
-added poses like a stretched mid-air jump or a lunging attack — those
often have a much larger trimmed bounding box than a standing/walking
pose, and without `--scale-rows` the script would shrink *everything*,
including idle and walk, to fit the new outlier pose, silently resizing
animations already in production. `assets/sprites/kage.png` and `rikki.png`
were both regenerated this way — verified byte-identical on their idle/walk
cells against the previously-shipped version before committing.

A single-pose animation slot (`KAGE_ATTACK1`, `KAGE_JUMP_RISE`, etc.) is a
bare sprite in `sprites.js`, not an array — `player.js`'s `SPRITE_SETS`
wraps each into a 1-element array itself for its own animation-cycling
code. Wire these through `resolveFrame()` (singular, also exported from
`src/assets.js`), not `resolveFrames()` — see the comment above
`resolveFrame()` in `assets.js` for why the plural version isn't safe to
use directly for a single-pose slot.

Requires Pillow (`pip install pillow`) — an art-authoring-time-only
dependency. Nothing the game ships or runs uses Python; this script's only
job is producing the plain PNG + manifest entries the existing
zero-dependency runtime already knows how to load. The raw source sheet is
kept in `reference/` alongside the derived `kage.png` so the crop
boundaries above stay reproducible/auditable — `reference/` itself is not
read by the game or `manifest.json`.

### Adding poses from a *second* reference sheet

Kage and Rikki each got a second reference sheet later, covering the poses
their first sheet didn't (`dash`, `dashAttack`, `jumpAttack`, `hurt`,
`knockdown`, `getup`, `grab`, plus Rikki's `cast`) — both are now at full
16/16 and 15/15 animation coverage. Adding to an already-shipped character
from a *different* source image (a separate `--source`, so `--scale-rows`
can't span both invocations) surfaced two problems `--scale-rows` alone
doesn't solve:

1. **Cross-session resolution drift.** Kage's second sheet turned out to be
   drawn at roughly 2x the native pixel resolution of his first, for no
   in-universe reason — just a different image-gen session rendering the
   same character bigger. Locking the new poses to the *first* sheet's
   scale factor (`--scale <float>`, printed by an earlier run against that
   sheet) made every one of them shrink uniformly and look too small next
   to idle/walk.
2. **Pose-shape overflow.** Independent of resolution, some poses are
   simply wider or taller than a standing character's cell at any shared
   scale — a full-stretch running dash, a horizontal knockdown. At a locked
   scale these got clipped symmetrically at the cell edges (`place()`
   pasting a too-large frame at a negative offset).

Fixes, both in the script now:

- **`--independent-rows`** fits each row's own scale from just its own
  frames, with no cross-row sharing — the right choice for a batch of
  single-pose animations that are never shown blended together (unlike
  idle/walk, which must stay the same size frame-to-frame within the
  cycle or the character visibly pulses). Confirms itself well: two
  unrelated standing poses (`hurt`, `grab`) independently landed within
  0.01 of each other's scale despite no shared constraint between them.
- **The per-frame scale cap** (in `place()`) treats whatever scale a row
  ends up with — shared, locked, or independent — as a ceiling, not a
  mandate: any single frame whose trimmed content is still too big for the
  target cell at that scale gets shrunk further, just enough to fit,
  logged to stderr when it happens. This applies regardless of which scale
  mode is active.

Worked example — Rikki's second sheet, locked to her already-shipped
`idle,walk` scale (measured resolution matched her first sheet, so
`--scale`, not `--independent-rows`, was the right tool — but the scale
cap still had to shrink `dash`/`dashAttack`/`knockdown`/`getup` further to
fit, since those poses are simply wider than a standing mongoose):

```
python3 tools/ingest-reference-sheet.py \
  --source assets/sprites/reference/rikki-new-poses-reference-sheet.jpg \
  --out assets/sprites/rikki2.png \
  --cell 66x90 \
  --scale 0.4489795918367347 \
  --row "dash:104,300:14,270" \
  --row "dashAttack:104,300:270,524" \
  --row "jumpAttack:104,300:524,778" \
  --row "hurt:104,300:778,1018" \
  --row "knockdown:346,553:14,270" \
  --row "getup:346,553:270,524" \
  --row "grab:346,553:524,778" \
  --row "cast:346,553:778,1018"
```

Worked example — Kage's second sheet, where the sheet-to-sheet resolution
mismatch made `--independent-rows` the right call instead:

```
python3 tools/ingest-reference-sheet.py \
  --source assets/sprites/reference/kage-new-poses-reference-sheet.png \
  --out assets/sprites/kage2.png \
  --cell 54x78 \
  --independent-rows \
  --row "dash:15,245:16,314" \
  --row "dashAttack:15,245:314,681" \
  --row "jumpAttack:15,245:681,1010" \
  --row "hurt:280,559:16,256" \
  --row "knockdown:280,559:256,512" \
  --row "getup:280,559:512,768" \
  --row "grab:280,559:768,1008"
```

A second sheet's poses land in a second `<entity>2.png` file rather than
appending to the original — `manifest.json` entries reference whichever
sheet each pose actually lives in via their own `sheet` field, so an entity
spanning multiple sheet files needs no special handling anywhere else.

### Gapped, borderless sheets (no drawn cell lines)

Every hero sheet so far had a drawn border around each cell — a thin
rectangle, easy to find with `--scan-cols`. The Snake Army reference sheets
don't: each pose is just a label and a character floating on open
checkerboard, with real empty space between poses rather than a shared
divider line. Reading that as one contiguous strip (the `x0,x1,x2,...,xN`
syntax `--scan-cols` is built for) would cut across the gap into the wrong
pose or a stretch of empty background instead of stopping at each frame's
own edge.

`--row` accepts a second x-bounds syntax for exactly this: `"x0-x1,x2-x3,
..."` — one explicit `start-end` pair per frame, each independent, no
assumption that frame N's right edge is frame N+1's left edge. `--scan-cols`
doesn't help find these boundaries (there's no border line to detect), so
measure by eye instead — crop wide, look at the result, narrow down. Err on
the generous side: the border-flood-fill + largest-connected-component
cleanup already in this script tolerates a crop with extra margin or a bit
of a neighboring pose's stray pixels (they just won't be the *largest*
component and get dropped), but it can't recover a pose that was cropped
too tight and lost part of its own silhouette.

Worked example — `viperGrunt.png`, from a sheet with 2 idle + 4 walking
frames in one visual block, then windup/attack side by side, then hurt/
knockdown/getup along the bottom, no borders anywhere:

```
python3 tools/ingest-reference-sheet.py \
  --source assets/sprites/reference/viper-grunt-reference-sheet.jpg \
  --out assets/sprites/viperGrunt.png \
  --cell 66x90 \
  --independent-rows \
  --row "idle:10,175:15-150,155-305" \
  --row "walk:190,390:35-130,168-260,297-385,418-510" \
  --row "windup:175,385:640-798" \
  --row "attack:175,385:798-1000" \
  --row "hurt:350,550:40-172" \
  --row "knockdown:350,550:298-504" \
  --row "getup:350,550:530-668"
```

`--independent-rows` was the right scale mode here too (not `--scale-rows`
or `--scale`) — this is a brand-new entity with no already-shipped sheet to
lock to, and its 7 poses vary enough in silhouette (a standing idle vs. a
flat knockdown) that sharing one scale across all of them would have
either shrunk the standing poses or overflowed the prone ones. `sidewinder`
came from a visually identical template and reused these exact boundaries
unchanged — worth trying the same numbers first on a same-template sheet
before re-measuring from scratch.
