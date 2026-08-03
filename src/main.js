// Boot, canvas setup, fixed-timestep game loop, and the scene state machine
// (§3 Commit 27): Title -> Select -> Gameplay -> (Paused/Stage Clear/Game
// Over) -> Victory.

import { tickInput, pollGamepads, getActionState, justPressed, hasRealInputThisFrame } from './input.js';
import { depthSort, Projectile, Breakable, Pickup } from './entity.js';
import { SCREEN, LOGIC_STEP, MAX_FRAME_TIME, FLOOR, GRAB, FEEL, SPAWN, SUPER, PICKUP, HUD, SCORE, ENEMY_AI, WORLD_SCALE } from './data.js';
import { Player } from './player.js';
import { Enemy, createEnemy, updateAggressionGovernor } from './enemy.js';
import { drawSprite, drawSpriteSilhouette } from './gfx.js';
import {
  getAttackHitbox, getHurtbox, boxesOverlap, resolveHits, drawBox, applyHit,
  tickShake, getShakeOffset, tickFlash, getFlashAlpha,
} from './combat.js';
import { buildStage1, buildStage2, buildStage3, buildStage4, updateCamera, drawStage, lockCamera, unlockCamera } from './stage.js';
import { SUSHI_ICON, SCROLL_ICON, COIN_ICON } from './sprites.js';
import { drawHud, registerComboHit, tickCombos, getComboMultiplier } from './hud.js';
import * as audio from './audio.js';
import {
  Scene, createSelectState, updateSelect, drawTitle, drawSelect, drawPauseOverlay,
  drawStageClear, drawGameOver, drawVictory, drawCredits, drawDemoLabel,
  CONTINUE_SECONDS, MAX_CONTINUES, STAGE_CLEAR_FRAMES,
  ATTRACT_IDLE_FRAMES, ATTRACT_MAX_FRAMES, CREDITS_AUTO_ADVANCE_FRAMES,
} from './scenes.js';
import { topHighScore, recordHighScore } from './scores.js';
import { tickParticles, drawParticles, tickAmbientParticles, drawAmbientParticles, spawnDefeatPoof } from './particles.js';
import { driveAttractBot, releaseAttractBot } from './attract.js';

// Browser autoplay policy: the AudioContext can only start after a user
// gesture. Fires once, whichever comes first (§3 Commit 26).
window.addEventListener('keydown', () => audio.init(), { once: true });
window.addEventListener('pointerdown', () => audio.init(), { once: true });

// Reach used to project an attacker's hitbox — Players keep it on
// stats.reach, Enemies keep it directly on the instance.
function getReach(entity) {
  return entity.reach ?? entity.stats?.reach ?? ENEMY_AI.REACH;
}

const canvas = document.getElementById('game');
canvas.width = SCREEN.W;
canvas.height = SCREEN.H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

// Canvas text doesn't scale with anything else automatically (§4 Phase 5
// Step 4) — every font declaration in this file uses this instead of a
// bare '8px monospace' literal.
const HUD_FONT_SIZE = 8 * WORLD_SCALE;

let accumulator = 0;
let lastTime = performance.now();

// Rolling FPS measurement based on real render calls per second.
let fpsFrameCount = 0;
let fpsLastSample = performance.now();
let fpsDisplay = 0;

const PICKUP_SPRITES = { sushi: SUSHI_ICON, scroll: SCROLL_ICON, coin: COIN_ICON };

// Stages in play order — the last entry's boss defeat routes to Victory
// rather than Stage Clear, and nothing else here needed to change to add
// these three (§3 Commit 28). Their bosses (Twin Vipers, Naga Priestess,
// General Ouroboros) arrive in Commit 29; reaching one before then isn't
// reachable in this commit's own testing since it requires clearing the
// stage before it first, same as Stage 1 shipped two commits ahead of Fang.
const STAGES = [buildStage1, buildStage2, buildStage3, buildStage4];

// --- Scene state --------------------------------------------------------------
let scene = Scene.TITLE;
let selectState = createSelectState();
let titleBlinkTimer = 0;
let stageClearTimer = 0;
let gameOverTimer = 0;
let continuesLeft = MAX_CONTINUES;
let cachedHighScore = topHighScore(); // refreshed whenever a run ends (returnToTitle())

// Attract mode and credits (§3 Commit 33).
let titleIdleTimer = 0;
let attractTimer = 0;
let attractMode = false; // true only while Scene.ATTRACT is (or was) driving player1
let creditsTimer = 0;

// --- Gameplay world state (created/reset by loadStage(), §3 Commit 27) ------
let camera = null;
let stage = null;
let player1 = null;
let player2 = null;
let entities = [];
let spawnQueue = [];
let stageIndex = 0;
let waveIndex = 0;
let lockedWaveEnemies = [];
// Every currently-active boss entity for this stage's fight — length 1 for
// every boss except Twin Vipers (§3 Commit 29), which is 2 linked entities
// fought at once. Drives the boss HUD (§3 Commit 24) and the defeat check.
let currentBossGroup = [];
let bossTriggered = false;
let spawnCounter = 0;
let stageFrameTimer = 0; // frames since this stage loaded — drives the time bonus (§3 Commit 30)

