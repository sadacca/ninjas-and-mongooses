// Attract-mode demo bot (§3 Commit 33): drives a real Player through the
// exact input pipeline a device would (input.js's setSynthetic), so the
// title screen can show a short, genuine slice of gameplay after being idle
// rather than a canned animation. Deliberately simple — this only needs to
// look like competent play for a demo, not actually be good AI.

import { setSynthetic } from './input.js';
import { Enemy } from './enemy.js';
import { Player } from './player.js';

const ENGAGE_RANGE_X = 24;
const ENGAGE_RANGE_Z = 12;

function nearestThreat(player, entities) {
  let nearest = null;
  let nearestDist = Infinity;
  for (const e of entities) {
    if (e === player || !(e instanceof Enemy) || !e.alive) continue;
    const dist = Math.abs(e.x - player.x) + Math.abs(e.z - player.z) * 0.3;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = e;
    }
  }
  return nearest;
}

// Call once per logic frame while Scene.ATTRACT is active, before the
// normal gameplay step — sets this frame's synthetic input for `player`,
// then main.js's usual update pipeline reads it exactly like a real press.
export function driveAttractBot(player, entities) {
  if (!(player instanceof Player) || !player.alive) return;

  const target = nearestThreat(player, entities);
  const dirs = ['left', 'right', 'up', 'down', 'attack'];
  for (const d of dirs) setSynthetic(player.playerNum, d, false);

  if (!target) {
    setSynthetic(player.playerNum, 'right', true);
    return;
  }

  const dx = target.x - player.x;
  const dz = target.z - player.z;

  // A boss telegraphing a big attack: back off instead of trading hits.
  if (target.isBoss && (target.aiState === 'telegraph' || target.aiState === 'charge' || target.aiState === 'groundpound' || target.aiState === 'coilslam')) {
    setSynthetic(player.playerNum, dx > 0 ? 'left' : 'right', true);
    return;
  }

  if (Math.abs(dx) <= ENGAGE_RANGE_X && Math.abs(dz) <= ENGAGE_RANGE_Z) {
    if (dz > 3) setSynthetic(player.playerNum, 'down', true);
    else if (dz < -3) setSynthetic(player.playerNum, 'up', true);
    setSynthetic(player.playerNum, 'attack', true);
  } else {
    setSynthetic(player.playerNum, dx > 0 ? 'right' : 'left', true);
    if (dz > 3) setSynthetic(player.playerNum, 'down', true);
    else if (dz < -3) setSynthetic(player.playerNum, 'up', true);
  }
}

// Releases every synthetic input for `player` — call once when attract
// mode ends so a stale "held" direction doesn't leak into anything else.
export function releaseAttractBot(player) {
  if (!player) return;
  for (const d of ['left', 'right', 'up', 'down', 'attack']) setSynthetic(player.playerNum, d, false);
}
