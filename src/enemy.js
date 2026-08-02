// Enemy AI. State machine: idle -> approach -> windup -> attack -> recover,
// with hurt/knockdown/dead handled generically by Entity's shared hit-
// reaction pipeline (§2 Commit 10). Commit 13 implements the Viper Grunt;
// later commits (15-17) add the rest of the Snake Army on top of this base.

import { Entity } from './entity.js';
import { ENEMIES, ENEMY_AI } from './data.js';
import { GRUNT_IDLE, GRUNT_WALK, GRUNT_WINDUP, GRUNT_ATTACK, GRUNT_HURT, GRUNT_KNOCKDOWN, GRUNT_GETUP } from './sprites.js';

const IDLE_FRAME_HOLD = 24;
const WALK_FRAME_HOLD = 8;
const HOLD_STATIC = 1e9;

const SPRITE_SETS = {
  viperGrunt: {
    idle: GRUNT_IDLE,
    walk: GRUNT_WALK,
    windup: [GRUNT_WINDUP],
    attack: [GRUNT_ATTACK],
    hurt: [GRUNT_HURT],
    knockdown: [GRUNT_KNOCKDOWN],
    getup: [GRUNT_GETUP],
  },
};

export class Enemy extends Entity {
  constructor(typeId, opts = {}) {
    const cfg = ENEMIES[typeId];
    super({ x: opts.x ?? 0, z: opts.z ?? 24, w: 16, h: 24, facing: opts.facing ?? -1 });
    this.typeId = typeId;
    this.cfg = cfg;
    this.hp = cfg.hp;
    this.maxHp = cfg.hp;
    this.speed = cfg.speed;
    this.damagePerHit = cfg.damagePerHit ?? 4;
    this.comboHits = cfg.comboHits ?? 1;
    this.points = cfg.points;
    this.reach = ENEMY_AI.REACH;

    this.target = null; // assigned externally each frame by main.js's spawn/AI director
    this.aiState = 'idle';
    this.aiTimer = 0;

    this.attackDamage = 0;
    this.attackKnocksDown = false;
    this.hitboxActive = false;
    this.hitTargets = new Set();

    this.animFrame = 0;
    this.animTimer = 0;
  }

  currentAttackDamage() {
    return this.damagePerHit;
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      return;
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.hitboxActive = false;
      this.aiState = 'idle';
      this.state = 'idle';
      return;
    }

    switch (this.aiState) {
      case 'idle':
        this.aiState = 'approach';
        break;
      case 'approach':
        this.doApproach();
        break;
      case 'windup':
        this.doWindup();
        break;
      case 'attack':
        this.doAttack();
        break;
      case 'recover':
        this.doRecover();
        break;
      default:
        this.aiState = 'idle';
    }
  }

  // Runs after physics every frame regardless of state (hurt/knockdown
  // included), mirroring Player's postPhysics hook.
  postPhysics(dt) {
    this.advanceAnimation();
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;

    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    const inRangeX = Math.abs(dx) <= ENEMY_AI.ATTACK_RANGE_X;
    const inRangeZ = Math.abs(dz) <= ENEMY_AI.ATTACK_RANGE_Z;

    if (inRangeX && inRangeZ) {
      this.vx = 0;
      this.vz = 0;
      this.aiState = 'windup';
      this.aiTimer = 0;
      this.state = 'windup';
      return;
    }

    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }

  doWindup() {
    this.aiTimer++;
    this.state = 'windup';
    if (this.aiTimer >= ENEMY_AI.WINDUP_FRAMES) {
      this.aiState = 'attack';
      this.aiTimer = 0;
      this.hitTargets.clear();
      this.state = 'attack';
    }
  }

  doAttack() {
    this.aiTimer++;
    const cycleLength = ENEMY_AI.ATTACK_ACTIVE_END_FRAME + ENEMY_AI.ATTACK_GAP_FRAMES;
    const localFrame = this.aiTimer % cycleLength || cycleLength;

    if (localFrame === ENEMY_AI.ATTACK_ACTIVE_START_FRAME) this.hitTargets.clear();
    this.hitboxActive =
      localFrame >= ENEMY_AI.ATTACK_ACTIVE_START_FRAME && localFrame <= ENEMY_AI.ATTACK_ACTIVE_END_FRAME;
    this.state = 'attack';

    if (this.aiTimer >= cycleLength * this.comboHits) {
      this.aiState = 'recover';
      this.aiTimer = 0;
      this.hitboxActive = false;
      this.state = 'recover';
    }
  }

  doRecover() {
    this.aiTimer++;
    this.vx = 0;
    this.vz = 0;
    this.state = 'recover';
    if (this.aiTimer >= ENEMY_AI.RECOVER_FRAMES) {
      this.aiState = 'approach';
      this.aiTimer = 0;
    }
  }

  advanceAnimation() {
    this.animTimer++;
    let hold = IDLE_FRAME_HOLD;
    if (this.state === 'walk') hold = WALK_FRAME_HOLD;
    else if (this.state !== 'idle') hold = HOLD_STATIC;

    const frames = this.spriteFrames();
    if (this.animTimer >= hold) {
      this.animTimer = 0;
      this.animFrame = (this.animFrame + 1) % frames.length;
    }
    if (this.animFrame >= frames.length) this.animFrame = 0;
  }

  spriteFrames() {
    const set = SPRITE_SETS[this.typeId];
    // 'recover' and 'dead' reuse idle/knockdown poses since they have no
    // distinct art of their own.
    const key = this.state === 'recover' ? 'idle' : this.state === 'dead' ? 'knockdown' : this.state;
    return set[key] || set.idle;
  }

  getSprite() {
    const frames = this.spriteFrames();
    return frames[Math.min(this.animFrame, frames.length - 1)];
  }
}
