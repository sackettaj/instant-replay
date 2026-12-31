# Design Doc: Instant Replay (Voice-Controlled Slow-Motion Analyzer)

## 1. Overview & Goals

**Instant Replay** is a browser-based, hands-free slow-motion video analyzer designed for solo striking practice (e.g., hitting a BOB training dummy). Because a fighter is wearing gloves and standing across the room, the entire record → review → trim → save loop is driven by voice commands.

### Core Workflow
1. User opens the website; the app detects and connects to the webcam and microphone.
2. User positions themselves and the training dummy in frame.
3. User says **`"start"`** → app begins recording.
4. User throws punches/combinations at the dummy.
5. User says **`"stop"`** → app stops recording and enters **Editing** mode.
6. App loops the recorded clip at **1/6th speed**, displaying a real-time frame number starting at `1`.
7. In Editing mode, the user can say:
   - **`"cut [start]-[end]"`** — removes those frame numbers from the loop (e.g., while looping `1–60`, saying `"cut 1-20"` updates the loop to `21–60`).
   - **`"save"`** — exports the current trimmed clip to the local hard drive.
   - **`"restart"`** — clears the clip and returns to Recording/Ready mode.

### Non-Goals (MVP)
- No backend server, user accounts, or cloud storage (100% client-side, local processing).
- No multi-camera sync or automated pose/punch classification (can be explored later).

---

## 2. Architecture

A zero-backend single-page web app running entirely in the browser:

- **Recommended Stack**: Vite + TypeScript (lightweight UI with React or vanilla DOM + Canvas).
- **Browser APIs**:
  - `navigator.mediaDevices.getUserMedia` / `enumerateDevices` — webcam & mic discovery and capture.
  - `HTMLVideoElement.requestVideoFrameCallback` (fallback: `requestAnimationFrame`) — accurate per-frame capture from the live camera feed.
  - `SpeechRecognition` / `webkitSpeechRecognition` — continuous voice command recognition.
  - `HTMLCanvasElement` — frame extraction, frame-number overlay rendering, and slow-motion playback loop.
  - `MediaRecorder` (or WebCodecs + muxer) — exporting trimmed frames to a downloadable video file.
  - Web Audio API (`AudioContext`) — short synthesized beep cues so the fighter gets instant audio confirmation without looking at the screen.

### Core Modules
| Module | Responsibility |
| --- | --- |
| `DeviceManager` | Enumerates cameras/mics, handles permissions, manages active `MediaStream`, supports switching devices. |
| `FrameStore` | Holds captured frames (`{ id, timestamp, data }`), tracks active (non-cut) frame ranges, computes frame durations. |
| `CaptureEngine` | Pulls frames from the `<video>` feed during `RECORDING` mode and writes them into `FrameStore`. |
| `PlaybackEngine` | Loops active frames on a `<canvas>` at 1/6th speed with frame number overlay during `EDITING` mode. |
| `VoiceController` | Runs continuous speech recognition, auto-restarts on silence/timeout, parses mode-specific commands. |
| `ExportEngine` | Renders active frames into a downloadable video file on `"save"`. |
| `AudioFeedback` | Plays distinct tones for Start, Stop, Cut, Save, Restart, and Error. |
| `UI` | Full-viewport video canvas, status badge, frame counter, transcript bar, timeline bar, and fallback controls. |

---

## 3. State Machine

```mermaid
stateDiagram-v2
    [*] --> Initializing
    Initializing --> Ready : Camera & mic connected
    Initializing --> Error : Permission denied / no device

    Ready --> Recording : Voice "start" (or Start button)
    Recording --> Editing : Voice "stop" (or Stop button) / max duration hit
    Editing --> Editing : Voice "cut A-B"
    Editing --> Saving : Voice "save"
    Saving --> Editing : Export complete (download triggered)
    Editing --> Ready : Voice "restart"
    Recording --> Ready : Voice "restart" / cancel
```

