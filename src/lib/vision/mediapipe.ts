import type {
  FilesetResolver,
  HandLandmarkerOptions,
  HandLandmarkerResult,
  ImageSegmenterOptions,
  PoseLandmarkerOptions,
  PoseLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type {
  CloseableResource,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';

export type VisionWasmFileset = Awaited<
  ReturnType<typeof FilesetResolver.forVisionTasks>
>;

export const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';

export const MEDIAPIPE_MODEL_URLS = {
  selfieSegmenterLandscape:
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite',
  handLandmarker:
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
  poseLandmarkerLite:
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
} as const;

export type VisionDelegate = 'GPU' | 'CPU';

export interface MPMaskLike extends CloseableResource {
  readonly width: number;
  readonly height: number;
  getAsFloat32Array(): Float32Array;
}

export interface ImageSegmenterResultLike {
  readonly confidenceMasks?: readonly MPMaskLike[] | undefined;
  readonly categoryMask?: CloseableResource | undefined;
  close?(): void;
}

export interface ImageSegmenterLike extends CloseableResource {
  segmentForVideo(
    videoFrame: TexImageSource,
    timestampMs: number,
    callback: (result: ImageSegmenterResultLike) => void
  ): void;
  getLabels?(): string[];
}

export interface HandLandmarkerLike extends CloseableResource {
  detectForVideo(
    videoFrame: TexImageSource,
    timestampMs: number
  ): HandLandmarkerResult;
}

export interface PoseLandmarkerLike extends CloseableResource {
  detectForVideo(
    videoFrame: TexImageSource,
    timestampMs: number
  ): PoseLandmarkerResult;
}

export interface ConfidenceMaskFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

export interface SafeSegmentFrameStats {
  readonly masksClosed: number;
  readonly hadMask: boolean;
}

export interface ManagedVisionTask<TTask extends CloseableResource>
  extends CloseableResource {
  readonly task: TTask;
  readonly delegate: VisionDelegate;
  readonly fallbackOccurred: boolean;
  readonly gpuError: unknown | null;
}

export interface VisionRuntimeBackend {
  resolveVisionFileset(wasmPath: string): Promise<VisionWasmFileset>;
  createImageSegmenter(
    fileset: VisionWasmFileset,
    options: ImageSegmenterOptions
  ): Promise<ImageSegmenterLike>;
  createHandLandmarker(
    fileset: VisionWasmFileset,
    options: HandLandmarkerOptions
  ): Promise<HandLandmarkerLike>;
  createPoseLandmarker(
    fileset: VisionWasmFileset,
    options: PoseLandmarkerOptions
  ): Promise<PoseLandmarkerLike>;
}

export interface BaseVisionTaskLoaderOptions {
  wasmPath?: string;
  modelAssetPath?: string;
  preferredDelegate?: VisionDelegate;
  allowCpuFallback?: boolean;
  session?: StationSessionHandle | null;
  backend?: VisionRuntimeBackend;
}

export interface CreateImageSegmenterOptions
  extends BaseVisionTaskLoaderOptions {
  displayNamesLocale?: string;
}

export interface CreateHandLandmarkerOptions
  extends BaseVisionTaskLoaderOptions {
  numHands?: number;
  minHandDetectionConfidence?: number;
  minHandPresenceConfidence?: number;
  minTrackingConfidence?: number;
}

export interface CreatePoseLandmarkerOptions
  extends BaseVisionTaskLoaderOptions {
  numPoses?: number;
  outputSegmentationMasks?: boolean;
  minPoseDetectionConfidence?: number;
  minPosePresenceConfidence?: number;
  minTrackingConfidence?: number;
}

export interface RunSegmenterFrameOptions {
  confidenceMaskIndex?: number;
  onMasksClosed?: (count: number) => void;
}

let defaultBackendInstance: VisionRuntimeBackend | null = null;

function createAbortError(message = 'Vision task loading aborted.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function getDefaultVisionBackend(): VisionRuntimeBackend {
  if (defaultBackendInstance) {
    return defaultBackendInstance;
  }

  defaultBackendInstance = {
    async resolveVisionFileset(wasmPath: string): Promise<VisionWasmFileset> {
      const mp = await import('@mediapipe/tasks-vision');
      return mp.FilesetResolver.forVisionTasks(wasmPath);
    },
    async createImageSegmenter(
      fileset: VisionWasmFileset,
      options: ImageSegmenterOptions
    ): Promise<ImageSegmenterLike> {
      const mp = await import('@mediapipe/tasks-vision');
      const segmenter = await mp.ImageSegmenter.createFromOptions(
        fileset,
        options
      );
      return segmenter as unknown as ImageSegmenterLike;
    },
    async createHandLandmarker(
      fileset: VisionWasmFileset,
      options: HandLandmarkerOptions
    ): Promise<HandLandmarkerLike> {
      const mp = await import('@mediapipe/tasks-vision');
      return mp.HandLandmarker.createFromOptions(fileset, options);
    },
    async createPoseLandmarker(
      fileset: VisionWasmFileset,
      options: PoseLandmarkerOptions
    ): Promise<PoseLandmarkerLike> {
      const mp = await import('@mediapipe/tasks-vision');
      return mp.PoseLandmarker.createFromOptions(fileset, options);
    },
  };

  return defaultBackendInstance;
}

function safeClose(resource: CloseableResource | null | undefined): void {
  if (!resource) return;
  try {
    resource.close();
  } catch {
    // Closing already-freed MediaPipe resources must not throw during teardown.
  }
}

async function createManagedTaskWithFallback<TTask extends CloseableResource>(
  options: BaseVisionTaskLoaderOptions,
  factory: (
    backend: VisionRuntimeBackend,
    fileset: VisionWasmFileset,
    delegate: VisionDelegate
  ) => Promise<TTask>
): Promise<ManagedVisionTask<TTask>> {
  const {
    wasmPath = MEDIAPIPE_WASM_URL,
    preferredDelegate = 'GPU',
    allowCpuFallback = true,
    session = null,
    backend = getDefaultVisionBackend(),
  } = options;

  if (session?.signal.aborted) {
    throw createAbortError();
  }

  const fileset = await backend.resolveVisionFileset(wasmPath);

  if (session?.signal.aborted) {
    throw createAbortError();
  }

  let task: TTask;
  let delegate: VisionDelegate = preferredDelegate;
  let fallbackOccurred = false;
  let gpuError: unknown | null = null;

  try {
    task = await factory(backend, fileset, preferredDelegate);
  } catch (err) {
    if (preferredDelegate === 'GPU' && allowCpuFallback) {
      if (session?.signal.aborted) {
        throw createAbortError();
      }
      gpuError = err;
      delegate = 'CPU';
      fallbackOccurred = true;
      task = await factory(backend, fileset, 'CPU');
    } else {
      throw err;
    }
  }

  if (session?.signal.aborted) {
    safeClose(task);
    throw createAbortError();
  }

  let closed = false;
  let unregisterSession: (() => void) | null = null;

  const managed: ManagedVisionTask<TTask> = {
    task,
    delegate,
    fallbackOccurred,
    gpuError,
    close() {
      if (closed) return;
      closed = true;
      const unregister = unregisterSession;
      unregisterSession = null;
      if (unregister) {
        unregister();
      }
      safeClose(task);
    },
  };

  if (session) {
    unregisterSession = session.registerCloseable(managed);
  }

  return managed;
}

export async function createImageSegmenter(
  options: CreateImageSegmenterOptions = {}
): Promise<ManagedVisionTask<ImageSegmenterLike>> {
  const modelAssetPath =
    options.modelAssetPath ?? MEDIAPIPE_MODEL_URLS.selfieSegmenterLandscape;

  if (/selfie_multiclass/i.test(modelAssetPath)) {
    throw new Error(
      'Forbidden MediaPipe model "selfie_multiclass": use selfie_segmenter_landscape.tflite with outputConfidenceMasks due to iOS Safari GPU bug (#6142).'
    );
  }

  return createManagedTaskWithFallback(options, (backend, fileset, delegate) =>
    backend.createImageSegmenter(fileset, {
      baseOptions: {
        modelAssetPath,
        delegate,
      },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
      displayNamesLocale: options.displayNamesLocale,
    })
  );
}

export async function createHandLandmarker(
  options: CreateHandLandmarkerOptions = {}
): Promise<ManagedVisionTask<HandLandmarkerLike>> {
  const modelAssetPath =
    options.modelAssetPath ?? MEDIAPIPE_MODEL_URLS.handLandmarker;

  return createManagedTaskWithFallback(options, (backend, fileset, delegate) =>
    backend.createHandLandmarker(fileset, {
      baseOptions: {
        modelAssetPath,
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: options.numHands ?? 2,
      minHandDetectionConfidence: options.minHandDetectionConfidence ?? 0.5,
      minHandPresenceConfidence: options.minHandPresenceConfidence ?? 0.5,
      minTrackingConfidence: options.minTrackingConfidence ?? 0.5,
    })
  );
}

export async function createPoseLandmarker(
  options: CreatePoseLandmarkerOptions = {}
): Promise<ManagedVisionTask<PoseLandmarkerLike>> {
  const modelAssetPath =
    options.modelAssetPath ?? MEDIAPIPE_MODEL_URLS.poseLandmarkerLite;

  return createManagedTaskWithFallback(options, (backend, fileset, delegate) =>
    backend.createPoseLandmarker(fileset, {
      baseOptions: {
        modelAssetPath,
        delegate,
      },
      runningMode: 'VIDEO',
      numPoses: options.numPoses ?? 1,
      outputSegmentationMasks: options.outputSegmentationMasks ?? false,
      minPoseDetectionConfidence: options.minPoseDetectionConfidence ?? 0.5,
      minPosePresenceConfidence: options.minPosePresenceConfidence ?? 0.5,
      minTrackingConfidence: options.minTrackingConfidence ?? 0.5,
    })
  );
}

const PERSON_LABEL_REGEX = /\b(person|selfie|foreground|human)\b/i;

export function resolvePersonConfidenceMaskIndex(
  confidenceMaskCount: number,
  labels?: readonly string[]
): number {
  if (confidenceMaskCount <= 1) {
    return 0;
  }

  if (labels && labels.length > 0) {
    const labeledIndex = labels.findIndex((label) =>
      PERSON_LABEL_REGEX.test(label)
    );
    if (labeledIndex >= 0 && labeledIndex < confidenceMaskCount) {
      return labeledIndex;
    }
  }

  // Binary MediaPipe selfie models map class 0 = background, class 1 = person.
  return 1;
}

function closeSegmenterResultMasks(result: ImageSegmenterResultLike): number {
  let closed = 0;

  if (result.confidenceMasks && result.confidenceMasks.length > 0) {
    for (const mask of result.confidenceMasks) {
      safeClose(mask);
      closed += 1;
    }
  }

  if (result.categoryMask) {
    safeClose(result.categoryMask);
    closed += 1;
  }

  if (closed === 0 && typeof result.close === 'function') {
    safeClose({ close: () => result.close?.() });
  }

  return closed;
}

export function runSegmenterFrameSafely(
  segmenter: ImageSegmenterLike,
  videoFrame: TexImageSource,
  timestampMs: number,
  onMask: (mask: ConfidenceMaskFrame | null) => void,
  options: RunSegmenterFrameOptions = {}
): SafeSegmentFrameStats {
  let masksClosed = 0;
  let hadMask = false;

  segmenter.segmentForVideo(videoFrame, timestampMs, (result) => {
    try {
      const masks = result.confidenceMasks ?? [];
      if (masks.length === 0) {
        onMask(null);
      } else {
        const labels =
          typeof segmenter.getLabels === 'function'
            ? segmenter.getLabels()
            : undefined;
        const idx =
          options.confidenceMaskIndex ??
          resolvePersonConfidenceMaskIndex(masks.length, labels);
        const selected = masks[idx] ?? masks[0];
        hadMask = true;
        const data = selected.getAsFloat32Array();
        onMask({
          width: selected.width,
          height: selected.height,
          data,
        });
      }
    } finally {
      masksClosed = closeSegmenterResultMasks(result);
      options.onMasksClosed?.(masksClosed);
    }
  });

  return {
    masksClosed,
    hadMask,
  };
}

export function createMonotonicTimestamp(): (nowMs?: number) => number {
  let lastTimestamp = -1;
  return (nowMs?: number): number => {
    const candidate =
      nowMs ??
      (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const next = candidate > lastTimestamp ? candidate : lastTimestamp + 1;
    lastTimestamp = next;
    return next;
  };
}
