// Player characters: movement, animation state, and (in later commits)
// combat. Commit 6 covers 8-directional walking, facing, and animation.

import { Entity } from './entity.js';
import { CHARACTERS } from './data.js';
import { isDown } from './input.js';
import { KAGE_IDLE, KAGE_WALK } from './sprites.js';

const IDLE_FRAME_HOLD = 20; // logic frames per idle animation frame (slow)
const WALK_FRAME_HOLD = 6;  // logic frames per walk-cycle frame

const SPRITE_SETS = {
  kage: { idle: KAGE_IDLE, walk: KAGE_WALK },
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
  }

  update(dt) {
    this.readMovementInput();
    super.update(dt);
    this.advanceAnimation();
  }

  readMovementInput() {
    const p = this.playerNum;
    let ix = 0;
    let iz = 0;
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

    this.vx = ix * this.stats.walkSpeed;
    this.vz = iz * this.stats.walkSpeed;

    if (ix > 0) this.facing = 1;
    else if (ix < 0) this.facing = -1;

    this.state = this.moving ? 'walk' : 'idle';
  }

  advanceAnimation() {
    this.animTimer++;
    const hold = this.state === 'walk' ? WALK_FRAME_HOLD : IDLE_FRAME_HOLD;
    const frames = this.state === 'walk' ? SPRITE_SETS[this.charId].walk : SPRITE_SETS[this.charId].idle;
    if (this.animTimer >= hold) {
      this.animTimer = 0;
      this.animFrame = (this.animFrame + 1) % frames.length;
    }
    if (this.animFrame >= frames.length) this.animFrame = 0;
  }

  getSprite() {
    const frames = this.state === 'walk' ? SPRITE_SETS[this.charId].walk : SPRITE_SETS[this.charId].idle;
    return frames[this.animFrame];
  }
}
