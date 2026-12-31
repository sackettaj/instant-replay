/**
 * Loops active frames from FrameStore onto a <canvas> at 1/6th speed
 * using timestamp-based pacing.
 */
export class PlaybackEngine {
  constructor(canvasEl, frameStore) {
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext("2d", { alpha: false });
    this.frameStore = frameStore;
    this.speedMultiplier = 1;
    this.flashOnImpact = true;
    this.playing = false;
    this.timerId = null;
    this.cursor = 0;
    this.bitmapCache = new Map();
    this.onFrameShown = null;
    this.runToken = 0;
  }

  setSpeed(multiplier) {
    if (Number.isFinite(multiplier) && multiplier > 0) {
      this.speedMultiplier = multiplier;
    }
  }

  start(onFrameShown = null) {
    this.stop();
    this.onFrameShown = onFrameShown;
    this.playing = true;
    this.cursor = 0;
    this.runToken++;

    if (this.frameStore.width && this.frameStore.height) {
      this.canvasEl.width = this.frameStore.width;
      this.canvasEl.height = this.frameStore.height;
    }

    this.step(this.runToken);
  }

  stop() {
    this.playing = false;
    this.runToken++;
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  clearCache() {
    for (const bmp of this.bitmapCache.values()) {
      if (typeof bmp.close === "function") bmp.close();
    }
    this.bitmapCache.clear();
  }

  notifyFramesChanged() {
    // Keep cursor within bounds on next tick.
    const active = this.frameStore.getActiveFrames();
    if (active.length === 0) return;
    if (this.cursor >= active.length) {
      this.cursor = 0;
    }
  }

  async getBitmap(frame) {
    if (this.bitmapCache.has(frame.id)) {
      return this.bitmapCache.get(frame.id);
    }
    const bmp = await createImageBitmap(frame.blob);
    // Guard against unbounded cache growth on very long clips.
    if (this.bitmapCache.size > 1200) {
      const oldestKey = this.bitmapCache.keys().next().value;
      const oldBmp = this.bitmapCache.get(oldestKey);
      if (oldBmp && typeof oldBmp.close === "function") oldBmp.close();
      this.bitmapCache.delete(oldestKey);
    }
    this.bitmapCache.set(frame.id, bmp);
    return bmp;
  }

  async step(token) {
    if (!this.playing || token !== this.runToken) return;

    const active = this.frameStore.getActiveFrames();
    if (active.length === 0) return;

    if (this.cursor >= active.length) {
      this.cursor = 0;
    }

    const frame = active[this.cursor];
    const nextFrame = active[(this.cursor + 1) % active.length];

    try {
      const bmp = await this.getBitmap(frame);
      if (!this.playing || token !== this.runToken) return;
      this.ctx.drawImage(bmp, 0, 0, this.canvasEl.width, this.canvasEl.height);
      if (this.flashOnImpact && frame.isImpact) {
        this.ctx.fillStyle = "rgba(255, 255, 255, 0.38)";
        this.ctx.fillRect(0, 0, this.canvasEl.width, this.canvasEl.height);
      }
      if (this.onFrameShown) {
        this.onFrameShown(frame, this.cursor, active.length);
      }
    } catch {
      // Skip frame if decoding fails.
    }

    // Compute 1/6th speed interval from capture timestamps.
    const medianMs = this.frameStore.getMedianIntervalMs();
    let realDeltaMs = nextFrame.timestampMs - frame.timestampMs;
    if (realDeltaMs <= 0 || realDeltaMs > medianMs * 3) {
      realDeltaMs = medianMs;
    }
    const delayMs = Math.max(16, realDeltaMs / this.speedMultiplier);

    this.cursor = (this.cursor + 1) % active.length;
    this.timerId = setTimeout(() => this.step(token), delayMs);
  }
}
