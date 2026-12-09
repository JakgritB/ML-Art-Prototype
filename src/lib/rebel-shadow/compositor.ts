import type { ProjectorCalibration } from '@/lib/display-mode/display-mode';
import type { CloseableResource } from '@/lib/lifecycle/station-lifecycle';
import {
  createActorBlackoutCompositor,
  type ActorBlackoutCompositor,
  type Canvas2DCompositeTarget,
  type MaskDrawRect,
} from '@/lib/vision/actor-blackout-mask';
import type { ConfidenceMaskFrame } from '@/lib/vision/mediapipe';
import {
  computeDownscaledDimensions,
  type CloseableBitmapLike,
} from './ring-buffer';
import type {
  ShadowFrameTransform,
  ShadowRenderPlan,
  SilhouetteStylePlan,
} from './shadow-controller';

export const DEFAULT_FEATHER_LOW = 0.34;
export const DEFAULT_FEATHER_HIGH = 0.72;

export type OffscreenSurfaceRole =
  | 'mask'
  | 'cutout'
  | 'silhouette'
  | 'rimTint'
  | 'rimComposite';

export interface Compositor2DContextLike extends Canvas2DCompositeTarget {
  fillStyle: string | CanvasGradient | CanvasPattern;
  shadowBlur?: number;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradient;
}

export interface Offscreen2DSurface {
  width: number;
  height: number;
  readonly ctx: Compositor2DContextLike;
  readonly source: CanvasImageSource;
  putRgba(rgba: Uint8ClampedArray, width: number, height: number): void;
  dispose(): void;
}

export type DrawableCloseableBitmap = CloseableBitmapLike & CanvasImageSource;

export type CutoutSnapshotFactory = (
  source: CanvasImageSource,
  width: number,
  height: number
) => Promise<DrawableCloseableBitmap | null>;

export interface RebelShadowCompositorOptions {
  createSurface?: (role: OffscreenSurfaceRole) => Offscreen2DSurface | null;
  blackoutCompositor?: ActorBlackoutCompositor;
  createSnapshot?: CutoutSnapshotFactory;
  featherLow?: number;
  featherHigh?: number;
}

export interface RebelShadowCompositorRenderParams {
  targetCtx: Compositor2DContextLike;
  video: CanvasImageSource;
  videoWidth: number;
  videoHeight: number;
  mask: ConfidenceMaskFrame;
  targetWidth: number;
  targetHeight: number;
  plan: ShadowRenderPlan;
  transform: ShadowFrameTransform<DrawableCloseableBitmap>;
  calibration: ProjectorCalibration;
  mirrorVideo: boolean;
  shadowScale?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

export interface RebelShadowCompositorRenderResult {
  readonly rendered: boolean;
  readonly drawRect: MaskDrawRect;
  readonly bufferWidth: number;
  readonly bufferHeight: number;
}

export interface RebelShadowCompositor extends CloseableResource {
  renderFrame(
    params: RebelShadowCompositorRenderParams
  ): RebelShadowCompositorRenderResult;
  captureCutoutSnapshot(): Promise<DrawableCloseableBitmap | null>;
  dispose(): void;
}

const RIM_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.707, 0.707],
  [-0.707, 0.707],
  [0.707, -0.707],
  [-0.707, -0.707],
];

function smoothstepAlpha(
  confidence: number,
  low: number,
  high: number
): number {
  if (confidence <= low) return 0;
  if (confidence >= high) return 255;
  const t = (confidence - low) / (high - low);
  const smooth = t * t * (3 - 2 * t);
  return Math.round(smooth * 255);
}

