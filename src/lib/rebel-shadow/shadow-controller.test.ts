import { describe, expect, it, vi } from 'vitest';
import type { ConfidenceMaskFrame } from '@/lib/vision/mediapipe';
import type { CloseableBitmapLike } from './ring-buffer';
import {
  createRebelShadowController,
  measurePerformerMask,
  resolveShadowRenderPlan,
} from './shadow-controller';

interface FakeBitmap extends CloseableBitmapLike {
  readonly id: string;
  readonly close: ReturnType<typeof vi.fn<() => void>>;
}

function makeBitmap(id: string): FakeBitmap {
  return { id, width: 480, height: 270, close: vi.fn<() => void>() };
}

function makeMaskWithBlob(
  width: number,
  height: number,
  xStart: number,
  xEnd: number,
  yStart: number,
  yEnd: number
): ConfidenceMaskFrame {
  const data = new Float32Array(width * height);
  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = xStart; x <= xEnd; x += 1) {
      data[y * width + x] = 0.95;
    }
  }
  return { width, height, data };
}

describe('RebelShadowController — Hardware Sensor Seam', () => {
  it('measures normalized performer centroid from confidence masks with mirror support', () => {
    // Blob on right side of raw mask: x in [7..9] out of 10 -> centers at pixel 8 -> (8.5 / 10) = 0.85
    const rightBlob = makeMaskWithBlob(10, 10, 7, 9, 2, 7);

    const unmirrored = measurePerformerMask(rightBlob, { mirror: false });
    expect(unmirrored.detected).toBe(true);
    expect(unmirrored.centroidX).toBeCloseTo(0.85, 2);
    expect(unmirrored.centroidY).toBeCloseTo(0.5, 2);

    const mirrored = measurePerformerMask(rightBlob, { mirror: true });
    expect(mirrored.detected).toBe(true);
    expect(mirrored.centroidX).toBeCloseTo(0.15, 2);

    const empty = { width: 10, height: 10, data: new Float32Array(100) };
    expect(measurePerformerMask(empty).detected).toBe(false);
  });

  it('in Opposite behavior, mirrors horizontal X position (moves left as performer moves right) and flips horizontal facing', () => {
    const controller = createRebelShadowController<FakeBitmap>({
      initialBehavior: 'opposite',
    });

    const step1 = controller.evaluateFrame({
      nowMs: 100,
      performerCentroidX: 0.65,
      performerCentroidY: 0.5,
      performerDetected: true,
    });
    const step2 = controller.evaluateFrame({
      nowMs: 150,
      performerCentroidX: 0.8,
      performerCentroidY: 0.5,
      performerDetected: true,
    });
    const stepLeft = controller.evaluateFrame({
      nowMs: 200,
      performerCentroidX: 0.25,
      performerCentroidY: 0.5,
      performerDetected: true,
    });

    expect(step1.source).toBe('live');
    expect(step1.flipHorizontal).toBe(true);
    expect(step1.shadowCentroidX).toBeCloseTo(0.35, 5);

    // Moving performer right (0.65 -> 0.80) moves Rebel Shadow left (0.35 -> 0.20)
    expect(step2.flipHorizontal).toBe(true);
    expect(step2.shadowCentroidX).toBeCloseTo(0.2, 5);
    expect(step2.shadowCentroidX).toBeLessThan(step1.shadowCentroidX);

    // Moving performer left (0.25) puts Rebel Shadow on right (0.75)
    expect(stepLeft.shadowCentroidX).toBeCloseTo(0.75, 5);
    expect(stepLeft.flipHorizontal).toBe(true);
  });

  it('in Delayed Rebel behavior, replays ~1.5-2.0s delayed frames from the ring buffer and closes all bitmaps on overflow, switch, or teardown', () => {
    const controller = createRebelShadowController<FakeBitmap>({
      initialBehavior: 'delayed-rebel',
      maxBufferedFrames: 3,
      targetDelayMs: 1600,
      minSampleIntervalMs: 0,
    });

    const f1 = makeBitmap('f1');
    const f2 = makeBitmap('f2');
    const f3 = makeBitmap('f3');
    const f4 = makeBitmap('f4');

    controller.recordBufferedFrame({ bitmap: f1, timestampMs: 0, centroidX: 0.2 });
    controller.recordBufferedFrame({ bitmap: f2, timestampMs: 800, centroidX: 0.5 });
    controller.recordBufferedFrame({ bitmap: f3, timestampMs: 1600, centroidX: 0.8 });

    // At t = 1600ms, target is 0ms -> plays f1 (at x = 0.2 while performer is now at x = 0.8)
    const playback1 = controller.evaluateFrame({
      nowMs: 1600,
      performerCentroidX: 0.8,
      performerDetected: true,
    });
    expect(playback1.source).toBe('delayed');
    expect(playback1.bitmap?.id).toBe('f1');
    expect(playback1.shadowCentroidX).toBeCloseTo(0.2, 5);
    expect(playback1.delaySatisfied).toBe(true);
    expect(playback1.actualDelayMs).toBe(1600);
    expect(playback1.flipHorizontal).toBe(false);

    // Recording f4 overflows capacity (3) -> f1 is immediately closed!
    controller.recordBufferedFrame({ bitmap: f4, timestampMs: 2400, centroidX: 0.85 });
    expect(f1.close).toHaveBeenCalledTimes(1);
    expect(f2.close).not.toHaveBeenCalled();

    // At t = 2500ms, target is 900ms -> plays f2 (t = 800ms)
    const playback2 = controller.evaluateFrame({
      nowMs: 2500,
      performerCentroidX: 0.85,
      performerDetected: true,
    });
    expect(playback2.bitmap?.id).toBe('f2');
    expect(playback2.shadowCentroidX).toBeCloseTo(0.5, 5);

    // Switching behavior away from delayed-rebel immediately releases remaining buffered frames
    controller.setBehavior('opposite');
    expect(f2.close).toHaveBeenCalledTimes(1);
    expect(f3.close).toHaveBeenCalledTimes(1);
    expect(f4.close).toHaveBeenCalledTimes(1);
    expect(controller.getState().bufferedFrames).toBe(0);

    // Late async frame arriving after switching away is immediately closed
    const late = makeBitmap('late');
    controller.recordBufferedFrame({ bitmap: late, timestampMs: 2600, centroidX: 0.5 });
    expect(late.close).toHaveBeenCalledTimes(1);
  });

  it('in Freeze & Drift behavior, locks shadow in place or smoothly drifts away as time elapses and disposes frozen snapshots on replace, unfreeze, and close', () => {
    const controller = createRebelShadowController<FakeBitmap>({
      initialBehavior: 'freeze-drift',
      initialFreezeDriftMode: 'lock',
      driftSpeedPerSec: 0.1,
      maxDriftX: 0.35,
    });

    // Unfrozen -> follows live pose ready to capture
    const livePreview = controller.evaluateFrame({
      nowMs: 1000,
      performerCentroidX: 0.4,
      performerDetected: true,
    });
    expect(livePreview.source).toBe('live');
    expect(livePreview.isFrozen).toBe(false);

    // Freeze in 'lock' mode at x = 0.4
    const snap1 = makeBitmap('snap-1');
    expect(
      controller.freeze({ bitmap: snap1, timestampMs: 1000, centroidX: 0.4 }, 1000)
    ).toBe(true);

    // Performer walks away to x = 0.8 -> locked shadow stays pinned at x = 0.4
    const locked = controller.evaluateFrame({
      nowMs: 3000,
      performerCentroidX: 0.8,
      performerDetected: true,
    });
    expect(locked.source).toBe('frozen');
    expect(locked.isFrozen).toBe(true);
    expect(locked.bitmap?.id).toBe('snap-1');
    expect(locked.shadowCentroidX).toBeCloseTo(0.4, 5);
    expect(locked.offsetXNormalized).toBeCloseTo(0, 5);

    // Switch to 'drift' mode -> shadow drifts smoothly LEFT (away from performer who walked right to 0.8)
    controller.setFreezeDriftMode('drift');
    const driftingEarly = controller.evaluateFrame({
      nowMs: 2000, // 1s elapsed -> 0.1 drift left
      performerCentroidX: 0.8,
      performerDetected: true,
    });
    const driftingLater = controller.evaluateFrame({
      nowMs: 3000, // 2s elapsed -> 0.2 drift left
      performerCentroidX: 0.8,
      performerDetected: true,
    });

    expect(driftingEarly.source).toBe('frozen');
    expect(driftingEarly.shadowCentroidX).toBeCloseTo(0.3, 5);
    expect(driftingLater.shadowCentroidX).toBeCloseTo(0.2, 5);
    expect(driftingLater.shadowCentroidX).toBeLessThan(driftingEarly.shadowCentroidX);
    expect(driftingLater.offsetYNormalized).toBeLessThan(0);

    // Replacing frozen snapshot immediately closes snap1
    const snap2 = makeBitmap('snap-2');
    controller.freeze({ bitmap: snap2, timestampMs: 3500, centroidX: 0.6 }, 3500);
    expect(snap1.close).toHaveBeenCalledTimes(1);
    expect(snap2.close).not.toHaveBeenCalled();

    // Unfreezing immediately closes snap2
    expect(controller.unfreeze()).toBe(true);
    expect(snap2.close).toHaveBeenCalledTimes(1);
    expect(controller.getState().isFrozen).toBe(false);

    // Freezing again and tearing down via controller.close() closes snap3
    const snap3 = makeBitmap('snap-3');
    controller.freeze({ bitmap: snap3, timestampMs: 4000, centroidX: 0.5 }, 4000);
    controller.close();
    expect(snap3.close).toHaveBeenCalledTimes(1);

    // Freezing after disposal immediately closes incoming bitmap
    const afterClose = makeBitmap('after-close');
    expect(
      controller.freeze({ bitmap: afterClose, timestampMs: 5000, centroidX: 0.5 }, 5000)
    ).toBe(false);
    expect(afterClose.close).toHaveBeenCalledTimes(1);
  });

  it('enforces Projector Mode optical visibility rules: pure black backdrop, Actor Blackout Mask on top, Live Cutout on black, and luminous rim + spotlight halo for Silhouette', () => {
    // 1. iPad Mode + Silhouette: live camera feed, smoky dark figure, no blackout mask
    const ipadSilhouette = resolveShadowRenderPlan({
      displayMode: 'ipad',
      appearance: 'silhouette',
      behavior: 'opposite',
      calibration: { blackoutMaskEnabled: true },
    });
    expect(ipadSilhouette.backdrop).toBe('camera');
    expect(ipadSilhouette.showCameraFeed).toBe(true);
    expect(ipadSilhouette.applyActorBlackoutMask).toBe(false);
    expect(ipadSilhouette.layerOrder).toEqual(['backdrop', 'camera', 'shadow']);
    expect(ipadSilhouette.silhouetteStyle?.rimEnabled).toBe(false);
    expect(ipadSilhouette.silhouetteStyle?.spotlightHaloEnabled).toBe(false);

    // 2. iPad Mode + Live Cutout: live camera feed + performer cutout copy
    const ipadCutout = resolveShadowRenderPlan({
      displayMode: 'ipad',
      appearance: 'live-cutout',
      behavior: 'delayed-rebel',
      calibration: { blackoutMaskEnabled: true },
    });
    expect(ipadCutout.showCameraFeed).toBe(true);
    expect(ipadCutout.applyActorBlackoutMask).toBe(false);
    expect(ipadCutout.silhouetteStyle).toBeNull();

    // 3. Projector Mode + Silhouette: pure #000000 backdrop, NO raw camera, luminous rim + spotlight halo, Actor Blackout Mask LAST
    const projectorSilhouette = resolveShadowRenderPlan({
      displayMode: 'projector',
      appearance: 'silhouette',
      behavior: 'opposite',
      calibration: { blackoutMaskEnabled: true },
    });
    expect(projectorSilhouette.backdrop).toBe('pure-black');
    expect(projectorSilhouette.backdropColor).toBe('#000000');
    expect(projectorSilhouette.showCameraFeed).toBe(false);
    expect(projectorSilhouette.applyActorBlackoutMask).toBe(true);
    expect(projectorSilhouette.layerOrder).toEqual([
      'backdrop',
      'spotlight-halo',
      'shadow',
      'actor-blackout',
    ]);
    expect(projectorSilhouette.silhouetteStyle).not.toBeNull();
    expect(projectorSilhouette.silhouetteStyle?.rimEnabled).toBe(true);
    expect(projectorSilhouette.silhouetteStyle?.rimWidthPx).toBeGreaterThan(0);
    expect(projectorSilhouette.silhouetteStyle?.spotlightHaloEnabled).toBe(true);

    // 4. Projector Mode + Live Cutout: pure #000000 backdrop, Live Cutout projected on black, Actor Blackout Mask covers performer
    const projectorCutout = resolveShadowRenderPlan({
      displayMode: 'projector',
      appearance: 'live-cutout',
      behavior: 'freeze-drift',
      calibration: { blackoutMaskEnabled: true },
    });
    expect(projectorCutout.backdrop).toBe('pure-black');
    expect(projectorCutout.backdropColor).toBe('#000000');
    expect(projectorCutout.showCameraFeed).toBe(false);
    expect(projectorCutout.applyActorBlackoutMask).toBe(true);
    expect(projectorCutout.silhouetteStyle).toBeNull();
    expect(projectorCutout.layerOrder).toEqual([
      'backdrop',
      'shadow',
      'actor-blackout',
    ]);

    // 5. Projector Mode with Actor Blackout Mask toggled off omits actor-blackout layer
    const projectorNoBlackout = resolveShadowRenderPlan({
      displayMode: 'projector',
      appearance: 'silhouette',
      behavior: 'opposite',
      calibration: { blackoutMaskEnabled: false },
    });
    expect(projectorNoBlackout.applyActorBlackoutMask).toBe(false);
    expect(projectorNoBlackout.layerOrder).not.toContain('actor-blackout');
    expect(projectorNoBlackout.silhouetteStyle?.rimEnabled).toBe(true);
  });
});
