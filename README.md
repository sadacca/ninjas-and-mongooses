# Ninjas & Mongooses

An 8-bit style, *Streets of Rage*–style side-scrolling beat 'em up. Ninjas and
mongooses fight the Snake Army across 4 stages and bosses. Two-player local
co-op, zero dependencies, zero build step.

## Playing it

Play in the browser, no install: **https://sadacca.github.io/ninjas-and-mongooses/**

Hosted for free on GitHub Pages, straight from this repo's `main` branch —
pushes to `main` go live there automatically within a minute or two.

On a touchscreen (phone/tablet), an on-screen D-pad and action buttons
appear automatically for Player 1, for playtesting without a keyboard. Two
players still need a real keyboard/gamepad each, since touch only drives
Player 1 (see [Controls](#controls) below).

## Running it locally

ES modules don't load from `file://`, so serve the folder over HTTP:

```
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Controls

| Action | P1 | P2 | Gamepad | Touch (P1 only) |
|---|---|---|---|---|
| Move | Arrow keys | WASD | D-pad / left stick | On-screen D-pad |
| Attack | `.` | `F` | B | ATK |
| Jump | `/` | `G` | A | JMP |
| Special | `,` | `R` | X | SPC |
| Super | `M` | `T` | Y | SUP |
| Start / Pause | `Enter` | `Enter` | Start | II |

Start is shared across both players on keyboard (there's only one Enter
key) — the first press after the title screen locks in P1's character
pick; P2 can join any time after by pressing their own Start (keyboard
Enter or a second gamepad's Start), in character select or mid-stage.

Touch controls only appear on touchscreens (`pointer: coarse`, no hover) —
desktop/mouse play is unaffected. They drive Player 1 exactly like a
keyboard or gamepad would (same buffered-input path in `src/input.js`), so
combos and buffering behave identically to playing on a keyboard.

Gamepad is optional — the game runs fully on keyboard alone, and standard
gamepads work automatically with no setup once connected.

## How a run works

Pick a character (Kage the ninja or Rikki the mongoose — different stats,
combos, special, and super), then fight through 4 stages, each ending in a
boss. You start with 3 lives; losing all 3 mid-run ends in a Game Over with
a 10-second continue countdown and 3 shared continues before it's over for
good. Clearing a stage banks a score bonus for going fast and for taking no
damage. High scores persist across reloads (`localStorage`).

Leave the title screen idle for 20 seconds and it drops into a short
auto-played demo of real Stage 1 gameplay — press anything to return to the
title screen.

## Project layout

Every tunable number (health, speed, damage, timing, frame counts) lives in
`src/data.js` — nothing else should have magic numbers. Rough map of the
rest:

```
src/main.js       game loop, scene state machine, gameplay orchestration
src/scenes.js     title/select/pause/stage-clear/game-over/victory/credits
src/attract.js    the title screen's idle demo bot
src/player.js     Kage/Rikki: movement, combos, specials, supers
src/enemy.js      Snake Army AI + all 4 bosses
src/entity.js     shared 2.5D physics/hit-reaction base + projectiles/pickups
src/combat.js     hitboxes/hurtboxes, the three-axis overlap rule, hit feel
src/stage.js      camera, parallax, the 4 stages' tile/wave data
src/hud.js        health/super bars, combo counter, lives, score
src/audio.js      WebAudio synth: SFX + the chiptune sequencer
src/particles.js  impact sparks, dust, defeat poofs, ambient effects
src/scores.js     localStorage high-score persistence
src/gfx.js        pixel-art decoder/cache, palette
src/sprites.js    all sprite and tile pixel data
src/input.js      keyboard/gamepad/touch -> action state, input buffer
src/touch.js      on-screen touch controls (mobile playtesting, P1 only)
```

## Tuning guide

Start in `src/data.js` — it's organized by system, roughly in the order
those systems were built. A few pointers if you're rebalancing:

- **Character stats** are in `CHARACTERS`; **enemy** stats in `ENEMIES`;
  **boss** stats in `BOSSES`. Enemy/boss `points` values feed directly into
  scoring (`SCORE.COMBO_TIERS` multiplies them on a kill) — bumping an
  enemy's difficulty without touching `points` will throw off score pacing
  relative to other enemies.
- **`FEEL`** holds the hit-feel constants (hitstop, screen shake, knockback,
  combo window/multiplier thresholds). These were tuned to a specific feel
  in Commit 10 and are the last thing to touch — see §2 of the original
  design doc if you have it; they're meant to feel punchy first, numerically
  "correct" second.
- **`data.js`'s balance-pass notes** (right below the file header) record
  what was actually verified by automated play before shipping: no enemy
  combination can chain-stun a player to zero with no way to act, and a
  player landing a clean combo can reciprocally stagger-lock an enemy
  (including bosses) — that's intentional beat-em-up feel, not a bug. If you
  change `KNOCKBACK.HURT_FRAMES` or `SPAWN.MAX_ATTACKING`, re-verify that
  property; it's straightforward to check by parking a stationary, zero-input
  player against a full 4-enemy spawn and watching whether they ever go a
  stretch with no free frame between hits.
- **Stage pacing**: each stage is 3 wave triggers (`stage.waves`, two of
  them camera-locked arena fights) plus a boss trigger, defined in
  `stage.js`. Difficulty is meant to ramp by enemy *mix*, not HP inflation —
  Stage 1 leans on Viper Grunts, Stage 4's last wave mixes all five Snake
  Army types. If a stage runs long or short, look at wave composition and
  trigger spacing (`at` values) before reaching for HP/damage numbers.
- **Debug view**: press `F1` in-game for hitbox/hurtbox overlays plus FPS,
  enemy/wave counts, and raw input state — useful for checking hit timing
  and spawn behavior directly rather than guessing from the screen.

## Credits

Game design & programming: Claude Code.
