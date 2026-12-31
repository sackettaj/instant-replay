import { AudioFeedback } from "./audioFeedback.js";
import { CaptureEngine } from "./captureEngine.js";
import { DeviceManager } from "./deviceManager.js";
import { ExportEngine } from "./exportEngine.js";
import { FrameStore } from "./frameStore.js";
import { ImpactDetector } from "./impactDetector.js";
import { PlaybackEngine } from "./playbackEngine.js";
import { VoiceController, parseRangeInput, parseSpeedInput } from "./voiceController.js";

const el = {
  brandDot: document.getElementById("brandDot"),
  statePill: document.getElementById("statePill"),
  micPill: document.getElementById("micPill"),
  micLabel: document.getElementById("micLabel"),
  settingsBtn: document.getElementById("settingsBtn"),
  closeSettingsBtn: document.getElementById("closeSettingsBtn"),
  settingsDrawer: document.getElementById("settingsDrawer"),
  cameraSelect: document.getElementById("cameraSelect"),
  micSelect: document.getElementById("micSelect"),
  mirrorToggle: document.getElementById("mirrorToggle"),
  audioCuesToggle: document.getElementById("audioCuesToggle"),
  impactFlashToggle: document.getElementById("impactFlashToggle"),
  impactSensitivityRange: document.getElementById("impactSensitivityRange"),
  exportSpeedSelect: document.getElementById("exportSpeedSelect"),
  burnFrameNumbersToggle: document.getElementById("burnFrameNumbersToggle"),
  maxDurationSelect: document.getElementById("maxDurationSelect"),
  liveVideo: document.getElementById("liveVideo"),
  playbackCanvas: document.getElementById("playbackCanvas"),
  errorOverlay: document.getElementById("errorOverlay"),
  errorTitle: document.getElementById("errorTitle"),
  errorMessage: document.getElementById("errorMessage"),
  retryBtn: document.getElementById("retryBtn"),
  savingOverlay: document.getElementById("savingOverlay"),
  savingProgressText: document.getElementById("savingProgressText"),
  savingProgressBar: document.getElementById("savingProgressBar"),
  frameBadge: document.getElementById("frameBadge"),
  frameBadgeMain: document.getElementById("frameBadgeMain"),
  frameBadgeSub: document.getElementById("frameBadgeSub"),
  frameBadgeRight: document.getElementById("frameBadgeRight"),
  frameBadgeMainRight: document.getElementById("frameBadgeMainRight"),
  frameBadgeSubRight: document.getElementById("frameBadgeSubRight"),
  voiceHint: document.getElementById("voiceHint"),
  toast: document.getElementById("toast"),
  timelineWrap: document.getElementById("timelineWrap"),
  timeline: document.getElementById("timeline"),
  timelineStartLabel: document.getElementById("timelineStartLabel"),
  timelineSummaryLabel: document.getElementById("timelineSummaryLabel"),
  timelineEndLabel: document.getElementById("timelineEndLabel"),
  transcriptText: document.getElementById("transcriptText"),
  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  cutForm: document.getElementById("cutForm"),
  cutInput: document.getElementById("cutInput"),
  speedForm: document.getElementById("speedForm"),
  speedInput: document.getElementById("speedInput"),
  undoBtn: document.getElementById("undoBtn"),
  saveBtn: document.getElementById("saveBtn"),
  restartBtn: document.getElementById("restartBtn"),
  speechWarning: document.getElementById("speechWarning"),
};

const audio = new AudioFeedback();
const devices = new DeviceManager();
const frameStore = new FrameStore();
const capture = new CaptureEngine(el.liveVideo, frameStore);
const impactDetector = new ImpactDetector();
const playback = new PlaybackEngine(el.playbackCanvas, frameStore);
const exporter = new ExportEngine();

let appState = "initializing";
let toastTimer = null;
let timelineSegments = [];
let lastHighlightedSegment = null;
let currentSpeed = { multiplier: 1, label: "1" };

const isFirefox = /firefox|fxios/i.test(navigator.userAgent);

