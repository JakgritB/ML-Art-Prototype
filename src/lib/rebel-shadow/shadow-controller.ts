import type {
  DisplayMode,
  ProjectorCalibration,
} from '@/lib/display-mode/display-mode';
import type { CloseableResource } from '@/lib/lifecycle/station-lifecycle';
import { shouldApplyActorBlackoutMask } from '@/lib/vision/actor-blackout-mask';
import type { ConfidenceMaskFrame } from '@/lib/vision/mediapipe';
import {
  DEFAULT_DELAY_MS,
  DEFAULT_MIN_SAMPLE_INTERVAL_MS,
  DEFAULT_RING_BUFFER_CAPACITY,
  createShadowFrameRingBuffer,
  type CloseableBitmapLike,
  type ShadowBufferedFrame,
  type ShadowFrameRingBuffer,
} from './ring-buffer';

export type ShadowAppearance = 'silhouette' | 'live-cutout';

export type ShadowBehavior = 'opposite' | 'delayed-rebel' | 'freeze-drift';

export type FreezeDriftMode = 'lock' | 'drift';

export interface ShadowAppearanceOption {
  readonly id: ShadowAppearance;
  readonly labelTh: string;
  readonly labelEn: string;
}

export interface ShadowBehaviorOption {
  readonly id: ShadowBehavior;
  readonly labelTh: string;
  readonly labelEn: string;
}

export const SHADOW_APPEARANCE_OPTIONS: readonly ShadowAppearanceOption[] = [
  { id: 'silhouette', labelTh: 'เงาดำ', labelEn: 'Silhouette' },
  { id: 'live-cutout', labelTh: 'ก็อปตัวจริง', labelEn: 'Live Cutout' },
] as const;

export const SHADOW_BEHAVIOR_OPTIONS: readonly ShadowBehaviorOption[] = [
  { id: 'opposite', labelTh: 'สวนทาง', labelEn: 'Opposite' },
  { id: 'delayed-rebel', labelTh: 'ดีเลย์กบฏ', labelEn: 'Delayed Rebel' },
  { id: 'freeze-drift', labelTh: 'แช่แข็ง', labelEn: 'Freeze & Drift' },
] as const;