// Exposed for local debugging/inspection only; not used by game logic.
window.__game = {
  get scene() { return scene; },
  get player1() { return player1; },
  get player2() { return player2; },
  get entities() { return entities; },
  get spawnQueue() { return spawnQueue; },
  get camera() { return camera; },
  get stage() { return stage; },
  get waveIndex() { return waveIndex; },
  get currentBossGroup() { return currentBossGroup; },
};

let debugBoxes = false;
window.addEventListener('keydown', (e) => {
  if (e.key === 'F1') {
    debugBoxes = !debugBoxes;
    e.preventDefault();
  }
});

// (Re)builds the gameplay world for STAGES[idx] from scratch — fresh
// entities/spawn queue/wave state every time, so stage transitions,
// continues, and restarts from the title screen never carry over stale
// state (§3 Commit 27's "no leaks" requirement).
function loadStage(idx) {
  stageIndex = idx;
  stage = STAGES[idx]();
  camera = { x: 0 };
  waveIndex = 0;
  lockedWaveEnemies = [];
  currentBossGroup = [];
  bossTriggered = false;
  spawnQueue = [];
  spawnCounter = 0;
  stageFrameTimer = 0;

  player1.x = 120 * WORLD_SCALE; player1.z = 24 * WORLD_SCALE; player1.facing = 1;
  player1.tookDamageThisStage = false;
  entities = [player1];
  if (player2) {
    player2.x = 100 * WORLD_SCALE; player2.z = 24 * WORLD_SCALE; player2.facing = 1;
    player2.tookDamageThisStage = false;
    entities.push(player2);
  }
  for (const b of stage.breakables) {
    entities.push(new Breakable({ ...b, hp: PICKUP.BREAKABLE_HP }));
  }
  audio.playMusic(`stage${idx + 1}`);
}

function startNewGame(p1CharId, p2CharId) {
  continuesLeft = MAX_CONTINUES;
  player1 = new Player(p1CharId, 1, { x: 120 * WORLD_SCALE, z: 24 * WORLD_SCALE });
  player2 = p2CharId ? new Player(p2CharId, 2, { x: 100 * WORLD_SCALE, z: 24 * WORLD_SCALE }) : null;
  loadStage(0);
  scene = Scene.GAMEPLAY;
}

// Consumes a continue: fully restores every player currently in the game and
// restarts the stage they game-overed on (classic arcade behavior).
function continueGame() {
  continuesLeft--;
  for (const p of [player1, player2]) {
    if (!p) continue;
    p.hp = p.maxHp;
    p.alive = true;
    p.lives = HUD.START_LIVES;
    p.superMeter = 0;
  }
  loadStage(stageIndex);
  scene = Scene.GAMEPLAY;
}

// The run is truly over here — either Victory or a final Game Over with no
// continues left — so this is the one place to bank the score before the
// players are dropped (§3 Commit 30).
function returnToTitle() {
  const finalScore = [player1, player2].filter(Boolean).reduce((sum, p) => sum + p.score, 0);
  recordHighScore(finalScore);
  cachedHighScore = topHighScore();
  scene = Scene.TITLE;
  player1 = null;
  player2 = null;
  entities = [];
}

// P2 joins by pressing Start; spawns as Rikki next to Player 1 if they
// skipped the character-select screen (§3 Commit 20/27). Returns true the
// frame a join actually happens, so the caller can tell a "join" Start press
// apart from a "pause" one — keyboard binds Enter to both players' start
// (§1.5), so a single keypress sets both justPressed(1,'start') and
// justPressed(2,'start') at once.
function tryJoinPlayer2() {
  if (player2 || !justPressed(2, 'start')) return false;
  player2 = new Player('rikki', 2, { x: player1.x - 20 * WORLD_SCALE, z: player1.z, facing: player1.facing });
  entities.push(player2);
  return true;
}

function resolveCombat() {
  for (const attacker of entities) {
    // takeDamage() sets `alive = false` on a killing blow but never clears
    // hitboxActive — without this check, a corpse keeps its last active
    // swing "live" and can land a surprise ghost hit on anyone it hadn't
    // already hit, for as long as it lingers before cleanupDead() removes
    // it (playtest fix).
    if (!attacker.hitboxActive || !attacker.alive) continue;
    const hitbox = getAttackHitbox(attacker, getReach(attacker));
    // Friendly fire is off: players never hit each other (§3 Commit 20).
    const targets = entities.filter((e) => e !== attacker && !(attacker instanceof Player && e instanceof Player));
    const newlyHit = resolveHits(hitbox, targets, attacker.hitTargets);
    for (const target of newlyHit) {
      attacker.hitTargets.add(target);
      const damage = attacker.currentAttackDamage();
      applyHit(target, attacker, damage, { finisher: !!attacker.attackKnocksDown });
      const killedEnemy = target instanceof Enemy && !target.alive;
      if (killedEnemy) {
        audio.sfxEnemyDeath();
        spawnDefeatPoof(target.x, target.y, target.z);
      }
      // Super meter fills 1% per point of damage dealt (§3 Commit 19).
      if (attacker instanceof Player) {
        attacker.superMeter = Math.min(SUPER.METER_MAX, attacker.superMeter + damage);
        registerComboHit(attacker); // §2.9 combo counter, shown in the HUD
        // Score for damage (§3 Commit 30): a kill awards the enemy's point
        // value, scaled by whatever combo tier this hit just reached.
        if (killedEnemy) attacker.score += target.points * getComboMultiplier(attacker);
      }
    }
  }
}