const voice = new VoiceController({
  onCommand: (cmd) => handleCommand(cmd),
  onTranscript: (text, isFinal) => {
    el.transcriptText.textContent = isFinal ? `"${text}"` : `${text}…`;
  },
  onStatusChange: (status) => {
    el.micPill.classList.remove("listening", "error");
    if (status === "listening") {
      el.micPill.classList.add("listening");
      el.micLabel.textContent = "LISTENING";
    } else if (status === "restarting") {
      el.micLabel.textContent = "MIC RESET…";
    } else if (status === "unsupported") {
      el.micPill.classList.add("error");
      el.micLabel.textContent = "NO VOICE API";
      if (!isFirefox) {
        el.speechWarning.classList.remove("hidden");
      }
    } else if (status === "error") {
      el.micPill.classList.add("error");
      el.micLabel.textContent = "MIC BLOCKED";
    } else {
      el.micLabel.textContent = "MIC OFF";
    }
  },
});

function setFrameBadgeText(mainText, subText) {
  if (mainText !== undefined) {
    el.frameBadgeMain.textContent = mainText;
    el.frameBadgeMainRight.textContent = mainText;
  }
  if (subText !== undefined) {
    el.frameBadgeSub.textContent = subText;
    el.frameBadgeSubRight.textContent = subText;
  }
}

function setFrameBadgeImpact(isImpactNow) {
  el.frameBadge.classList.toggle("impact-now", isImpactNow);
  el.frameBadgeRight.classList.toggle("impact-now", isImpactNow);
}

function showToast(message, kind = "info", durationMs = 2600) {
  el.toast.textContent = message;
  el.toast.className = `toast ${kind}`;
  el.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add("hidden");
  }, durationMs);
}

function setState(nextState) {
  appState = nextState;

  el.statePill.className = `state-pill state-${nextState}`;
  el.statePill.textContent = nextState.toUpperCase();

  el.brandDot.className = `brand-dot ${nextState}`;

  const isReady = nextState === "ready";
  const isRecording = nextState === "recording";
  const isEditing = nextState === "editing";
  const isSaving = nextState === "saving";

  el.liveVideo.classList.toggle("hidden", isEditing || isSaving);
  el.playbackCanvas.classList.toggle("hidden", !(isEditing || isSaving));
  el.frameBadge.classList.toggle("hidden", !(isRecording || isEditing));
  el.frameBadge.classList.toggle("recording", isRecording);
  el.frameBadgeRight.classList.toggle("hidden", !(isRecording || isEditing));
  el.frameBadgeRight.classList.toggle("recording", isRecording);
  el.timelineWrap.classList.toggle("hidden", !(isEditing || isSaving));
  el.savingOverlay.classList.toggle("hidden", !isSaving);

  // Buttons visibility
  el.startBtn.classList.toggle("hidden", !isReady);
  el.stopBtn.classList.toggle("hidden", !isRecording);
  el.cutForm.classList.toggle("hidden", !isEditing);
  el.speedForm.classList.toggle("hidden", !isEditing);
  el.undoBtn.classList.toggle("hidden", !isEditing);
  el.saveBtn.classList.toggle("hidden", !isEditing);
  el.restartBtn.classList.toggle("hidden", !(isEditing || isRecording));
  el.undoBtn.disabled = !frameStore.canUndo();

  // Hints
  if (isReady) {
    el.voiceHint.classList.remove("hidden");
    el.voiceHint.innerHTML = 'Say <strong>"start"</strong> to begin recording';
  } else if (isRecording) {
    el.voiceHint.classList.remove("hidden");
    el.voiceHint.innerHTML = 'Recording… Say <strong>"stop"</strong> when done';
  } else if (isEditing) {
    el.voiceHint.classList.remove("hidden");
    el.voiceHint.innerHTML =
      'Say <strong>"cut 1-20"</strong>, <strong>"speed 1/4"</strong>, <strong>"undo"</strong>, <strong>"save"</strong>, or <strong>"restart"</strong>';
  } else {
    el.voiceHint.classList.add("hidden");
  }
}

function updateMirror() {
  el.liveVideo.classList.toggle("mirrored", el.mirrorToggle.checked);
}

