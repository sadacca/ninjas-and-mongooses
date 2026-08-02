// Boot, canvas setup, fixed-timestep game loop.

const SCREEN_W = 256;
const SCREEN_H = 224;
const LOGIC_HZ = 60;
const LOGIC_STEP = 1 / LOGIC_HZ;
const MAX_FRAME_TIME = 0.25; // clamp huge pauses (tab switch, debugger)

const canvas = document.getElementById('game');
canvas.width = SCREEN_W;
canvas.height = SCREEN_H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let accumulator = 0;
let lastTime = performance.now();

// Rolling FPS measurement based on real render calls per second.
let fpsFrameCount = 0;
let fpsLastSample = performance.now();
let fpsDisplay = 0;

function update(dt) {
  // Placeholder for game logic; populated in later commits.
}

function render() {
  ctx.fillStyle = '#10102a';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  ctx.font = '8px monospace';
  ctx.fillStyle = '#00ff00';
  ctx.fillText(`FPS: ${fpsDisplay}`, 4, 10);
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
