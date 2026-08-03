// Player characters: movement, animation, and combat state.
// Commit 6: walking. Commit 7: jumping. Commit 8: 3-hit combo.
// Commit 11: jump attack, dash, dash attack.

import { Entity } from './entity.js';
import { CHARACTERS, PHYSICS, PLAYER_MOVEMENT, FEEL, ATTACK, SPECIAL_MOVES, GRAB, CONSTRICTOR_AI, SPECIAL, SUPER, HUD, WORLD_SCALE } from './data.js';
import { isDown, justPressed, isBuffered, consumeBuffered } from './input.js';
import { getAttackHitbox, getHurtbox, boxesOverlap, requestShake, requestFlash } from './combat.js';
import * as audio from './audio.js';
import { spawnDust } from './particles.js';
import {
  KAGE_IDLE, KAGE_WALK, KAGE_JUMP_RISE, KAGE_JUMP_FALL, KAGE_LAND,
  KAGE_ATTACK1, KAGE_ATTACK2, KAGE_ATTACK3, KAGE_JUMP_ATTACK,
  KAGE_DASH, KAGE_DASH_ATTACK, KAGE_GRAB, KAGE_CAST,
  KAGE_HURT, KAGE_KNOCKDOWN, KAGE_GETUP,
  RIKKI_IDLE, RIKKI_WALK, RIKKI_JUMP_RISE, RIKKI_JUMP_FALL, RIKKI_LAND,
  RIKKI_ATTACK1, RIKKI_ATTACK2, RIKKI_ATTACK3, RIKKI_JUMP_ATTACK,
  RIKKI_DASH, RIKKI_DASH_ATTACK, RIKKI_GRAB, RIKKI_CAST,
  RIKKI_HURT, RIKKI_KNOCKDOWN, RIKKI_GETUP,
  SHURIKEN_SPIN,
} from './sprites.js';

const IDLE_FRAME_HOLD = 20; // logic frames per idle animation frame (slow)
const WALK_FRAME_HOLD = 6;  // logic frames per walk-cycle frame
const HOLD_STATIC = 1e9;    // effectively "don't cycle" for single-frame poses

const SPRITE_SETS = {
  kage: {
    idle: KAGE_IDLE,
    walk: KAGE_WALK,
    jumpRise: [KAGE_JUMP_RISE],
    jumpFall: [KAGE_JUMP_FALL],
    land: [KAGE_LAND],
    attack1: [KAGE_ATTACK1],
    attack2: [KAGE_ATTACK2],
    attack3: [KAGE_ATTACK3],
    jumpAttack: [KAGE_JUMP_ATTACK],
    dash: [KAGE_DASH],
    dashAttack: [KAGE_DASH_ATTACK],
    grab: [KAGE_GRAB],
    cast: [KAGE_CAST],
    hurt: [KAGE_HURT],
    knockdown: [KAGE_KNOCKDOWN],
    getup: [KAGE_GETUP],
  },
  rikki: {
    idle: RIKKI_IDLE,
    walk: RIKKI_WALK,
    jumpRise: [RIKKI_JUMP_RISE],
    jumpFall: [RIKKI_JUMP_FALL],
    land: [RIKKI_LAND],
    attack1: [RIKKI_ATTACK1],
    attack2: [RIKKI_ATTACK2],
    attack3: [RIKKI_ATTACK3],
    jumpAttack: [RIKKI_JUMP_ATTACK],
    dash: [RIKKI_DASH],
    dashAttack: [RIKKI_DASH_ATTACK],
    grab: [RIKKI_GRAB],
    cast: [RIKKI_CAST],
    hurt: [RIKKI_HURT],
    knockdown: [RIKKI_KNOCKDOWN],
    getup: [RIKKI_GETUP],
  },
};

const ATTACK_DURATIONS = {
  1: ATTACK.HIT1_FRAMES,
  2: ATTACK.HIT2_FRAMES,
  3: ATTACK.FINISHER_FRAMES,
};

// Kage is an 18x26 humanoid; Rikki is a bigger 22x30 mongoose (Phase 1) so
// the animal build reads as physically bulkier next to the ninja's frame.
const PLAYER_SIZE = {
  kage: { w: 18 * WORLD_SCALE, h: 26 * WORLD_SCALE },
  rikki: { w: 22 * WORLD_SCALE, h: 30 * WORLD_SCALE },
};

