import { describe, expect, it, vi } from 'vitest';
import {
  buildActorBlackoutMaskData,
  computeMaskDilationRadii,
  createActorBlackoutCompositor,
  createActorBlackoutPipeline,
  shouldApplyActorBlackoutMask,
  type Canvas2DCompositeTarget,
  type MaskCanvasSurface,
} from './actor-blackout-mask';
import type {
  ConfidenceMaskFrame,
  ImageSegmenterLike,
  MPMaskLike,
} from './mediapipe';

function createSinglePixelMask(
  width: number,
  height: number,
  hotX: number,
  hotY: number,
  value = 1
): ConfidenceMaskFrame {
  const data = new Float32Array(width * height);
  data[hotY * width + hotX] = value;
  return { width, height, data };
}

function getPixelRgba(
  rgba: Uint8ClampedArray,
  width: number,
  x: number,
  y: number
): [number, number, number, number] {
  const i = (y * width + x) * 4;
  return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
}

describe('Actor Blackout Mask — Hardware Sensor Seam', () => {
  it('paints pure #000000 over actor pixels and leaves background transparent at 0 px padding', () => {
    const mask = createSinglePixelMask(9, 9, 4, 4, 1);

    const rgba = buildActorBlackoutMaskData(mask, { paddingPx: 0 });

    expect(getPixelRgba(rgba, 9, 4, 4)).toEqual([0, 0, 0, 255]);
    expect(getPixelRgba(rgba, 9, 5, 4)).toEqual([0, 0, 0, 0]);
    expect(getPixelRgba(rgba, 9, 4, 5)).toEqual([0, 0, 0, 0]);
    expect(getPixelRgba(rgba, 9, 0, 0)).toEqual([0, 0, 0, 0]);

    // Verify RGB is strictly pure black (0,0,0) across every pixel
    for (let i = 0; i < rgba.length; i += 4) {
      expect(rgba[i]).toBe(0);
      expect(rgba[i + 1]).toBe(0);
      expect(rgba[i + 2]).toBe(0);
    }
  });

  it('dilates the pure-black actor region by configurable 0-40 px padding and clamps out-of-range values', () => {
    const mask = createSinglePixelMask(11, 11, 5, 5, 1);

    const padded2 = buildActorBlackoutMaskData(mask, { paddingPx: 2 });
    // Center and pixels within Euclidean radius 2 are opaque pure black
    expect(getPixelRgba(padded2, 11, 5, 5)).toEqual([0, 0, 0, 255]);
    expect(getPixelRgba(padded2, 11, 7, 5)).toEqual([0, 0, 0, 255]); // dx=2, dy=0
    expect(getPixelRgba(padded2, 11, 3, 5)).toEqual([0, 0, 0, 255]); // dx=-2, dy=0
    expect(getPixelRgba(padded2, 11, 5, 7)).toEqual([0, 0, 0, 255]); // dx=0, dy=2
    expect(getPixelRgba(padded2, 11, 6, 6)).toEqual([0, 0, 0, 255]); // dx=1, dy=1 (sqrt(2) <= 2)
    // Pixels outside radius 2 remain transparent
    expect(getPixelRgba(padded2, 11, 8, 5)).toEqual([0, 0, 0, 0]); // dx=3
    expect(getPixelRgba(padded2, 11, 7, 7)).toEqual([0, 0, 0, 0]); // sqrt(8) > 2

    // Clamping verification for 0..40 px range
    expect(computeMaskDilationRadii(-15, 100, 100)).toEqual({
      radiusX: 0,
      radiusY: 0,
    });
    expect(computeMaskDilationRadii(99, 100, 100)).toEqual({
      radiusX: 40,
      radiusY: 40,
    });

    // Maximum 40 px padding expands across a 101x101 mask by exactly 40 px
    const largeMask = createSinglePixelMask(101, 101, 50, 50, 1);
    const padded40 = buildActorBlackoutMaskData(largeMask, { paddingPx: 40 });
    expect(getPixelRgba(padded40, 101, 90, 50)).toEqual([0, 0, 0, 255]);
    expect(getPixelRgba(padded40, 101, 91, 50)).toEqual([0, 0, 0, 0]);
    expect(getPixelRgba(padded40, 101, 10, 50)).toEqual([0, 0, 0, 255]);
    expect(getPixelRgba(padded40, 101, 9, 50)).toEqual([0, 0, 0, 0]);

    // Scaling stage padding (e.g. 40 px on 1280x720 stage) into 256x144 mask space
    expect(computeMaskDilationRadii(40, 256, 144, 1280, 720)).toEqual({
      radiusX: 8,
      radiusY: 8,
    });
  });

  it('only composites onto Canvas 2D in Projector Mode when Actor Blackout Mask is enabled and respects Mirror calibration', () => {
    expect(
      shouldApplyActorBlackoutMask('ipad', { blackoutMaskEnabled: true })
    ).toBe(false);
    expect(
      shouldApplyActorBlackoutMask('projector', { blackoutMaskEnabled: false })
    ).toBe(false);
    expect(
      shouldApplyActorBlackoutMask('projector', { blackoutMaskEnabled: true })
    ).toBe(true);

    let capturedRgba: Uint8ClampedArray | null = null;
    const fakeMaskCanvas: MaskCanvasSurface = {
      width: 0,
      height: 0,
      putRgba(rgba: Uint8ClampedArray) {
        capturedRgba = new Uint8ClampedArray(rgba);
      },
      source: { kind: 'fake-mask-canvas' } as unknown as CanvasImageSource,
      dispose: vi.fn(),
    };

    const compositor = createActorBlackoutCompositor({
      createSurface: () => fakeMaskCanvas,
    });

    const targetCtx: Canvas2DCompositeTarget & {
      calls: string[];
    } = {
      calls: [],
      globalCompositeOperation: 'lighter',
      globalAlpha: 0.5,
      save: vi.fn(() => targetCtx.calls.push('save')),
      restore: vi.fn(() => targetCtx.calls.push('restore')),
      translate: vi.fn((x: number, y: number) =>
        targetCtx.calls.push(`translate(${x},${y})`)
      ),
      scale: vi.fn((x: number, y: number) =>
        targetCtx.calls.push(`scale(${x},${y})`)
      ),
      drawImage: vi.fn(
        (_src: CanvasImageSource, x: number, y: number, w: number, h: number) =>
          targetCtx.calls.push(`drawImage(${x},${y},${w},${h})`)
      ),
    };

    const mask = createSinglePixelMask(10, 10, 5, 5, 1);

    // No-op in iPad Mode
    const appliedInIpad = compositor.composite(targetCtx, mask, {
      displayMode: 'ipad',
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 12,
        mirror: true,
        fullscreen: false,
      },
      targetWidth: 640,
      targetHeight: 360,
    });
    expect(appliedInIpad).toBe(false);
    expect(targetCtx.drawImage).not.toHaveBeenCalled();

    // Active in Projector Mode with unmirrored default
    const appliedInProjector = compositor.composite(targetCtx, mask, {
      displayMode: 'projector',
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 20,
        mirror: false,
        fullscreen: false,
      },
      targetWidth: 100,
      targetHeight: 100,
    });
    expect(appliedInProjector).toBe(true);
    expect(targetCtx.globalCompositeOperation).toBe('source-over');
    expect(targetCtx.globalAlpha).toBe(1);
    expect(targetCtx.calls).toEqual([
      'save',
      'drawImage(0,0,100,100)',
      'restore',
    ]);
    expect(capturedRgba).not.toBeNull();
    // 20 px on 100px stage -> 2 px radius on 10px mask -> (7,5) is pure black
    expect(getPixelRgba(capturedRgba!, 10, 7, 5)).toEqual([0, 0, 0, 255]);
    expect(getPixelRgba(capturedRgba!, 10, 8, 5)).toEqual([0, 0, 0, 0]);

    // Active in Projector Mode with Mirror enabled
    targetCtx.calls.length = 0;
    const appliedMirrored = compositor.composite(targetCtx, mask, {
      displayMode: 'projector',
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 0,
        mirror: true,
        fullscreen: false,
      },
      targetWidth: 640,
      targetHeight: 360,
    });
    expect(appliedMirrored).toBe(true);
    expect(targetCtx.calls).toEqual([
      'save',
      'translate(640,0)',
      'scale(-1,1)',
      'drawImage(0,0,640,360)',
      'restore',
    ]);

    compositor.dispose();
    expect(fakeMaskCanvas.dispose).toHaveBeenCalledTimes(1);
  });

  it('closes every MPMask in finally via createActorBlackoutPipeline even when target canvas drawImage throws', () => {
    const maskClose = vi.fn();
    const fakeMask: MPMaskLike = {
      width: 4,
      height: 4,
      getAsFloat32Array: () => new Float32Array(16).fill(1),
      close: maskClose,
    };
    const segmenter: ImageSegmenterLike = {
      segmentForVideo: (_video, _ts, cb) => {
        cb({ confidenceMasks: [fakeMask] });
      },
      close: vi.fn(),
    };

    const fakeSurface: MaskCanvasSurface = {
      width: 0,
      height: 0,
      putRgba: vi.fn(),
      source: {} as CanvasImageSource,
      dispose: vi.fn(),
    };

    const throwingCtx: Canvas2DCompositeTarget = {
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(() => {
        throw new Error('GPU drawImage failure');
      }),
    };

    const pipeline = createActorBlackoutPipeline({
      segmenter,
      createSurface: () => fakeSurface,
    });

    expect(() =>
      pipeline.processVideoFrame(throwingCtx, {} as TexImageSource, 120, {
        displayMode: 'projector',
        calibration: {
          blackoutMaskEnabled: true,
          blackoutPaddingPx: 8,
          mirror: false,
        },
        targetWidth: 320,
        targetHeight: 180,
      })
    ).toThrow('GPU drawImage failure');

    // Guaranteed mask.close() despite drawImage throwing (#6193)
    expect(maskClose).toHaveBeenCalledTimes(1);

    pipeline.dispose();
    expect(fakeSurface.dispose).toHaveBeenCalledTimes(1);
  });
});
