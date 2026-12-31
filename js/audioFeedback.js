/**
 * Synthesized Web Audio cues so the fighter gets instant feedback
 * without needing to stare at the screen.
 */
export class AudioFeedback {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, durationMs, delayMs = 0, type = "sine", gainValue = 0.14) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainValue, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.02);
  }

  playStart() {
    this.tone(660, 110, 0, "triangle", 0.18);
    this.tone(880, 140, 100, "triangle", 0.18);
  }

  playStop() {
    this.tone(740, 110, 0, "triangle", 0.18);
    this.tone(440, 170, 110, "triangle", 0.18);
  }

  playCut() {
    this.tone(520, 90, 0, "sine", 0.14);
    this.tone(620, 110, 80, "sine", 0.14);
  }

  playUndo() {
    this.tone(620, 85, 0, "sine", 0.14);
    this.tone(520, 100, 75, "sine", 0.14);
  }

  playSave() {
    this.tone(523, 90, 0, "triangle", 0.15);
    this.tone(659, 90, 90, "triangle", 0.15);
    this.tone(784, 150, 180, "triangle", 0.16);
  }

  playRestart() {
    this.tone(480, 120, 0, "sine", 0.14);
  }

  playError() {
    this.tone(240, 140, 0, "sawtooth", 0.12);
    this.tone(190, 180, 130, "sawtooth", 0.12);
  }
}
