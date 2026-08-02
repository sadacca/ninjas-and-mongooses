// High score persistence (§3 Commit 30). Top SCORE.HIGH_SCORE_MAX_ENTRIES
// scores, newest-tie-wins, stored as a plain JSON array in localStorage so
// they survive a reload.

import { SCORE } from './data.js';

export function loadHighScores() {
  try {
    const raw = localStorage.getItem(SCORE.HIGH_SCORE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
  } catch {
    return []; // corrupt/unavailable storage shouldn't take the game down
  }
}

export function topHighScore() {
  const scores = loadHighScores();
  return scores.length > 0 ? scores[0] : 0;
}

// Inserts `score`, keeping the list sorted descending and capped, and
// persists it. Returns the updated list.
export function recordHighScore(score) {
  const scores = loadHighScores();
  scores.push(score);
  scores.sort((a, b) => b - a);
  scores.length = Math.min(scores.length, SCORE.HIGH_SCORE_MAX_ENTRIES);
  try {
    localStorage.setItem(SCORE.HIGH_SCORE_KEY, JSON.stringify(scores));
  } catch {
    // localStorage unavailable (e.g. private browsing quota) — score just
    // won't persist this run, not worth failing the game over.
  }
  return scores;
}
