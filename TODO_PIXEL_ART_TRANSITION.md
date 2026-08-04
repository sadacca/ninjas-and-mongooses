# Pixel-Art Transition Plan — Procedural Sprites to Authored Frames

Status: Phase 0-3 done (format spec, loader framework, validation tooling,
Kage + Rikki pilot) — and unlike a typical "framework only, no art yet"
pilot, this one shipped with most of both heroes' real hand-drawn art
already live in-game: `idle`, `walk`, `jumpRise`, `jumpFall`, `land`,
`attack1`, `attack2`, `attack3` for both characters, plus `cast` (Kage's
special/super pose) — 8 of Kage's 16 animations and 8 of Rikki's 15,
ingested from reference sprite sheets (see "Ingesting real art" below).
What's left of Phase 4 is `jumpAttack`, `dash`, `dashAttack`, `hurt`,
`knockdown`, `getup`, `grab` for both, plus Rikki's own `cast` — none of
which had a clean matching pose in either reference sheet, so they stay on
the procedural fallback until art specifically for them shows up. Phase 5+
(the rest of the roster) is scoped but not started. The code scaffolding is
ready to receive the remaining work incrementally, animation by animation,
with zero risk to gameplay at every step — exactly as this pilot
demonstrated twice now (once for idle/walk, again extending to jump/attack
poses from the same source sheets).

This is a different axis of work from `TODO_GRAPHICS_ENHANCEMENT.md`. That
document is about making the *procedural* sprite generator
(`buildHumanoid()`/`buildMongoose()`/`buildNaga()` in `sprites.js`) produce
better-looking output. This document is about *replacing* individual
animations' output with hand-authored pixel art frames, entity by entity,
while keeping the procedural generator as the permanent fallback for
anything not yet drawn. The two efforts aren't in tension — every
procedural improvement that document has shipped keeps looking better for
everything this document hasn't migrated yet, and the procedural rigs
remain the pilot-quality placeholder art for the lifetime of the project if
an entity never gets a hand-authored pass.

## Current state (end of this session)

- **Format decided**: a plain PNG grid sheet per entity (no external
  tool/format dependency) plus a hand-authored JSON sidecar
  (`assets/sprites/manifest.json`) that assigns grid cells to named
  animations, since pixel content alone can't self-describe which cells are
  "walk frame 2" vs. "attack frame 2," or how long to hold each — see
  `assets/sprites/README.md` for the full spec and cell-size table.
- **Loader framework shipped**: `src/assets.js` fetches `manifest.json` and
  every sheet it references at module load (via top-level `await`, which
  the module graph's evaluation order guarantees resolves before
  `sprites.js`'s own exports are computed — no boot-sequence changes
  needed). It exposes one function, `resolveFrames(key, expectedSize,
  buildFallback)`, that returns real art frames if `key` has a manifest
  entry with a successfully-loaded sheet, or calls `buildFallback()` for
  today's procedural frames otherwise.
- **Dual-format rendering**: `src/gfx.js`'s three draw entry points
  (`drawSprite`, `drawSpriteRegion`, `drawSpriteSilhouette`) now resolve
  either the legacy string-grid format or a new authored-art frame
  descriptor (`{ image, sx, sy, sw, sh }`, a region of a loaded spritesheet)
  to a common source rect via one new internal `getSpriteBox()` helper.
  Every consumer (`player.js`, `enemy.js`, `hud.js`, `particles.js`,
  `main.js`, `stage.js`) needed zero changes — they already just pass
  whatever `sprite` value they have to these three functions.
- **Validation tooling shipped**: `node tools/validate-art.mjs` checks
  every manifest entry's sheet exists, is a real PNG, and its cells fit
  inside the sheet and match the expected size for that entity — catches
  authoring mistakes before they'd otherwise show up as a misaligned or
  cropped sprite in-engine.
