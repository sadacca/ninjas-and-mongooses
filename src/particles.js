// Lightweight particle system (§3 Commit 31): impact sparks, landing/walk
// dust, defeat poofs, and per-stage ambient particles (falling leaves,
// embers, dust motes). Particles are plain colored rects — no sprite art —
// and hard-capped so a chaotic fight can't tank the framerate or turn into
// visual noise.

import { SCREEN, WORLD_SCALE } from './data.js';
import { drawSprite } from './gfx.js';
import { HIT_SPARK, DUST_PUFF } from './sprites.js';

const MAX_PARTICLES = 100;
const MAX_AMBIENT = 40;
const SPRITE_FRAME_HOLD = 3; // logic frames per particle animation frame

let particles = []; // world-space: { x, y, z, vx, vy, life, maxLife, ...color+size or frames }
let ambientParticles = []; // screen-space, independent of camera/world position

function spawn(p) {
  if (particles.length >= MAX_PARTICLES) particles.shift();
  particles.push(p);
}

// --- World-space effects, positioned/projected like any other entity -------
// Hit-sparks and dust puffs are real drawSprite() frames (§4 Juice/FX
// polish) rather than plain colored rects — `frames`/`animFrame`/
// `animTimer` drive their in-place animation the same way Projectile does.

// Position offsets below scale with WORLD_SCALE; the small randomized
// velocity magnitudes are left as authored per the migration plan's Step 4
// (lower priority — cosmetic FX, a mismatch here is barely visible).
export function spawnImpactSparks(x, y, z) {
  for (let i = 0; i < 5; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 1.2;
    spawn({
      x, y: y + 8 * WORLD_SCALE, z, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * 0.6,
      life: 10 + Math.random() * 6, maxLife: 16,
      frames: HIT_SPARK, animFrame: 0, animTimer: 0,
    });
  }
}

export function spawnDust(x, z, count = 3) {
  for (let i = 0; i < count; i++) {
    spawn({
      x: x + (Math.random() * 8 - 4) * WORLD_SCALE, y: 0, z: z + (Math.random() * 4 - 2) * WORLD_SCALE,
      vx: Math.random() * 0.6 - 0.3, vy: 0.3 + Math.random() * 0.3,
      life: 14 + Math.random() * 8, maxLife: 22,
      frames: [DUST_PUFF], animFrame: 0, animTimer: 0,
    });
  }
}

export function spawnDefeatPoof(x, y, z) {
  for (let i = 0; i < 8; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.4 + Math.random() * 0.8;
    spawn({
      x, y: y + 10 * WORLD_SCALE, z, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * 0.5 + 0.3,
      life: 16 + Math.random() * 10, maxLife: 26,
      frames: [DUST_PUFF], animFrame: 0, animTimer: 0,
    });
  }
}

// Call once per logic frame, regardless of scene state — ages/moves every
// world-space particle.
export function tickParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life--;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    if (p.frames.length > 1) {
      p.animTimer++;
      if (p.animTimer >= SPRITE_FRAME_HOLD) {
        p.animTimer = 0;
        p.animFrame = (p.animFrame + 1) % p.frames.length;
      }
    }
  }
}

// Projects through the same camera/floor rule every entity uses (§1.1's
// screenX = x - camera.x, screenY = floorTop + z - y), centering each
// sprite frame on the particle's position.
export function drawParticles(ctx, camera, floorTop) {
  for (const p of particles) {
    const frame = p.frames[p.animFrame];
    const w = frame[0].length;
    const h = frame.length;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    drawSprite(ctx, frame, p.x - camera.x - w / 2, floorTop + p.z - p.y - h / 2);
  }
  ctx.globalAlpha = 1;
}

// --- Ambient background particles ------------------------------------------
// Pure screen-space atmosphere, independent of camera/world position —
// falling leaves (forest), rising embers (fortress), drifting dust motes
// (rooftops/temple). One low spawn rate per stage keeps this from ever
// reading as noisy.

const AMBIENT_STYLES = {
  'Moonlit Rooftops': { color: '#9090a8', vyRange: [0.15, 0.3], vxRange: [-0.05, 0.05], rate: 0.02 },
  'Bamboo Forest': { color: '#4ca832', vyRange: [0.2, 0.4], vxRange: [-0.3, 0.1], rate: 0.05 },
  'Serpent Temple': { color: '#f08030', vyRange: [-0.1, 0.1], vxRange: [-0.05, 0.05], rate: 0.02 },
  'The Coil Fortress': { color: '#d03030', vyRange: [-0.5, -0.2], vxRange: [-0.1, 0.1], rate: 0.06 },
};

function lerpRange([lo, hi]) {
  return lo + Math.random() * (hi - lo);
}

// Call once per logic frame during gameplay, passing the current stage's
// name (keys AMBIENT_STYLES above — unknown names simply spawn nothing).
export function tickAmbientParticles(stageName) {
  const style = AMBIENT_STYLES[stageName];
  if (style && ambientParticles.length < MAX_AMBIENT && Math.random() < style.rate) {
    ambientParticles.push({
      x: Math.random() * SCREEN.W,
      y: Math.random() * SCREEN.H * 0.6,
      vx: lerpRange(style.vxRange),
      vy: lerpRange(style.vyRange),
      life: 200 + Math.random() * 200,
      color: style.color,
    });
  }

  for (let i = ambientParticles.length - 1; i >= 0; i--) {
    const p = ambientParticles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life--;
    if (p.life <= 0 || p.y < -4 * WORLD_SCALE || p.y > SCREEN.H + 4 * WORLD_SCALE) ambientParticles.splice(i, 1);
  }
}

export function drawAmbientParticles(ctx) {
  for (const p of ambientParticles) {
    ctx.globalAlpha = Math.min(1, p.life / 60);
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  ctx.globalAlpha = 1;
}
