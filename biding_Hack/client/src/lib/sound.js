/**
 * Zero-dependency Web Audio API auction sound effects.
 * Safely no-ops if muted or blocked by browser autoplay policy.
 */
let audioCtx = null;

function ensureCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playTone(freq, durationMs = 110, type = 'sine', volume = 0.08) {
  const ctx = ensureCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + durationMs / 1000);
}

export function playBidSound(enabled) {
  if (!enabled) return;
  playTone(620, 75, 'triangle', 0.07);
}

export function playTickSound(enabled) {
  if (!enabled) return;
  playTone(880, 55, 'sine', 0.045);
}

export function playGavelSoldSound(enabled) {
  if (!enabled) return;
  playTone(190, 140, 'triangle', 0.16);
  setTimeout(() => playTone(140, 220, 'triangle', 0.18), 110);
  setTimeout(() => playTone(523.25, 260, 'sine', 0.08), 220);
}

export function playLotLiveSound(enabled) {
  if (!enabled) return;
  playTone(440, 90, 'sine', 0.06);
  setTimeout(() => playTone(587.33, 140, 'sine', 0.07), 90);
}