export interface PerformerMaskMetrics {
  readonly detected: boolean;
  readonly centroidX: number;
  readonly centroidY: number;
  readonly coverage: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface MeasurePerformerMaskOptions {
  threshold?: number;
  mirror?: boolean;
  minCoverage?: number;
}

export type ShadowRenderLayer =
  | 'backdrop'
  | 'camera'
  | 'spotlight-halo'
  | 'shadow'
  | 'actor-blackout';

export interface SilhouetteStylePlan {
  readonly fillColor: string;
  readonly opacity: number;
  readonly rimEnabled: boolean;
  readonly rimColor: string;
  readonly rimOuterGlowColor: string;
  readonly rimWidthPx: number;
  readonly spotlightHaloEnabled: boolean;
  readonly spotlightInnerColor: string;
  readonly spotlightMidColor: string;
  readonly spotlightOuterColor: string;
}

export interface ShadowRenderPlan {
  readonly displayMode: DisplayMode;
  readonly appearance: ShadowAppearance;
  readonly behavior: ShadowBehavior;
  readonly backdrop: 'camera' | 'pure-black';
  readonly backdropColor: string;
  readonly showCameraFeed: boolean;
  readonly applyActorBlackoutMask: boolean;
  readonly layerOrder: readonly ShadowRenderLayer[];
  readonly silhouetteStyle: SilhouetteStylePlan | null;
  readonly cutoutOpacity: number;
}

export interface ResolveShadowRenderPlanInput {
  displayMode: DisplayMode;
  appearance: ShadowAppearance;
  behavior: ShadowBehavior;
  calibration: Pick<ProjectorCalibration, 'blackoutMaskEnabled'>;
}

export interface EvaluateShadowFrameInput {
  nowMs: number;
  performerCentroidX: number;
  performerCentroidY?: number;
  performerDetected?: boolean;
}

export interface ShadowFrameTransform<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
> {
  readonly behavior: ShadowBehavior;
  readonly source: 'live' | 'delayed' | 'frozen';
  readonly bitmap: TBitmap | null;
  readonly flipHorizontal: boolean;
  readonly shadowCentroidX: number;
  readonly shadowCentroidY: number;
  readonly offsetXNormalized: number;
  readonly offsetYNormalized: number;
  readonly opacityMultiplier: number;
  readonly isFrozen: boolean;
  readonly actualDelayMs: number;
  readonly delaySatisfied: boolean;
}

export interface RebelShadowControllerState {
  readonly appearance: ShadowAppearance;
  readonly behavior: ShadowBehavior;
  readonly freezeDriftMode: FreezeDriftMode;
  readonly isFrozen: boolean;
  readonly bufferedFrames: number;
  readonly targetDelayMs: number;
  readonly disposed: boolean;
}

export interface RebelShadowControllerOptions {
  initialAppearance?: ShadowAppearance;
  initialBehavior?: ShadowBehavior;
  initialFreezeDriftMode?: FreezeDriftMode;
  maxBufferedFrames?: number;
  targetDelayMs?: number;
  minSampleIntervalMs?: number;
  driftSpeedPerSec?: number;
  maxDriftX?: number;
}

export interface RebelShadowController<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
> extends CloseableResource {
  getState(): RebelShadowControllerState;
  setAppearance(appearance: ShadowAppearance): void;
  setBehavior(behavior: ShadowBehavior): void;
  setFreezeDriftMode(mode: FreezeDriftMode): void;
  shouldCaptureBufferedFrame(nowMs: number): boolean;
  recordBufferedFrame(frame: ShadowBufferedFrame<TBitmap>): void;
  freeze(snapshot: ShadowBufferedFrame<TBitmap>, nowMs?: number): boolean;
  unfreeze(): boolean;
  evaluateFrame(input: EvaluateShadowFrameInput): ShadowFrameTransform<TBitmap>;
  getRingBuffer(): ShadowFrameRingBuffer<TBitmap>;
  dispose(): void;
}

interface FrozenShadowSnapshot<TBitmap extends CloseableBitmapLike> {
  readonly bitmap: TBitmap;
  readonly capturedAtMs: number;
  readonly anchorCentroidX: number;
  driftDir: number | null;
}

const DEFAULT_MASK_THRESHOLD = 0.45;
const DEFAULT_MIN_COVERAGE = 0.002;
const DEFAULT_DRIFT_SPEED_PER_SEC = 0.08;
const DEFAULT_MAX_DRIFT_X = 0.36;
const DEFAULT_UPWARD_DRIFT_SPEED = 0.014;
const DEFAULT_MAX_UPWARD_DRIFT = 0.08;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function safeClose(resource: CloseableBitmapLike | null | undefined): void {
  if (!resource) return;
  try {
    resource.close();
  } catch {
    // Disposal must not throw and leave subsequent resources leaked.
  }
}

export function measurePerformerMask(
  mask: ConfidenceMaskFrame,
  options: MeasurePerformerMaskOptions = {}
): PerformerMaskMetrics {
  const { width, height, data } = mask;
  const totalPixels = width * height;
  if (width <= 0 || height <= 0 || data.length < totalPixels) {
    return {
      detected: false,
      centroidX: 0.5,
      centroidY: 0.5,
      coverage: 0,
      minX: 0.5,
      maxX: 0.5,
      minY: 0.5,
      maxY: 0.5,
    };
  }

  const threshold = options.threshold ?? DEFAULT_MASK_THRESHOLD;
  const mirror = options.mirror ?? false;
  const minCoverage = options.minCoverage ?? DEFAULT_MIN_COVERAGE;

  let weightSum = 0;
  let weightedX = 0;
  let weightedY = 0;
  let fgPixels = 0;
  let minPx = width;
  let maxPx = -1;
  let minPy = height;
  let maxPy = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const confidence = data[rowOffset + x];
      if (confidence < threshold) continue;

      const displayX = mirror ? width - 1 - x : x;
      fgPixels += 1;
      weightSum += confidence;
      weightedX += (displayX + 0.5) * confidence;
      weightedY += (y + 0.5) * confidence;

      if (displayX < minPx) minPx = displayX;
      if (displayX > maxPx) maxPx = displayX;
      if (y < minPy) minPy = y;
      if (y > maxPy) maxPy = y;
    }
  }

  const coverage = fgPixels / totalPixels;
  if (weightSum <= 0 || coverage < minCoverage) {
    return {
      detected: false,
      centroidX: 0.5,
      centroidY: 0.5,
      coverage,
      minX: 0.5,
      maxX: 0.5,
      minY: 0.5,
      maxY: 0.5,
    };
  }

  return {
    detected: true,
    centroidX: clamp(weightedX / (weightSum * width), 0, 1),
    centroidY: clamp(weightedY / (weightSum * height), 0, 1),
    coverage,
    minX: clamp(minPx / width, 0, 1),
    maxX: clamp((maxPx + 1) / width, 0, 1),
    minY: clamp(minPy / height, 0, 1),
    maxY: clamp((maxPy + 1) / height, 0, 1),
  };
}

