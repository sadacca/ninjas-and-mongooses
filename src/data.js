// Every tunable number in the game lives here. No magic numbers elsewhere.

// --- Balance pass notes (§3 Commit 32) --------------------------------------
// Verified by automated play rather than hand-tuned blind, since real human
// playtesting isn't available in this environment. Findings, for whoever
// tunes this next:
//
// 1. No enemy combination can chain-stun a player to zero with no chance to
//    act. Simulated a fully passive (zero-input) player against the max 4
//    active enemies, both with the weakest mix (2x Viper Grunt + 2x
//    Sidewinder, 20 real seconds) and the hardest-hitting mix (2x Mamba
//    Ninja + Constrictor + Spitting Cobra, 25 seconds): the longest
//    continuous stretch without a free frame was a single hit's own
//    KNOCKBACK.HURT_FRAMES window (16 frames / 6 HP) — nothing chains.
//    The only death in either run came from Constrictor's squeeze, which is
//    intentionally escapable by mashing attack and wasn't tested with any
//    escape input at all (an actually-passive player deserves to lose to it).
// 2. The reverse also holds and is worth knowing about: a player who lands a
//    clean combo can stagger-lock an enemy (including bosses) for a real
//    stretch, since a non-finisher hit sets hurtTimer for the FULL
//    KNOCKBACK.HURT_FRAMES and Entity.update() doesn't run the target's own
//    AI at all while hurtTimer/hitstopTimer is active — repeated connecting
//    hits keep refreshing that window. This is standard beat-em-up feel
//    (aggression is rewarded with reduced retaliation), not a bug, and it
//    means a genuinely skilled player clears fights faster than a
//    conservative estimate would suggest.
// 3. Stage 1 pacing (§3 Commit 22's wave layout: locked waves at x=220/600,
//    open wave at 980, boss at 1150) estimates to roughly the 3-minute
//    target: ~10-15s of pure walking at Kage/Rikki's speeds, plus wave/boss
//    fights scaled by their combined HP against combo DPS. No changes were
//    clearly warranted by the evidence gathered above, so none were made —
//    forcing a number to move without a concrete reason would be as likely
//    to hurt balance as help it.

// Single source of truth for the game's world-space resolution (§4 Phase 5
// migration plan). 1 = today's 256x224, unchanged. Every spatial constant
// in this file should eventually derive from this rather than being an
// independent literal, so a future resolution change is "change this one
// number" instead of a multi-file manual pass — see the plan doc for the
// step-by-step migration this is Step 1 of. Sprite-canvas dimensions in
// sprites.js are a separate, not-yet-migrated concern (Step 5).
export const WORLD_SCALE = 1;

// Marks a raw pixel or px/frame quantity as scaling with WORLD_SCALE (§4
// Phase 5 Step 2). Deliberately NOT applied to frame counts, HP, damage,
// probabilities, or ratios/multipliers (e.g. CAMERA's *_LAYER_SPEED,
// KNOCKBACK.NORMAL_FRICTION) — those are resolution-independent and must
// stay as authored.
const px = (n) => n * WORLD_SCALE;

export const SCREEN = {
  W: 256 * WORLD_SCALE,
  H: 224 * WORLD_SCALE,
  SCALE: 3,
};

export const LOGIC_HZ = 60;
export const LOGIC_STEP = 1 / LOGIC_HZ;
export const MAX_FRAME_TIME = 0.25; // clamp huge pauses (tab switch, debugger)

export const FLOOR = {
  TOP: px(120),   // screen Y of the front edge of the walkable floor
  Z_MIN: px(0),   // front of floor
  Z_MAX: px(48),  // back of floor
};

// Camera and parallax (§3 Commit 21).
export const CAMERA = {
  LERP: 0.12,                 // how quickly the camera eases toward its target each frame
  FAR_LAYER_SPEED: 0.25,
  MID_LAYER_SPEED: 0.5,
  FLOOR_LAYER_SPEED: 1,
};

export const PHYSICS = {
  GRAVITY: px(0.25), // px/frame^2, applied to vy while airborne
};

export const INPUT = {
  BUFFER_FRAMES: 8,
};

export const PLAYER_MOVEMENT = {
  AIRBORNE_MOVE_FACTOR: 0.8, // horizontal/depth speed multiplier while jumping
  LAND_RECOVERY_FRAMES: 4,
};

