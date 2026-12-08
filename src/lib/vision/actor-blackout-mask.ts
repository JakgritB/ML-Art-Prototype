import {
  clampBlackoutPadding,
  type DisplayMode,
  type ProjectorCalibration,
} from '@/lib/display-mode/display-mode';
import type {
  CloseableResource,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import {
  runSegmenterFrameSafely,
  type ConfidenceMaskFrame,
  type ImageSegmenterLike,
  type SafeSegmentFrameStats,
} from './mediapipe';

export const DEFAULT_BLACKOUT_THRESHOLD = 0.45;
export const DEFAULT_BLACKOUT_FEATHER = 0.15;

export interface MaskDilationRadii {
  readonly radiusX: number;
  readonly radiusY: number;
}

export interface ActorBlackoutMaskBuildOptions {
  paddingPx?: number;
  targetWidth?: number;
  targetHeight?: number;
  threshold?: number;
  feather?: number;
  mirror?: boolean;
  outputBuffer?: Uint8ClampedArray;
  scratch?: BlackoutDilationScratch;
}

export interface BlackoutDilationScratch {
  width: number;
  height: number;
  rowDist: Int32Array;
  horizCost: Float32Array;
  v: Int32Array;
  z: Float32Array;
}

export interface MaskDrawRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Canvas2DCompositeTarget {
  globalCompositeOperation: GlobalCompositeOperation;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  drawImage(
    image: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
}

export interface MaskCanvasSurface {
  width: number;
  height: number;
  putRgba(rgba: Uint8ClampedArray, width: number, height: number): void;
  readonly source: CanvasImageSource;
  dispose(): void;
}

export interface CompositeActorBlackoutParams {
  displayMode: DisplayMode;
  calibration: Pick<
    ProjectorCalibration,
    'blackoutMaskEnabled' | 'blackoutPaddingPx' | 'mirror'
  > &
    Partial<ProjectorCalibration>;
  targetWidth: number;
  targetHeight: number;
  drawRect?: MaskDrawRect;
  threshold?: number;
}

export interface ActorBlackoutCompositorOptions {
  createSurface?: () => MaskCanvasSurface | null;
}

export interface ActorBlackoutCompositor {
  composite(
    targetCtx: Canvas2DCompositeTarget,
    mask: ConfidenceMaskFrame,
    params: CompositeActorBlackoutParams
  ): boolean;
  dispose(): void;
}

const INF_COST = 1e12;
const INF_DIST = 1 << 28;

export function shouldApplyActorBlackoutMask(
  displayMode: DisplayMode,
  calibration: Pick<ProjectorCalibration, 'blackoutMaskEnabled'>
): boolean {
  return displayMode === 'projector' && calibration.blackoutMaskEnabled;
}

export function computeMaskDilationRadii(
  paddingPx: number,
  maskWidth: number,
  maskHeight: number,
  targetWidth?: number,
  targetHeight?: number
): MaskDilationRadii {
  const clamped = clampBlackoutPadding(paddingPx);
  if (clamped === 0) {
    return { radiusX: 0, radiusY: 0 };
  }

  if (
    targetWidth &&
    targetHeight &&
    targetWidth > 0 &&
    targetHeight > 0
  ) {
    return {
      radiusX: Math.max(1, Math.round(clamped * (maskWidth / targetWidth))),
      radiusY: Math.max(1, Math.round(clamped * (maskHeight / targetHeight))),
    };
  }

  return {
    radiusX: clamped,
    radiusY: clamped,
  };
}

function ensureScratch(
  existing: BlackoutDilationScratch | undefined,
  width: number,
  height: number
): BlackoutDilationScratch {
  if (existing && existing.width === width && existing.height === height) {
    return existing;
  }
  return {
    width,
    height,
    rowDist: new Int32Array(width),
    horizCost: new Float32Array(width * height),
    v: new Int32Array(height),
    z: new Float32Array(height + 1),
  };
}

function smoothstepAlpha(
  confidence: number,
  low: number,
  high: number
): number {
  if (confidence <= low) return 0;
  if (confidence >= high) return 255;
  const t = (confidence - low) / (high - low);
  const smoothed = t * t * (3 - 2 * t);
  return Math.round(smoothed * 255);
}

export function buildActorBlackoutMaskData(
  mask: ConfidenceMaskFrame,
  options: ActorBlackoutMaskBuildOptions = {}
): Uint8ClampedArray {
  const { width, height, data } = mask;
  const pixelCount = width * height;
  const expectedBytes = pixelCount * 4;
  const rgba =
    options.outputBuffer && options.outputBuffer.length === expectedBytes
      ? options.outputBuffer
      : new Uint8ClampedArray(expectedBytes);

  const threshold = options.threshold ?? DEFAULT_BLACKOUT_THRESHOLD;
  const feather = options.feather ?? DEFAULT_BLACKOUT_FEATHER;
  const mirror = options.mirror ?? false;
  const { radiusX, radiusY } = computeMaskDilationRadii(
    options.paddingPx ?? 0,
    width,
    height,
    options.targetWidth,
    options.targetHeight
  );

  // Zero out RGBA buffer so RGB is guaranteed pure #000000 on every pixel.
  rgba.fill(0);

  if (width <= 0 || height <= 0 || data.length < pixelCount) {
    return rgba;
  }

  if (radiusX === 0 && radiusY === 0) {
    const low = Math.max(0, threshold - feather);
    const high = Math.min(1, threshold + feather);
    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x += 1) {
        const srcX = mirror ? width - 1 - x : x;
        const alpha = smoothstepAlpha(data[rowOffset + srcX], low, high);
        rgba[(rowOffset + x) * 4 + 3] = alpha;
      }
    }
    return rgba;
  }

  const scratch = ensureScratch(options.scratch, width, height);
  const { rowDist, horizCost, v, z } = scratch;
  const rx = Math.max(1, radiusX);
  const ry = Math.max(1, radiusY);
  const ratioSq = (ry * ry) / (rx * rx);
  const rySq = ry * ry;

  // Pass 1: 1D horizontal distance to nearest foreground pixel per row.
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    let dist = INF_DIST;
    for (let x = 0; x < width; x += 1) {
      const srcX = mirror ? width - 1 - x : x;
      if (data[rowOffset + srcX] >= threshold) {
        dist = 0;
      } else if (dist < INF_DIST) {
        dist += 1;
      }
      rowDist[x] = dist;
    }

    dist = INF_DIST;
    for (let x = width - 1; x >= 0; x -= 1) {
      const srcX = mirror ? width - 1 - x : x;
      if (data[rowOffset + srcX] >= threshold) {
        dist = 0;
      } else if (dist < INF_DIST) {
        dist += 1;
      }
      const best = dist < rowDist[x] ? dist : rowDist[x];
      horizCost[rowOffset + x] =
        best < INF_DIST ? best * best * ratioSq : INF_COST;
    }
  }

  // Pass 2: Exact Felzenszwalb-Huttenlocher 1D squared distance transform per column.
  for (let x = 0; x < width; x += 1) {
    let k = -1;
    for (let q = 0; q < height; q += 1) {
      const fq = horizCost[q * width + x];
      if (fq >= INF_COST) continue;

      if (k === -1) {
        k = 0;
        v[0] = q;
        z[0] = -Infinity;
        z[1] = Infinity;
        continue;
      }

      let s = 0;
      while (k >= 0) {
        const vk = v[k];
        const fvk = horizCost[vk * width + x];
        s = (fq + q * q - (fvk + vk * vk)) / (2 * (q - vk));
        if (s <= z[k]) {
          k -= 1;
        } else {
          break;
        }
      }

      k += 1;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }

    if (k === -1) continue;

    let idx = 0;
    for (let y = 0; y < height; y += 1) {
      while (z[idx + 1] < y) {
        idx += 1;
      }
      const vy = v[idx];
      const dy = y - vy;
      const distSq = dy * dy + horizCost[vy * width + x];
      if (distSq <= rySq + 1e-6) {
        rgba[(y * width + x) * 4 + 3] = 255;
      }
    }
  }

  return rgba;
}