- **Pilot migration shipped, with real art, animation cycles and single
  poses alike**: `KAGE_IDLE`/`KAGE_WALK`/`RIKKI_IDLE`/`RIKKI_WALK` (true
  multi-frame animations) are wired through `resolveFrames()`; the
  single-pose exports (`KAGE_JUMP_RISE`, `KAGE_ATTACK1`, etc. — a bare
  sprite each, not an array, since `player.js`'s `SPRITE_SETS` wraps them
  into a 1-element array itself) go through the new `resolveFrame()`
  (singular) in `src/assets.js` instead, which unwraps `resolveFrames()`'s
  result so both the art and procedural-fallback paths return the same
  bare-sprite shape — `resolveFrames()` alone isn't safe for these, since
  its fallback path returns whatever `buildFallback()` returns verbatim
  while its with-art path always returns an array. `manifest.json` now has
  17 real entries, backed by `assets/sprites/kage.png` and `rikki.png`, so
  both characters render hand-drawn art for most of their moveset in-game
  today rather than the procedural fallback. Verified via browser smoke
  test (title screen, character select, in-game HUD portraits, walking,
  jumping, and a full 3-hit attack combo for Kage with Rikki on-screen too,
  no console errors beyond a pre-existing unrelated favicon 404 present on
  the unmodified baseline too).
- **Ingestion tooling shipped**: both sheets came from irregular,
  non-uniform reference-style mockups (labeled sections, baked-in
  checkerboard instead of real alpha, native resolution unrelated to
  either character's hitbox) rather than clean manifest-ready grids.
  `tools/ingest-reference-sheet.py` normalizes that into a clean grid PNG —
  crops named regions, removes the checkerboard via a border-flood-fill,
  drops stray leftover blobs (frame-number labels, clipped fx fragments),
  and nearest-neighbor-scales every frame by one shared factor so character
  size stays consistent across animations. Extended this session with
  `--scale-rows`: when adding new animations to an already-shipped sheet
  (this session's jump/attack/cast additions to the existing idle/walk
  sheets), the shared scale factor is locked to the rows named there
  (`--scale-rows idle,walk`) instead of recomputed across every row in the
  invocation — otherwise a single outlier pose (a stretched jump, a lunging
  attack) would shift the established character scale and silently resize
  animations already in production. Verified byte-identical output on the
  idle/walk cells both times this was used. See "Ingesting a
  reference-style sheet" in `assets/sprites/README.md` for the full
  writeup, including the exact commands used for both characters' full
  pilot set as worked examples.

## Why this design

**Grid sheet + sidecar manifest, not Aseprite JSON or one-PNG-per-frame.**
A plain grid sheet with a hand-authored manifest was chosen over two
alternatives:
- *Aseprite's own JSON export* carries richer metadata (tags, per-frame
  durations) for free, but locks every contributor into one specific tool
  and produces a JSON shape this codebase would need to adapt to rather
  than design cleanly. Worth reconsidering if art volume grows enough that
  hand-writing manifest entries becomes the bottleneck (see Phase 9).
- *One PNG file per frame* needs no packing step, but scales badly once an
  entity has 15-20 frames across all its animations (a real file per pose,
  versus one sheet), and gains nothing a grid sheet doesn't already give.
- The grid sheet keeps the artist's tool choice open (anything that exports
  PNG) and keeps the manifest tiny and readable by hand for the roster's
  actual scale (a few dozen animations total).

**Frame timing stays in code, not the manifest.** Every animation's
frame-hold duration is already a small set of engine constants
(`WALK_FRAME_HOLD`, `IDLE_FRAME_HOLD`, etc. in `player.js`/`enemy.js`,
`PROJECTILE.FRAME_HOLD` in `data.js`) that also drive hit-timing and
gameplay feel — Phase 2 of `TODO_GRAPHICS_ENHANCEMENT.md` explicitly
synced enemy attack frame *selection* to the hitbox-active window, not just
cosmetic timing. Letting the manifest carry its own per-frame durations
would split one gameplay-relevant concept across two systems that must
stay in sync by hand. If a specific migrated animation later needs a
frame held longer than its state's uniform hold (e.g. a boss's
anticipation frame), that's a scoped, deliberate extension to make when a
real animation demands it — not a speculative field to add now.