// Basic 3-hit ground combo (§3 Commit 8). Damage values themselves live on
// CHARACTERS[id].comboDamage; this table is timing only.
export const ATTACK = {
  HIT1_FRAMES: 10,
  HIT2_FRAMES: 10,
  FINISHER_FRAMES: 16,
  ACTIVE_START_FRAME: 4, // hitbox is live from frame 4..7 (inclusive) of each attack
  ACTIVE_END_FRAME: 7,
};

// Jump attack, dash, and dash attack (§3 Commit 11).
export const SPECIAL_MOVES = {
  JUMP_ATTACK_DAMAGE: 14,
  JUMP_ATTACK_ACTIVE_START_FRAME: 3, // active from this frame until landing

  DASH_TRIGGER_WINDOW_FRAMES: 15, // max gap between taps to count as a double-tap
  DASH_DURATION_FRAMES: 20,
  DASH_SPEED_MULT: 2.5,

  DASH_ATTACK_DAMAGE: 15,
  DASH_ATTACK_DURATION_FRAMES: 14,
};

// Specials (§3 Commit 18). HP cost is refunded if the special connects with
// at least one target (classic SoR rule — rewards good usage, punishes
// panic-spam). Per-character damage/travel numbers live on CHARACTERS.
export const SPECIAL = {
  DURATION_FRAMES: 24,
  INVINCIBLE_FRAMES: 8, // frames 1-8 are invincible
  PROJECTILE_SPEED: px(4),
  PROJECTILE_SPREAD_Z: px(8), // px between each of the 3 shuriken
  PROJECTILE_LIFE_FRAMES: 90,
};

// Super meter and supers (§3 Commit 19). Meter fills 1 point per point of
// damage dealt, empties the instant it's spent, and resets on death
// (handled where death is detected). Per-character damage/targeting lives
// on CHARACTERS[id].super.
export const SUPER = {
  METER_MAX: 100,
  DURATION_FRAMES: 30,
  IMPACT_FRAME: 10, // frame within the animation the damage actually lands
  FLASH_FRAMES: 12,
};

// Grab and throw (§3 Commit 12).
export const GRAB = {
  RANGE: px(18),               // px, how close a walking player must be to grab
  HOLD_DISTANCE: px(12),       // px in front of the grabber the target is held
  KNEE_DAMAGE: 5,
  KNEE_MAX_HITS: 3,
  KNEE_COOLDOWN_FRAMES: 15,
  THROW_FRAMES: 16,        // frames the throw travel takes to cover grabThrow.distance
  THROWN_COLLISION_DAMAGE: 10,
  GRAB_WALK_SPEED_MULT: 0.6, // slower than normal walk while dragging a target
  MAX_HOLD_FRAMES: 150,    // 2.5s — auto-releases a forgotten grab (playtest fix)
};

// Hit reactions (§2 Commit 10): knockback impulses and hitstun timing.
export const KNOCKBACK = {
  NORMAL_SPEED: px(3),          // px/frame, initial push on a non-finisher hit
  NORMAL_FRICTION: 0.8,     // knockback vx/vz multiplied by this each frame
  HURT_FRAMES: 12,          // light hitstun duration on a non-finisher hit
  FINISHER_PUSH_SPEED: px(3.5), // px/frame, horizontal push on a finisher knockdown
  FINISHER_KNOCKUP_HEIGHT: px(22), // px, arc peak height on a finisher knockdown
};

// --- Playable characters (§1.2) -------------------------------------------

export const CHARACTERS = {
  kage: {
    id: 'kage',
    name: 'Kage',
    subtitle: 'Ninja',
    health: 100,
    walkSpeed: px(1.4),       // px/frame
    comboDamage: [6, 6, 12],
    comboSpeed: 'medium',
    reach: px(22),             // px
    jumpHeight: px(34),        // px
    grabThrow: { dir: 'backward', distance: px(40) },
    special: {
      name: 'Shuriken Spread',
      hpCost: 10,
      projectileCount: 3,
      damage: 12,
    },
    super: {
      name: 'Shadow Storm',
      damage: 40,
      hitsAllOnScreen: true,
    },
  },
  rikki: {
    id: 'rikki',
    name: 'Rikki',
    subtitle: 'Mongoose',
    health: 85,
    walkSpeed: px(2.1),
    comboDamage: [5, 5, 16],
    comboSpeed: 'fast',
    reach: px(14),
    jumpHeight: px(42),
    grabThrow: { dir: 'forward', distance: px(55) },
    special: {
      name: 'Spin-Dash',
      hpCost: 10,
      travelDistance: px(60),
      damage: 20,
      hitsAllInPath: true,
    },
    super: {
      name: 'Frenzy Bite',
      damage: 55,
      hitsNearestCount: 3,
    },
  },
};