export function resolveShadowRenderPlan(
  input: ResolveShadowRenderPlanInput
): ShadowRenderPlan {
  const { displayMode, appearance, behavior, calibration } = input;
  const isProjector = displayMode === 'projector';
  const applyActorBlackoutMask = shouldApplyActorBlackoutMask(
    displayMode,
    calibration
  );

  if (!isProjector) {
    const silhouetteStyle: SilhouetteStylePlan | null =
      appearance === 'silhouette'
        ? {
            fillColor: '#090b12',
            opacity: 0.86,
            rimEnabled: false,
            rimColor: '#e0f2fe',
            rimOuterGlowColor: '#a855f7',
            rimWidthPx: 0,
            spotlightHaloEnabled: false,
            spotlightInnerColor: 'rgba(103, 232, 249, 0)',
            spotlightMidColor: 'rgba(168, 85, 247, 0)',
            spotlightOuterColor: 'rgba(0, 0, 0, 0)',
          }
        : null;

    return {
      displayMode,
      appearance,
      behavior,
      backdrop: 'camera',
      backdropColor: '#08090d',
      showCameraFeed: true,
      applyActorBlackoutMask: false,
      layerOrder: ['backdrop', 'camera', 'shadow'],
      silhouetteStyle,
      cutoutOpacity: 0.92,
    };
  }

  const silhouetteStyle: SilhouetteStylePlan | null =
    appearance === 'silhouette'
      ? {
          fillColor: '#06080f',
          opacity: 0.96,
          rimEnabled: true,
          rimColor: '#e0f2fe',
          rimOuterGlowColor: '#a855f7',
          rimWidthPx: 3,
          spotlightHaloEnabled: true,
          spotlightInnerColor: 'rgba(103, 232, 249, 0.34)',
          spotlightMidColor: 'rgba(168, 85, 247, 0.16)',
          spotlightOuterColor: 'rgba(0, 0, 0, 0)',
        }
      : null;

  const layerOrder: ShadowRenderLayer[] = ['backdrop'];
  if (silhouetteStyle?.spotlightHaloEnabled) {
    layerOrder.push('spotlight-halo');
  }
  layerOrder.push('shadow');
  if (applyActorBlackoutMask) {
    layerOrder.push('actor-blackout');
  }

  return {
    displayMode,
    appearance,
    behavior,
    backdrop: 'pure-black',
    backdropColor: '#000000',
    showCameraFeed: false,
    applyActorBlackoutMask,
    layerOrder,
    silhouetteStyle,
    cutoutOpacity: 1,
  };
}

export function createRebelShadowController<
  TBitmap extends CloseableBitmapLike = CloseableBitmapLike,
