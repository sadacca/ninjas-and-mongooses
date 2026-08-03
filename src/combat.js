// Hitboxes, hurtboxes, and the three-axis overlap rule (§1.1, §9 debug).
//
// A "box" here is { x, y, z, w, h, d }: x/y/z are the near corner, and
// w/h/d are extents along x/y/z respectively. Two boxes can only interact
// if all three axis ranges overlap — this is what makes z-positioning
// (front/back on the floor) matter as much as x-positioning.

import { FEEL, KNOCKBACK, PHYSICS, WORLD_SCALE } from './data.js';
import * as audio from './audio.js';
import { spawnImpactSparks } from './particles.js';

function rangesOverlap(aMin, aMax, bMin, bMax) {
  return aMin < bMax && bMin < aMax;
}

export function boxesOverlap(a, b) {
  return (
    rangesOverlap(a.x, a.x + a.w, b.x, b.x + b.w) &&
    rangesOverlap(a.z, a.z + a.d, b.z, b.z + b.d) &&
    rangesOverlap(a.y, a.y + a.h, b.y, b.y + b.h)
  );
}

const HURTBOX_DEPTH = 10 * WORLD_SCALE;

// The defending volume for any entity with x/y/z/w/h.
export function getHurtbox(entity) {
  return {
    x: entity.x - entity.w / 2,
    y: entity.y,
    z: entity.z - HURTBOX_DEPTH / 2,
    w: entity.w,
    h: entity.h,
    d: HURTBOX_DEPTH,
  };
}

const HITBOX_DEPTH = 14 * WORLD_SCALE;

// The attacking volume projected in front of an attacker, sized by reach.
// Special case: General Ouroboros's Coil Slam (§3 Commit 29) is the one
// attack in the game that isn't facing-projected — it hits all around him.
export function getAttackHitbox(attacker, reach) {
  if (attacker.state === 'coilslam') {
    return {
      x: attacker.x - reach,
      y: attacker.y,
      z: attacker.z - HITBOX_DEPTH,
      w: reach * 2,
      h: attacker.h,
      d: HITBOX_DEPTH * 2,
    };
  }
  const x = attacker.facing > 0 ? attacker.x : attacker.x - reach;
  return {
    x,
    y: attacker.y,
    z: attacker.z - HITBOX_DEPTH / 2,
    w: reach,
    h: attacker.h,
    d: HITBOX_DEPTH,
  };
}

// Applies `attackerHitbox` against every entity in `targets`, skipping any
// entity already present in `alreadyHit` (a Set), dead entities, entities
// currently invincible (last frames of knockdown getup), and anyone being
// held in a grab (playtest fix: a grab is meant to be a clean hold resolved
// only by the grabber's own knee/throw or its timeout — not something a
// second attacker can land hits, knockdowns, or knee-downs into from the
// side while it's happening). Returns the list of entities newly hit this
// call; callers should add them to `alreadyHit` themselves so a single
// attack instance can't hit twice.
export function resolveHits(attackerHitbox, targets, alreadyHit) {
  const hit = [];
  for (const target of targets) {
    if (!target.alive || target.invincible || target.beingGrabbed || alreadyHit.has(target)) continue;
    if (boxesOverlap(attackerHitbox, getHurtbox(target))) {
      hit.push(target);
    }
  }
  return hit;
}

// --- Hit reactions (§2 Commit 10): hitstop, flash, knockback, knockdown ----