function resolveThrownCollisions() {
  for (const thrownEntity of entities) {
    if (!thrownEntity.thrown) continue;
    for (const other of entities) {
      if (other === thrownEntity || other === thrownEntity.thrownBy) continue;
      if (!other.alive || other.invincible || other.beingGrabbed) continue;
      if (boxesOverlap(getHurtbox(thrownEntity), getHurtbox(other))) {
        other.takeDamage(GRAB.THROWN_COLLISION_DAMAGE);
        other.hitFlashTimer = FEEL.HIT_FLASH_FRAMES;
        thrownEntity.endThrow();
        break;
      }
    }
  }
}

// The instant a Breakable dies, drop its item at that spot (§3 Commit 23).
function resolveBreakableDrops() {
  for (const b of entities) {
    if (!(b instanceof Breakable) || b.alive || b.dropped) continue;
    b.dropped = true;
    if (!b.dropType) continue;
    entities.push(new Pickup({
      x: b.x,
      z: b.z,
      kind: b.dropType,
      sprite: PICKUP_SPRITES[b.dropType],
      lifeFrames: PICKUP.PICKUP_LIFE_FRAMES,
    }));
  }
}

// A player walking over a Pickup collects it immediately (§3 Commit 23).
function resolvePickups() {
  for (const pickup of entities) {
    if (!(pickup instanceof Pickup) || !pickup.alive) continue;
    for (const p of [player1, player2]) {
      if (!p || !p.alive) continue;
      if (!boxesOverlap(getHurtbox(pickup), getHurtbox(p))) continue;
      if (pickup.kind === 'sushi') p.hp = Math.min(p.maxHp, p.hp + PICKUP.SUSHI_HEAL);
      else if (pickup.kind === 'scroll') p.superMeter = Math.min(SUPER.METER_MAX, p.superMeter + PICKUP.SCROLL_METER_PCT);
      else if (pickup.kind === 'coin') p.score += PICKUP.COIN_SCORE;
      audio.sfxPickup();
      pickup.alive = false;
      break;
    }
  }
}

function activeEnemyCount() {
  let n = 0;
  for (const e of entities) if (e instanceof Enemy && e.alive) n++;
  return n;
}

function nextFreeOrbitSlot() {
  const used = new Set();
  for (const e of entities) if (e instanceof Enemy && e.alive) used.add(e.orbitSlot);
  for (let i = 0; i < SPAWN.MAX_ACTIVE; i++) if (!used.has(i)) return i;
  return 0;
}

// Releases queued enemies as active slots free up (§1.3, Commit 14): never
// more than SPAWN.MAX_ACTIVE on screen, and never two enemies sharing a slot.
// Enemies enter just past the right edge of the camera and spread across
// the floor's z band so they don't stack on arrival.
function updateSpawns() {
  while (spawnQueue.length > 0 && activeEnemyCount() < SPAWN.MAX_ACTIVE) {
    const typeId = spawnQueue.shift();
    const orbitSlot = nextFreeOrbitSlot();
    spawnCounter++;
    const x = camera.x + SCREEN.W + 16 * WORLD_SCALE + (spawnCounter % 3) * (20 * WORLD_SCALE);
    const z = 6 * WORLD_SCALE + ((spawnCounter * 13) % (40 * WORLD_SCALE));
    entities.push(createEnemy(typeId, { x, z, facing: -1, orbitSlot }));
  }
}

// Wave director (§3 Commit 22): as the leading player crosses each wave's
// trigger point, its enemies enter the fight. A locked wave holds the
// camera until every enemy it spawned is dead — since the arena is sealed
// off anyway, its enemies spawn immediately rather than drip-feeding
// through the MAX_ACTIVE spawn manager (which is for ambient encounters).
// No-damage and time bonuses (§3 Commit 30), awarded to every active player
// the instant a stage's boss dies. Time bonus decays linearly from
// TIME_BONUS_MAX at TIME_BONUS_PAR_FRAMES down to 0 at TIME_BONUS_ZERO_FRAMES.
function awardStageClearBonus() {
  const elapsed = stageFrameTimer;
  const span = SCORE.TIME_BONUS_ZERO_FRAMES - SCORE.TIME_BONUS_PAR_FRAMES;
  const overPar = Math.max(0, elapsed - SCORE.TIME_BONUS_PAR_FRAMES);
  const timeBonus = Math.round(SCORE.TIME_BONUS_MAX * Math.max(0, 1 - overPar / span));

  for (const p of [player1, player2]) {
    if (!p) continue;
    p.score += timeBonus;
    if (!p.tookDamageThisStage) p.score += SCORE.NO_DAMAGE_BONUS;
  }
}