export class Player extends Entity {
  constructor(charId, playerNum, opts = {}) {
    const stats = CHARACTERS[charId];
    const size = PLAYER_SIZE[charId];
    super({ x: opts.x ?? 0, z: opts.z ?? 24 * WORLD_SCALE, w: size.w, h: size.h, facing: opts.facing ?? 1 });
    this.charId = charId;
    this.playerNum = playerNum;
    this.stats = stats;
    this.hp = stats.health;
    this.maxHp = stats.health;
    this.score = 0; // formalized further in Commit 30
    this.lives = HUD.START_LIVES;
    this._reviveInvincibleTimer = 0; // set by respawn() (§3 Commit 27)
    this.tookDamageThisStage = false; // §3 Commit 30's no-damage stage bonus
    this.state = 'idle';
    this.animFrame = 0;
    this.animTimer = 0;
    this.moving = false;
    this.airborne = false;
    this.landRecoveryTimer = 0;
    // v0 chosen so the parabola peaks at stats.jumpHeight px under PHYSICS.GRAVITY.
    this.jumpVelocity = Math.sqrt(2 * PHYSICS.GRAVITY * stats.jumpHeight);

    // Combo / attack state (shared by ground combo, jump attack, dash attack).
    this.attacking = false;
    this.comboStep = 0;       // 0 = no ground-combo hit in progress, 1/2/3 = current hit
    this.attackTimer = 0;
    this.attackDuration = 0;
    this.attackDamage = 0;
    this.attackKnocksDown = false;
    this.isJumpAttacking = false;
    this.comboCooldownTimer = 0; // frames since the combo chain last had input
    this.hitboxActive = false;   // true only during the attack's active frame window
    this.hitTargets = new Set(); // targets already hit by the current attack instance

    // Dash state.
    this.dashing = false;
    this.dashTimer = 0;
    this.frameCounter = 0;
    this.lastTapFrame = { left: -9999, right: -9999 };

    // Grab state.
    this.grabbing = null;
    this.grabKneeCount = 0;
    this.grabActionCooldown = 0;
    this.grabHoldTimer = 0;

    // Special (§3 Commit 18).
    this.specialActive = false;
    this.specialTimer = 0;
    this.specialCost = 0;
    this.pendingProjectiles = []; // drained into real Projectile entities by main.js

    // Super meter and super (§3 Commit 19).
    this.superMeter = 0;
    this.superActive = false;
    this.superTimer = 0;
    this.pendingSuperEffect = null; // drained by main.js's resolveSuperEffects()
  }

  // Called by Entity.update() only when not frozen (hitstop), hitstunned, or
  // knocked down — those shared reactions live in entity.js.
  //
  // A dead player still reaches here once their death-blow knockdown/getup
  // finishes (Entity doesn't gate on `alive`) — postPhysics() below either
  // respawns them immediately (lives remaining) or leaves them here inert
  // for the rest of the stage attempt (out of lives, §3 Commit 27).
  updateBehavior(dt) {
    if (!this.alive) {
      this.vx = 0;
      this.vz = 0;
      this.moving = false;
      this.state = 'knockdown';
      return;
    }
    this.frameCounter++;
    if (this.grabbing) {
      this.updateGrabbing();
      return;
    }
    if (this.specialActive) {
      this.updateSpecial();
      return;
    }
    if (this.superActive) {
      this.updateSuper();
      return;
    }
    this.handleAttack();
    this.handleDash();
    this.readMovementInput();
    this.tryStartGrab();
    this.tryStartSpecial();
    this.tryStartSuper();
  }

  // Walking-into-range grab, the special, and the super all share the "free
  // to act" gate, so each only fires when nothing else claimed the frame.
  tryStartSpecial() {
    if (this.attacking || this.dashing || this.airborne || this.landRecoveryTimer > 0) return;
    if (!justPressed(this.playerNum, 'special')) return;
    this.startSpecial();
  }

  tryStartSuper() {
    if (this.attacking || this.dashing || this.airborne || this.landRecoveryTimer > 0) return;
    if (this.superMeter < SUPER.METER_MAX) return;
    if (!justPressed(this.playerNum, 'super')) return;
    this.startSuper();
  }