// Applies damage plus the full hit-reaction package to `target`, and applies
// matching hitstop to `attacker` too ("freeze both attacker and victim").
// `finisher` (the 3rd combo hit) knocks the target down instead of just
// staggering it.
export function applyHit(target, attacker, damage, { finisher = false } = {}) {
  // Mamba Ninja blocks frontal attacks a fraction of the time (§3 Commit 17):
  // no damage, no flinch, just a clash — both sides still get a light
  // hitstop so the block reads as an actual event rather than a miss.
  if (target.tryBlock && target.tryBlock(attacker)) {
    target.hitstopTimer = FEEL.HITSTOP_NORMAL_FRAMES;
    attacker.hitstopTimer = FEEL.HITSTOP_NORMAL_FRAMES;
    return;
  }

  target.takeDamage(damage);
  audio.sfxHitConnect();
  spawnImpactSparks(target.x, target.y, target.z);

  const hitstop = finisher ? FEEL.HITSTOP_FINISHER_FRAMES : FEEL.HITSTOP_NORMAL_FRAMES;
  target.hitstopTimer = hitstop;
  attacker.hitstopTimer = hitstop;
  target.hitFlashTimer = FEEL.HIT_FLASH_FRAMES;

  // Armored targets (Constrictor) take damage and flash, but don't flinch,
  // knock back, or knock down below their armor threshold (§1.3).
  if (target.armorThreshold && damage < target.armorThreshold) return;

  // Push the target away from the attacker, along the attacker's facing.
  const dir = attacker.facing >= 0 ? 1 : -1;

  if (finisher) {
    audio.sfxKnockdown();
    target.knockedDown = true;
    target.landed = false;
    target.vy = Math.sqrt(2 * PHYSICS.GRAVITY * KNOCKBACK.FINISHER_KNOCKUP_HEIGHT);
    target.vx = dir * KNOCKBACK.FINISHER_PUSH_SPEED;
    requestShake(FEEL.SHAKE_FINISHER.px, FEEL.SHAKE_FINISHER.frames);
  } else {
    target.hurtTimer = KNOCKBACK.HURT_FRAMES;
    target.vx = dir * KNOCKBACK.NORMAL_SPEED;
    target.state = 'hurt';
  }
}

// --- Screen shake ------------------------------------------------------------

let shakeFramesLeft = 0;
let shakeMagnitude = 0;

export function requestShake(px, frames) {
  // A stronger/longer shake always wins over a weaker one in progress.
  if (px >= shakeMagnitude) {
    shakeMagnitude = px;
    shakeFramesLeft = frames;
  }
}

// Call once per logic frame to age the shake.
export function tickShake() {
  if (shakeFramesLeft > 0) shakeFramesLeft--;
  if (shakeFramesLeft === 0) shakeMagnitude = 0;
}

// Returns a random {x, y} jitter offset for the current frame's render.
export function getShakeOffset() {
  if (shakeFramesLeft <= 0) return { x: 0, y: 0 };
  return {
    x: Math.round((Math.random() * 2 - 1) * shakeMagnitude),
    y: Math.round((Math.random() * 2 - 1) * shakeMagnitude),
  };
}

// --- Full-screen flash (super activation, §3 Commit 19) ---------------------

let flashFramesLeft = 0;
let flashTotalFrames = 0;

export function requestFlash(frames) {
  flashFramesLeft = frames;
  flashTotalFrames = frames;
}

// Call once per logic frame to age the flash.
export function tickFlash() {
  if (flashFramesLeft > 0) flashFramesLeft--;
}

// 0..1, fading out linearly over the flash's duration.
export function getFlashAlpha() {
  if (flashTotalFrames <= 0) return 0;
  return flashFramesLeft / flashTotalFrames;
}

// --- Debug visualization (F1 toggle in main.js) -----------------------------

export function drawBox(ctx, box, camera, floorTop, color) {
  // Project the box's footprint (x/z) and height (y) into screen space.
  // Screen X spans the box's x-extent; screen Y spans from the top of the
  // box (near edge, y + h) down to its floor contact line (z, y).
  const screenXMin = box.x - camera.x;
  const screenXMax = box.x + box.w - camera.x;
  const screenYTop = floorTop + box.z - box.y - box.h;
  const screenYBottom = floorTop + box.z + box.d - box.y;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(screenXMin, screenYTop, screenXMax - screenXMin, screenYBottom - screenYTop);
}
