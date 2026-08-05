// All sprite pixel data. One character = one pixel; '.' = transparent.
// Palette indices are defined in gfx.js (see PALETTE).

import { getMaterialRamp } from './gfx.js';
import { WORLD_SCALE } from './data.js';
import { resolveFrames, resolveFrame } from './assets.js';
//
// Humanoid frames below are built procedurally from rectangle "parts" rather
// than typed pixel-by-pixel: paintRect() stamps parts into a color grid,
// outlineSilhouette() finds the true silhouette edge and inks it black, then
// small detail overlays (eyes, headbands, weapons) are stamped on top. The
// exported values are still plain string-array sprites — decodeSprite() in
// gfx.js has no idea they were generated.

function blankGrid(w, h) {
  return Array.from({ length: h }, () => Array(w).fill(null));
}

function paintRect(grid, x0, y0, w, h, color) {
  const gh = grid.length;
  const gw = grid[0].length;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x >= 0 && x < gw && y >= 0 && y < gh) grid[y][x] = color;
    }
  }
}

// x/y are in the builder's logical (WORLD_SCALE=1) coordinate space, same
// as paintFlatRect/paintShadedRect below — scaled to a single real pixel at
// the corresponding position, not an SxS block. That's deliberate (§4 Phase
// 5 Step 5): a scaled-up eye/claw dot stays exactly 1px, the same way
// outlineSilhouette()'s outline stays 1px regardless of a part's size —
// see paintShadedRect's shading bevel for why that's a feature, not a gap.
function paintPixel(grid, x, y, color) {
  const px = x * WORLD_SCALE;
  const py = y * WORLD_SCALE;
  if (py >= 0 && py < grid.length && px >= 0 && px < grid[0].length) grid[py][px] = color;
}

// Erases one pixel back to background in both grids — used to round off a
// painted rect's square corner before outlineSilhouette() runs, so the
// outline wraps the notch instead of a hard 90-degree corner. Same 1px
// (not SxS) scaling rationale as paintPixel above.
function clipCorner(grid, groupGrid, x, y) {
  const px = x * WORLD_SCALE;
  const py = y * WORLD_SCALE;
  if (py < 0 || py >= grid.length || px < 0 || px >= grid[0].length) return;
  grid[py][px] = null;
  groupGrid[py][px] = null;
}

// Paints a small NxN detail square (eyes, claws, scale-glints) anchored at
// the same logical (x, y) paintPixel uses, but grows past a 1x1 dot once
// WORLD_SCALE actually gives enough real-pixel budget to hold one (§4 Phase
// 5 Step 7 — this is the "eye/claw dots stay literally 1px" gap Step 5's
// writeup flagged as future work). At WORLD_SCALE=1 DETAIL_SIZE below is
// still exactly 1, so this reproduces the old single-pixel dot unchanged.
// h defaults to w (a square), but callers can pass a wider/shorter h — used
// by buildNaga for a horizontal slit-pupil instead of a round one.
function paintDetailSquare(grid, x, y, color, w, h = w) {
  const px = x * WORLD_SCALE;
  const py = y * WORLD_SCALE;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const gx = px + dx;
      const gy = py + dy;
      if (gy >= 0 && gy < grid.length && gx >= 0 && gx < grid[0].length) grid[gy][gx] = color;
    }
  }
}

// A single catchlight pixel in the top-right corner of a paintDetailSquare
// eye — only worth drawing once the eye is big enough to hold one distinct
// from its own outline, hence the size >= 2 guard.
function paintCatchlight(grid, x, y, size, color = 'w') {
  if (size < 2) return;
  const gx = x * WORLD_SCALE + size - 1;
  const gy = y * WORLD_SCALE;
  if (gy >= 0 && gy < grid.length && gx >= 0 && gx < grid[0].length) grid[gy][gx] = color;
}

// Grows with WORLD_SCALE so eyes/claws read as real detail once there's
// pixel budget for it, but never shrinks below the original 1px dot.
const DETAIL_SIZE = Math.max(1, Math.round(WORLD_SCALE / 2));

// Paints a rect with a flat color, tagging `groupGrid` with the same color
// as the part's identity — used by outlineSilhouette() to tell a seam
// between two different parts (inked black) from a shading transition
// inside one part (inked with a material-dark outline instead). x0/y0/w/h
// are logical (WORLD_SCALE=1) coordinates, scaled to real pixels here —
// every builder function is written once, in logical units, and scales
// automatically through this and paintShadedRect (§4 Phase 5 Step 5).
function paintFlatRect(grid, groupGrid, x0, y0, w, h, color) {
  const S = WORLD_SCALE;
  paintRect(grid, x0 * S, y0 * S, w * S, h * S, color);
  paintRect(groupGrid, x0 * S, y0 * S, w * S, h * S, color);
}

// Paints a rect shaded for a fixed upper-left light source: a highlight
// wash on the top/left edges, a shadow wash on the bottom/right edges, and
// the material's base tone in between. `groupGrid` is tagged with the flat
// base color throughout, so the shadow/highlight/base split within this
// rect never reads as a seam against neighboring parts. x0/y0/w/h are
// logical coordinates (see paintFlatRect above); the highlight/shadow
// bevel below is always exactly 1 real pixel thick relative to the
// already-scaled w/h, so it reads proportionally finer as WORLD_SCALE
// grows instead of just being a blockier version of the same shading —
// the main reason Step 5 gives real detail instead of scaleSprite()-style
// pixel-doubling.
function paintShadedRect(grid, groupGrid, x0, y0, w, h, baseChar) {
  const S = WORLD_SCALE;
  x0 *= S; y0 *= S; w *= S; h *= S;
  const ramp = getMaterialRamp(baseChar);
  paintRect(grid, x0, y0, w, h, ramp.base);
  paintRect(groupGrid, x0, y0, w, h, baseChar);
  if (w >= 2 && h >= 2) {
    paintRect(grid, x0, y0 + h - 1, w, 1, ramp.shadow);
    paintRect(grid, x0 + w - 1, y0, 1, h, ramp.shadow);
    paintRect(grid, x0, y0, w, 1, ramp.highlight);
    paintRect(grid, x0, y0, 1, h, ramp.highlight);
  }
}

// Replaces every silhouette-boundary pixel with an outline color, in place.
// Edges against transparent/out-of-bounds background get a dark shade of
// that pixel's own material (a "material outline", SNES-style selective
// outlining); edges where two different parts meet (per `groupGrid`, e.g.
// an arm in front of the torso) get pure black — a true silhouette break.
function outlineSilhouette(grid, groupGrid) {
  const h = grid.length;
  const w = grid[0].length;
  const mask = grid.map((row) => row.map((c) => c !== null));
  const originalGroup = groupGrid.map((row) => row.slice());
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y][x]) continue;
      const group = originalGroup[y][x];
      let touchesBackground = x === 0 || x === w - 1 || y === 0 || y === h - 1;
      let touchesOtherPart = false;
      const neighbors = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) { touchesBackground = true; continue; }
        if (!mask[ny][nx]) { touchesBackground = true; continue; }
        if (originalGroup[ny][nx] !== group) touchesOtherPart = true;
      }
      if (touchesOtherPart) grid[y][x] = 'k';
      else if (touchesBackground) grid[y][x] = getMaterialRamp(group).shadow;
    }
  }
}

function toStrings(grid) {
  return grid.map((row) => row.map((c) => c || '.').join(''));
}

// Scales a string-array sprite up by integer factors — used to build boss
// sprites (32x48, roughly the §1.4 "bosses 32x40" size class) from the same
// humanoid frames without hand-authoring a whole new proportion system.
function scaleSprite(rows, sx, sy) {
  const out = [];
  for (const row of rows) {
    const wideRow = [...row].map((ch) => ch.repeat(sx)).join('');
    for (let i = 0; i < sy; i++) out.push(wideRow);
  }
  return out;
}

