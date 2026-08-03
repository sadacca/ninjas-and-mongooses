// Pixel-art decoder, palette, and draw helpers.

export const PALETTE = {
  '.': null,        // transparent
  'k': '#0d0d15',   // near-black outline
  'w': '#f4f4f4',   // white
  'r': '#d03030',   // red
  'o': '#f08030',   // orange
  'y': '#f8d848',   // yellow
  'g': '#4ca832',   // green
  'G': '#1f6b1f',   // dark green (snake bodies)
  'b': '#3050c8',   // blue
  'c': '#68c8f0',   // cyan
  'p': '#9040a8',   // purple
  'n': '#8b5a2b',   // brown (mongoose fur)
  'N': '#c08850',   // light brown
  's': '#f0c090',   // skin
  'd': '#404058',   // dark grey
  'l': '#9090a8',   // light grey
};

// --- Phase 0: per-material tone ramps -----------------------------------
// Lets buildHumanoid() shade a flat material color (e.g. bodyColor 'd')
// into a shadow/base/highlight ramp for a fixed upper-left light direction,
// and lets outlineSilhouette() ink outer edges with a dark shade of the
// material instead of flat black. New ramp entries are registered into
// PALETTE lazily, keyed off chars not already used by hand-authored sprites.
function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function toHex2(n) {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
}

// amount > 0 lightens toward white, amount < 0 darkens toward black.
function shadeHex(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c) => (amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  return `#${toHex2(mix(r))}${toHex2(mix(g))}${toHex2(mix(b))}`;
}

// Free single-char slots not claimed by any hand-authored sprite's palette
// usage (see PALETTE above): digits, uppercase minus G/N, a handful of
// lowercase minus the letters already in use.
const RAMP_CHARS = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  'A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M',
  'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  'a', 'e', 'f', 'h', 'i', 'j', 'm', 'q', 't', 'u', 'v', 'x', 'z',
];
let rampCursor = 0;
const materialRamps = new Map();

// Returns { shadow, base, highlight } single-char palette keys for a given
// base material char, registering the shadow/highlight shades into PALETTE
// the first time each base color is requested.
export function getMaterialRamp(baseChar) {
  let ramp = materialRamps.get(baseChar);
  if (ramp) return ramp;
  const baseHex = PALETTE[baseChar];
  const shadowChar = RAMP_CHARS[rampCursor++];
  const highlightChar = RAMP_CHARS[rampCursor++];
  PALETTE[shadowChar] = shadeHex(baseHex, -0.35);
  PALETTE[highlightChar] = shadeHex(baseHex, 0.3);
  ramp = { shadow: shadowChar, base: baseChar, highlight: highlightChar };
  materialRamps.set(baseChar, ramp);
  return ramp;
}

const spriteCache = new Map();

// Converts a string-array sprite definition into an offscreen canvas,
// keyed by object identity so repeated calls are free after the first.
function getCachedCanvas(sprite) {
  let cached = spriteCache.get(sprite);
  if (cached) return cached;
  cached = decodeSprite(sprite);
  spriteCache.set(sprite, cached);
  return cached;
}

export function decodeSprite(rows) {
  const h = rows.length;
  const w = rows[0].length;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  const imageData = octx.createImageData(w, h);
  const data = imageData.data;

  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      const hex = PALETTE[ch];
      const i = (y * w + x) * 4;
      if (!hex) {
        data[i + 3] = 0;
        continue;
      }
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }

  octx.putImageData(imageData, 0, 0);
  return off;
}

// Draws a decoded sprite at (x, y), optionally horizontally flipped.
// x/y are the top-left screen position, in integer pixels.
export function drawSprite(ctx, sprite, x, y, flipX = false) {
  const canvas = getCachedCanvas(sprite);
  const px = Math.round(x);
  const py = Math.round(y);
  if (!flipX) {
    ctx.drawImage(canvas, px, py);
  } else {
    ctx.save();
    ctx.translate(px + canvas.width, py);
    ctx.scale(-1, 1);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
  }
}

// Draws a region (sx, sy, sw, sh) of a decoded sprite scaled/positioned at
// (dx, dy, dw, dh) — used to crop a bust portrait out of a full character
// frame for the HUD (§3 Commit 25).
export function drawSpriteRegion(ctx, sprite, sx, sy, sw, sh, dx, dy, dw, dh) {
  const canvas = getCachedCanvas(sprite);
  ctx.drawImage(canvas, sx, sy, sw, sh, Math.round(dx), Math.round(dy), dw, dh);
}

// Draws a sprite entirely as solid `color` (used for hit-flash).
export function drawSpriteSilhouette(ctx, sprite, x, y, flipX, color) {
  const canvas = getCachedCanvas(sprite);
  const px = Math.round(x);
  const py = Math.round(y);
  const off = document.createElement('canvas');
  off.width = canvas.width;
  off.height = canvas.height;
  const octx = off.getContext('2d');
  octx.drawImage(canvas, 0, 0);
  octx.globalCompositeOperation = 'source-in';
  octx.fillStyle = color;
  octx.fillRect(0, 0, off.width, off.height);

  if (!flipX) {
    ctx.drawImage(off, px, py);
  } else {
    ctx.save();
    ctx.translate(px + off.width, py);
    ctx.scale(-1, 1);
    ctx.drawImage(off, 0, 0);
    ctx.restore();
  }
}
