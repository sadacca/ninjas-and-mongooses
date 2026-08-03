// All sprite pixel data. One character = one pixel; '.' = transparent.
// Palette indices are defined in gfx.js (see PALETTE).

import { getMaterialRamp } from './gfx.js';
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

function paintPixel(grid, x, y, color) {
  if (y >= 0 && y < grid.length && x >= 0 && x < grid[0].length) grid[y][x] = color;
}

// Paints a rect with a flat color, tagging `groupGrid` with the same color
// as the part's identity — used by outlineSilhouette() to tell a seam
// between two different parts (inked black) from a shading transition
// inside one part (inked with a material-dark outline instead).
function paintFlatRect(grid, groupGrid, x0, y0, w, h, color) {
  paintRect(grid, x0, y0, w, h, color);
  paintRect(groupGrid, x0, y0, w, h, color);
}

// Paints a rect shaded for a fixed upper-left light source: a highlight
// wash on the top/left edges, a shadow wash on the bottom/right edges, and
// the material's base tone in between. `groupGrid` is tagged with the flat
// base color throughout, so the shadow/highlight/base split within this
// rect never reads as a seam against neighboring parts.
function paintShadedRect(grid, groupGrid, x0, y0, w, h, baseChar) {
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

// --- Humanoid builder (16x24) ----------------------------------------------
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
  const W = 16;
  const H = 24;
  const grid = blankGrid(W, H);
  const groupGrid = blankGrid(W, H);

  const headY = 1 + crouch;
  // Head
  paintShadedRect(grid, groupGrid, 6, headY, 4, 4, skin);
  // Headband / ears accent
  paintFlatRect(grid, groupGrid, 5, headY, 6, 1, accent);

  // Torso
  const torsoY = headY + 4;
  paintShadedRect(grid, groupGrid, 5, torsoY, 6, 6, bodyColor);
  paintShadedRect(grid, groupGrid, 5, torsoY + 4, 6, 2, bodyDark);

  // Arms (relative to torso)
  if (armPose === 'idle' || armPose === 'walk') {
    const swing = armPose === 'walk' ? (legPhase === 1 ? -1 : legPhase === 3 ? 1 : 0) : 0;
    paintShadedRect(grid, groupGrid, 3, torsoY + 1 + Math.max(0, swing), 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 11, torsoY + 1 + Math.max(0, -swing), 2, 4, bodyColor);
  } else if (armPose === 'attack1' || armPose === 'attack2') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 2, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 11, torsoY - 1, 5, 2, bodyColor); // extended striking arm
  } else if (armPose === 'attack3') {
    paintShadedRect(grid, groupGrid, 2, torsoY - 1, 3, 2, bodyColor);
    paintShadedRect(grid, groupGrid, 11, torsoY - 2, 6, 2, bodyColor); // big finisher reach
  } else if (armPose === 'block') {
    paintShadedRect(grid, groupGrid, 4, torsoY - 1, 3, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 9, torsoY - 1, 3, 3, bodyColor);
  } else if (armPose === 'grab') {
    paintShadedRect(grid, groupGrid, 3, torsoY + 1, 2, 3, bodyColor);
    paintShadedRect(grid, groupGrid, 11, torsoY, 4, 2, bodyColor);
  } else if (armPose === 'cast') {
    paintShadedRect(grid, groupGrid, 4, torsoY - 2, 2, 4, bodyColor);
    paintShadedRect(grid, groupGrid, 10, torsoY - 2, 2, 4, bodyColor);
  }

  // Legs
  const legY = torsoY + 6;
  const legH = 6 - crouch;
  let leftOffset = 0;
  let rightOffset = 0;
  if (legPhase === 1) { leftOffset = -1; rightOffset = 1; }
  else if (legPhase === 3) { leftOffset = 1; rightOffset = -1; }

  paintShadedRect(grid, groupGrid, 5, legY + Math.max(0, leftOffset), 2, legH, bodyDark);
  paintShadedRect(grid, groupGrid, 9, legY + Math.max(0, rightOffset), 2, legH, bodyDark);

  outlineSilhouette(grid, groupGrid);

  // Eyes, stamped after outlining so they read clearly.
  paintPixel(grid, 7, headY + 2, 'k');
  paintPixel(grid, 8, headY + 2, 'k');

  return toStrings(grid);
}

