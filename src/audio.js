// WebAudio synth: square/triangle oscillators plus a noise channel, driving
// one-shot SFX and a looped chiptune sequencer (§3 Commit 26). Nothing here
// blocks the fixed-timestep loop — every sound is scheduled against the
// AudioContext's own clock, and tickMusic() just advances a step index once
// per logic frame.

import { MUSIC } from './data.js';

let ctx = null;
let masterGain = null;
let musicGain = null;
let sfxGain = null;

// Browser autoplay policy requires a user gesture before audio can start;
// main.js calls this from the first keydown/pointerdown listener. Safe to
// call more than once.
export function init() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = ctx.createGain();
  masterGain.connect(ctx.destination);
  musicGain = ctx.createGain();
  musicGain.gain.value = MUSIC.MUSIC_VOLUME;
  musicGain.connect(masterGain);
  sfxGain = ctx.createGain();
  sfxGain.gain.value = MUSIC.SFX_VOLUME;
  sfxGain.connect(masterGain);
  if (ctx.state === 'suspended') ctx.resume();
}

const NOTE_NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];

// 'C4' -> 261.63, matching standard scientific pitch notation (C4 = middle C).
function noteToFreq(name) {
  const m = /^([A-G]s?)(\d)$/.exec(name);
  if (!m) return 0;
  const [, letter, octaveStr] = m;
  const midi = (parseInt(octaveStr, 10) + 1) * 12 + NOTE_NAMES.indexOf(letter);
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function playOsc(type, freq, dur, destination, { volume = 1, freqEnd = null, attack = 0.005 } = {}) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  osc.type = type;
  const t0 = ctx.currentTime;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// White-noise burst, optionally band-passed — drives percussion and any
// "impact" flavored SFX.
function playNoise(dur, destination, { volume = 1, filterFreq = null } = {}) {
  if (!ctx) return;
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  let node = src;
  if (filterFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    src.connect(filter);
    node = filter;
  }

  const gain = ctx.createGain();
  const t0 = ctx.currentTime;
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  node.connect(gain);
  gain.connect(destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// --- One-shot SFX -------------------------------------------------------------

export function sfxPunch() { playOsc('square', 180, 0.07, sfxGain, { volume: 0.5, freqEnd: 90 }); }
export function sfxWhiff() { playOsc('triangle', 500, 0.05, sfxGain, { volume: 0.2, freqEnd: 350 }); }
export function sfxHitConnect() {
  playOsc('square', 140, 0.09, sfxGain, { volume: 0.6, freqEnd: 60 });
  playNoise(0.06, sfxGain, { volume: 0.4 });
}
export function sfxJump() { playOsc('square', 300, 0.12, sfxGain, { volume: 0.4, freqEnd: 600 }); }
export function sfxLand() { playNoise(0.05, sfxGain, { volume: 0.35, filterFreq: 200 }); }
export function sfxKnockdown() { playOsc('square', 220, 0.2, sfxGain, { volume: 0.5, freqEnd: 50 }); }
export function sfxSpecial() {
  playOsc('triangle', 500, 0.18, sfxGain, { volume: 0.5, freqEnd: 900 });
  playOsc('square', 700, 0.18, sfxGain, { volume: 0.3, freqEnd: 1200 });
}
export function sfxSuper() {
  playOsc('triangle', 200, 0.5, sfxGain, { volume: 0.6, freqEnd: 900 });
  playNoise(0.5, sfxGain, { volume: 0.3 });
}
export function sfxPickup() {
  playOsc('square', 500, 0.06, sfxGain, { volume: 0.4, freqEnd: 900 });
  playOsc('square', 900, 0.08, sfxGain, { volume: 0.4 });
}
export function sfxEnemyDeath() { playOsc('square', 300, 0.25, sfxGain, { volume: 0.5, freqEnd: 40 }); }
export function sfxBossRoar() {
  playOsc('triangle', 90, 0.6, sfxGain, { volume: 0.7, freqEnd: 45 });
  playNoise(0.6, sfxGain, { volume: 0.4, filterFreq: 150 });
}

// --- Music sequencer ----------------------------------------------------------

let currentTrackId = null;
let stepIndex = 0;
let stepFrameTimer = 0;

// Switches the looping track (e.g. 'title', 'stage1'); a no-op if it's
// already playing. Safe to call before init() — playback just starts once
// the AudioContext exists.
export function playMusic(trackId) {
  if (currentTrackId === trackId) return;
  currentTrackId = trackId;
  stepIndex = 0;
  stepFrameTimer = 0;
}

export function stopMusic() {
  currentTrackId = null;
}

function playDrumHit(hit) {
  if (hit === 'kick') playOsc('triangle', 100, 0.12, musicGain, { volume: 0.9, freqEnd: 40 });
  else if (hit === 'snare') playNoise(0.1, musicGain, { volume: 0.6, filterFreq: 1800 });
  else if (hit === 'hihat') playNoise(0.04, musicGain, { volume: 0.25, filterFreq: 8000 });
}

// Call once per logic frame (from main.js's update()). Advances the step
// sequencer on the fixed 60Hz clock regardless of whether the AudioContext
// exists yet, so playback never drifts once init() does run.
export function tickMusic() {
  if (!currentTrackId) return;
  if (stepFrameTimer > 0) {
    stepFrameTimer--;
    return;
  }
  stepFrameTimer = MUSIC.FRAMES_PER_STEP;

  if (!ctx) return;
  const track = MUSIC.TRACKS[currentTrackId];
  if (!track) return;
  const len = track.melody.length;
  const i = stepIndex % len;

  const note = track.melody[i];
  if (note) playOsc('square', noteToFreq(note), 0.12, musicGain, { volume: 0.5 });
  const bassNote = track.bass[i];
  if (bassNote) playOsc('triangle', noteToFreq(bassNote), 0.16, musicGain, { volume: 0.4 });
  playDrumHit(track.drums[i]);

  stepIndex = (stepIndex + 1) % len;
}