  startSuper() {
    audio.sfxSuper();
    this.superMeter = 0; // empties the instant it's spent
    this.superActive = true;
    this.superTimer = 0;
    this.attacking = true;
    this.state = 'cast';
    this.animFrame = 0;
    this.animTimer = 0;
    this.invincible = true;

    requestShake(FEEL.SHAKE_SUPER.px, FEEL.SHAKE_SUPER.frames);
    requestFlash(SUPER.FLASH_FRAMES);
    // Takes effect next frame (this frame already passed Entity.update()'s
    // hitstop check) — still reads as "the super freezes the moment it fires".
    this.hitstopTimer = FEEL.HITSTOP_SUPER_FRAMES;
  }

  updateSuper() {
    this.superTimer++;
    if (this.superTimer === SUPER.IMPACT_FRAME) {
      this.pendingSuperEffect = this.buildSuperEffect();
    }
    if (this.superTimer >= SUPER.DURATION_FRAMES) {
      this.superActive = false;
      this.attacking = false;
      this.invincible = false;
      this.state = 'idle';
    }
  }

  buildSuperEffect() {
    const s = this.stats.super;
    if (s.hitsAllOnScreen) return { damage: s.damage, mode: 'all' };
    if (s.hitsNearestCount) return { damage: s.damage, mode: 'nearest', count: s.hitsNearestCount };
    return null;
  }

  // Super meter resets on death (§3 Commit 19); a life is spent too. Also
  // marks the no-damage-bonus (§3 Commit 30) forfeited for this stage —
  // main.js's loadStage() clears the flag back to false on entry.
  takeDamage(amount) {
    const wasAlive = this.alive;
    super.takeDamage(amount);
    if (amount > 0) this.tookDamageThisStage = true;
    if (wasAlive && !this.alive) {
      this.superMeter = 0;
      this.lives = Math.max(0, this.lives - 1);
    }
  }

  startSpecial() {
    audio.sfxSpecial();
    const cost = this.stats.special.hpCost;
    this.hp = Math.max(0, this.hp - cost);
    if (this.hp <= 0) this.alive = false;
    this.specialCost = cost;

    this.specialActive = true;
    this.specialTimer = 0;
    this.attacking = true; // reuses the same movement/facing lock as an attack
    // Melee-style specials (Rikki's Spin-Dash) read better as the dash pose;
    // ranged ones (Kage's shuriken spread) as the casting pose.
    this.state = this.stats.special.travelDistance ? 'dash' : 'cast';
    this.animFrame = 0;
    this.animTimer = 0;
    this.invincible = true; // frames 1-8
    this.hitTargets.clear();

    if (this.stats.special.projectileCount) {
      this.fireProjectileSpecial();
    } else if (this.stats.special.travelDistance) {
      this.attackDamage = this.stats.special.damage;
      this.attackKnocksDown = false;
    }
  }

  fireProjectileSpecial() {
    const dir = this.facing;
    const count = this.stats.special.projectileCount;
    const mid = (count - 1) / 2;
    for (let i = 0; i < count; i++) {
      this.pendingProjectiles.push({
        x: this.x + dir * (10 * WORLD_SCALE),
        y: this.h / 2,
        z: this.z + (i - mid) * SPECIAL.PROJECTILE_SPREAD_Z,
        vx: dir * SPECIAL.PROJECTILE_SPEED,
        vz: 0,
        damage: this.stats.special.damage,
        sprite: SHURIKEN_SPIN,
        owner: this,
        refundAmount: this.specialCost,
        lifeFrames: SPECIAL.PROJECTILE_LIFE_FRAMES,
      });
    }
  }

  updateSpecial() {
    this.specialTimer++;
    this.invincible = this.specialTimer <= SPECIAL.INVINCIBLE_FRAMES;

    if (this.stats.special.travelDistance) {
      // Melee-style special (Rikki's Spin-Dash): travels and hits everyone
      // in its path via the normal attack-hitbox pipeline.
      this.vx = this.facing * (this.stats.special.travelDistance / SPECIAL.DURATION_FRAMES);
      this.hitboxActive = true;
    }

    if (this.specialTimer >= SPECIAL.DURATION_FRAMES) {
      this.endSpecial();
    }
  }