// Scales a hand-typed literal sprite (stage tiles, projectiles, icons — art
// that isn't run through buildHumanoid()/paintShadedRect() and so can't
// benefit from that code path's automatic WORLD_SCALE handling) by nearest-
// neighbor pixel-doubling (§4 Phase 5 Step 5). At WORLD_SCALE=1 this is a
// true no-op (repeat(1) reproduces the original string exactly). Unlike
// the procedural rigs, these sprites don't get proportionally finer
// shading for free — they're literal pixel art, so a higher WORLD_SCALE
// just makes them blockier until someone hand-redraws them at the new
// resolution (Step 7). Detects a multi-frame sprite (array of frames,
// e.g. SHURIKEN_SPIN) the same way entity.js's Projectile does.
function scaleTile(sprite) {
  if (Array.isArray(sprite[0])) return sprite.map((frame) => scaleSprite(frame, WORLD_SCALE, WORLD_SCALE));
  return scaleSprite(sprite, WORLD_SCALE, WORLD_SCALE);
}

// --- Humanoid builder (16x24) — Kage only; Rikki and the Snake Army use ---
// --- buildMongoose()/buildNaga() below so their silhouettes read as the
// --- actual animals they are rather than recolored humans (Phase 1).
// legPhase: 0 = together/idle, 1 = left-forward, 2 = together, 3 = right-forward
// armPose: 'idle' | 'walk' | 'attack1' | 'attack2' | 'attack3' | 'block' | 'grab' | 'cast'
function buildHumanoid({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 18 * WORLD_SCALE;
  const H = 26 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const headY = 2 + crouch;
  // Head — corners clipped after painting for a rounded silhouette instead
  // of a hard rectangle.
  paintShadedRect(grid, groupGrid, 6, headY, 5, 4, skin);
  clipCorner(grid, groupGrid, 6, headY);
  clipCorner(grid, groupGrid, 10, headY);
  clipCorner(grid, groupGrid, 6, headY + 3);
  clipCorner(grid, groupGrid, 10, headY + 3);
  // Headband / ears accent
  paintFlatRect(grid, groupGrid, 5, headY, 7, 1, accent);

  // Torso — top-outer corners clipped for angled (not squared-off) shoulders.
  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 5, torsoY, 7, 7, bodyColor);
  paintShadedRect(grid, groupGrid, 5, torsoY + 5, 7, 2, bodyDark);
  clipCorner(grid, groupGrid, 5, torsoY);
  clipCorner(grid, groupGrid, 11, torsoY);
  // Waist sash (§4 Phase 5 Step 7): same pre-outline flat-part technique as
  // the headband above, so it reads as its own part with a proper black
  // seam instead of a flat recolor.
  paintFlatRect(grid, groupGrid, 5, torsoY + 4, 7, 1, accent);

  // Arms (relative to torso)
  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 2, torsoY + 1 + Math.max(0, swing), 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 12, torsoY + 1 + Math.max(0, -swing), 2, 4, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 2, torsoY + 2, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 12, torsoY - 1, 6, 2, bodyColor); // extended striking arm
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 1, torsoY - 1, 3, 2, bodyColor);
    paintShadedRect(grid, groupGrid, 12, torsoY - 2, 6, 2, bodyColor); // big finisher reach
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 4, torsoY - 1, 3, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 10, torsoY - 1, 3, 3, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 2, torsoY + 1, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 12, torsoY, 4, 2, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 3, torsoY - 2, 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 11, torsoY - 2, 2, 4, bodyColor);
  }

  // Legs
  const legY = torsoY + 7;
  const legH = 7 - crouch;
  let leftOffset = 0;
  let rightOffset = 0;
  if (legPhase === 1) { leftOffset = -1; rightOffset = 1; }
  else if (legPhase === 3) { leftOffset = 1; rightOffset = -1; }

  paintShadedRect(grid, groupGrid, 6, legY + Math.max(0, leftOffset), 2, legH, bodyDark);
  paintShadedRect(grid, groupGrid, 10, legY + Math.max(0, rightOffset), 2, legH, bodyDark);
  // Taper each foot's outer-bottom corner instead of a flat block foot.
  clipCorner(grid, groupGrid, 6, legY + Math.max(0, leftOffset) + legH - 1);
  clipCorner(grid, groupGrid, 11, legY + Math.max(0, rightOffset) + legH - 1);

  outlineSilhouette(grid, groupGrid);

  // Brow + eyes, stamped after outlining so they read clearly. Eye size
  // grows with WORLD_SCALE (§4 Phase 5 Step 7) instead of staying a fixed
  // 1px dot, with a catchlight once there's room for one.
  paintPixel(grid, 7, headY + 1, 'k');
  paintPixel(grid, 8, headY + 1, 'k');
  paintPixel(grid, 9, headY + 1, 'k');
  paintDetailSquare(grid, 8, headY + 2, 'k', DETAIL_SIZE);
  paintDetailSquare(grid, 9, headY + 2, 'k', DETAIL_SIZE);
  paintCatchlight(grid, 8, headY + 2, DETAIL_SIZE);

  return toStrings(grid);
}

// --- Mongoose builder (18x26) — Rikki, a bipedal fighting mongoose --------
// Same legPhase/armPose contract as buildHumanoid so every existing
// RIKKI_* call site below is untouched; only the silhouette changes:
// rounded ears, a protruding snout, an elongated body, and a trailing tail
// (drawn toward the rear/left — attacks always extend from the right, so
// this reads as "front" consistently with buildHumanoid/buildNaga).
function buildMongoose({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 22 * WORLD_SCALE;
  const H = 30 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const earY = 2 + crouch;
  const headY = earY + 2;
  // Rounded ears
  paintShadedRect(grid, groupGrid, 8, earY, 3, 2, skin);
  paintShadedRect(grid, groupGrid, 13, earY, 3, 2, skin);
  clipCorner(grid, groupGrid, 8, earY);
  clipCorner(grid, groupGrid, 15, earY);
  // Head + protruding snout (front, toward +x)
  paintShadedRect(grid, groupGrid, 7, headY, 7, 4, skin);
  paintShadedRect(grid, groupGrid, 14, headY + 1, 4, 2, skin);
  clipCorner(grid, groupGrid, 7, headY);
  clipCorner(grid, groupGrid, 13, headY);
  // Headband
  paintFlatRect(grid, groupGrid, 7, headY, 7, 1, accent);

  // Elongated torso
  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 6, torsoY, 10, 7, bodyColor);
  paintShadedRect(grid, groupGrid, 6, torsoY + 5, 10, 2, bodyDark);
  clipCorner(grid, groupGrid, 6, torsoY);
  clipCorner(grid, groupGrid, 15, torsoY);
  // Waist sash (§4 Phase 5 Step 7), same technique as buildHumanoid's.
  paintFlatRect(grid, groupGrid, 6, torsoY + 4, 10, 1, accent);

  // Tail — trails rearward (left) and low, tapering toward the tip. Banded
  // rings (real mongoose tails are ringed) stamped as their own flat part
  // per segment so outlineSilhouette gives each a proper black seam,
  // instead of a single flat unbroken tube (§4 Phase 5 Step 7).
  const tailBase = torsoY + 1;
  paintShadedRect(grid, groupGrid, 3, tailBase, 4, 2, bodyDark);
  paintShadedRect(grid, groupGrid, 0, tailBase + 2, 4, 2, bodyDark);
  paintShadedRect(grid, groupGrid, 0, tailBase + 4, 3, 2, bodyDark);
  paintFlatRect(grid, groupGrid, 3, tailBase + 1, 4, 1, 'k');
  paintFlatRect(grid, groupGrid, 0, tailBase + 3, 4, 1, 'k');

  // Arms (paws)
  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 3, torsoY + 1 + Math.max(0, swing), 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY + 1 + Math.max(0, -swing), 2, 5, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 2, 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 1, 6, 2, bodyColor);
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 2, torsoY - 1, 3, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 2, 6, 3, bodyColor);
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 1, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 13, torsoY - 1, 3, 4, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 1, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY, 5, 2, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 2, 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 14, torsoY - 2, 2, 5, bodyColor);
  }

  // Digitigrade legs
  const legY = torsoY + 7;
  const legH = 8 - crouch;
  let leftOffset = 0;
  let rightOffset = 0;
  if (legPhase === 1) { leftOffset = -1; rightOffset = 1; }
  else if (legPhase === 3) { leftOffset = 1; rightOffset = -1; }

  paintShadedRect(grid, groupGrid, 8, legY + Math.max(0, leftOffset), 3, legH, bodyDark);
  paintShadedRect(grid, groupGrid, 12, legY + Math.max(0, rightOffset), 3, legH, bodyDark);
  clipCorner(grid, groupGrid, 8, legY + Math.max(0, leftOffset) + legH - 1);
  clipCorner(grid, groupGrid, 14, legY + Math.max(0, rightOffset) + legH - 1);

  outlineSilhouette(grid, groupGrid);

  paintDetailSquare(grid, 10, headY + 1, 'k', DETAIL_SIZE);
  paintDetailSquare(grid, 11, headY + 1, 'k', DETAIL_SIZE);
  paintCatchlight(grid, 10, headY + 1, DETAIL_SIZE);
  paintPixel(grid, 17, headY + 2, 'k'); // nose tip
  // Whiskers — deliberately kept a fixed 1px hairline regardless of
  // WORLD_SCALE (unlike the eyes above), since a real whisker stays
  // hair-thin at any resolution.
  paintPixel(grid, 18, headY + 1, 'w');
  paintPixel(grid, 18, headY + 2, 'w');

  return toStrings(grid);
}