- **Initializing**: Requests camera & mic permissions, selects default (or last-used) devices, starts live preview.
- **Ready**: Shows live webcam mirror/feed so the user can frame themselves and the dummy. Listens for `"start"`.
- **Recording**: Captures frames into `FrameStore`, increments a live frame/time counter, shows a bold red recording indicator. Listens for `"stop"`.
- **Editing**: Stops capture, starts 1/6th-speed looped playback of active frames with the frame ID overlay. Listens for `"cut [A]-[B]"`, `"save"`, and `"restart"`.
- **Saving**: Shows export progress indicator, encodes kept frames, triggers browser download, then returns to `Editing` so the user can keep editing or say `"restart"`.

---

## 4. Frame Capture, Numbering & Slow-Motion Playback

### Why Frame-Based Storage Instead of Raw `<video>` Seeking?
`MediaRecorder` outputs compressed video (often WebM) where frame-accurate seeking and cutting in-browser are imprecise and slow. Storing discrete frames gives exact frame numbering, instant `cut` edits, and deterministic looping.

### Frame Data Model
```ts
interface CapturedFrame {
  id: number;          // 1-based real-time frame number assigned at capture
  timestampMs: number; // Elapsed ms since recording started
  blob: Blob;          // Compressed frame (image/webp or image/jpeg)
}
```
- **Memory Management**: Raw RGBA frames at 1080p consume ~8 MB each. Encoding each frame to WebP/JPEG (or capturing at 720p) keeps memory usage modest (~40–100 KB/frame → ~15–30 MB for a 10-second clip at 30 fps).
- **Safety Cap**: Enforce a configurable max recording duration (e.g., 30 seconds or ~900 frames) with an automatic stop & warning chime to avoid exhausting browser memory.

### Frame Numbering After Cuts
- Each frame keeps its **original `id`** (`1..N`).
- When the user is viewing `1–60` and says `"cut 1-20"`, frames `1–20` are marked deleted and the loop plays `21–60`, still labeled `21` through `60`.
- Why? Subsequent cuts stay intuitive—the number the user reads on screen always matches the number they speak.
- Multiple non-contiguous cuts are supported (e.g., cutting `1–20` and later `45–55` loops `21–44` then `56–60`).

### 1/6th Speed Timing
- Playback speed multiplier: `1 / 6` (`≈ 0.1667x`).
- Prefer **timestamp-based pacing**: calculate the delay between frame `i` and frame `i+1` as `(frame[i+1].timestampMs - frame[i].timestampMs) * 6` so playback stays accurately 1/6th speed regardless of webcam FPS (30 fps, 60 fps, or variable lighting frame drops).
- Example:
  - 30 fps capture (~33.3 ms/frame) → ~200 ms/frame playback (5 fps).
  - 60 fps capture (~16.7 ms/frame) → ~100 ms/frame playback (10 fps).
- Clamp unusually large jumps across a cut boundary to the clip's median frame interval so the loop transitions smoothly.

---

## 5. Voice Command Recognition

### Recognition Strategy
- Use the Web Speech API (`SpeechRecognition`) with `continuous = true` and `interimResults = true`.
- **Low-latency triggers**: Match `"start"` and `"stop"` on **interim** results so recording reacts immediately instead of waiting for a silence timeout.
- **Debouncing / cooldown**: Ignore duplicate commands within ~750 ms and ignore `"cut"` until a final transcript is received (to avoid prematurely parsing `"cut 1-2"` while the user is saying `"cut 1-20"`).
- **Auto-restart**: Browser speech recognition periodically stops after silence or network blips. Automatically restart it whenever the app is in `Ready`, `Recording`, or `Editing` mode.

### Command Grammar & Flexible Parsing
Speech-to-text often formats numbers and dashes inconsistently. Normalize transcripts (lowercase, strip punctuation noise, convert number words like `"one"`..`"nine hundred ninety nine"` to digits) before matching:

| Mode | Command | Accepted Variations (Examples) |
| --- | --- | --- |
| `Ready` | Start recording | `"start"`, `"begin"`, `"record"` |
| `Recording` | Stop recording | `"stop"`, `"end"` |
| `Editing` | Cut frame range | `"cut 1-20"`, `"cut 1 to 20"`, `"cut 1 through 20"`, `"cut one dash twenty"`, `"cut 1 20"` |
| `Editing` | Change playback speed | `"speed 1/6"`, `"speed one fourth"`, `"speed one over six"`, `"speed half"`, `"speed 1"` |
| `Editing` | Save clip | `"save"`, `"save clip"`, `"export"` |
| `Editing` / `Recording` | Restart | `"restart"`, `"reset"`, `"new clip"` |

