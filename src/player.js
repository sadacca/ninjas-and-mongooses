// Player characters: movement, animation, and combat state.
// Commit 6: walking. Commit 7: jumping. Commit 8: 3-hit combo.
// Commit 11: jump attack, dash, dash attack.

import { Entity } from './entity.js';
import { CHARACTERS, PHYSICS, PLAYER_MOVEMENT, FEEL, ATTACK, SPECIAL_MOVES } from './data.js';
import { isDown, justPressed, isBuffered, consumeBuffered } from './input.js';
import {
  KAGE_IDLE, KAGE_WALK, KAGE_JUMP_RISE, KAGE_JUMP_FALL, KAGE_LAND,
  KAGE_ATTACK1, KAGE_ATTACK2, KAGE_ATTACK3, KAGE_JUMP_ATTACK,
  KAGE_DASH, KAGE_DASH_ATTACK,
  KAGE_HURT, KAGE_KNOCKDOWN, KAGE_GETUP,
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
    hurt: [KAGE_HURT],
    knockdown: [KAGE_KNOCKDOWN],
    getup: [KAGE_GETUP],
  },
};

const ATTACK_DURATIONS = {
  1: ATTACK.HIT1_FRAMES,
  2: ATTACK.HIT2_FRAMES,
  3: ATTACK.FINISHER_FRAMES,
};

export class Player extends Entity {
  constructor(charId, playerNum, opts = {}) {
    const stats = CHARACTERS[charId];
    super({ x: opts.x ?? 0, z: opts.z ?? 24, w: 16, h: 24, facing: opts.facing ?? 1 });
    this.charId = charId;
    this.playerNum = playerNum;
    this.stats = stats;
    this.hp = stats.health;
    this.maxHp = stats.health;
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
  }

  // Called by Entity.update() only when not frozen (hitstop), hitstunned, or
  // knocked down — those shared reactions live in entity.js.
  updateBehavior(dt) {
    this.frameCounter++;
    this.handleAttack();
    this.handleDash();
    this.readMovementInput();
  }

  postPhysics(dt) {
    if (!this.knockedDown && this.hurtTimer <= 0) this.resolveLanding();
    this.advanceAnimation();
  }

  // Returns true if the next ground-combo hit can start now (cancel window).
  cancelWindowOpen() {
    const cancelStart = this.attackDuration * (1 - FEEL.ATTACK_CANCEL_WINDOW_PCT);
    return this.attackTimer >= cancelStart;
  }

  startAttack(step) {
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

  currentAttackDamage() {
    return this.attacking ? this.attackDamage : 0;
  }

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
      this.airborne = false;
      this.landRecoveryTimer = PLAYER_MOVEMENT.LAND_RECOVERY_FRAMES;
      this.state = 'land';
    }
  }

  advanceAnimation() {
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
    return frames[this.animFrame];
  }
}
