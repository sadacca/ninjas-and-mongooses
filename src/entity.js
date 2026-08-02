// Base entity: the 2.5D beat-'em-up plane (x, z, y) + simple physics.
//
// x = horizontal world position
// z = depth on the floor, clamped to [FLOOR.Z_MIN, FLOOR.Z_MAX] (0 = front, 48 = back)
// y = height off the ground (0 = standing), only affected by gravity

import { PHYSICS, FLOOR } from './data.js';

export class Entity {
  constructor({ x = 0, y = 0, z = 0, w = 16, h = 24, facing = 1 } = {}) {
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
  }

  update(dt) {
    this.x += this.vx;
    this.z += this.vz;
    this.y += this.vy;

    if (this.y > 0) {
      this.vy -= PHYSICS.GRAVITY;
    } else {
      this.y = 0;
      this.vy = 0;
    }

    if (this.z < FLOOR.Z_MIN) this.z = FLOOR.Z_MIN;
    if (this.z > FLOOR.Z_MAX) this.z = FLOOR.Z_MAX;
  }

  // Screen-space position, per the projection rule in the design doc.
  screenPos(camera, floorTop) {
    return {
      x: this.x - camera.x,
      y: floorTop + this.z - this.y,
    };
  }

  // Base damage application. Hit reactions (hitstop, flash, knockback) are
  // layered on top of this in combat.js / Commit 10.
  takeDamage(amount) {
    if (!this.alive) return;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
  }
}

// A stationary, undying target used to verify hit detection in isolation
// (Commit 9's acceptance criteria). Not used once real enemies exist.
export class TrainingDummy extends Entity {
  constructor(opts = {}) {
    super({ w: 16, h: 24, ...opts });
    this.hp = 9999;
    this.maxHp = 9999;
    this.hitCount = 0;
  }

  update() {
    // Deliberately does not move or clamp — it's a fixed target.
  }

  takeDamage(amount) {
    this.hitCount++;
    this.hp -= amount;
  }
}

// Sorts entities by z ascending, so lower z (nearer camera) draws last (on top).
export function depthSort(entities) {
  return [...entities].sort((a, b) => a.z - b.z);
}