### Validation for `cut [A]-[B]`
- Both `A` and `B` must be valid positive integers.
- If `A > B`, either reject with an error tone or swap them (recommend rejecting with a clear message to avoid accidental cuts).
- Ignore IDs that are already cut or out of bounds; cut any active frames within `[A, B]`.
- Prevent cutting **all** remaining frames (must keep at least 1 frame); play an error cue and show a brief toast instead.

### Gym / Impact Noise Considerations
- Punching a BOB dummy creates loud thuds that can confuse speech recognition.
- Display the **last heard transcript** clearly on screen so the user can see if a command was misheard.
- Provide **audio beep confirmation** for every recognized command (distinct pitch/pattern for start, stop, cut, save, restart, error).
- Keep fallback keyboard shortcuts and large clickable buttons visible for noisy environments.

---

## 6. Exporting / Saving Clips (`"save"`)

- On `"save"`, encode only the **active (non-cut)** frames.
- **Suggested Format**:
  - Use `MediaRecorder` capturing an offscreen `<canvas>` stream (`video/webm;codecs=vp9` or `vp8`, falling back to `video/mp4` where supported), **or** WebCodecs + a lightweight muxer (`webm-muxer` / `mp4-muxer`) for faster-than-realtime encoding.
- **Filename**: `instant-replay-YYYY-MM-DD_HH-mm-ss.webm` (or `.mp4` based on chosen codec).
- Trigger a standard browser download (`<a download>` with object URL) and release the object URL afterward.

---

## 7. UI / UX Layout

Designed to be **readable from 6–10 feet away** in a gym/garage:

- **Dark, high-contrast theme** with a maximized video/canvas stage.
- **Top Status Banner**: Bold state pill (`READY` green, `RECORDING` red, `EDITING` blue, `SAVING` amber) + active microphone indicator.
- **Frame Number Overlay (Editing mode)**: Large, high-contrast badge in the corner (e.g., `FRAME 24` with subtle secondary label `21–60 · 1/6x`).
- **Bottom Bar**:
  - Mini timeline strip showing kept frames vs. cut gaps in Editing mode.
  - Last-heard voice transcript pill (helps debug misheard commands).
  - Subtle fallback buttons (`Start`/`Stop`, `Save`, `Restart`) and a collapsible **Settings** icon for camera/mic selection.

---

## 8. Error Handling & Edge Cases

- **No camera/mic or permission denied**: Show a clear screen explaining how to enable permissions, with a Retry button.
- **Unsupported browser (no Web Speech API)**: Detect on load; show a warning banner recommending Chrome/Edge while keeping manual/keyboard controls usable.
- **Empty or very short clip**: If recording stops with 0 frames, return to `Ready` with a brief notice.
- **Tab backgrounded / hidden**: Pause audio cues and gracefully handle throttled animation frames.
- **Memory cleanup**: Release `Blob`s and `ImageBitmap`s immediately on `"restart"`.

---

## 9. Future Enhancements (Post-MVP)

- **Undo / Redo** voice commands (`"undo"`) for accidental cuts.
- **Rolling Pre-Buffer** (optional) to capture 0.5–1.0 s before `"start"` completes recognition.
- **Speed Controls** via voice (e.g., `"speed half"`, `"speed quarter"`, `"speed sixth"`).
- **Single-frame stepping** (`"next"`, `"back"`, `"pause"`).
- **Impact-triggered auto-trim** using microphone volume spikes from hitting the dummy.

---

## 10. Open Questions Before Implementation

1. **Export playback speed & overlay**: Should `"save"` export the clip at **1/6th slow-motion speed** or **real-time (1x) speed**? Should frame numbers be burned into the saved video, or exported clean?
2. **Browser target**: Are you planning to run this primarily in **Chrome/Edge** (best Web Speech API support), or do you need Safari/Firefox voice support as well?
3. **Undo support**: Would you like an `"undo"` voice command included in MVP in case a cut range is misheard?
4. **Tech stack preference**: Plain TypeScript + Vite (minimal dependencies), or React + Vite?
