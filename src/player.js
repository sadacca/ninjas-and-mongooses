// Player characters: movement, animation state, and (in later commits)
// combat. Commit 6 covers 8-directional walking; Commit 7 adds jumping.

import { Entity } from './entity.js';
import { CHARACTERS, PHYSICS, PLAYER_MOVEMENT } from './data.js';
import { isDown, justPressed } from './input.js';
import { KAGE_IDLE, KAGE_WALK, KAGE_JUMP_RISE, KAGE_JUMP_FALL, KAGE_LAND } from './sprites.js';

const IDLE_FRAME_HOLD = 20; // logic frames per idle animation frame (slow)
const WALK_FRAME_HOLD = 6;  // logic frames per walk-cycle frame

const SPRITE_SETS = {
  kage: {
    idle: KAGE_IDLE,
    walk: KAGE_WALK,
    jumpRise: [KAGE_JUMP_RISE],
    jumpFall: [KAGE_JUMP_FALL],
    land: [KAGE_LAND],
  },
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
  }

  update(dt) {
    this.readMovementInput();
    super.update(dt);
    this.resolveLanding();
    this.advanceAnimation();
  }

  readMovementInput() {
    const p = this.playerNum;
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
    else if (this.state === 'jumpRise' || this.state === 'jumpFall' || this.state === 'land') hold = 1e9; // static pose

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