function updateWaveDirector() {
  if (stage.arenaLocked) {
    if (currentBossGroup.length > 0) {
      if (currentBossGroup.every((b) => !b.alive)) {
        unlockCamera(stage);
        currentBossGroup = [];
        // A boss kill is a satisfying place to end the demo (§3 Commit 33)
        // rather than actually running the real stage-clear/victory flow.
        if (attractMode) {
          endAttractMode();
          return;
        }
        awardStageClearBonus();
        // Boss down: either the next stage's Stage Clear banner, or, if
        // this was the last stage in STAGES, Victory (§3 Commit 27).
        if (stageIndex + 1 >= STAGES.length) {
          scene = Scene.VICTORY;
        } else {
          scene = Scene.STAGE_CLEAR;
          stageClearTimer = STAGE_CLEAR_FRAMES;
        }
      }
      return;
    }
    if (lockedWaveEnemies.every((e) => !e.alive)) {
      unlockCamera(stage);
      lockedWaveEnemies = [];
    }
    return;
  }

  const alive = [player1, player2].filter((p) => p && p.alive);
  if (alive.length === 0) return;
  const leadX = Math.max(...alive.map((p) => p.x));

  if (waveIndex >= stage.waves.length) {
    // All regular waves cleared: the boss trigger is next (§3 Commit 24).
    if (stage.boss && !bossTriggered && leadX >= stage.boss.at) {
      bossTriggered = true;
      lockCamera(stage, camera);
      if (stage.boss.typeId === 'twinVipers') {
        // Two linked entities fought at once (§3 Commit 29) rather than one.
        const a = createEnemy('twinVipers', { x: camera.x + SCREEN.W - 60 * WORLD_SCALE, z: 16 * WORLD_SCALE, facing: -1, orbitSlot: nextFreeOrbitSlot() });
        const b = createEnemy('twinVipers', { x: camera.x + SCREEN.W - 30 * WORLD_SCALE, z: 32 * WORLD_SCALE, facing: -1, orbitSlot: nextFreeOrbitSlot() });
        a.partner = b;
        b.partner = a;
        currentBossGroup = [a, b];
        entities.push(a, b);
      } else {
        const boss = createEnemy(stage.boss.typeId, {
          x: camera.x + SCREEN.W - 40 * WORLD_SCALE,
          z: 24 * WORLD_SCALE,
          facing: -1,
          orbitSlot: nextFreeOrbitSlot(),
        });
        currentBossGroup = [boss];
        entities.push(boss);
      }
      audio.sfxBossRoar();
    }
    return;
  }

  const wave = stage.waves[waveIndex];
  if (leadX < wave.at) return;

  waveIndex++;

  if (wave.lock) {
    lockCamera(stage, camera);
    lockedWaveEnemies = wave.enemies.map((typeId, i) => {
      const orbitSlot = nextFreeOrbitSlot();
      const e = createEnemy(typeId, {
        x: camera.x + SCREEN.W - 20 * WORLD_SCALE - i * (20 * WORLD_SCALE),
        z: 6 * WORLD_SCALE + ((i * 13) % (40 * WORLD_SCALE)),
        facing: -1,
        orbitSlot,
      });
      entities.push(e);
      return e;
    });
  } else {
    spawnQueue.push(...wave.enemies);
  }
}

const DEATH_CLEANUP_FRAMES = 90;

function cleanupDead() {
  for (let i = entities.length - 1; i >= 0; i--) {
    const e = entities[i];
    if (e instanceof Enemy && !e.alive && e.deathTimer > DEATH_CLEANUP_FRAMES) {
      entities.splice(i, 1);
    } else if (e instanceof Projectile && (e.destroyed || e.lifeTimer <= 0)) {
      entities.splice(i, 1);
    } else if (e instanceof Breakable && !e.alive && e.dropped) {
      entities.splice(i, 1);
    } else if (e instanceof Pickup && !e.alive) {
      entities.splice(i, 1);
    }
  }
}

// Drains any projectile specs entities queued this frame (Spitting Cobra's
// venom spit, Kage's shuriken spread) into real Projectile entities
// (§3 Commits 16 and 18).
function spawnPendingProjectiles() {
  for (const e of entities) {
    if (!e.pendingProjectiles || e.pendingProjectiles.length === 0) continue;
    for (const spec of e.pendingProjectiles) {
      entities.push(new Projectile({ ...spec, owner: e }));
    }
    e.pendingProjectiles.length = 0;
  }
}