async function populateDeviceSelects() {
  const { cameras, microphones } = await devices.listDevices();

  el.cameraSelect.innerHTML = "";
  cameras.forEach((cam, idx) => {
    const opt = document.createElement("option");
    opt.value = cam.deviceId;
    opt.textContent = cam.label || `Camera ${idx + 1}`;
    if (cam.deviceId === devices.videoDeviceId) opt.selected = true;
    el.cameraSelect.appendChild(opt);
  });

  el.micSelect.innerHTML = "";
  microphones.forEach((mic, idx) => {
    const opt = document.createElement("option");
    opt.value = mic.deviceId;
    opt.textContent = mic.label || `Microphone ${idx + 1}`;
    if (mic.deviceId === devices.audioDeviceId) opt.selected = true;
    el.micSelect.appendChild(opt);
  });
}

async function initDevices(videoDeviceId = null, audioDeviceId = null) {
  el.errorOverlay.classList.add("hidden");
  setState("initializing");

  try {
    const stream = await devices.connect(videoDeviceId, audioDeviceId);
    el.liveVideo.srcObject = stream;
    await el.liveVideo.play();
    updateMirror();
    await populateDeviceSelects();

    setState("ready");
    voice.start();
  } catch (err) {
    el.errorTitle.textContent = "Camera & Microphone Unavailable";
    el.errorMessage.textContent =
      err?.message || "Please grant camera and microphone permissions and click Retry.";
    el.errorOverlay.classList.remove("hidden");
    el.statePill.className = "state-pill state-initializing";
    el.statePill.textContent = "ERROR";
    voice.stop();
  }
}

function buildTimeline() {
  const total = frameStore.getTotalCount();
  el.timeline.innerHTML = "";
  timelineSegments = [];
  lastHighlightedSegment = null;

  if (total === 0) return;

  // Downsample visual bars if there are many frames so DOM stays lightweight.
  const bucketCount = Math.min(total, 180);
  const bucketSize = total / bucketCount;

  for (let i = 0; i < bucketCount; i++) {
    const seg = document.createElement("div");
    seg.className = "timeline-segment";
    const startId = Math.floor(i * bucketSize) + 1;
    const endId = Math.max(startId, Math.floor((i + 1) * bucketSize));
    seg.dataset.startId = String(startId);
    seg.dataset.endId = String(endId);
    el.timeline.appendChild(seg);
    timelineSegments.push(seg);
  }

  refreshTimelineColors();
}

function refreshTimelineColors() {
  const total = frameStore.getTotalCount();
  const activeCount = frameStore.getActiveFrames().length;
  el.timelineStartLabel.textContent = "1";
  el.timelineEndLabel.textContent = String(total);
  el.timelineSummaryLabel.textContent = `${activeCount} / ${total} frames kept (${frameStore.formatActiveRanges()})`;

  for (const seg of timelineSegments) {
    const startId = Number(seg.dataset.startId);
    const endId = Number(seg.dataset.endId);
    let anyActive = false;
    let anyImpact = false;
    for (let id = startId; id <= endId; id++) {
      if (!frameStore.deletedIds.has(id)) {
        anyActive = true;
        if (frameStore.frames[id - 1]?.isImpact) {
          anyImpact = true;
        }
      }
    }
    seg.classList.toggle("cut", !anyActive);
    seg.classList.toggle("impact", anyActive && anyImpact);
  }
}

function highlightTimelineFrame(frameId) {
  const total = frameStore.getTotalCount();
  if (total === 0 || timelineSegments.length === 0) return;
  const idx = Math.min(
    timelineSegments.length - 1,
    Math.floor(((frameId - 1) / total) * timelineSegments.length)
  );
  const seg = timelineSegments[idx];
  if (lastHighlightedSegment && lastHighlightedSegment !== seg) {
    lastHighlightedSegment.classList.remove("current");
  }
  seg.classList.add("current");
  lastHighlightedSegment = seg;
}

function startRecording() {
  if (appState !== "ready") return;
  audio.ensureContext();
  audio.playStart();
  playback.stop();
  playback.clearCache();

  const maxDurationMs = Number(el.maxDurationSelect.value) * 1000;
  setState("recording");
  setFrameBadgeText("REC · 0", "0.0s");

  capture.start({
    maxDurationMs,
    onFrameCaptured: (frameCount, elapsedMs) => {
      setFrameBadgeText(`REC · ${frameCount}`, `${(elapsedMs / 1000).toFixed(1)}s`);
    },
    onMaxDurationReached: () => {
      showToast("Max recording length reached — entering editing mode.", "info", 3200);
      stopRecording();
    },
  });

  impactDetector.setSensitivity(el.impactSensitivityRange.value);
  impactDetector.start(devices.stream, capture.startTimeMs);
}