**Dual-format rendering over an all-or-nothing swap.** `getSpriteBox()` in
`gfx.js` lets a "sprite" be either format at the same call site, resolved
per-animation at `sprites.js`'s module-load time. This is what makes
migration safe to do incrementally: an entity with 3 of its 12 animations
drawn keeps the other 9 on procedural art with no visual seam in the code
(only in comparative quality, which is expected and temporary), and if a
sheet 404s or a manifest entry is malformed, that one animation silently
falls back rather than crashing the game.

**Procedural builders are not deprecated.** They stay as the permanent
fallback — for animations never given an art pass, for local development
before art lands, and as a safety net if a sheet fails to load in
production. This is different from "temporary scaffolding to delete later"
(contrast Phase 10 below, which is explicitly a non-goal for that reason).

## Sequential plan

Each phase ships independently, is a small enough diff to review on its
own, and leaves the game fully playable with correct (if visually
inconsistent mid-migration) art at every step.

### Phase 0 — Format & manifest spec — DONE
Decided and documented the grid-sheet + `manifest.json` convention, the
per-entity cell-size table (real pixels at `WORLD_SCALE = 3`), the
facing/anchor conventions art must follow, and the file format constraints
(`assets/sprites/README.md`).

### Phase 1 — Loader & dual-format rendering framework — DONE
`src/assets.js` (manifest + sheet loading, `resolveFrames()`) and the
`getSpriteBox()` generalization in `src/gfx.js` so both sprite formats draw
through the same three existing entry points with no consumer-code changes.

### Phase 2 — Validation tooling — DONE
`tools/validate-art.mjs`: a zero-dependency Node script (reads PNG
dimensions straight from the IHDR chunk) that checks manifest entries
against their sheets before they're ever loaded in-browser.

