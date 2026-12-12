# ANTIGRAVITY MASTER PROMPT
## Build AURA — Gesture Music Visualizer

You are a Senior Frontend Engineer, Computer Vision Engineer, Audio Programmer, and Creative Technologist.

Your task is to **implement a complete, working web application** named **AURA — Gesture Music Visualizer** in the currently opened workspace.

Before coding, read `PRD_AURA_Gesture_Music_Visualizer.md` completely if it exists in the workspace. Treat that PRD as the product source of truth. This prompt explains the implementation workflow and non-negotiable quality requirements.

Do not stop after planning, scaffolding, or creating a static mockup. Build the actual application, run checks, fix issues, and document anything that cannot be tested in the current environment.

---

## 1. Product Outcome

AURA is a browser-based interactive music visualizer. Users:

1. Load an audio file from their computer.
2. Play the audio locally in the browser.
3. Enable their laptop webcam.
4. Let MediaPipe track one hand.
5. Control a real-time visualizer through hand gestures.
6. See visual effects react to bass, mid, treble, and overall audio energy.

The core application must work without a backend, database, cloud AI API, or upload service. Webcam frames and audio files must remain local to the browser.

## 2. Required Stack

Use:
- React
- TypeScript with strict type checking
- Vite
- `@mediapipe/tasks-vision`
- MediaPipe Hand Landmarker
- Browser `getUserMedia()` API
- HTMLAudioElement
- Web Audio API (`AudioContext`, `MediaElementAudioSourceNode`, `AnalyserNode`)
- Three.js directly (`WebGLRenderer`, `BufferGeometry`, `Points`, materials)
- Lucide React for icons, if needed
- Vitest for unit tests of pure functions

Do not add a backend or database for the MVP. Avoid unnecessary libraries and heavyweight post-processing.

## 3. Workspace Inspection and Setup

1. Inspect the current workspace before changing files.
2. Preserve useful existing work. Do not overwrite an unrelated project.
3. If the workspace is empty, initialize a React + TypeScript + Vite application.
4. Check the installed Node.js and npm versions and use a Vite version compatible with the environment.
5. Create maintainable scripts for `dev`, `build`, `typecheck`, and `test` in `package.json`.
6. Keep dependencies minimal and explain any extra dependency.

If the PRD file is not present, proceed using this prompt and create a copy of the PRD in the project documentation folder if available.

## 4. Architecture

Separate the code into these responsibilities:

- UI components: layout, controls, status, settings.
- Camera service/hook: acquire and release webcam stream.
- Hand tracking service/hook: run MediaPipe inference and expose latest landmarks.
- Gesture engine: calculate normalized gestures and stabilized control values.
- Audio engine: own the audio element and Web Audio graph.
- Audio analyzer: calculate normalized bass, mid, treble, RMS/volume, and waveform data.
- Visualizer engine: own Three.js renderer, scene, camera, geometries, materials, and animation loop.
- Interaction engine: combine gesture controls and audio data into a typed visualizer state.

Do not put all application logic in `App.tsx`. Avoid per-frame React re-renders. Use refs or a small engine/state abstraction for high-frequency data.

Recommended structure:

```text
public/models/hand_landmarker.task
src/
  components/
  hooks/
  lib/
    camera/
    gesture/
    audio/
    visualizers/
  types/
  styles/
  App.tsx
  main.tsx
tests/
```

You may refine the structure when it improves clarity.

## 5. MediaPipe Hand Tracking

Implement real webcam tracking using MediaPipe Hand Landmarker.

Requirements:
- One hand is sufficient for MVP.
- Use the 21 hand landmarks.
- Show a webcam preview with optional landmark skeleton overlay.
- Show clear camera and tracking states.
- Provide Enable Camera and Disable Camera controls.
- Handle permission denial, missing device, busy camera, model loading failure, and loss of hand tracking.
- Stop all media tracks and release listeners/resources on disable and unmount.
- Use a reasonable initial capture size around 640x480.
- Aim for 15–24 inference frames per second, but measure actual behavior.
- Keep inference scheduling separate from Three.js render scheduling.
- Avoid processing the same video frame repeatedly where the browser API allows frame-aware scheduling.
- Keep mirrored preview coordinates consistent with the visualizer interaction coordinates.

### Model asset

Use the official MediaPipe Hand Landmarker model asset at:

`public/models/hand_landmarker.task`

Verify the model source and compatibility from official MediaPipe documentation. Do not fabricate a model file, use an unrelated model, or silently leave a broken URL. If you cannot retrieve it in this environment, document the precise manual download step and leave the application with a clear model-missing message rather than crashing.

## 6. Gesture Engine

Implement gesture calculations in pure, testable TypeScript functions using landmark geometry.

Required gestures:

- Open Palm: spread particles outward.
- Closed Fist: gather particles toward the center.
- Pinch: use normalized thumb-index distance as a continuous intensity/scale control.
- Victory: switch to the next visualizer mode.
- Index Pointing: use the index fingertip as an influence point.
- General hand movement: update directional/position control.

