// Base entity: the 2.5D beat-'em-up plane (x, z, y) + simple physics, plus
// the shared hit-reaction pipeline (hitstop, hit flash, knockback, knockdown)
// every combatant (players, enemies, the training dummy) goes through.
//
// x = horizontal world position
// z = depth on the floor, clamped to [FLOOR.Z_MIN, FLOOR.Z_MAX] (0 = front, 48 = back)
// y = height off the ground (0 = standing), only affected by gravity

import { PHYSICS, FLOOR, FEEL, KNOCKBACK, PROJECTILE, WORLD_SCALE } from './data.js';

export class Entity {
  constructor({ x = 0, y = 0, z = 0, w = 16 * WORLD_SCALE, h = 24 * WORLD_SCALE, facing = 1 } = {}) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.w = w;
    this.h = h;
    this.facing = facing; // 1 = facing right, -1 = facing left
    this.state = 'idle';
    this.hp = 100;
    this.alive = true;

    // Hit-reaction state, shared by every subclass (§2 Commit 10).
    this.hitstopTimer = 0;   // both attacker and victim freeze for this many frames
    this.hitFlashTimer = 0;  // render as solid white while > 0
    this.hurtTimer = 0;      // light hitstun (non-finisher hits)
    this.knockedDown = false;
    this.landed = false;     // has the knockdown arc touched the floor yet
    this.getupTimer = 0;
    this.invincible = false; // true during the last frames of getup

    // Grab/throw state, shared by every subclass (§3 Commit 12).
    this.attacking = false;
    this.beingGrabbed = false; // held by a grabber; position is driven externally
    this.thrown = false;
    this.thrownTimer = 0;
    this.thrownBy = null;

    // Grab-and-squeeze state (§3 Commit 15, Constrictor). Set externally by
    // the grabbing enemy; updateSqueezed() is where the victim (Player)
    // implements mashing free.
    this.squeezedBy = null;
  }

  // No-op by default; Player overrides this to handle mashing free.
  updateSqueezed(dt) {}

  // Per-frame logic hook for subclasses (input handling, AI). Runs only
  // when the entity isn't frozen, hitstunned, or knocked down.
  updateBehavior(dt) {}

  // Per-frame hook that runs after physics every frame regardless of state
  // (e.g. animation advancement).
  postPhysics(dt) {}

  update(dt) {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer--;
      return; // fully frozen: no physics, no behavior, no animation
    }

    if (this.beingGrabbed) {
      // Position/state is driven by the grabber each frame, but timers that
      // age every frame regardless of state (hit flash in particular) must
      // still decay here — otherwise a target hit right before being grabbed
      // stays stuck flashing white for the whole grab (mirrors the
      // squeezedBy branch below, which already does this).
      if (this.hitFlashTimer > 0) this.hitFlashTimer--;
      this.postPhysics(dt);
      return;
    }

    if (this.squeezedBy) {
      this.updateSqueezed(dt);
      if (this.hitFlashTimer > 0) this.hitFlashTimer--;
      this.postPhysics(dt);
      return;
    }

    if (this.thrown) {
      this.updateThrown();
    } else if (this.knockedDown) {
      this.updateKnockdown();
    } else if (this.hurtTimer > 0) {
      this.updateHurt();
    } else {
      this.updateBehavior(dt);
    }

    this.x += this.vx;
    this.z += this.vz;
    this.y += this.vy;

    if (this.y > 0) {
      this.vy -= PHYSICS.GRAVITY;
    } else {
      this.y = 0;
      this.vy = 0;
      if (this.knockedDown && !this.landed) {
        this.landed = true;
        this.vx = 0;
        this.vz = 0;
        this.getupTimer = FEEL.KNOCKDOWN_GETUP_FRAMES;
      }
    }

    if (this.z < FLOOR.Z_MIN) this.z = FLOOR.Z_MIN;
    if (this.z > FLOOR.Z_MAX) this.z = FLOOR.Z_MAX;

    if (this.hitFlashTimer > 0) this.hitFlashTimer--;

    this.postPhysics(dt);
  }

  updateHurt() {
    this.hurtTimer--;
    if (this.hurtTimer <= 0) {
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
    } else {
      this.vx *= KNOCKBACK.NORMAL_FRICTION;
      this.vz *= KNOCKBACK.NORMAL_FRICTION;
      this.state = 'hurt';
    }
  }

  updateKnockdown() {
    if (!this.landed) {
      this.vx *= KNOCKBACK.NORMAL_FRICTION;
      this.state = 'knockdown';
      this.invincible = false;
      return;
    }
    this.getupTimer--;
    this.invincible = this.getupTimer > 0 && this.getupTimer <= FEEL.KNOCKDOWN_INVINCIBLE_FRAMES;
    this.state = this.invincible ? 'getup' : 'knockdown';
    if (this.getupTimer <= 0) {
      this.knockedDown = false;
      this.landed = false;
      this.invincible = false;
      this.state = 'idle';
    }
  }

  updateThrown() {
    this.thrownTimer--;
    this.state = 'thrown';
    if (this.thrownTimer <= 0) this.endThrow();
  }

  // Stops a throw in flight (timer expiry or collision with another entity)
  // and settles the entity into the shared knockdown/getup recovery.
  endThrow() {
    this.thrown = false;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.knockedDown = true;
    this.landed = true;
    this.getupTimer = FEEL.KNOCKDOWN_GETUP_FRAMES;
    this.state = 'knockdown';
  }

  // Base damage application. Called by combat.js's applyHit(), which also
  // drives hitstop/flash/knockback — don't call this directly for combat hits.
  takeDamage(amount) {
    if (!this.alive) return;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
  }

  // Screen-space position, per the projection rule in the design doc.
  screenPos(camera, floorTop) {
    return {
      x: this.x - camera.x,
      y: floorTop + this.z - this.y,
    };
  }
}