function createDomMaskCanvasSurface(): MaskCanvasSurface | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let cachedImageData: ImageData | null = null;
  let cachedW = 0;
  let cachedH = 0;

  return {
    get width() {
      return canvas.width;
    },
    set width(value: number) {
      canvas.width = value;
    },
    get height() {
      return canvas.height;
    },
    set height(value: number) {
      canvas.height = value;
    },
    putRgba(rgba: Uint8ClampedArray, width: number, height: number) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (!cachedImageData || cachedW !== width || cachedH !== height) {
        cachedImageData = ctx.createImageData(width, height);
        cachedW = width;
        cachedH = height;
      }
      cachedImageData.data.set(rgba);
      ctx.putImageData(cachedImageData, 0, 0);
    },
    source: canvas,
    dispose() {
      cachedImageData = null;
      cachedW = 0;
      cachedH = 0;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export function createActorBlackoutCompositor(
  options: ActorBlackoutCompositorOptions = {}
): ActorBlackoutCompositor {
  const createSurface = options.createSurface ?? createDomMaskCanvasSurface;
  let surface: MaskCanvasSurface | null = null;
  let reusableRgba: Uint8ClampedArray | null = null;
  let scratch: BlackoutDilationScratch | undefined;

  return {
    composite(targetCtx, mask, params): boolean {
      if (!shouldApplyActorBlackoutMask(params.displayMode, params.calibration)) {
        return false;
      }
      if (mask.width <= 0 || mask.height <= 0) {
        return false;
      }

      if (!surface) {
        surface = createSurface();
      }
      if (!surface) {
        return false;
      }

      const drawRect: MaskDrawRect = params.drawRect ?? {
        x: 0,
        y: 0,
        width: params.targetWidth,
        height: params.targetHeight,
      };

      const byteLength = mask.width * mask.height * 4;
      if (!reusableRgba || reusableRgba.length !== byteLength) {
        reusableRgba = new Uint8ClampedArray(byteLength);
      }

      scratch = ensureScratch(scratch, mask.width, mask.height);

      buildActorBlackoutMaskData(mask, {
        paddingPx: params.calibration.blackoutPaddingPx,
        targetWidth: drawRect.width,
        targetHeight: drawRect.height,
        threshold: params.threshold,
        outputBuffer: reusableRgba,
        scratch,
      });

      surface.width = mask.width;
      surface.height = mask.height;
      surface.putRgba(reusableRgba, mask.width, mask.height);

      targetCtx.save();
      targetCtx.globalCompositeOperation = 'source-over';
      targetCtx.globalAlpha = 1;
      if (params.calibration.mirror) {
        targetCtx.translate(drawRect.x * 2 + drawRect.width, 0);
        targetCtx.scale(-1, 1);
      }
      targetCtx.drawImage(
        surface.source,
        drawRect.x,
        drawRect.y,
        drawRect.width,
        drawRect.height
      );
      targetCtx.restore();

      return true;
    },

    dispose() {
      surface?.dispose();
      surface = null;
      reusableRgba = null;
      scratch = undefined;
    },
  };
}

export interface ActorBlackoutPipelineOptions
  extends ActorBlackoutCompositorOptions {
  segmenter: ImageSegmenterLike;
  session?: StationSessionHandle | null;
  confidenceMaskIndex?: number;
  onMasksClosed?: (count: number) => void;
}

export interface ActorBlackoutPipelineResult extends SafeSegmentFrameStats {
  readonly applied: boolean;
}

export interface ActorBlackoutPipeline extends CloseableResource {
  processVideoFrame(
    targetCtx: Canvas2DCompositeTarget,
    videoFrame: TexImageSource,
    timestampMs: number,
    params: CompositeActorBlackoutParams
  ): ActorBlackoutPipelineResult;
  dispose(): void;
}

export function createActorBlackoutPipeline(
  options: ActorBlackoutPipelineOptions
): ActorBlackoutPipeline {
  const compositor = createActorBlackoutCompositor({
    createSurface: options.createSurface,
  });

  let disposed = false;
  let unregisterSession: (() => void) | null = null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    const unregister = unregisterSession;
    unregisterSession = null;
    if (unregister) {
      unregister();
    }
    compositor.dispose();
  };

  if (options.session) {
    unregisterSession = options.session.registerTeardown(dispose);
  }

  return {
    processVideoFrame(
      targetCtx,
      videoFrame,
      timestampMs,
      params
    ): ActorBlackoutPipelineResult {
      if (
        disposed ||
        !shouldApplyActorBlackoutMask(params.displayMode, params.calibration)
      ) {
        return { applied: false, masksClosed: 0, hadMask: false };
      }

      let applied = false;
      const stats = runSegmenterFrameSafely(
        options.segmenter,
        videoFrame,
        timestampMs,
        (mask) => {
          if (!mask) return;
          applied = compositor.composite(targetCtx, mask, params);
        },
        {
          confidenceMaskIndex: options.confidenceMaskIndex,
          onMasksClosed: options.onMasksClosed,
        }
      );

      return {
        applied,
        ...stats,
      };
    },
    dispose,
    close: dispose,
  };
}