// --- The Snake Army (§1.3) -------------------------------------------------

export const ENEMIES = {
  viperGrunt: {
    id: 'viperGrunt',
    name: 'Viper Grunt',
    hp: 20,
    speed: px(1.0),
    comboHits: 2,
    damagePerHit: 4,
    points: 100,
  },
  sidewinder: {
    id: 'sidewinder',
    name: 'Sidewinder',
    hp: 14,
    speed: px(2.4),
    damagePerHit: 6,
    retreatDistance: px(40), // px, after landing a hit
    points: 150,
  },
  constrictor: {
    id: 'constrictor',
    name: 'Constrictor',
    hp: 55,
    speed: px(0.7),
    armorThreshold: 12, // ignores flinch below this damage
    squeezeDamagePerSec: 3,
    points: 300,
  },
  spittingCobra: {
    id: 'spittingCobra',
    name: 'Spitting Cobra',
    hp: 18,
    speed: px(1.2),
    spitDamage: 6,
    minDistance: px(60),
    maxDistance: px(90),
    spitIntervalFrames: 90,
    points: 250,
  },
  mambaNinja: {
    id: 'mambaNinja',
    name: 'Mamba Ninja',
    hp: 35,
    speed: px(1.9),
    blockChance: 0.33,
    teleportAfterHits: 3,
    comboHits: 2,
    points: 400,
  },
};

// --- Bosses (§1.6, §3 Commit 24) --------------------------------------------

export const BOSSES = {
  fang: {
    id: 'fang',
    name: 'Fang',
    hp: 180,
    speed: px(0.9),
    damagePerHit: 8, // fallback contact damage; charge/pound have their own below
    points: 2000,
    chargeDamage: 18,
    chargeSpeedMult: 5,
    chargeTelegraphFrames: 16,
    groundPoundDamage: 25,
    groundPoundTelegraphFrames: 20, // unblockable, always telegraphed (§2.8)
    summonHpFraction: 0.5,          // summons at 50% HP, once
    summonCount: 2,
    summonType: 'viperGrunt',
    summonHpFraction2: 0.5,         // summoned grunts spawn at 50% HP
  },

  // Stage 2 boss (§1.6, §3 Commit 29): two regular-sized enemies that fight
  // in sync — whichever gets in range first leads the telegraph/strike, the
  // other joins the instant it's also in range (see enemy.js's TwinViperBoss).
  twinVipers: {
    id: 'twinVipers',
    name: 'Twin Vipers',
    hp: 110, // each, independently
    speed: px(1.3),
    damagePerHit: 6,
    comboHits: 2,
    points: 2500,
  },

  // Stage 3 boss: summons repeatedly (every 25% max HP lost, not just once
  // like Fang) and fights entirely at range with a curse bolt.
  nagaPriestess: {
    id: 'nagaPriestess',
    name: 'Naga Priestess',
    hp: 220,
    speed: px(0.8),
    boltDamage: 10,
    boltSpeed: px(3),
    boltIntervalFrames: 100,
    summonThresholds: [0.75, 0.5, 0.25],
    summonCount: 2,
    summonType: 'viperGrunt',
    summonHpFraction: 0.5,
    points: 3500,
  },

  // Stage 4 (final) boss: a real two-phase fight — phase 2 kicks in at 50%
  // HP with a speed boost and Coil Slam, an omnidirectional unblockable AOE
  // no earlier attack in the game uses (every other attack is frontal-only).
  generalOuroboros: {
    id: 'generalOuroboros',
    name: 'General Ouroboros',
    hp: 300,
    speed: px(0.8),
    damagePerHit: 10,
    points: 5000,
    phase2HpFraction: 0.5,
    phase2SpeedMult: 1.6,
    coilSlamDamage: 22,
    coilSlamTelegraphFrames: 22,
  },
};

export const BOSS_ENTRANCE_FRAMES = 90; // camera-locked pause before the fight starts

// --- Spawn / aggression governor (§1.3) ------------------------------------

export const SPAWN = {
  MAX_ACTIVE: 4,
  MAX_ATTACKING: 2,
};

// --- Feel requirements (§2) -------------------------------------------------