// Sorts entities by z ascending, so lower z (nearer camera) draws last (on top).
export function depthSort(entities) {
  return [...entities].sort((a, b) => a.z - b.z);
}

// Generic projectile (venom glob, shuriken, ...) — §1.4/§3 Commit 16.
// Travels in a straight line at constant velocity, is destroyed by a
// player's attack hitbox, and damages whatever it hits otherwise. `owner`
// is excluded from its own collision so it can't hit whoever fired it.
export class Projectile extends Entity {
  constructor({
    x = 0, y = 0, z = 0, vx = 0, vz = 0, w = 8 * WORLD_SCALE, h = 8 * WORLD_SCALE, damage = 6, owner = null,
    sprite = null, lifeFrames = 120, refundAmount = 0,
  } = {}) {
    super({ x, y, z, w, h, facing: vx >= 0 ? 1 : -1 });
    this.vx = vx;
    this.vz = vz;
    this.damage = damage;
    this.owner = owner;
    // `sprite` may be a single frame (array of row-strings) or a list of
    // frames (array of arrays) for in-flight animation (spin/wobble, §4
    // Juice/FX polish) — detect by checking whether the first element is
    // itself an array rather than a row-string.
    this.frames = Array.isArray(sprite) && Array.isArray(sprite[0]) ? sprite : [sprite];
    this.animFrame = 0;
    this.animTimer = 0;
    this.lifeTimer = lifeFrames;
    this.destroyed = false;
    this.hitTargets = new Set(); // hits at most one target before being destroyed
    // Refunded to `owner` if this projectile connects (§3 Commit 18's
    // "HP cost is not applied if the special connects" rule).
    this.refundAmount = refundAmount;
  }

  updateBehavior() {
    this.lifeTimer--;
    if (this.lifeTimer <= 0) this.destroyed = true;
    if (this.frames.length > 1) {
      this.animTimer++;
      if (this.animTimer >= PROJECTILE.FRAME_HOLD) {
        this.animTimer = 0;
        this.animFrame = (this.animFrame + 1) % this.frames.length;
      }
    }
  }

  getSprite() {
    return this.frames[this.animFrame];
  }
}

// A stationary target used to verify hit detection and hit-feel in isolation
// (Commits 9-10's acceptance criteria). Not used once real enemies exist.
export class TrainingDummy extends Entity {
  constructor(opts = {}) {
    super({ w: 16 * WORLD_SCALE, h: 24 * WORLD_SCALE, ...opts });
    this.hp = 9999;
    this.maxHp = 9999;
    this.hitCount = 0;
  }

  takeDamage(amount) {
    this.hitCount++;
    this.hp -= amount;
  }
}

// A breakable crate/barrel (§3 Commit 23). Takes damage through the normal
// combat pipeline; main.js spawns a Pickup at its position the moment it
// dies, keyed by `dropType`.
export class Breakable extends Entity {
  constructor(opts = {}) {
    // Matches CRATE/BARREL's 16x16 sprite canvas (sprites.js) — these two
    // must move together whenever sprite canvases scale too (§4 Phase 5
    // Step 5), not just this default in isolation.
    super({ w: 16 * WORLD_SCALE, h: 16 * WORLD_SCALE, ...opts });
    this.hp = opts.hp ?? 8;
    this.maxHp = this.hp;
    this.dropType = opts.dropType ?? null; // 'sushi' | 'scroll' | 'coin' | null
    this.sprite = opts.sprite ?? null;
    this.dropped = false; // guards against spawning its drop more than once
  }

  getSprite() {
    return this.sprite;
  }
}

// An item sitting on the floor that a player collects by walking over it
// (§3 Commit 23). Despawns after lifeFrames if never collected.
export class Pickup extends Entity {
  constructor(opts = {}) {
    // Matches SUSHI_ICON/SCROLL_ICON/COIN_ICON's 8x8 sprite canvas — same
    // note as Breakable above.
    super({ w: 8 * WORLD_SCALE, h: 8 * WORLD_SCALE, ...opts });
    this.kind = opts.kind; // 'sushi' | 'scroll' | 'coin'
    this.sprite = opts.sprite ?? null;
    this.lifeTimer = opts.lifeFrames ?? 600;
  }

  updateBehavior() {
    this.lifeTimer--;
    if (this.lifeTimer <= 0) this.alive = false;
  }

  getSprite() {
    return this.sprite;
  }
}