// --- Naga builder (18x26) — the Snake Army, a serpent tail instead of legs
// Same legPhase/armPose contract as buildHumanoid (arms are kept so attack
// poses still read), but there is no leg pair at all: legPhase instead
// drives a side-to-side lean on a tapering three-segment coiled tail, so
// "walking" reads as a slither rather than a two-legged gait. A flared
// hood replaces ears/hair for a cobra-derived silhouette shared by the
// whole Snake Army.
function buildNaga({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 22 * WORLD_SCALE;
  const H = 30 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const headY = 3 + crouch;
  // Hood flare (cobra-style), flanking the head
  paintShadedRect(grid, groupGrid, 4, headY + 1, 4, 3, bodyColor);
  paintShadedRect(grid, groupGrid, 14, headY + 1, 4, 3, bodyColor);
  clipCorner(grid, groupGrid, 4, headY + 3);
  clipCorner(grid, groupGrid, 17, headY + 3);
  // Head — flat/wide, hooded, no visible neck
  paintShadedRect(grid, groupGrid, 7, headY, 7, 4, skin);
  clipCorner(grid, groupGrid, 7, headY);
  clipCorner(grid, groupGrid, 13, headY);
  // Crest marking
  paintFlatRect(grid, groupGrid, 7, headY, 7, 1, accent);
  // Hood eye-spots — a real cobra-hood marking, stamped post-outline below
  // alongside the scale glints (§4 Phase 5 Step 7).

  // Torso
  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 6, torsoY, 10, 7, bodyColor);
  paintShadedRect(grid, groupGrid, 6, torsoY + 5, 10, 2, bodyDark);
  clipCorner(grid, groupGrid, 6, torsoY);
  clipCorner(grid, groupGrid, 15, torsoY);

  // Arms
  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 3, torsoY + 1 + Math.max(0, swing), 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY + 1 + Math.max(0, -swing), 2, 5, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 2, 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 1, 6, 2, bodyColor);
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 2, torsoY - 1, 3, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 2, 6, 3, bodyColor);
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 1, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 13, torsoY - 1, 3, 4, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 1, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY, 5, 2, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 2, 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 14, torsoY - 2, 2, 5, bodyColor);
  }

  // Coiled tail — no legs. legPhase leans the coil left/right instead of
  // stepping, so the "walk" cycle reads as an undulating slither.
  const lean = legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0;
  const tailY = torsoY + 7 - crouch;
  paintShadedRect(grid, groupGrid, 7 + lean, tailY, 8, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 8 - lean, tailY + 4, 6, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 9 + lean, tailY + 8, 3, 4, bodyDark);
  clipCorner(grid, groupGrid, 7 + lean, tailY);
  clipCorner(grid, groupGrid, 14 + lean, tailY);

  outlineSilhouette(grid, groupGrid);

  // Slit eyes — a horizontal sliver (not paintCatchlight's round highlight;
  // reptile eyes read better flat) that widens with WORLD_SCALE instead of
  // staying a fixed 1px dot (§4 Phase 5 Step 7).
  paintDetailSquare(grid, 10, headY + 1, 'k', DETAIL_SIZE + 1, 1);
  paintDetailSquare(grid, 12, headY + 1, 'k', DETAIL_SIZE + 1, 1);
  // Hood eye-spot markings (real cobra-hood pattern).
  const hoodRamp = getMaterialRamp(bodyColor);
  paintPixel(grid, 5, headY + 2, hoodRamp.highlight);
  paintPixel(grid, 16, headY + 2, hoodRamp.highlight);
  // Scale-glint stipple across the torso — a staggered highlight dot per
  // "row" of scales instead of one flat shaded rect.
  paintPixel(grid, 8, torsoY + 1, hoodRamp.highlight);
  paintPixel(grid, 11, torsoY + 1, hoodRamp.highlight);
  paintPixel(grid, 14, torsoY + 1, hoodRamp.highlight);
  paintPixel(grid, 9, torsoY + 3, hoodRamp.highlight);
  paintPixel(grid, 12, torsoY + 3, hoodRamp.highlight);
  // Forked tongue flick, just under the head.
  paintPixel(grid, 9, headY + 3, 'r');
  paintPixel(grid, 11, headY + 3, 'r');

  return toStrings(grid);
}

// --- Constrictor builder (22x30) — bulky, armored naga variant (Phase 2) --
// Distinct from the shared buildNaga() rig: a wider hood, a light-grey
// armor-plate band across the torso, and a thicker tail, so Constrictor
// reads as "bulky and armored" rather than just another recolored grunt.
function buildConstrictorNaga({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 22 * WORLD_SCALE;
  const H = 30 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const headY = 3 + crouch;
  paintShadedRect(grid, groupGrid, 3, headY + 1, 5, 3, bodyColor);
  paintShadedRect(grid, groupGrid, 14, headY + 1, 5, 3, bodyColor);
  clipCorner(grid, groupGrid, 3, headY + 3);
  clipCorner(grid, groupGrid, 18, headY + 3);
  paintShadedRect(grid, groupGrid, 7, headY, 7, 4, skin);
  clipCorner(grid, groupGrid, 7, headY);
  clipCorner(grid, groupGrid, 13, headY);
  paintFlatRect(grid, groupGrid, 7, headY, 7, 1, accent);

  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 5, torsoY, 12, 8, bodyColor);
  // Armor-plate band (light grey) instead of a plain dark waistline.
  paintFlatRect(grid, groupGrid, 5, torsoY + 3, 12, 2, 'l');
  paintShadedRect(grid, groupGrid, 5, torsoY + 6, 12, 2, bodyDark);
  clipCorner(grid, groupGrid, 5, torsoY);
  clipCorner(grid, groupGrid, 16, torsoY);

  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 2, torsoY + 2 + Math.max(0, swing), 3, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 17, torsoY + 2 + Math.max(0, -swing), 3, 5, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 2, torsoY + 3, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 17, torsoY, 5, 3, bodyColor);
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 2, torsoY, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 17, torsoY - 1, 5, 3, bodyColor);
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 4, torsoY, 4, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 14, torsoY, 4, 5, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 2, torsoY + 2, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 17, torsoY + 1, 5, 3, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 4, torsoY - 1, 3, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 15, torsoY - 1, 3, 5, bodyColor);
  }

  // Thick coiled tail — wider segments than the shared naga rig.
  const lean = legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0;
  const tailY = torsoY + 8 - crouch;
  paintShadedRect(grid, groupGrid, 6 + lean, tailY, 10, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 7 - lean, tailY + 4, 8, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 8 + lean, tailY + 8, 5, 3, bodyDark);
  clipCorner(grid, groupGrid, 6 + lean, tailY);
  clipCorner(grid, groupGrid, 15 + lean, tailY);

  outlineSilhouette(grid, groupGrid);

  paintPixel(grid, 10, headY + 1, 'k');
  paintPixel(grid, 12, headY + 1, 'k');

  return toStrings(grid);
}