// Drains a boss's queued summons (Fang's 2 grunts at 50% HP) into real
// Enemy instances (§3 Commit 24).
function spawnPendingSummons() {
  for (const e of entities) {
    if (!e.pendingSummons || e.pendingSummons.length === 0) continue;
    for (const spec of e.pendingSummons) {
      const orbitSlot = nextFreeOrbitSlot();
      entities.push(createEnemy(spec.typeId, {
        x: e.x + (Math.random() < 0.5 ? -30 * WORLD_SCALE : 30 * WORLD_SCALE),
        z: 6 * WORLD_SCALE + Math.floor(Math.random() * (36 * WORLD_SCALE)),
        facing: -1,
        orbitSlot,
        hpFraction: spec.hpFraction,
      }));
    }
    e.pendingSummons.length = 0;
  }
}

// Projectiles are destroyed by a player's attack hitbox, and otherwise
// damage whatever they hit (typically the player) before being destroyed.
function resolveProjectiles() {
  for (const p of entities) {
    if (!(p instanceof Projectile) || p.destroyed) continue;

    for (const attacker of entities) {
      if (attacker === p || attacker === p.owner || !attacker.hitboxActive || !attacker.alive) continue;
      const hitbox = getAttackHitbox(attacker, getReach(attacker));
      if (boxesOverlap(hitbox, getHurtbox(p))) {
        p.destroyed = true;
        break;
      }
    }
    if (p.destroyed) continue;

    for (const other of entities) {
      if (other === p || other === p.owner || !other.alive || other.invincible || other.beingGrabbed) continue;
      if (other instanceof Projectile) continue;
      if (boxesOverlap(getHurtbox(p), getHurtbox(other))) {
        applyHit(other, p, p.damage, { finisher: false });
        // Projectile-style specials (Kage's shuriken) refund their HP cost
        // the instant any shuriken connects (§3 Commit 18).
        if (p.refundAmount && p.owner) {
          p.owner.hp = Math.min(p.owner.maxHp, p.owner.hp + p.refundAmount);
        }
        if (p.owner instanceof Player) {
          p.owner.superMeter = Math.min(SUPER.METER_MAX, p.owner.superMeter + p.damage);
        }
        p.destroyed = true;
        break;
      }
    }
  }
}

// Drains any pending super effect (set on the impact frame of a super's
// animation) and applies it to the right set of enemies (§3 Commit 19).
function resolveSuperEffects() {
  for (const p of entities) {
    if (!(p instanceof Player) || !p.pendingSuperEffect) continue;
    const effect = p.pendingSuperEffect;
    p.pendingSuperEffect = null;

    let targets = entities.filter((e) => e instanceof Enemy && e.alive && !e.beingGrabbed);
    if (effect.mode === 'nearest') {
      targets = targets
        .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))
        .slice(0, effect.count);
    }

    for (const t of targets) {
      t.takeDamage(effect.damage);
      t.hitFlashTimer = FEEL.HIT_FLASH_FRAMES;
      t.hitstopTimer = Math.max(t.hitstopTimer, FEEL.HITSTOP_SUPER_FRAMES);
    }
  }
}

// Picks whichever active player is closest in x, so enemies engage
// whoever's nearest rather than always ganging up on P1 (§3 Commit 20).
function nearestAlivePlayer(x) {
  const alivePlayers = [player1, player2].filter((p) => p && p.alive);
  if (alivePlayers.length === 0) return null;
  return alivePlayers.reduce((a, b) => (Math.abs(a.x - x) <= Math.abs(b.x - x) ? a : b));
}

// True once every player still in the game is both dead and out of lives
// (§3 Commit 27) — the cue for Game Over.
function allPlayersOut() {
  const active = [player1, player2].filter(Boolean);
  return active.length > 0 && active.every((p) => !p.alive && p.lives <= 0);
}

// The core simulation step, shared by real gameplay and attract mode (§3
// Commit 33) — entity updates, combat resolution, wave director, camera,
// feel timers. Scene-specific concerns (pause, join, game-over) stay in
// each caller.
function stepGameplayWorld(dt) {
  stageFrameTimer++;
  tickParticles();
  tickAmbientParticles(stage.name);
  const grabCandidates = entities.filter((e) => !(e instanceof Player)); // friendly fire off: never grab a teammate
  for (const e of entities) {
    if (e instanceof Player) e.setGrabCandidates(grabCandidates);
    if (e instanceof Enemy) e.target = nearestAlivePlayer(e.x);
  }
  updateAggressionGovernor(entities.filter((e) => e instanceof Enemy));
  for (const e of entities) e.update(dt);
  resolveCombat();
  resolveThrownCollisions();
  resolveBreakableDrops();
  resolvePickups();
  spawnPendingProjectiles();
  spawnPendingSummons();
  resolveProjectiles();
  resolveSuperEffects();
  updateWaveDirector();
  updateSpawns();
  cleanupDead();
  updateCamera(camera, stage, [player1, player2], SCREEN.W);
  clampPlayersToScreen();
  tickShake();
  tickFlash();
  tickCombos([player1, player2]);
}

