import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DELAY_MS,
  DEFAULT_RING_BUFFER_CAPACITY,
  RING_BUFFER_MAX_HEIGHT,
  RING_BUFFER_MAX_WIDTH,
  computeDownscaledDimensions,
  createShadowFrameRingBuffer,
  type CloseableBitmapLike,
} from './ring-buffer';

interface FakeBitmap extends CloseableBitmapLike {
  readonly id: number;
  readonly close: ReturnType<typeof vi.fn<() => void>>;
}

function createFakeBitmap(id: number, width = 480, height = 270): FakeBitmap {
  return {
    id,
    width,
    height,
    close: vi.fn<() => void>(),
  };
}

describe('ShadowFrameRingBuffer — Hardware Sensor Seam', () => {
  it('downscales source frames to at most 480x270 while preserving aspect ratio and never upscaling', () => {
    expect(RING_BUFFER_MAX_WIDTH).toBe(480);
    expect(RING_BUFFER_MAX_HEIGHT).toBe(270);

    expect(computeDownscaledDimensions(1280, 720)).toEqual({
      width: 480,
      height: 270,
    });
    expect(computeDownscaledDimensions(640, 480)).toEqual({
      width: 360,
      height: 270,
    });
    expect(computeDownscaledDimensions(320, 180)).toEqual({
      width: 320,
      height: 180,
    });
    expect(computeDownscaledDimensions(1920, 1080)).toEqual({
      width: 480,
      height: 270,
    });
    // Portrait input stays bounded within 270 height
    const portrait = computeDownscaledDimensions(720, 1280);
    expect(portrait.width).toBeLessThanOrEqual(480);
    expect(portrait.height).toBeLessThanOrEqual(270);
    expect(portrait).toEqual({ width: 152, height: 270 });
  });

  it('evicts oldest frames when full, calls bitmap.close() on every overwritten frame, and replays the target ~1.5-2.0s delayed frame', () => {
    expect(DEFAULT_RING_BUFFER_CAPACITY).toBe(45);
    expect(DEFAULT_DELAY_MS).toBeGreaterThanOrEqual(1500);
    expect(DEFAULT_DELAY_MS).toBeLessThanOrEqual(2000);

    const buffer = createShadowFrameRingBuffer<FakeBitmap>({
      maxFrames: 4,
      targetDelayMs: 1500,
      minSampleIntervalMs: 0,
    });

    const bitmaps = [1, 2, 3, 4, 5, 6].map((id) => createFakeBitmap(id));

    // Push 4 frames: t = 0, 500, 1000, 1500 (fills capacity without eviction)
    for (let i = 0; i < 4; i += 1) {
      const res = buffer.push({
        bitmap: bitmaps[i],
        timestampMs: i * 500,
        centroidX: 0.2 + i * 0.1,
      });
      expect(res.stored).toBe(true);
      expect(res.evicted).toBe(false);
    }
    expect(buffer.size()).toBe(4);
    expect(bitmaps[0].close).not.toHaveBeenCalled();

    // At t = 1500 with 1500ms delay -> returns t = 0 frame (#1)
    const lookupAt1500 = buffer.getDelayedFrame(1500);
    expect(lookupAt1500?.frame.bitmap.id).toBe(1);
    expect(lookupAt1500?.delaySatisfied).toBe(true);
    expect(lookupAt1500?.actualDelayMs).toBe(1500);

    // Push frame #5 (t = 2000) -> MUST evict & close frame #1
    const push5 = buffer.push({
      bitmap: bitmaps[4],
      timestampMs: 2000,
      centroidX: 0.7,
    });
    expect(push5.evicted).toBe(true);
    expect(buffer.size()).toBe(4);
    expect(bitmaps[0].close).toHaveBeenCalledTimes(1);
    expect(bitmaps[1].close).not.toHaveBeenCalled();

    // At t = 2200 with 1500ms delay -> targetTs = 700 -> latest frame <= 700 is frame #2 (t = 500)
    const lookupAt2200 = buffer.getDelayedFrame(2200);
    expect(lookupAt2200?.frame.bitmap.id).toBe(2);
    expect(lookupAt2200?.delaySatisfied).toBe(true);
    expect(lookupAt2200?.actualDelayMs).toBe(1700);

    // Push frame #6 (t = 2500) -> MUST evict & close frame #2
    buffer.push({
      bitmap: bitmaps[5],
      timestampMs: 2500,
      centroidX: 0.8,
    });
    expect(bitmaps[1].close).toHaveBeenCalledTimes(1);
    expect(buffer.getStats()).toMatchObject({
      size: 4,
      maxFrames: 4,
      totalPushed: 6,
      totalEvicted: 2,
      totalClosed: 2,
      disposed: false,
    });

    // clear() closes all remaining 4 frames (#3, #4, #5, #6)
    const closedOnClear = buffer.clear();
    expect(closedOnClear).toBe(4);
    expect(buffer.size()).toBe(0);
    for (const bmp of bitmaps) {
      expect(bmp.close).toHaveBeenCalledTimes(1);
    }
  });

  it('throttles capture cadence to cover ~1.5-2.0s within 45 frames and immediately closes frames pushed after close()', () => {
    const buffer = createShadowFrameRingBuffer<FakeBitmap>({
      maxFrames: 45,
      targetDelayMs: 1700,
      minSampleIntervalMs: 45,
    });

    expect(buffer.shouldCapture(1000)).toBe(true);
    const first = createFakeBitmap(1);
    buffer.push({ bitmap: first, timestampMs: 1000, centroidX: 0.5 });

    expect(buffer.shouldCapture(1020)).toBe(false);
    expect(buffer.shouldCapture(1044)).toBe(false);
    expect(buffer.shouldCapture(1045)).toBe(true);

    // While warming up (< targetDelayMs elapsed), returns oldest available frame with delaySatisfied=false
    const warmup = buffer.getDelayedFrame(1200);
    expect(warmup?.frame.bitmap.id).toBe(1);
    expect(warmup?.delaySatisfied).toBe(false);
    expect(warmup?.actualDelayMs).toBe(200);

    // Closing the buffer closes stored bitmaps and rejects/closes any late arrivals
    buffer.close();
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(buffer.shouldCapture(2000)).toBe(false);
    expect(buffer.getDelayedFrame(3000)).toBeNull();

    const lateBitmap = createFakeBitmap(99);
    const lateResult = buffer.push({
      bitmap: lateBitmap,
      timestampMs: 2000,
      centroidX: 0.4,
    });
    expect(lateResult).toEqual({ stored: false, evicted: false, size: 0 });
    expect(lateBitmap.close).toHaveBeenCalledTimes(1);
  });
});
