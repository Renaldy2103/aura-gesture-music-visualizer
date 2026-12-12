# AURA — Face Cam 3D Lyrics & Gesture Stage

**AURA** is a lightweight, real-time browser application that turns your laptop webcam into an interactive **Face Cam 3D Lyrics Stage** powered by **MediaPipe Hand Landmarker**, **MediaPipe Selfie Segmentation**, the **Web Audio API**, and **Three.js**.

Load any local song from your computer, enable your Face Cam, and watch synchronized **3D kinetic lyrics** float behind your head and shoulders in real time — automatically dodging your silhouette when you move, reacting to music energy, and controlled effortlessly by one-hand gestures.

---

## Key Features

- **Face Cam Depth Stage (3D Lyrics Behind You)**: Uses local MediaPipe **Selfie Segmenter** (`selfie_segmenter_landscape.tflite`) to composite your live face & body cleanly in the foreground while giant 3D lyrics and your chosen background glow behind you.
- **Anti-Occlusion (`Auto-Dodge + Adaptive Peek`)**: Continuously analyzes 5 screen zones from the live segmentation mask (< 0.05 ms/frame):
  - **Auto-Dodge**: Smoothly glides 3D lyrics to the clearest open zone around your head/shoulders when you move into them.
  - **Adaptive Peek**: Automatically elevates 3D lyrics to the foreground if you lean close and fill the frame, then tucks them back behind you once space opens up.
- **6 Kinetic 3D Lyric Modes & Flexible Placement**:
  - **6 Modes**: *Cinema Arc*, *Kinetic Pop*, *Vertical Rail*, *3D Echo Depth*, *Tilted Ribbon*, and *Minimal Whisper*.
  - **6 Placements**: *Top (Atas)*, *Center (Tengah)*, *Bottom (Bawah)*, *Left (Kiri)*, *Right (Kanan)*, and *Auto-Random (Acak)* — plus **Auto-Shuffle** and 1-click **Randomize (`R`)**.
- **Customizable Background Vibes & Local Video Upload**: Switch between **Live Room**, **Aurora**, **Midnight**, or upload your own looping local **background video (`.mp4`, `.webm`, `.mov`)** or **image** directly in the browser.
- **Automatic + Manual Lyrics Pipeline**:
  - **Automatic**: Extracts embedded local lyrics (`MP3 ID3v2 SYLT/USLT`, `FLAC Vorbis`, `M4A ©lyr`), reads track metadata (`TIT2`/`TPE1`) & cleans filenames, and optionally queries synced millisecond lyrics via the open **LRCLIB** API *(text metadata only — audio files are never uploaded)*.
  - **Manual**: Built-in live title/artist search, `.lrc` / `.srt` / `.txt` import (including multi-file drag-and-drop with MP3), manual paste, and live **Timing Sync Offset (`-3.0s` to `+3.0s`)**.
- **MediaPipe Hand Gesture Control**: Tracks 21 hand landmarks locally (1 hand) with palm-scale normalization, temporal stabilization, and smooth neutral decay:
  - **Open Palm (`✋`)**: Expand 3D lyric scale & depth echoes.
  - **Closed Fist (`✊`)**: Tighten & focus 3D lyrics.
  - **Pinch (`🤏`)**: Continuous 3D lyric scale control.
  - **Victory (`✌️`)**: Switch / shuffle 3D lyric mode (with cooldown).
  - **Index Pointing (`☝️`) & Hand Movement**: Tilt & shift 3D perspective parallax.
- **High-FPS Lightweight Architecture**: Optimized WebGL scene (< 100 triangles), zero-blur hardware-interpolated foreground cutout capped to native webcam resolution, `fftSize: 512` Web Audio analysis, and selectable performance profiles (*Eco / Fast*, *Balanced*, *Crisp*).

---

## Prerequisites

- **Node.js** 20+ (tested on Node `v24.22.2` / npm `12.2.1`)
- Modern desktop browser with WebGL & Web Audio (**Chrome** or **Edge** recommended)
- Run via `http://localhost` or **HTTPS** (browser webcam permissions require a secure context)

---

## Installation & Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in Chrome or Edge.

### Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start local Vite dev server on `localhost:5173` |
| `npm run build` | Run strict TypeScript check (`tsc --noEmit`) and build production bundle to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Run strict TypeScript type checking |
| `npm test` | Run Vitest unit test suite (36 unit tests) |
| `npm run sync:mediapipe` | Sync local `@mediapipe/tasks-vision` WASM binaries into `public/mediapipe/wasm` (runs automatically on `postinstall`) |

---

## Local MediaPipe Models

Both official MediaPipe models are bundled locally under `public/models/`:

- `public/models/hand_landmarker.task` — Official float16 Hand Landmarker (21 landmarks)
- `public/models/selfie_segmenter_landscape.tflite` — Official float16 Selfie Segmenter (person depth cutout & Auto-Dodge occupancy)

---

## Keyboard & Mouse Controls

| Shortcut / Input | Action |
|---|---|
| `Space` | Play / Pause audio track |
| `1` – `6` | Select 3D Lyric Mode (*Cinema, Kinetic, Side Rail, 3D Echo, Ribbon, Minimal*) |
| `P` | Cycle 3D Lyric Position (*Atas → Tengah → Bawah → Kiri → Kanan → Acak*) |
| `R` | Randomize 3D Lyric Mode & Position immediately |
| `N` | Next 3D Lyric Mode |
| `L` | Cycle Lyrics Display (*3D Only / 3D + Caption / Caption Only / Off*) |
| `C` | Enable / Disable Face Cam |
| `H` | Toggle Full Cam stage (hide/show Gesture sidebar) |
| `S` | Open / Close Settings drawer |
| `Hold O` / `Hold F` | Open Palm / Closed Fist fallback |
| `Pointer` / `Scroll` | Tilt 3D perspective / continuous scale fallback |

---

## Privacy

- Webcam video frames, MediaPipe hand tracking, selfie segmentation, custom background videos, and local audio files are processed **100% locally in your browser** and are never uploaded to any server.
- Optional automatic synced-lyrics lookup (toggleable in Settings) sends **only cleaned song title/artist text metadata** to the public [LRCLIB](https://lrclib.net) API.

---

## Architecture Overview

```text
public/
├── models/
│   ├── hand_landmarker.task
│   └── selfie_segmenter_landscape.tflite
└── mediapipe/wasm/                  # Synced local MediaPipe WASM runtime
src/
├── components/                      # HeaderBar, VisualizerStage, VisualizerSelector, MusicPlayer,
│                                    # GestureHUD, LyricsModal, SettingsPanel, PerformanceHUD
├── hooks/                           # useCamera, useHandTracking, usePersonSegmentation,
│                                    # useAudioEngine, usePerformance
├── lib/
│   ├── camera/                      # cameraService, handTracker, personSegmenter,
│   │                                # occupancyAnalyzer, landmarkDrawer
│   ├── gesture/                     # math, landmarks, classifier, stabilizer
│   ├── audio/                       # frequencyBands, audioEngine
│   ├── lyrics/                      # parser, embeddedExtractor, autoLyrics,
│   │                                # lyricStagePlanner, occlusionController
│   ├── interaction/                 # interactionEngine
│   └── visualizers/                 # visualizerEngine, lyricHologram3d, palettes
├── styles/                          # tokens.css & app.css
└── types/                           # aura.ts strict domain contracts
tests/                               # 36 Vitest unit tests (gesture, audio, lyrics, interaction)
```