### Phase 3 — Pilot migration (Kage + Rikki: idle/walk/jump/attack/cast) — DONE
Proved the pipeline end-to-end on 8 animations per character — both the
true multi-frame cycles (idle, walk) and single-pose states (jump rise/
fall/land, 3-hit attack combo, Kage's cast) — with real ingested art rather
than a hollow wiring exercise. Two reference patterns now exist in
`sprites.js`: `resolveFrames(key, expectedSize, () => /* array-returning
procedural build */)` for animation cycles (see `KAGE_IDLE`), and
`resolveFrame(key, expectedSize, () => /* single-sprite procedural build
*/)` — singular, from `src/assets.js` — for single-pose exports like
`KAGE_ATTACK1` that stay a bare sprite rather than an array (see "Current
state" above for why `resolveFrames()` alone isn't safe there). For art
sourced from an irregular reference sheet, run it through
`tools/ingest-reference-sheet.py` first (see `assets/sprites/README.md`),
using `--scale-rows` to lock new poses to an already-shipped sheet's
established character scale.

### Phase 4 — Kage & Rikki: remaining hero animations — NOT STARTED
**LOE: S per animation once art exists; art itself is the long pole.**
What Phase 3 didn't cover, because neither reference sheet had a clean
matching pose: `jumpAttack`, `dash`, `dashAttack`, `hurt`, `knockdown`,
`getup`, `grab` for both characters, plus Rikki's `cast` (no throwing/
ranged content in her reference sheet — her `cast` pose is her super
move's stance, and nothing in the mongoose sheet reads as one). Apply the
Phase 3 pattern once art exists for these — the code-side work is
mechanical, identical to what Phase 3 already did twice. Both characters
are now at the same coverage level, so either can lead — no ordering
dependency remains between them.

### Phase 5 — Snake Army grunts & bosses migration — NOT STARTED
**LOE: M.** Same pattern applied to `viperGrunt`/`sidewinder`/
`spittingCobra`/`mambaNinja` (shared `buildNaga()` rig, so likely a shared
sheet with per-grunt color variants) and the 4 bosses
(`fang`/`twinVipers`/`nagaPriestess`/`generalOuroboros`, each on its own
sheet given the bespoke boss geometry from Phase 2 of
`TODO_GRAPHICS_ENHANCEMENT.md`). Add each boss's multi-pose attacks
(anticipation/strike/recoil, already real frame arrays in code) to the
manifest as 3-cell entries, same as any other multi-frame animation.

### Phase 6 — Environment/tile art migration — NOT STARTED
**LOE: S-M.** The 36 hand-typed stage tile/prop constants (`FLOOR_TILE`,
`ROOFTOP_CHIMNEY_TILE`, etc. — see `TODO_GRAPHICS_ENHANCEMENT.md` Phase 3
and Step 5's "36 constants" note) are static single-frame art, not
animations, so this phase needs a small manifest convention addition: a
`"tile.<name>"` key with a single `{ col, row }` "frame" is sufficient —
no new code shape, just confirms `resolveFrames()`'s existing single-entry
array return works unchanged for a 1-frame case. Cell size varies per tile
(`TILE_SIZE` in `stage.js`, currently 16 * `WORLD_SCALE` = 48px, uniform
across all 4 stages' tile sets) rather than per-entity as in the roster
table — add that to `assets/sprites/README.md` when this phase starts.

### Phase 7 — FX, projectiles & pickups migration — NOT STARTED
**LOE: S.** `HIT_SPARK`, `DUST_PUFF`, `SHURIKEN_SPIN`, `VENOM_GLOB_WOBBLE`,
and the 3 pickup icons. Lowest priority of the visible-content phases
(smallest, most transient on-screen presence), consistent with
`TODO_GRAPHICS_ENHANCEMENT.md` Step 7's own prioritization of the 36
hand-typed sprites last.

### Phase 8 — Coverage & dev tooling polish — NOT STARTED
**LOE: S.** Once Phases 4-7 are underway, two small ergonomics wins become
worth their cost:
- An `--art-coverage` mode for `tools/validate-art.mjs` (or a companion
  script) that diffs `manifest.json`'s keys against every animation
  `sprites.js` actually exports, so "what's left to draw" is a command,
  not a manual read of the file.
- A debug-only art preview path (gated behind the existing `F1` debug
  overlay convention in `main.js`) that renders every manifest-listed
  sheet's frames at a fixed zoom in one screen, so an artist/reviewer can
  confirm a new sheet's alignment without playing through to the animation
  that uses it.
Deferred until there's enough migrated content for either tool to earn its
keep — building them against an empty manifest now would be speculative.

### Phase 9 — Reassess the manifest format — NOT STARTED, conditional
**LOE: unscoped — only worth doing if triggered.** If, partway through
Phases 4-7, hand-writing `{ col, row }` entries for every frame becomes the
actual bottleneck (not the art itself), that's the point to reconsider
Aseprite JSON import as documented in "Why this design" above — as an
additional accepted manifest shape alongside the grid-sheet convention, not
a replacement (existing entries keep working). Not worth pre-building
before that pressure is real.

## Non-goals

- **No removal of the procedural builders.** They are the permanent
  fallback, not scaffolding to delete once migration finishes — see "Why
  this design" above. `TODO_GRAPHICS_ENHANCEMENT.md`'s Phase 0-4/Step 7
  work on them remains valuable for exactly this reason.
- **No change to hitboxes, timing, AI, or WORLD_SCALE.** Authored art must
  match the existing hitbox-derived cell sizes exactly (see
  `assets/sprites/README.md`'s table) — this transition adopts the
  existing spatial contract, it doesn't renegotiate it.
- **No build step or new runtime dependency.** Sheets load via the
  browser's native `fetch`/`Image` APIs (same zero-dependency posture as
  the rest of the codebase); `tools/validate-art.mjs` reads PNG headers by
  hand rather than pulling in an image-decoding package.
- **Not drawing the art.** This plan and its framework exist to *receive*
  hand-authored pixel art; producing that art is out of scope here.