async function stopRecording() {
  if (appState !== "recording") return;
  audio.playStop();
  el.statePill.textContent = "FINALIZING…";

  const detectedImpacts = impactDetector.stop();
  await capture.stop();

  const count = frameStore.getTotalCount();
  if (count === 0) {
    showToast("No frames were captured. Try recording again.", "error");
    setState("ready");
    return;
  }

  const impactCount = frameStore.markImpacts(detectedImpacts);

  currentSpeed = { multiplier: 1, label: "1" };
  el.speedInput.value = "";
  el.speedInput.placeholder = "1";

  buildTimeline();
  setState("editing");
  el.undoBtn.disabled = !frameStore.canUndo();
  const impactNote = impactCount > 0 ? ` · ${impactCount} impact${impactCount === 1 ? "" : "s"} detected` : "";
  showToast(`Recorded ${count} frames${impactNote} — looping at ${currentSpeed.label}× speed`, "success");

  playback.flashOnImpact = el.impactFlashToggle.checked;
  playback.setSpeed(currentSpeed.multiplier);
  playback.start((frame) => {
    setFrameBadgeText(
      `FRAME ${frame.id}`,
      `${frameStore.formatActiveRanges()} · ${currentSpeed.label}× SPEED${frame.isImpact ? " · IMPACT" : ""}`
    );
    setFrameBadgeImpact(Boolean(frame.isImpact && el.impactFlashToggle.checked));
    highlightTimelineFrame(frame.id);
  });
}

function applyCut(startId, endId) {
  if (appState !== "editing") return;
  const resolvedEnd = endId === "end" ? frameStore.getTotalCount() : endId;
  const result = frameStore.cutRange(startId, resolvedEnd);
  if (!result.ok) {
    audio.playError();
    showToast(result.reason, "error");
    return;
  }
  audio.playCut();
  playback.notifyFramesChanged();
  refreshTimelineColors();
  el.undoBtn.disabled = !frameStore.canUndo();
  showToast(`Cut ${startId}–${resolvedEnd} (${result.removedCount} frames removed)`, "success");
}

function applySpeed(multiplier, label) {
  if (appState !== "editing") return;
  currentSpeed = { multiplier, label };
  playback.setSpeed(multiplier);
  audio.playCut();
  el.speedInput.value = "";
  el.speedInput.placeholder = label;
  setFrameBadgeText(undefined, `${frameStore.formatActiveRanges()} · ${label}× SPEED`);
  showToast(`Playback speed set to ${label}×`, "success");
}

function undoCut() {
  if (appState !== "editing") return;
  const result = frameStore.undo();
  if (!result.ok) {
    audio.playError();
    showToast("Nothing to undo.", "error");
    return;
  }
  audio.playUndo();
  playback.notifyFramesChanged();
  refreshTimelineColors();
  el.undoBtn.disabled = !frameStore.canUndo();
  showToast(`Restored ${result.restoredCount} frames`, "success");
}

async function saveClip() {
  if (appState !== "editing") return;
  audio.playSave();
  playback.stop();
  setState("saving");
  el.savingProgressBar.style.width = "0%";
  el.savingProgressText.textContent = "Preparing frames…";

  const speedMultiplier = el.exportSpeedSelect.value === "realtime" ? 1 : 1 / 6;
  const burnFrameNumbers = el.burnFrameNumbersToggle.checked;
  const flashOnImpact = el.impactFlashToggle.checked;

  try {
    const result = await exporter.exportClip(frameStore, {
      speedMultiplier,
      burnFrameNumbers,
      flashOnImpact,
      onProgress: (ratio, current, total) => {
        const pct = Math.round(ratio * 100);
        el.savingProgressBar.style.width = `${pct}%`;
        el.savingProgressText.textContent = `Encoding frame ${current} of ${total} (${pct}%)`;
      },
    });
    showToast(`Saved ${result.filename}`, "success", 3500);
  } catch (err) {
    audio.playError();
    showToast(`Save failed: ${err.message}`, "error", 4000);
  } finally {
    setState("editing");
    playback.flashOnImpact = el.impactFlashToggle.checked;
    playback.setSpeed(currentSpeed.multiplier);
    playback.start((frame) => {
      setFrameBadgeText(
        `FRAME ${frame.id}`,
        `${frameStore.formatActiveRanges()} · ${currentSpeed.label}× SPEED${frame.isImpact ? " · IMPACT" : ""}`
      );
      setFrameBadgeImpact(Boolean(frame.isImpact && el.impactFlashToggle.checked));
      highlightTimelineFrame(frame.id);
    });
  }
}