export function buildFeatheredAlphaMaskRgba(
  mask: ConfidenceMaskFrame,
  options: {
    featherLow?: number;
    featherHigh?: number;
    outputBuffer?: Uint8ClampedArray;
  } = {}
): Uint8ClampedArray {
  const { width, height, data } = mask;
  const pixelCount = width * height;
  const expectedBytes = pixelCount * 4;
  const rgba =
    options.outputBuffer && options.outputBuffer.length === expectedBytes
      ? options.outputBuffer
      : new Uint8ClampedArray(expectedBytes);

  if (width <= 0 || height <= 0 || data.length < pixelCount) {
    rgba.fill(0);
    return rgba;
  }

  const low = options.featherLow ?? DEFAULT_FEATHER_LOW;
  const high = Math.max(low + 0.01, options.featherHigh ?? DEFAULT_FEATHER_HIGH);

  for (let i = 0; i < pixelCount; i += 1) {
    const alpha = smoothstepAlpha(data[i], low, high);
    const out = i * 4;
    if (alpha > 0) {
      rgba[out] = 255;
      rgba[out + 1] = 255;
      rgba[out + 2] = 255;
      rgba[out + 3] = alpha;
    } else {
      rgba[out] = 0;
      rgba[out + 1] = 0;
      rgba[out + 2] = 0;
      rgba[out + 3] = 0;
    }
  }

  return rgba;
}

export function computeCoverDrawRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): MaskDrawRect {
  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    return {
      x: 0,
      y: 0,
      width: Math.max(1, Math.round(targetWidth)),
      height: Math.max(1, Math.round(targetHeight)),
    };
  }

  const scale = Math.max(
    targetWidth / sourceWidth,
    targetHeight / sourceHeight
  );
  const drawW = Math.round(sourceWidth * scale);
  const drawH = Math.round(sourceHeight * scale);
  const x = Math.round((targetWidth - drawW) * 0.5);
  const y = Math.round((targetHeight - drawH) * 0.5);

  return {
    x,
    y,
    width: drawW,
    height: drawH,
  };
}

