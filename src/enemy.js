// Enemy AI. State machine: idle -> approach -> windup -> attack -> recover,
// with hurt/knockdown/dead handled generically by Entity's shared hit-
// reaction pipeline (§2 Commit 10). Commit 13 implements the Viper Grunt;
// later commits (15-17) add the rest of the Snake Army on top of this base.

import { Entity } from './entity.js';
import {
  ENEMIES, ENEMY_AI, SPAWN, FLOOR, SIDEWINDER_AI, CONSTRICTOR_AI, COBRA_AI, MAMBA_AI, PROJECTILE, FEEL,
  BOSSES, BOSS_ENTRANCE_FRAMES, WORLD_SCALE,
} from './data.js';
import {
  GRUNT_IDLE, GRUNT_WALK, GRUNT_WINDUP, GRUNT_ATTACK, GRUNT_HURT, GRUNT_KNOCKDOWN, GRUNT_GETUP,
  SIDEWINDER_IDLE, SIDEWINDER_WALK, SIDEWINDER_WINDUP, SIDEWINDER_ATTACK, SIDEWINDER_HURT,
  SIDEWINDER_KNOCKDOWN, SIDEWINDER_GETUP,
  CONSTRICTOR_IDLE, CONSTRICTOR_WALK, CONSTRICTOR_WINDUP, CONSTRICTOR_ATTACK, CONSTRICTOR_SQUEEZE,
  CONSTRICTOR_HURT, CONSTRICTOR_KNOCKDOWN, CONSTRICTOR_GETUP,
  COBRA_IDLE, COBRA_WALK, COBRA_WINDUP, COBRA_ATTACK, COBRA_HURT, COBRA_KNOCKDOWN, COBRA_GETUP,
  MAMBA_IDLE, MAMBA_WALK, MAMBA_WINDUP, MAMBA_ATTACK, MAMBA_BLOCK, MAMBA_HURT, MAMBA_KNOCKDOWN, MAMBA_GETUP,
  FANG_IDLE, FANG_WALK, FANG_TELEGRAPH, FANG_CHARGE, FANG_GROUNDPOUND, FANG_HURT, FANG_KNOCKDOWN, FANG_GETUP,
  VIPER_IDLE, VIPER_WALK, VIPER_WINDUP, VIPER_ATTACK, VIPER_HURT, VIPER_KNOCKDOWN, VIPER_GETUP,
  NAGA_IDLE, NAGA_WALK, NAGA_WINDUP, NAGA_ATTACK, NAGA_HURT, NAGA_KNOCKDOWN, NAGA_GETUP,
  OURO_IDLE, OURO_WALK, OURO_TELEGRAPH, OURO_ATTACK, OURO_COILSLAM, OURO_HURT, OURO_KNOCKDOWN, OURO_GETUP,
  VENOM_GLOB_WOBBLE,
} from './sprites.js';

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
  sidewinder: {
    idle: SIDEWINDER_IDLE,
    walk: SIDEWINDER_WALK,
    windup: [SIDEWINDER_WINDUP],
    attack: [SIDEWINDER_ATTACK],
    hurt: [SIDEWINDER_HURT],
    knockdown: [SIDEWINDER_KNOCKDOWN],
    getup: [SIDEWINDER_GETUP],
  },
  constrictor: {
    idle: CONSTRICTOR_IDLE,
    walk: CONSTRICTOR_WALK,
    windup: [CONSTRICTOR_WINDUP],
    attack: CONSTRICTOR_ATTACK,
    squeeze: [CONSTRICTOR_SQUEEZE],
    hurt: [CONSTRICTOR_HURT],
    knockdown: [CONSTRICTOR_KNOCKDOWN],
    getup: [CONSTRICTOR_GETUP],
  },
  spittingCobra: {
    idle: COBRA_IDLE,
    walk: COBRA_WALK,
    windup: [COBRA_WINDUP],
    attack: [COBRA_ATTACK],
    hurt: [COBRA_HURT],
    knockdown: [COBRA_KNOCKDOWN],
    getup: [COBRA_GETUP],
  },
  mambaNinja: {
    idle: MAMBA_IDLE,
    walk: MAMBA_WALK,
    windup: [MAMBA_WINDUP],
    attack: MAMBA_ATTACK,
    block: [MAMBA_BLOCK],
    hurt: [MAMBA_HURT],
    knockdown: [MAMBA_KNOCKDOWN],
    getup: [MAMBA_GETUP],
  },
  fang: {
    idle: FANG_IDLE,
    walk: FANG_WALK,
    telegraph: [FANG_TELEGRAPH],
    charge: FANG_CHARGE,
    groundpound: FANG_GROUNDPOUND,
    hurt: [FANG_HURT],
    knockdown: [FANG_KNOCKDOWN],
    getup: [FANG_GETUP],
  },
  twinVipers: {
    idle: VIPER_IDLE,
    walk: VIPER_WALK,
    windup: [VIPER_WINDUP],
    attack: [VIPER_ATTACK],
    hurt: [VIPER_HURT],
    knockdown: [VIPER_KNOCKDOWN],
    getup: [VIPER_GETUP],
  },
  nagaPriestess: {
    idle: NAGA_IDLE,
    walk: NAGA_WALK,
    windup: [NAGA_WINDUP],
    attack: [NAGA_ATTACK],
    hurt: [NAGA_HURT],
    knockdown: [NAGA_KNOCKDOWN],
    getup: [NAGA_GETUP],
  },
  generalOuroboros: {
    idle: OURO_IDLE,
    walk: OURO_WALK,
    telegraph: [OURO_TELEGRAPH],
    attack: [OURO_ATTACK],
    coilslam: [OURO_COILSLAM],
    hurt: [OURO_HURT],
    knockdown: [OURO_KNOCKDOWN],
    getup: [OURO_GETUP],
  },
};

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export class Enemy extends Entity {
  constructor(typeId, opts = {}) {
    // Bosses pass their own cfg (from BOSSES, not ENEMIES) and size (§3 Commit 24).
    // Default 22x30 matches buildNaga()'s canvas — every regular Snake Army
    // grunt is a naga, not a humanoid (Phase 1).
    const cfg = opts.cfg ?? ENEMIES[typeId];
    super({
      x: opts.x ?? 0, z: opts.z ?? 24 * WORLD_SCALE,
      w: opts.w ?? 22 * WORLD_SCALE, h: opts.h ?? 30 * WORLD_SCALE,
      facing: opts.facing ?? -1,
    });
    this.typeId = typeId;
    this.cfg = cfg;
    // Summoned enemies (Fang's grunts) can spawn at a fraction of full HP.
    this.hp = Math.round(cfg.hp * (opts.hpFraction ?? 1));
    this.maxHp = this.hp;
    this.speed = cfg.speed;
    this.damagePerHit = cfg.damagePerHit ?? 4;
    this.comboHits = cfg.comboHits ?? 1;
    this.points = cfg.points;
    this.reach = ENEMY_AI.REACH;
    this.armorThreshold = cfg.armorThreshold ?? null; // hits below this deal no flinch/knockback (Constrictor)

    this.target = null; // assigned externally each frame by main.js's spawn/AI director
    this.aiState = 'idle';
    this.aiTimer = 0;

    // Aggression governor (§1.3, Commit 14): assigned by the spawn manager,
    // used to pick a hold position while waiting for an attack slot so
    // enemies spread out instead of stacking on the player.
    this.orbitSlot = opts.orbitSlot ?? 0;
    this.canAttack = true; // recomputed every frame by updateAggressionGovernor()
    this.deathTimer = 0;

    this.attackDamage = 0;
    this.attackKnocksDown = false;
    this.hitboxActive = false;
    this.hitTargets = new Set();

    this.animFrame = 0;
    this.animTimer = 0;

    // Ranged attacks queue projectile specs here rather than reaching into
    // main.js's entity list directly; main.js drains this each frame and
    // instantiates real Projectile entities (§3 Commit 16).
    this.pendingProjectiles = [];
  }

  currentAttackDamage() {
    return this.damagePerHit;
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      this.deathTimer++;
      if (this.target && this.target.squeezedBy === this) this.target.squeezedBy = null;
      return;
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.hitboxActive = false;
      this.aiState = 'idle';
      this.state = 'idle';
      if (this.target && this.target.squeezedBy === this) this.target.squeezedBy = null;
      return;
    }

    if (this.aiState === 'idle') {
      this.aiState = 'approach';
      return;
    }

    // Generic dispatch to doApproach()/doWindup()/doAttack()/etc. so
    // subclasses can add new states (Sidewinder's 'retreat', Constrictor's
    // 'squeeze') without overriding this whole method.
    const handler = this[`do${capitalize(this.aiState)}`];
    if (handler) handler.call(this);
    else this.aiState = 'idle';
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
      if (!this.canAttack) {
        // Aggression governor (§1.3): only MAX_ATTACKING enemies may windup
        // at once. Everyone else holds at a reserved slot instead of
        // clumping on the player.
        this.aiState = 'circle';
        this.state = 'walk';
        return;
      }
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

  // Holds near the target at a per-slot offset so denied enemies spread out
  // instead of stacking, and re-checks the governor each frame to see if an
  // attack slot has opened up.
  doCircle() {
    if (this.canAttack) {
      this.aiState = 'approach';
      return;
    }

    const zOffset = ENEMY_AI.CIRCLE_Z_OFFSETS[this.orbitSlot % ENEMY_AI.CIRCLE_Z_OFFSETS.length];
    const desiredZ = Math.max(FLOOR.Z_MIN, Math.min(FLOOR.Z_MAX, this.target.z + zOffset));
    const side = this.x < this.target.x ? -1 : 1;
    const desiredXDist = ENEMY_AI.ATTACK_RANGE_X + 14 * WORLD_SCALE + this.orbitSlot * ENEMY_AI.CIRCLE_X_PADDING;
    const desiredX = this.target.x + side * desiredXDist;

    const dx = desiredX - this.x;
    const dz = desiredZ - this.z;
    const dTarget = this.target.x - this.x;
    if (dTarget !== 0) this.facing = dTarget > 0 ? 1 : -1;

    this.vx = Math.abs(dx) < 1 ? 0 : Math.sign(dx) * this.speed;
    this.vz = Math.abs(dz) < 1 ? 0 : Math.sign(dz) * this.speed;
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

    // Anticipation -> strike -> recoil (§4 Phase 2), synced to the actual
    // hitbox window rather than a static pose for the whole attack. Enemies
    // whose 'attack' set is still a single frame (unaffected by Phase 2)
    // just clamp to index 0 here — this is a no-op for them.
    const frames = this.spriteFrames();
    const poseIndex = localFrame < ENEMY_AI.ATTACK_ACTIVE_START_FRAME ? 0
      : localFrame <= ENEMY_AI.ATTACK_ACTIVE_END_FRAME ? 1 : 2;
    this.animFrame = Math.min(poseIndex, frames.length - 1);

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
    // See Player.advanceAnimation()'s comment: state can change outside this
    // class (entity.js's updateHurt()/updateKnockdown()), so reset the frame
    // index on any state change rather than assuming it's already in range.
    if (this.state !== this._lastAnimState) {
      this.animFrame = 0;
      this.animTimer = 0;
      this._lastAnimState = this.state;
    }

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

// --- Sidewinder: strafes at range, dashes in, retreats after a hit --------

export class SidewinderEnemy extends Enemy {
  constructor(opts = {}) {
    super('sidewinder', opts);
    this.strafePhase = Math.random() * Math.PI * 2;
    this.hitLandedThisAttack = false;
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    if (Math.abs(dx) > SIDEWINDER_AI.DASH_TRIGGER_RANGE) {
      // Out of striking range: circle at a distance rather than walking
      // straight in, so it reads as evasive rather than a plain grunt.
      this.strafePhase += 0.05;
      const desiredX = this.target.x - Math.sign(dx || 1) * SIDEWINDER_AI.STRAFE_RADIUS;
      const dToDesired = desiredX - this.x;
      this.vx = Math.abs(dToDesired) < 2 ? 0 : Math.sign(dToDesired) * this.speed;
      this.vz = Math.sin(this.strafePhase) * this.speed;
      this.state = 'walk';
      return;
    }

    const inRangeX = Math.abs(dx) <= ENEMY_AI.ATTACK_RANGE_X;
    const inRangeZ = Math.abs(dz) <= ENEMY_AI.ATTACK_RANGE_Z;

    if (inRangeX && inRangeZ) {
      if (!this.canAttack) {
        this.aiState = 'circle';
        this.state = 'walk';
        return;
      }
      this.vx = 0;
      this.vz = 0;
      this.aiState = 'windup';
      this.aiTimer = 0;
      this.state = 'windup';
      return;
    }

    // Dash in fast once within striking distance.
    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed * SIDEWINDER_AI.DASH_SPEED_MULT;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }

  doAttack() {
    // main.js's resolveCombat() runs once per logic frame, after every
    // entity's update() — including this one — so a hit landed this frame
    // only becomes visible in hitTargets on the *next* call. Check at the
    // top, before super.doAttack() potentially clears it for a new sub-cycle.
    if (this.hitTargets.size > 0) this.hitLandedThisAttack = true;

    super.doAttack();

    if (this.aiState === 'recover' && this.hitLandedThisAttack) {
      this.aiState = 'retreat';
      this.aiTimer = 0;
      this.hitLandedThisAttack = false;
      this.state = 'walk';
    }
  }

  doRetreat() {
    this.aiTimer++;
    const dx = this.target.x - this.x;
    const away = dx > 0 ? -1 : 1;
    this.vx = away * this.speed * SIDEWINDER_AI.RETREAT_SPEED_MULT;
    this.vz = 0;
    this.state = 'walk';
    if (this.aiTimer >= SIDEWINDER_AI.RETREAT_DISTANCE / (this.speed * SIDEWINDER_AI.RETREAT_SPEED_MULT)) {
      this.aiState = 'approach';
      this.aiTimer = 0;
    }
  }
}

// --- Constrictor: armored; grabs and squeezes instead of striking --------

export class ConstrictorEnemy extends Enemy {
  constructor(opts = {}) {
    super('constrictor', opts);
  }

  doWindup() {
    this.aiTimer++;
    this.state = 'windup';
    if (this.aiTimer < ENEMY_AI.WINDUP_FRAMES) return;

    const grabbable = this.target.alive && !this.target.knockedDown && !this.target.beingGrabbed && !this.target.squeezedBy;
    if (grabbable) {
      this.target.squeezedBy = this;
      this.target.squeezeMashCount = 0;
      this.aiState = 'squeeze';
      this.aiTimer = 0;
      this.state = 'squeeze';
    } else {
      this.aiState = 'attack';
      this.aiTimer = 0;
      this.hitTargets.clear();
      this.state = 'attack';
    }
  }

  doSqueeze() {
    this.aiTimer++;
    this.vx = 0;
    this.vz = 0;
    this.state = 'squeeze';

    if (this.target.squeezedBy !== this) {
      // The player escaped by mashing attack (Player.updateSqueezed()).
      this.aiState = 'recover';
      this.aiTimer = 0;
      return;
    }

    this.target.x = this.x + this.facing * CONSTRICTOR_AI.GRAB_RANGE_X;
    this.target.z = this.z;

    if (this.aiTimer % CONSTRICTOR_AI.SQUEEZE_DAMAGE_INTERVAL_FRAMES === 0) {
      this.target.takeDamage(this.cfg.squeezeDamagePerSec);
      this.target.hitFlashTimer = FEEL.HIT_FLASH_FRAMES;
    }
  }
}

// --- Spitting Cobra: keeps range, spits venom, retreats if closed on -------

export class SpittingCobraEnemy extends Enemy {
  constructor(opts = {}) {
    super('spittingCobra', opts);
    this.spitTimer = 0;
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    const dist = Math.abs(dx);
    if (dist < this.cfg.minDistance) {
      this.vx = -Math.sign(dx || 1) * this.speed; // retreat: player closed the distance
    } else if (dist > this.cfg.maxDistance) {
      this.vx = Math.sign(dx) * this.speed;
    } else {
      this.vx = 0;
    }
    this.vz = Math.abs(dz) > 4 ? Math.sign(dz) * this.speed * COBRA_AI.Z_ALIGN_SPEED_MULT : 0;
    this.state = 'walk';

    this.spitTimer++;
    if (this.spitTimer >= this.cfg.spitIntervalFrames && dist >= this.cfg.minDistance) {
      this.vx = 0;
      this.vz = 0;
      this.aiState = 'windup';
      this.aiTimer = 0;
      this.state = 'windup';
      this.spitTimer = 0;
    }
  }

  doWindup() {
    this.aiTimer++;
    this.state = 'windup';
    if (this.aiTimer >= COBRA_AI.WINDUP_FRAMES) {
      this.spitVenom();
      this.aiState = 'attack';
      this.aiTimer = 0;
      this.state = 'attack';
    }
  }

  doAttack() {
    this.aiTimer++;
    this.state = 'attack';
    if (this.aiTimer >= 8) {
      this.aiState = 'recover';
      this.aiTimer = 0;
      this.state = 'recover';
    }
  }

  doRecover() {
    this.aiTimer++;
    this.vx = 0;
    this.vz = 0;
    this.state = 'recover';
    if (this.aiTimer >= COBRA_AI.RECOVER_FRAMES) {
      this.aiState = 'approach';
      this.aiTimer = 0;
    }
  }

  spitVenom() {
    const dir = this.facing;
    this.pendingProjectiles.push({
      x: this.x + dir * (this.w / 2),
      y: this.y + this.h / 2,
      z: this.z,
      vx: dir * COBRA_AI.PROJECTILE_SPEED,
      vz: 0,
      damage: this.cfg.spitDamage,
      sprite: VENOM_GLOB_WOBBLE,
      lifeFrames: PROJECTILE.LIFE_FRAMES,
    });
  }
}

// --- Mamba Ninja: blocks, teleports after 3 hits, 2-hit combo -------------
// The base Enemy class's approach/windup/attack/recover cycle already gives
// it a Grunt-like 2-hit combo (ENEMIES.mambaNinja.comboHits) with no
// override needed — only blocking and the post-hit teleport are new here.

export class MambaNinjaEnemy extends Enemy {
  constructor(opts = {}) {
    super('mambaNinja', opts);
    this.hitsSinceTeleport = 0;
    this.blockFlashTimer = 0;
  }

  // Called by combat.js's applyHit() before damage is applied. Only blocks
  // attacks coming from in front (the direction this enemy is facing).
  tryBlock(attacker) {
    const dx = attacker.x - this.x;
    const isFrontal = (this.facing >= 0 && dx >= 0) || (this.facing < 0 && dx < 0);
    if (!isFrontal) return false;
    if (Math.random() >= this.cfg.blockChance) return false;
    this.blockFlashTimer = 10;
    return true;
  }

  takeDamage(amount) {
    super.takeDamage(amount);
    if (!this.alive) return;
    this.hitsSinceTeleport++;
    if (this.hitsSinceTeleport >= this.cfg.teleportAfterHits) {
      this.hitsSinceTeleport = 0;
      this.teleportBehindTarget();
    }
  }

  teleportBehindTarget() {
    if (!this.target) return;
    const behindDir = this.target.facing >= 0 ? -1 : 1; // opposite of where the target is facing
    this.x = this.target.x + behindDir * MAMBA_AI.TELEPORT_DISTANCE;
    this.z = this.target.z;
    this.facing = -behindDir; // face back toward the target
    this.aiState = 'approach';
    this.aiTimer = 0;
  }

  postPhysics(dt) {
    super.postPhysics(dt);
    if (this.blockFlashTimer > 0) {
      this.blockFlashTimer--;
      this.state = 'block';
    }
  }
}

// --- Fang: Stage 1 boss, a Constrictor variant (§1.6, §3 Commit 24) --------
// entrance -> approach -> telegraph -> (charge | groundpound) -> recover,
// plus a one-time summon of 2 grunts at 50% HP.

export class FangBoss extends Enemy {
  constructor(opts = {}) {
    super('fang', { ...opts, cfg: BOSSES.fang, w: 44 * WORLD_SCALE, h: 60 * WORLD_SCALE });
    this.isBoss = true;
    this.name = BOSSES.fang.name;
    this.aiState = 'entrance';
    this.aiTimer = 0;
    this.summoned = false;
    this.pendingSummons = []; // drained by main.js into real Enemy instances
    this.chosenMove = null;
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      this.deathTimer++;
      return;
    }

    if (this.aiState === 'entrance') {
      this.aiTimer++;
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      if (this.aiTimer >= BOSS_ENTRANCE_FRAMES) {
        this.aiState = 'approach';
        this.aiTimer = 0;
      }
      return;
    }

    if (!this.summoned && this.hp <= this.maxHp * BOSSES.fang.summonHpFraction) {
      this.summoned = true;
      for (let i = 0; i < BOSSES.fang.summonCount; i++) {
        this.pendingSummons.push({ typeId: BOSSES.fang.summonType, hpFraction: BOSSES.fang.summonHpFraction2 });
      }
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      return;
    }

    const handler = this[`do${capitalize(this.aiState)}`];
    if (handler) handler.call(this);
    else this.aiState = 'approach';
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    const inRangeX = Math.abs(dx) <= ENEMY_AI.ATTACK_RANGE_X + 10 * WORLD_SCALE; // bigger boss, bigger reach
    const inRangeZ = Math.abs(dz) <= ENEMY_AI.ATTACK_RANGE_Z;
    if (inRangeX && inRangeZ) {
      this.vx = 0;
      this.vz = 0;
      this.chosenMove = Math.random() < 0.5 ? 'charge' : 'groundpound';
      this.aiState = 'telegraph';
      this.aiTimer = 0;
      this.state = 'telegraph';
      return;
    }
    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }

  doTelegraph() {
    this.aiTimer++;
    this.state = 'telegraph';
    const frames = this.chosenMove === 'charge'
      ? BOSSES.fang.chargeTelegraphFrames
      : BOSSES.fang.groundPoundTelegraphFrames;
    if (this.aiTimer >= frames) {
      this.aiState = this.chosenMove;
      this.aiTimer = 0;
      this.hitTargets.clear();
      this.state = this.chosenMove;
    }
  }

  doCharge() {
    this.aiTimer++;
    this.state = 'charge';
    const dx = this.target.x - this.x;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;
    this.vx = this.facing * this.speed * BOSSES.fang.chargeSpeedMult;
    this.hitboxActive = true;
    this.attackDamage = BOSSES.fang.chargeDamage;
    this.attackKnocksDown = true;
    // Lunge -> trailing pose (§4 Phase 2) instead of one static frame for
    // the whole charge.
    const frames = this.spriteFrames();
    this.animFrame = Math.min(this.aiTimer <= 9 ? 0 : 1, frames.length - 1);
    if (this.aiTimer >= 18) {
      this.aiState = 'recover';
      this.aiTimer = 0;
      this.hitboxActive = false;
      this.vx = 0;
      this.state = 'recover';
    }
  }

  doGroundpound() {
    this.aiTimer++;
    this.state = 'groundpound';
    this.vx = 0;
    this.vz = 0;
    // Unblockable (§2.8): always telegraphed, and there's no block check to
    // bypass since only enemies (Mamba Ninja) can block in this game.
    this.hitboxActive = this.aiTimer <= 10;
    this.attackDamage = BOSSES.fang.groundPoundDamage;
    this.attackKnocksDown = true;
    // Slam -> aftermath pose (§4 Phase 2) instead of one static frame.
    const frames = this.spriteFrames();
    this.animFrame = Math.min(this.aiTimer <= 12 ? 0 : 1, frames.length - 1);
    if (this.aiTimer >= 24) {
      this.aiState = 'recover';
      this.aiTimer = 0;
      this.hitboxActive = false;
      this.state = 'recover';
    }
  }
}

// --- Twin Vipers: Stage 2 boss, two of these fighting in sync -------------
// (§1.6, §3 Commit 29). Regular enemy scale/AI (approach/windup/attack/
// recover all inherited from Enemy) — the only override is doApproach,
// which makes whichever viper reaches range first lead the telegraph while
// the other joins the same windup/attack the instant it's also in range,
// rather than each attacking on its own separate clock.

export class TwinViperBoss extends Enemy {
  constructor(opts = {}) {
    super('twinVipers', { ...opts, cfg: BOSSES.twinVipers, w: 22 * WORLD_SCALE, h: 30 * WORLD_SCALE });
    this.isBoss = true;
    this.name = BOSSES.twinVipers.name;
    this.aiState = 'entrance';
    this.aiTimer = 0;
    this.partner = null; // linked by main.js right after both are spawned
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      this.deathTimer++;
      return;
    }

    if (this.aiState === 'entrance') {
      this.aiTimer++;
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      if (this.aiTimer >= BOSS_ENTRANCE_FRAMES) {
        this.aiState = 'approach';
        this.aiTimer = 0;
      }
      return;
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      return;
    }

    const handler = this[`do${capitalize(this.aiState)}`];
    if (handler) handler.call(this);
    else this.aiState = 'approach';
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
      // Fight in sync: join the partner's telegraph/strike already in
      // progress rather than starting a separate one.
      if (this.partner && this.partner.alive && (this.partner.aiState === 'windup' || this.partner.aiState === 'attack')) {
        this.aiState = this.partner.aiState;
        this.aiTimer = this.partner.aiTimer;
        this.state = this.partner.aiState;
        this.hitTargets.clear();
        return;
      }
      this.aiState = 'windup';
      this.aiTimer = 0;
      this.state = 'windup';
      return;
    }
    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }
}

