// Hitboxes, hurtboxes, and the three-axis overlap rule (§1.1, §9 debug).
//
// A "box" here is { x, y, z, w, h, d }: x/y/z are the near corner, and
// w/h/d are extents along x/y/z respectively. Two boxes can only interact
// if all three axis ranges overlap — this is what makes z-positioning
// (front/back on the floor) matter as much as x-positioning.

function rangesOverlap(aMin, aMax, bMin, bMax) {
  return aMin < bMax && bMin < aMax;
}

export function boxesOverlap(a, b) {
  return (
    rangesOverlap(a.x, a.x + a.w, b.x, b.x + b.w) &&
    rangesOverlap(a.z, a.z + a.d, b.z, b.z + b.d) &&
    rangesOverlap(a.y, a.y + a.h, b.y, b.y + b.h)
  );
}

const HURTBOX_DEPTH = 10;

// The defending volume for any entity with x/y/z/w/h.
export function getHurtbox(entity) {
  return {
    x: entity.x - entity.w / 2,
    y: entity.y,
    z: entity.z - HURTBOX_DEPTH / 2,
    w: entity.w,
    h: entity.h,
    d: HURTBOX_DEPTH,
  };
}

const HITBOX_DEPTH = 14;

// The attacking volume projected in front of an attacker, sized by reach.
export function getAttackHitbox(attacker, reach) {
  const x = attacker.facing > 0 ? attacker.x : attacker.x - reach;
  return {
    x,
    y: attacker.y,
    z: attacker.z - HITBOX_DEPTH / 2,
    w: reach,
    h: attacker.h,
    d: HITBOX_DEPTH,
  };
}

// Applies `attackerHitbox` against every entity in `targets`, skipping any
// entity already present in `alreadyHit` (a Set), and skipping dead entities.
// Returns the list of entities newly hit this call; callers should add them
// to `alreadyHit` themselves so a single attack instance can't hit twice.
export function resolveHits(attackerHitbox, targets, alreadyHit) {
  const hit = [];
  for (const target of targets) {
    if (!target.alive || alreadyHit.has(target)) continue;
    if (boxesOverlap(attackerHitbox, getHurtbox(target))) {
      hit.push(target);
    }
  }
  return hit;
}

// --- Debug visualization (F1 toggle in main.js) -----------------------------

export function drawBox(ctx, box, camera, floorTop, color) {
  // Project the box's footprint (x/z) and height (y) into screen space.
  // Screen X spans the box's x-extent; screen Y spans from the top of the
  // box (near edge, y + h) down to its floor contact line (z, y).
  const screenXMin = box.x - camera.x;
  const screenXMax = box.x + box.w - camera.x;
  const screenYTop = floorTop + box.z - box.y - box.h;
  const screenYBottom = floorTop + box.z + box.d - box.y;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(screenXMin, screenYTop, screenXMax - screenXMin, screenYBottom - screenYTop);
}
