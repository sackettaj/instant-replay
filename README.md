# Instant Replay — Slow-Motion Analyzer

A zero-dependency, browser-based slow-motion video replay website designed for hands-free solo training with a webcam and microphone.

## Quick Start

Webcam (`getUserMedia`) and voice recognition (`SpeechRecognition`) require `http://localhost` or `https://`. Run a local static server from this folder:

```bash
cd instant-replay-website
python3 -m http.server 8000
```

Then open **http://localhost:8000** in **Chrome** or **Edge** and allow camera and microphone permissions.

## Voice Commands

| Mode | Say | Action |
| --- | --- | --- |
| **Ready** | `"start"` | Begin recording frames |
| **Recording** | `"stop"` | Stop recording and enter Editing mode (`1×` loop) |
| **Editing** | `"cut 1-20"` / `"cut 40 to end"` (also `"cut one to twenty"`, `"cut 40-end"`, `"cut 40 onwards"`) | Remove those frame numbers from the loop while preserving original IDs |
| **Editing** | `"speed 1/4"` (also `"speed one half"`, `"speed one over six"`, `"speed quarter"`, `"speed 1"`) | Change playback loop speed (defaults to `1×`) |
| **Editing** | `"undo"` | Restore the most recent cut |
| **Editing** | `"save"` | Export kept frames to your local hard drive (`.webm` / `.mp4`) |
| **Editing / Recording** | `"restart"` | Clear the clip and return to Ready mode |

## Manual Controls & Shortcuts

- `Space` — Start / Stop recording
- `C` — Focus the manual Cut range input (e.g. `1-20`)
- `V` — Focus the manual Speed input (e.g. `1/4`, `1/2`, `1`)
- `Z` — Undo last cut
- `S` — Save clip
- `R` — Restart

## Settings (Gear Icon)

- Switch camera and microphone
- Toggle mirror preview and audio beep cues
- Choose export speed (**1/6× slow motion** or **1× real time**)
- Toggle burned-in frame numbers on exported video
- Set max recording duration (15s / 30s / 60s)

## File Structure

- `index.html` — App layout and overlays
- `styles.css` — High-contrast dark theme designed to be readable across the room
- `js/app.js` — Main state machine and UI wiring
- `js/deviceManager.js` — Webcam & mic discovery and stream lifecycle
- `js/frameStore.js` — Frame buffer, original 1-based IDs, cuts, and undo stack
- `js/captureEngine.js` — Frame capture (`requestVideoFrameCallback` / `rAF`) into compressed WebP/JPEG blobs
- `js/playbackEngine.js` — Timestamp-paced 1/6× looped canvas playback
- `js/voiceController.js` — Continuous Web Speech API recognition and range parser
- `js/exportEngine.js` — Canvas + `MediaRecorder` video exporter
- `js/audioFeedback.js` — Synthesized Web Audio confirmation beeps