// --- Mamba Ninja builder (22x30) — a naga in a shinobi mask (Phase 2) -----
// Mirrors the player's own ninja rather than reading as another grunt: a
// mask band over the lower face instead of a crest, and a sleeker hood.
// Torso/arm/tail coordinates match buildNaga()'s exactly — only the head
// reads differently.
function buildMambaNaga({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 22 * WORLD_SCALE;
  const H = 30 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const headY = 3 + crouch;
  paintShadedRect(grid, groupGrid, 5, headY + 1, 3, 2, bodyColor);
  paintShadedRect(grid, groupGrid, 14, headY + 1, 3, 2, bodyColor);
  clipCorner(grid, groupGrid, 5, headY + 2);
  clipCorner(grid, groupGrid, 16, headY + 2);
  paintShadedRect(grid, groupGrid, 7, headY, 7, 4, skin);
  clipCorner(grid, groupGrid, 7, headY);
  clipCorner(grid, groupGrid, 13, headY);
  // Mask band over the lower face instead of a crest across the forehead.
  paintFlatRect(grid, groupGrid, 7, headY + 2, 7, 2, accent);

  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 6, torsoY, 10, 7, bodyColor);
  paintShadedRect(grid, groupGrid, 6, torsoY + 5, 10, 2, bodyDark);
  clipCorner(grid, groupGrid, 6, torsoY);
  clipCorner(grid, groupGrid, 15, torsoY);

  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 3, torsoY + 1 + Math.max(0, swing), 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY + 1 + Math.max(0, -swing), 2, 5, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 2, 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 1, 6, 2, bodyColor);
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 2, torsoY - 1, 3, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY - 2, 6, 3, bodyColor);
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 1, 3, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 13, torsoY - 1, 3, 4, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 1, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 16, torsoY, 5, 2, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 5, torsoY - 2, 2, 5, bodyColor);
    paintShadedRect(grid, groupGrid, 14, torsoY - 2, 2, 5, bodyColor);
  }

  const lean = legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0;
  const tailY = torsoY + 7 - crouch;
  paintShadedRect(grid, groupGrid, 7 + lean, tailY, 8, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 8 - lean, tailY + 4, 6, 4, bodyDark);
  paintShadedRect(grid, groupGrid, 9 + lean, tailY + 8, 3, 4, bodyDark);
  clipCorner(grid, groupGrid, 7 + lean, tailY);
  clipCorner(grid, groupGrid, 14 + lean, tailY);

  outlineSilhouette(grid, groupGrid);

  paintPixel(grid, 9, headY + 1, 'k');
  paintPixel(grid, 11, headY + 1, 'k');

  return toStrings(grid);
}

// --- Fang boss builder (44x60, native resolution — Phase 2) ---------------
// Previously scaleSprite(buildNaga(...), 2, 2): a pixel-doubled grunt, extra
// blocky at boss size. This hand-places the same proportions at native
// boss resolution, plus a spiked hood and clawed hands scaleSprite() could
// never add. Only implements the armPose values Fang's exports actually
// use (idle/walk/block/attack3).
function buildFangBoss({
  bodyColor,
  bodyDark,
  skin = 's',
  accent = 'y',
  legPhase = 0,
  armPose = 'idle',
  crouch = 0,
}) {
  const W = 44 * WORLD_SCALE;
  const H = 60 * WORLD_SCALE;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  // Detail pixels (hood spikes, claw tips) are stamped after
  // outlineSilhouette() runs below, same as every other builder's eye
  // stamps — painting them into `grid` beforehand without a matching
  // `groupGrid` entry would make outlineSilhouette() treat them as a
  // filled pixel with no known material and crash looking up its ramp.
  const details = [];

  const headY = 6 + crouch * 2;
  paintShadedRect(grid, groupGrid, 8, headY + 2, 8, 6, bodyColor);
  paintShadedRect(grid, groupGrid, 28, headY + 2, 8, 6, bodyColor);
  details.push([9, headY], [34, headY]);
  clipCorner(grid, groupGrid, 8, headY + 7);
  clipCorner(grid, groupGrid, 35, headY + 7);
  paintShadedRect(grid, groupGrid, 14, headY, 14, 8, skin);
  clipCorner(grid, groupGrid, 14, headY);
  clipCorner(grid, groupGrid, 27, headY);
  paintFlatRect(grid, groupGrid, 14, headY, 14, 2, accent);

  const torsoY = headY + 8;
  paintShadedRect(grid, groupGrid, 12, torsoY, 20, 14, bodyColor);
  paintShadedRect(grid, groupGrid, 12, torsoY + 10, 20, 4, bodyDark);
  clipCorner(grid, groupGrid, 12, torsoY);
  clipCorner(grid, groupGrid, 31, torsoY);

  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    const ly = torsoY + 2 + Math.max(0, swing) * 2;
    const ry = torsoY + 2 + Math.max(0, -swing) * 2;
    paintShadedRect(grid, groupGrid, 6, ly, 4, 10, bodyColor);
    paintShadedRect(grid, groupGrid, 34, ry, 4, 10, bodyColor);
    details.push([6, ly + 10], [37, ry + 10]);
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 4, torsoY - 2, 6, 6, bodyColor);
    paintShadedRect(grid, groupGrid, 32, torsoY - 4, 12, 6, bodyColor);
    details.push([43, torsoY - 3], [4, torsoY + 3]);
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 10, torsoY - 2, 6, 8, bodyColor);
    paintShadedRect(grid, groupGrid, 28, torsoY - 2, 6, 8, bodyColor);
  }

  const lean = legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0;
  const tailY = torsoY + 14 - crouch * 2;
  paintShadedRect(grid, groupGrid, 14 + lean * 2, tailY, 16, 8, bodyDark);
  paintShadedRect(grid, groupGrid, 16 - lean * 2, tailY + 8, 12, 8, bodyDark);
  paintShadedRect(grid, groupGrid, 18 + lean * 2, tailY + 16, 6, 6, bodyDark);
  clipCorner(grid, groupGrid, 14 + lean * 2, tailY);
  clipCorner(grid, groupGrid, 29 + lean * 2, tailY);

  outlineSilhouette(grid, groupGrid);

  for (const [x, y] of details) paintPixel(grid, x, y, 'k');
  paintPixel(grid, 20, headY + 2, 'k');
  paintPixel(grid, 21, headY + 2, 'k');
  paintPixel(grid, 24, headY + 2, 'k');
  paintPixel(grid, 25, headY + 2, 'k');

  return toStrings(grid);
}

// --- Kage (Ninja) — 16x24 -----------------------------------------------

const KAGE_BODY = { bodyColor: 'd', bodyDark: 'k', skin: 's', accent: 'r' };

