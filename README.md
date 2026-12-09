<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Puppydoo Puppa — Interactive stage technology prototype with five real-time performing arts Stations, Camera Mode, and Projector Mode with Actor Blackout Mask">
</p>

**Puppydoo Puppa** is an interactive web prototype that lets performing arts students explore stage technologies on an iPad or project them onto a live stage — directly in the browser using on-device computer vision, Web Audio analysis, and live audience QR voting.

---

## Five Interactive Stations

<p align="center">
  <img src="./assets/readme/stations-showcase.svg" width="100%" alt="Overview of the five Puppydoo Puppa Stations: Zombie Vote, Superpower, Voice, Rebel Shadow, and Avatar">
</p>

Each **Station** is a self-contained experience that opens with a minimal **Quick Guide** overlay and runs on a unified shell with camera-flip controls, **Station Settings**, and one-tap **Display Mode** switching.

| Station | Route | Input & Mechanism | Stage Capabilities |
| --- | --- | --- | --- |
| **Zombie Vote** | `/stations/zombie-vote` | Room QR code (`/vote/[roomCode]`) via Supabase Realtime Broadcast + `PoseLandmarker` motion combat + `ImageSegmenter` | 3-act interactive story where audience **Voters** steer routes, mid-act skills, and endings during timed **Decision Windows**; includes a built-in offline vote simulator for solo or no-network demos. |
| **Superpower** | `/stations/superpower` | Multi-hand `HandLandmarker` (default 4 hands; configurable 2 / 4 / 6 in **Station Settings**) | Automatic **Gesture**-triggered VFX without mode buttons: open palm energy orb, index-finger light trail, fist charge & shockwave release, and two-hand / cross-performer lightning arcs. |
| **Voice** | `/stations/voice` | Live Web Audio API signal analysis with hardware AGC and room-noise calibration (`0.3x`–`20x` software gain) | Whispers spawn firefly particles, vocal pitch bends aurora ribbons, shouts trigger shockwave bursts, and claps fire sparks — routed strictly `source -> analyser` (never to speakers). |
| **Rebel Shadow** | `/stations/rebel-shadow` | `ImageSegmenter` (`selfie_segmenter_landscape`) + ring-buffer replay | Contrary stage double with 2 **Shadow Appearances** (*Silhouette* with luminous rim or *Live Cutout*) and 3 **Shadow Behaviors** (*Opposite*, *Delayed Rebel*, *Freeze & Drift*). |
| **Avatar** | `/stations/avatar` | Real-time `PoseLandmarker` retargeting onto a 2D articulated puppet | Live performer-driven virtual character with 3 visual styles (*Cyber*, *Puppet*, *Mascot*) plus **Projector Mode** position and scale controls to stand beside the live actor. |

---

## Camera Mode & Projector Mode

<p align="center">
  <img src="./assets/readme/display-modes.svg" width="100%" alt="Comparison of Camera Mode for handheld iPad rehearsal with live camera and touch controls versus Projector Mode with a pure #000000 black stage canvas, auto-hiding controls, and Actor Blackout Mask">
</p>

Most browser vision demos only look right on a laptop webcam. Puppydoo Puppa is built around two distinct **Display Modes** in every Station:

- **Camera Mode** — Handheld rehearsal on an iPad or laptop, displaying the live camera feed alongside interactive effects, front/rear camera toggle, and touch controls.
- **Projector Mode** — Live stage projection from a computer connected to a projector. Renders only intended visuals over a pure `#000000` black backdrop, auto-hides interface chrome after 5 seconds (restorable by tap or pressing `H`), and supports an **Actor Blackout Mask** that covers the live performer's body in pure black so projected light does not shine onto or wash out the real actor.

---

## How It Works

<p align="center">
  <img src="./assets/readme/architecture.svg" width="100%" alt="Puppydoo Puppa Single-Station Lifecycle diagram showing live camera, microphone, and audience QR inputs feeding one lazily loaded Canvas 2D Station engine with strict exit teardown">
</p>

Browser tabs on iPadOS Safari hit WebKit's active WebGL context limits and memory ceilings quickly when multiple ML models or 3D engines stay resident. Puppydoo Puppa avoids tab reloads through two core architectural choices:

