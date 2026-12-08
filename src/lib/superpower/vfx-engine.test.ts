import { describe, expect, it } from 'vitest';
import type { GestureClassificationFrame } from './gesture-classifier';
import {
  computeCoverDrawRect,
  createAdaptivePerformanceGuard,
  createSuperpowerVfxEngine,
  projectNormalizedPoint,
} from './vfx-engine';

function createSeededRandom(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeFrame(
  overrides: Partial<GestureClassificationFrame> = {}
): GestureClassificationFrame {
  return {
    rawGesture: 'none',
    activeGesture: 'none',
    gestureChanged: false,
    burstTriggered: false,
    burstOrigin: null,
    burstChargeLevel: 0,
    chargeLevel: 0,
    primaryPalm: null,
    secondaryPalm: null,
    indexTip: null,
    handDistance: null,
    handCount: 0,
    events: [],
    timestampMs: 0,
    ...overrides,
  };
}

describe('Superpower VFX Simulation Engine — Hardware Sensor Seam', () => {
  it('computes aspect-preserving cover draw rects and projects normalized coordinates with optional horizontal mirror', () => {
    // 640x480 (4:3) video covering a 1280x720 (16:9) stage -> matches width 1280, height 960 centered vertically
    const rect = computeCoverDrawRect(640, 480, 1280, 720);
    expect(rect).toEqual({ x: 0, y: -120, width: 1280, height: 960 });

    const unmirrored = projectNormalizedPoint({ x: 0.25, y: 0.5 }, rect, false);
    expect(unmirrored).toEqual({ x: 320, y: 360 });

    const mirrored = projectNormalizedPoint({ x: 0.25, y: 0.5 }, rect, true);
    expect(mirrored).toEqual({ x: 960, y: 360 });
  });

  it('smoothly interpolates hand motion across 60 FPS frames, grows Energy Orb on open-palm, and draws fading Light Trail ribbon on index-point', () => {
    const engine = createSuperpowerVfxEngine({ random: createSeededRandom(7) });
    const viewport = {
      width: 1000,
      height: 600,
      drawRect: { x: 0, y: 0, width: 1000, height: 600 },
      mirror: false,
    };

    // Enter open-palm at (200, 300)
    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'open-palm',
        activeGesture: 'open-palm',
        primaryPalm: { x: 0.2, y: 0.5 },
        handCount: 1,
        timestampMs: 150,
      }),
      viewport
    );
    engine.step(16, viewport.width, viewport.height);

    const initialState = engine.getState();
    // First appearance snaps directly without flying from (0,0)
    expect(initialState.primaryPalm).toEqual({ x: 200, y: 300 });
    expect(initialState.orb.intensity).toBeGreaterThan(0);

    // Move target palm abruptly to (600, 300) — one 16 ms render frame interpolates partway, not instantaneously jumping
    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'open-palm',
        activeGesture: 'open-palm',
        primaryPalm: { x: 0.6, y: 0.5 },
        handCount: 1,
        timestampMs: 200,
      }),
      viewport
    );
    engine.step(16, viewport.width, viewport.height);
    const midState = engine.getState();
    expect(midState.primaryPalm!.x).toBeGreaterThan(200);
    expect(midState.primaryPalm!.x).toBeLessThan(600);
    expect(midState.orb.rotation).toBeGreaterThan(initialState.orb.rotation);

    // After several more 16 ms steps, orb approaches target & spawns orbiting particles
    for (let i = 0; i < 20; i += 1) {
      engine.step(16, viewport.width, viewport.height);
    }
    const settled = engine.getState();
    expect(settled.primaryPalm!.x).toBeGreaterThan(560);
    expect(settled.orb.intensity).toBeGreaterThan(0.8);
    expect(settled.particles.length).toBeGreaterThan(0);

    // Switch to index-point and sweep across the screen -> builds ribbon trail + fading sparks
    const tipPositions = [
      { x: 0.2, y: 0.4 },
      { x: 0.35, y: 0.35 },
      { x: 0.5, y: 0.3 },
      { x: 0.65, y: 0.35 },
    ];
    tipPositions.forEach((tip, idx) => {
      engine.applyGestureFrame(
        makeFrame({
          rawGesture: 'index-point',
          activeGesture: 'index-point',
          primaryPalm: { x: tip.x, y: tip.y + 0.1 },
          indexTip: tip,
          handCount: 1,
          timestampMs: 600 + idx * 40,
        }),
        viewport
      );
      engine.step(16, viewport.width, viewport.height);
      engine.step(16, viewport.width, viewport.height);
    });

    const trailState = engine.getState();
    expect(trailState.trail.length).toBeGreaterThanOrEqual(4);
    expect(trailState.particles.some((p) => p.kind === 'trail-spark')).toBe(true);

    // Leave index-point -> trail naturally ages out to empty over ~1 second
    engine.applyGestureFrame(makeFrame({ activeGesture: 'none', timestampMs: 800 }), viewport);
    for (let i = 0; i < 70; i += 1) {
      engine.step(16, viewport.width, viewport.height);
    }
    expect(engine.getState().trail.length).toBe(0);
    expect(engine.getState().orb.intensity).toBe(0);
  });

  it('pulls inward charging vortex particles during fist-charge and erupts full-screen expanding Shockwave Burst on fist-burst release', () => {
    const engine = createSuperpowerVfxEngine({ random: createSeededRandom(99) });
    const viewport = {
      width: 1000,
      height: 600,
      drawRect: { x: 0, y: 0, width: 1000, height: 600 },
      mirror: false,
    };

    // Hold fist-charge at center (500, 300)
    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'fist-charge',
        activeGesture: 'fist-charge',
        chargeLevel: 0.85,
        primaryPalm: { x: 0.5, y: 0.5 },
        handCount: 1,
        timestampMs: 500,
      }),
      viewport
    );
    for (let i = 0; i < 12; i += 1) {
      engine.step(16, viewport.width, viewport.height);
    }

    const charging = engine.getState();
    expect(charging.charge.intensity).toBeGreaterThan(0.5);
    expect(charging.charge.chargeLevel).toBeCloseTo(0.85, 2);
    const vortexParticles = charging.particles.filter(
      (p) => p.kind === 'charge-vortex'
    );
    expect(vortexParticles.length).toBeGreaterThan(0);

    // Every newly spawned charge-vortex particle has velocity directed inward toward the palm center (500, 300)
    const inwardCount = vortexParticles.filter((p) => {
      const toCenterX = 500 - p.x;
      const toCenterY = 300 - p.y;
      return toCenterX * p.vx + toCenterY * p.vy > 0;
    }).length;
    expect(inwardCount).toBe(vortexParticles.length);

    // Release fist -> triggers fist-burst!
    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'open-palm',
        activeGesture: 'open-palm',
        burstTriggered: true,
        burstOrigin: { x: 0.5, y: 0.5 },
        burstChargeLevel: 0.9,
        primaryPalm: { x: 0.5, y: 0.5 },
        handCount: 1,
        timestampMs: 700,
      }),
      viewport
    );
    engine.step(16, viewport.width, viewport.height);

    const erupted = engine.getState();
    expect(erupted.shockwaves.length).toBeGreaterThanOrEqual(2);
    expect(erupted.shockwaves[0].maxRadius).toBeGreaterThan(800); // Full-screen reach across 1000x600 viewport
    expect(erupted.screenFlash).toBeGreaterThan(0.3);
    expect(erupted.burstHighlightMs).toBeGreaterThan(0);
    expect(erupted.particles.some((p) => p.kind === 'burst-spark')).toBe(true);

    const radiusBefore = erupted.shockwaves[0].radius;
    engine.step(80, viewport.width, viewport.height);
    const expanded = engine.getState();
    expect(expanded.shockwaves[0].radius).toBeGreaterThan(radiusBefore);
    expect(expanded.screenFlash).toBeLessThan(erupted.screenFlash);

    // After ~1.2 seconds, shockwaves and flash have completed and cleaned up
    for (let i = 0; i < 80; i += 1) {
      engine.step(16, viewport.width, viewport.height);
    }
    const settled = engine.getState();
    expect(settled.shockwaves.length).toBe(0);
    expect(settled.screenFlash).toBe(0);
  });

  it('generates crackling Lightning Arc bolts stretching between two palms and steps down quality under sustained slow frames', () => {
    const engine = createSuperpowerVfxEngine({ random: createSeededRandom(123) });
    const viewport = {
      width: 1000,
      height: 600,
      drawRect: { x: 0, y: 0, width: 1000, height: 600 },
      mirror: false,
    };

    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'two-hand-arc',
        activeGesture: 'two-hand-arc',
        primaryPalm: { x: 0.25, y: 0.5 },
        secondaryPalm: { x: 0.75, y: 0.5 },
        handDistance: 0.5,
        handCount: 2,
        timestampMs: 200,
      }),
      viewport
    );
    engine.step(16, viewport.width, viewport.height);
    engine.step(48, viewport.width, viewport.height);

    const arcState = engine.getState();
    expect(arcState.lightningBolts.length).toBeGreaterThanOrEqual(2);
    const primaryBolt = arcState.lightningBolts[0];
    expect(primaryBolt.points.length).toBeGreaterThanOrEqual(7);
    expect(primaryBolt.points[0].x).toBeCloseTo(250, 0);
    expect(primaryBolt.points[primaryBolt.points.length - 1].x).toBeCloseTo(750, 0);
    expect(arcState.particles.some((p) => p.kind === 'arc-spark')).toBe(true);

    // Stretching hands further apart stretches the bolt endpoints too
    engine.applyGestureFrame(
      makeFrame({
        rawGesture: 'two-hand-arc',
        activeGesture: 'two-hand-arc',
        primaryPalm: { x: 0.15, y: 0.5 },
        secondaryPalm: { x: 0.85, y: 0.5 },
        handDistance: 0.7,
        handCount: 2,
        timestampMs: 320,
      }),
      viewport
    );
    for (let i = 0; i < 20; i += 1) {
      engine.step(16, viewport.width, viewport.height);
    }
    const stretchedBolt = engine.getState().lightningBolts[0];
    const stretchedSpan =
      stretchedBolt.points[stretchedBolt.points.length - 1].x -
      stretchedBolt.points[0].x;
    expect(stretchedSpan).toBeGreaterThan(620);

    // Leaving two-hand-arc clears lightning bolts
    engine.applyGestureFrame(makeFrame({ activeGesture: 'none', timestampMs: 500 }), viewport);
    engine.step(16, viewport.width, viewport.height);
    expect(engine.getState().lightningBolts.length).toBe(0);

    // Adaptive performance guard steps down resolution and particle budget on sustained slow frames
    const guard = createAdaptivePerformanceGuard();
    expect(guard.getProfile()).toMatchObject({
      tier: 'high',
      cameraWidth: 640,
      cameraHeight: 480,
      maxParticles: 160,
    });

    // Brief occasional slow frame should NOT step down
    expect(guard.recordSample(60).steppedDown).toBe(false);
    expect(guard.recordSample(18).steppedDown).toBe(false);

    // Sustained slow frames trigger step-down to medium (480x360)
    let steppedToMedium = false;
    for (let i = 0; i < 8; i += 1) {
      if (guard.recordSample(55).steppedDown) {
        steppedToMedium = true;
      }
    }
    expect(steppedToMedium).toBe(true);
    expect(guard.getProfile()).toMatchObject({
      tier: 'medium',
      cameraWidth: 480,
      cameraHeight: 360,
      maxParticles: 90,
    });

    // Further sustained slow frames step down to low (320x240)
    let steppedToLow = false;
    for (let i = 0; i < 8; i += 1) {
      if (guard.recordSample(62).steppedDown) {
        steppedToLow = true;
      }
    }
    expect(steppedToLow).toBe(true);
    expect(guard.getProfile()).toMatchObject({
      tier: 'low',
      cameraWidth: 320,
      cameraHeight: 240,
      maxParticles: 50,
    });

    // Respects engine maxParticles cap immediately
    engine.setMaxParticles(50);
    expect(engine.getState().particles.length).toBeLessThanOrEqual(50);
  });
});