// --- Kage (Ninja) — 16x24 -----------------------------------------------

const KAGE_BODY = { bodyColor: 'd', bodyDark: 'k', skin: 's', accent: 'r' };

export const KAGE_IDLE = [
  buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const KAGE_WALK = [
  buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'walk' }),
];

export const KAGE_JUMP_RISE = buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'idle' });
export const KAGE_JUMP_FALL = buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'idle' });
export const KAGE_LAND = buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 2 });

export const KAGE_ATTACK1 = buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'attack1' });
export const KAGE_ATTACK2 = buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'attack2' });
export const KAGE_ATTACK3 = buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'attack3' });

export const KAGE_JUMP_ATTACK = buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'attack2', crouch: 0 });
export const KAGE_DASH = buildHumanoid({ ...KAGE_BODY, legPhase: 1, armPose: 'idle', crouch: 1 });
export const KAGE_DASH_ATTACK = buildHumanoid({ ...KAGE_BODY, legPhase: 3, armPose: 'attack3', crouch: 1 });

export const KAGE_HURT = buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const KAGE_KNOCKDOWN = buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const KAGE_GETUP = buildHumanoid({ ...KAGE_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

export const KAGE_GRAB = buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'grab' });
export const KAGE_CAST = buildHumanoid({ ...KAGE_BODY, legPhase: 0, armPose: 'cast' });

// --- Rikki (Mongoose) — 16x24 -----------------------------------------------

const RIKKI_BODY = { bodyColor: 'n', bodyDark: 'N', skin: 'N', accent: 'w' };

export const RIKKI_IDLE = [
  buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const RIKKI_WALK = [
  buildHumanoid({ ...RIKKI_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...RIKKI_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...RIKKI_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...RIKKI_BODY, legPhase: 2, armPose: 'walk' }),
];

export const RIKKI_JUMP_RISE = buildHumanoid({ ...RIKKI_BODY, legPhase: 1, armPose: 'idle' });
export const RIKKI_JUMP_FALL = buildHumanoid({ ...RIKKI_BODY, legPhase: 3, armPose: 'idle' });
export const RIKKI_LAND = buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 2 });

export const RIKKI_ATTACK1 = buildHumanoid({ ...RIKKI_BODY, legPhase: 1, armPose: 'attack1' });
export const RIKKI_ATTACK2 = buildHumanoid({ ...RIKKI_BODY, legPhase: 3, armPose: 'attack2' });
export const RIKKI_ATTACK3 = buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'attack3' });

export const RIKKI_JUMP_ATTACK = buildHumanoid({ ...RIKKI_BODY, legPhase: 2, armPose: 'attack2' });
export const RIKKI_DASH = buildHumanoid({ ...RIKKI_BODY, legPhase: 1, armPose: 'idle', crouch: 1 });
export const RIKKI_DASH_ATTACK = buildHumanoid({ ...RIKKI_BODY, legPhase: 3, armPose: 'attack3', crouch: 1 });

