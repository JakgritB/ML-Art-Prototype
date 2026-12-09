import type { CloseableResource } from '@/lib/lifecycle/station-lifecycle';

export const RING_BUFFER_MAX_WIDTH = 480;
export const RING_BUFFER_MAX_HEIGHT = 270;
export const DEFAULT_RING_BUFFER_CAPACITY = 45;
export const DEFAULT_DELAY_MS = 1750;
export const DEFAULT_MIN_SAMPLE_INTERVAL_MS = 45;

export interface DownscaledDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CloseableBitmapLike extends CloseableResource {
  readonly width?: number;
  readonly height?: number;
}

export interface ShadowBufferedFrame<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
> {
  readonly bitmap: TBitmap;
  readonly timestampMs: number;
  readonly centroidX: number;
}

export interface ShadowRingBufferOptions {
  maxFrames?: number;
  targetDelayMs?: number;
  minSampleIntervalMs?: number;
}

export interface ShadowRingBufferPushResult {
  readonly stored: boolean;
  readonly evicted: boolean;
  readonly size: number;
}

export interface DelayedFrameLookup<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
> {
  readonly frame: ShadowBufferedFrame<TBitmap>;
  readonly actualDelayMs: number;
  readonly delaySatisfied: boolean;
}

export interface ShadowRingBufferStats {
  readonly size: number;
  readonly maxFrames: number;
  readonly totalPushed: number;
  readonly totalEvicted: number;
  readonly totalClosed: number;
  readonly disposed: boolean;
}

export interface ShadowFrameRingBuffer<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
> extends CloseableResource {
  readonly maxFrames: number;
  readonly targetDelayMs: number;
  readonly minSampleIntervalMs: number;
  size(): number;
  shouldCapture(timestampMs: number): boolean;
  push(frame: ShadowBufferedFrame<TBitmap>): ShadowRingBufferPushResult;
  getDelayedFrame(
    nowMs: number,
    delayMs?: number
  ): DelayedFrameLookup<TBitmap> | null;
  clear(): number;
  dispose(): void;
  getStats(): ShadowRingBufferStats;
}

function safeCloseBitmap(bitmap: CloseableBitmapLike | null | undefined): void {
  if (!bitmap) return;
  try {
    bitmap.close();
  } catch {
    // Teardown/eviction must never abort closing remaining bitmaps.
  }
}

export function computeDownscaledDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth = RING_BUFFER_MAX_WIDTH,
  maxHeight = RING_BUFFER_MAX_HEIGHT
): DownscaledDimensions {
  const safeMaxW = Math.max(1, Math.floor(Number.isFinite(maxWidth) ? maxWidth : RING_BUFFER_MAX_WIDTH));
  const safeMaxH = Math.max(1, Math.floor(Number.isFinite(maxHeight) ? maxHeight : RING_BUFFER_MAX_HEIGHT));

  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    return { width: safeMaxW, height: safeMaxH };
  }

  const scale = Math.min(1, safeMaxW / sourceWidth, safeMaxH / sourceHeight);
  const width = Math.max(1, Math.min(safeMaxW, Math.round(sourceWidth * scale)));
  const height = Math.max(1, Math.min(safeMaxH, Math.round(sourceHeight * scale)));
  return { width, height };
}

export function createShadowFrameRingBuffer<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
>(
  options: ShadowRingBufferOptions = {}
): ShadowFrameRingBuffer<TBitmap> {
  const maxFrames = Math.max(
    1,
    Math.floor(options.maxFrames ?? DEFAULT_RING_BUFFER_CAPACITY)
  );
  const targetDelayMs = Math.max(0, options.targetDelayMs ?? DEFAULT_DELAY_MS);
  const minSampleIntervalMs = Math.max(
    0,
    options.minSampleIntervalMs ?? DEFAULT_MIN_SAMPLE_INTERVAL_MS
  );

  const slots: Array<ShadowBufferedFrame<TBitmap> | null> = new Array(
    maxFrames
  ).fill(null);

  let head = 0;
  let count = 0;
  let lastCapturedTimestampMs: number | null = null;
  let totalPushed = 0;
  let totalEvicted = 0;
  let totalClosed = 0;
  let disposed = false;

  const clear = (): number => {
    let closedNow = 0;
    for (let i = 0; i < count; i += 1) {
      const idx = (head + i) % maxFrames;
      const frame = slots[idx];
      slots[idx] = null;
      if (frame) {
        safeCloseBitmap(frame.bitmap);
        closedNow += 1;
        totalClosed += 1;
      }
    }
    head = 0;
    count = 0;
    lastCapturedTimestampMs = null;
    return closedNow;
  };

  const close = (): void => {
    disposed = true;
    clear();
  };

  return {
    maxFrames,
    targetDelayMs,
    minSampleIntervalMs,

    size(): number {
      return count;
    },

    shouldCapture(timestampMs: number): boolean {
      if (disposed) return false;
      if (lastCapturedTimestampMs === null) return true;
      if (timestampMs < lastCapturedTimestampMs) return true;
      return timestampMs - lastCapturedTimestampMs >= minSampleIntervalMs;
    },

    push(frame: ShadowBufferedFrame<TBitmap>): ShadowRingBufferPushResult {
      if (disposed) {
        safeCloseBitmap(frame.bitmap);
        totalClosed += 1;
        return { stored: false, evicted: false, size: 0 };
      }

      totalPushed += 1;

      if (count === maxFrames) {
        const evictedFrame = slots[head];
        if (evictedFrame) {
          safeCloseBitmap(evictedFrame.bitmap);
          totalEvicted += 1;
          totalClosed += 1;
        }
        slots[head] = frame;
        head = (head + 1) % maxFrames;
        lastCapturedTimestampMs = frame.timestampMs;
        return { stored: true, evicted: true, size: count };
      }

      const writeIdx = (head + count) % maxFrames;
      slots[writeIdx] = frame;
      count += 1;
      lastCapturedTimestampMs = frame.timestampMs;
      return { stored: true, evicted: false, size: count };
    },

    getDelayedFrame(
      nowMs: number,
      delayMs?: number
    ): DelayedFrameLookup<TBitmap> | null {
      if (disposed || count === 0) {
        return null;
      }

      const desiredDelay = Math.max(0, delayMs ?? targetDelayMs);
      const targetTs = nowMs - desiredDelay;

      let bestFrame: ShadowBufferedFrame<TBitmap> | null = null;
      for (let i = 0; i < count; i += 1) {
        const frame = slots[(head + i) % maxFrames];
        if (!frame) continue;
        if (
          frame.timestampMs <= targetTs &&
          (!bestFrame || frame.timestampMs >= bestFrame.timestampMs)
        ) {
          bestFrame = frame;
        }
      }

      if (bestFrame) {
        return {
          frame: bestFrame,
          actualDelayMs: Math.max(0, nowMs - bestFrame.timestampMs),
          delaySatisfied: true,
        };
      }

      const oldest = slots[head];
      if (!oldest) return null;
      return {
        frame: oldest,
        actualDelayMs: Math.max(0, nowMs - oldest.timestampMs),
        delaySatisfied: false,
      };
    },

    clear,
    close,
    dispose: close,

    getStats(): ShadowRingBufferStats {
      return {
        size: count,
        maxFrames,
        totalPushed,
        totalEvicted,
        totalClosed,
        disposed,
      };
    },
  };
}
