export const STABILITY_DURATION_OPTIONS_SEC = [300, 600] as const;
export type StabilityDurationSec =
  (typeof STABILITY_DURATION_OPTIONS_SEC)[number];

export interface DeviceCapabilitiesReport {
  readonly isSecureContext: boolean;
  readonly hasGetUserMedia: boolean;
  readonly hasWebGL2: boolean;
  readonly hasFloatTimeDomainData: boolean;
  readonly hasAudioSession: boolean;
  readonly hasOffscreenCanvas: boolean;
  readonly devicePixelRatio: number;
  readonly userAgent: string;
}

export interface WebGLProbeContextLike {
  getExtension?(name: string): { loseContext?: () => void } | null;
}

export interface WebGLProbeCanvasLike {
  getContext(contextId: string): WebGLProbeContextLike | null;
}

export interface InspectDeviceCapabilitiesEnv {
  isSecureContext?: boolean;
  hasGetUserMedia?: boolean;
  createCanvas?: () => WebGLProbeCanvasLike | null;
  hasFloatTimeDomainData?: boolean;
  hasAudioSession?: boolean;
  hasOffscreenCanvas?: boolean;
  devicePixelRatio?: number;
  userAgent?: string;
}

export interface FpsSnapshot {
  readonly fps: number;
  readonly frameTimeMs: number;
}

export interface FpsTracker {
  recordFrame(timestampMs: number): FpsSnapshot;
  getSnapshot(): FpsSnapshot;
  reset(): void;
}

export interface MaskStabilityFrameInput {
  nowMs: number;
  masksClosed: number;
  masksOpened?: number;
}

export interface MaskStabilitySnapshot {
  readonly elapsedSec: number;
  readonly targetDurationSec: number;
  readonly progressPercent: number;
  readonly completed: boolean;
  readonly framesProcessed: number;
  readonly masksClosed: number;
  readonly unclosedMasks: number;
  readonly averageFps: number;
}

export interface MaskStabilityTracker {
  recordFrame(input: MaskStabilityFrameInput): MaskStabilitySnapshot;
  getSnapshot(nowMs?: number): MaskStabilitySnapshot;
}

function probeWebGL2(
  createCanvas?: () => WebGLProbeCanvasLike | null
): boolean {
  try {
    const canvas = createCanvas
      ? createCanvas()
      : typeof document !== 'undefined'
        ? (document.createElement('canvas') as unknown as WebGLProbeCanvasLike)
        : null;
    if (!canvas) return false;
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    try {
      gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
    } catch {
      // Ignore cleanup errors on synthetic or restricted WebGL contexts.
    }
    return true;
  } catch {
    return false;
  }
}

export function inspectDeviceCapabilities(
  env: InspectDeviceCapabilitiesEnv = {}
): DeviceCapabilitiesReport {
  const isSecureContext =
    env.isSecureContext ??
    (typeof globalThis.isSecureContext === 'boolean'
      ? globalThis.isSecureContext
      : false);

  const hasGetUserMedia =
    env.hasGetUserMedia ??
    (typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function');

  const hasWebGL2 = probeWebGL2(env.createCanvas);

  const hasFloatTimeDomainData =
    env.hasFloatTimeDomainData ??
    (typeof AnalyserNode !== 'undefined' &&
      typeof AnalyserNode.prototype?.getFloatTimeDomainData === 'function');

  const hasAudioSession =
    env.hasAudioSession ??
    (typeof navigator !== 'undefined' && 'audioSession' in navigator);

  const hasOffscreenCanvas =
    env.hasOffscreenCanvas ?? typeof OffscreenCanvas !== 'undefined';

  const devicePixelRatio =
    env.devicePixelRatio ??
    (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1);

  const userAgent =
    env.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  return {
    isSecureContext,
    hasGetUserMedia,
    hasWebGL2,
    hasFloatTimeDomainData,
    hasAudioSession,
    hasOffscreenCanvas,
    devicePixelRatio,
    userAgent,
  };
}

export function createFpsTracker(windowSize = 20): FpsTracker {
  const maxDeltas = Math.max(2, windowSize);
  let lastTimestamp: number | null = null;
  let deltas: number[] = [];

  const getSnapshot = (): FpsSnapshot => {
    if (deltas.length === 0) {
      return { fps: 0, frameTimeMs: 0 };
    }
    let sum = 0;
    for (let i = 0; i < deltas.length; i += 1) {
      sum += deltas[i];
    }
    const avgMs = sum / deltas.length;
    return {
      fps: avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0,
      frameTimeMs: Math.round(avgMs * 10) / 10,
    };
  };

  return {
    recordFrame(timestampMs: number): FpsSnapshot {
      if (lastTimestamp !== null) {
        const delta = timestampMs - lastTimestamp;
        if (delta > 0 && delta < 5000) {
          deltas.push(delta);
          if (deltas.length > maxDeltas) {
            deltas.shift();
          }
        }
      }
      lastTimestamp = timestampMs;
      return getSnapshot();
    },
    getSnapshot,
    reset() {
      lastTimestamp = null;
      deltas = [];
    },
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function createMaskStabilityTracker(options: {
  targetDurationSec: number;
  startedAtMs: number;
}): MaskStabilityTracker {
  const targetDurationSec = Math.max(1, Math.round(options.targetDurationSec));
  const startedAtMs = options.startedAtMs;
  let framesProcessed = 0;
  let masksOpened = 0;
  let masksClosed = 0;

  const getSnapshot = (nowMs?: number): MaskStabilitySnapshot => {
    const currentMs =
      nowMs ??
      (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const elapsedSec = Math.max(0, Math.floor((currentMs - startedAtMs) / 1000));
    const progressPercent = Math.min(
      100,
      Math.round((elapsedSec / targetDurationSec) * 100)
    );
    const elapsedExactSec = Math.max(0.001, (currentMs - startedAtMs) / 1000);
    const averageFps =
      framesProcessed > 0
        ? Math.round((framesProcessed / elapsedExactSec) * 10) / 10
        : 0;

    return {
      elapsedSec,
      targetDurationSec,
      progressPercent,
      completed: elapsedSec >= targetDurationSec,
      framesProcessed,
      masksClosed,
      unclosedMasks: Math.max(0, masksOpened - masksClosed),
      averageFps,
    };
  };

  return {
    recordFrame(input: MaskStabilityFrameInput): MaskStabilitySnapshot {
      framesProcessed += 1;
      masksClosed += input.masksClosed;
      masksOpened += input.masksOpened ?? input.masksClosed;
      return getSnapshot(input.nowMs);
    },
    getSnapshot,
  };
}