export const RIKKI_HURT = buildHumanoid({ ...RIKKI_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const RIKKI_KNOCKDOWN = buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const RIKKI_GETUP = buildHumanoid({ ...RIKKI_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

export const RIKKI_GRAB = buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'grab' });
export const RIKKI_CAST = buildHumanoid({ ...RIKKI_BODY, legPhase: 0, armPose: 'cast' });

// --- Viper Grunt (Snake Army) — 16x24 --------------------------------------

const GRUNT_BODY = { bodyColor: 'g', bodyDark: 'G', skin: 'G', accent: 'y' };

export const GRUNT_IDLE = [
  buildHumanoid({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const GRUNT_WALK = [
  buildHumanoid({ ...GRUNT_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...GRUNT_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...GRUNT_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...GRUNT_BODY, legPhase: 2, armPose: 'walk' }),
];

export const GRUNT_WINDUP = buildHumanoid({ ...GRUNT_BODY, legPhase: 0, armPose: 'block' });
export const GRUNT_ATTACK = buildHumanoid({ ...GRUNT_BODY, legPhase: 1, armPose: 'attack1' });
export const GRUNT_HURT = buildHumanoid({ ...GRUNT_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const GRUNT_KNOCKDOWN = buildHumanoid({ ...GRUNT_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const GRUNT_GETUP = buildHumanoid({ ...GRUNT_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Sidewinder (Snake Army) — 16x24, lean and fast ------------------------

const SIDEWINDER_BODY = { bodyColor: 'y', bodyDark: 'o', skin: 'o', accent: 'k' };

export const SIDEWINDER_IDLE = [
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const SIDEWINDER_WALK = [
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'walk' }),
];

export const SIDEWINDER_WINDUP = buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'block', crouch: 1 });
export const SIDEWINDER_ATTACK = buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 1, armPose: 'attack3' });
export const SIDEWINDER_HURT = buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const SIDEWINDER_KNOCKDOWN = buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const SIDEWINDER_GETUP = buildHumanoid({ ...SIDEWINDER_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Constrictor (Snake Army) — 16x24, bulky and armored -------------------

const CONSTRICTOR_BODY = { bodyColor: 'd', bodyDark: 'G', skin: 'G', accent: 'l' };

export const CONSTRICTOR_IDLE = [
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const CONSTRICTOR_WALK = [
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'walk' }),
];

export const CONSTRICTOR_WINDUP = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'grab' });
export const CONSTRICTOR_ATTACK = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 1, armPose: 'attack1' });
export const CONSTRICTOR_SQUEEZE = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'grab' });
export const CONSTRICTOR_HURT = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const CONSTRICTOR_KNOCKDOWN = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const CONSTRICTOR_GETUP = buildHumanoid({ ...CONSTRICTOR_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Spitting Cobra (Snake Army) — 16x24, hooded ---------------------------

const COBRA_BODY = { bodyColor: 'p', bodyDark: 'G', skin: 'G', accent: 'c' };

export const COBRA_IDLE = [
  buildHumanoid({ ...COBRA_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...COBRA_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const COBRA_WALK = [
  buildHumanoid({ ...COBRA_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...COBRA_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...COBRA_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...COBRA_BODY, legPhase: 2, armPose: 'walk' }),
];

export const COBRA_WINDUP = buildHumanoid({ ...COBRA_BODY, legPhase: 0, armPose: 'cast' });
export const COBRA_ATTACK = buildHumanoid({ ...COBRA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 });
export const COBRA_HURT = buildHumanoid({ ...COBRA_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const COBRA_KNOCKDOWN = buildHumanoid({ ...COBRA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const COBRA_GETUP = buildHumanoid({ ...COBRA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Mamba Ninja (Snake Army) — 16x24, mirrors the player's ninja ----------

const MAMBA_BODY = { bodyColor: 'k', bodyDark: 'p', skin: 'G', accent: 'c' };

export const MAMBA_IDLE = [
  buildHumanoid({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];

export const MAMBA_WALK = [
  buildHumanoid({ ...MAMBA_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...MAMBA_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...MAMBA_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...MAMBA_BODY, legPhase: 2, armPose: 'walk' }),
];

export const MAMBA_WINDUP = buildHumanoid({ ...MAMBA_BODY, legPhase: 0, armPose: 'block' });
export const MAMBA_ATTACK = buildHumanoid({ ...MAMBA_BODY, legPhase: 1, armPose: 'attack1' });
export const MAMBA_BLOCK = buildHumanoid({ ...MAMBA_BODY, legPhase: 0, armPose: 'block', crouch: 1 });
export const MAMBA_HURT = buildHumanoid({ ...MAMBA_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const MAMBA_KNOCKDOWN = buildHumanoid({ ...MAMBA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const MAMBA_GETUP = buildHumanoid({ ...MAMBA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Projectiles — 8x8 (§1.4, Commit 16) -----------------------------------

export const SHURIKEN = [
  '........',
  '...kk...',
  '..klwk..',
  '.klwwwk.',
  'kwwwwwwk',
  '.klwwwk.',
  '..klwk..',
  '...kk...',
];

export const VENOM_GLOB = [
  '........',
  '..kggk..',
  '.kgGGgk.',
  'kgGyyGgk',
  'kgGyyGgk',
  '.kgGGgk.',
  '..kggk..',
  '........',
];

// --- Stage 1: Moonlit Rooftops tiles — 16x16 (§3 Commit 22) ----------------

export const ROOFTOP_TILE = [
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
];

export const ROOFTOP_TILE_WINDOW = [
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
];

export const SKY_TILE = [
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
];

export const FLOOR_TILE = [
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
];

// --- Stage 2: Bamboo Forest tiles — 16x16 (§3 Commit 28) -------------------
// Dusk sky, layered bamboo silhouettes, a dirt-and-grass floor.

export const DUSK_SKY_TILE = [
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
];

export const BAMBOO_STALK_TILE = [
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
];

export const FOREST_FLOOR_TILE = [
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
];

// --- Stage 3: Serpent Temple tiles — 16x16 (§3 Commit 28) ------------------
// Torch-lit stone interior, orange/black palette, pillared background.

export const TEMPLE_WALL_TILE = [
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
];

export const TEMPLE_PILLAR_TILE = [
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
];

export const TEMPLE_FLOOR_TILE = [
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
];

// --- Stage 4: The Coil Fortress tiles — 16x16 (§3 Commit 28) ---------------
// Red/black palette, lava glow background, the final approach.

export const LAVA_GLOW_TILE = [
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
];

export const FORTRESS_WALL_TILE = [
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
];

export const FORTRESS_FLOOR_TILE = [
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
];

// --- Fang (Stage 1 boss, Constrictor variant) — 32x48 (§3 Commit 24) -------

const FANG_BODY = { bodyColor: 'd', bodyDark: 'G', skin: 'G', accent: 'r' };

export const FANG_IDLE = [
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 0, armPose: 'idle' }), 2, 2),
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }), 2, 2),
];
export const FANG_WALK = [
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 1, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 3, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
];
export const FANG_TELEGRAPH = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 0, armPose: 'block' }), 2, 2);
export const FANG_CHARGE = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 1, armPose: 'attack3' }), 2, 2);
export const FANG_GROUNDPOUND = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 0, armPose: 'attack3', crouch: 2 }), 2, 2);
export const FANG_HURT = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 2, armPose: 'block', crouch: 1 }), 2, 2);
export const FANG_KNOCKDOWN = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }), 2, 2);
export const FANG_GETUP = scaleSprite(buildHumanoid({ ...FANG_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }), 2, 2);