// Keeps players from running off the visible screen (playtest fix) — bounds
// them to the current camera viewport, same as any beat-em-up's invisible
// side walls. Runs after updateCamera() so it clamps against this frame's
// actual camera position, and naturally respects stage bounds too, since
// the camera itself is already clamped to [0, stage.width - screenW].
function clampPlayersToScreen() {
  const margin = 4 * WORLD_SCALE;
  for (const p of [player1, player2]) {
    if (!p) continue;
    const minX = camera.x + p.w / 2 + margin;
    const maxX = camera.x + SCREEN.W - p.w / 2 - margin;
    p.x = Math.max(minX, Math.min(maxX, p.x));
  }
}

function updateGameplayScene(dt) {
  const didJoin = tryJoinPlayer2();

  // The same keypress that just brought P2 in shouldn't also pause the game
  // (see tryJoinPlayer2()'s note on the shared Enter key) — skip the pause
  // check entirely for that one frame.
  if (!didJoin && (justPressed(1, 'start') || justPressed(2, 'start'))) {
    scene = Scene.PAUSED;
    return;
  }

  stepGameplayWorld(dt);

  if (scene === Scene.GAMEPLAY && allPlayersOut()) {
    scene = Scene.GAME_OVER;
    gameOverTimer = CONTINUE_SECONDS * 60;
  }
}

function updateTitleScene() {
  audio.playMusic('title');
  titleBlinkTimer = (titleBlinkTimer + 1) % 60;
  if (justPressed(1, 'start') || justPressed(2, 'start')) {
    selectState = createSelectState();
    scene = Scene.SELECT;
    return;
  }

  // Attract mode after being idle a while (§3 Commit 33). Any real device
  // input resets the idle clock; the demo bot's own synthetic presses never
  // reach hasRealInputThisFrame(), so this only fires from real inactivity.
  titleIdleTimer = hasRealInputThisFrame() ? 0 : titleIdleTimer + 1;
  if (titleIdleTimer >= ATTRACT_IDLE_FRAMES) startAttractMode();
}

// Boots a real (if bot-driven) Stage 1 session to show off actual gameplay
// on the title screen. Ends on real input, a boss kill, or a time cap —
// never touches high scores, since it isn't a real run.
function startAttractMode() {
  attractMode = true;
  attractTimer = 0;
  player1 = new Player('kage', 1, { x: 120 * WORLD_SCALE, z: 24 * WORLD_SCALE });
  player1.invincible = true; // the demo is for show, not a real (losable) run
  player2 = null;
  loadStage(0);
  scene = Scene.ATTRACT;
}

function endAttractMode() {
  releaseAttractBot(player1);
  attractMode = false;
  titleIdleTimer = 0;
  scene = Scene.TITLE;
  player1 = null;
  player2 = null;
  entities = [];
}

function updateAttractScene(dt) {
  if (hasRealInputThisFrame()) {
    endAttractMode();
    return;
  }
  attractTimer++;
  if (attractTimer >= ATTRACT_MAX_FRAMES) {
    endAttractMode();
    return;
  }

  driveAttractBot(player1, entities);
  stepGameplayWorld(dt);
}

function updateSelectScene() {
  const ready = updateSelect(selectState);
  if (ready) startNewGame(selectState.p1Char, selectState.p2Joined ? selectState.p2Char : null);
}

function updatePausedScene() {
  if (justPressed(1, 'start') || (player2 && justPressed(2, 'start'))) scene = Scene.GAMEPLAY;
}

function updateStageClearScene() {
  stageClearTimer--;
  if (stageClearTimer <= 0) {
    loadStage(stageIndex + 1);
    scene = Scene.GAMEPLAY;
  }
}

function updateGameOverScene() {
  gameOverTimer--;
  if ((justPressed(1, 'start') || (player2 && justPressed(2, 'start'))) && continuesLeft > 0) {
    continueGame();
    return;
  }
  if (gameOverTimer <= 0) returnToTitle();
}

function updateVictoryScene() {
  audio.playMusic('title');
  if (justPressed(1, 'start') || (player2 && justPressed(2, 'start'))) {
    scene = Scene.CREDITS;
    creditsTimer = CREDITS_AUTO_ADVANCE_FRAMES;
  }
}

function updateCreditsScene() {
  creditsTimer--;
  if (justPressed(1, 'start') || (player2 && justPressed(2, 'start')) || creditsTimer <= 0) {
    returnToTitle();
  }
}

