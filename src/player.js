// Player characters: movement, animation, and combat state.
// Commit 6: walking. Commit 7: jumping. Commit 8: 3-hit combo.

import { Entity } from './entity.js';
import { CHARACTERS, PHYSICS, PLAYER_MOVEMENT, FEEL, ATTACK } from './data.js';
import { isDown, justPressed, isBuffered, consumeBuffered } from './input.js';
import {
  KAGE_IDLE, KAGE_WALK, KAGE_JUMP_RISE, KAGE_JUMP_FALL, KAGE_LAND,
  KAGE_ATTACK1, KAGE_ATTACK2, KAGE_ATTACK3,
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

    // Combo state.
    this.attacking = false;
    this.comboStep = 0;       // 0 = no combo in progress, 1/2/3 = current hit
    this.attackTimer = 0;
    this.attackDuration = 0;
    this.comboCooldownTimer = 0; // frames since the combo chain last had input
    this.hitboxActive = false;   // true only during the attack's active frame window
    this.hitTargets = new Set(); // targets already hit by the current attack instance
  }

  // Called by Entity.update() only when not frozen (hitstop), hitstunned, or
  // knocked down — those shared reactions live in entity.js.
  updateBehavior(dt) {
    this.handleAttack();
    this.readMovementInput();
  }

  postPhysics(dt) {
    if (!this.knockedDown && this.hurtTimer <= 0) this.resolveLanding();
    this.advanceAnimation();
  }

  // Returns true if the next attack hit can start now (cancel window or idle).
  cancelWindowOpen() {
    const cancelStart = this.attackDuration * (1 - FEEL.ATTACK_CANCEL_WINDOW_PCT);
    return this.attackTimer >= cancelStart;
  }

  startAttack(step) {
    this.comboStep = step;
    this.attacking = true;
    this.attackTimer = 0;
    this.attackDuration = ATTACK_DURATIONS[step];
    this.state = `attack${step}`;
    this.animFrame = 0;
    this.animTimer = 0;
    this.comboCooldownTimer = 0;
    this.hitTargets.clear();
  }

  // Current combo hit's damage, per §1.2's comboDamage table (index 0/1/2
  // for hits 1/2/3). Returns 0 if not currently attacking.
  currentAttackDamage() {
    if (!this.attacking || this.comboStep < 1) return 0;
    return this.stats.comboDamage[this.comboStep - 1];
  }

  handleAttack() {
    const p = this.playerNum;
    const wantsAttack = justPressed(p, 'attack') || isBuffered(p, 'attack');

    if (this.attacking) {
      this.attackTimer++;
      this.hitboxActive =
        this.attackTimer >= ATTACK.ACTIVE_START_FRAME && this.attackTimer <= ATTACK.ACTIVE_END_FRAME;

      if (this.cancelWindowOpen() && this.comboStep < 3 && wantsAttack) {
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

    if (!this.airborne && this.landRecoveryTimer <= 0 && wantsAttack) {
      consumeBuffered(p, 'attack');
      this.startAttack(this.comboStep >= 3 ? 1 : this.comboStep + 1);
    }
  }

  readMovementInput() {
    const p = this.playerNum;

    if (this.attacking) {
      // Directional facing lock (§2.10): can't turn or move during an attack.
      this.vx = 0;
      this.vz = 0;
      this.moving = false;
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
    else if (this.state !== 'idle') hold = HOLD_STATIC; // jump/land/attack poses are static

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