// Pilot migration for the pixel-art transition (see
// TODO_PIXEL_ART_TRANSITION.md): idle/walk are the reference case for how
// every other animation gets migrated later. resolveFrames() looks for
// manifest.json entries "kage.idle" / "kage.walk" and falls back to the
// existing procedural build when they're absent — today, with no art
// shipped yet, that fallback always fires and rendering is unchanged.
const KAGE_FRAME_SIZE = { w: 18 * WORLD_SCALE, h: 26 * WORLD_SCALE };

export const KAGE_IDLE = resolveFrames('kage.idle', KAGE_FRAME_SIZE, () => [
  buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
]);

export const KAGE_WALK = resolveFrames('kage.walk', KAGE_FRAME_SIZE, () => [
  buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'walk' }),
]);

export const KAGE_JUMP_RISE = resolveFrame('kage.jumpRise', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'idle' }));
export const KAGE_JUMP_FALL = resolveFrame('kage.jumpFall', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'idle' }));
export const KAGE_LAND = resolveFrame('kage.land', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 2 }));

export const KAGE_ATTACK1 = resolveFrame('kage.attack1', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'attack1' }));
export const KAGE_ATTACK2 = resolveFrame('kage.attack2', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'attack2' }));
export const KAGE_ATTACK3 = resolveFrame('kage.attack3', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'attack3' }));

export const KAGE_JUMP_ATTACK = resolveFrame('kage.jumpAttack', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'attack2', crouch: 0 }));
export const KAGE_DASH = resolveFrame('kage.dash', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'idle', crouch: 1 }));
export const KAGE_DASH_ATTACK = resolveFrame('kage.dashAttack', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'attack3', crouch: 1 }));

export const KAGE_HURT = resolveFrame('kage.hurt', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'block', crouch: 1 }));
export const KAGE_KNOCKDOWN = resolveFrame('kage.knockdown', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }));
export const KAGE_GETUP = resolveFrame('kage.getup', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }));

export const KAGE_GRAB = resolveFrame('kage.grab', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'grab' }));
export const KAGE_CAST = resolveFrame('kage.cast', KAGE_FRAME_SIZE, () => buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'cast' }));

// --- Rikki (Mongoose) — 16x24 -----------------------------------------------

const RIKKI_BODY = { bodyColor: 'n', bodyDark: 'N', skin: 'N', accent: 'w' };

// Same pilot pattern as Kage above (see TODO_PIXEL_ART_TRANSITION.md):
// manifest.json entries "rikki.idle" / "rikki.walk" swap in real art when
// present, else fall back to the procedural build.
const RIKKI_FRAME_SIZE = { w: 22 * WORLD_SCALE, h: 30 * WORLD_SCALE };

export const RIKKI_IDLE = resolveFrames('rikki.idle', RIKKI_FRAME_SIZE, () => [
  buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle' }),
  buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
]);

export const RIKKI_WALK = resolveFrames('rikki.walk', RIKKI_FRAME_SIZE, () => [
  buildMongoose({ ...RIKKI_BODY, legPhase: 1, armPose: 'walk' }),
  buildMongoose({ ...RIKKI_BODY, legPhase: 2, armPose: 'walk' }),
  buildMongoose({ ...RIKKI_BODY, legPhase: 3, armPose: 'walk' }),
  buildMongoose({ ...RIKKI_BODY, legPhase: 2, armPose: 'walk' }),
]);

export const RIKKI_JUMP_RISE = resolveFrame('rikki.jumpRise', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 1, armPose: 'idle' }));
export const RIKKI_JUMP_FALL = resolveFrame('rikki.jumpFall', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 3, armPose: 'idle' }));
export const RIKKI_LAND = resolveFrame('rikki.land', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 2 }));

export const RIKKI_ATTACK1 = resolveFrame('rikki.attack1', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 1, armPose: 'attack1' }));
export const RIKKI_ATTACK2 = resolveFrame('rikki.attack2', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 3, armPose: 'attack2' }));
export const RIKKI_ATTACK3 = resolveFrame('rikki.attack3', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'attack3' }));

export const RIKKI_JUMP_ATTACK = resolveFrame('rikki.jumpAttack', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 2, armPose: 'attack2' }));
export const RIKKI_DASH = resolveFrame('rikki.dash', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 1, armPose: 'idle', crouch: 1 }));
export const RIKKI_DASH_ATTACK = resolveFrame('rikki.dashAttack', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 3, armPose: 'attack3', crouch: 1 }));

export const RIKKI_HURT = resolveFrame('rikki.hurt', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 2, armPose: 'block', crouch: 1 }));
export const RIKKI_KNOCKDOWN = resolveFrame('rikki.knockdown', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }));
export const RIKKI_GETUP = resolveFrame('rikki.getup', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }));

export const RIKKI_GRAB = resolveFrame('rikki.grab', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'grab' }));
export const RIKKI_CAST = resolveFrame('rikki.cast', RIKKI_FRAME_SIZE, () => buildMongoose({ ...RIKKI_BODY, legPhase: 0, armPose: 'cast' }));

// --- Viper Grunt (Snake Army) — 16x24 --------------------------------------

const GRUNT_BODY = { bodyColor: 'g', bodyDark: 'G', skin: 'G', accent: 'y' };
const GRUNT_FRAME_SIZE = { w: 22 * WORLD_SCALE, h: 30 * WORLD_SCALE };

export const GRUNT_IDLE = resolveFrames('viperGrunt.idle', GRUNT_FRAME_SIZE, () => [
  buildNaga({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle' }),
  buildNaga({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
]);

export const GRUNT_WALK = resolveFrames('viperGrunt.walk', GRUNT_FRAME_SIZE, () => [
  buildNaga({ ...GRUNT_BODY, legPhase: 1, armPose: 'walk' }),
  buildNaga({ ...GRUNT_BODY, legPhase: 2, armPose: 'walk' }),
  buildNaga({ ...GRUNT_BODY, legPhase: 3, armPose: 'walk' }),
  buildNaga({ ...GRUNT_BODY, legPhase: 2, armPose: 'walk' }),
]);

export const GRUNT_WINDUP = resolveFrame('viperGrunt.windup', GRUNT_FRAME_SIZE, () => buildNaga({ ...GRUNT_BODY, legPhase: 0, armPose: 'block' }));
export const GRUNT_ATTACK = resolveFrame('viperGrunt.attack', GRUNT_FRAME_SIZE, () => buildNaga({ ...GRUNT_BODY, legPhase: 1, armPose: 'attack1' }));
export const GRUNT_HURT = resolveFrame('viperGrunt.hurt', GRUNT_FRAME_SIZE, () => buildNaga({ ...GRUNT_BODY, legPhase: 2, armPose: 'block', crouch: 1 }));
export const GRUNT_KNOCKDOWN = resolveFrame('viperGrunt.knockdown', GRUNT_FRAME_SIZE, () => buildNaga({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }));
export const GRUNT_GETUP = resolveFrame('viperGrunt.getup', GRUNT_FRAME_SIZE, () => buildNaga({ ...GRUNT_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }));

// --- Sidewinder (Snake Army) — 16x24, lean and fast ------------------------

const SIDEWINDER_BODY = { bodyColor: 'y', bodyDark: 'o', skin: 'o', accent: 'k' };
const SIDEWINDER_FRAME_SIZE = { w: 22 * WORLD_SCALE, h: 30 * WORLD_SCALE };

export const SIDEWINDER_IDLE = resolveFrames('sidewinder.idle', SIDEWINDER_FRAME_SIZE, () => [
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle' }),
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
]);

export const SIDEWINDER_WALK = resolveFrames('sidewinder.walk', SIDEWINDER_FRAME_SIZE, () => [
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 1, armPose: 'walk' }),
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'walk' }),
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 3, armPose: 'walk' }),
  buildNaga({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'walk' }),
]);