function createDomOffscreenSurface(): Offscreen2DSurface | null {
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
    ctx: ctx as unknown as Compositor2DContextLike,
    source: canvas,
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
    dispose() {
      cachedImageData = null;
      cachedW = 0;
      cachedH = 0;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

async function defaultCreateSnapshot(
  source: CanvasImageSource,
  width: number,
  height: number
): Promise<DrawableCloseableBitmap | null> {
  if (typeof globalThis.createImageBitmap === 'function') {
    try {
      const bitmap = await globalThis.createImageBitmap(source);
      return bitmap as unknown as DrawableCloseableBitmap;
    } catch {
      // Fallback below if browser rejects createImageBitmap on current surface.
    }
  }

  if (typeof document === 'undefined') return null;
  const clone = document.createElement('canvas');
  clone.width = width;
  clone.height = height;
  const ctx = clone.getContext('2d');
  if (!ctx) {
    clone.width = 0;
    clone.height = 0;
    return null;
  }
  ctx.drawImage(source, 0, 0, width, height);
  const closeable = clone as unknown as DrawableCloseableBitmap & {
    close: () => void;
  };
  closeable.close = () => {
    clone.width = 0;
    clone.height = 0;
  };
  return closeable;
}

function resizeSurfaceIfNeeded(
  surface: Offscreen2DSurface,
  width: number,
  height: number
): void {
  if (surface.width !== width || surface.height !== height) {
    surface.width = width;
    surface.height = height;
  }
}

function tintSurfaceFromAlpha(
  surface: Offscreen2DSurface,
  alphaSource: CanvasImageSource,
  width: number,
  height: number,
  fillColor: string
): void {
  resizeSurfaceIfNeeded(surface, width, height);
  const { ctx } = surface;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(alphaSource, 0, 0, width, height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = fillColor;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function renderRimmedSilhouette(
  rimTintSurface: Offscreen2DSurface,
  rimCompositeSurface: Offscreen2DSurface,
  silhouetteSurface: Offscreen2DSurface,
  alphaSource: CanvasImageSource,
  width: number,
  height: number,
  style: SilhouetteStylePlan
): void {
  resizeSurfaceIfNeeded(rimCompositeSurface, width, height);
  const { ctx } = rimCompositeSurface;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);

  // Outer soft cyan-violet aura ring (pure Canvas 2D offsets — ZERO ctx.shadowBlur)
  const outerRadius = Math.max(2, Math.round(style.rimWidthPx * 1.9));
  tintSurfaceFromAlpha(
    rimTintSurface,
    alphaSource,
    width,
    height,
    style.rimOuterGlowColor
  );
  ctx.globalAlpha = 0.3;
  for (const [ox, oy] of RIM_OFFSETS) {
    ctx.drawImage(
      rimTintSurface.source,
      Math.round(ox * outerRadius),
      Math.round(oy * outerRadius),
      width,
      height
    );
  }

  // Crisp luminous cool-white/cyan rim outline
  const innerRadius = Math.max(1, Math.round(style.rimWidthPx));
  tintSurfaceFromAlpha(
    rimTintSurface,
    alphaSource,
    width,
    height,
    style.rimColor
  );
  ctx.globalAlpha = 0.95;
  for (const [ox, oy] of RIM_OFFSETS) {
    ctx.drawImage(
      rimTintSurface.source,
      Math.round(ox * innerRadius),
      Math.round(oy * innerRadius),
      width,
      height
    );
  }

  // Dark obsidian silhouette figure on top of rim
  ctx.globalAlpha = 1;
  ctx.drawImage(silhouetteSurface.source, 0, 0, width, height);
  ctx.restore();
}

export function createRebelShadowCompositor(
  options: RebelShadowCompositorOptions = {}
): RebelShadowCompositor {
  const createSurface = options.createSurface ?? createDomOffscreenSurface;
  const createSnapshot = options.createSnapshot ?? defaultCreateSnapshot;
  const blackoutCompositor =
    options.blackoutCompositor ?? createActorBlackoutCompositor();
  const featherLow = options.featherLow ?? DEFAULT_FEATHER_LOW;
  const featherHigh = options.featherHigh ?? DEFAULT_FEATHER_HIGH;

  const surfaces: Partial<Record<OffscreenSurfaceRole, Offscreen2DSurface>> =
    {};
  let reusableAlphaRgba: Uint8ClampedArray | null = null;
  let lastBufferWidth = 0;
  let lastBufferHeight = 0;
  let disposed = false;

  const ensureSurface = (
    role: OffscreenSurfaceRole
  ): Offscreen2DSurface | null => {
    if (disposed) return null;
    const existing = surfaces[role];
    if (existing) return existing;
    const created = createSurface(role);
    if (created) {
      surfaces[role] = created;
    }
    return created;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const key of Object.keys(surfaces) as OffscreenSurfaceRole[]) {
      surfaces[key]?.dispose();
      delete surfaces[key];
    }
    blackoutCompositor.dispose();
    reusableAlphaRgba = null;
    lastBufferWidth = 0;
    lastBufferHeight = 0;
  };

  return {
    renderFrame(
      params: RebelShadowCompositorRenderParams
    ): RebelShadowCompositorRenderResult {
      const {
        targetCtx,
        video,
        videoWidth,
        videoHeight,
        mask,
        targetWidth,
        targetHeight,
        plan,
        transform,
        calibration,
        mirrorVideo,
      } = params;

      const drawRect = computeCoverDrawRect(
        videoWidth,
        videoHeight,
        targetWidth,
        targetHeight
      );

      if (disposed || targetWidth <= 0 || targetHeight <= 0) {
        return { rendered: false, drawRect, bufferWidth: 0, bufferHeight: 0 };
      }

      const bufferDims = computeDownscaledDimensions(videoWidth, videoHeight);
      const maskSurface = ensureSurface('mask');
      const cutoutSurface = ensureSurface('cutout');
      if (!maskSurface || !cutoutSurface) {
        return { rendered: false, drawRect, bufferWidth: 0, bufferHeight: 0 };
      }

      // 1. Feathered alpha confidence mask
      const maskBytes = mask.width * mask.height * 4;
      if (!reusableAlphaRgba || reusableAlphaRgba.length !== maskBytes) {
        reusableAlphaRgba = new Uint8ClampedArray(maskBytes);
      }
      buildFeatheredAlphaMaskRgba(mask, {
        featherLow,
        featherHigh,
        outputBuffer: reusableAlphaRgba,
      });
      maskSurface.width = mask.width;
      maskSurface.height = mask.height;
      maskSurface.putRgba(reusableAlphaRgba, mask.width, mask.height);

      // 2. Downscaled display-oriented Live Cutout (<= 480x270)
      resizeSurfaceIfNeeded(cutoutSurface, bufferDims.width, bufferDims.height);
      const cutCtx = cutoutSurface.ctx;
      cutCtx.save();
      cutCtx.globalCompositeOperation = 'source-over';
      cutCtx.globalAlpha = 1;
      cutCtx.clearRect(0, 0, bufferDims.width, bufferDims.height);
      if (mirrorVideo) {
        cutCtx.translate(bufferDims.width, 0);
        cutCtx.scale(-1, 1);
      }
      cutCtx.drawImage(video, 0, 0, bufferDims.width, bufferDims.height);
      cutCtx.globalCompositeOperation = 'destination-in';
      cutCtx.drawImage(
        maskSurface.source,
        0,
        0,
        bufferDims.width,
        bufferDims.height
      );
      cutCtx.restore();

      lastBufferWidth = bufferDims.width;
      lastBufferHeight = bufferDims.height;

      // 3. Select shadow image source (live cutout, delayed ring-buffer bitmap, or frozen bitmap)
      const shadowSource: CanvasImageSource =
        transform.bitmap ?? cutoutSurface.source;
      let shadowGraphic: CanvasImageSource = shadowSource;

      if (plan.appearance === 'silhouette' && plan.silhouetteStyle) {
        const silhouetteSurface = ensureSurface('silhouette');
        if (silhouetteSurface) {
          tintSurfaceFromAlpha(
            silhouetteSurface,
            shadowSource,
            bufferDims.width,
            bufferDims.height,
            plan.silhouetteStyle.fillColor
          );

          if (plan.silhouetteStyle.rimEnabled) {
            const rimTintSurface = ensureSurface('rimTint');
            const rimCompositeSurface = ensureSurface('rimComposite');
            if (rimTintSurface && rimCompositeSurface) {
              renderRimmedSilhouette(
                rimTintSurface,
                rimCompositeSurface,
                silhouetteSurface,
                shadowSource,
                bufferDims.width,
                bufferDims.height,
                plan.silhouetteStyle
              );
              shadowGraphic = rimCompositeSurface.source;
            } else {
              shadowGraphic = silhouetteSurface.source;
            }
          } else {
            shadowGraphic = silhouetteSurface.source;
          }
        }
      }

      // 4. Composite layers onto main stage strictly in plan.layerOrder
      for (const layer of plan.layerOrder) {
        switch (layer) {
          case 'backdrop': {
            targetCtx.save();
            targetCtx.globalCompositeOperation = 'source-over';
            targetCtx.globalAlpha = 1;
            targetCtx.fillStyle = plan.backdropColor;
            targetCtx.fillRect(0, 0, targetWidth, targetHeight);
            targetCtx.restore();
            break;
          }

          case 'camera': {
            if (!plan.showCameraFeed) break;
            targetCtx.save();
            targetCtx.globalCompositeOperation = 'source-over';
            targetCtx.globalAlpha = 1;
            if (mirrorVideo) {
              targetCtx.translate(drawRect.x * 2 + drawRect.width, 0);
              targetCtx.scale(-1, 1);
            }
            targetCtx.drawImage(
              video,
              drawRect.x,
              drawRect.y,
              drawRect.width,
              drawRect.height
            );
            targetCtx.restore();
            break;
          }

          case 'spotlight-halo': {
            const style = plan.silhouetteStyle;
            if (!style?.spotlightHaloEnabled) break;
            const scale = params.shadowScale ?? 1;
            const offsetX = params.shadowOffsetX ?? 0;
            const offsetY = params.shadowOffsetY ?? 0;
            const cx = Math.round(drawRect.x + drawRect.width / 2 + (transform.shadowCentroidX - 0.5) * drawRect.width * scale + offsetX * drawRect.width);
            const cy = Math.round(drawRect.y + drawRect.height / 2 + (transform.shadowCentroidY - 0.5) * drawRect.height * scale + offsetY * drawRect.height);
            const radius = Math.max(
              32,
              Math.round(Math.max(drawRect.width, drawRect.height) * 0.42 * scale)
            );
            const grad = targetCtx.createRadialGradient(
              cx,
              cy,
              Math.round(radius * 0.08),
              cx,
              cy,
              radius
            );
            grad.addColorStop(0, style.spotlightInnerColor);
            grad.addColorStop(0.55, style.spotlightMidColor);
            grad.addColorStop(1, style.spotlightOuterColor);

            targetCtx.save();
            targetCtx.globalCompositeOperation = 'source-over';
            targetCtx.globalAlpha = transform.opacityMultiplier;
            targetCtx.fillStyle = grad;
            targetCtx.fillRect(
              cx - radius,
              cy - radius,
              radius * 2,
              radius * 2
            );
            targetCtx.restore();
            break;
          }

          case 'shadow': {
            const baseOpacity =
              plan.appearance === 'silhouette' && plan.silhouetteStyle
                ? plan.silhouetteStyle.opacity
                : plan.cutoutOpacity;
            const size = params.shadowScale ?? 1;
            const shadowWidth = drawRect.width * size;
            const shadowHeight = drawRect.height * size;
            const offsetX = params.shadowOffsetX ?? 0;
            const offsetY = params.shadowOffsetY ?? 0;
            const dx = Math.round(drawRect.x + (drawRect.width - shadowWidth) / 2 + (transform.offsetXNormalized + offsetX) * drawRect.width);
            const dy = Math.round(drawRect.y + (drawRect.height - shadowHeight) / 2 + (transform.offsetYNormalized + offsetY) * drawRect.height);

            targetCtx.save();
            targetCtx.globalCompositeOperation = 'source-over';
            targetCtx.globalAlpha = Math.max(
              0,
              Math.min(1, baseOpacity * transform.opacityMultiplier)
            );
            if (transform.flipHorizontal) {
              targetCtx.translate(Math.round(dx * 2 + shadowWidth), 0);
              targetCtx.scale(-1, 1);
            }
            targetCtx.drawImage(
              shadowGraphic,
              dx,
              dy,
              shadowWidth,
              shadowHeight
            );
            targetCtx.restore();
            break;
          }

          case 'actor-blackout': {
            if (!plan.applyActorBlackoutMask) break;
            blackoutCompositor.composite(targetCtx, mask, {
              displayMode: plan.displayMode,
              calibration: {
                ...calibration,
                mirror: mirrorVideo,
              },
              targetWidth,
              targetHeight,
              drawRect,
            });
            break;
          }
        }
      }

      return {
        rendered: true,
        drawRect,
        bufferWidth: bufferDims.width,
        bufferHeight: bufferDims.height,
      };
    },

    async captureCutoutSnapshot(): Promise<DrawableCloseableBitmap | null> {
      const cutoutSurface = surfaces.cutout;
      if (
        disposed ||
        !cutoutSurface ||
        lastBufferWidth <= 0 ||
        lastBufferHeight <= 0
      ) {
        return null;
      }

      const snapshot = await createSnapshot(
        cutoutSurface.source,
        lastBufferWidth,
        lastBufferHeight
      );
      if (!snapshot) return null;

      if (disposed) {
        try {
          snapshot.close();
        } catch {
          // Ignore close errors during late async completion.
        }
        return null;
      }

      return snapshot;
    },

    dispose,
    close: dispose,
  };
}