Robustness rules:
- Normalize distances relative to palm or hand size; do not rely only on raw pixel distances.
- Smooth coordinates and continuous control values.
- Use temporal stabilization/hysteresis for discrete gestures.
- Add cooldown to Victory so one held gesture does not cycle modes repeatedly.
- Avoid conflicting gestures being active at once.
- Give Pinch priority as a continuous control when pinch is detected.
- When the hand disappears, smoothly return to neutral interaction values.
- Keep mouse/keyboard controls available as a fallback.

Do not pretend MediaPipe automatically returns the exact custom gesture labels unless you explicitly use a compatible Gesture Recognizer model. For this project, landmark-based custom classification is acceptable and preferred for transparent behavior.

## 7. Local Music Player and Audio Graph

Implement a functional audio player with:
- Local file upload.
- Filename display.
- Play/pause.
- Seek bar.
- Current time and duration.
- Volume control.
- Replace and remove current file.
- Clear error state for invalid or unsupported files.

Support browser-decodable formats, at least MP3 and WAV where supported.

Use one persistent `HTMLAudioElement`. Create its `MediaElementAudioSourceNode` only once. Use this audio graph:

`HTMLAudioElement -> MediaElementAudioSourceNode -> AnalyserNode -> AudioContext.destination`

Important:
- Ensure audio is still audible.
- Resume the AudioContext after a user gesture to respect autoplay policies.
- Do not connect duplicate media-element source nodes for the same element.
- Revoke old object URLs when replacing or removing a file and during cleanup.
- Do not upload audio files to any server.

## 8. Audio Analysis

Use `AnalyserNode` to calculate:
- Bass energy, initial band approximately 20–250 Hz.
- Mid energy, initial band approximately 250–2,000 Hz.
- Treble energy, initial band approximately 2,000–10,000 Hz.
- Overall RMS/amplitude or another documented time-domain energy measure.
- Waveform samples.

Derive frequency-bin indices from the actual sample rate and FFT configuration. Do not hardcode bin indices that only work for one configuration.

Normalize outputs to a stable 0–1 range and apply smoothing. Keep the analyzer efficient and avoid React state updates at audio-frame frequency.

An optional beat-like pulse may be estimated from changes in energy with a cooldown. Do not label it precise beat detection unless a real beat detection algorithm has been implemented and tested.

## 9. Three.js Visualizer Engine

Implement four real visualizer modes. Do not use still images or placeholder panels instead of functioning effects.

### Mode 1 — Particle Sphere (default and highest priority)
- Build a spherical particle structure with `BufferGeometry` and `Points`.
- Rotate smoothly.
- Bass controls sphere expansion/contraction.
- Volume controls glow/brightness intensity.
- Treble adds subtle vibration or detail motion.
- Mid influences wave/deformation behavior.
- Open Palm spreads particles outward.
- Closed Fist gathers particles inward.
- Pinch controls visual intensity or scale.
- Index fingertip acts as a spatial influence point.

Start with approximately 1,500–2,500 particles and expose quality settings. Make this mode polished before building the other modes.

### Mode 2 — Circular Equalizer
- Arrange frequency bars around a circle.
- Bar length responds to frequency bins.
- Provide smooth color and motion.
- Gesture can adjust rotation/intensity.

### Mode 3 — Waveform
- Render a continuous waveform from time-domain analyser data.
- Amplitude responds to audio.
- Gesture can alter position or distortion.

### Mode 4 — Cosmic Particles
- Create a galaxy/nebula-inspired particle field.
- Audio controls movement and intensity.
- Gestures control spread, gather, and direction.

Use a shared visualizer interface/manager so modes can be switched without leaking GPU resources. Dispose geometries, materials, textures, and renderer resources correctly.

## 10. Interaction Engine

Combine audio data and gesture data into a typed state that visualizers can consume. Example conceptual mapping:

- Bass -> particle radius/scale.
- Mid -> deformation/wave.
- Treble -> vibration/detail.
- Overall volume -> brightness/glow.
- Open Palm -> spread factor.
- Closed Fist -> gather factor.
- Pinch distance -> continuous intensity control.
- Victory -> next visualizer mode with cooldown.
- Index fingertip -> influence point.
- Hand movement -> directional offset.

Keep this mapping configurable where practical. Visualizers should not directly depend on React camera components.

## 11. UI and Design Direction

Create a polished desktop-first creative application, not a generic SaaS dashboard.

Product name: **AURA**.

Visual direction:
- Deep black or dark navy background.
- Electric cyan primary accent.
- Violet secondary accent.
- Soft blue highlights.
- White and muted gray typography.
- Restrained glow and subtle transitions.
- Avoid excessive neon, clutter, or too many gradient borders.

Layout:

**Header**
- AURA wordmark.
- Camera status.
- Audio status.
- Settings access.

**Main visualizer stage**
- Largest area of the screen.
- Three.js canvas.
- Current visualizer name.
- Smooth mode transition.

**Music player**
- Track/file name.
- Play/pause.
- Progress/seek.
- Time/duration.
- Volume.

**Side panel**
- Webcam preview.
- Hand tracking status.
- Active gesture.
- Gesture guide.