  endSpecial() {
    this.specialActive = false;
    this.attacking = false;
    this.hitboxActive = false;
    this.invincible = false;
    this.vx = 0;
    this.vz = 0;
    this.state = 'idle';

    // Melee-style specials refund through the shared hitTargets set
    // (populated by main.js's resolveCombat, same as any other attack).
    // Projectile-style specials (Kage) refund per-hit in main.js instead,
    // since each shuriken resolves independently and later than this call.
    if (this.stats.special.travelDistance && this.hitTargets.size > 0) {
      this.hp = Math.min(this.maxHp, this.hp + this.specialCost);
    }
  }

  currentAttackDamage() {
    return this.attacking || this.specialActive ? this.attackDamage : 0;
  }

  // Called by main.js with the full entity list each frame, before combat
  // resolution, so grabbing can see everyone currently on screen.
  setGrabCandidates(entities) {
    this._grabCandidates = entities;
  }

  // Walking into a non-attacking, non-knocked-down, alive target grabs it
  // (§3 Commit 12). Only tried while walking and free to act.
  tryStartGrab() {
    if (this.attacking || this.dashing || this.airborne || this.landRecoveryTimer > 0) return;
    if (!this.moving || !this._grabCandidates) return;

    const box = getAttackHitbox(this, GRAB.RANGE);
    for (const target of this._grabCandidates) {
      if (target === this) continue;
      if (!target.alive || target.beingGrabbed || target.knockedDown || target.thrown || target.attacking) continue;
      if (boxesOverlap(box, getHurtbox(target))) {
        this.grabbing = target;
        target.beingGrabbed = true;
        this.grabKneeCount = 0;
        this.grabActionCooldown = 0;
        this.grabHoldTimer = 0;
        this.state = 'grab';
        this.vx = 0;
        this.vz = 0;
        return;
      }
    }
  }

  // Per-frame logic while holding a grabbed target (§3 Commit 12).
  updateGrabbing() {
    const p = this.playerNum;
    const target = this.grabbing;

    if (!target || !target.alive) {
      this.releaseGrab();
      return;
    }

    // A forgotten grab (player walked off without kneeing/throwing) would
    // otherwise hold the target hostage indefinitely, glued to the player
    // wherever they go (playtest fix).
    this.grabHoldTimer = (this.grabHoldTimer ?? 0) + 1;
    if (this.grabHoldTimer > GRAB.MAX_HOLD_FRAMES) {
      this.releaseGrab();
      return;
    }

    target.x = this.x + this.facing * GRAB.HOLD_DISTANCE;
    target.z = this.z;

    if (this.grabActionCooldown > 0) this.grabActionCooldown--;

    if (justPressed(p, 'attack') && this.grabActionCooldown <= 0) {
      // Consume the input buffer too, or this same press "leaks" into
      // starting a ground combo the instant the grab ends.
      consumeBuffered(p, 'attack');
      const dirHeld = isDown(p, 'left') || isDown(p, 'right') || isDown(p, 'up') || isDown(p, 'down');
      if (dirHeld) {
        this.throwGrabbedTarget();
        return;
      }
      if (this.grabKneeCount < GRAB.KNEE_MAX_HITS) {
        this.kneeGrabbedTarget();
      }
    }

    let ix = 0;
    let iz = 0;
    if (isDown(p, 'left')) ix -= 1;
    if (isDown(p, 'right')) ix += 1;
    if (isDown(p, 'up')) iz -= 1;
    if (isDown(p, 'down')) iz += 1;
    if (ix !== 0 && iz !== 0) {
      const inv = Math.SQRT1_2;
      ix *= inv;
      iz *= inv;
    }
    this.moving = ix !== 0 || iz !== 0;
    this.vx = ix * this.stats.walkSpeed * GRAB.GRAB_WALK_SPEED_MULT;
    this.vz = iz * this.stats.walkSpeed * GRAB.GRAB_WALK_SPEED_MULT;
    // Facing is locked for the duration of the grab (like an attack): the
    // held direction only selects knee-vs-throw, and a fixed facing keeps
    // the character's backward/forward throw direction predictable rather
    // than flipping based on whichever direction key is held.

    this.state = 'grab';
  }