function update(dt) {
  audio.tickMusic();
  switch (scene) {
    case Scene.TITLE: updateTitleScene(); break;
    case Scene.SELECT: updateSelectScene(); break;
    case Scene.GAMEPLAY: updateGameplayScene(dt); break;
    case Scene.PAUSED: updatePausedScene(); break;
    case Scene.STAGE_CLEAR: updateStageClearScene(); break;
    case Scene.GAME_OVER: updateGameOverScene(); break;
    case Scene.VICTORY: updateVictoryScene(); break;
    case Scene.CREDITS: updateCreditsScene(); break;
    case Scene.ATTRACT: updateAttractScene(dt); break;
  }
  // Must run last: ages the buffer and clears justPressed()'s one-frame
  // flag after every scene has had a chance to read this frame's input.
  tickInput();
}

const ACTIONS_ORDER = ['left', 'right', 'up', 'down', 'attack', 'jump', 'special', 'super', 'start'];

function renderInputDebug() {
  ctx.font = `${HUD_FONT_SIZE}px monospace`;
  for (const player of [1, 2]) {
    const state = getActionState(player);
    const active = ACTIONS_ORDER.filter((a) => state[a]);
    ctx.fillStyle = player === 1 ? '#68c8f0' : '#f08030';
    ctx.fillText(`P${player}: ${active.join(',')}`, 4 * WORLD_SCALE, (20 + player * 10) * WORLD_SCALE);
  }
}

// Boss health bar + name plate at the top of the screen, with an entrance
// pause while the boss is still in its 'entrance' state (§3 Commit 24).
// Takes the whole boss group so Twin Vipers (§3 Commit 29, two entities)
// shows one combined bar rather than only tracking one of the pair.
function drawBossHealthBar(bossGroup) {
  const barX = 40 * WORLD_SCALE;
  const barY = 2 * WORLD_SCALE;
  const barW = SCREEN.W - 80 * WORLD_SCALE;
  const barH = 8 * WORLD_SCALE;

  const hp = bossGroup.reduce((sum, b) => sum + Math.max(0, b.hp), 0);
  const maxHp = bossGroup.reduce((sum, b) => sum + b.maxHp, 0);

  // Framed bar with end-cap posts, matching the player HUD bars (§4). The
  // -2/-1/+4/+2/+1 frame/bevel offsets below are deliberately fixed
  // hairlines, not world-space distances — same convention as hud.js's
  // drawBar().
  ctx.fillStyle = '#000000';
  ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
  ctx.fillStyle = '#68686f';
  ctx.fillRect(barX - 2, barY - 1, 1, barH + 2);
  ctx.fillRect(barX + barW + 1, barY - 1, 1, barH + 2);
  ctx.fillStyle = '#3a0a0a';
  ctx.fillRect(barX, barY, barW, barH);
  const pct = maxHp > 0 ? Math.max(0, hp / maxHp) : 0;
  const fillW = barW * pct;
  ctx.fillStyle = '#d03030';
  ctx.fillRect(barX, barY, fillW, barH);
  if (fillW > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(barX, barY, fillW, 1);
  }

  // Nameplate banner: a dark trapezoid-ish plate (wide bar + tapered end
  // wings) behind the boss name instead of bare text on the background.
  const name = bossGroup[0].name.toUpperCase();
  const plateY = barY + barH + 3 * WORLD_SCALE;
  const plateH = 8 * WORLD_SCALE;
  // name.length * 6 + 10 estimates rendered text width at FONT_SIZE — scales
  // alongside it (see HUD_FONT_SIZE below).
  const plateW = Math.max(40 * WORLD_SCALE, name.length * (6 * WORLD_SCALE) + 10 * WORLD_SCALE);
  const plateX = SCREEN.W / 2 - plateW / 2;
  const wingW = 6 * WORLD_SCALE;
  ctx.fillStyle = '#000000';
  ctx.fillRect(plateX, plateY, plateW, plateH);
  ctx.fillRect(plateX - wingW, plateY + 2, wingW, plateH - 4);
  ctx.fillRect(plateX + plateW, plateY + 2, wingW, plateH - 4);
  ctx.fillStyle = '#3a0a0a';
  ctx.fillRect(plateX + 1, plateY + 1, plateW - 2, plateH - 2);
  ctx.fillStyle = '#d03030';
  ctx.fillRect(plateX + 1, plateY + 1, plateW - 2, 1);

  ctx.font = `${HUD_FONT_SIZE}px monospace`;
  ctx.fillStyle = '#f4f4f4';
  ctx.textAlign = 'center';
  ctx.fillText(name, SCREEN.W / 2, plateY + plateH - 2);
  ctx.textAlign = 'left';

  if (bossGroup.some((b) => b.aiState === 'entrance')) {
    ctx.fillStyle = '#f8d848';
    ctx.textAlign = 'center';
    ctx.fillText('WARNING', SCREEN.W / 2, FLOOR.TOP / 2);
    ctx.textAlign = 'left';
  }
}