>(
  options: RebelShadowControllerOptions = {}
): RebelShadowController<TBitmap> {
  const ringBuffer = createShadowFrameRingBuffer<TBitmap>({
    maxFrames: options.maxBufferedFrames ?? DEFAULT_RING_BUFFER_CAPACITY,
    targetDelayMs: options.targetDelayMs ?? DEFAULT_DELAY_MS,
    minSampleIntervalMs:
      options.minSampleIntervalMs ?? DEFAULT_MIN_SAMPLE_INTERVAL_MS,
  });

  const driftSpeedPerSec = Math.max(
    0,
    options.driftSpeedPerSec ?? DEFAULT_DRIFT_SPEED_PER_SEC
  );
  const maxDriftX = Math.max(0, options.maxDriftX ?? DEFAULT_MAX_DRIFT_X);

  let appearance: ShadowAppearance = options.initialAppearance ?? 'silhouette';
  let behavior: ShadowBehavior = options.initialBehavior ?? 'opposite';
  let freezeDriftMode: FreezeDriftMode =
    options.initialFreezeDriftMode ?? 'drift';
  let frozenSnapshot: FrozenShadowSnapshot<TBitmap> | null = null;
  let disposed = false;

  const unfreeze = (): boolean => {
    if (!frozenSnapshot) return false;
    const prev = frozenSnapshot;
    frozenSnapshot = null;
    safeClose(prev.bitmap);
    return true;
  };

  const close = (): void => {
    disposed = true;
    unfreeze();
    ringBuffer.close();
  };

  return {
    getState(): RebelShadowControllerState {
      return {
        appearance,
        behavior,
        freezeDriftMode,
        isFrozen: frozenSnapshot !== null,
        bufferedFrames: ringBuffer.size(),
        targetDelayMs: ringBuffer.targetDelayMs,
        disposed,
      };
    },

    setAppearance(nextAppearance: ShadowAppearance): void {
      if (disposed) return;
      appearance = nextAppearance;
    },

    setBehavior(nextBehavior: ShadowBehavior): void {
      if (disposed || nextBehavior === behavior) return;
      if (behavior === 'delayed-rebel' && nextBehavior !== 'delayed-rebel') {
        ringBuffer.clear();
      }
      if (behavior === 'freeze-drift' && nextBehavior !== 'freeze-drift') {
        unfreeze();
      }
      behavior = nextBehavior;
    },

    setFreezeDriftMode(mode: FreezeDriftMode): void {
      if (disposed) return;
      freezeDriftMode = mode;
    },

    shouldCaptureBufferedFrame(nowMs: number): boolean {
      if (disposed || behavior !== 'delayed-rebel') return false;
      return ringBuffer.shouldCapture(nowMs);
    },

    recordBufferedFrame(frame: ShadowBufferedFrame<TBitmap>): void {
      if (disposed || behavior !== 'delayed-rebel') {
        safeClose(frame.bitmap);
        return;
      }
      ringBuffer.push(frame);
    },

    freeze(snapshot: ShadowBufferedFrame<TBitmap>, nowMs?: number): boolean {
      if (disposed) {
        safeClose(snapshot.bitmap);
        return false;
      }
      unfreeze();
      frozenSnapshot = {
        bitmap: snapshot.bitmap,
        capturedAtMs: nowMs ?? snapshot.timestampMs,
        anchorCentroidX: clamp(snapshot.centroidX, 0, 1),
        driftDir: null,
      };
      return true;
    },

    unfreeze,

    evaluateFrame(
      input: EvaluateShadowFrameInput
    ): ShadowFrameTransform<TBitmap> {
      const performerX = clamp(input.performerCentroidX, 0, 1);
      const performerY = clamp(input.performerCentroidY ?? 0.5, 0, 1);

      if (behavior === 'opposite') {
        return {
          behavior: 'opposite',
          source: 'live',
          bitmap: null,
          flipHorizontal: true,
          shadowCentroidX: 1 - performerX,
          shadowCentroidY: performerY,
          offsetXNormalized: 0,
          offsetYNormalized: 0,
          opacityMultiplier: 1,
          isFrozen: false,
          actualDelayMs: 0,
          delaySatisfied: true,
        };
      }

      if (behavior === 'delayed-rebel') {
        const delayed = ringBuffer.getDelayedFrame(input.nowMs);
        if (delayed) {
          return {
            behavior: 'delayed-rebel',
            source: 'delayed',
            bitmap: delayed.frame.bitmap,
            flipHorizontal: false,
            shadowCentroidX: clamp(delayed.frame.centroidX, 0, 1),
            shadowCentroidY: performerY,
            offsetXNormalized: 0,
            offsetYNormalized: 0,
            opacityMultiplier: 1,
            isFrozen: false,
            actualDelayMs: delayed.actualDelayMs,
            delaySatisfied: delayed.delaySatisfied,
          };
        }
        return {
          behavior: 'delayed-rebel',
          source: 'live',
          bitmap: null,
          flipHorizontal: false,
          shadowCentroidX: performerX,
          shadowCentroidY: performerY,
          offsetXNormalized: 0,
          offsetYNormalized: 0,
          opacityMultiplier: 0.7,
          isFrozen: false,
          actualDelayMs: 0,
          delaySatisfied: false,
        };
      }

      // Freeze & Drift
      if (frozenSnapshot) {
        const elapsedSec = Math.max(
          0,
          (input.nowMs - frozenSnapshot.capturedAtMs) / 1000
        );

        if (freezeDriftMode === 'lock') {
          return {
            behavior: 'freeze-drift',
            source: 'frozen',
            bitmap: frozenSnapshot.bitmap,
            flipHorizontal: false,
            shadowCentroidX: frozenSnapshot.anchorCentroidX,
            shadowCentroidY: performerY,
            offsetXNormalized: 0,
            offsetYNormalized: 0,
            opacityMultiplier: 1,
            isFrozen: true,
            actualDelayMs: Math.max(0, input.nowMs - frozenSnapshot.capturedAtMs),
            delaySatisfied: true,
          };
        }

        if (frozenSnapshot.driftDir === null) {
          const performerDelta = performerX - frozenSnapshot.anchorCentroidX;
          if (Math.abs(performerDelta) >= 0.03) {
            frozenSnapshot.driftDir = performerDelta > 0 ? -1 : 1;
          } else {
            frozenSnapshot.driftDir =
              frozenSnapshot.anchorCentroidX <= 0.5 ? 1 : -1;
          }
        }
        const driftDir = frozenSnapshot.driftDir;

        const rawDriftX =
          driftDir * Math.min(maxDriftX, elapsedSec * driftSpeedPerSec);
        const shadowCentroidX = clamp(
          frozenSnapshot.anchorCentroidX + rawDriftX,
          0.06,
          0.94
        );
        const offsetXNormalized =
          shadowCentroidX - frozenSnapshot.anchorCentroidX;
        const offsetYNormalized = -Math.min(
          DEFAULT_MAX_UPWARD_DRIFT,
          elapsedSec * DEFAULT_UPWARD_DRIFT_SPEED
        );
        const opacityMultiplier = Math.max(0.72, 1 - elapsedSec * 0.025);

        return {
          behavior: 'freeze-drift',
          source: 'frozen',
          bitmap: frozenSnapshot.bitmap,
          flipHorizontal: false,
          shadowCentroidX,
          shadowCentroidY: clamp(performerY + offsetYNormalized, 0.08, 0.92),
          offsetXNormalized,
          offsetYNormalized,
          opacityMultiplier,
          isFrozen: true,
          actualDelayMs: Math.max(0, input.nowMs - frozenSnapshot.capturedAtMs),
          delaySatisfied: true,
        };
      }

      return {
        behavior: 'freeze-drift',
        source: 'live',
        bitmap: null,
        flipHorizontal: false,
        shadowCentroidX: performerX,
        shadowCentroidY: performerY,
        offsetXNormalized: 0,
        offsetYNormalized: 0,
        opacityMultiplier: 0.9,
        isFrozen: false,
        actualDelayMs: 0,
        delaySatisfied: false,
      };
    },

    getRingBuffer(): ShadowFrameRingBuffer<TBitmap> {
      return ringBuffer;
    },

    close,
    dispose: close,
  };
}
