/**
 * Captures frames directly from the live <video> element into FrameStore
 * as compressed JPEG/WebP blobs to keep memory usage reasonable.
 */
export class CaptureEngine {
  constructor(videoEl, frameStore) {
    this.videoEl = videoEl;
    this.frameStore = frameStore;
    this.recording = false;
    this.startTimeMs = 0;
    this.maxDurationMs = 30_000;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { alpha: false });
    this.mimeType = this.pickMimeType();
    this.quality = 0.8;
    this.pendingEncodes = new Set();
    this.onFrameCaptured = null;
    this.onMaxDurationReached = null;
    this.callbackHandle = null;
    this.useRVFC = typeof videoEl.requestVideoFrameCallback === "function";
    this.lastMediaTime = -1;
  }

  pickMimeType() {
    // WebP tends to be faster/smaller in Chrome; fallback to JPEG.
    const testCanvas = document.createElement("canvas");
    testCanvas.width = 4;
    testCanvas.height = 4;
    try {
      if (testCanvas.toDataURL("image/webp").startsWith("data:image/webp")) {
        return "image/webp";
      }
    } catch {
      // ignore
    }
    return "image/jpeg";
  }

  start({ maxDurationMs = 30_000, onFrameCaptured = null, onMaxDurationReached = null } = {}) {
    if (this.recording) return;

    this.frameStore.clear();
    const width = this.videoEl.videoWidth || 1280;
    const height = this.videoEl.videoHeight || 720;

    // Cap width to 960px to balance crispness vs. memory/encoding speed.
    const scale = width > 960 ? 960 / width : 1;
    const captureW = Math.round(width * scale);
    const captureH = Math.round(height * scale);

    this.canvas.width = captureW;
    this.canvas.height = captureH;
    this.frameStore.setDimensions(captureW, captureH);

    this.maxDurationMs = maxDurationMs;
    this.onFrameCaptured = onFrameCaptured;
    this.onMaxDurationReached = onMaxDurationReached;
    this.startTimeMs = performance.now();
    this.lastMediaTime = -1;
    this.recording = true;

    this.scheduleNext();
  }

  scheduleNext() {
    if (!this.recording) return;
    if (this.useRVFC) {
      this.callbackHandle = this.videoEl.requestVideoFrameCallback((_, metadata) => {
        if (!this.recording) return;
        if (metadata && metadata.mediaTime === this.lastMediaTime) {
          this.scheduleNext();
          return;
        }
        if (metadata) this.lastMediaTime = metadata.mediaTime;
        this.captureCurrentFrame();
        this.scheduleNext();
      });
    } else {
      this.callbackHandle = requestAnimationFrame(() => {
        if (!this.recording) return;
        this.captureCurrentFrame();
        this.scheduleNext();
      });
    }
  }

  captureCurrentFrame() {
    const elapsedMs = performance.now() - this.startTimeMs;
    if (elapsedMs >= this.maxDurationMs) {
      this.recording = false;
      if (this.onMaxDurationReached) {
        this.onMaxDurationReached();
      }
      return;
    }

    if (this.videoEl.readyState < 2) return;

    this.ctx.drawImage(this.videoEl, 0, 0, this.canvas.width, this.canvas.height);

    // Reserve frame slot immediately so IDs stay strictly ordered even if toBlob finishes async.
    const frameIndex = this.frameStore.addFrame(elapsedMs, null);
    const frameObj = this.frameStore.frames[frameIndex - 1];

    const encodePromise = new Promise((resolve) => {
      this.canvas.toBlob(
        (blob) => {
          if (blob) {
            frameObj.blob = blob;
          }
          resolve();
        },
        this.mimeType,
        this.quality
      );
    });

    this.pendingEncodes.add(encodePromise);
    encodePromise.finally(() => {
      this.pendingEncodes.delete(encodePromise);
    });

    if (this.onFrameCaptured) {
      this.onFrameCaptured(frameIndex, elapsedMs);
    }
  }

  async stop() {
    this.recording = false;
    if (this.callbackHandle !== null) {
      if (this.useRVFC && typeof this.videoEl.cancelVideoFrameCallback === "function") {
        this.videoEl.cancelVideoFrameCallback(this.callbackHandle);
      } else {
        cancelAnimationFrame(this.callbackHandle);
      }
      this.callbackHandle = null;
    }

    // Wait for any in-flight frame encodes to complete.
    if (this.pendingEncodes.size > 0) {
      await Promise.allSettled(Array.from(this.pendingEncodes));
    }

    // Drop any frame whose blob failed to encode.
    const validFrames = this.frameStore.frames.filter((f) => f.blob instanceof Blob);
    validFrames.forEach((f, idx) => {
      f.id = idx + 1;
    });
    this.frameStore.frames = validFrames;
    this.frameStore.deletedIds.clear();
    this.frameStore.undoStack = [];
  }
}
