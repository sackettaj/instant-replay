/**
 * Exports active frames from FrameStore into a downloadable video file
 * using Canvas + MediaRecorder.
 */
export class ExportEngine {
  pickMimeType() {
    const candidates = [
      { mime: "video/webm;codecs=vp9", ext: "webm" },
      { mime: "video/webm;codecs=vp8", ext: "webm" },
      { mime: "video/webm", ext: "webm" },
      { mime: "video/mp4", ext: "mp4" },
    ];
    for (const c of candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c.mime)) {
        return c;
      }
    }
    return { mime: "video/webm", ext: "webm" };
  }

  makeFilename(ext) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    return `instant-replay-${stamp}.${ext}`;
  }

  async exportClip(
    frameStore,
    { speedMultiplier = 1 / 6, burnFrameNumbers = false, flashOnImpact = true, onProgress = null } = {}
  ) {
    const active = frameStore.getActiveFrames();
    if (active.length === 0) {
      throw new Error("No frames to save.");
    }
    if (typeof MediaRecorder === "undefined") {
      throw new Error("Video export (MediaRecorder) is not supported in this browser.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = frameStore.width || 960;
    canvas.height = frameStore.height || 540;
    const ctx = canvas.getContext("2d", { alpha: false });

    const { mime, ext } = this.pickMimeType();
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 3_500_000,
    });

    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mime });
        resolve(blob);
      };
      recorder.onerror = (e) => reject(e.error || new Error("Recording export failed."));
    });

    recorder.start();

    const medianMs = frameStore.getMedianIntervalMs();
    for (let i = 0; i < active.length; i++) {
      const frame = active[i];
      const bmp = await createImageBitmap(frame.blob);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      if (typeof bmp.close === "function") bmp.close();

      if (flashOnImpact && frame.isImpact) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.38)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      if (burnFrameNumbers) {
        const label = `FRAME ${frame.id}`;
        ctx.save();
        ctx.font = `900 ${Math.max(24, Math.round(canvas.height * 0.06))}px system-ui, sans-serif`;
        const metrics = ctx.measureText(label);
        const padX = 16;
        const padY = 10;
        const boxW = metrics.width + padX * 2;
        const boxH = Math.max(24, Math.round(canvas.height * 0.06)) + padY * 2;
        ctx.fillStyle = "rgba(11, 13, 16, 0.78)";
        ctx.fillRect(18, 18, boxW, boxH);
        ctx.fillRect(canvas.width - 18 - boxW, 18, boxW, boxH);
        ctx.fillStyle = "#ffffff";
        ctx.textBaseline = "top";
        ctx.fillText(label, 18 + padX, 18 + padY);
        ctx.fillText(label, canvas.width - 18 - boxW + padX, 18 + padY);
        ctx.restore();
      }

      if (onProgress) {
        onProgress((i + 1) / active.length, i + 1, active.length);
      }

      const nextFrame = active[i + 1];
      let realDeltaMs = nextFrame ? nextFrame.timestampMs - frame.timestampMs : medianMs;
      if (realDeltaMs <= 0 || realDeltaMs > medianMs * 3) {
        realDeltaMs = medianMs;
      }
      const delayMs = Math.max(16, realDeltaMs / speedMultiplier);
      await new Promise((r) => setTimeout(r, delayMs));
    }

    recorder.stop();
    const videoBlob = await donePromise;

    const url = URL.createObjectURL(videoBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = this.makeFilename(ext);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    return { filename: a.download, sizeBytes: videoBlob.size };
  }
}