  kneeGrabbedTarget() {
    const target = this.grabbing;
    target.takeDamage(GRAB.KNEE_DAMAGE);
    target.hitFlashTimer = FEEL.HIT_FLASH_FRAMES;
    this.grabKneeCount++;
    this.grabActionCooldown = GRAB.KNEE_COOLDOWN_FRAMES;
  }

  throwGrabbedTarget() {
    const target = this.grabbing;
    const throwCfg = this.stats.grabThrow;
    const dirSign = throwCfg.dir === 'forward' ? this.facing : -this.facing;

    target.beingGrabbed = false;
    target.thrown = true;
    target.thrownBy = this;
    target.thrownTimer = GRAB.THROW_FRAMES;
    target.vx = dirSign * (throwCfg.distance / GRAB.THROW_FRAMES);
    target.vz = 0;
    target.vy = 0;

    this.grabbing = null;
    this.grabKneeCount = 0;
    this.state = 'idle';
  }

  releaseGrab() {
    if (this.grabbing) this.grabbing.beingGrabbed = false;
    this.grabbing = null;
    this.grabKneeCount = 0;
    this.state = 'idle';
  }

  // Called by Entity.update() while squeezedBy (a Constrictor) is set — the
  // player is locked in place and must mash attack to break free (§3
  // Commit 15). Overrides Entity's no-op default.
  updateSqueezed(dt) {
    this.vx = 0;
    this.vz = 0;
    this.moving = false;
    this.state = 'hurt'; // reuse the hurt pose; no dedicated squeeze art for players

    if (justPressed(this.playerNum, 'attack')) {
      this.squeezeMashCount = (this.squeezeMashCount || 0) + 1;
      if (this.squeezeMashCount >= CONSTRICTOR_AI.SQUEEZE_ESCAPE_MASHES) {
        this.squeezedBy = null;
        this.squeezeMashCount = 0;
      }
    }
  }

  postPhysics(dt) {
    // Revive with a life in reserve the instant the death-blow's knockdown
    // finishes (§3 Commit 27); with none left, they stay knocked down for
    // main.js's allPlayersOut() check to notice.
    if (!this.alive && !this.knockedDown && this.lives > 0) this.respawn();
    if (this._reviveInvincibleTimer > 0) {
      this._reviveInvincibleTimer--;
      if (this._reviveInvincibleTimer <= 0) this.invincible = false;
    }
    if (!this.knockedDown && this.hurtTimer <= 0) this.resolveLanding();
    this.advanceAnimation();

    // Dust puffs while walking (§3 Commit 31), throttled so it reads as a
    // rhythmic footstep effect rather than a constant cloud.
    if (this.state === 'walk' && !this.airborne) {
      this.walkDustTimer = (this.walkDustTimer ?? 0) - 1;
      if (this.walkDustTimer <= 0) {
        spawnDust(this.x, this.z, 1);
        this.walkDustTimer = 12;
      }
    } else {
      this.walkDustTimer = 0;
    }
  }

  respawn() {
    this.hp = this.maxHp;
    this.alive = true;
    this.superMeter = 0;
    this.invincible = true;
    this._reviveInvincibleTimer = 60;
  }

  // Returns true if the next ground-combo hit can start now (cancel window).
  cancelWindowOpen() {
    const cancelStart = this.attackDuration * (1 - FEEL.ATTACK_CANCEL_WINDOW_PCT);
    return this.attackTimer >= cancelStart;
  }

  startAttack(step) {
    audio.sfxPunch();
    this.comboStep = step;
    this.attacking = true;
    this.attackTimer = 0;
    this.attackDuration = ATTACK_DURATIONS[step];
    this.attackDamage = this.stats.comboDamage[step - 1];
    this.attackKnocksDown = step === 3;
    this.state = `attack${step}`;
    this.animFrame = 0;
    this.animTimer = 0;
    this.comboCooldownTimer = 0;
    this.hitTargets.clear();
  }

