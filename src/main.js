// Boot, canvas setup, fixed-timestep game loop.

import { tickInput, getActionState } from './input.js';
import { depthSort, TrainingDummy } from './entity.js';
import { SCREEN, LOGIC_STEP, MAX_FRAME_TIME, FLOOR, GRAB, FEEL } from './data.js';
import { Player } from './player.js';
import { Enemy } from './enemy.js';
import { drawSprite, drawSpriteSilhouette } from './gfx.js';
import { getAttackHitbox, getHurtbox, boxesOverlap, resolveHits, drawBox, applyHit, tickShake, getShakeOffset } from './combat.js';

// Reach used to project an attacker's hitbox — Players keep it on
// stats.reach, Enemies keep it directly on the instance.
function getReach(entity) {
  return entity.reach ?? entity.stats?.reach ?? 16;
}

const camera = { x: 0 };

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
const dummy = new TrainingDummy({ x: 135, z: 24 });
// Second dummy, further along x, so a throw has something to collide with
// (Commit 12's "thrown enemies deal 10 dmg to any other enemy they collide
// with").
const dummy2 = new TrainingDummy({ x: 90, z: 24 });
const grunt = new Enemy('viperGrunt', { x: 220, z: 30, facing: -1 });
const entities = [player1, dummy, dummy2, grunt];

// Exposed for local debugging/inspection only; not used by game logic.
window.__game = { player1, dummy, dummy2, grunt, entities };

let debugBoxes = false;
window.addEventListener('keydown', (e) => {
  if (e.key === 'F1') {
    debugBoxes = !debugBoxes;
    e.preventDefault();
  }
});

function resolveCombat() {
  for (const attacker of entities) {
    if (!attacker.hitboxActive) continue;
    const hitbox = getAttackHitbox(attacker, getReach(attacker));
    const targets = entities.filter((e) => e !== attacker);
    const newlyHit = resolveHits(hitbox, targets, attacker.hitTargets);
    for (const target of newlyHit) {
      attacker.hitTargets.add(target);
      applyHit(target, attacker, attacker.currentAttackDamage(), { finisher: !!attacker.attackKnocksDown });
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

function update(dt) {
  // tickInput() ages the buffer and clears justPressed()'s one-frame flag;
  // it must run after entities have had a chance to read this frame's
  // input, not before, or justPressed() would always read false.
  for (const e of entities) {
    if (e instanceof Player) e.setGrabCandidates(entities);
    if (e instanceof Enemy) e.target = player1; // nearest-player targeting arrives with co-op (Commit 20)
  }
  for (const e of entities) e.update(dt);
  resolveCombat();
  resolveThrownCollisions();
  tickShake();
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

function render() {
  const shake = getShakeOffset();
  ctx.save();
  ctx.translate(shake.x, shake.y);

  ctx.fillStyle = '#10102a';
  ctx.fillRect(-4, -4, SCREEN.W + 8, SCREEN.H + 8);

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

  ctx.font = '8px monospace';
  ctx.fillStyle = '#00ff00';
  ctx.fillText(`FPS: ${fpsDisplay}`, 4, 10);
  ctx.fillStyle = '#f0c090';
  ctx.fillText(`Dummy1 HP: ${dummy.hp} (hits: ${dummy.hitCount})`, 4, 40);
  ctx.fillText(`Dummy2 HP: ${dummy2.hp} (hits: ${dummy2.hitCount})`, 4, 50);
  ctx.fillText(`Grunt HP: ${grunt.hp}/${grunt.maxHp} state: ${grunt.aiState}`, 4, 60);

  renderInputDebug();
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