// The gameplay world itself — rendered for GAMEPLAY and every scene layered
// on top of a frozen fight (Paused/Stage Clear/Game Over/Victory).
function renderGameplayWorld() {
  drawStage(ctx, stage, camera.x, SCREEN.W, SCREEN.H);
  drawAmbientParticles(ctx); // background atmosphere, behind everything (§3 Commit 31)

  // Floor band guide.
  ctx.strokeStyle = '#404058';
  ctx.strokeRect(0, FLOOR.TOP, SCREEN.W, FLOOR.Z_MAX);

  for (const e of depthSort(entities)) {
    const pos = e.screenPos(camera, FLOOR.TOP);
    const flashing = e.hitFlashTimer > 0;
    const flip = e.facing < 0;
    if (flashing) {
      drawSpriteSilhouette(ctx, e.getSprite(), pos.x - e.w / 2, pos.y - e.h, flip, '#ffffff');
    } else {
      drawSprite(ctx, e.getSprite(), pos.x - e.w / 2, pos.y - e.h, flip);
    }
  }

  drawParticles(ctx, camera, FLOOR.TOP); // impact sparks, dust, defeat poofs

  if (debugBoxes) {
    for (const e of entities) {
      drawBox(ctx, getHurtbox(e), camera, FLOOR.TOP, '#4ca832');
      if (e.hitboxActive) {
        drawBox(ctx, getAttackHitbox(e, getReach(e)), camera, FLOOR.TOP, '#d03030');
      }
    }
  }

  if (currentBossGroup.length > 0) drawBossHealthBar(currentBossGroup);
  drawHud(ctx, player1, player2);

  // Internal diagnostics (FPS, spawn/wave state, raw input state) stay
  // behind the F1 debug toggle — the real HUD (§3 Commit 25) covers what a
  // player actually needs to see.
  if (debugBoxes) {
    ctx.font = `${HUD_FONT_SIZE}px monospace`;
    ctx.fillStyle = '#00ff00';
    ctx.fillText(`FPS: ${fpsDisplay}`, 4 * WORLD_SCALE, 70 * WORLD_SCALE);
    const enemies = entities.filter((e) => e instanceof Enemy);
    const attacking = enemies.filter((e) => e.aiState === 'windup' || e.aiState === 'attack').length;
    ctx.fillStyle = '#f0c090';
    ctx.fillText(`Enemies active: ${enemies.length} attacking: ${attacking} queued: ${spawnQueue.length}`, 4 * WORLD_SCALE, 80 * WORLD_SCALE);
    ctx.fillStyle = stage.arenaLocked ? '#d03030' : '#4ca832';
    ctx.fillText(`Wave ${waveIndex}/${stage.waves.length} locked:${stage.arenaLocked}`, 4 * WORLD_SCALE, 90 * WORLD_SCALE);
    renderInputDebug();
  }
}

function render() {
  const shake = getShakeOffset();
  ctx.save();
  ctx.translate(shake.x, shake.y);

  ctx.fillStyle = '#10102a';
  ctx.fillRect(-4 * WORLD_SCALE, -4 * WORLD_SCALE, SCREEN.W + 8 * WORLD_SCALE, SCREEN.H + 8 * WORLD_SCALE);

  if (scene === Scene.TITLE) {
    drawTitle(ctx, SCREEN.W, SCREEN.H, titleBlinkTimer, cachedHighScore);
  } else if (scene === Scene.SELECT) {
    drawSelect(ctx, SCREEN.W, SCREEN.H, selectState);
  } else if (scene === Scene.CREDITS) {
    drawCredits(ctx, SCREEN.W, SCREEN.H);
  } else {
    renderGameplayWorld();
    if (scene === Scene.PAUSED) drawPauseOverlay(ctx, SCREEN.W, SCREEN.H);
    else if (scene === Scene.STAGE_CLEAR) drawStageClear(ctx, SCREEN.W, SCREEN.H, stage.name);
    else if (scene === Scene.GAME_OVER) drawGameOver(ctx, SCREEN.W, SCREEN.H, continuesLeft, Math.max(0, Math.ceil(gameOverTimer / 60)));
    else if (scene === Scene.VICTORY) drawVictory(ctx, SCREEN.W, SCREEN.H);
    else if (scene === Scene.ATTRACT) drawDemoLabel(ctx, SCREEN.W);
  }

  const flashAlpha = getFlashAlpha();
  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flashAlpha})`;
    ctx.fillRect(-4 * WORLD_SCALE, -4 * WORLD_SCALE, SCREEN.W + 8 * WORLD_SCALE, SCREEN.H + 8 * WORLD_SCALE);
  }

  ctx.restore();
}

function frame(now) {
  requestAnimationFrame(frame);
  pollGamepads();

  let frameTime = (now - lastTime) / 1000;
  lastTime = now;
  if (frameTime > MAX_FRAME_TIME) frameTime = MAX_FRAME_TIME;
  accumulator += frameTime;

  while (accumulator >= LOGIC_STEP) {
    update(LOGIC_STEP);
    accumulator -= LOGIC_STEP;
  }

  render();

  fpsFrameCount++;
  if (now - fpsLastSample >= 1000) {
    fpsDisplay = fpsFrameCount;
    fpsFrameCount = 0;
    fpsLastSample = now;
  }
}

requestAnimationFrame(frame);
