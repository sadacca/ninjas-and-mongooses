// Optional hand-drawn pixel-art overlay for the procedural sprite pipeline.
// See assets/sprites/README.md for the authoring spec and manifest.json
// format this module reads.
//
// Design: sprites.js asks resolveFrames(key, expectedSize, buildFallback)
// for each animation. If manifest.json has an entry for `key` and its sheet
// image loaded, real art frames are returned; otherwise buildFallback() is
// called to get the existing procedural frames. This means art can land
// roster member by roster member — anything not yet in manifest.json (or
// whose sheet 404s) silently keeps its current look, so a partial art drop
// never breaks the game.
//
// A resolved art frame is a plain object `{ image, sx, sy, sw, sh }`
// pointing into a loaded spritesheet — gfx.js's getSpriteBox() treats this
// as a peer of the legacy string-grid sprite format, so draw calls
// (drawSprite / drawSpriteRegion / drawSpriteSilhouette) and every consumer
// (player.js, enemy.js, hud.js, particles.js, main.js) need no changes.

async function loadManifest() {
  try {
    const res = await fetch('assets/sprites/manifest.json');
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`[assets] failed to load sheet "${src}" referenced in manifest.json`);
      resolve(null);
    };
    img.src = src;
  });
}

const MANIFEST = await loadManifest();

// Pre-load every sheet the manifest references up front, so resolveFrames()
// itself can stay synchronous for sprites.js's top-level exports.
const sheets = {};
await Promise.all(
  [...new Set(Object.values(MANIFEST).map((entry) => entry.sheet))].map(async (src) => {
    sheets[src] = await loadImage(src);
  })
);

// Resolves one named animation to authored art frames if manifest.json has
// `key` and its sheet loaded successfully; otherwise calls buildFallback()
// for the current procedural frames. `expected` is the frame pixel size
// {w, h} the caller's hitbox/canvas already assumes (post-WORLD_SCALE) — a
// mismatch against the manifest's declared cell size is logged but doesn't
// block using the art, since a hard failure here would take the game down
// over an art-side typo.
export function resolveFrames(key, expected, buildFallback) {
  const entry = MANIFEST[key];
  if (!entry) return buildFallback();
  const image = sheets[entry.sheet];
  if (!image) return buildFallback();

  const cw = entry.cell.w;
  const ch = entry.cell.h;
  if (expected && (cw !== expected.w || ch !== expected.h)) {
    console.warn(
      `[assets] "${key}": manifest cell ${cw}x${ch} does not match expected ${expected.w}x${expected.h} — using the art anyway, but check alignment against the hitbox.`
    );
  }

  return entry.frames.map(({ col, row }) => ({
    image,
    sx: col * cw,
    sy: row * ch,
    sw: cw,
    sh: ch,
  }));
}

// True once `key` has real art loaded and ready — useful for debug overlays
// or migration tooling that wants to report art coverage.
export function hasArt(key) {
  const entry = MANIFEST[key];
  return Boolean(entry && sheets[entry.sheet]);
}