  startJumpAttack() {
    audio.sfxPunch();
    this.attacking = true;
    this.isJumpAttacking = true;
    this.comboStep = 0;
    this.attackTimer = 0;
    this.attackDamage = SPECIAL_MOVES.JUMP_ATTACK_DAMAGE;
    this.attackKnocksDown = false;
    this.state = 'jumpAttack';
    this.animFrame = 0;
    this.animTimer = 0;
    this.hitTargets.clear();
  }

  startDashAttack() {
    audio.sfxPunch();
    this.dashing = false;
    this.attacking = true;
    this.comboStep = 0;
    this.attackTimer = 0;
    this.attackDuration = SPECIAL_MOVES.DASH_ATTACK_DURATION_FRAMES;
    this.attackDamage = SPECIAL_MOVES.DASH_ATTACK_DAMAGE;
    this.attackKnocksDown = true;
    this.state = 'dashAttack';
    this.animFrame = 0;
    this.animTimer = 0;
    this.hitTargets.clear();
  }

  // currentAttackDamage() lives earlier in this class, alongside the rest of
  // the special-move state — it also needs to account for specialActive.

  handleAttack() {
    const p = this.playerNum;
    const wantsAttack = justPressed(p, 'attack') || isBuffered(p, 'attack');

    if (this.attacking) {
      this.attackTimer++;

      if (this.isJumpAttacking) {
        // Active from frame N until the player lands. Landing is detected
        // directly off `y` (set by last frame's physics) rather than the
        // `airborne`/resolveLanding bookkeeping, so this ends in the same
        // frame resolveLanding notices the touchdown and starts land recovery.
        const stillAirborne = this.y > 0 || this.vy > 0;
        this.hitboxActive = this.attackTimer >= SPECIAL_MOVES.JUMP_ATTACK_ACTIVE_START_FRAME && stillAirborne;
        if (!stillAirborne) {
          if (this.hitTargets.size === 0) audio.sfxWhiff();
          this.attacking = false;
          this.isJumpAttacking = false;
          this.hitboxActive = false;
        }
        return;
      }

      this.hitboxActive =
        this.attackTimer >= ATTACK.ACTIVE_START_FRAME && this.attackTimer <= ATTACK.ACTIVE_END_FRAME;

      if (this.state !== 'dashAttack' && this.cancelWindowOpen() && this.comboStep < 3 && wantsAttack) {
        consumeBuffered(p, 'attack');
        this.startAttack(this.comboStep + 1);
        return;
      }

      if (this.attackTimer >= this.attackDuration) {
        if (this.hitTargets.size === 0) audio.sfxWhiff();
        this.attacking = false;
        this.hitboxActive = false;
        this.comboCooldownTimer = 0;
        if (this.comboStep >= 3) this.comboStep = 0; // finisher always ends the chain
      }
      return;
    }

    // Not currently attacking: age the combo-reset window.
    if (this.comboStep > 0) {
      this.comboCooldownTimer++;
      if (this.comboCooldownTimer > FEEL.COMBO_RESET_FRAMES) {
        this.comboStep = 0;
      }
    }

    if (!wantsAttack) return;

    if (this.dashing) {
      consumeBuffered(p, 'attack');
      this.startDashAttack();
    } else if (this.airborne) {
      consumeBuffered(p, 'attack');
      this.startJumpAttack();
    } else if (this.landRecoveryTimer <= 0) {
      consumeBuffered(p, 'attack');
      this.startAttack(this.comboStep >= 3 ? 1 : this.comboStep + 1);
    }
  }

  // Double-tap left/right to dash (§3 Commit 11).
  handleDash() {
    if (this.attacking || this.knockedDown || this.hurtTimer > 0) return;

    const p = this.playerNum;

    if (this.dashing) {
      this.dashTimer--;
      if (this.dashTimer <= 0) this.dashing = false;
      return;
    }

    if (this.airborne || this.landRecoveryTimer > 0) return;

    if (justPressed(p, 'left')) {
      if (this.frameCounter - this.lastTapFrame.left <= SPECIAL_MOVES.DASH_TRIGGER_WINDOW_FRAMES) {
        this.startDash(-1);
      }
      this.lastTapFrame.left = this.frameCounter;
    }
    if (justPressed(p, 'right')) {
      if (this.frameCounter - this.lastTapFrame.right <= SPECIAL_MOVES.DASH_TRIGGER_WINDOW_FRAMES) {
        this.startDash(1);
      }
      this.lastTapFrame.right = this.frameCounter;
    }
  }