async function restart() {
  if (appState === "recording") {
    impactDetector.stop();
    await capture.stop();
  }
  playback.stop();
  playback.clearCache();
  frameStore.clear();
  audio.playRestart();
  el.cutInput.value = "";
  setFrameBadgeImpact(false);
  setState("ready");
  showToast("Ready for next clip", "info", 1800);
}

function handleCommand(cmd) {
  switch (cmd.type) {
    case "start":
      if (appState === "ready") startRecording();
      break;
    case "stop":
      if (appState === "recording") stopRecording();
      break;
    case "cut":
      if (appState === "editing") applyCut(cmd.start, cmd.end);
      break;
    case "speed":
      if (appState === "editing") applySpeed(cmd.multiplier, cmd.label);
      break;
    case "undo":
      if (appState === "editing") undoCut();
      break;
    case "save":
      if (appState === "editing") saveClip();
      break;
    case "restart":
      if (appState === "editing" || appState === "recording") restart();
      break;
    default:
      break;
  }
}

// UI Events
el.startBtn.addEventListener("click", startRecording);
el.stopBtn.addEventListener("click", stopRecording);
el.undoBtn.addEventListener("click", undoCut);
el.saveBtn.addEventListener("click", saveClip);
el.restartBtn.addEventListener("click", restart);
el.retryBtn.addEventListener("click", () => initDevices());

el.cutForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const parsed = parseRangeInput(el.cutInput.value);
  if (!parsed) {
    audio.playError();
    showToast('Enter a range like "1-20".', "error");
    return;
  }
  applyCut(parsed.start, parsed.end);
  el.cutInput.value = "";
});

el.speedForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const parsed = parseSpeedInput(el.speedInput.value);
  if (!parsed) {
    audio.playError();
    showToast('Enter a speed like "1/6", "1/2", or "1".', "error");
    return;
  }
  applySpeed(parsed.multiplier, parsed.label);
});

el.settingsBtn.addEventListener("click", () => {
  el.settingsDrawer.classList.toggle("hidden");
});
el.closeSettingsBtn.addEventListener("click", () => {
  el.settingsDrawer.classList.add("hidden");
});

el.mirrorToggle.addEventListener("change", updateMirror);
el.audioCuesToggle.addEventListener("change", () => {
  audio.enabled = el.audioCuesToggle.checked;
});
el.impactFlashToggle.addEventListener("change", () => {
  playback.flashOnImpact = el.impactFlashToggle.checked;
});
el.impactSensitivityRange.addEventListener("input", () => {
  impactDetector.setSensitivity(el.impactSensitivityRange.value);
});

el.cameraSelect.addEventListener("change", () => {
  initDevices(el.cameraSelect.value || null, el.micSelect.value || null);
});
el.micSelect.addEventListener("change", () => {
  initDevices(el.cameraSelect.value || null, el.micSelect.value || null);
});

// Keyboard shortcuts
window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") {
    return;
  }
  const key = e.key.toLowerCase();
  if (e.code === "Space") {
    e.preventDefault();
    if (appState === "ready") startRecording();
    else if (appState === "recording") stopRecording();
  } else if (key === "c" && appState === "editing") {
    e.preventDefault();
    el.cutInput.focus();
  } else if (key === "v" && appState === "editing") {
    e.preventDefault();
    el.speedInput.focus();
  } else if (key === "z" && appState === "editing") {
    e.preventDefault();
    undoCut();
  } else if (key === "s" && appState === "editing") {
    e.preventDefault();
    saveClip();
  } else if (key === "r" && (appState === "editing" || appState === "recording")) {
    e.preventDefault();
    restart();
  }
});

// Boot
if (isFirefox) {
  el.speechWarning.textContent = "Firefox detected: please open this page on Chrome";
  el.speechWarning.classList.add("firefox-warning");
  el.speechWarning.classList.remove("hidden");
}
initDevices();