1. **Canvas 2D + Cached Offscreen Layers** — All five Stations render with Canvas 2D (no 3D engine in v1). Throttled MediaPipe tasks (`50 ms` pose / `66 ms` segmentation) write into reused offscreen canvases so the 60 FPS render loop never strobes or allocates per frame.
2. **Strict Single-Station Lifecycle** — Only one Station loads at a time. Leaving or switching a Station immediately stops every `MediaStreamTrack`, closes MediaPipe tasks and per-frame confidence masks, and clears offscreen canvas memory.

---

## Quick Start

### Prerequisites

- **Node.js 22+** (matches CI) and `npm`
- A device with a camera and/or microphone (HTTPS or `localhost` is required by browsers for media permissions)

### 1. Install and run locally

```bash
git clone https://github.com/JakgritB/ML-Art-Prototype.git
cd ML-Art-Prototype
npm install
npm run dev
```

Open `http://localhost:3000` in your browser to launch the Station hub.

All five Stations work immediately without external API keys — **Zombie Vote** automatically runs in its built-in Offline/Demo mode with on-screen simulated voting controls whenever Supabase credentials are omitted.

### 2. Enable live multi-phone audience voting (optional)

To let real audience members join a **Zombie Vote** **Room** by scanning the **Host Screen** QR code:

1. Create a free [Supabase](https://supabase.com/dashboard) project (Realtime Broadcast requires no tables or SQL).
2. Copy `.env.example` to `.env.local` and fill in your project URL and public publishable/anon key:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-key
```

3. Restart `npm run dev` (or add the same two variables in Vercel Project Settings for Production and Preview deployments).

---

## Pre-Show Hardware Check & Verification

Before a classroom session or stage rehearsal, open `/ipad-check` on the target iPad or projector computer to test camera access, live microphone level metering, MediaPipe readiness, and Supabase Realtime ping in one view.

### Development & CI commands

```bash
npm run check:invariants   # Enforces ADR & GLOSSARY mechanical rules (<100 ms)
npm run typecheck          # TypeScript check (tsc --noEmit)
npm test                   # Unit & component tests (Vitest)
npm run test:e2e           # End-to-end browser flows (Playwright)
npm run build              # Production Next.js build
```

---

## Stack, Limits & Architecture Docs

- **Framework & Runtime:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **On-Device ML & Audio:** `@mediapipe/tasks-vision` (`HandLandmarker`, `PoseLandmarker`, `ImageSegmenter`), Web Audio API
- **Audience Realtime:** `@supabase/supabase-js` (Realtime Broadcast) + `qrcode`
- **Known Scope Limits:**
  - **Avatar** uses a 2D articulated puppet rig rather than 3D VRM in v1 to stay within iPadOS Safari WebGL/RAM budgets.
  - Live audience QR voting requires network access to Supabase Realtime; without credentials or network, **Zombie Vote** falls back cleanly to local simulated votes.
  - Station UI copy and **Quick Guide** labels inside the app are authored in Thai for performing arts classroom use.

### Further Reading

- [`GLOSSARY.md`](./GLOSSARY.md) — Canonical domain vocabulary for Stations, Display Modes, and controls
- [`CODING_STANDARDS.md`](./CODING_STANDARDS.md) — Review judgement calls for 60 FPS offscreen caching, async hardware guards, and audio safety
- [`docs/adr/0001-canvas-2d-and-single-station-lifecycle.md`](./docs/adr/0001-canvas-2d-and-single-station-lifecycle.md) — Why Canvas 2D and strict single-Station teardown
- [`docs/adr/0002-supabase-realtime-broadcast-for-audience-voting.md`](./docs/adr/0002-supabase-realtime-broadcast-for-audience-voting.md) — Audience QR voting transport choice
- [`docs/adr/0003-voice-agc-and-multi-model-stage-budgets.md`](./docs/adr/0003-voice-agc-and-multi-model-stage-budgets.md) — Hardware AGC, multi-hand budgets, and dual-model compositing findings
- [`docs/research/ipad-safari-5-modes-feasibility.md`](./docs/research/ipad-safari-5-modes-feasibility.md) — iPadOS Safari performance and WebKit feasibility research

---

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>
