/**
 * Detects sharp audio transients (e.g., a punch landing on a BOB dummy)
 * from the active microphone MediaStream during recording.
 */
export class ImpactDetector {
  constructor() {
    this.ctx = null;
    this.source = null;
    this.analyser = null;
    this.buffer = null;
    this.timerId = null;
    this.running = false;
    this.startTimeMs = 0;
    this.impacts = [];
    this.noiseFloor = 0.04;
    this.lastTriggerMs = -Infinity;
    this.sensitivity = 0.6; // 0 (least sensitive) .. 1 (most sensitive)
  }

  setSensitivity(value) {
    const num = Number(value);
    if (Number.isFinite(num)) {
      this.sensitivity = Math.min(1, Math.max(0, num));
    }
  }

  getThresholds() {
    // Map 0..1 sensitivity to peak threshold (0.65 -> 0.16) and spike ratio (6 -> 2.6)
    const minPeak = 0.65 - this.sensitivity * 0.49;
    const spikeRatio = 6 - this.sensitivity * 3.4;
    return { minPeak, spikeRatio, cooldownMs: 180 };
  }

  start(stream, startTimeMs = performance.now()) {
    this.stop();
    if (!stream || stream.getAudioTracks().length === 0) return;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      this.source = this.ctx.createMediaStreamSource(stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0;
      this.source.connect(this.analyser);
      this.buffer = new Float32Array(this.analyser.fftSize);
    } catch {
      this.stop();
      return;
    }

    this.startTimeMs = startTimeMs;
    this.impacts = [];
    this.noiseFloor = 0.04;
    this.lastTriggerMs = -Infinity;
    this.running = true;

    this.timerId = setInterval(() => this.sample(), 10);
  }

  sample() {
    if (!this.running || !this.analyser || !this.buffer) return;

    this.analyser.getFloatTimeDomainData(this.buffer);

    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const s = Math.abs(this.buffer[i]);
      if (s > peak) peak = s;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.buffer.length);
    const crest = rms > 0.0001 ? peak / rms : 0;

    const elapsedMs = performance.now() - this.startTimeMs;
    const { minPeak, spikeRatio, cooldownMs } = this.getThresholds();

    // Sharp punch impacts have a high peak relative to noise floor and a crisp crest factor
    const isSpike = peak >= minPeak && peak >= this.noiseFloor * spikeRatio && crest >= 2.2;

    if (isSpike) {
      if (elapsedMs - this.lastTriggerMs >= cooldownMs) {
        this.impacts.push({ timestampMs: elapsedMs, peak });
        this.lastTriggerMs = elapsedMs;
      } else if (
        this.impacts.length > 0 &&
        elapsedMs - this.lastTriggerMs < 60 &&
        peak > this.impacts[this.impacts.length - 1].peak
      ) {
        // Refine timestamp to the true peak inside the same impact transient
        const last = this.impacts[this.impacts.length - 1];
        last.timestampMs = elapsedMs;
        last.peak = peak;
        this.lastTriggerMs = elapsedMs;
      }
    } else {
      // Track ambient room noise slowly when not spiking
      this.noiseFloor = this.noiseFloor * 0.96 + Math.min(peak, 0.25) * 0.04;
    }
  }

  stop() {
    this.running = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.buffer = null;
    return this.impacts;
  }
}