// --- Twin Vipers (Stage 2 boss) — 16x24, regular-enemy scale (§3 Commit 29)-
// Deliberately NOT scaled up like the other bosses: the fight is two of
// these fighting in sync, not one giant beast.

const VIPER_BODY = { bodyColor: 'b', bodyDark: 'k', skin: 'c', accent: 'c' };

export const VIPER_IDLE = [
  buildHumanoid({ ...VIPER_BODY, legPhase: 0, armPose: 'idle' }),
  buildHumanoid({ ...VIPER_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }),
];
export const VIPER_WALK = [
  buildHumanoid({ ...VIPER_BODY, legPhase: 1, armPose: 'walk' }),
  buildHumanoid({ ...VIPER_BODY, legPhase: 2, armPose: 'walk' }),
  buildHumanoid({ ...VIPER_BODY, legPhase: 3, armPose: 'walk' }),
  buildHumanoid({ ...VIPER_BODY, legPhase: 2, armPose: 'walk' }),
];
export const VIPER_WINDUP = buildHumanoid({ ...VIPER_BODY, legPhase: 0, armPose: 'block' });
export const VIPER_ATTACK = buildHumanoid({ ...VIPER_BODY, legPhase: 1, armPose: 'attack2' });
export const VIPER_HURT = buildHumanoid({ ...VIPER_BODY, legPhase: 2, armPose: 'block', crouch: 1 });
export const VIPER_KNOCKDOWN = buildHumanoid({ ...VIPER_BODY, legPhase: 0, armPose: 'idle', crouch: 3 });
export const VIPER_GETUP = buildHumanoid({ ...VIPER_BODY, legPhase: 2, armPose: 'idle', crouch: 2 });