export const SIDEWINDER_WINDUP = resolveFrame('sidewinder.windup', SIDEWINDER_FRAME_SIZE, () => buildNaga({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'block', crouch: 1 }));
export const SIDEWINDER_ATTACK = resolveFrame('sidewinder.attack', SIDEWINDER_FRAME_SIZE, () => buildNaga({ ...SIDEWINDER_BODY, legPhase: 1, armPose: 'attack3' }));
export const SIDEWINDER_HURT = resolveFrame('sidewinder.hurt', SIDEWINDER_FRAME_SIZE, () => buildNaga({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'block', crouch: 1 }));
export const SIDEWINDER_KNOCKDOWN = resolveFrame('sidewinder.knockdown', SIDEWINDER_FRAME_SIZE, () => buildNaga({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }));
export const SIDEWINDER_GETUP = resolveFrame('sidewinder.getup', SIDEWINDER_FRAME_SIZE, () => buildNaga({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }));

// --- Constrictor (Snake Army) — 22x30, bulky and armored (Phase 2: unique
// silhouette via buildConstrictorNaga, not the shared grunt rig) ----------

const CONSTRICTOR_BODY = { bodyColor: 'd', bodyDark: 'G', skin: 'G', accent: 'l' };

export const CONSTRICTOR_IDLE = [
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const CONSTRICTOR_WALK = [
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 1, armPose: 'walk' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'walk' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 3, armPose: 'walk' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'walk' }),
];

export const CONSTRICTOR_WINDUP = buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'grab' });
// Anticipation -> strike -> recoil (Phase 2), synced to the attack's actual
// hitbox-active window by enemy.js's doAttack() rather than a static pose.
export const CONSTRICTOR_ATTACK = [
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'grab' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 1, armPose: 'attack1' }),
  buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'block' }),
];
export const CONSTRICTOR_SQUEEZE = buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'grab' });
export const CONSTRICTOR_HURT = buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const CONSTRICTOR_KNOCKDOWN = buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const CONSTRICTOR_GETUP = buildConstrictorNaga({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Spitting Cobra (Snake Army) — 16x24, hooded ---------------------------

const COBRA_BODY = { bodyColor: 'p', bodyDark: 'G', skin: 'G', accent: 'c' };

export const COBRA_IDLE = [
  buildNaga({ ...COBRA_BODY, legPhase: 0, armPose: 'idle' }),
  buildNaga({ ...COBRA_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const COBRA_WALK = [
  buildNaga({ ...COBRA_BODY, legPhase: 1, armPose: 'walk' }),
  buildNaga({ ...COBRA_BODY, legPhase: 2, armPose: 'walk' }),
  buildNaga({ ...COBRA_BODY, legPhase: 3, armPose: 'walk' }),
  buildNaga({ ...COBRA_BODY, legPhase: 2, armPose: 'walk' }),
];

export const COBRA_WINDUP = buildNaga({ ...COBRA_BODY, legPhase: 0, armPose: 'cast' });
export const COBRA_ATTACK = buildNaga({ ...COBRA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 });
export const COBRA_HURT = buildNaga({ ...COBRA_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const COBRA_KNOCKDOWN = buildNaga({ ...COBRA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const COBRA_GETUP = buildNaga({ ...COBRA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Mamba Ninja (Snake Army) — 22x30, mirrors the player's ninja (Phase 2:
// unique silhouette via buildMambaNaga — a naga in a shinobi mask) --------

const MAMBA_BODY = { bodyColor: 'k', bodyDark: 'p', skin: 'G', accent: 'c' };

export const MAMBA_IDLE = [
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const MAMBA_WALK = [
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 1, armPose: 'walk' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 2, armPose: 'walk' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 3, armPose: 'walk' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 2, armPose: 'walk' }),
];

export const MAMBA_WINDUP = buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'block' });
// Anticipation -> strike -> recoil (Phase 2), same pattern as Constrictor.
export const MAMBA_ATTACK = [
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'block' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 1, armPose: 'attack1' }),
  buildMambaNaga({ ...MAMBA_BODY, legPhase: 2, armPose: 'idle' }),
];
export const MAMBA_BLOCK = buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'block', crouch: 1 });
export const MAMBA_HURT = buildMambaNaga({ ...MAMBA_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const MAMBA_KNOCKDOWN = buildMambaNaga({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const MAMBA_GETUP = buildMambaNaga({ ...MAMBA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Projectiles — 8x8 (§1.4, Commit 16) -----------------------------------

export const SHURIKEN = scaleTile([
  '........',
  '...kk...',
  '..klwk..',
  '.klwwwk.',
  'kwwwwwwk',
  '.klwwwk.',
  '..klwk..',
  '...kk...',
]);

export const VENOM_GLOB = scaleTile([
  '........',
  '..kggk..',
  '.kgGGgk.',
  'kgGyyGgk',
  'kgGyyGgk',
  '.kgGGgk.',
  '..kggk..',
  '........',
]);

// 2-frame glint alternation — cheap "spin" readable at 3x scale without a
// true rotation (a 4-point shuriken looks near-identical at 90-degree
// rotation increments anyway; what sells the spin is the highlight moving).
export const SHURIKEN_SPIN = scaleTile([
  SHURIKEN,
  [
    '........',
    '...kk...',
    '..kllk..',
    '.kwwwwk.',
    'kwlwwlwk',
    '.kwwwwk.',
    '..kllk..',
    '...kk...',
  ],
]);

// 3-frame squash/stretch wobble (§4 Juice/FX polish) so the venom glob
// reads as a wet, unstable blob instead of a static icon in flight.
export const VENOM_GLOB_WOBBLE = scaleTile([
  VENOM_GLOB,
  [
    '........',
    '.kgggk..',
    'kgGGGgk.',
    'kgGyyGgk',
    'kgGyyGgk',
    'kgGGGgk.',
    '.kgggk..',
    '........',
  ],
  [
    '...kk...',
    '..kggk..',
    '..kGGk..',
    '.kGyyGk.',
    '.kGyyGk.',
    '..kGGk..',
    '..kggk..',
    '...kk...',
  ],
]);

// --- Particle sprites — 6x6 (§4 Juice/FX polish) ---------------------------
// Small drawSprite-based frames for impact/landing FX, replacing plain
// colored rects for the two effects players see most often.

export const HIT_SPARK = scaleTile([
  [
    '..kk..',
    '.kyyk.',
    'kywwyk',
    'kywwyk',
    '.kyyk.',
    '..kk..',
  ],
  [
    '......',
    '..kk..',
    '.kwwk.',
    '.kwwk.',
    '..kk..',
    '......',
  ],
]);

export const DUST_PUFF = scaleTile([
  '......',
  '.llll.',
  'l....l',
  'l....l',
  '.llll.',
  '......',
]);

// --- Stage 1: Moonlit Rooftops tiles — 16x16 (§3 Commit 22) ----------------

export const ROOFTOP_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
]);

export const ROOFTOP_TILE_WINDOW = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'dldld..dldldldld',
  'dld..yy..dldldld',
  'dld.yyyy.dldldld',
  'dld.yyyy.dldldld',
  'dld..yy..dldldld',
  'dldld..dldldldld',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
]);

export const SKY_TILE = scaleTile([
  '................',
  '................',
  '................',
  '.......w........',
  '................',
  '................',
  '................',
  '................',
  '................',
  '.....w..........',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
]);

export const FLOOR_TILE = scaleTile([
  'llllllllllllllll',
  'l..............l',
  'l.dddddddddddd.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l..............l',
  'llllllllllllllll',
]);

// Damaged variant (§4 Environment art pass) — scattered into the floor
// layer occasionally so the fight surface stops reading as a flawless
// repeat.
export const FLOOR_TILE_CRACKED = scaleTile([
  'llllllllllllllll',
  'l..............l',
  'l.dddddddddddd.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d...k......d.l',
  'l.d....k.....d.l',
  'l.d.....k....d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l.d..........d.l',
  'l..............l',
  'llllllllllllllll',
]);

// Rooftop skyline detail props (§4): scattered into the mid layer instead
// of a uniform ROOFTOP_TILE repeat in both directions.
export const ROOFTOP_CHIMNEY_TILE = scaleTile([
  '................',
  '.....nnnn.......',
  '.....nNNn.......',
  '.....nNNn.......',
  'kkkkknnnnkkkkkkk',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
]);

export const ROOFTOP_ANTENNA_TILE = scaleTile([
  '.......k........',
  '.......k........',
  '.......k........',
  '.......k........',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
]);

export const ROOFTOP_LAUNDRY_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dddkkkkkkkkkkddd',
  'dldlwwdldlwwdldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
  'dddddddddddddddd',
  'dldldldldldldldl',
]);

// --- Stage 2: Bamboo Forest tiles — 16x16 (§3 Commit 28) -------------------
// Dusk sky, layered bamboo silhouettes, a dirt-and-grass floor.

export const DUSK_SKY_TILE = scaleTile([
  'oooooooooooooooo',
  'oooooooooooooooo',
  'pppppppppppppppp',
  'pppppppppppppppp',
  'pppppppppppppppp',
  'dddddddddddddddd',
  'dddddddddddddddd',
  'dddddddddddddddd',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
]);

export const BAMBOO_STALK_TILE = scaleTile([
  '......kk........',
  '......GG........',
  '......GG........',
  '......gg........',
  'kk....gg........',
  'GG....gg....kk..',
  'GG....gg....GG..',
  'gg....gg....GG..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
]);

export const FOREST_FLOOR_TILE = scaleTile([
  'GGGGGGGGGGGGGGGG',
  'G..............G',
  'G.n....n.......G',
  'G..............G',
  'G......n......nG',
  'G..............G',
  'Gn.............G',
  'G..............G',
  'G..............G',
  'G.....n........G',
  'G..............G',
  'G..n.......n...G',
  'G..............G',
  'G..............G',
  'G..............G',
  'GGGGGGGGGGGGGGGG',
]);

// Moss-patch variant (§4) scattered into the floor layer for the same
// reason as Stage 1's FLOOR_TILE_CRACKED.
export const FOREST_FLOOR_MOSS_TILE = scaleTile([
  'GGGGGGGGGGGGGGGG',
  'G..............G',
  'G.n....n.......G',
  'G..............G',
  'G......n......nG',
  'G..............G',
  'Gn.............G',
  'G..ggg.........G',
  'G..ggg.........G',
  'G.....n........G',
  'G..............G',
  'G..n.......n...G',
  'G..............G',
  'G..............G',
  'G..............G',
  'GGGGGGGGGGGGGGGG',
]);

// Hanging paper lantern (§4) scattered into the mid layer between bamboo
// stalks instead of a uniform BAMBOO_STALK_TILE repeat.
export const BAMBOO_LANTERN_TILE = scaleTile([
  '......kk..oo....',
  '......GG.oyyo...',
  '......GG.oyyo...',
  '......gg..oo....',
  'kk....gg........',
  'GG....gg....kk..',
  'GG....gg....GG..',
  'gg....gg....GG..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
  'gg....gg....gg..',
]);

// --- Stage 3: Serpent Temple tiles — 16x16 (§3 Commit 28) ------------------
// Torch-lit stone interior, orange/black palette, pillared background.

export const TEMPLE_WALL_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd..............d',
  'd..............d',
  'd.oo........oo.d',
  'd.oo........oo.d',
  'd..............d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd..............d',
  'd..............d',
  'd..............d',
  'd..............d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
]);

export const TEMPLE_PILLAR_TILE = scaleTile([
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
]);

// Carved-relief variant (§4) alternated in so the pillar row doesn't read
// as one column stamped over and over.
export const TEMPLE_PILLAR_CARVED_TILE = scaleTile([
  '.....dddd.......',
  '.....dddd.......',
  '.....dldd.......',
  '.....ddld.......',
  '.....dddd.......',
  '.....dldd.......',
  '.....ddld.......',
  '.....dddd.......',
  '.....dldd.......',
  '.....ddld.......',
  '.....dddd.......',
  '.....dldd.......',
  '.....ddld.......',
  '.....dddd.......',
  '.....dddd.......',
  '.....dddd.......',
]);

// Large lit torch (§4) scattered into the far wall layer for variety
// alongside the small paired torch marks TEMPLE_WALL_TILE already has.
export const TEMPLE_TORCH_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd......yy......d',
  'd.....oyyo.....d',
  'd.oo..oooo..oo.d',
  'd.oo...kk...oo.d',
  'd......kk......d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd..............d',
  'd..............d',
  'd..............d',
  'd..............d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
]);

