# ADR-0002: Voice Hardware AGC, Multi-Hand Budgets, and Throttled Dual-Model Stage Compositing

- **Status:** Accepted
- **Date:** 2026-12-09
- **Context:** Real-hardware validation of Puppydoo Puppa (`#18`–`#23`) on Windows 11 laptops (Realtek/ASUS Microphone Arrays) and iPadOS Safari exposed three tensions with the initial conservative estimates in `docs/research/ipad-safari-5-modes-feasibility.md`.

## Decisions

### 1. Voice Microphone Capture (`autoGainControl: { ideal: true }`, Software Gain `0.3x–20x`)
- **Finding:** On Windows Realtek Microphone Arrays, disabling `autoGainControl` dropped raw RMS by ~8× (`0.005` vs `0.040`), leaving the Voice station unresponsive. Conversely, iPadOS Safari MEMS microphones delivered very low float levels that required software gain above `6.0x`.
- **Decision:** Keep `echoCancellation: { ideal: false }` and `noiseSuppression: { ideal: false }` (preserving claps, shouts, and vocal pitch) while enabling `autoGainControl: { ideal: true }`. Pair this with a `0.3x–20.0x` software `Mic Gain` control and peak-weighted auto-gain calibration (`Calibrate`) targeting a `0.015` gained ambient floor with a `1.4x` noise gate.
- **Invariant Preserved:** The microphone `AudioContext` still connects strictly `source -> analyser` and NEVER connects to `audioCtx.destination`.

### 2. Superpower Multi-Hand Budget (`numHands = 4` default, configurable `2 / 4 / 6`)
- **Finding:** Classroom/stage rehearsals routinely involve two performers or two hands per performer creating simultaneous powers and cross-performer Lightning Arcs (`#22`).
- **Decision:** Default `HandLandmarker` to `numHands = 4` with an in-drawer `2 / 4 / 6 มือ` selector inside `Station Settings` that cleanly closes and recreates the task. Keep `createAdaptivePerformanceGuard` active to step down particle counts and camera resolution if inference slows on older iPads.
- **Projector Default:** Default `Actor Blackout Mask` to `false` on `Superpower` so hand-anchored VFX remain unobstructed on pure `#000000` black (still opt-in via `Station Settings`).

### 3. Zombie Vote Throttled Dual-Model Compositing (`50ms` Pose / `66ms` Segmentation)
- **Finding:** Eye-level stage immersion (`#23`) requires live performer cutouts over the animated Act 1/2/3 backdrop in `Camera Mode` and `Actor Blackout Mask` in `Projector Mode`, alongside `PoseLandmarker` punch/kick combat.
- **Decision:** Run `PoseLandmarker` throttled to `>= 50 ms` and a single lazy `ImageSegmenter` (`selfie_segmenter_landscape`, `outputConfidenceMasks: true`, `mask.close()` in `finally`) throttled to `>= 66 ms`, caching both the `cutoutCanvas` (Camera Mode) and `blackoutLayerCanvas` (Projector Mode) across intermediate 60 FPS frames so neither mode starves the main thread or strobes.
- **Invariant Preserved:** Strict Single-Station Lifecycle (ADR-0001) still disposes every MediaPipe task, offscreen canvas, and `MediaStreamTrack` on exit/switch.

### 4. Camera Defaults & WebKit Hidden-Video Safety
- **Decision:** Default to the front camera (`user`) in both `Camera Mode` and `Projector Mode` with a visible `กล้องหน้า` / `กล้องหลัง` toggle button on every station. Keep hidden inference `<video>` elements inside the viewport behind the stage (`HIDDEN_CAMERA_VIDEO_CLASS`) so iPadOS Safari never pauses hardware video decoding.
