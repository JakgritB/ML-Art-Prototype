# Coding Standards (Review Judgement Calls)

Mechanical invariants (`ctx.shadowBlur`, `selfie_multiclass`, ADR numbering, WebKit `<video>` hiding, zero emojis, brand terminology) are enforced deterministically by `npm run check:invariants`. This file covers **judgement calls** for code reviewers.

## 1. Cached Offscreen Layers on 60 FPS Loops

- When a heavy MediaPipe task (`ImageSegmenter`, `PoseLandmarker`) runs on a throttled cadence (e.g. 50–66 ms) inside a 60 FPS `requestAnimationFrame` loop, cache its visual output (`cutoutCanvas`, `blackoutLayerCanvas`) and composite the cached layer on every intermediate frame so stage visuals and `Actor Blackout Mask` never strobe.
- Reuse `ImageData` and offscreen canvases across frames (reallocate only on dimension change) and zero canvas dimensions (`width = 0; height = 0`) on teardown.

## 2. Monotonic Version Guards on Async Hardware Switches

- Every async hardware switch (microphone device change, camera facing flip, MediaPipe `numHands` re-init) must capture a monotonic request counter before `await`.
- If the session aborts or the counter advances while awaiting, immediately `.stop()` / `.close()` the late-arriving resource so it never leaks or overwrites a newer handle.

## 3. ADR Amendments on Real-Hardware Overrides

- Whenever physical-device testing (Windows laptop, iPadOS Safari, projector) overrides an earlier assumption in `docs/research/ipad-safari-5-modes-feasibility.md` or an existing ADR, record a new numbered ADR under `docs/adr/NNNN-*.md` in the same commit.

## 4. Station Overlay Layering & Controls Consistency

- Keep overlay `z-index` tiers consistent across all 5 stations: `z-10` entry `Quick Guide` (so header/bottom chrome remain clickable on idle), `z-20` top/bottom chrome, `z-30` reopened `Quick Guide` overlay, `z-40` `Station Settings` drawer.
- Camera-flip buttons display the active camera label (`กล้องหน้า` / `กล้องหลัง`) visibly at all viewport widths in both `Camera Mode` and `Projector Mode`.

## 5. Audio Feedback Safety

- Microphone analysis graphs connect `source -> analyser` and never route to `audioCtx.destination`.
- Always check `audioCtx.state === 'suspended'` and resume within the user-gesture start flow.

## 6. Test Speed & Isolation Discipline

- Put pure logic, math, state, and transport tests under `src/lib/**/*.test.ts` (Node environment); reserve `src/components/**/*.test.tsx` (`jsdom`) strictly for React component and `StationShell` seams.
- In Playwright E2E, exercise `StationShell` lifecycle behaviors (e.g., pause/resume, display mode, settings) on a lightweight non-vision station such as `/stations/voice` rather than a MediaPipe/WebGL station, so parallel workers stay fast and free of WebGL contention.
- Benchmark before and after any test-runner or bundler config change (same warm state) before keeping it; multi-project pools or extra setup imports can silently regress wall-clock speed.