export const TEMPLE_FLOOR_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
]);

// Cracked-flagstone variant (§4).
export const TEMPLE_FLOOR_CRACKED_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.ddkdd.dd.ddk',
  'k.d..dk.d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
  'kkkkkkkkkkkkkkkk',
  'k.d..d..d..d..dk',
  'kdd.dd.dd.dd.ddk',
  'k.d..d..d..d..dk',
]);

// --- Stage 4: The Coil Fortress tiles — 16x16 (§3 Commit 28) ---------------
// Red/black palette, lava glow background, the final approach.

export const LAVA_GLOW_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkrkkkkkkkkkrkkk',
  'kkrkkkkrkkkkrkkk',
  'kkorkkkrokkkorkk',
  'korrkkkrrokkorrk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
  'kkkkkkkkkkkkkkkk',
]);

export const FORTRESS_WALL_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd.rr.......rr..d',
  'd.rr.......rr..d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd..rr.......rr.d',
  'd..rr.......rr.d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd.rr.......rr..d',
  'd.rr.......rr..d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
]);

// Hanging spiked chain (§4) scattered into the mid wall layer for menace
// and variety against the plain brick repeat.
export const FORTRESS_SPIKE_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd.rr..kk...rr..d',
  'd.rr...r...rr..d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd..rr.......rr.d',
  'd..rr.......rr.d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
  'dddddddddddddddd',
  'd.rr.......rr..d',
  'd.rr.......rr..d',
  'dddddddddddddddd',
  'kkkkkkkkkkkkkkkk',
]);

export const FORTRESS_FLOOR_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'k.d..........d.k',
  'k.d..rrrrrr..d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..rrrrrr..d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k..............k',
  'kkkkkkkkkkkkkkkk',
]);

// Brighter pulsing-rune variant (§4) scattered into the floor layer.
export const FORTRESS_FLOOR_GLOW_TILE = scaleTile([
  'kkkkkkkkkkkkkkkk',
  'k.d..........d.k',
  'k.d..oyyyyo..d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k.d..oyyyyo..d.k',
  'k.d..........d.k',
  'k.d..........d.k',
  'k..............k',
  'kkkkkkkkkkkkkkkk',
]);

// --- Fang (Stage 1 boss, Constrictor variant) — 44x60, native resolution
// (Phase 2: buildFangBoss(), not scaleSprite(buildNaga(...), 2, 2)) --------

const FANG_BODY = { bodyColor: 'd', bodyDark: 'G', skin: 'G', accent: 'r' };

