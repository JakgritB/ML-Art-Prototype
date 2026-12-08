import { describe, expect, it, vi } from 'vitest';
import {
  STABILITY_DURATION_OPTIONS_SEC,
  createFpsTracker,
  createMaskStabilityTracker,
  formatDurationClock,
  inspectDeviceCapabilities,
} from './ipad-diagnostics';

describe('iPad Diagnostics Helpers — Hardware Sensor Seam', () => {
  it('inspects HTTPS, getUserMedia, WebGL2 (losing test context immediately), Web Audio float API, audioSession, and OffscreenCanvas', () => {
    const loseContext = vi.fn();
    const fakeCanvas = {
      getContext: vi.fn((kind: string) =>
        kind === 'webgl2'
          ? {
              getExtension: vi.fn((ext: string) =>
                ext === 'WEBGL_lose_context' ? { loseContext } : null
              ),
            }
          : null
      ),
    };

    const report = inspectDeviceCapabilities({
      isSecureContext: true,
      hasGetUserMedia: true,
      createCanvas: () => fakeCanvas,
      hasFloatTimeDomainData: true,
      hasAudioSession: true,
      hasOffscreenCanvas: true,
      devicePixelRatio: 2,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)',
    });

    expect(report).toEqual({
      isSecureContext: true,
      hasGetUserMedia: true,
      hasWebGL2: true,
      hasFloatTimeDomainData: true,
      hasAudioSession: true,
      hasOffscreenCanvas: true,
      devicePixelRatio: 2,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)',
    });
    // Must immediately release the probe WebGL2 context to avoid consuming Safari's context budget
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('tracks rolling FPS and average frame duration cleanly', () => {
    const tracker = createFpsTracker(5);
    expect(tracker.getSnapshot()).toEqual({ fps: 0, frameTimeMs: 0 });

    // 25 FPS = 40ms per frame
    tracker.recordFrame(1000);
    tracker.recordFrame(1040);
    tracker.recordFrame(1080);
    const snap = tracker.getSnapshot();
    expect(snap.fps).toBeCloseTo(25, 1);
    expect(snap.frameTimeMs).toBeCloseTo(40, 1);
  });

  it('tracks sustained 5-10 minute ImageSegmenter mask leak stability, closed masks, and clock formatting', () => {
    expect(STABILITY_DURATION_OPTIONS_SEC).toEqual([300, 600]);
    expect(formatDurationClock(0)).toBe('00:00');
    expect(formatDurationClock(65)).toBe('01:05');
    expect(formatDurationClock(300)).toBe('05:00');
    expect(formatDurationClock(600)).toBe('10:00');

    const stability = createMaskStabilityTracker({
      targetDurationSec: 300,
      startedAtMs: 1000,
    });

    stability.recordFrame({ nowMs: 1050, masksClosed: 2 });
    stability.recordFrame({ nowMs: 1100, masksClosed: 2 });

    const mid = stability.getSnapshot(151000); // 150s elapsed
    expect(mid.elapsedSec).toBe(150);
    expect(mid.targetDurationSec).toBe(300);
    expect(mid.progressPercent).toBe(50);
    expect(mid.completed).toBe(false);
    expect(mid.framesProcessed).toBe(2);
    expect(mid.masksClosed).toBe(4);
    expect(mid.unclosedMasks).toBe(0);

    const done = stability.getSnapshot(301000); // 300s elapsed
    expect(done.completed).toBe(true);
    expect(done.progressPercent).toBe(100);
  });
});