  startDash(dir) {
    this.dashing = true;
    this.dashTimer = SPECIAL_MOVES.DASH_DURATION_FRAMES;
    this.facing = dir;
    this.state = 'dash';
  }

  readMovementInput() {
    const p = this.playerNum;

    if (this.attacking) {
      // Directional facing lock (§2.10): can't turn or move during an attack.
      if (this.state !== 'jumpAttack') {
        this.vx = 0;
        this.vz = 0;
      }
      this.moving = false;
      return;
    }

    if (this.dashing) {
      this.vx = this.facing * this.stats.walkSpeed * SPECIAL_MOVES.DASH_SPEED_MULT;
      this.vz = 0;
      this.moving = true;
      return;
    }

    let ix = 0;
    let iz = 0;

    if (this.landRecoveryTimer > 0) {
      this.vx = 0;
      this.vz = 0;
      this.moving = false;
      return;
    }

    if (isDown(p, 'left')) ix -= 1;
    if (isDown(p, 'right')) ix += 1;
    if (isDown(p, 'up')) iz -= 1;
    if (isDown(p, 'down')) iz += 1;

    this.moving = ix !== 0 || iz !== 0;

    if (ix !== 0 && iz !== 0) {
      // Normalize diagonal movement so it isn't faster than cardinal movement.
      const inv = Math.SQRT1_2;
      ix *= inv;
      iz *= inv;
    }

    const speedMul = this.airborne ? PLAYER_MOVEMENT.AIRBORNE_MOVE_FACTOR : 1;
    this.vx = ix * this.stats.walkSpeed * speedMul;
    this.vz = iz * this.stats.walkSpeed * speedMul;

    if (ix > 0) this.facing = 1;
    else if (ix < 0) this.facing = -1;

    if (!this.airborne && justPressed(p, 'jump')) {
      audio.sfxJump();
      this.vy = this.jumpVelocity;
      this.airborne = true;
    }

    if (this.airborne) {
      this.state = this.vy > 0 ? 'jumpRise' : 'jumpFall';
    } else {
      this.state = this.moving ? 'walk' : 'idle';
    }
  }

  resolveLanding() {
    // By the time this runs, handleAttack() has already ended any jump
    // attack whose landing this frame's physics produced, so a simple
    // `attacking` guard is enough — ground/dash attacks never set `airborne`.
    if (this.attacking) return;
    if (this.landRecoveryTimer > 0) {
      this.landRecoveryTimer--;
      this.state = 'land';
      return;
    }
    if (this.airborne && this.y <= 0) {
      audio.sfxLand();
      spawnDust(this.x, this.z, 4);
      this.airborne = false;
      this.landRecoveryTimer = PLAYER_MOVEMENT.LAND_RECOVERY_FRAMES;
      this.state = 'land';
    }
  }

  advanceAnimation() {
    // entity.js's updateHurt()/updateKnockdown() set `state` directly
    // (bypassing startAttack()'s own animFrame reset), so a state change
    // must reset the frame index here too — otherwise animFrame can be left
    // pointing past the end of a shorter frame array (e.g. hurt has 1 frame,
    // walk has 4) and getSprite() returns undefined.
    if (this.state !== this._lastAnimState) {
      this.animFrame = 0;
      this.animTimer = 0;
      this._lastAnimState = this.state;
    }

    this.animTimer++;
    const set = SPRITE_SETS[this.charId];
    let hold = IDLE_FRAME_HOLD;
    if (this.state === 'walk') hold = WALK_FRAME_HOLD;
    else if (this.state !== 'idle') hold = HOLD_STATIC; // jump/land/attack/dash poses are static

    const frames = set[this.state] || set.idle;
    if (this.animTimer >= hold) {
      this.animTimer = 0;
      this.animFrame = (this.animFrame + 1) % frames.length;
    }
    if (this.animFrame >= frames.length) this.animFrame = 0;
  }

  getSprite() {
    const set = SPRITE_SETS[this.charId];
    const frames = set[this.state] || set.idle;
    return frames[Math.min(this.animFrame, frames.length - 1)];
  }
}