export const FEEL = {
  HITSTOP_NORMAL_FRAMES: 4,
  HITSTOP_FINISHER_FRAMES: 8,
  HITSTOP_SUPER_FRAMES: 12,

  SHAKE_FINISHER: { px: px(3), frames: 5 }, // the `px` key is this shake's magnitude, unrelated to the px() scale helper
  SHAKE_SUPER: { px: px(6), frames: 10 },

  HIT_FLASH_FRAMES: 2,

  KNOCKDOWN_GETUP_FRAMES: 40,
  KNOCKDOWN_INVINCIBLE_FRAMES: 15, // last N frames of getup

  COMBO_CHAIN_WINDOW_FRAMES: 90,
  COMBO_MULTIPLIER_THRESHOLD: 5,

  ATTACK_CANCEL_WINDOW_PCT: 0.4, // last 40% of attack anim can cancel to next hit
  COMBO_RESET_FRAMES: 30,        // no input for this long resets the combo

  COYOTE_GRACE_FRAMES: 3,

  ENEMY_TELEGRAPH_MIN_FRAMES: 12,
};

// Generic enemy AI timing (§3 Commit 13): idle -> approach -> windup ->
// attack -> recover, shared by every enemy type. Per-type numbers (hp,
// speed, damage) live on ENEMIES above.
export const ENEMY_AI = {
  ATTACK_RANGE_X: px(20), // px, x-distance at which an enemy stops approaching
  ATTACK_RANGE_Z: px(10), // z-distance tolerance for the same check
  WINDUP_FRAMES: FEEL.ENEMY_TELEGRAPH_MIN_FRAMES, // 12: visible pose change before the hit
  ATTACK_ACTIVE_START_FRAME: 2,
  ATTACK_ACTIVE_END_FRAME: 5,
  ATTACK_GAP_FRAMES: 8,  // gap between hits within a multi-hit combo
  RECOVER_FRAMES: 30,
  REACH: px(16),

  // Aggression governor / spawn manager (§1.3, §3 Commit 14). Enemies denied
  // an attack slot hold at a per-slot offset instead of stacking on the
  // player. Slot count matches SPAWN.MAX_ACTIVE.
  CIRCLE_Z_OFFSETS: [-10, 10, -18, 18].map(px),
  CIRCLE_X_PADDING: px(10), // extra hold-distance per slot index beyond the first
};

// Sidewinder: strafe-and-dash pattern (§3 Commit 15).
export const SIDEWINDER_AI = {
  STRAFE_RADIUS: px(40),        // px, x-distance kept while circling before dashing in
  STRAFE_SPEED_MULT: 1,     // circling uses the base speed
  DASH_SPEED_MULT: 3,       // speed while closing in for the strike
  DASH_TRIGGER_RANGE: px(55),   // px, starts the dash-in once this close while strafing
  RETREAT_DISTANCE: px(40),     // px, matches ENEMIES.sidewinder.retreatDistance
  RETREAT_SPEED_MULT: 2,
};

// Constrictor: armored grab-and-squeeze (§3 Commit 15).
export const CONSTRICTOR_AI = {
  GRAB_RANGE_X: px(16),
  SQUEEZE_DAMAGE_INTERVAL_FRAMES: 60, // one damage tick per second
  SQUEEZE_ESCAPE_MASHES: 8,           // attack presses needed to break free
};

// Spitting Cobra: keeps range, spits venom (§3 Commit 16).
export const COBRA_AI = {
  PROJECTILE_SPEED: px(2),
  Z_ALIGN_SPEED_MULT: 0.5,
  WINDUP_FRAMES: 10,
  RECOVER_FRAMES: 20,
};

// Generic projectile behavior (§1.4, Commit 16).
export const PROJECTILE = {
  LIFE_FRAMES: 120,
  FRAME_HOLD: 4, // logic frames per in-flight animation frame (spin/wobble, §4)
};

// Breakables and pickups (§3 Commit 23).
export const PICKUP = {
  BREAKABLE_HP: 8,
  PICKUP_LIFE_FRAMES: 600,
  SUSHI_HEAL: 30,
  SCROLL_METER_PCT: 50,
  COIN_SCORE: 500,
};

// Mamba Ninja: blocks, teleports after being hit enough times (§3 Commit 17).
export const MAMBA_AI = {
  TELEPORT_DISTANCE: px(16), // px behind the target it reappears at
};