// --- Naga Priestess (Stage 3 boss) — 32x48 (§3 Commit 29) ------------------
// A pure spellcaster: no melee state at all, just cast poses for her curse
// bolt and the repeated summons.

const NAGA_BODY = { bodyColor: 'p', bodyDark: 'k', skin: 'G', accent: 'y' };

export const NAGA_IDLE = [
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 0, armPose: 'cast' }), 2, 2),
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 }), 2, 2),
];
export const NAGA_WALK = [
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 1, armPose: 'cast' }), 2, 2),
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 2, armPose: 'cast' }), 2, 2),
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 3, armPose: 'cast' }), 2, 2),
  scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 2, armPose: 'cast' }), 2, 2),
];
export const NAGA_WINDUP = scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 0, armPose: 'cast', crouch: 1 }), 2, 2);
export const NAGA_ATTACK = scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 0, armPose: 'attack3' }), 2, 2);
export const NAGA_HURT = scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 2, armPose: 'block', crouch: 1 }), 2, 2);
export const NAGA_KNOCKDOWN = scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }), 2, 2);
export const NAGA_GETUP = scaleSprite(buildHumanoid({ ...NAGA_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }), 2, 2);

// --- General Ouroboros (Stage 4 boss, final) — 32x48 (§3 Commit 29) --------
// Phase 2 (below 50% HP) unlocks Coil Slam, drawn in a brighter accent color
// so the phase change reads visually, not just mechanically.

const OURO_BODY = { bodyColor: 'r', bodyDark: 'k', skin: 'o', accent: 'o' };
const OURO_BODY_ENRAGED = { ...OURO_BODY, accent: 'y' };

export const OURO_IDLE = [
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 0, armPose: 'idle' }), 2, 2),
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 0, armPose: 'idle', crouch: 1 }), 2, 2),
];
export const OURO_WALK = [
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 1, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 3, armPose: 'walk' }), 2, 2),
  scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 2, armPose: 'walk' }), 2, 2),
];
export const OURO_TELEGRAPH = scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 0, armPose: 'block' }), 2, 2);
export const OURO_ATTACK = scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 1, armPose: 'attack3' }), 2, 2);
export const OURO_COILSLAM = scaleSprite(buildHumanoid({ ...OURO_BODY_ENRAGED, legPhase: 0, armPose: 'attack3', crouch: 2 }), 2, 2);
export const OURO_HURT = scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 2, armPose: 'block', crouch: 1 }), 2, 2);
export const OURO_KNOCKDOWN = scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 0, armPose: 'idle', crouch: 3 }), 2, 2);
export const OURO_GETUP = scaleSprite(buildHumanoid({ ...OURO_BODY, legPhase: 2, armPose: 'idle', crouch: 2 }), 2, 2);

// --- Breakables and pickups (§3 Commit 23) ----------------------------------

export const CRATE = [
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
];

export const BARREL = [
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
];

export const SUSHI_ICON = [
  '........',
  '.wwwwww.',
  '.wrrrrw.',
  '.wswsw..',
  '.wswsw..',
  '.wrrrrw.',
  '.wwwwww.',
  '........',
];

export const SCROLL_ICON = [
  '........',
  '.yyyyyy.',
  '.y....y.',
  '.ykkkky.',
  '.ykkkky.',
  '.y....y.',
  '.yyyyyy.',
  '........',
];

export const COIN_ICON = [
  '........',
  '..oooo..',
  '.oyyyyo.',
  '.oyoyyo.',
  '.oyyoyo.',
  '.oyyyyo.',
  '..oooo..',
  '........',
];

// 16x16 test sprite used to validate the pixel-art pipeline (Commit 2).
export const SHURIKEN_TEST = [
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
];
