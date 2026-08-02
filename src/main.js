// Boot, canvas setup, fixed-timestep game loop.

import { tickInput, getActionState, justPressed } from './input.js';
import { depthSort, TrainingDummy, Projectile, Breakable, Pickup } from './entity.js';
import { SCREEN, LOGIC_STEP, MAX_FRAME_TIME, FLOOR, GRAB, FEEL, SPAWN, SUPER, PICKUP } from './data.js';
import { Player } from './player.js';
import { Enemy, createEnemy, updateAggressionGovernor } from './enemy.js';
import { drawSprite, drawSpriteSilhouette } from './gfx.js';
import {
  getAttackHitbox, getHurtbox, boxesOverlap, resolveHits, drawBox, applyHit,
  tickShake, getShakeOffset, tickFlash, getFlashAlpha,
} from './combat.js';
import { buildStage1, updateCamera, drawStage, lockCamera, unlockCamera } from './stage.js';
import { CRATE, BARREL, SUSHI_ICON, SCROLL_ICON, COIN_ICON } from './sprites.js';
import { drawHud, registerComboHit, tickCombos } from './hud.js';
import * as audio from './audio.js';

// Browser autoplay policy: the AudioContext can only start after a user
// gesture. Fires once, whichever comes first (§3 Commit 26).
window.addEventListener('keydown', () => audio.init(), { once: true });
window.addEventListener('pointerdown', () => audio.init(), { once: true });
audio.playMusic('stage1'); // no title scene yet (Commit 27 adds one)

// Reach used to project an attacker's hitbox — Players keep it on
// stats.reach, Enemies keep it directly on the instance.
function getReach(entity) {
  return entity.reach ?? entity.stats?.reach ?? 16;
}

const camera = { x: 0 };
const stage = buildStage1();

const canvas = document.getElementById('game');
canvas.width = SCREEN.W;
canvas.height = SCREEN.H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let accumulator = 0;
let lastTime = performance.now();

// Rolling FPS measurement based on real render calls per second.
let fpsFrameCount = 0;
let fpsLastSample = performance.now();
let fpsDisplay = 0;

const player1 = new Player('kage', 1, { x: 120, z: 24 });
let player2 = null; // P2 may join mid-stage by pressing Start (§3 Commit 20)
const dummy = new TrainingDummy({ x: 135, z: 24 });
// Second dummy, further along x, so a throw has something to collide with
// (Commit 12's "thrown enemies deal 10 dmg to any other enemy they collide
// with").
const dummy2 = new TrainingDummy({ x: 90, z: 24 });
const entities = [player1, dummy, dummy2];

// A few breakables scattered along stage 1, each with a guaranteed drop so
// the mechanic is easy to find and verify (§3 Commit 23).
const PICKUP_SPRITES = { sushi: SUSHI_ICON, scroll: SCROLL_ICON, coin: COIN_ICON };
entities.push(
  new Breakable({ x: 160, z: 16, dropType: 'sushi', sprite: CRATE, hp: PICKUP.BREAKABLE_HP }),
  new Breakable({ x: 400, z: 32, dropType: 'scroll', sprite: BARREL, hp: PICKUP.BREAKABLE_HP }),
  new Breakable({ x: 750, z: 20, dropType: 'coin', sprite: CRATE, hp: PICKUP.BREAKABLE_HP }),
);

// Enemies queued to spawn; the spawn manager below releases them as active
// slots free up (never more than SPAWN.MAX_ACTIVE on screen at once, §1.3).
// The wave director (below) fills this from stage.waves as the leading
// player crosses each wave's trigger point.
const spawnQueue = [];

// Exposed for local debugging/inspection only; not used by game logic.
window.__game = {
  player1, get player2() { return player2; }, dummy, dummy2, entities, spawnQueue, camera, stage,
  get waveIndex() { return waveIndex; },
  get currentBoss() { return currentBoss; },
};

let debugBoxes = false;
window.addEventListener('keydown', (e) => {
  if (e.key === 'F1') {
    debugBoxes = !debugBoxes;
    e.preventDefault();
  }
});

// P2 joins by pressing Start; spawns as Rikki next to Player 1 (§3 Commit 20).
// Full character-select UI arrives with the title/menu flow in Commit 27.
function tryJoinPlayer2() {
  if (player2 || !justPressed(2, 'start')) return;
  player2 = new Player('rikki', 2, { x: player1.x - 20, z: player1.z, facing: player1.facing });
  entities.push(player2);
}