// HUD (§3 Commit 25). Lives/continues are fully wired into a game-over flow
// in Commit 27 — for now the HUD just displays the count.
export const HUD = {
  START_LIVES: 3,
  GHOST_DRAIN_PER_FRAME: 0.5, // hp/frame the "damage taken" ghost bar lags by
};

// --- Scoring, ranking, persistence (§3 Commit 30) ---------------------------
// Killing an enemy awards its ENEMIES/BOSSES `points` value, multiplied by
// whichever combo tier is active when the killing blow lands (§2.9's combo
// counter, tracked in hud.js). Clearing a stage adds a no-damage bonus (if
// untouched) and a time bonus that decays the longer the stage took.
export const SCORE = {
  COMBO_TIERS: [
    { count: 20, multiplier: 4 },
    { count: 10, multiplier: 3 },
    { count: 5, multiplier: 2 },
  ],
  NO_DAMAGE_BONUS: 1000,
  TIME_BONUS_MAX: 2000,
  TIME_BONUS_PAR_FRAMES: 180 * 60, // 3 minutes at 60fps: full time bonus inside this
  TIME_BONUS_ZERO_FRAMES: 600 * 60, // 10 minutes: time bonus floors to 0 past this
  HIGH_SCORE_KEY: 'ninjasAndMongooses.highScores',
  HIGH_SCORE_MAX_ENTRIES: 10,
};

// --- Audio (§3 Commit 26) ----------------------------------------------------
// Chiptune sequencer data: fixed-length step arrays looped at
// FRAMES_PER_STEP logic frames per step. A step is a note-name string
// ('C4'), or null for a rest; drum steps are 'kick' | 'snare' | 'hihat' |
// null. melody/bass/drums must all be the same length per track.
// Stage themes for stages 2-4 are added alongside those stages in Commit 28.
export const MUSIC = {
  FRAMES_PER_STEP: 8, // 7.5 steps/sec at 60 logic fps
  SFX_VOLUME: 0.35,
  MUSIC_VOLUME: 0.22,

  TRACKS: {
    title: {
      melody: ['E5', null, 'G5', null, 'B5', null, 'E6', null, 'B5', null, 'G5', null, 'E5', null, null, null],
      bass: ['E3', null, null, null, 'B3', null, null, null, 'C4', null, null, null, 'G3', null, null, null],
      drums: ['kick', null, 'hihat', null, 'snare', null, 'hihat', null, 'kick', null, 'hihat', null, 'snare', null, 'hihat', null],
    },
    stage1: {
      melody: ['C5', null, 'D5', null, 'Ds5', null, 'D5', null, 'C5', null, null, null, 'Gs4', null, null, null],
      bass: ['C3', null, null, null, 'Gs2', null, null, null, 'As2', null, null, null, 'F2', null, null, null],
      drums: ['kick', null, null, 'hihat', 'snare', null, 'hihat', null, 'kick', null, null, 'hihat', 'snare', null, 'hihat', null],
    },
    // Stage 2-4 themes (§3 Commit 28), one per stage per §1.6/§3's plan.
    stage2: {
      melody: ['D5', null, 'F5', null, 'G5', null, 'F5', null, 'D5', null, null, null, 'A4', null, null, null],
      bass: ['D3', null, null, null, 'A2', null, null, null, 'As2', null, null, null, 'G2', null, null, null],
      drums: ['kick', null, 'hihat', null, 'snare', null, 'hihat', 'hihat', 'kick', null, 'hihat', null, 'snare', null, 'hihat', null],
    },
    stage3: {
      melody: ['A4', null, 'As4', null, 'C5', null, 'As4', null, 'A4', null, null, null, 'E4', null, null, null],
      bass: ['A2', null, null, null, 'E2', null, null, null, 'F2', null, null, null, 'Cs2', null, null, null],
      drums: ['kick', null, null, 'hihat', 'snare', 'hihat', null, 'hihat', 'kick', null, null, 'hihat', 'snare', 'hihat', null, 'hihat'],
    },
    stage4: {
      melody: ['E4', null, 'G4', null, 'Gs4', null, 'G4', null, 'E4', null, 'Cs4', null, 'D4', null, null, null],
      bass: ['E2', null, null, 'E2', 'B1', null, null, 'B1', 'C2', null, null, 'C2', 'Gs1', null, null, null],
      drums: ['kick', 'hihat', null, 'hihat', 'snare', 'hihat', null, 'hihat', 'kick', 'hihat', null, 'hihat', 'snare', 'hihat', 'kick', 'hihat'],
    },
  },
};