// --- Naga Priestess: Stage 3 boss, repeated summons + curse bolt ----------
// (§1.6, §3 Commit 29). Pure spellcaster — never melees, just kites and
// fires a projectile on a timer, and summons 2 Viper Grunts every 25% of
// her max HP lost (not just once, unlike Fang).

export class NagaPriestessBoss extends Enemy {
  constructor(opts = {}) {
    super('nagaPriestess', { ...opts, cfg: BOSSES.nagaPriestess, w: 44 * WORLD_SCALE, h: 60 * WORLD_SCALE });
    this.isBoss = true;
    this.name = BOSSES.nagaPriestess.name;
    this.aiState = 'entrance';
    this.aiTimer = 0;
    this.boltTimer = 0;
    this.summonedThresholds = new Set();
    this.pendingSummons = []; // drained by main.js into real Enemy instances
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      this.deathTimer++;
      return;
    }

    if (this.aiState === 'entrance') {
      this.aiTimer++;
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      if (this.aiTimer >= BOSS_ENTRANCE_FRAMES) {
        this.aiState = 'approach';
        this.aiTimer = 0;
      }
      return;
    }

    for (const threshold of BOSSES.nagaPriestess.summonThresholds) {
      if (!this.summonedThresholds.has(threshold) && this.hp <= this.maxHp * threshold) {
        this.summonedThresholds.add(threshold);
        for (let i = 0; i < BOSSES.nagaPriestess.summonCount; i++) {
          this.pendingSummons.push({
            typeId: BOSSES.nagaPriestess.summonType,
            hpFraction: BOSSES.nagaPriestess.summonHpFraction,
          });
        }
      }
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      return;
    }