function resolveCombat() {
  for (const attacker of entities) {
    if (!attacker.hitboxActive) continue;
    const hitbox = getAttackHitbox(attacker, getReach(attacker));
    // Friendly fire is off: players never hit each other (§3 Commit 20).
    const targets = entities.filter((e) => e !== attacker && !(attacker instanceof Player && e instanceof Player));
    const newlyHit = resolveHits(hitbox, targets, attacker.hitTargets);
    for (const target of newlyHit) {
      attacker.hitTargets.add(target);
      const damage = attacker.currentAttackDamage();
      applyHit(target, attacker, damage, { finisher: !!attacker.attackKnocksDown });
      if (target instanceof Enemy && !target.alive) audio.sfxEnemyDeath();
      // Super meter fills 1% per point of damage dealt (§3 Commit 19).
      if (attacker instanceof Player) {
        attacker.superMeter = Math.min(SUPER.METER_MAX, attacker.superMeter + damage);
        registerComboHit(attacker); // §2.9 combo counter, shown in the HUD
      }
    }
  }
}

function resolveThrownCollisions() {
  for (const thrownEntity of entities) {
    if (!thrownEntity.thrown) continue;
    for (const other of entities) {
      if (other === thrownEntity || other === thrownEntity.thrownBy) continue;
      if (!other.alive || other.invincible) continue;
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
let spawnCounter = 0;
function updateSpawns() {
  while (spawnQueue.length > 0 && activeEnemyCount() < SPAWN.MAX_ACTIVE) {
    const typeId = spawnQueue.shift();
    const orbitSlot = nextFreeOrbitSlot();
    spawnCounter++;
    const x = camera.x + SCREEN.W + 16 + (spawnCounter % 3) * 20;
    const z = 6 + ((spawnCounter * 13) % 40);
    entities.push(createEnemy(typeId, { x, z, facing: -1, orbitSlot }));
  }
}

// Wave director (§3 Commit 22): as the leading player crosses each wave's
// trigger point, its enemies enter the fight. A locked wave holds the
// camera until every enemy it spawned is dead — since the arena is sealed
// off anyway, its enemies spawn immediately rather than drip-feeding
// through the MAX_ACTIVE spawn manager (which is for ambient encounters).
let waveIndex = 0;
let lockedWaveEnemies = [];
let currentBoss = null; // set once Fang spawns; drives the boss HUD (§3 Commit 24)
let bossTriggered = false;

function updateWaveDirector() {
  if (stage.arenaLocked) {
    if (currentBoss) {
      if (!currentBoss.alive) {
        unlockCamera(stage);
        currentBoss = null;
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
      currentBoss = createEnemy(stage.boss.typeId, {
        x: camera.x + SCREEN.W - 40,
        z: 24,
        facing: -1,
        orbitSlot: nextFreeOrbitSlot(),
      });
      entities.push(currentBoss);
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
        x: camera.x + SCREEN.W - 20 - i * 20,
        z: 6 + ((i * 13) % 40),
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
        x: e.x + (Math.random() < 0.5 ? -30 : 30),
        z: 6 + Math.floor(Math.random() * 36),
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
      if (attacker === p || attacker === p.owner || !attacker.hitboxActive) continue;
      const hitbox = getAttackHitbox(attacker, getReach(attacker));
      if (boxesOverlap(hitbox, getHurtbox(p))) {
        p.destroyed = true;
        break;
      }
    }
    if (p.destroyed) continue;

    for (const other of entities) {
      if (other === p || other === p.owner || !other.alive || other.invincible) continue;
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

    let targets = entities.filter((e) => e instanceof Enemy && e.alive);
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

function update(dt) {
  tryJoinPlayer2();

  // tickInput() ages the buffer and clears justPressed()'s one-frame flag;
  // it must run after entities have had a chance to read this frame's
  // input, not before, or justPressed() would always read false.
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
  tickShake();
  tickFlash();
  tickCombos([player1, player2]);
  audio.tickMusic();
  tickInput();
}

const ACTIONS_ORDER = ['left', 'right', 'up', 'down', 'attack', 'jump', 'special', 'super', 'start'];

function renderInputDebug() {
  ctx.font = '8px monospace';
  for (const player of [1, 2]) {
    const state = getActionState(player);
    const active = ACTIONS_ORDER.filter((a) => state[a]);
    ctx.fillStyle = player === 1 ? '#68c8f0' : '#f08030';
    ctx.fillText(`P${player}: ${active.join(',')}`, 4, 20 + player * 10);
  }
}

// Boss health bar + name plate at the top of the screen, with an entrance
// pause while the boss is still in its 'entrance' state (§3 Commit 24).
function drawBossHealthBar(boss) {
  const barX = 40;
  const barY = 2;
  const barW = SCREEN.W - 80;
  const barH = 8;

  ctx.fillStyle = '#000000';
  ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
  ctx.fillStyle = '#3a0a0a';
  ctx.fillRect(barX, barY, barW, barH);
  const pct = Math.max(0, boss.hp / boss.maxHp);
  ctx.fillStyle = '#d03030';
  ctx.fillRect(barX, barY, barW * pct, barH);

  ctx.font = '8px monospace';
  ctx.fillStyle = '#f4f4f4';
  ctx.textAlign = 'center';
  ctx.fillText(boss.name.toUpperCase(), SCREEN.W / 2, barY + barH + 9);
  ctx.textAlign = 'left';

  if (boss.aiState === 'entrance') {
    ctx.fillStyle = '#f8d848';
    ctx.textAlign = 'center';
    ctx.fillText('WARNING', SCREEN.W / 2, FLOOR.TOP / 2);
    ctx.textAlign = 'left';
  }
}

function render() {
  const shake = getShakeOffset();
  ctx.save();
  ctx.translate(shake.x, shake.y);

  ctx.fillStyle = '#10102a';
  ctx.fillRect(-4, -4, SCREEN.W + 8, SCREEN.H + 8);

  drawStage(ctx, stage, camera.x, SCREEN.W, SCREEN.H);

  // Floor band guide.
  ctx.strokeStyle = '#404058';
  ctx.strokeRect(0, FLOOR.TOP, SCREEN.W, FLOOR.Z_MAX);

  for (const e of depthSort(entities)) {
    const pos = e.screenPos(camera, FLOOR.TOP);
    const flashing = e.hitFlashTimer > 0;
    if (typeof e.getSprite === 'function') {
      const flip = e.facing < 0;
      if (flashing) {
        drawSpriteSilhouette(ctx, e.getSprite(), pos.x - e.w / 2, pos.y - e.h, flip, '#ffffff');
      } else {
        drawSprite(ctx, e.getSprite(), pos.x - e.w / 2, pos.y - e.h, flip);
      }
    } else {
      // TrainingDummy: simple placeholder box (no sprite of its own).
      ctx.fillStyle = flashing ? '#ffffff' : '#9040a8';
      ctx.fillRect(pos.x - e.w / 2, pos.y - e.h, e.w, e.h);
    }
  }

  if (debugBoxes) {
    for (const e of entities) {
      drawBox(ctx, getHurtbox(e), camera, FLOOR.TOP, '#4ca832');
      if (e.hitboxActive) {
        drawBox(ctx, getAttackHitbox(e, getReach(e)), camera, FLOOR.TOP, '#d03030');
      }
    }
  }

  if (currentBoss) drawBossHealthBar(currentBoss);
  drawHud(ctx, player1, player2);

  // Internal diagnostics (FPS, training dummies, spawn/wave state, raw input
  // state) stay behind the F1 debug toggle now that the real HUD (§3 Commit
  // 25) covers what a player actually needs to see.
  if (debugBoxes) {
    ctx.font = '8px monospace';
    ctx.fillStyle = '#00ff00';
    ctx.fillText(`FPS: ${fpsDisplay}`, 4, 70);
    ctx.fillStyle = '#f0c090';
    ctx.fillText(`Dummy1 HP: ${dummy.hp} (hits: ${dummy.hitCount})`, 4, 80);
    ctx.fillText(`Dummy2 HP: ${dummy2.hp} (hits: ${dummy2.hitCount})`, 4, 90);
    const enemies = entities.filter((e) => e instanceof Enemy);
    const attacking = enemies.filter((e) => e.aiState === 'windup' || e.aiState === 'attack').length;
    ctx.fillText(`Enemies active: ${enemies.length} attacking: ${attacking} queued: ${spawnQueue.length}`, 4, 100);
    ctx.fillStyle = stage.arenaLocked ? '#d03030' : '#4ca832';
    ctx.fillText(`Wave ${waveIndex}/${stage.waves.length} locked:${stage.arenaLocked}`, 4, 110);
    renderInputDebug();
  }

  const flashAlpha = getFlashAlpha();
  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flashAlpha})`;
    ctx.fillRect(-4, -4, SCREEN.W + 8, SCREEN.H + 8);
  }

  ctx.restore();
}

function frame(now) {
  requestAnimationFrame(frame);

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
