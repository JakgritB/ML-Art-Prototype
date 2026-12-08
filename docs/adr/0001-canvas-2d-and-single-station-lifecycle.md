---
status: accepted
---

# Use Canvas 2D, a 2D Articulated Puppet, and a Strict Single-Station Lifecycle

All five Stations render with Canvas 2D (no 3D engine in v1, so Avatar uses a 2D articulated puppet instead of 3D VRM) and run under a strict single-Station lifecycle that lazily loads each Station on entry and immediately destroys all camera/microphone tracks, MediaPipe tasks, per-frame masks, and WebGL contexts on exit.

## Considered Options

- **3D VRM Avatar (`@pixiv/three-vrm` + KalidoKit) with preloaded Stations**: Rejected because KalidoKit is officially deprecated (and built for legacy MediaPipe), while running MediaPipe WebGL2 alongside Three.js WebGL2 on iPad Safari risks hitting WebKit's ~8–16 active WebGL context limit and `WebContent` RAM ceiling (OOM tab reloads).
- **Phaser 3 for Zombie Vote**: Rejected because adding a ~1.2 MB game framework and extra WebGL context is unnecessary for a 60–90 second showcase prototype.

## Consequences

- Switching Stations incurs a brief load step rather than instant switching, in exchange for reliable stability on unknown iPad models.
- 3D VRM remains a future phase-2 option behind the same pose-tracking interface once iPad hardware performance is verified.