**Visualizer selector**
- Particle Sphere.
- Circular Equalizer.
- Waveform.
- Cosmic Particles.

**Settings**
- Particle count.
- Audio sensitivity.
- Gesture sensitivity.
- Color theme.
- Quality: Low, Medium, High.

**Performance HUD**
- FPS.
- Camera/tracking status.
- Audio status.
- Quality mode.

Provide readable states for loading, camera permission, no hand detected, no audio selected, and errors. Keep core mouse/keyboard controls usable without camera access.

## 12. Performance and Cleanup

- Cap device pixel ratio.
- Start with a low/moderate particle count.
- Avoid expensive post-processing by default.
- Reuse geometry/materials; update buffer attributes instead of rebuilding objects each frame.
- Keep rendering and hand inference schedules independent.
- Limit React updates for high-frequency data.
- Use a coordinated animation loop where appropriate.
- Consider reducing work when the document is hidden.
- Dispose all Three.js resources.
- Stop camera tracks and clean up listeners.
- Release object URLs and audio resources.
- Avoid memory leaks when camera or tracks are repeatedly enabled/disabled.

Targets are approximate and must be measured:
- Hand tracking: 15–24 FPS.
- Rendering: 30–60 FPS.
- Offer Low Quality mode if the device cannot sustain the target.

## 13. Error Handling and Privacy

Handle:
- Camera permission denied.
- Camera device missing or in use.
- MediaPipe model unavailable.
- No hand detected.
- Unsupported/corrupt audio.
- AudioContext unavailable or blocked.
- WebGL unavailable.
- Renderer initialization failure.

Show understandable messages and recovery instructions.

Privacy is mandatory:
- No webcam uploads.
- No audio uploads.
- No analytics or tracking services.
- No cloud inference.
- All core processing remains in the browser.

## 14. Tests and Verification

Write Vitest unit tests for pure utility logic:
- Landmark normalization.
- Pinch distance.
- Gesture classification.
- Gesture cooldown/stabilization.
- Frequency band calculations.
- Audio normalization.
- Smoothing functions.

After each implementation phase:
1. Run type-check.
2. Run relevant tests.
3. Run production build where practical.
4. Fix errors before proceeding.
5. Verify existing features still work.

Do not claim webcam/audio hardware validation unless it has actually been performed. When hardware cannot be tested by the agent, provide a clear manual test checklist.

## 15. Suggested Implementation Phases

### Phase 1 — Foundation
- Inspect workspace.
- Initialize app.
- Establish design system and responsive shell.
- Add typed application structure.

### Phase 2 — Webcam and Hand Tracking
- Load official model asset.
- Implement camera lifecycle.
- Show preview and landmarks.
- Verify one-hand detection.

### Phase 3 — Gesture Engine
- Implement geometric gesture rules.
- Add smoothing, hysteresis, cooldown, and fallback controls.
- Add unit tests.

### Phase 4 — Audio Engine
- Implement file upload and player.
- Build the Web Audio graph.
- Add FFT/frequency and waveform analysis.
- Verify audio remains audible.

### Phase 5 — Particle Sphere
- Implement Three.js lifecycle.
- Build particle sphere.
- Connect audio and gesture values.
- Polish this mode before adding more.

### Phase 6 — Additional Visualizers
- Circular Equalizer.
- Waveform.
- Cosmic Particles.
- Mode switching and resource disposal.

### Phase 7 — Integration and UI Polish
- Finish gesture HUD and settings.
- Add camera/audio states and error recovery.
- Add quality presets and performance monitor.

### Phase 8 — Quality Assurance
- Run tests, type-check, and production build.
- Check resource cleanup and repeated camera/file changes.
- Write README and manual verification checklist.

## 16. Required Deliverables

Deliver:
1. Complete React + TypeScript application.
2. Working webcam lifecycle.
3. Real MediaPipe hand tracking.
4. Functional gesture recognition.
5. Functional local music player.
6. Real Web Audio analysis.
7. Four functioning visualizer modes, with Particle Sphere prioritized.
8. Real gesture-to-visual interaction.
9. Professional UI and responsive desktop layout.
10. Error handling and privacy-preserving behavior.
11. Unit tests for gesture/audio utilities.
12. README with setup, usage, model asset instructions, and manual testing checklist.
13. Successful production build.

Do not leave fake buttons, inert controls, static placeholder visualizers, hardcoded fake FPS, or TODOs for core functionality.

## 17. Final Execution Instructions

Begin by inspecting the workspace and reading the PRD. Then implement Phase 1 immediately.

Continue phase by phase without stopping at a plan. If an external model asset cannot be retrieved, make the required manual setup explicit and continue implementing the other modules with a clear model-loading state.

At completion, report:
- What was implemented.
- Commands to install and run.
- Which checks/builds passed.
- What still requires manual webcam/audio verification.
- Any remaining limitations.

**Final quality bar:** AURA must feel like a small professional creative application. It must genuinely combine live audio analysis and webcam hand gestures to control real-time visualizations, while remaining maintainable and reasonably lightweight on a laptop.