export const FANG_IDLE = [
  buildFangBoss({ ...FANG_BODY, legPhase: 0, armPose: 'idle' }),
  buildFangBoss({ ...FANG_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];
export const FANG_WALK = [
  buildFangBoss({ ...FANG_BODY, legPhase: 1, armPose: 'walk' }),
  buildFangBoss({ ...FANG_BODY, legPhase: 2, armPose: 'walk' }),
  buildFangBoss({ ...FANG_BODY, legPhase: 3, armPose: 'walk' }),
  buildFangBoss({ ...FANG_BODY, legPhase: 2, armPose: 'walk' }),
];
export const FANG_TELEGRAPH = buildFangBoss({ ...FANG_BODY, legPhase: 0, armPose: 'block' });
// Anticipation/impact in-between frames (Phase 2): each attack now has a
// visible lunge/slam pose followed by a distinct trailing pose, driven by
// enemy.js's doCharge()/doGroundpound() switching animFrame on aiTimer
// instead of holding one static pose for the whole move.
export const FANG_CHARGE = [
  buildFangBoss({ ...FANG_BODY, legPhase: 1, armPose: 'attack3' }),
  buildFangBoss({ ...FANG_BODY, legPhase: 3, armPose: 'block' }),
];
export const FANG_GROUNDPOUND = [
  buildFangBoss({ ...FANG_BODY, legPhase: 0, armPose: 'attack3', crouch: 2 }),
  buildFangBoss({ ...FANG_BODY, legPhase: 2, armPose: 'idle', crouch: 1 }),
];
export const FANG_HURT = buildFangBoss({ ...FANG_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const FANG_KNOCKDOWN = buildFangBoss({ ...FANG_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const FANG_GETUP = buildFangBoss({ ...FANG_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Twin Vipers (Stage 2 boss) — 16x24, regular-enemy scale (§3 Commit 29)-
// Deliberately NOT scaled up like the other bosses: the fight is two of
// these fighting in sync, not one giant beast.

const VIPER_BODY = { bodyColor: 'b', bodyDark: 'k', skin: 'c', accent: 'c' };

export const VIPER_IDLE = [
  buildNaga({ ...VIPER_BODY, legPhase: 0, armPose: 'idle' }),
  buildNaga({ ...VIPER_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];
export const VIPER_WALK = [
  buildNaga({ ...VIPER_BODY, legPhase: 1, armPose: 'walk' }),
  buildNaga({ ...VIPER_BODY, legPhase: 2, armPose: 'walk' }),
  buildNaga({ ...VIPER_BODY, legPhase: 3, armPose: 'walk' }),
  buildNaga({ ...VIPER_BODY, legPhase: 2, armPose: 'walk' }),
];
export const VIPER_WINDUP = buildNaga({ ...VIPER_BODY, legPhase: 0, armPose: 'block' });
export const VIPER_ATTACK = buildNaga({ ...VIPER_BODY, legPhase: 1, armPose: 'attack2' });
export const VIPER_HURT = buildNaga({ ...VIPER_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const VIPER_KNOCKDOWN = buildNaga({ ...VIPER_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const VIPER_GETUP = buildNaga({ ...VIPER_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Naga Priestess (Stage 3 boss) — 32x48 (§3 Commit 29) ------------------
// A pure spellcaster: no melee state at all, just cast poses for her curse
// bolt and the repeated summons.

const NAGA_BODY = { bodyColor: 'p', bodyDark: 'k', skin: 'G', accent: 'y' };

export const NAGA_IDLE = [
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 0, armPose: 'cast' }), 2, 2),
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 }), 2, 2),
];
export const NAGA_WALK = [
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 1, armPose: 'cast' }), 2, 2),
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 2, armPose: 'cast' }), 2, 2),
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 3, armPose: 'cast' }), 2, 2),
  scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 2, armPose: 'cast' }), 2, 2),
];
export const NAGA_WINDUP = scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 }), 2, 2);
export const NAGA_ATTACK = scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 0, armPose: 'attack3' }), 2, 2);
export const NAGA_HURT = scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 2, armPose: 'block', crouch: 1 }), 2, 2);
export const NAGA_KNOCKDOWN = scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }), 2, 2);
export const NAGA_GETUP = scaleSprite(buildNaga({ ...NAGA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }), 2, 2);

// --- General Ouroboros (Stage 4 boss, final) — 32x48 (§3 Commit 29) --------
// Phase 2 (below 50% HP) unlocks Coil Slam, drawn in a brighter accent color
// so the phase change reads visually, not just mechanically.

const OURO_BODY = { bodyColor: 'r', bodyDark: 'k', skin: 'o', accent: 'o' };
const OURO_BODY_ENRAGED = { ...OURO_BODY, accent: 'y' };

export const OURO_IDLE = [
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 0, armPose: 'idle' }), 2, 2),
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }), 2, 2),
];
export const OURO_WALK = [
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 1, armPose: 'walk' }), 2, 2),
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 3, armPose: 'walk' }), 2, 2),
  scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
];
export const OURO_TELEGRAPH = scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 0, armPose: 'block' }), 2, 2);
export const OURO_ATTACK = scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 1, armPose: 'attack3' }), 2, 2);
export const OURO_COILSLAM = scaleSprite(buildNaga({ ...OURO_BODY_ENRAGED, legPhase: 0, armPose: 'attack3', crouch: 2 }), 2, 2);
export const OURO_HURT = scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 2, armPose: 'block', crouch: 1 }), 2, 2);
export const OURO_KNOCKDOWN = scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }), 2, 2);
export const OURO_GETUP = scaleSprite(buildNaga({ ...OURO_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }), 2, 2);

// --- Breakables and pickups (§3 Commit 23) ----------------------------------

export const CRATE = scaleTile([
  '................',
  '.kkkkkkkkkkkkkk.',
  '.knNnNnNnNnNnNk.',
  '.kNnNnNnNnNnNnk.',
  '.knNnkkkkkkNnNk.',
  '.kNnNknNnNknNnk.',
  '.knNnknNnNknNnk.',
  '.kNnNknNnNknNnk.',
  '.knNnknNnNknNnk.',
  '.kNnNknNnNknNnk.',
  '.knNnknNnNknNnk.',
  '.kNnNkkkkkkNnNk.',
  '.knNnNnNnNnNnNk.',
  '.kNnNnNnNnNnNnk.',
  '.kkkkkkkkkkkkkk.',
  '................',
]);

export const BARREL = scaleTile([
  '................',
  '..kkkkkkkkkkkk..',
  '.kddddddddddddk.',
  'kdGGGGGGGGGGGGdk',
  'kdGddddddddddGdk',
  'kdGdddddddddddk.',
  'kdGdddddddddddk.',
  'kdGGGGGGGGGGGGdk',
  'kdGdddddddddddk.',
  'kdGdddddddddddk.',
  'kdGGGGGGGGGGGGdk',
  'kdddddddddddddk.',
  '.kdddddddddddk..',
  '..kkkkkkkkkkkk..',
  '................',
  '................',
]);

export const SUSHI_ICON = scaleTile([
  '........',
  '.wwwwww.',
  '.wrrrrw.',
  '.wswsw..',
  '.wswsw..',
  '.wrrrrw.',
  '.wwwwww.',
  '........',
]);

export const SCROLL_ICON = scaleTile([
  '........',
  '.yyyyyy.',
  '.y....y.',
  '.ykkkky.',
  '.ykkkky.',
  '.y....y.',
  '.yyyyyy.',
  '........',
]);

export const COIN_ICON = scaleTile([
  '........',
  '..oooo..',
  '.oyyyyo.',
  '.oyoyyo.',
  '.oyyoyo.',
  '.oyyyyo.',
  '..oooo..',
  '........',
]);

// 16x16 test sprite used to validate the pixel-art pipeline (Commit 2).
export const SHURIKEN_TEST = scaleTile([
  '................',
  '.......kk.......',
  '......kwwk......',
  '.....kwllwk.....',
  'k....kwllwk....k',
  'kk..kwllllwk..kk',
  '.kk.kwllllwk.kk.',
  '..kkkwllllwkkk..',
  '..kkkwllllwkkk..',
  '.kk.kwllllwk.kk.',
  'kk..kwllllwk..kk',
  'k....kwllwk....k',
  '.....kwllwk.....',
  '......kwwk......',
  '.......kk.......',
  '................',
]);