    const handler = this[`do${capitalize(this.aiState)}`];
    if (handler) handler.call(this);
    else this.aiState = 'approach';
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    this.boltTimer++;
    if (this.boltTimer >= BOSSES.nagaPriestess.boltIntervalFrames) {
      this.vx = 0;
      this.vz = 0;
      this.aiState = 'windup';
      this.aiTimer = 0;
      this.state = 'windup';
      this.boltTimer = 0;
      return;
    }

    const inRangeX = Math.abs(dx) <= ENEMY_AI.ATTACK_RANGE_X + 10 * WORLD_SCALE;
    const inRangeZ = Math.abs(dz) <= ENEMY_AI.ATTACK_RANGE_Z;
    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }

  doWindup() {
    this.aiTimer++;
    this.state = 'windup';
    if (this.aiTimer >= ENEMY_AI.WINDUP_FRAMES) {
      this.fireBolt();
      this.aiState = 'attack';
      this.aiTimer = 0;
      this.state = 'attack';
    }
  }

  doAttack() {
    this.aiTimer++;
    this.state = 'attack';
    if (this.aiTimer >= 10) {
      this.aiState = 'recover';
      this.aiTimer = 0;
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

  fireBolt() {
    const dir = this.facing;
    this.pendingProjectiles.push({
      x: this.x + dir * (this.w / 2),
      y: this.y + this.h / 2,
      z: this.z,
      vx: dir * BOSSES.nagaPriestess.boltSpeed,
      vz: 0,
      damage: BOSSES.nagaPriestess.boltDamage,
      sprite: VENOM_GLOB_WOBBLE,
      lifeFrames: PROJECTILE.LIFE_FRAMES,
    });
  }
}

// --- General Ouroboros: Stage 4 (final) boss, a real two-phase fight -----
// (§1.6, §3 Commit 29). Phase 2 triggers once at 50% HP: permanently faster,
// and unlocks Coil Slam — an omnidirectional unblockable AOE (combat.js's
// getAttackHitbox special-cases `state === 'coilslam'`), the only attack in
// the game that isn't projected off the attacker's facing.

export class GeneralOuroborosBoss extends Enemy {
  constructor(opts = {}) {
    super('generalOuroboros', { ...opts, cfg: BOSSES.generalOuroboros, w: 44 * WORLD_SCALE, h: 60 * WORLD_SCALE });
    this.isBoss = true;
    this.name = BOSSES.generalOuroboros.name;
    this.aiState = 'entrance';
    this.aiTimer = 0;
    this.phase = 1;
    this.baseSpeed = BOSSES.generalOuroboros.speed;
    this.chosenMove = null;
  }

  updateBehavior(dt) {
    if (!this.alive) {
      this.state = 'dead';
      this.vx = 0;
      this.vz = 0;
      this.deathTimer++;
      return;
    }

    if (this.phase === 1 && this.hp <= this.maxHp * BOSSES.generalOuroboros.phase2HpFraction) {
      this.phase = 2;
      this.speed = this.baseSpeed * BOSSES.generalOuroboros.phase2SpeedMult;
    }

    if (this.aiState === 'entrance') {
      this.aiTimer++;
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      if (this.aiTimer >= BOSS_ENTRANCE_FRAMES) {
        this.aiState = 'approach';
        this.aiTimer = 0;
      }
      return;
    }

    if (!this.target || !this.target.alive) {
      this.vx = 0;
      this.vz = 0;
      this.state = 'idle';
      return;
    }

    const handler = this[`do${capitalize(this.aiState)}`];
    if (handler) handler.call(this);
    else this.aiState = 'approach';
  }

  doApproach() {
    const dx = this.target.x - this.x;
    const dz = this.target.z - this.z;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

    const inRangeX = Math.abs(dx) <= ENEMY_AI.ATTACK_RANGE_X + 10 * WORLD_SCALE;
    const inRangeZ = Math.abs(dz) <= ENEMY_AI.ATTACK_RANGE_Z;
    if (inRangeX && inRangeZ) {
      this.vx = 0;
      this.vz = 0;
      this.chosenMove = this.phase === 2 && Math.random() < 0.5 ? 'coilslam' : 'attack';
      this.aiState = 'telegraph';
      this.aiTimer = 0;
      this.state = 'telegraph';
      return;
    }
    this.vx = inRangeX ? 0 : Math.sign(dx) * this.speed;
    this.vz = inRangeZ ? 0 : Math.sign(dz) * this.speed;
    this.state = 'walk';
  }

  doTelegraph() {
    this.aiTimer++;
    this.state = 'telegraph';
    const frames = this.chosenMove === 'coilslam'
      ? BOSSES.generalOuroboros.coilSlamTelegraphFrames
      : ENEMY_AI.WINDUP_FRAMES;
    if (this.aiTimer >= frames) {
      this.aiState = this.chosenMove;
      this.aiTimer = 0;
      this.hitTargets.clear();
      this.state = this.chosenMove;
    }
  }

  doAttack() {
    this.aiTimer++;
    this.state = 'attack';
    this.hitboxActive = this.aiTimer >= 2 && this.aiTimer <= 5;
    this.attackDamage = this.cfg.damagePerHit;
    this.attackKnocksDown = false;
    if (this.aiTimer >= 14) {
      this.aiState = 'recover';
      this.aiTimer = 0;
      this.hitboxActive = false;
      this.state = 'recover';
    }
  }

  doCoilslam() {
    this.aiTimer++;
    this.state = 'coilslam';
    this.hitboxActive = this.aiTimer <= 10;
    this.attackDamage = BOSSES.generalOuroboros.coilSlamDamage;
    this.attackKnocksDown = true;
    if (this.aiTimer >= 26) {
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
}

// Picks the right Enemy subclass for a type ID; every spawn should go
// through this rather than `new Enemy(...)` directly once a type has its
// own subclass.
export function createEnemy(typeId, opts = {}) {
  if (typeId === 'sidewinder') return new SidewinderEnemy(opts);
  if (typeId === 'constrictor') return new ConstrictorEnemy(opts);
  if (typeId === 'spittingCobra') return new SpittingCobraEnemy(opts);
  if (typeId === 'mambaNinja') return new MambaNinjaEnemy(opts);
  if (typeId === 'fang') return new FangBoss(opts);
  if (typeId === 'twinVipers') return new TwinViperBoss(opts);
  if (typeId === 'nagaPriestess') return new NagaPriestessBoss(opts);
  if (typeId === 'generalOuroboros') return new GeneralOuroborosBoss(opts);
  return new Enemy(typeId, opts);
}

// Grants at most SPAWN.MAX_ATTACKING enemies permission to be in windup or
// attack at once, prioritizing whoever is already mid-attack (so a strike
// never gets cancelled out from under it), then closest-to-target among the
// rest. Call once per logic frame, before enemies run their own AI.
export function updateAggressionGovernor(enemies) {
  const active = enemies.filter((e) => e.alive);
  const alreadyAttacking = active.filter((e) => e.aiState === 'windup' || e.aiState === 'attack');
  const waiting = active.filter((e) => e.aiState !== 'windup' && e.aiState !== 'attack');

  for (const e of alreadyAttacking) e.canAttack = true;

  let slotsLeft = SPAWN.MAX_ATTACKING - alreadyAttacking.length;

  // Closest-to-target gets priority for the remaining slot(s).
  waiting.sort((a, b) => {
    const da = a.target ? Math.abs(a.x - a.target.x) : Infinity;
    const db = b.target ? Math.abs(b.x - b.target.x) : Infinity;
    return da - db;
  });

  for (const e of waiting) {
    if (slotsLeft > 0) {
      e.canAttack = true;
      slotsLeft--;
    } else {
      e.canAttack = false;
    }
  }
}
