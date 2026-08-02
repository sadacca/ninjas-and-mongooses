// Base entity: the 2.5D beat-'em-up plane (x, z, y) + simple physics.
//
// x = horizontal world position
// z = depth on the floor, clamped to [0, 48] (0 = front, 48 = back)
// y = height off the ground (0 = standing), only affected by gravity

const GRAVITY = 0.25; // px/frame^2, applied to vy while airborne
const Z_MIN = 0;
const Z_MAX = 48;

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
      this.vy -= GRAVITY;
    } else {
      this.y = 0;
      this.vy = 0;
    }

    if (this.z < Z_MIN) this.z = Z_MIN;
    if (this.z > Z_MAX) this.z = Z_MAX;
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
